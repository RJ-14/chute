// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasNoLimit, modelsFor, nameAgain } from '../src/shared/listening';
import { ListenProcess, Listening, samplesOf } from '../src/main/voice/listening';
import type { FromListen, ToListen } from '../src/main/voice/listenProcess';
import { TTSService } from '../src/main/ai/tts';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { commandFor } from '../src/shared/commands';
import { NAMES } from '../src/shared/wake';

describe('the name, as models write it that take no hint', () => {
  it.each([
    ['Shoot, stop.', 'Chute, stop.'], ['Hey shoes, open the calendar.', 'Hey Chute, open the calendar.'], ['He shoot, open the calendar', 'Hey Chute, open the calendar'],
    ['Cute, stop.', 'Chute, stop.'], ['Hey Gute, open de agenda.', 'Hey Chute, open de agenda.'], ['Hey shoot open the calendar', 'Hey Chute, open the calendar'],
    ['Shoot the video and send it.', 'Shoot the video and send it.'], ['Cute dogs are on television', 'Cute dogs are on television'], ['Look for red shoes, size 40', 'Look for red shoes, size 40'],
    ['Short, quick answer please', 'Short, quick answer please'],
  ])('%s', (heard, text) => expect(nameAgain(heard)).toBe(text));

  it('makes a command of it', () => {
    for (const heard of ['Shoot, transcribe.', 'Cute, stop.', 'Shoes, translate to Dutch.']) expect(commandFor(nameAgain(heard), NAMES), heard).toBeDefined();
  });
});

it('takes a model that knows the language', () => {
  expect(modelsFor('moonshine', 'en-US')).toEqual(['moonshine', 'parakeet']);
  expect(modelsFor('moonshine', 'nl-NL')).toEqual(['parakeet']);
  expect(modelsFor('parakeet')).toEqual(['parakeet']);
  expect(modelsFor('parakeet', 'ja-JP')).toEqual([]);
  expect(['local-parakeet', 'local-whisper', 'groq-whisper', 'auto'].map((e) => hasNoLimit(e as never))).toEqual([true, true, false, false]);
});

const sound = (n = 1600) => {
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt16LE(1, 22); b.writeUInt32LE(16_000, 24); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  b.writeInt16LE(16384, 44);
  return b;
};
it('reads only sound as the page makes it', () => {
  expect(samplesOf(sound())).toHaveLength(1600);
  expect(samplesOf(sound())![0]).toBe(0.5);
  const stereo = sound();
  stereo.writeUInt16LE(2, 22);
  for (const no of [stereo, Buffer.from('webm'), Buffer.alloc(100)]) expect(samplesOf(no)).toBeUndefined();
});

class Fake implements ListenProcess {
  got: ToListen[] = [];
  killed = false;
  fns: { message?: (m: FromListen) => void; exit?: () => void } = {};
  postMessage(m: ToListen) { this.got.push(m); }
  on(event: 'message' | 'exit', fn: never) { this.fns[event] = fn; }
  kill() { this.killed = true; }
}

