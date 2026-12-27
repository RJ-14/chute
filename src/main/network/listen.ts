import dgram from 'node:dgram';
import http from 'node:http';
import { DeviceKind, Service } from '../../shared/network';
import { Lan, mayContact } from './addresses';
import { A, PTR, question, Rec, records, SRV, TXT } from './dns';
import { ANNOUNCED, service, tidy } from './services';

/** What was learned about one address. */
export interface Finding {
  address: string;
  name?: string;
  /** Its name on the network, which can differ from what it calls itself. */
  host?: string;
  kind?: DeviceKind;
  services: Service[];
}
type Heard = (f: Finding) => void;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Asks everybody at once, and hands over who answers. Only the three well-known group addresses are ever used. */
async function askAll(lan: Lan, group: '224.0.0.251' | '239.255.255.250', port: number, messages: Buffer[], ms: number, heard: (data: Buffer, from: string) => Buffer[] | void): Promise<void> {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: false });
  socket.on('error', () => {});
  await new Promise<void>((resolve) => {
    // Bound to this one network card, so nothing goes out through a VPN.
    socket.bind({ address: lan.address, port: 0 }, () => resolve());
    socket.once('error', () => resolve());
  });
  const send = (m: Buffer) => {
    try {
      socket.send(m, port, group, () => {});
    } catch {
      // The network went away.
    }
  };
  try {
    socket.setMulticastInterface(lan.address);
    socket.setMulticastTTL(1);
  } catch {
    // Then the system chooses.
  }
  let answers = 0;
  socket.on('message', (data, from) => {
    if (!mayContact(from.address, lan) || ++answers > 3000) return;
    for (const more of heard(data, from.address) ?? []) send(more);
  });
  for (const m of messages) send(m);
  await wait(Math.min(900, ms / 3));
  // Some answers get lost.
  for (const m of messages) send(m);
  await wait(ms - Math.min(900, ms / 3));
  await new Promise<void>((r) => {
    try {
      socket.close(() => r());
    } catch {
      r();
    }
  });
}

// ---------------------------------------------------------------- Bonjour

const SERVICE = /^(.*?)\.?(_[^.]+)\._(tcp|udp)\.local$/i;

export function bonjour(lan: Lan, heard: Heard, ms = 4000): Promise<void> {
  const types = Object.keys(ANNOUNCED).map((t) => [`${t}._tcp.local`, PTR] as [string, number]);
  const messages: Buffer[] = [question([['_services._dns-sd._udp.local', PTR]])];
  for (let i = 0; i < types.length; i += 8) messages.push(question(types.slice(i, i + 8)));
  const hosts = new Map<string, string>();
  const asked = new Set<string>();
  return askAll(lan, '224.0.0.251', 5353, messages, ms, (data, from) => {
    const recs = records(data);
    const more: Buffer[] = [];
    for (const r of recs) if (r.type === A && r.data.address) hosts.set(r.name.toLowerCase(), r.data.address);
    const texts = new Map(recs.filter((r) => r.type === TXT).map((r) => [r.name.toLowerCase(), r.data.text ?? {}]));
    const details = new Set(recs.filter((r) => r.type === SRV).map((r) => r.name.toLowerCase()));
    for (const r of recs) {
      if (r.type === PTR && r.data.ptr && SERVICE.test(r.data.ptr)) {
        const about = r.data.ptr;
        const [, instance, type] = about.match(SERVICE)!;
        // Only that it exists was said; ask for the rest once.
        if (instance && ANNOUNCED[type.toLowerCase()] && !details.has(about.toLowerCase()) && !asked.has(about) && asked.size < 200) {
          asked.add(about);
          more.push(question([[about, SRV], [about, TXT]]));
        }
      }
      if (r.type === SRV) tell(r, texts.get(r.name.toLowerCase()) ?? {}, from);
    }
    return more;
  });

  function tell(r: Rec, text: Record<string, string>, from: string): void {
    const m = r.name.match(SERVICE);
    const known = m && ANNOUNCED[m[2].toLowerCase()];
    if (!known) return;
    const host = r.data.host?.toLowerCase() ?? '';
    // A router may pass on what another device said.
    const said = hosts.get(host);
    const address = said && mayContact(said, lan) ? said : from;
    const friendly = text.fn || text.ty || (known[0] === 'web' || known[0] === 'media' || known[0] === 'printer' || known[0] === 'home' ? m[1] : '');
    heard({
      address,
      name: tidy(friendly.replace(/^[0-9a-f]{12}@/i, '')) || tidy(host.replace(/\.local$/, '')) || undefined,
      ...(host.endsWith('.local') && { host: tidy(host.replace(/\.local$/, '')) }),
      services: known[0] === 'other' ? [] : [service(known, address, r.data.port, known[0] === 'web' ? m[1] : undefined)],
      ...(m[2].toLowerCase() === '_workstation' && { kind: 'computer' as const }),
    });
  }
}

// ---------------------------------------------------------------- UPnP

