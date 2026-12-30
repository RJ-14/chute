// @vitest-environment node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mayReach, pageHeaders, pickSource } from '../src/main/extensions/page';
import { ExtensionHostLike, ExtensionService, ServiceDeps } from '../src/main/extensions/service';
import { Device, ExtensionEvent, ExtensionManifest } from '../src/shared/extensions';

const MANIFEST: ExtensionManifest = { id: 'sample', name: 'Sample', version: '1.0.0', api: 1, connect: ['wss://meet.example', 'https://a.example'], links: [] };
const TABLET: Device = { id: 'tablet-01', name: 'Tablet', addedAt: 1 };

describe('the page of an extension', () => {
  it('gets strict rules', () => {
    expect(pageHeaders(MANIFEST, 'index.html')).toEqual({
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src wss://meet.example https://a.example; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    expect(pageHeaders({ ...MANIFEST, connect: [] }, 'index.html')['content-security-policy']).toContain("connect-src 'none'");
  });
  it.each([['a.js', 'text/javascript; charset=utf-8'], ['a.css', 'text/css; charset=utf-8'], ['a.svg', 'image/svg+xml'], ['a.png', 'image/png'], ['a.woff2', 'font/woff2'], ['a.wasm', 'application/wasm'], ['a.exe', 'application/octet-stream']])('serves %s as %s', (file, type) =>
    expect(pageHeaders(MANIFEST, file)['content-type']).toBe(type));
  it('reaches only itself and the addresses it named', () => {
    for (const url of ['chute-extension://app/x.js', 'wss://meet.example/room', 'https://a.example/', 'blob:chute-extension://app/1', 'data:image/png;base64,AA']) expect(mayReach(MANIFEST, url), url).toBe(true);
    for (const url of ['https://meet.example/', 'https://b.example/', 'https://a.example.evil.com/', 'http://a.example/', 'file:///etc/passwd', 'ws://127.0.0.1:3847', 'chute-extension://other/', 'x']) expect(mayReach(MANIFEST, url), url).toBe(false);
  });
  it('sees the screen it may see, and no other in its place', () => {
    const sources = [{ display_id: '7' }];
    expect(pickSource(sources, '7', 2)).toBe(sources[0]);
    for (const id of [undefined, '', '8']) expect(pickSource(sources, id, 1)).toBeUndefined();
    const nameless = [{ display_id: '' }];
    expect([pickSource(nameless, '7', 1), pickSource(nameless, '7', 2), pickSource(nameless, undefined, 1)]).toEqual([nameless[0], undefined, undefined]);
  });
  it('has a preload without imports of its own', () => {
    const text = fs.readFileSync('src/preload/extension.ts', 'utf8');
    expect([...text.matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map((m) => m[1])).toEqual(['electron']);
  });
});

describe('an extension', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());

  function start(o: { on?: boolean; load?: ServiceDeps['load'] } = {}) {
    const hosts: Array<ExtensionHostLike & { log: string[]; events: ExtensionEvent[]; died: () => void }> = [];
    const w = { on: o.on ?? true, devices: [TABLET], bar: [] as string[], pointer: [] as string[], changes: 0, disconnect: () => {} };
    const service = new ExtensionService({
      load: o.load ?? (() => ({ manifest: MANIFEST, files: new Map() })),
      createHost: (_ext, _gate, died) => {
        const log: string[] = [];
        const events: ExtensionEvent[] = [];
        const host = { log, events, died, start: () => void log.push('start'), stop: () => void log.push('stop'), openSettings: () => void log.push('settings'), send: (e: ExtensionEvent) => void events.push(e) };
        hosts.push(host);
        return host;
      },
      bar: { show: async (name) => void w.bar.push(name), hide: () => void w.bar.push('-'), ask: async () => true, cancelAsk: () => {}, onDisconnect: () => {} },
      settings: { on: () => w.on, setOn: (on) => void (w.on = on), devices: () => w.devices, saveDevices: (d) => void (w.devices = d) },
      changed: () => void w.changes++,
      gate: {
        busy: () => false, run: async () => ({ status: 'idle' }), note: () => true, stop: () => {}, undo: async () => ({ ok: true, message: '' }), answer: () => true, perform: async () => {}, pointer: async (p) => void w.pointer.push(p.phase),
        screens: () => [{ id: '1', name: 'Main', width: 10, height: 10 }], toScreen: (_id, x, y) => ({ x, y }), previewOnly: () => false, covered: () => false, ownKeys: () => false, transcribe: async () => '', scrub: async (t) => t,
        secrets: { keys: () => [], get: () => undefined, set: async () => {} }, openLink: () => {},
      },
    } satisfies ServiceDeps);
    service.begin();
    return { ...w, w, service, hosts, connect: () => service.gate!.ask({ do: 'open', device: TABLET.id }) };
  }

  it('is not there without a folder: nothing starts and nothing is shown', () => {
    const s = start({ load: () => undefined });
    expect([s.service.state(), s.hosts.length]).toEqual([null, 0]);
    s.service.setOn(true);
    s.service.block('vault', true);
    expect(s.hosts).toHaveLength(0);
  });
  it('that is not signed is named, and never starts', () => {
    const s = start({ load: () => { throw new Error('The extension is not signed by the makers of this app, or was changed.'); } });
    expect(s.service.state()).toMatchObject({ on: false, problem: 'This extension was changed or is not from the makers of this app, so Chute did not start it.' });
    s.service.setOn(true);
    expect(s.hosts).toHaveLength(0);
  });
  it('starts only when it is turned on', () => {
    const s = start({ on: false });
    expect([s.hosts.length, s.service.state()]).toEqual([0, { name: 'Sample', version: '1.0.0', on: false, settingsPage: false, devices: [TABLET], session: null }]);
    s.service.setOn(true);
    expect([s.w.on, s.hosts[0].log]).toEqual([true, ['start']]);
  });
  it('that is turned off loses its session and its window', async () => {
    const s = start();
    await s.connect();
    s.service.setOn(false);
    expect([s.service.state()!.session, s.hosts[0].log, s.w.bar]).toEqual([null, ['start', 'stop'], ['Tablet', '-']]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.hosts).toHaveLength(1);
  });
  it('that crashed starts again after a moment, but not for ever', async () => {
    const s = start();
    await s.connect();
    s.hosts[0].died();
    expect(s.service.state()!.session).toBeNull();
    expect(s.hosts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.hosts).toHaveLength(2);
    for (let i = 0; i < 6; i++) {
      s.hosts.at(-1)!.died();
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(s.hosts).toHaveLength(4);
    expect(s.service.state()!.problem).toBe('This extension stopped several times, so Chute turned it off.');
  });
  it('that keeps sending the picture is closed, and can start again', async () => {
    const s = start();
    await s.connect();
    s.service.block('vault', true);
    await vi.advanceTimersByTimeAsync(600);
    expect(s.hosts[0].log).toEqual(['start', 'stop']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.hosts).toHaveLength(2);
    expect(s.hosts[1].log).toEqual(['start']);
  });
  it('lets go of a held button before Chute quits, and else does not keep it waiting', async () => {
    const s = start();
    expect(s.service.stop()).toBeUndefined();
    const t = start();
    await t.connect();
    await t.service.gate!.ask({ do: 'input', input: { type: 'pointer', phase: 'down', x: 0.5, y: 0.5 } });
    const stopped = t.service.stop();
    expect(stopped).toBeInstanceOf(Promise);
    await stopped;
    expect(t.w.pointer).toEqual(['down', 'up']);
    expect(t.service.stop()).toBeUndefined();
  });
  it('is disconnected with the button on the bar', async () => {
    const s = start();
    await s.connect();
    s.service.disconnect();
    expect(s.hosts[0].events.at(-1)).toEqual({ type: 'closed', why: 'user' });
  });
});
