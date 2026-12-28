// @vitest-environment node
/** Pretend devices on this computer, and pretend answers from the network. Nothing real is contacted. */
import { EventEmitter } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sockets: Array<EventEmitter & { sent: Array<{ port: number; group: string; text: string }>; bound?: unknown }> = [];
vi.mock('node:dgram', () => ({
  default: {
    createSocket: () => {
      const s = Object.assign(new EventEmitter(), {
        sent: [] as Array<{ port: number; group: string; text: string }>, bound: undefined as unknown,
        bind(o: unknown, done: () => void) { this.bound = o; setTimeout(done); }, setMulticastInterface() {}, setMulticastTTL() {}, close(done: () => void) { done(); },
        send(m: Buffer, port: number, group: string) { this.sent.push({ port, group, text: m.toString('latin1') }); },
      });
      sockets.push(s);
      return s;
    },
  },
}));
// The pretend devices live on 127.0.0.x, which the real check rightly refuses.
vi.mock('../../src/main/network/addresses', async (original) => {
  const real = await original<typeof import('../../src/main/network/addresses')>();
  const pretend = (a: string, lan: { address: string }) => lan.address === '127.0.0.1' && /^127\.0\.0\.[2-9]$/.test(a);
  return { ...real, mayContact: (a: string, lan: never) => pretend(a, lan) || real.mayContact(a, lan), allAddresses: (lan: { address: string }) => (lan.address === '127.0.0.1' ? ['127.0.0.2', '127.0.0.3', '127.0.0.4'] : real.allAddresses(lan as never)) };
});

import { LocalStore } from '../../src/main/db/store';
import { bonjour, Finding, upnp } from '../../src/main/network/listen';
import { look } from '../../src/main/network/look';
import { FromScanner, ToScanner } from '../../src/main/network/process';
import { addFindings, NetworkService } from '../../src/main/network/service';
import { macRouters, macRoutes, networkId, Surroundings } from '../../src/main/network/system';
import { hostsOf } from '../../src/main/permissions/needs';
import { Permissions } from '../../src/main/permissions/permissions';
import { resetWireMemory } from '../../src/main/ai/wire';
import { ALWAYS } from '../../src/shared/approval';
import { SimDesktop, startSim } from './simDesktop';

const home = { address: '192.168.1.20', bits: 24, gateway: '192.168.1.1' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => void (sockets.length = 0));

