import { Examined, Update } from '../../shared/voice';
import { loadModels, Models } from './engine';
import { examine } from './examine';
import { Pieces } from './pieces';

/** Runs apart from the rest of Chute, so the window never waits for a model. It keeps nothing, and knows voices only by an id. */
export type ToVoices =
  | { do: 'load'; dir: string }
  | { do: 'voices'; voices: Record<string, Float32Array> }
  | { do: 'open' | 'close'; turn: string }
  | { do: 'hear'; turn: string; samples: Float32Array }
  | { do: 'finish'; turn: string; id: number }
  /** All of the turn so far as one sample. */
  | { do: 'whole'; turn: string; id: number }
  | { do: 'examine'; samples: Float32Array; id: number };
export type FromVoices =
  | { is: 'heard'; turn: string; update: Update }
  /** Nothing more is said about this turn. */
  | { is: 'broken'; turn: string }
  | { is: 'done'; id: number; update?: Update; examined?: Examined; error?: string }
  | { is: 'failed'; error: string };

const { parentPort } = process;
const send = (m: FromVoices) => parentPort.postMessage(m);
const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

let models: Promise<Models> | undefined;
let voices: Record<string, Float32Array> = {};
const turns = new Map<string, Promise<Pieces>>();

parentPort.on('message', (e) => {
  const m = e.data as ToVoices;
  if (m.do === 'load') {
    models = loadModels(m.dir);
    models.catch((err: unknown) => send({ is: 'failed', error: why(err) }));
    return;
  }
  if (m.do === 'voices') voices = m.voices;
  if (!models) return;
  if (m.do === 'open') {
    const opened = models.then((ready) => new Pieces(ready, voices));
    opened.catch(() => undefined);
    turns.set(m.turn, opened);
  }
  if (m.do === 'close') turns.delete(m.turn);
  if (m.do === 'hear') {
    turns.get(m.turn)?.then((p) => p.hear(m.samples)).then(
      (update) => turns.has(m.turn) && send({ is: 'heard', turn: m.turn, update }),
      () => turns.delete(m.turn) && send({ is: 'broken', turn: m.turn }),
    );
  }
  if (m.do === 'finish') {
    const turn = turns.get(m.turn);
    (turn ? turn.then((p) => p.finish()) : Promise.reject(new Error('That turn is over.'))).then(
      (update) => send({ is: 'done', id: m.id, update }),
      (err: unknown) => send({ is: 'done', id: m.id, error: why(err) }),
    );
  }
  if (m.do === 'whole') {
    const turn = turns.get(m.turn);
    (turn ? turn.then((p) => p.examined()) : Promise.reject(new Error('That turn is over.'))).then(
      (examined) => send({ is: 'done', id: m.id, examined }),
      (err: unknown) => send({ is: 'done', id: m.id, error: why(err) }),
    );
  }
  if (m.do === 'examine') {
    models.then((ready) => examine(ready, m.samples)).then(
      (examined) => send({ is: 'done', id: m.id, examined }),
      (err: unknown) => send({ is: 'done', id: m.id, error: why(err) }),
    );
  }
});
