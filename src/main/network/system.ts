import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Service } from '../../shared/network';
import { isPrivate, Lan, pickLan } from './addresses';
import { tidy } from './services';

/** What the system itself knows about the network. */
export interface Surroundings {
  lan?: Lan;
  /** Hardware addresses by address. */
  neighbours: Record<string, string>;
  /** As the system calls the network. */
  label?: string;
  isPublic: boolean;
  /** Shared folders and printers in use already, with the computer they are on. */
  inUse: Array<{ host: string; service: Service }>;
}

/** A network is recognized by the hardware of its router: names and addresses are the same in many networks. */
export function networkId({ lan, neighbours }: Pick<Surroundings, 'lan' | 'neighbours'>): string | undefined {
  const router = lan?.gateway && neighbours[lan.gateway];
  return router ? crypto.createHash('sha256').update(`net ${router}`).digest('hex').slice(0, 12) : undefined;
}

const run = (file: string, args: string[], input = '') => new Promise<string>((resolve) => {
  const child = execFile(file, args, { timeout: 12_000, windowsHide: true, maxBuffer: 4e6, env: { ...process.env, LC_ALL: 'C.UTF-8' } }, (_e, out) => resolve(String(out ?? '')));
  if (!input) return;
  // A program that is not there, or does not read, is no reason to stop.
  child.stdin?.on('error', () => undefined);
  child.stdin?.end(input);
});
const hardware = (raw: string): string | undefined => {
  const mac = raw.split(/[:-]/).map((p) => p.padStart(2, '0')).join('').toLowerCase();
  return /^[0-9a-f]{12}$/.test(mac) && !/^(0{12}|f{12})$/.test(mac) && !mac.startsWith('01005e') ? mac : undefined;
};

const WINDOWS = `$ErrorActionPreference='SilentlyContinue'
@{ routes=@(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | ForEach-Object { @{ name=$_.InterfaceAlias; gateway=$_.NextHop } })
nets=@(Get-NetConnectionProfile | ForEach-Object { @{ name=$_.InterfaceAlias; label=$_.Name; category="$($_.NetworkCategory)" } })
near=@(Get-NetNeighbor -AddressFamily IPv4 | Where-Object { $_.LinkLayerAddress -and $_.State -ne 'Unreachable' } | ForEach-Object { @{ ip=$_.IPAddress; mac=$_.LinkLayerAddress } })
shares=@(Get-CimInstance Win32_NetworkConnection | ForEach-Object { $_.RemoteName })
printers=@(Get-CimInstance Win32_Printer | Where-Object { $_.PortName -match '\\d+\\.\\d+\\.\\d+\\.\\d+' } | ForEach-Object { @{ name=$_.Name; port=$_.PortName } }) } | ConvertTo-Json -Depth 4 -Compress`;

