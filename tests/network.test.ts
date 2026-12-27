// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { allAddresses, isLocalHost, isPrivate, Lan, mayContact, pickLan } from '../src/main/network/addresses';
import { A, PTR, question, records, SRV, TXT } from '../src/main/network/dns';
import { kindOf, PORTS, service, tidy } from '../src/main/network/services';
import { devicesFor, NetworkDevice } from '../src/shared/network';

const lan: Lan = { address: '192.168.1.20', bits: 24, gateway: '192.168.1.1' };

describe('what may be contacted', () => {
  it('only private addresses of the network the computer is in', () => {
    for (const yes of ['192.168.1.1', '192.168.1.254']) expect(mayContact(yes, lan), yes).toBe(true);
    for (const no of ['192.168.1.20', '192.168.1.0', '192.168.1.255', '192.168.2.1', '10.0.0.1', '8.8.8.8', '127.0.0.1', '169.254.1.1', '0.0.0.0', '224.0.0.251', '192.168.1.1.nl', '192.168.001.5', '3232235777', '0xc0a80101', '', 'router', '::1']) expect(mayContact(no, lan), no).toBe(false);
  });
  it('nothing at all from a public address, and at most 1,024 in a large network', () => {
    expect(allAddresses({ address: '84.12.3.4', bits: 24 })).toEqual([]);
    expect(mayContact('84.12.3.5', { address: '84.12.3.4', bits: 24 })).toBe(false);
    expect(allAddresses(lan)).toHaveLength(253);
    const large = allAddresses({ address: '10.20.33.7', bits: 8 });
    expect([large.length, large[0], large.at(-1)]).toEqual([1021, '10.20.32.1', '10.20.35.254']);
    expect(mayContact('10.20.36.1', { address: '10.20.33.7', bits: 8 })).toBe(false);
  });
  it('knows private from public', () => {
    expect(['10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.0.1'].every(isPrivate)).toBe(true);
    expect(['172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', '100.64.0.1'].some(isPrivate)).toBe(false);
  });
  it('takes the real card and never a VPN', () => {
    const card = (address: string, netmask = '255.255.255.0') => [{ address, netmask, family: 'IPv4', internal: false, mac: '', cidr: null }] as never;
    const cards = { 'NordLynx': card('10.5.0.2'), 'vEthernet (WSL)': card('172.20.0.1'), 'Ethernet 2': card('192.168.1.20'), wg0: card('10.9.0.2') };
    expect(pickLan([{ name: 'NordLynx', gateway: '10.5.0.1' }, { name: 'Ethernet 2', gateway: '192.168.1.1' }], cards)).toEqual({ name: 'Ethernet 2', ...lan });
    expect(pickLan([{ name: 'NordLynx', gateway: '10.5.0.1' }, { name: 'wg0', gateway: '10.9.0.1' }], cards)).toBeUndefined();
  });
  it('knows a local name in a link', () => {
    for (const yes of ['nas', 'nas.local', '192.168.1.5', 'fritz.box.home.arpa', '[fe80::1]', 'NAS.LAN']) expect(isLocalHost(yes), yes).toBe(true);
    for (const no of ['example.com', 'localhost', '127.0.0.1', '8.8.8.8', '', 'local.example.com']) expect(isLocalHost(no), no).toBe(false);
  });
});

/** An answer as a device would send it. */
const name = (n: string) => Buffer.concat([...n.split('.').flatMap((l) => [Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)]), Buffer.from([0])]);
const rec = (n: Buffer, type: number, data: Buffer) => {
  const h = Buffer.alloc(10);
  h.writeUInt16BE(type, 0);
  h.writeUInt16BE(1, 2);
  h.writeUInt16BE(data.length, 8);
  return Buffer.concat([n, h, data]);
};
const answer = (...recs: Buffer[]) => {
  const h = Buffer.alloc(12);
  h.writeUInt8(0x84, 2);
  h.writeUInt16BE(recs.length, 6);
  return Buffer.concat([h, ...recs]);
};