describe('listening', () => {
  const label = (s: string) => Buffer.concat([...s.split('.').flatMap((l) => [Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)]), Buffer.from([0])]);
  const record = (name: string, type: number, data: Buffer) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt16BE(data.length, 8); return Buffer.concat([label(name), h, data]); };
  const reply = (...r: Buffer[]) => { const h = Buffer.alloc(12); h.writeUInt8(0x84, 2); h.writeUInt16BE(r.length, 6); return Buffer.concat([h, ...r]); };
  const srv = (port: number, host: string) => { const b = Buffer.alloc(6); b.writeUInt16BE(port, 4); return Buffer.concat([b, label(host)]); };

  it('hears Bonjour, asks on for details, and only counts its own network', async () => {
    const found: Finding[] = [];
    const done = bonjour(home, (f) => found.push(f), 300);
    await wait(20);
    const [s] = sockets;
    expect(s.bound).toEqual({ address: '192.168.1.20', port: 0 });
    expect(new Set(s.sent.map((m) => `${m.group}:${m.port}`))).toEqual(new Set(['224.0.0.251:5353']));
    const before = s.sent.length;
    s.emit('message', reply(record('_smb._tcp.local', 12, label('Tower._smb._tcp.local'))), { address: '192.168.1.5' });
    expect(s.sent.slice(before).map((m) => m.text).join()).toContain('Tower');
    s.emit('message', reply(record('Tower._smb._tcp.local', 33, srv(445, 'tower.local')), record('tower.local', 1, Buffer.from([192, 168, 1, 5]))), { address: '192.168.1.1' });
    s.emit('message', reply(record('Evil._http._tcp.local', 33, srv(80, 'evil.local')), record('evil.local', 1, Buffer.from([8, 8, 8, 8]))), { address: '192.168.1.6' });
    s.emit('message', reply(record('Far._http._tcp.local', 33, srv(80, 'far.local'))), { address: '10.0.0.9' });
    await done;
    expect(found).toEqual([
      { address: '192.168.1.5', name: 'tower', host: 'tower', services: [{ kind: 'files', name: 'Shared folders', port: 445, path: '\\\\192.168.1.5' }] },
      { address: '192.168.1.6', name: 'Evil', host: 'evil', services: [{ kind: 'web', name: 'Evil', port: 80, url: 'http://192.168.1.6/' }] },
    ]);
  });

  it('reads the description of a UPnP device only from that device itself', async () => {
    const found: Finding[] = [];
    const read = vi.fn(async () => ({ status: 200, server: '', body: '<root><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>Living &amp; Room - 192.168.1.8</friendlyName><manufacturer>Sonos, Inc.</manufacturer></device></root>' }));
    const done = upnp(home, (f) => found.push(f), 300, read);
    await wait(20);
    const say = (location: string, address: string) => sockets[0].emit('message', Buffer.from(`HTTP/1.1 200 OK\r\nLOCATION: ${location}\r\n\r\n`), { address });
    say('http://192.168.1.8:1400/xml/device.xml', '192.168.1.8');
    say('http://192.168.1.8:1400/xml/device.xml', '192.168.1.8');
    for (const trick of ['http://192.168.1.1/admin?reboot=1', 'http://8.8.8.8/x', 'file:///etc/passwd', 'https://192.168.1.9/x', 'nonsense']) say(trick, '192.168.1.9');
    await done;
    expect(read.mock.calls.map((c: unknown[]) => c.slice(1))).toEqual([['192.168.1.8', 1400, '/xml/device.xml']]);
    expect(found).toEqual([{ address: '192.168.1.8', name: 'Living & Room', kind: 'media', services: [{ kind: 'media', name: 'Plays media' }] }]);
  });
});

// A Mac has no 127.0.0.2 by itself.
describe.skipIf(process.platform === 'darwin')('looking further', () => {
  const open: net.Server[] = [];
  const listen = (s: net.Server, port: number, host: string) => new Promise<boolean>((r) => { s.once('error', () => r(false)); s.listen(port, host, () => (open.push(s), r(true))); });
  afterEach(async () => { await Promise.all(open.splice(0).map((s) => new Promise((r) => s.close(r)))); });

  it('finds web pages and databases by name, sends no more than a greeting, and stops when told', async () => {
    const heard: string[] = [];
    const web = http.createServer((q, r) => (heard.push(`${q.method} ${q.url} ${q.headers.authorization ?? ''}`), r.end('<html><title>Family photos</title>')));
    const db = net.createServer((c) => { c.on('data', (d) => heard.push(`mysql got ${d.length}`)); c.on('error', () => {}); c.write('J\0\0\0\n8.0.36-log\0rest'); });
    const pg = net.createServer((c) => { c.on('data', (d) => heard.push(`postgres got ${d.length}`)); c.on('error', () => {}); });
    const ok = [await listen(web, 8080, '127.0.0.2'), await listen(db, 3306, '127.0.0.3'), await listen(pg, 5432, '127.0.0.3')];
    expect(ok).toEqual([true, true, true]);
    const found: Finding[] = [];
    await look({ address: '127.0.0.1', bits: 24 }, [], async () => ['127.0.0.2', '127.0.0.3', '8.8.8.8'], (f) => found.push(f), () => false);
    const at = (a: string) => found.find((f) => f.address === a)?.services;
    expect(at('127.0.0.2')).toContainEqual({ kind: 'web', name: 'Family photos', port: 8080, url: 'http://127.0.0.2:8080/' });
    expect(at('127.0.0.3')).toEqual(expect.arrayContaining([{ kind: 'database', name: 'MySQL, 8.0.36-log', port: 3306 }, { kind: 'database', name: 'PostgreSQL', port: 5432 }]));
    expect(found.some((f) => f.address === '8.8.8.8')).toBe(false);
    expect(heard).toEqual(['GET / ']);
    const none: Finding[] = [];
    await look({ address: '127.0.0.1', bits: 24 }, ['127.0.0.2'], async () => [], (f) => none.push(f), () => true);
    expect(none).toEqual([]);
  }, 20_000);
});

