// @vitest-environment node
/** The process that talks to the network, with a pretend network around it. */
import { EventEmitter } from 'node:events';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';

const { calls, net } = vi.hoisted(() => ({ calls: [] as string[], net: { router: 'aabbccddeeff', ms: 5 } }));
vi.mock('../../src/main/network/system', async (original) => ({
  ...(await original<typeof import('../../src/main/network/system')>()),
  surroundings: async () => ({ lan: { address: '192.168.1.20', bits: 24, gateway: '192.168.1.1' }, neighbours: { '192.168.1.1': net.router }, isPublic: false, inUse: [] }),
}));
vi.mock('../../src/main/network/listen', () => {
  const listens = (name: string) => async (_lan: unknown, heard: (f: object) => void) => {
    calls.push(name);
    await new Promise((r) => setTimeout(r, net.ms));
    heard({ address: '192.168.1.5', services: [] });
  };
  return { bonjour: listens('bonjour'), upnp: listens('upnp'), windowsDevices: listens('windows') };
});
vi.mock('../../src/main/network/look', () => ({ look: async () => void (calls.push('look'), await new Promise((r) => setTimeout(r, 60))) }));

import { networkId } from '../../src/main/network/system';

const port = Object.assign(new EventEmitter(), { postMessage: (m: { is: string }) => void said.push(m.is) });
const said: string[] = [];
const home = networkId({ lan: { address: '', bits: 24, gateway: 'r' }, neighbours: { r: 'aabbccddeeff' } })!;
const tell = (data: object) => port.emit('message', { data });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeAll(async () => {
  (process as unknown as { parentPort: unknown }).parentPort = port;
  await import('../../src/main/network/process');
});
beforeEach(() => {
  calls.length = said.length = 0;
  Object.assign(net, { router: 'aabbccddeeff', ms: 5 });
});

it('contacts nobody in another network than the one the user allowed', async () => {
  net.router = '999999999999';
  tell({ do: 'listen', on: home });
  await wait(20);
  tell({ do: 'look', on: home, known: [] });
  await wait(20);
  expect([calls, said]).toEqual([[], ['where', 'done', 'where', 'done']]);
  net.router = 'aabbccddeeff';
  tell({ do: 'listen', on: home });
  await wait(40);
  expect(calls).toEqual(['bonjour', 'upnp', 'windows']);
});

it('a round that was replaced does not end the next one', async () => {
  net.ms = 30;
  tell({ do: 'listen', on: home });
  await wait(10);
  tell({ do: 'look', on: home, known: [] });
  await wait(40);
  expect(said).toEqual(['where', 'where']);
  await wait(50);
  expect(said).toEqual(['where', 'where', 'where', 'done']);
});