describe('listening on this computer', () => {
  let dir: string;
  let made: Fake[];
  const body = Buffer.from('a model');
  const file = (name: string) => ({ name, url: `https://models.test/${name}`, size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') });
  const files = { moonshine: [file('a')], parakeet: [file('b')] };
  const sensed = vi.fn();
  const changed = vi.fn();
  let answer: () => Response;
  const make = () => new Listening({ dir, vad: path.join(dir, 'vad'), files, changed, sensed, fetch: (async () => answer()) as unknown as typeof fetch, fork: () => (made.push(new Fake()), made.at(-1)!) });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-listen-'));
    fs.writeFileSync(path.join(dir, 'vad'), '');
    made = [];
    sensed.mockReset();
    changed.mockReset();
    answer = () => new Response(body);
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('gets a model, and takes it away again', async () => {
    const l = make();
    await l.get('moonshine');
    expect(l.state()).toEqual({ models: { moonshine: 'ready', parakeet: 'none' } });
    expect(changed.mock.calls[0][0].models.moonshine).toBe('getting');
    l.remove('moonshine');
    expect(l.has('moonshine')).toBe(false);
    answer = () => new Response('something else');
    await l.get('parakeet');
    expect(l.state()).toMatchObject({ models: { parakeet: 'none' }, problem: expect.stringContaining('could not download Parakeet') });
  });

  it('writes down one sentence after the other, and tells who speaks', async () => {
    const l = make();
    await l.get('moonshine');
    expect(l.sense('t')).toBe(true);
    l.hear('t', new Float32Array(800));
    l.hear('unknown', new Float32Array(800));
    const [p] = made;
    p.fns.message!({ is: 'sensed', turn: 't', speaking: true });
    expect(sensed).toHaveBeenCalledWith('t', true);
    const [one, two] = [l.write('moonshine', new Float32Array(8)), l.write('moonshine', new Float32Array(8))];
    p.fns.message!({ is: 'text', id: 1, text: 'One' });
    p.fns.message!({ is: 'failed', id: 2, error: 'Broken' });
    expect(await one).toBe('One');
    await expect(two).rejects.toThrow('Broken');
    expect(p.got.map((m) => m.do)).toEqual(['sense', 'hear', 'write', 'write']);
    expect(made).toHaveLength(1);
  });

  it('starts again after it fell over, but not for ever', async () => {
    const l = make();
    await l.get('moonshine');
    for (let i = 0; i < 3; i++) {
      l.sense(`t${i}`);
      const lost = l.write('moonshine', new Float32Array(8));
      made[i].fns.exit!();
      await expect(lost).rejects.toThrow('stopped');
      expect(sensed).toHaveBeenLastCalledWith(`t${i}`, undefined);
    }
    expect(l.sense('t4')).toBe(false);
    await expect(l.write('moonshine', new Float32Array(8))).rejects.toThrow('does not start');
    expect(made).toHaveLength(3);
    expect(l.state().problem).toContain('keeps stopping');
  });

  it('gives the memory back when nobody talks for ten minutes', async () => {
    const l = make();
    await l.get('moonshine');
    vi.useFakeTimers();
    l.warm('moonshine');
    l.sense('t');
    vi.advanceTimersByTime(11 * 60_000);
    expect(made[0].killed).toBe(false);
    l.close('t');
    vi.advanceTimersByTime(11 * 60_000);
    expect(made[0].killed).toBe(true);
  });
});

describe('which engine writes it down', () => {
  const setUp = async (has: string[], write: () => Promise<string>, key = true) => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    if (key) vault.setSecret('apiKey:groq-free', 'k');
    const fetchFn = vi.fn(async () => new Response('{"text":"From Groq"}'));
    const tts = new TTSService(store, vault, fetchFn as unknown as typeof fetch, { has: (id) => has.includes(id), write });
    const ask = (over = {}) => tts.transcribe({ audioBase64: sound().toString('base64'), mimeType: 'audio/wav', engine: 'local-moonshine', language: 'en-US', ...over });
    return { ask, fetchFn };
  };

  it('nothing leaves the computer when the model here can do it', async () => {
    const { ask, fetchFn } = await setUp(['moonshine'], async () => 'Shoot, stop.');
    expect(await ask()).toMatchObject({ ok: true, text: 'Chute, stop.', providerUsed: 'local-moonshine' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('says so when it had to go to Groq, and never sends live words there', async () => {
    const { ask, fetchFn } = await setUp(['moonshine'], async () => Promise.reject(new Error('It broke.')));
    expect(await ask({ live: true })).toMatchObject({ ok: false });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await ask()).toMatchObject({ ok: true, text: 'From Groq', instead: 'It broke, so Groq wrote this down.' });
    expect(await ask({ language: 'nl-NL' })).toMatchObject({ instead: 'Moonshine does not know this language, so Groq wrote this down.' });
  });

  it('explains what to do without a key', async () => {
    const { ask } = await setUp([], async () => '', false);
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringMatching(/Moonshine is not on this computer yet. Download a model/) });
  });
});
