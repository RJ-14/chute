import fs from 'node:fs';
import type * as Ort from 'onnxruntime-node';
import { loadRuntime } from './engine';

/** Listens for the waking words, and nothing else. It keeps no sound: the model only remembers the last two seconds as numbers. */
export type ToWake = { do: 'load'; file: string; threshold: number } | { do: 'hear'; samples: Float32Array } | { do: 'fresh' };
export type FromWake = { is: 'ready' } | { is: 'woke'; score: number } | { is: 'failed'; error: string };

/** The same words are heard for a few steps in a row. */
const ONCE_MS = 2000;

const { parentPort } = process;
const send = (m: FromWake) => parentPort.postMessage(m);
const failed = (err: unknown) => send({ is: 'failed', error: err instanceof Error ? err.message : String(err) });

type Model = { predict(audio: Float32Array): Promise<Record<string, number>>; reset(): Promise<void> };
let model: Promise<Model> | undefined;
let threshold = 1;
let wokeAt = -Infinity;

async function load(file: string): Promise<Model> {
  const { WakeWordModel } = await import('@livekit/wakeword/core');
  const bytes = new Uint8Array(fs.readFileSync(file));
  try {
    // It runs all day, and this way it takes half the processor and half the memory.
    const native = new WakeWordModel(require('onnxruntime-node') as typeof Ort, { sessionOptions: { intraOpNumThreads: 1, interOpNumThreads: 1, logSeverityLevel: 3 } });
    await native.loadModel(bytes, 'wake');
    return native;
  } catch {
    // Not there for every computer, such as a Mac with an Intel processor.
    const made = new WakeWordModel(loadRuntime(), { sessionOptions: { executionProviders: ['wasm'] } });
    await made.loadModel(bytes, 'wake');
    return made;
  }
}

parentPort.on('message', (e) => {
  const m = e.data as ToWake;
  switch (m.do) {
    case 'load':
      ({ threshold } = m);
      model = load(m.file);
      model.then(() => send({ is: 'ready' }), failed);
      break;
    case 'fresh':
      void model?.then((ready) => ready.reset()).catch(() => undefined);
      break;
    case 'hear':
      model?.then((ready) => ready.predict(m.samples)).then(({ wake }) => {
        if (wake < threshold || Date.now() - wokeAt < ONCE_MS) return;
        wokeAt = Date.now();
        send({ is: 'woke', score: wake });
      }).catch(failed);
      break;
  }
});