describe('what devices say', () => {
  it('reads an announcement, also with shortened names', () => {
    const srv = Buffer.concat([Buffer.from([0, 0, 0, 0, 0x02, 0x77]), name('nas.local')]);
    const txt = Buffer.from('\x07ty=Lab1\x04a=b=c', 'latin1').subarray(0, 12);
    const packet = answer(rec(name('_ipp._tcp.local'), PTR, Buffer.concat([Buffer.from([4]), Buffer.from('Lab1'), Buffer.from([0xc0, 12])])), rec(name('Lab1._ipp._tcp.local'), SRV, srv), rec(name('Lab1._ipp._tcp.local'), TXT, txt), rec(name('nas.local'), A, Buffer.from([192, 168, 1, 9])));
    expect(records(packet).map((r) => r.data)).toEqual([{ ptr: 'Lab1._ipp._tcp.local' }, { port: 631, host: 'nas.local' }, { text: { ty: 'Lab1', a: 'b' } }, { address: '192.168.1.9' }]);
    expect(question([['_http._tcp.local', PTR]]).length).toBe(12 + name('_http._tcp.local').length + 4);
  });
  it('survives broken and hostile ones', () => {
    const loop = answer(rec(Buffer.from([0xc0, 12]), PTR, Buffer.from([0xc0, 12])));
    for (const bad of [Buffer.alloc(0), Buffer.alloc(5), loop, answer(rec(name('a'), PTR, Buffer.from([63, 1]))), Buffer.concat([answer(rec(name('a.b'), A, Buffer.from([1, 2, 3, 4]))).subarray(0, 20)]), Buffer.from('GET / HTTP/1.1\r\n\r\n')]) expect(() => records(bad)).not.toThrow();
    for (let i = 0; i < 300; i++) expect(() => records(Buffer.from(Array.from({ length: 80 }, (_, k) => (k === 2 ? 0x84 : (i * 31 + k * k * 17) % 256))))).not.toThrow();
    const huge = Buffer.alloc(12);
    huge.writeUInt8(0x84, 2);
    huge.writeUInt16BE(65535, 6);
    expect(records(huge)).toEqual([]);
    expect(tidy('Living\u202Eroom\n\u0007 TV'.padEnd(200, 'x'))).toBe('Living room TV'.padEnd(200, 'x').slice(0, 60));
  });
  it('says what is behind a port', () => {
    expect(service(PORTS[443], '192.168.1.5', 443)).toEqual({ kind: 'web', name: 'Web page', port: 443, url: 'https://192.168.1.5/' });
    expect(service(PORTS[8123], '192.168.1.5', 8123).url).toBe('http://192.168.1.5:8123/');
    expect(service(PORTS[445], '192.168.1.5', 445).path).toBe('\\\\192.168.1.5');
    expect(Object.keys(PORTS).length).toBeGreaterThan(35);
    expect(kindOf([service(PORTS[80], 'x', 80), service(PORTS[9100], 'x', 9100)])).toBe('printer');
    expect([kindOf([]), kindOf([service(PORTS[22], 'x', 22)])]).toEqual(['other', 'computer']);
  });
});

it('tells a task only about the devices it is about', () => {
  const device = (name: string, kind: NetworkDevice['kind'], address: string, given?: string): NetworkDevice => ({ id: name, name, given, kind, address, services: [], firstSeen: 0, lastSeen: 0 });
  const all = [device('DS220', 'files', '192.168.1.5', 'Family storage'), device('HP LaserJet', 'printer', '192.168.1.6'), device('Noor’s phone', 'phone', '192.168.1.7'), device('Living Room', 'media', '192.168.1.8')];
  const names = (p: string) => devicesFor(p, all).map((d) => d.name);
  expect([names('Put this on the NAS'), names('Print this'), names('Copy it to family storage'), names('Open 192.168.1.8'), names('Write a mail to Noor'), names('Clean up the living room list')]).toEqual([['DS220'], ['HP LaserJet'], ['DS220'], ['Living Room'], [], ['Living Room']]);
});
