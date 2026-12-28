// @vitest-environment node
/** From sound to a voice: the same numbers as the library the models were made with, and speech cut into pieces. */
import { describe, expect, it } from 'vitest';
import { FRAME, Models, unit } from '../src/main/voice/engine';
import { examine } from '../src/main/voice/examine';
import { BANDS, features, RATE } from '../src/main/voice/fbank';
import { Pieces } from '../src/main/voice/pieces';
import { meanPrint } from '../src/main/voice/prints';
import { Part, Piece } from '../src/shared/voice';

/** Every eighth band of three rows, by the Kaldi library, for the sound made below. */
const KALDI: Record<number, number[]> = {"0": [7.0985, 12.2115, 5.2749, 2.6744, -0.4209, 8.7403, 9.204, 8.1782, 11.6275, 10.0375], "37": [-2.1355, -2.4793, 0.5969, 11.9322, -1.5367, -0.4585, -0.2571, -0.2378, -0.3433, -0.3032], "74": [4.4951, 7.2531, 6.8157, 7.68, 13.3809, 14.767, 9.4985, 9.1087, 13.4357, 12.0995]};

describe('what the voice model gets', () => {
  it('is what the Kaldi library makes of the same sound', () => {
    const sound = Float32Array.from({ length: 12000 }, (_, n) => 0.3 * Math.sin((2 * Math.PI * (200 + n * 0.05) * n) / RATE) * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * n) / RATE)) + 0.05 * Math.sin((2 * Math.PI * 3100 * n) / RATE));
    const { frames, data } = features(sound);
    expect(frames).toBe(75);
    for (const [row, values] of Object.entries(KALDI)) values.forEach((v, i) => expect(data[Number(row) * BANDS + i * 8]).toBeCloseTo(v, 2));
  });

  it('has no numbers that are none, also for silence and for hardly any sound', () => {
    for (const n of [0, 50, 400, 16000]) expect([...features(new Float32Array(n)).data].every(Number.isFinite)).toBe(true);
  });
});

/** Speech is what is loud; whose voice it is, is in the first sample. */
const fake = (): Models & { prints: number[] } => {
  const prints: number[] = [];
  return {
    prints,
    stream: () => async (f) => (Math.abs(f[1]) > 0.1 ? 0.9 : 0.05),
    print: async (s) => (prints.push(Math.round((s.length / RATE) * 1000)), unit(Float32Array.from([s[0], 1 - Math.abs(s[0])]))),
  };
};
const say = (ms: number, who = 0.5) => new Float32Array(Math.round(ms / 32) * FRAME).fill(who);
const quiet = (ms: number) => new Float32Array(Math.round(ms / 32) * FRAME);
const A = unit(Float32Array.from([0.9, 0.1]));
const B = unit(Float32Array.from([-0.9, 0.1]));

async function listen(...sounds: Float32Array[]) {
  const models = fake();
  const p = new Pieces(models, { a: A, b: B });
  const all = new Map<number, Piece>();
  const parts: Part[] = [];
  // In lumps that fit nothing, as they come from a microphone.
  const sound = Float32Array.from(sounds.flatMap((x) => [...x]));
  let at = 0;
  for (let i = 0; i < sound.length; i += 1600) {
    const u = await p.hear(sound.slice(i, i + 1600));
    expect(u.at).toBeGreaterThanOrEqual(at);
    at = u.at;
    for (const x of u.pieces) all.set(x.n, x);
    parts.push(...(u.parts ?? []));
  }
  for (const x of (await p.finish()).pieces) all.set(x.n, x);
  return { pieces: [...all.values()], parts, prints: models.prints };
}

describe('pieces of speech', () => {
  it('end at a pause, not between two words', async () => {
    const { pieces } = await listen(quiet(320), say(640), quiet(200), say(640), quiet(500), say(320));
    expect(pieces.map((p) => [p.from, p.to, p.spoken, p.open])).toEqual([[320, 1792, 1280, false], [2304, 2624, 320, false]]);
  });

  it('are two seconds of speech at most, and the next one goes on at once', async () => {
    const { pieces } = await listen(say(4800));
    expect(pieces.map((p) => p.spoken)).toEqual([2016, 2016, 768]);
    expect(pieces[1].from).toBe(pieces[0].to);
  });

  it('say whose voice it sounds like, and nothing when too short', async () => {
    const { pieces, parts, prints } = await listen(say(1600, 0.9), quiet(500), say(320, 0.9), quiet(500), say(640, -0.9));
    expect(pieces[0].scores!.a).toBeGreaterThan(0.99);
    expect(pieces[1].scores).toBeUndefined();
    expect(pieces[2].scores!.b).toBeGreaterThan(0.99);
    // At 0.7 and 1.2 seconds and at the end, and each last second by itself; the short one never.
    expect(prints).toEqual([704, 992, 1216, 992, 1600, 640]);
    expect(parts.map((p) => [p.from, p.to])).toEqual([[0, 992], [512, 1504]]);
  });

  it('a voice is the middle of its prints', () => {
    const m = meanPrint([A, B]);
    expect(m[0]).toBeCloseTo(0);
    expect(m[1]).toBeCloseTo(1);
  });

  it('give the whole turn as one sample, the same as the sound by itself', async () => {
    const parts = [quiet(320), say(1600, 0.9), quiet(500), say(2000, 0.9), quiet(400)];
    const sound = Float32Array.from(parts.flatMap((x) => [...x]));
    const p = new Pieces(fake(), {});
    for (let i = 0; i < sound.length; i += 800) await p.hear(sound.slice(i, i + 800));
    const whole = await p.examined();
    expect(whole).toEqual(await examine(fake(), sound));
    expect(whole.spoken).toBe(3616);
    // Asking changes nothing about the turn.
    expect((await p.finish()).pieces.every((x) => !x.open)).toBe(true);
  });

  it('remember ten seconds of speech at most', async () => {
    const p = new Pieces(fake(), {});
    await p.hear(say(25_000, 0.9));
    expect((await p.examined()).spoken).toBeLessThanOrEqual(10_016);
  });

  it('goes on after the model failed once', async () => {
    const models = fake();
    const speech = models.stream();
    let broken = true;
    models.stream = () => async (f) => { if (broken) throw new Error('x'); return speech(f); };
    const p = new Pieces(models, {});
    await expect(p.hear(say(100))).rejects.toThrow();
    broken = false;
    expect((await p.hear(say(100))).pieces).toHaveLength(1);
  });
});