const UPNP: Array<[RegExp, DeviceKind, string]> = [
  [/InternetGatewayDevice/i, 'router', 'Router'], [/MediaRenderer|dial|ZonePlayer/i, 'media', 'Plays media'], [/MediaServer/i, 'media', 'Media library'], [/Printer/i, 'printer', 'Printing'], [/NetworkCamera|DigitalSecurityCamera/i, 'camera', 'Camera'], [/Basic:1/i, 'other', ''],
];
const tag = (xml: string, name: string): string => tidy(xml.match(new RegExp(`<${name}>([^<]{1,200})</${name}>`, 'i'))?.[1]?.replace(/&amp;/g, '&').replace(/&(apos|#39);/g, '’').replace(/&\w+;/g, ' '));

export function upnp(lan: Lan, heard: Heard, ms = 4000, read = readPage): Promise<void> {
  const seen = new Set<string>();
  const reading: Array<Promise<void>> = [];
  const search = (what: string) => Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${what}\r\n\r\n`);
  return askAll(lan, '239.255.255.250', 1900, [search('upnp:rootdevice'), search('ssdp:all')], ms, (data, from) => {
    const at = data.toString('utf8', 0, 2000).match(/^location:\s*(\S{1,300})/im)?.[1];
    if (!at || seen.has(at) || seen.size > 200) return;
    seen.add(at);
    let url: URL;
    try {
      url = new URL(at);
    } catch {
      return;
    }
    // A device describes itself, and nobody else.
    if (url.protocol !== 'http:' || url.hostname !== from) return;
    reading.push(
      read(lan, from, Number(url.port) || 80, url.pathname + url.search).then((page) => {
        const xml = page?.body ?? '';
        const type = tag(xml, 'deviceType');
        const [, kind, what] = UPNP.find(([re]) => re.test(type)) ?? [];
        if (!xml.includes('<device')) return;
        const model = [tag(xml, 'manufacturer').split(/[ ,]/)[0], tag(xml, 'modelName')].filter(Boolean).join(' ');
        heard({ address: from, name: tag(xml, 'friendlyName').replace(/\s*[-(]?\s*\d+\.\d+\.\d+\.\d+.*$/, '') || model || undefined, kind, services: kind && kind !== 'router' && what ? [{ kind: kind === 'phone' || kind === 'computer' ? 'other' : kind, name: what }] : [] });
      }),
    );
  }).then(async () => void (await Promise.all(reading)));
}

// ---------------------------------------------------------------- Windows computers and printers

export function windowsDevices(lan: Lan, heard: Heard, ms = 3000): Promise<void> {
  const id = `urn:uuid:${crypto.randomUUID()}`;
  const probe = Buffer.from(
    `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:wsa="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:wsd="http://schemas.xmlsoap.org/ws/2005/04/discovery"><soap:Header><wsa:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</wsa:To><wsa:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</wsa:Action><wsa:MessageID>${id}</wsa:MessageID></soap:Header><soap:Body><wsd:Probe/></soap:Body></soap:Envelope>`,
  );
  return askAll(lan, '239.255.255.250', 3702, [probe], ms, (data, from) => {
    const types = data.toString('utf8', 0, 6000).match(/<[\w-]*:?Types[^>]*>([^<]{1,500})</i)?.[1] ?? '';
    if (/Printer|PrintDevice/i.test(types)) heard({ address: from, kind: 'printer', services: [{ kind: 'printer', name: 'Printing' }] });
    else if (/Scan/i.test(types)) heard({ address: from, kind: 'printer', services: [{ kind: 'printer', name: 'Scanning' }] });
    else if (/NetworkVideoTransmitter/i.test(types)) heard({ address: from, kind: 'camera', services: [{ kind: 'camera', name: 'Camera' }] });
    else if (/Computer/i.test(types)) heard({ address: from, kind: 'computer', services: [] });
  });
}

// ---------------------------------------------------------------- a page of a device

export interface Page {
  status: number;
  server: string;
  body: string;
}

/** Reads the start of one page of one device. No redirects, no cookies, nothing sent but the question. */
export function readPage(lan: Lan, address: string, port: number, path = '/', secure = false, most = 48_000): Promise<Page | undefined> {
  if (!mayContact(address, lan)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    void (async () => {
      const lib = secure ? await import('node:https') : http;
      const req = lib.request(
        // Devices at home sign their own certificates, and only a title is read.
        { host: address, port, path, method: 'GET', timeout: 2500, localAddress: lan.address, agent: false, headers: { 'User-Agent': 'Chute', Accept: 'text/html,application/xml', Connection: 'close' }, ...(secure && { rejectUnauthorized: false }) } as http.RequestOptions,
        (res) => {
          const parts: Buffer[] = [];
          let size = 0;
          const done = () => resolve({ status: res.statusCode ?? 0, server: tidy(res.headers.server), body: Buffer.concat(parts).toString('utf8') });
          res.on('data', (d: Buffer) => {
            size += d.length;
            parts.push(d);
            if (size > most) res.destroy();
          });
          res.on('end', done);
          res.on('close', done);
          res.on('error', done);
        },
      );
      const end = setTimeout(() => req.destroy(), 5000);
      req.on('close', () => clearTimeout(end));
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(undefined));
      req.end();
    })();
  });
}
