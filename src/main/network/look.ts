import net from 'node:net';
import { Service } from '../../shared/network';
import { allAddresses, Lan, mayContact } from './addresses';
import { Finding, readPage } from './listen';
import { PORTS, service, tidy } from './services';

/** Runs so many at a time; small devices and routers do not like a flood. */
async function each<T>(items: T[], atOnce: number, stopped: () => boolean, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
    while (next < items.length && !stopped()) await work(items[next++]);
  }));
}

/** Knocks on one door. "refused" also means that somebody is there. */
export function knock(lan: Lan, address: string, port: number, ms: number, listenFor = 0): Promise<{ open: boolean; there: boolean; said: string }> {
  if (!mayContact(address, lan)) return Promise.resolve({ open: false, there: false, said: '' });
  return new Promise((resolve) => {
    const socket = net.connect({ host: address, port, localAddress: lan.address });
    let open = false;
    let there = false;
    let said = '';
    let timer = setTimeout(() => socket.destroy(), ms);
    socket.on('connect', () => {
      open = there = true;
      clearTimeout(timer);
      if (!listenFor) return socket.destroy();
      timer = setTimeout(() => socket.destroy(), listenFor);
      return undefined;
    });
    socket.on('data', (d) => {
      said = d.toString('latin1', 0, 200);
      socket.destroy();
    });
    socket.on('error', (e: NodeJS.ErrnoException) => (there ||= e.code === 'ECONNREFUSED'));
    socket.on('close', () => {
      clearTimeout(timer);
      resolve({ open, there, said });
    });
  });
}

/** Services that say who they are as soon as somebody comes in. */
const GREETS = new Set([21, 22, 3306, 5900]);

async function ask(lan: Lan, address: string, port: number): Promise<{ service: Service; name?: string } | undefined> {
  const { open, said } = await knock(lan, address, port, 700, GREETS.has(port) ? 900 : 0);
  if (!open) return undefined;
  const known = PORTS[port];
  if (!known[2]) {
    const what = port === 22 ? said.match(/^SSH-[\d.]+-(\S{1,40})/)?.[1]?.replace(/_/g, ' ') : port === 3306 ? said.match(/(\d+\.\d+\.\d+[\w.-]{0,30})/)?.[1] : undefined;
    return { service: service(known, address, port, what && `${known[1]}, ${tidy(what, 40)}`) };
  }
  const page = await readPage(lan, address, port, '/', known[2] === 'https');
  // Something else than a web page listens here.
  if (!page) return { service: { kind: known[0] === 'web' ? 'other' : known[0], name: known[0] === 'web' ? `Something on port ${port}` : known[1], port } };
  const title = tidy(page.body.match(/<title[^>]*>([^<]{1,200})/i)?.[1]?.replace(/&amp;/g, '&').replace(/&\w+;/g, ' '));
  const plain = /^(\d{3}\b|error|not found|unauthorized|forbidden|bad request|login|sign in|index|home|welcome|redirect|document moved|object moved)/i.test(title);
  return { service: service(known, address, port, known[0] === 'web' && title && !plain ? title : undefined), ...(title && !plain && { name: title }) };
}

/**
 * Looks for devices that did not say anything, and tries the well-known ports of those that are there.
 * `known`: addresses the system or a device already gave. `neighbours`: who the system has met by now.
 */
export async function look(lan: Lan, known: string[], neighbours: () => Promise<string[]>, heard: (f: Finding) => void, stopped: () => boolean): Promise<void> {
  const there = new Set(known.filter((a) => mayContact(a, lan)));
  // One knock is enough for the system to find out whether an address is in use.
  await each(allAddresses(lan), 64, stopped, async (a) => {
    if ((await knock(lan, a, 80, 350)).there) there.add(a);
  });
  for (const a of await neighbours()) if (mayContact(a, lan)) there.add(a);
  if (lan.gateway && mayContact(lan.gateway, lan)) there.add(lan.gateway);
  await each([...there], 8, stopped, async (address) => {
    const services: Service[] = [];
    let name: string | undefined;
    await each(Object.keys(PORTS).map(Number), 8, stopped, async (port) => {
      const found = await ask(lan, address, port).catch(() => undefined);
      if (!found) return;
      services.push(found.service);
      if (port === 80 || port === 443) name ??= found.name;
    });
    heard({ address, name, services: services.sort((a, b) => (a.port ?? 0) - (b.port ?? 0)) });
  });
}
