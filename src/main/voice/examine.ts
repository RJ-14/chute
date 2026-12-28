import { Examined } from '../../shared/voice';
import { FRAME, Models } from './engine';
import { RATE } from './fbank';
import { alike, joined } from './pieces';

const dB = (frames: Float32Array[]): number => {
  let sum = 0;
  for (const f of frames) for (const x of f) sum += x * x;
  return 10 * Math.log10(sum / Math.max(1, frames.length * FRAME) + 1e-12);
};

/** Listens to a whole sample at once: how much speech, how good, and whose. */
export async function examine(models: Models, samples: Float32Array): Promise<Examined> {
  const speech = models.stream();
  const said: Float32Array[] = [];
  const between: Float32Array[] = [];
  let loud = 0;
  for (let i = 0; i + FRAME <= samples.length; i += FRAME) {
    const frame = samples.slice(i, i + FRAME);
    const sure = await speech(frame);
    if (sure >= 0.5) said.push(frame);
    else if (sure < 0.2) between.push(frame);
    for (const x of frame) if (Math.abs(x) >= 0.985) loud++;
  }
  const spoken = Math.round((said.length * FRAME * 1000) / RATE);
  const half = said.length >> 1;
  // Too little to hear anything in.
  if (spoken < 1000) return { spoken, level: dB(said), between: dB(between), clipped: 0, halves: 1, print: new Float32Array(0) };
  const [a, b, print] = [await models.print(joined(said.slice(0, half))), await models.print(joined(said.slice(half))), await models.print(joined(said))];
  return { spoken, level: dB(said), between: between.length ? dB(between) : -120, clipped: loud / samples.length, halves: alike(a, b), print };
}
