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
const separator = [{ name: 'separate-voice.onnx', data: 'c'.repeat(500) }, { name: 'separate.onnx', data: 'd'.repeat(700) }].map((f) => (files.push(f), { name: f.name, url: `https://x/${f.name}`, size: f.data.length, sha256: crypto.createHash('sha256').update(f.data).digest('hex') }));
const serve = (change = (d: string) => d) => vi.fn(async (url: string) => new Response(change(files.find((f) => url.endsWith(`/${f.name}`))!.data)));
const keychain = (more = {}) => ({
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (t: string) => Buffer.from([...Buffer.from(t)].map((b) => b ^ 0x5a)),
  decryptStringAsync: async (b: Buffer) => ({ result: Buffer.from([...b].map((x) => x ^ 0x5a)).toString(), shouldReEncrypt: false }),
  ...more,
});
/** 0.5 is the owner's voice, 0 is Anna's; between them they get more alike. */
const voice = (who: number) => Float32Array.from([Math.sin(who * Math.PI), Math.cos(who * Math.PI)]);
/** Two seconds; the first number says whose voice it is. */
const sound = (who: number, n = 32000) => Float32Array.from({ length: n }, (_, i) => (i === 0 ? who : Math.sin(i)));
const sample = (who = 0.5): Sample => ({ bare: sound(who), standard: sound(who) });

function setup(o: { can?: boolean; system?: object; on?: boolean; fetch?: ReturnType<typeof serve>; ready?: boolean } = {}) {
  const world = { on: o.on ?? true, learns: true, separates: false, members: new Set(['owner', 'anna']), forks: [] as Array<{ got: ToVoices[]; say: (m: FromVoices) => void; die: () => void; killed: boolean }>, states: [] as VoiceState[], heard: [] as VoiceHeard[], examined: {} as Partial<Examined>, silent: false };
  if (o.ready !== false) {
    fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
    for (const f of files.slice(0, 2)) fs.writeFileSync(path.join(dir, 'model', f.name), f.data);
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
          if (m.do === 'examine') setImmediate(() => me.say({ is: 'done', id: m.id, examined: { spoken: 4000, level: -30, between: -60, clipped: 0, halves: 0.9, print: voice(m.samples[0]), ...world.examined } }));
          if (m.do === 'whole') setImmediate(() => me.say({ is: 'done', id: m.id, examined: { spoken: 4000, level: -30, between: -60, clipped: 0, halves: 0.9, print: voice(0.5), ...world.examined } }));
          if (m.do === 'separated') setImmediate(() => me.say({ is: 'done', id: m.id, sound: sound(0.3, 10) }));
          if (m.do === 'finish' || m.do === 'finishSeparated') setImmediate(() => me.say({ is: 'done', id: m.id, update: { at: 1, pieces: [] } }));
        },
        on: (event: string, fn: never) => (on[event] = fn),
        kill: () => (me.killed = true),
      };
    },
    dir: path.join(dir, 'model'),
    profiles: new Profiles(path.join(dir, 'voices'), keychain(o.system)),
    on: () => world.on, learns: () => world.learns, separates: () => world.separates, canSeparate: o.can !== false, separator, isMember: (id) => world.members.has(id),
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
    expect(await new Profiles(path.join(dir, 'voices'), keychain()).save('anna', { model: 'x', madeAt: 1, seconds: 1, prints: [], extra: [] }, []).catch((e: Error) => e.message)).toContain('key of the voice profiles is gone');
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

