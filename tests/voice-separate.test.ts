// @vitest-environment node
/** Taking one voice out: the sound around the model, with a model that changes nothing or fails. */
import { describe, expect, it } from 'vitest';
import { Lone } from '../src/main/voice/lone';
import { joinedSound, Separated, Step } from '../src/main/voice/separate';
import type { Update } from '../src/shared/voice';

const HANN = Float32Array.from({ length: 512 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 512));
/** Gives back each frame as it was, the way the model does: with its window over it twice, upside down and twice as loud. */
const same = (seen: number[] = []): Step => async (sound, frames) => {
  seen.push(frames);
  const out = new Float32Array(frames * 512);
  for (let f = 0; f < frames; f++) for (let i = 0; i < 512; i++) out[f * 512 + i] = -2 * sound[f * 128 + i] * HANN[i] ** 2;
  return out;
};
const noise = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * i * 0.013) * 0.4);
const near = (a: Float32Array, b: Float32Array) => {
  expect(a.length).toBe(b.length);
  let worst = 0;
  a.forEach((x, i) => (worst = Math.max(worst, Math.abs(x - b[i]))));
  expect(worst).toBeLessThan(1e-3);
};

describe('sound through the separator', () => {
  it.each([[16_000, 800], [16_000, 16_000], [16_013, 777], [600, 100], [300, 300]])('%i samples in lumps of %i come out as they were', async (n, lump) => {
    const sound = noise(n);
    const s = new Separated(same());
    const out: Float32Array[] = [];
    for (let i = 0; i < n; i += lump) out.push(await s.push(sound.slice(i, i + lump)));
    near(joinedSound([...out, await s.end()]), sound);
  });

  it('of hardly any sound is silence, as long as it was', async () => {
    const s = new Separated(same());
    await s.push(noise(100));
    expect(await s.end()).toEqual(new Float32Array(100));
    expect(await new Separated(same()).end()).toHaveLength(0);
  });
});

/** Remembers what it hears; every 100 ms of it is a piece. */
const pieces = () => {
  const heard: Float32Array[] = [];
  let n = 0;
  return {
    heard,
    hear: async (sound: Float32Array): Promise<Update> => {
      const from = (joinedSound(heard).length / 16) | 0;
      heard.push(sound);
      const at = (joinedSound(heard).length / 16) | 0;
      return { at, pieces: [{ n: n++, from, to: at, open: true, spoken: at - from }], parts: [{ from, to: at, scores: {} }] };
    },
    finish: async (): Promise<Update> => ({ at: (joinedSound(heard).length / 16) | 0, pieces: [] }),
  };
};

describe('one voice of a turn', () => {
  it('has the times of the turn, and gives the parts that are asked for', async () => {
    const told: Update[] = [];
    const p = pieces();
    const lone = new Lone({ step: same(), pieces: p, from: 2000, tell: (u) => told.push(u) });
    const sound = noise(32_000);
    for (let i = 0; i < sound.length; i += 800) lone.hear(sound.slice(i, i + 800));
    const end = await lone.finish();
    expect(end.at).toBe(4000);
    expect(told[0].pieces[0].from).toBe(2000);
    expect(told[0].parts![0].from).toBe(2000);
    // What is recognized is only the voice; what a speech engine gets has a tenth of the original in it.
    near(joinedSound(p.heard), sound);
    near(lone.sound([[2000, 4000]]), sound.map((x) => x * 1.1));
    near(lone.sound([[2100, 2200], [3000, 3050]]), joinedSound([sound.slice(1600, 3200), sound.slice(16_000, 16_800)]).map((x) => x * 1.1));
    expect(lone.sound([[0, 100], [9000, 9500]])).toHaveLength(0);
  });

  it('works through what it is behind on bit by bit, so something is known soon', async () => {
    const told: Update[] = [];
    const lone = new Lone({ step: same(), pieces: pieces(), from: 0, tell: (u) => told.push(u) });
    lone.hear(noise(48_000));
    await lone.finish();
    expect(told.length).toBeGreaterThanOrEqual(6);
  });

  it('asks the model for no more often than each quarter of a second', async () => {
    const seen: number[] = [];
    const lone = new Lone({ step: same(seen), pieces: pieces(), from: 0, tell: () => {} });
    for (let i = 0; i < 20; i++) {
      lone.hear(noise(800));
      await new Promise((r) => setImmediate(r));
    }
    expect(seen.length).toBeLessThanOrEqual(4);
    await lone.finish();
  });

  it('that fails says so at the end, and only then', async () => {
    const lone = new Lone({ step: async () => { throw new Error('no'); }, pieces: pieces(), from: 0, tell: () => {} });
    lone.hear(noise(8000));
    await new Promise((r) => setImmediate(r));
    lone.hear(noise(8000));
    await expect(lone.finish()).rejects.toThrow('no');
  });
});
