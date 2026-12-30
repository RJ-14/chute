import path from 'node:path';
import type { SpeechModelId } from '../../shared/listening';

/** Hears whether somebody speaks, and writes down what they say. In a process of its own: Chute goes on when it falls over. */
export type ToListen =
  | { do: 'load'; model: SpeechModelId; dir: string }
  | { do: 'write'; id: number; model: SpeechModelId; dir: string; samples: Float32Array }
  | { do: 'sense'; turn: string; vad: string }
  | { do: 'hear'; turn: string; samples: Float32Array }
  | { do: 'close'; turn: string };
export type FromListen =
  | { is: 'text'; id: number; text: string }
  | { is: 'failed'; id: number; error: string }
  | { is: 'sensed'; turn: string; speaking: boolean }
  | { is: 'deaf'; turn: string };

/** What is used of sherpa-onnx; it comes without types. */
interface Sherpa {
  OfflineRecognizer: new (config: unknown) => {
    createStream(): { acceptWaveform(sound: { sampleRate: number; samples: Float32Array }): void };
    decodeAsync(stream: unknown): Promise<unknown>;
    getResult(stream: unknown): { text: string };
  };
  Vad: new (config: unknown, seconds: number) => { acceptWaveform(samples: Float32Array): void; isDetected(): boolean; isEmpty(): boolean; pop(): void };
}
type Recognizer = InstanceType<Sherpa['OfflineRecognizer']>;

const RATE = 16_000;
const WINDOW = 512;
const { parentPort } = process;
const send = (m: FromListen) => parentPort.postMessage(m);
const sherpa = (): Sherpa => require('sherpa-onnx-node') as Sherpa;

const models = new Map<SpeechModelId, Recognizer>();
const turns = new Map<string, { vad: InstanceType<Sherpa['Vad']>; rest: Float32Array; speaking?: boolean }>();

function recognizer(id: SpeechModelId, dir: string): Recognizer {
  const known = models.get(id);
  if (known) return known;
  const file = (name: string) => path.join(dir, name);
  const parts = id === 'moonshine'
    ? { moonshine: { encoder: file('encoder.ort'), mergedDecoder: file('decoder.ort') } }
    : { transducer: { encoder: file('encoder.onnx'), decoder: file('decoder.onnx'), joiner: file('joiner.onnx') }, modelType: 'nemo_transducer' };
  const made = new (sherpa().OfflineRecognizer)({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { ...parts, tokens: file('tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0 },
  });
  models.set(id, made);
  return made;
}

/** One sentence at a time. Whether somebody speaks is still heard in the meantime. */
let last: Promise<unknown> = Promise.resolve();

parentPort.on('message', ({ data }) => {
  const m = data as ToListen;
  switch (m.do) {
    case 'load':
      last = last.then(() => void recognizer(m.model, m.dir)).catch(() => undefined);
      break;
    case 'write':
      last = last.then(async () => {
        const model = recognizer(m.model, m.dir);
        const stream = model.createStream();
        stream.acceptWaveform({ sampleRate: RATE, samples: m.samples });
        await model.decodeAsync(stream);
        send({ is: 'text', id: m.id, text: model.getResult(stream).text.trim() });
      }).catch((err: unknown) => send({ is: 'failed', id: m.id, error: err instanceof Error ? err.message : String(err) }));
      break;
    case 'sense':
      try {
        const vad = new (sherpa().Vad)({
          sileroVad: { model: m.vad, threshold: 0.5, minSpeechDuration: 0.05, minSilenceDuration: 0.1, windowSize: WINDOW, maxSpeechDuration: 20 },
          sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: false,
        }, 30);
        turns.set(m.turn, { vad, rest: new Float32Array(0) });
      } catch {
        send({ is: 'deaf', turn: m.turn });
      }
      break;
    case 'hear': {
      const turn = turns.get(m.turn);
      if (!turn) break;
      const all = new Float32Array(turn.rest.length + m.samples.length);
      all.set(turn.rest);
      all.set(m.samples, turn.rest.length);
      let at = 0;
      for (; at + WINDOW <= all.length; at += WINDOW) {
        turn.vad.acceptWaveform(all.slice(at, at + WINDOW));
        // Only whether somebody speaks is of use here, not the sound of it.
        while (!turn.vad.isEmpty()) turn.vad.pop();
      }
      turn.rest = all.slice(at);
      const speaking = turn.vad.isDetected();
      if (at > 0 && speaking !== turn.speaking) send({ is: 'sensed', turn: m.turn, speaking: (turn.speaking = speaking) });
      break;
    }
    case 'close':
      turns.delete(m.turn);
      break;
  }
});