describe('learning', () => {
  const talk = async (s: ReturnType<typeof setup>, turn = 't') => expect(await s.service.ask({ do: 'open', turn })).toEqual({ ok: true });
  const learned = (s: { state(): VoiceState }, who = 'owner') => s.state().profiles[who]?.learned;
  const known = (s: ReturnType<typeof setup>) => (s.world.forks.at(-1)!.got.filter((m) => m.do === 'voices').at(-1) as Extract<ToVoices, { do: 'voices' }>).voices;
  const file = (name = 'owner.learned') => path.join(dir, 'voices', name);

  it('makes the voice better known, for the next turn and after a restart', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    const before = [...known(s).owner];
    s.world.examined = { print: voice(0.4) };
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    expect(learned(s.service)).toBe(1);
    expect([...known(s).owner]).not.toEqual(before);
    // Encrypted, and no sound in it.
    const raw = fs.readFileSync(file(), 'latin1');
    expect(raw).not.toMatch(/moments|print/);
    expect(raw.length).toBeLessThan(1000);
    const later = s.again();
    await later.begin();
    expect(learned(later)).toBe(1);

    // Forgetting brings back exactly what was read.
    await s.service.ask({ do: 'forgetLearned', member: 'owner' });
    expect([[...known(s).owner], learned(s.service), fs.existsSync(file())]).toEqual([before, 0, false]);
  });

  it('takes no print at all when the switch is off, or for somebody or a turn it does not know', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    const asked = () => s.world.forks[0].got.filter((m) => m.do === 'whole').length;
    s.world.learns = false;
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    s.world.learns = true;
    await s.service.ask({ do: 'learn', turn: 't', member: 'anna' });
    await s.service.ask({ do: 'learn', turn: 'gone', member: 'owner' });
    expect(asked()).toBe(0);
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    expect(asked()).toBe(1);
  });

  it('compares with what was read, not with what it learned', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    // Each step is close to the last one, and every one further from the voice.
    for (let who = 0.5; who >= 0; who -= 0.05) {
      s.world.examined = { print: voice(who) };
      await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    }
    // cos(53 degrees) is 0.6.
    expect(learned(s.service)).toBe(6);
  });

  it('not from a voice that is somebody else’s', async () => {
    const s = setup();
    await made(s);
    s.world.members.add('bo');
    await made(s, 'anna', 0.3);
    await talk(s);
    s.world.examined = { print: voice(0.4) };
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    expect(learned(s.service)).toBe(0);
  });

  it('from "That was me" only when it is said, once, and soon', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    s.world.examined = { print: voice(0.15) };
    const ask = (turn: string) => s.service.ask({ do: 'learn', turn, member: 'owner', later: true });
    await ask('t');
    // The turn is over long before the button.
    await s.service.ask({ do: 'close', turn: 't' });
    expect(learned(s.service)).toBe(0);
    await s.service.ask({ do: 'agreed', turn: 't' });
    await s.service.ask({ do: 'agreed', turn: 't' });
    expect(learned(s.service)).toBe(1);

    await talk(s, 'u');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await ask('u');
    vi.advanceTimersByTime(10_001);
    await s.service.ask({ do: 'agreed', turn: 'u' });
    expect(learned(s.service)).toBe(1);
  });

  it('nothing after it was switched off, and what was learned stays for when it is on again', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner', later: true });
    s.world.on = false;
    await s.service.switched();
    await s.service.ask({ do: 'agreed', turn: 't' });
    s.world.on = true;
    await s.service.switched();
    expect(learned(s.service)).toBe(1);
  });

  it('nothing for somebody who is removed, or whose voice is read again, meanwhile', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    const learning = s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    s.service.forget('owner');
    await learning;
    expect(fs.readdirSync(path.join(dir, 'voices'))).toEqual(['key']);

    await made(s);
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    expect(learned(s.service)).toBe(1);
    await new Promise((r) => setTimeout(r, 2));
    await made(s);
    expect([learned(s.service), fs.existsSync(file())]).toEqual([0, false]);
  });

  it('a file that is damaged, or of an older profile, only means nothing learned', async () => {
    const s = setup();
    await made(s);
    await talk(s);
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    const old = fs.readFileSync(file());
    fs.writeFileSync(file(), 'x');
    const later = s.again();
    await later.begin();
    expect([learned(later), later.state().problem]).toEqual([0, undefined]);
    await new Promise((r) => setTimeout(r, 2));
    await made(s);
    fs.writeFileSync(file(), old);
    const again = s.again();
    await again.begin();
    expect(learned(again)).toBe(0);
  });
});

describe('samples in other situations', () => {
  it('are added to what was read; the same one again takes its place, and what was learned stays', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    await s.service.ask({ do: 'learn', turn: 't', member: 'owner' });
    for (const about of ['soft', 'far', 'soft']) expect(await s.service.ask({ do: 'addSample', member: 'owner', about, samples: [sample(0.4), sample(0.4)] })).toMatchObject({ ok: true });
    expect(s.service.state().profiles.owner).toMatchObject({ samples: ['far', 'soft'], learned: 1 });
    const later = s.again();
    await later.begin();
    expect(later.state().profiles.owner).toMatchObject({ samples: ['far', 'soft'], learned: 1, seconds: 8 });
    expect(await s.service.ask({ do: 'addSample', member: 'owner', about: 'party', samples: [sample()] })).toMatchObject({ ok: false });
    expect(await s.service.ask({ do: 'addSample', member: 'anna', about: 'soft', samples: [sample()] })).toMatchObject({ ok: false, error: 'Chute does not know this voice.' });
  });

  it('may be softer and noisier than the six sentences, but not of somebody else', async () => {
    const s = setup();
    await made(s);
    const ask = (who: number) => s.service.ask({ do: 'examine', sample: sample(who), earlier: [], adding: 'owner' });
    s.world.examined = { level: -62, between: -70 };
    expect(await ask(0.4)).toEqual({ ok: true, trouble: undefined });
    expect(await ask(0)).toEqual({ ok: true, trouble: 'other' });
  });
});

