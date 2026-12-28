import { Examined, troubleWith } from '../../shared/voice';
import { NOT, SURE } from '../../shared/voiceTurn';
import { unit } from './engine';
import { alike, meanPrint } from './prints';

/** What was learned from one time that somebody talked to Chute. Never the sound. */
export interface Moment {
  print: Float32Array;
  at: number;
}

/** How much a moment has to sound like what was read. Of other people's moments one in 7000 does. */
export const LEARN_FROM = 0.6;
const LEAST_MS = 3000;
export const MOST = 20;
/** What the six sentences weigh, counted in moments, and what one added sample weighs. */
const READ = 6;
const SAMPLE = 2;

/** What everything new is compared with: only what was read aloud. So a voice can never wander off step by step. */
export const yardstick = (read: Float32Array[], extra: Float32Array[][] = []): Float32Array => {
  const groups = [{ print: meanPrint(read), weight: READ }, ...extra.filter((e) => e.length > 0).map((e) => ({ print: meanPrint(e), weight: SAMPLE }))];
  return groups.length === 1 ? groups[0].print : unit(weighed(groups));
};

function weighed(groups: Array<{ print: Float32Array; weight: number }>): Float32Array {
  const all = groups.reduce((sum, g) => sum + g.weight, 0);
  const out = new Float32Array(groups[0].print.length);
  for (const { print, weight } of groups) print.forEach((x, i) => (out[i] += (x * weight) / all));
  return out;
}

/**
 * The voice to recognize somebody by. What was read weighs at least half. The mean is left as it is: made to length 1
 * again it would be a bit like everybody, and let others in twice as often.
 */
export function voiceOf(read: Float32Array[], extra: Float32Array[][] = [], learned: Moment[] = []): Float32Array {
  const samples = extra.filter((e) => e.length > 0);
  const weight = READ + SAMPLE * samples.length;
  if (samples.length === 0 && learned.length === 0) return meanPrint(read);
  return weighed([
    { print: meanPrint(read), weight: READ },
    ...samples.map((e) => ({ print: meanPrint(e), weight: SAMPLE })),
    ...(learned.length > 0 ? [{ print: meanPrint(learned.map((m) => m.print)), weight: Math.min(weight, learned.length) }] : []),
  ]);
}

/** One more. When there are too many, the older one of the two that say the same goes. */
export function keep(learned: Moment[], next: Moment): Moment[] {
  const all = [...learned, next];
  if (all.length <= MOST) return all;
  let least = { score: -Infinity, index: 0 };
  all.forEach((a, i) => {
    for (let k = i + 1; k < all.length; k++) {
      const score = alike(a.print, all[k].print);
      if (score > least.score) least = { score, index: i };
    }
  });
  return all.filter((_, i) => i !== least.index);
}

/** `byHand`: the person said that it was them, so it may sound less like them than usual. */
export function mayLearn(e: Examined, o: { yardstick: Float32Array; others: Float32Array[]; byHand?: boolean }): boolean {
  if (e.spoken < LEAST_MS || e.print.length !== o.yardstick.length || troubleWith(e, 1, true)) return false;
  const score = alike(e.print, o.yardstick);
  if (score < (o.byHand ? NOT : LEARN_FROM)) return false;
  return o.others.every((other) => alike(e.print, other) < Math.min(SURE, score));
}
