import { Examined } from '../../shared/voice';
import { FRAME, Models } from './engine';
import { RATE } from './fbank';
import { alike, joined } from './prints';

const dB = (sum: number, frames: number): number => 10 * Math.log10(sum / Math.max(1, frames * FRAME) + 1e-12);
const energy = (f: Float32Array): number => f.reduce((sum, x) => sum + x * x, 0);

/** Everything that was heard, to say at the end how much speech there was, how good, and whose. */
export class Whole {
  private said: Float32Array[] = [];
  private between = { sum: 0, frames: 0 };
  private loud = 0;
  private frames = 0;

  /** `most`: no more speech than this is remembered, in frames. */
  constructor(private most = Infinity) {}

  add(frame: Float32Array, sure: number): void {
    this.frames++;
    if (sure >= 0.5) {
      if (this.said.length < this.most) this.said.push(frame);
    } else if (sure < 0.2) {
      this.between.sum += energy(frame);
      this.between.frames++;
    }
    for (const x of frame) if (Math.abs(x) >= 0.985) this.loud++;
  }

  async examined(models: Models): Promise<Examined> {
    const { said, between } = this;
    const spoken = Math.round((said.length * FRAME * 1000) / RATE);
    const level = dB(said.reduce((sum, f) => sum + energy(f), 0), said.length);
    const seen = { spoken, level, between: between.frames ? dB(between.sum, between.frames) : -120, clipped: this.loud / Math.max(1, this.frames * FRAME) };
    // Too little to hear anything in.
    if (spoken < 1000) return { ...seen, halves: 1, print: new Float32Array(0) };
    const half = said.length >> 1;
    const [a, b, print] = [await models.print(joined(said.slice(0, half))), await models.print(joined(said.slice(half))), await models.print(joined(said))];
    return { ...seen, halves: alike(a, b), print };
  }
}

/** Listens to a whole sample at once. */
export async function examine(models: Models, samples: Float32Array): Promise<Examined> {
  const speech = models.stream();
  const whole = new Whole();
  for (let i = 0; i + FRAME <= samples.length; i += FRAME) {
    const frame = samples.slice(i, i + FRAME);
    whole.add(frame, await speech(frame));
  }
  return whole.examined(models);
}
