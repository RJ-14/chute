import fs from 'node:fs';
import path from 'node:path';
import type * as Ort from 'onnxruntime-web';
import { BANDS, features } from './fbank';

/** 32 ms, the step of the model that tells speech from other sound. */
export const FRAME = 512;
const BEFORE = 64;

export interface Models {
  /** For the sound of one microphone. Gives from 0 to 1 how sure it is that somebody speaks in the next 512 samples. */
  stream(): (frame: Float32Array) => Promise<number>;
  /** What a voice sounds like, as 192 numbers of length 1. */
  print(samples: Float32Array): Promise<Float32Array>;
}

export const MODEL_FILES = { speech: 'speech.onnx', voice: 'voice.onnx' } as const;

export function unit(v: Float32Array): Float32Array {
  const length = Math.hypot(...v) || 1;
  return v.map((x) => x / length);
}

/** WebAssembly: the same on every system, and nothing to install. */
export function loadRuntime(): typeof Ort {
  const ort = require('onnxruntime-web') as typeof Ort;
  // It is quick enough on one thread, and that leaves the others to the rest of the computer.
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const runtime = path.join(path.dirname(require.resolve('onnxruntime-web')), 'ort-wasm-simd-threaded.wasm');
  ort.env.wasm.wasmBinary = fs.readFileSync(runtime) as never;
  return ort;
}

export async function loadModels(dir: string): Promise<Models> {
  const ort = loadRuntime();
  const load = (file: string) => ort.InferenceSession.create(new Uint8Array(fs.readFileSync(path.join(dir, file))), { executionProviders: ['wasm'] });
  const [speech, voice] = [await load(MODEL_FILES.speech), await load(MODEL_FILES.voice)];
  const rate = new ort.Tensor('int64', BigInt64Array.from([16_000n]), []);
  // A model does one thing at a time.
  let last: Promise<unknown> = Promise.resolve();
  const alone = <T>(work: () => Promise<T>): Promise<T> => {
    const done = last.then(work);
    last = done.catch(() => undefined);
    return done;
  };

  return {
    stream: () => {
      let state: Ort.Tensor = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
      let input = new Float32Array(BEFORE + FRAME);
      return (frame) =>
        alone(async () => {
          const next = new Float32Array(BEFORE + FRAME);
          next.set(input.subarray(FRAME));
          next.set(frame, BEFORE);
          input = next;
          const out = await speech.run({ input: new ort.Tensor('float32', next, [1, next.length]), state, sr: rate });
          state = out.stateN;
          return (out.output.data as Float32Array)[0];
        });
    },
    print: (samples) =>
      alone(async () => {
        const { frames, data } = features(samples);
        const out = await voice.run({ [voice.inputNames[0]]: new ort.Tensor('float32', data, [1, frames, BANDS]) });
        return unit(Float32Array.from(out[voice.outputNames[0]].data as Float32Array));
      }),
  };
}
