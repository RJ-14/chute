// @vitest-environment node
/** Everything around the voice model: the switch, the download, the profiles on disk, and a process that can die. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getModels, hasModels } from '../src/main/voice/model';
import type { FromVoices, ToVoices } from '../src/main/voice/process';
import { Profiles } from '../src/main/voice/profiles';
import { VoiceService } from '../src/main/voice/service';
import { Examined, Sample, troubleWith, VoiceHeard, VoiceState } from '../src/shared/voice';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-voice-'))));
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

const files = [{ name: 'speech.onnx', data: 'a'.repeat(3000) }, { name: 'voice.onnx', data: 'b'.repeat(9000) }];
const models = files.map((f) => ({ name: f.name, url: `https://x/${f.name}`, size: f.data.length, sha256: crypto.createHash('sha256').update(f.data).digest('hex') }));
const serve = (change = (d: string) => d) => vi.fn(async (url: string) => new Response(change(files.find((f) => url.endsWith(f.name))!.data)));
const keychain = (more = {}) => ({
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (t: string) => Buffer.from([...Buffer.from(t)].map((b) => b ^ 0x5a)),
  decryptStringAsync: async (b: Buffer) => ({ result: Buffer.from([...b].map((x) => x ^ 0x5a)).toString(), shouldReEncrypt: false }),
  ...more,
});
/** Two seconds; the first number says whose voice it is. */
const sound = (who: number, n = 32000) => Float32Array.from({ length: n }, (_, i) => (i === 0 ? who : Math.sin(i)));
const sample = (who = 0.5): Sample => ({ bare: sound(who), standard: sound(who) });

function setup(o: { system?: object; on?: boolean; fetch?: ReturnType<typeof serve>; ready?: boolean } = {}) {
  const world = { on: o.on ?? true, members: new Set(['owner', 'anna']), forks: [] as Array<{ got: ToVoices[]; say: (m: FromVoices) => void; die: () => void; killed: boolean }>, states: [] as VoiceState[], heard: [] as VoiceHeard[], examined: {} as Partial<Examined>, silent: false };
  if (o.ready !== false) {
    fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
    for (const f of files) fs.writeFileSync(path.join(dir, 'model', f.name), f.data);
  }
  const fetchFn = o.fetch ?? serve();
  const make = () => new VoiceService({
    fork: () => {
      const on: Record<string, (m?: never) => void> = {};
      const me = { got: [] as ToVoices[], say: (m: FromVoices) => on.message?.(m as never), die: () => on.exit?.(), killed: false };
      world.forks.push(me);
      return {
        postMessage: (m) => {
          me.got.push(m);
          if (world.silent) return;
          if (m.do === 'examine') setImmediate(() => me.say({ is: 'done', id: m.id, examined: { spoken: 4000, level: -30, between: -60, clipped: 0, halves: 0.9, print: Float32Array.from([m.samples[0], 1 - m.samples[0]]), ...world.examined } }));
          if (m.do === 'finish') setImmediate(() => me.say({ is: 'done', id: m.id, update: { at: 1, pieces: [] } }));
        },
        on: (event: string, fn: never) => (on[event] = fn),
        kill: () => (me.killed = true),
      };
    },
    dir: path.join(dir, 'model'),
    profiles: new Profiles(path.join(dir, 'voices'), keychain(o.system)),
    on: () => world.on, isMember: (id) => world.members.has(id),
    changed: (s) => world.states.push(s), heard: (h) => world.heard.push(h), fetch: fetchFn as never, models,
  });
  return { ...world, world, service: make(), again: make, fetchFn };
}
const made = async (s: ReturnType<typeof setup>, member = 'owner', who = 0.5) => expect(await s.service.ask({ do: 'save', member, samples: [sample(who), sample(who)] })).toMatchObject({ ok: true });

describe('off', () => {
  it('means no process, no download, no key and no question to the system', async () => {
    const asked = vi.fn();
    const s = setup({ on: false, ready: false, system: { decryptStringAsync: asked } });
    fs.mkdirSync(path.join(dir, 'voices'));
    fs.writeFileSync(path.join(dir, 'voices', 'owner.voice'), 'x');
    await s.service.begin();
    await s.service.switched();
    expect(await s.service.ask({ do: 'open', turn: 't' })).toMatchObject({ ok: false });
    await s.service.ask({ do: 'own', voice: 'Emma', samples: sound(1) });
    s.service.hear('t', sound(1));
    expect([s.world.forks.length, s.fetchFn.mock.calls.length, asked.mock.calls.length]).toEqual([0, 0, 0]);
    // Turning it off keeps the profiles, and says so.
    expect(s.service.state().profiles).toHaveProperty('owner');
  });

  it('stops everything at once, and turning it on again needs no new profile', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    s.world.on = false;
    await s.service.switched();
    expect(s.world.forks[0].killed).toBe(true);
    expect(s.world.heard).toEqual([{ turn: 't' }]);
    s.world.on = true;
    await s.service.switched();
    expect(await s.service.ask({ do: 'open', turn: 'u' })).toEqual({ ok: true });
    expect(s.world.forks).toHaveLength(2);
  });
});

