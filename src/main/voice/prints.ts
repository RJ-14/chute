import { FRAME, unit } from './engine';

/** How much two prints are of the same voice, from -1 to 1. */
export const alike = (a: Float32Array, b: Float32Array): number => a.reduce((sum, x, i) => sum + x * b[i], 0);

export function meanPrint(prints: Float32Array[]): Float32Array {
  const sum = new Float32Array(prints[0].length);
  for (const p of prints) p.forEach((x, i) => (sum[i] += x));
  return unit(sum);
}

/** The speech in it, joined together. */
export function joined(frames: Float32Array[]): Float32Array {
  const all = new Float32Array(frames.length * FRAME);
  frames.forEach((f, i) => all.set(f, i * FRAME));
  return all;
}