async function windows(): Promise<Surroundings> {
  type Seen = { routes: Array<{ name: string; gateway: string }>; nets: Array<{ name: string; label: string; category: string }>; near: Array<{ ip: string; mac: string }>; shares: string[]; printers: Array<{ name: string; port: string }> };
  const seen = JSON.parse(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8;${WINDOWS}`])) as Seen;
  const card = pickLan(seen.routes);
  const here = seen.nets.find((n) => n.name === card?.name);
  return {
    lan: card,
    neighbours: Object.fromEntries(seen.near.flatMap((n) => (hardware(n.mac) ? [[n.ip, hardware(n.mac)!]] : []))),
    label: tidy(here?.label),
    isPublic: here?.category === 'Public',
    inUse: [
      ...seen.shares.flatMap((s): Surroundings['inUse'] => {
        const m = s?.match(/^\\\\([^\\]+)\\(.+)$/);
        return m ? [{ host: m[1], service: { kind: 'files', name: `Shared folder ${tidy(m[2], 40)}`, path: s } }] : [];
      }),
      ...seen.printers.flatMap((p): Surroundings['inUse'] => {
        const host = p.port.match(/\d+\.\d+\.\d+\.\d+/)?.[0];
        return host && isPrivate(host) ? [{ host, service: { kind: 'printer', name: tidy(p.name) } }] : [];
      }),
    ],
  };
}

type InUse = Surroundings['inUse'];
const shared = (host: string, name: string, at: string): InUse[number] => ({ host, service: { kind: 'files', name: `Shared folder ${tidy(name, 40)}`, path: at } });

/** "device for Office: ipp://192.168.1.9/ipp/print", from the print system of macOS and Linux. */
export const printersFrom = (listed: string): InUse =>
  [...listed.matchAll(/^device for (.+?): \w+:\/\/(?:[^@/\s]*@)?(\d+\.\d+\.\d+\.\d+)/gm)].flatMap((m): InUse => (isPrivate(m[2]) ? [{ host: m[2], service: { kind: 'printer', name: tidy(m[1].replace(/_/g, ' ')) } }] : []));
/** "Name:device" of the network that this card is on. */
export const labelFrom = (listed: string, card?: string): string | undefined =>
  tidy(listed.split('\n').map((l) => l.match(/^(.+):([^:]+)$/)).find((m) => m && m[2] === card)?.[1]) || undefined;
/** Shared folders in /proc/mounts, and those that a file manager on Linux opened ("smb-share:server=nas,share=photos"). */
export const sharesFrom = (mounts: string, opened: string[] = [], at = ''): InUse => [
  ...mounts.split('\n').flatMap((l): InUse => {
    const [what = '', where = '', kind = ''] = l.split(' ').map((p) => p.replace(/\\040/g, ' '));
    const m = /^(cifs|smb3)$/.test(kind) ? what.match(/^\/\/([^/]+)\/(.+)$/) : /^nfs4?$/.test(kind) ? what.match(/^([^:]+):\/?(.*)$/) : null;
    return m ? [shared(m[1], m[2] || where, where)] : [];
  }),
  ...opened.flatMap((name): InUse => {
    const m = name.match(/^smb-share:(?:.*,)?server=([^,]+),share=([^,]+)/);
    return m ? [shared(m[1], decodeURIComponent(m[2]), `${at}/${name}`)] : [];
  }),
];

/** The ways out of a Mac, also those behind a VPN: "default  192.168.1.1  UGScIg  en0". */
export const macRoutes = (table: string): Array<{ name: string; gateway: string }> =>
  [...table.matchAll(/^default\s+(\d+\.\d+\.\d+\.\d+)\s+\S+\s+(.*)$/gm)].map((m) => ({ gateway: m[1], name: m[2].split(/\s+/).find((w) => /^[a-z]+\d+$/.test(w)) ?? '' }));

/** The router of each connection, as macOS keeps it with the settings of the network. */
export const macRouters = (settings: string): Record<string, string> =>
  Object.fromEntries(settings.split(/^<dictionary> \{/m).flatMap((one) => {
    const [address, raw] = ['ARPResolvedIPAddress', 'ARPResolvedHardwareAddress'].map((key) => one.match(new RegExp(`^\\s*${key} : (\\S+)`, 'm'))?.[1]);
    const mac = raw && hardware(raw);
    return address && mac ? [[address, mac]] : [];
  }));

/** Since macOS 27 an app gets an empty list of devices nearby, also when it may use the local network. The settings still name the router. */
async function routersFromSettings(): Promise<Record<string, string>> {
  const listed = await run('/usr/sbin/scutil', [], 'list State:/Network/Service/.*/IPv4\n');
  const keys = [...listed.matchAll(/= (State:\/Network\/Service\/[\w.-]+\/IPv4)$/gm)].map((m) => m[1]);
  return keys.length > 0 ? macRouters(await run('/usr/sbin/scutil', [], keys.map((k) => `show ${k}\n`).join(''))) : {};
}

async function mac(): Promise<Surroundings> {
  const [routers, routes, arp, mounted, printers] = await Promise.all([routersFromSettings(), run('/usr/sbin/netstat', ['-rn', '-f', 'inet']), run('/usr/sbin/arp', ['-an']), run('/sbin/mount', []), run('/usr/bin/lpstat', ['-v'])]);
  return {
    lan: pickLan(macRoutes(routes)),
    neighbours: { ...routers, ...Object.fromEntries([...arp.matchAll(/\((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]+)/gi)].flatMap((m) => (hardware(m[2]) ? [[m[1], hardware(m[2])!]] : []))) },
    isPublic: false,
    inUse: [...[...mounted.matchAll(/^\/\/(?:[^@/]*@)?([^/]+)\/(\S+) on (.+) \(smbfs/gm)].map((m) => shared(m[1], decodeURIComponent(m[2]), m[3])), ...printersFrom(printers)],
  };
}

async function linux(): Promise<Surroundings> {
  const read = (f: string) => fs.promises.readFile(f, 'utf8').catch(() => '');
  const gvfs = `${process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.()}`}/gvfs`;
  const [route, arp, mounts, opened, printers, nets] = await Promise.all([
    read('/proc/net/route'), read('/proc/net/arp'), read('/proc/mounts'), fs.promises.readdir(gvfs).catch(() => []), run('lpstat', ['-v']),
    run('nmcli', ['--terse', '--escape', 'no', '--fields', 'NAME,DEVICE', 'connection', 'show', '--active']),
  ]);
  const routes = route.split('\n').slice(1).map((l) => l.split('\t')).filter((c) => c[1] === '00000000').sort((a, b) => Number(a[6]) - Number(b[6])).map((c) => ({ name: c[0], gateway: (c[2].match(/../g) ?? []).reverse().map((h) => parseInt(h, 16)).join('.') }));
  const lan = pickLan(routes);
  return {
    lan,
    label: labelFrom(nets, lan?.name),
    neighbours: Object.fromEntries(arp.split('\n').slice(1).map((l) => l.split(/\s+/)).flatMap((c) => (c[3] && hardware(c[3]) ? [[c[0], hardware(c[3])!]] : []))),
    isPublic: false,
    inUse: [...sharesFrom(mounts, opened, gvfs), ...printersFrom(printers)],
  };
}

export const surroundings = (): Promise<Surroundings> => (process.platform === 'win32' ? windows() : process.platform === 'darwin' ? mac() : linux());