describe('the model', () => {
  it('is downloaded when it is needed, once, with how far it is', async () => {
    const s = setup({ ready: false });
    const both = await Promise.all([s.service.ask({ do: 'getModel' }), s.service.ask({ do: 'getModel' })]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(s.fetchFn).toHaveBeenCalledTimes(2);
    expect(s.service.state().model).toBe('ready');
    expect(s.world.states.map((x) => x.model)).toContain('getting');
    await s.service.ask({ do: 'getModel' });
    expect(s.fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([['another file', (d: string) => d.replace('b', 'c')], ['half of it', (d: string) => d.slice(0, 100)], ['too much', (d: string) => `${d}more`]])('%s is thrown away', async (_what, change) => {
    const s = setup({ ready: false, fetch: serve(change) });
    const r = await s.service.ask({ do: 'getModel' });
    expect(r).toMatchObject({ ok: false });
    expect(s.service.state()).toMatchObject({ model: 'none', problem: expect.stringContaining('could not get') });
    expect(fs.readdirSync(path.join(dir, 'model')).filter((f) => f.endsWith('.new') || f === 'voice.onnx')).toEqual([]);
    expect(await s.service.ask({ do: 'open', turn: 't', trying: true })).toMatchObject({ ok: false });
  });

  it('a download that broke off is not taken for the whole', async () => {
    fs.writeFileSync(path.join(dir, 'voice.onnx'), 'bb');
    expect(hasModels(dir, models)).toBe(false);
    await getModels(dir, serve() as never, () => {}, new AbortController().signal, models);
    expect(hasModels(dir, models)).toBe(true);
    const stop = new AbortController();
    stop.abort();
    fs.rmSync(path.join(dir, 'voice.onnx'));
    await expect(getModels(dir, serve() as never, () => {}, stop.signal, models)).rejects.toThrow();
  });
});

describe('profiles', () => {
  it('are kept encrypted, and nothing of a voice can be read in them', async () => {
    const s = setup();
    await made(s);
    const all = fs.readdirSync(path.join(dir, 'voices'));
    expect(all.sort()).toEqual(['key', 'owner.voice']);
    const raw = fs.readFileSync(path.join(dir, 'voices', 'owner.voice'), 'latin1');
    for (const word of ['prints', 'sound', 'model', 'owner']) expect(raw).not.toContain(word);
    expect(s.service.state().profiles.owner).toMatchObject({ seconds: 8 });
    // What the page gets says nothing about the voice either.
    expect(JSON.stringify(s.service.state())).not.toMatch(/print/);
    const later = s.again();
    await later.begin();
    expect(later.state().profiles.owner.seconds).toBe(8);
  });

  it('of one person cannot be put in the place of another', async () => {
    const s = setup();
    await made(s);
    fs.copyFileSync(path.join(dir, 'voices', 'owner.voice'), path.join(dir, 'voices', 'anna.voice'));
    const later = s.again();
    await later.begin();
    expect(later.state().problem).toContain('cannot open');
    const p = new Profiles(path.join(dir, 'voices'), keychain());
    await expect(p.load('anna')).rejects.toThrow();
    await expect(p.load('../../x')).rejects.toThrow('Unknown person');
  });

  it.each([['no encryption', { isAsyncEncryptionAvailable: async () => false }], ['only a pretence of it', { plain: () => true }]])('are not made with %s', async (_what, system) => {
    const s = setup({ system });
    await s.service.begin();
    expect(s.service.state().canKeep).toBe(false);
    expect(await s.service.ask({ do: 'save', member: 'owner', samples: [sample()] })).toMatchObject({ ok: false, error: expect.stringContaining('does not encrypt') });
    expect(fs.existsSync(path.join(dir, 'voices'))).toBe(false);
  });

  it('without their key are not overwritten by new ones', async () => {
    const s = setup();
    await made(s);
    fs.rmSync(path.join(dir, 'voices', 'key'));
    expect(await new Profiles(path.join(dir, 'voices'), keychain()).save('anna', { model: 'x', madeAt: 1, seconds: 1, prints: [] }, []).catch((e: Error) => e.message)).toContain('key of the voice profiles is gone');
  });

  it('go with the person, also when that happens while one is made', async () => {
    const s = setup();
    await made(s, 'anna');
    s.service.forget('anna');
    expect([fs.existsSync(path.join(dir, 'voices', 'anna.voice')), s.service.state().profiles]).toEqual([false, {}]);
    const saving = s.service.ask({ do: 'save', member: 'anna', samples: [sample()] });
    s.world.members.delete('anna');
    await saving;
    expect(fs.existsSync(path.join(dir, 'voices', 'anna.voice'))).toBe(false);
    expect(await s.service.ask({ do: 'save', member: 'nobody', samples: [sample()] })).toMatchObject({ ok: false });
  });

  it('and the model go with one button', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'removeAll' });
    expect(s.service.state()).toMatchObject({ model: 'none', profiles: {} });
    expect(fs.readdirSync(path.join(dir, 'voices'))).toEqual(['key']);
    expect(s.world.forks[0].killed).toBe(true);
  });
});

describe('a sentence for a profile', () => {
  const good: Examined = { spoken: 4000, level: -30, between: -60, clipped: 0, halves: 0.9, print: new Float32Array(1) };
  it.each([
    [{}, 1, undefined], [{ spoken: 1900 }, 1, 'short'], [{ clipped: 0.01 }, 1, 'loud'], [{ level: -62, between: -90 }, 1, 'soft'],
    [{ between: -38 }, 1, 'noisy'], [{ halves: 0.1 }, 1, 'other'], [{}, 0.2, 'other'],
  ] as const)('%o, like the rest %s: %s', (e, like, says) => expect(troubleWith({ ...good, ...e }, like)).toBe(says));

  it('is compared with the ones before it', async () => {
    const s = setup();
    const ask = (who: number, earlier: Sample[]) => s.service.ask({ do: 'examine', sample: sample(who), earlier });
    expect(await ask(1, [])).toEqual({ ok: true, trouble: undefined });
    expect(await ask(1, [sample(1), sample(1)])).toEqual({ ok: true, trouble: undefined });
    expect(await ask(0, [sample(1), sample(1)])).toEqual({ ok: true, trouble: 'other' });
    s.world.examined = { spoken: 500 };
    expect(await ask(1, [])).toEqual({ ok: true, trouble: 'short' });
  });
});

describe('a turn', () => {
  it('goes to the process, and what comes back goes to the page', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    s.service.hear('t', sound(1, 1600));
    s.service.hear('unknown', sound(1, 1600));
    const [p] = s.world.forks;
    expect(p.got.filter((m) => m.do === 'hear')).toHaveLength(1);
    // Known by an id, and nothing else.
    expect(Object.keys((p.got.filter((m) => m.do === 'voices').at(-1) as Extract<ToVoices, { do: 'voices' }>).voices)).toEqual(['owner']);
    p.say({ is: 'heard', turn: 't', update: { at: 5, pieces: [] } });
    expect(await s.service.ask({ do: 'finish', turn: 't' })).toEqual({ ok: true, update: { at: 1, pieces: [] } });
    await s.service.ask({ do: 'close', turn: 't' });
    p.say({ is: 'heard', turn: 't', update: { at: 9, pieces: [] } });
    expect(s.world.heard).toEqual([{ turn: 't', update: { at: 5, pieces: [] } }]);
  });

  it('hears that recognition broke, and the next one starts afresh', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    s.world.silent = true;
    const waits = s.service.ask({ do: 'finish', turn: 't' });
    s.world.forks[0].die();
    expect(await waits).toMatchObject({ ok: false });
    expect(s.world.heard).toEqual([{ turn: 't' }]);
    expect(await s.service.ask({ do: 'open', turn: 'u' })).toEqual({ ok: true });
    expect(s.world.forks).toHaveLength(2);
    s.world.forks[1].say({ is: 'failed', error: 'x' });
    expect(s.service.state().problem).toContain('does not start');
    expect(s.world.heard.at(-1)).toEqual({ turn: 'u' });
  });

  it('leaves no process behind after ten minutes without use', async () => {
    const s = setup();
    await made(s);
    vi.useFakeTimers();
    await s.service.ask({ do: 'open', turn: 't' });
    await s.service.ask({ do: 'close', turn: 't' });
    vi.advanceTimersByTime(9.9 * 60_000);
    expect(s.world.forks[0].killed).toBe(false);
    vi.advanceTimersByTime(0.2 * 60_000);
    expect(s.world.forks[0].killed).toBe(true);
  });

  it('also when the page forgot to close it, but not while somebody talks', async () => {
    const s = setup();
    await made(s);
    vi.useFakeTimers();
    await s.service.ask({ do: 'open', turn: 't' });
    vi.advanceTimersByTime(9 * 60_000);
    s.service.hear('t', sound(1, 800));
    vi.advanceTimersByTime(9 * 60_000);
    expect(s.world.forks[0].killed).toBe(false);
    vi.advanceTimersByTime(1.1 * 60_000);
    expect(s.world.forks[0].killed).toBe(true);
  });

  it('learns what Chute itself sounds like, once for each voice', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    for (let i = 0; i < 2; i++) await s.service.ask({ do: 'own', voice: 'Emma', samples: sound(0.2) });
    const got = s.world.forks[0].got;
    expect(Object.keys((got.filter((m) => m.do === 'voices').at(-1) as Extract<ToVoices, { do: 'voices' }>).voices)).toEqual(['owner', 'chute:Emma']);
    // Four for the profile, one for this.
    expect(got.filter((m) => m.do === 'examine')).toHaveLength(5);
  });
});
