// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MicDsp } from '../src/renderer/audio/filter/micDsp';
import { BUILT_IN, FilterShape, tidyShape } from '../src/shared/micFilters';

const RATE = 48_000;
const shapeOf = (id: string) => BUILT_IN.find((f) => f.id === id)!.shape as FilterShape;
const db = (x: Float32Array, from = 0, to = x.length / RATE) => {
  const part = x.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return 20 * Math.log10(Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length) + 1e-7);
};
const run = (x: Float32Array, shape: FilterShape, piece = 128, voice?: number) => {
  const dsp = new MicDsp(RATE, shape, voice);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += piece) dsp.process(x.subarray(i, i + piece), y.subarray(i, i + piece));
  return y;
};
let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const make = (seconds: number, at: (t: number) => number) => Float32Array.from({ length: seconds * RATE }, (_, i) => at(i / RATE));
const tone = (hz: number, level: number) => (t: number) => Math.SQRT2 * 10 ** (level / 20) * Math.sin(2 * Math.PI * hz * t);
/** Like syllables: several pitches at once, 5 times a second. */
const speech = (level: number) => {
  const parts = [180, 360, 720, 1500, 2600].map((hz) => tone(hz, level - 5));
  return (t: number) => parts.reduce((s, p) => s + p(t), 0) * Math.max(0, Math.sin(2 * Math.PI * 5 * t)) ** 0.5;
};

describe('the sound of a microphone filter', () => {
  it('takes out rumble and leaves a voice', () => {
    const shape = tidyShape({ rumble: 120 });
    const change = (hz: number, shape2: FilterShape) => {
      // Evening out would hide it, so against the same tone without the low cut.
      const x = make(2, (t) => tone(hz, -30)(t) + tone(1000, -20)(t));
      const only = (y: Float32Array) => {
        let [re, im] = [0, 0];
        for (let i = RATE; i < y.length; i++) [re, im] = [re + y[i] * Math.cos((2 * Math.PI * hz * i) / RATE), im + y[i] * Math.sin((2 * Math.PI * hz * i) / RATE)];
        return 20 * Math.log10(Math.hypot(re, im));
      };
      return only(run(x, shape2)) - only(run(x, tidyShape({})));
    };
    expect(change(50, shape)).toBeLessThan(-12);
    expect(Math.abs(change(1000, shape))).toBeLessThan(1.5);
  });

  it('"Close by" keeps the user and turns down what is further away', () => {
    const x = make(8, (t) => (t < 3 ? speech(-20)(t) : t < 6 ? speech(-40)(t) : speech(-20)(t)));
    const y = run(x, shapeOf('close'));
    expect(db(y, 1, 3) - db(y, 4, 6)).toBeGreaterThan(20 + 15);
    // The first word after it is there from its start.
    expect(db(y, 6.03, 6.2) - db(y, 1.03, 1.2)).toBeGreaterThan(-3);
  });

  it('"Close by" hears a user who is softer than the last time', () => {
    const y = run(make(6, speech(-45)), shapeOf('close'), 128, -18);
    expect(db(y, 2.5, 6)).toBeGreaterThan(-32);
  });

  it('takes out steady noise and keeps the voice', () => {
    const shape = tidyShape({ noise: 1 });
    const words = speech(-20);
    const x = make(8, (t) => noise() * 0.017 + (t % 2 < 1 ? words(t) : 0));
    const y = run(x, shape);
    const [before, after] = [x, y].map((s) => db(s, 6.1, 6.95) - db(s, 5.3, 5.95));
    expect(after - before).toBeGreaterThan(10);
  });

  it('"Soft voice" brings a soft and a loud voice close together', () => {
    const [soft, loud] = [-45, -15].map((level) => db(run(make(6, speech(level)), shapeOf('soft')), 3, 6));
    expect(Math.abs(soft - loud)).toBeLessThan(6);
    expect(soft).toBeGreaterThan(-26);
  });

  it.each(BUILT_IN.filter((f) => typeof f.shape === 'object').map((f) => [f.name, f.shape as FilterShape]))('%s: never too loud, silence stays silence, late by less than 50 ms', (_name, shape) => {
    const wild = run(make(3, (t) => (t > 1 ? 3 * speech(-3)(t) + noise() : NaN)), shape);
    expect(wild.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    expect(db(run(new Float32Array(2 * RATE), shape))).toBeLessThan(-100);
    const click = new Float32Array(RATE);
    for (let i = 0; i < 200; i++) click[RATE / 2 + i] = 0.5 * Math.sin(i / 3);
    const y = run(click, shape);
    const peak = y.reduce((best, v, i) => (Math.abs(v) > Math.abs(y[best]) ? i : best), 0);
    expect((peak - RATE / 2) / RATE).toBeLessThan(0.05);
  });

  it('does not depend on the size of the pieces', () => {
    const x = make(1.5, (t) => speech(-25)(t) + noise() * 0.01);
    const [a, b] = [128, 1000].map((piece) => run(x, shapeOf('noisy'), piece));
    expect(a).toEqual(b);
  });

  it('takes a new shape while it works', () => {
    const dsp = new MicDsp(RATE, tidyShape({}));
    const x = make(1, speech(-25));
    const y = new Float32Array(x.length);
    dsp.process(x, y);
    dsp.shape = shapeOf('clear');
    dsp.process(x, y);
    expect(y.every(Number.isFinite)).toBe(true);
    expect(dsp.voice).toBeGreaterThan(-35);
  });
});
