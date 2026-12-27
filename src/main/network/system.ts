import { execFile } from 'node:child_process';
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

const run = (file: string, args: string[]) => new Promise<string>((resolve) => execFile(file, args, { timeout: 12_000, windowsHide: true, maxBuffer: 4e6 }, (_e, out) => resolve(String(out ?? ''))));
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

async function mac(): Promise<Surroundings> {
  const [route, arp, mounted] = await Promise.all([run('/sbin/route', ['-n', 'get', 'default']), run('/usr/sbin/arp', ['-an']), run('/sbin/mount', [])]);
  const [name, gateway] = [route.match(/interface: (\S+)/)?.[1] ?? '', route.match(/gateway: (\S+)/)?.[1] ?? ''];
  // With a VPN on, the default road is the VPN; the card itself is still there.
  const others = ['en0', 'en1', 'en2', 'en3', 'en4', 'en5'].map((n) => ({ name: n, gateway: '' }));
  return {
    lan: pickLan([{ name, gateway }, ...others]),
    neighbours: Object.fromEntries([...arp.matchAll(/\((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]+)/gi)].flatMap((m) => (hardware(m[2]) ? [[m[1], hardware(m[2])!]] : []))),
    isPublic: false,
    inUse: [...mounted.matchAll(/^\/\/(?:[^@/]*@)?([^/]+)\/(\S+) on (.+) \(smbfs/gm)].map((m) => ({ host: m[1], service: { kind: 'files' as const, name: `Shared folder ${tidy(decodeURIComponent(m[2]), 40)}`, path: m[3] } })),
  };
}

async function linux(): Promise<Surroundings> {
  const read = (f: string) => fs.promises.readFile(f, 'utf8').catch(() => '');
  const [route, arp] = await Promise.all([read('/proc/net/route'), read('/proc/net/arp')]);
  const routes = route.split('\n').slice(1).map((l) => l.split('\t')).filter((c) => c[1] === '00000000').sort((a, b) => Number(a[6]) - Number(b[6])).map((c) => ({ name: c[0], gateway: (c[2].match(/../g) ?? []).reverse().map((h) => parseInt(h, 16)).join('.') }));
  return {
    lan: pickLan(routes),
    neighbours: Object.fromEntries(arp.split('\n').slice(1).map((l) => l.split(/\s+/)).flatMap((c) => (c[3] && hardware(c[3]) ? [[c[0], hardware(c[3])!]] : []))),
    isPublic: false,
    inUse: [],
  };
}

export const surroundings = (): Promise<Surroundings> => (process.platform === 'win32' ? windows() : process.platform === 'darwin' ? mac() : linux());
