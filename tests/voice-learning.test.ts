// @vitest-environment node
/** What a voice learns from being used, and what it never does. */
import { describe, expect, it } from 'vitest';
import { unit } from '../src/main/voice/engine';
import { keep, LEARN_FROM, mayLearn, Moment, MOST, voiceOf, yardstick } from '../src/main/voice/learning';
import { alike, meanPrint } from '../src/main/voice/prints';
import type { Examined } from '../src/shared/voice';
import { NOT } from '../src/shared/voiceTurn';

const v = (...x: number[]) => unit(Float32Array.from([...x, 0, 0, 0, 0].slice(0, 4)));
const ME = v(1);
const OTHER = v(0, 1);
/** This much like me; the rest like the other. */
const like = (score: number) => Float32Array.from([score, Math.sqrt(1 - score * score), 0, 0]);
const good: Examined = { spoken: 4000, level: -30, between: -60, clipped: 0, halves: 0.9, print: like(0.8) };
const may = (e: Partial<Examined> = {}, o: { others?: Float32Array[]; byHand?: boolean } = {}) => mayLearn({ ...good, ...e }, { yardstick: ME, others: [], ...o });
const moment = (print: Float32Array, at = 0): Moment => ({ print, at });

describe('a moment is learned', () => {
  it.each<[string, boolean, Partial<Examined>, { others?: Float32Array[]; byHand?: boolean }?]>([
    ['when all is well', true, {}],
    ['just like me enough', true, { print: like(LEARN_FROM + 0.001) }],
    ['not when it only would be accepted', false, { print: like(LEARN_FROM - 0.001) }],
    ['not from less than three seconds', false, { spoken: 2999 }],
    ['also with some noise', true, { between: -37 }],
    ['not with as much noise as voice', false, { between: -33 }],
    ['not when it was too loud', false, { clipped: 0.01 }],
    ['not when its halves are of two voices', false, { halves: 0.2 }],
    ['not when it is like somebody else Chute knows', false, {}, { others: [like(0.8)] }],
    ['not when it could be taken for somebody else, though it is more like me', false, {}, { others: [v(0.8, 0, 0.6)] }],
    ['when somebody else is known who sounds different', true, {}, { others: [v(0, 0, 1)] }],
    ['after "That was me", also when Chute was in doubt', true, { print: like(0.35) }, { byHand: true }],
    ['but not when it was clearly not', false, { print: like(NOT - 0.01) }, { byHand: true }],
    ['nor when somebody else fits better', false, { print: like(0.35) }, { byHand: true, others: [v(0.6, 0.8)] }],
    ['nor from less than three seconds', false, { print: like(0.35), spoken: 2000 }, { byHand: true }],
    ['not without a print', false, { print: new Float32Array(0) }],
  ])('%s: %s', (_what, yes, e, o) => expect(may(e, o)).toBe(yes));
});

describe('the voice', () => {
  const read = [v(1), v(1, 0.2), v(1, 0, 0.2)];

  it('without anything learned is exactly the one that was read', () => {
    expect([...voiceOf(read)]).toEqual([...meanPrint(read)]);
    expect([...yardstick(read)]).toEqual([...meanPrint(read)]);
  });

  it('is at least half what was read, however much is learned', () => {
    const far = Array.from({ length: 200 }, () => moment(OTHER));
    const voice = voiceOf([ME], [], far);
    expect(voice[0]).toBeCloseTo(0.5);
    expect(voice[1]).toBeCloseTo(0.5);
    expect(voiceOf([ME], [], far.slice(0, 2))[1]).toBeCloseTo(0.25);
  });

  it('is not made longer than its parts have in common, so it is not a bit like everybody', () => {
    expect(Math.hypot(...voiceOf([ME], [], [moment(like(0.6))]))).toBeLessThan(1);
  });

  it('knows samples in other situations, which also count as read', () => {
    const extra = [[like(0.7)]];
    expect(alike(yardstick([ME], extra), like(0.7))).toBeGreaterThan(0.7);
    expect(Math.hypot(...yardstick([ME], extra))).toBeCloseTo(1);
    // What is learned never outweighs both together.
    const voice = voiceOf([ME], extra, Array.from({ length: 50 }, () => moment(v(0, 0, 1))));
    expect(voice[2]).toBeCloseTo(0.5);
  });
});

describe('the moments', () => {
  it('are twenty at most, and the one that adds least goes', () => {
    const angles = Array.from({ length: MOST }, (_, i) => moment(v(Math.cos(i / 20), Math.sin(i / 20)), i));
    // Nearly the same as number 5, which makes that one unneeded.
    const next = keep(angles, moment(v(Math.cos(0.251), Math.sin(0.251)), 99));
    expect(next).toHaveLength(MOST);
    expect(next.map((m) => m.at)).not.toContain(5);
    expect(next.at(-1)!.at).toBe(99);
    expect(keep([], moment(ME))).toHaveLength(1);
  });
});

describe('a voice that slowly becomes another one', () => {
  it('never gets in, however slowly and however often', () => {
    let learned: Moment[] = [];
    let furthest = 1;
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i <= 200; i++) {
        const print = like(Math.cos((i / 200) * (Math.PI / 2)));
        if (!mayLearn({ ...good, print }, { yardstick: yardstick([ME]), others: [] })) continue;
        furthest = Math.min(furthest, print[0]);
        learned = keep(learned, moment(print, i));
      }
    }
    expect(furthest).toBeGreaterThanOrEqual(LEARN_FROM);
    // And the voice itself is still taken for me, with room to spare.
    expect(alike(voiceOf([ME], [], learned), ME)).toBeGreaterThan(0.75);
  });
});