describe('the list', () => {
  const surroundings = (gateway = '192.168.1.1', mac = 'aabbccddeeff', more: Partial<Surroundings> = {}): Surroundings => ({ lan: { ...home, gateway }, neighbours: { [gateway]: mac, '192.168.1.5': '001122334455' }, label: 'Home', isPublic: false, inUse: [], ...more });
  let here: Surroundings;
  let asked: string[];
  let finds: Finding[];
  let appeared: string[];
  const nas: Finding = { address: '192.168.1.5', name: 'Tower', services: [{ kind: 'files', name: 'Shared folders', port: 445, path: '\\\\192.168.1.5' }] };
  async function service(store?: LocalStore) {
    store ??= new LocalStore(null);
    await store.init();
    const n = new NetworkService({
      store, changed: () => {}, appeared: (d) => appeared.push(...d.map((x) => x.name)), now: () => 1000,
      scanner: () => {
        const e = new EventEmitter();
        const say = (m: FromScanner) => e.emit('message', m);
        return Object.assign(e, { kill: () => {}, postMessage: (m: ToScanner) => { asked.push(m.do); setTimeout(() => { say({ is: 'where', here }); if ('on' in m && m.on === networkId(here)) for (const finding of finds) say({ is: 'found', finding }); say({ is: 'done' }); }); } }) as never;
      },
    });
    return { n, store };
  }
  const settle = () => wait(40);
  beforeEach(() => { here = surroundings(); asked = []; finds = [nas]; appeared = []; });

  it('does nothing until it is on, and nothing but naming the network until the user says yes', async () => {
    const { n } = await service();
    n.begin();
    await n.listen();
    await n.look();
    expect(asked).toEqual([]);
    await n.handle({ do: 'on', on: true });
    await settle();
    await n.look();
    expect(asked.every((a) => a === 'where')).toBe(true);
    const state = n.state();
    expect(state.here).toMatchObject({ label: 'Home', allowed: undefined, devices: [] });
    await n.handle({ do: 'allow', id: state.here!.id, yes: true });
    await settle();
    expect(asked.at(-1)).toBe('listen');
    expect(n.state().here!.devices.map((d) => [d.name, d.kind])).toEqual([['Tower', 'files']]);
    n.end();
  });

  it('asks again in another network, also one with the same name and addresses', async () => {
    const { n } = await service();
    await n.handle({ do: 'on', on: true });
    await settle();
    await n.handle({ do: 'allow', id: n.state().here!.id, yes: true });
    await settle();
    here = surroundings('192.168.1.1', '999999999999');
    asked = [];
    await n.listen();
    expect(n.state().here).toMatchObject({ allowed: undefined, devices: [] });
    expect(n.at('192.168.1.5')).toEqual([]);
    expect(n.state().earlier).toMatchObject([{ label: 'Home', devices: 1 }]);
    n.end();
  });

  it('keeps names, tells about new devices only when wanted, and believes nothing from outside', async () => {
    const { n } = await service();
    await n.handle({ do: 'on', on: true });
    await settle();
    await n.handle({ do: 'allow', id: n.state().here!.id, yes: true });
    await settle();
    const { id } = n.state().here!.devices[0];
    await n.handle({ do: 'rename', id, name: 'Family storage' });
    finds = [nas, { address: '192.168.1.9', name: 'New TV', services: [] }, { address: '8.8.8.8', name: 'Trick', services: [] }];
    await n.listen();
    expect(appeared).toEqual([]);
    expect(n.state().here!.devices.map((d) => d.given ?? d.name)).toEqual(['Family storage', 'New TV']);
    await n.handle({ do: 'news', on: true });
    finds = [{ address: '192.168.1.10', name: 'Printer', services: [] }];
    await n.listen();
    expect(appeared).toEqual(['Printer']);
    expect(n.at('family-storage.local')).toEqual([{ id: `net:${id}`, name: 'Family storage' }]);
    expect(n.forTask('Put it on the NAS', () => true)).toEqual(['Family storage (storage, 192.168.1.5): Shared folders at \\\\192.168.1.5']);
    expect(n.forTask('Put it on the NAS', () => false)).toEqual([]);
    await n.handle({ do: 'on', on: false });
    expect(n.forTask('Put it on the NAS', () => true)).toEqual([]);
    n.end();
  });

  it('recognizes a device by its hardware when the address changes', () => {
    const first = addFindings([], [nas], 1);
    const known = addFindings(first.devices, [{ ...nas, mac: '001122334455' }], 2);
    expect([known.devices.length, known.fresh.length]).toEqual([1, 0]);
    const moved = addFindings(known.devices, [{ ...nas, address: '192.168.1.77', mac: '001122334455' }], 3);
    expect(moved.devices).toMatchObject([{ address: '192.168.1.77', firstSeen: 1, lastSeen: 3 }]);
    expect(addFindings([], [{ address: '192.168.1.1', services: [{ kind: 'web', name: 'x' }] }], 1, '192.168.1.1').devices[0].kind).toBe('router');
  });
});