describe('separating', () => {
  const load = (s: ReturnType<typeof setup>, i = -1) => s.world.forks.at(i)!.got.find((m) => m.do === 'load') as Extract<ToVoices, { do: 'load' }>;
  const told = (s: ReturnType<typeof setup>) => s.world.forks.at(-1)!.got.filter((m) => m.do === 'voices').at(-1) as Extract<ToVoices, { do: 'voices' }>;
  const on = async (s: ReturnType<typeof setup>) => {
    s.world.separates = true;
    return s.service.ask({ do: 'getSeparator' });
  };
  const long = (): Sample => ({ bare: sound(0.5, 80_000), standard: sound(0.5, 80_000) });

  it('off: nothing of it is loaded, given or kept', async () => {
    const s = setup();
    await made(s);
    await s.service.ask({ do: 'open', turn: 't' });
    expect(load(s).separator).toBeUndefined();
    expect(told(s).samples).toBeUndefined();
    await s.service.ask({ do: 'separate', turn: 't', member: 'owner', from: 0 });
    expect(s.world.forks[0].got.some((m) => m.do === 'separate')).toBe(false);
    expect(s.service.state().separator).toBe('none');
  });

  it('on: after its own download, with three seconds of the voice, as loud as speech usually is', async () => {
    const s = setup();
    await s.service.ask({ do: 'save', member: 'owner', samples: [long()] });
    expect(await on(s)).toMatchObject({ ok: true, state: { separator: 'ready', model: 'ready' } });
    expect(s.fetchFn).toHaveBeenCalledTimes(2);
    await s.service.ask({ do: 'open', turn: 't' });
    // It had to start again to have it in memory.
    expect(s.world.forks).toHaveLength(2);
    expect(load(s).separator).toBe(true);
    const mine = told(s).samples!.owner;
    expect(mine).toHaveLength(48_000);
    expect(Math.sqrt(mine.reduce((a, x) => a + x * x, 0) / mine.length)).toBeCloseTo(0.056, 3);
    await s.service.ask({ do: 'separate', turn: 't', member: 'owner', from: 300 });
    expect(s.world.forks[1].got.at(-1)).toEqual({ do: 'separate', turn: 't', member: 'owner', from: 300 });
    s.world.forks[1].say({ is: 'separated', turn: 't', update: { at: 7, pieces: [] } });
    expect(s.world.heard).toEqual([{ turn: 't', separated: { at: 7, pieces: [] } }]);
    expect(await s.service.ask({ do: 'separated', turn: 't', parts: [[0, 5]] })).toMatchObject({ ok: true, sound: sound(0.3, 10) });
    s.world.separates = false;
    await s.service.switched();
    expect(s.world.forks[1].killed).toBe(true);
  });

  it('is not asked for a voice of which there are no three seconds', async () => {
    const s = setup();
    await made(s);
    await on(s);
    await s.service.ask({ do: 'open', turn: 't' });
    await s.service.ask({ do: 'separate', turn: 't', member: 'owner', from: 0 });
    expect(s.world.forks.at(-1)!.got.some((m) => m.do === 'separate')).toBe(false);
  });

  it('where it does not run, the rest does', async () => {
    const no = setup({ can: false });
    await made(no);
    expect(await on(no)).toMatchObject({ ok: false });
    expect([no.service.state().separator, no.fetchFn.mock.calls.length]).toEqual(['cannot', 0]);
    // Or it turns out only when it is loaded.
    const s = setup();
    await s.service.ask({ do: 'save', member: 'owner', samples: [long()] });
    await on(s);
    await s.service.ask({ do: 'open', turn: 't' });
    s.world.forks.at(-1)!.say({ is: 'cannotSeparate', error: 'x' });
    expect(s.service.state()).toMatchObject({ separator: 'cannot', model: 'ready' });
    expect(await s.service.ask({ do: 'finish', turn: 't' })).toMatchObject({ ok: true });
    await s.service.ask({ do: 'separate', turn: 't', member: 'owner', from: 0 });
    expect(s.world.forks.at(-1)!.got.some((m) => m.do === 'separate')).toBe(false);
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
