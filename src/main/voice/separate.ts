import path from 'node:path';
import type * as Ort from 'onnxruntime-node';

/** The voice to keep has to be given as exactly this much sound: three seconds. */
export const VOICE_SAMPLE = 48_000;
export const SEPARATOR_FILES = { voice: 'separate-voice.onnx', sound: 'separate.onnx' } as const;

const SIZE = 512;
const HOP = 128;
const PAD = 256;
/** The model gives the voice back upside down and twice as loud. */
const GAIN = -0.5;
const FADE = Float32Array.from({ length: SIZE }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)) ** 2);
/** So many steps of 8 ms at once: fewer calls are quicker, more take longer to answer. */
const AT_ONCE = 50;

/** One run of the model: overlapping frames of 512 samples, each 128 further. Remembers what came before. */
export type Step = (sound: Float32Array, frames: number) => Promise<Float32Array>;
export interface Separator {
  /** Keeps the voice of this sample of three seconds. */
  keep(voice: Float32Array): Promise<Step>;
}

const pick = ({ enroll_n, k, v }: Record<string, Ort.Tensor>) => ({ enroll_n, k, v });

/** Runs on the processor itself, not as WebAssembly: that would take longer than the sound lasts. */
export async function loadSeparator(dir: string): Promise<Separator> {
  // Not on every computer. Whoever calls this goes on without.
  const ort = require('onnxruntime-node') as typeof Ort;
  // Two are quick enough, also on a slower computer, and leave it to the rest.
  const options: Ort.InferenceSession.SessionOptions = { intraOpNumThreads: 2, interOpNumThreads: 1, logSeverityLevel: 3, extra: { session: { intra_op: { allow_spinning: '0' } } } };
  const [voice, sound] = [await ort.InferenceSession.create(path.join(dir, SEPARATOR_FILES.voice), options), await ort.InferenceSession.create(path.join(dir, SEPARATOR_FILES.sound), options)];
  // The first run prepares things, which takes a while. Better now than while somebody talks.
  const warm = await voice.run({ enroll: new ort.Tensor('float32', new Float32Array(VOICE_SAMPLE).fill(0.01), [1, VOICE_SAMPLE]) });
  const nothing = () => new ort.Tensor('float32', new Float32Array(6 * 32 * 256), [6, 32, 256]);
  await sound.run({ wav: new ort.Tensor('float32', new Float32Array(8000), [1, 8000]), ...pick(warm), h: nothing(), c: nothing() });
  return {
    keep: async (sample) => {
      const kept = pick(await voice.run({ enroll: new ort.Tensor('float32', sample, [1, VOICE_SAMPLE]) }));
      let [h, c]: Ort.Tensor[] = [nothing(), nothing()];
      return async (wav) => {
        const out = await sound.run({ wav: new ort.Tensor('float32', wav, [1, wav.length]), ...kept, h, c });
        [h, c] = [out.h_out, out.c_out];
        return out.frames.data as Float32Array;
      };
    },
  };
}

/** Sound goes in in any lumps, and comes out as long as it was, with only the one voice in it. */
export class Separated {
  private input: Float32Array = new Float32Array(0);
  private started = false;
  private sum: Float32Array = new Float32Array(SIZE);
  private weight: Float32Array = new Float32Array(SIZE);
  private drop = PAD;
  private got = 0;
  private gave = 0;

  constructor(private step: Step) {}

  async push(sound: Float32Array): Promise<Float32Array> {
    this.got += sound.length;
    this.input = joinedSound([this.input, sound]);
    if (!this.started) {
      if (this.input.length <= PAD) return new Float32Array(0);
      // The first sound is mirrored in front, or the edge would click.
      this.input = joinedSound([this.input.slice(1, PAD + 1).reverse(), this.input]);
      this.started = true;
    }
    const out = await this.run();
    this.gave += out.length;
    return out;
  }

  /** Nothing follows; gives the last bit. */
  async end(): Promise<Float32Array> {
    if (!this.started) return new Float32Array(this.got);
    const { length } = this.input;
    const whole = joinedSound([this.input, this.input.slice(length - PAD - 1, length - 1).reverse()]);
    const frames = 1 + Math.max(0, Math.floor((whole.length - SIZE) / HOP));
    const full = new Float32Array(Math.max(whole.length, (frames - 1) * HOP + SIZE));
    full.set(whole);
    this.input = full;
    const out = joinedSound([await this.run(), this.sum.map((x, i) => (this.weight[i] > 1e-11 ? x / this.weight[i] : x) * GAIN)]);
    return out.slice(0, Math.max(0, this.got - this.gave));
  }

  private async run(): Promise<Float32Array> {
    const out: Float32Array[] = [];
    while (this.input.length >= SIZE) {
      const n = Math.min(AT_ONCE, 1 + Math.floor((this.input.length - SIZE) / HOP));
      const frames = await this.step(this.input.slice(0, (n - 1) * HOP + SIZE), n);
      const sum = joinedSound([this.sum, new Float32Array(n * HOP)]);
      const weight = joinedSound([this.weight, new Float32Array(n * HOP)]);
      for (let f = 0; f < n; f++) {
        for (let i = 0; i < SIZE; i++) {
          sum[f * HOP + i] += frames[f * SIZE + i];
          weight[f * HOP + i] += FADE[i];
        }
      }
      const ready = new Float32Array(n * HOP);
      for (let i = 0; i < ready.length; i++) ready[i] = (weight[i] > 1e-11 ? sum[i] / weight[i] : sum[i]) * GAIN;
      this.sum = sum.slice(n * HOP);
      this.weight = weight.slice(n * HOP);
      this.input = this.input.slice(n * HOP);
      const cut = Math.min(this.drop, ready.length);
      this.drop -= cut;
      out.push(ready.subarray(cut));
    }
    return joinedSound(out);
  }
}

export function joinedSound(parts: Float32Array[]): Float32Array {
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}