describe('which network and which device', () => {
  const f = (address: string, name: string, mac?: string, host?: string): Finding & { mac?: string } => ({ address, name, services: [{ kind: 'web', name: 'Page', port: 80, url: `http://${address}/` }], ...(mac && { mac }), ...(host && { host }) });
  const [camMac, nasMac] = ['001122334455', 'aaaaaaaaaaaa'];

  it('recognizes no network before its router is known, and finds the router of a Mac behind a VPN', () => {
    const lan = { address: '192.168.1.20', bits: 24, gateway: '192.168.1.1' };
    expect([networkId({ lan, neighbours: {} }), networkId({ lan: { address: '192.168.1.20', bits: 24 }, neighbours: { '192.168.1.1': camMac } }), networkId({ lan: undefined, neighbours: {} })]).toEqual([undefined, undefined, undefined]);
    expect(networkId({ lan, neighbours: { '192.168.1.1': camMac } })).not.toBe(networkId({ lan, neighbours: { '192.168.1.1': nasMac } }));
    expect(macRoutes('Destination  Gateway  Flags  Netif Expire\ndefault            10.8.0.1           UGScg                utun4\ndefault            192.168.1.1        UGScIg                 en0\ndefault            link#14            UCSI            bridge100      !\n127                127.0.0.1          UCS                   lo0\n'))
      .toEqual([{ gateway: '10.8.0.1', name: 'utun4' }, { gateway: '192.168.1.1', name: 'en0' }]);
  });

  it('finds the router in the settings of a Mac that hides the devices nearby, also behind a VPN', () => {
    const one = (extra: string) => `<dictionary> {\n  ARPResolvedHardwareAddress : ${extra}\n  InterfaceName : en0\n}\n`;
    const settings = `<dictionary> {\n  Addresses : <array> {\n    0 : 10.8.0.2\n  }\n  InterfaceName : utun4\n}\n${one('0:11:22:33:44:55\n  ARPResolvedIPAddress : 192.168.1.1')}${one('00:00:00:00:00:00\n  ARPResolvedIPAddress : 192.168.7.1')}`;
    expect(macRouters(settings)).toEqual({ '192.168.1.1': camMac });
    expect(macRouters('  No such key\n')).toEqual({});
    const lan = { address: '192.168.1.20', bits: 24, gateway: '192.168.1.1' };
    expect(networkId({ lan, neighbours: macRouters(settings) })).toBe(networkId({ lan, neighbours: { '192.168.1.1': camMac } }));
  });

  it('a device keeps its id, so a rule about it stays, and is one device with and without its hardware address', () => {
    const first = addFindings([], [f('192.168.1.5', 'Camera')], 1).devices;
    const known = addFindings(first, [f('192.168.1.5', 'Camera', camMac)], 2);
    expect(known.devices).toMatchObject([{ id: first[0].id, mac: camMac }]);
    for (const [later, address] of [[f('192.168.1.5', 'Camera'), '192.168.1.5'], [f('192.168.1.9', 'Camera', camMac), '192.168.1.9']] as const) {
      const next = addFindings(known.devices, [later], 3);
      expect([next.fresh.length, next.devices.map((d) => [d.id, d.address, d.services[0].url])]).toEqual([0, [[first[0].id, address, `http://${address}/`]]]);
    }
    // It moved, and only its new address was seen at first.
    const twice = addFindings(known.devices, [f('192.168.1.9', 'Camera')], 3);
    expect(twice.devices).toHaveLength(2);
    const once = addFindings(twice.devices, [f('192.168.1.9', 'Camera', camMac)], 4);
    expect([once.devices.map((d) => d.id), once.same]).toEqual([[first[0].id], [[twice.fresh[0].id, first[0].id]]]);
  });

  it('an address belongs to one device at a time', () => {
    const nas = addFindings([], [f('192.168.1.5', 'NAS', nasMac)], 1).devices;
    const both = addFindings(nas, [f('192.168.1.5', 'Camera', camMac)], 2).devices;
    expect(both.map((d) => [d.name, d.address, d.services[0].url])).toEqual([['NAS', '', undefined], ['Camera', '192.168.1.5', 'http://192.168.1.5/']]);
  });

  it('finds a device by every name it has on the network, also while looking around is off', async () => {
    const store = new LocalStore(null);
    await store.init();
    const device = { id: 'abc', name: 'Family photos', host: 'diskstation', kind: 'files', address: '192.168.1.5', services: [], firstSeen: 1, lastSeen: 1 };
    store.setSettingValue('network', { on: false, news: false, nets: { home: { label: 'Home', allowed: true, devices: [device] } } });
    const n = new NetworkService({ store, changed: () => {}, appeared: () => {}, scanner: () => { throw new Error('not now'); } });
    for (const name of ['192.168.1.5', 'diskstation', 'DISKSTATION.local', 'diskstation.fritz.box', 'family-photos.home.arpa', '[::ffff:192.168.1.5]', '[::ffff:c0a8:105]']) expect(n.at(name), name).toEqual([{ id: 'net:abc', name: 'Family photos' }]);
    expect([n.at('other'), n.forTask('Put it on the NAS', () => true)]).toEqual([[], []]);
    expect(hostsOf({ type: 'open_url', url: 'http://[::ffff:192.168.1.5]/' }, undefined)).toEqual(['192.168.1.5']);
  });

  it('two entries that are one device keep the strictest rule', async () => {
    const store = new LocalStore(null);
    await store.init();
    const p = new Permissions(store);
    p.save({ kind: 'device', target: 'net:new', answer: 'never', name: 'Camera' });
    p.save({ kind: 'device', target: 'net:old', answer: 'yes', name: 'Camera' });
    p.moved('net:new', 'net:old');
    expect(p.list().filter((r) => r.kind === 'device')).toMatchObject([{ target: 'net:old', answer: 'never' }]);
    p.moved('net:unknown', 'net:old');
    expect(p.list().filter((r) => r.kind === 'device')).toHaveLength(1);
  });
});

describe('devices and permissions', () => {
  beforeEach(() => resetWireMemory());
  it('sees which device an action goes to', () => {
    const call = (args: Record<string, unknown>) => hostsOf({ type: 'mcp_call', serverId: 'x', toolName: 'y', arguments: args }, undefined);
    expect(hostsOf({ type: 'open_url', url: 'http://192.168.1.1/admin' }, undefined)).toEqual(['192.168.1.1']);
    expect(hostsOf({ type: 'open_url', url: 'https://example.com' }, undefined)).toEqual([]);
    expect(hostsOf({ type: 'open_file', path: '\\\\nas\\photos\\a.jpg' }, undefined)).toEqual(['nas']);
    expect([call({ q: { dsn: 'see http://db.local:8080/x' } }), call({ host: '192.168.1.9' }), call({ text: 'version 1.2.3' })]).toEqual([['db.local'], ['192.168.1.9'], []]);
  });

  it('keeps an address the user gives, and puts it before the one it found itself', async () => {
    const desktop = new SimDesktop([{ app: 'opera', title: 'x', controls: [] }]);
    const kept = 'Home Assistant is at https://ha.example.nl';
    const done = { summary: 'x', done: true, answer: 'ok', actions: [] };
    const s = await startSim({
      desktop, plans: [{ ...done, actions: [{ type: 'remember', content: kept, category: 'fact' }] }, done],
      hooks: { devicesFor: () => ['Hub (smart home, 192.168.1.5): Home Assistant at http://192.168.1.5:8123/'] },
    });
    await s.orchestrator.runCommand({ prompt: 'Home Assistant is also at ha.example.nl', mode: 'hybrid', dryRun: false });
    await s.orchestrator.runCommand({ prompt: 'Turn on the lights', mode: 'hybrid', dryRun: false });
    const [first, next] = [s.plans()[0], s.plans().at(-1)!];
    expect(first.system).toMatch(/gives the address of a site or device.+"remember"/);
    expect(next.user).toContain(kept);
    expect(next.user).toMatch(/An address from the user or from USER MEMORY goes before these/);
  });

  it('asks once about a device, by its name, and keeps the answer', async () => {
    const asked: string[] = [];
    const desktop = new SimDesktop([{ app: 'chrome', title: 'x', controls: [] }]);
    const go = { summary: 'Open', done: false, actions: [{ type: 'open_url', url: 'http://192.168.1.5:5000/' }] };
    const s = await startSim({
      desktop, plans: [go, { ...go, done: true, answer: 'ok' }, { summary: 'x', done: true, answer: 'ok', actions: [] }],
      hooks: {
        devicesFor: (p) => (/nas/i.test(p) ? ['Tower (storage, 192.168.1.5)'] : []),
        onSessionEvent: (e) => { if (e.pendingQuestion) { asked.push(e.pendingQuestion.question); const { id } = e.pendingQuestion; setTimeout(() => s.orchestrator.answerQuestion(id, ALWAYS), 5); } },
      },
    });
    const { permissions } = s.orchestrator.rules;
    permissions.deviceAt = (h) => (h === '192.168.1.5' ? [{ id: 'net:abc', name: 'Tower' }] : []);
    await s.orchestrator.runCommand({ prompt: 'Open the page of my NAS', mode: 'hybrid', dryRun: false });
    expect(asked).toEqual(['May Chute use Tower?']);
    expect(permissions.list()[0]).toMatchObject({ kind: 'device', target: 'net:abc', answer: 'yes', name: 'Tower' });
    expect(s.plans()[0].user).toContain('- Tower (storage, 192.168.1.5)');
    permissions.save({ kind: 'device', target: 'net:abc', answer: 'never' });
    expect((await permissions.check({ type: 'fetch_url', url: 'http://192.168.1.5/' }, undefined))[0]).toMatchObject({ answer: 'never', reason: 'It never uses Tower.' });
  });
});
