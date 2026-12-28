import { Examined, Update } from '../../shared/voice';
import { loadModels, Models } from './engine';
import { examine } from './examine';
import { RATE } from './fbank';
import { Lone } from './lone';
import { Pieces } from './pieces';
import { joinedSound, loadSeparator, Separator } from './separate';

/** Runs apart from the rest of Chute, so the window never waits for a model. It keeps nothing, and knows voices only by an id. */
export type ToVoices =
  /** `separator`: also what takes one voice out of others. */
  | { do: 'load'; dir: string; separator?: boolean }
  /** `samples`: three seconds of each voice, for the separator. */
  | { do: 'voices'; voices: Record<string, Float32Array>; samples?: Record<string, Float32Array> }
  | { do: 'open' | 'close'; turn: string }
  | { do: 'hear'; turn: string; samples: Float32Array }
  | { do: 'finish'; turn: string; id: number }
  /** All of the turn so far as one sample. */
  | { do: 'whole'; turn: string; id: number }
  | { do: 'separate'; turn: string; member: string; from: number }
  | { do: 'finishSeparated'; turn: string; id: number }
  | { do: 'separated'; turn: string; parts: Array<[from: number, to: number]>; id: number }
  | { do: 'examine'; samples: Float32Array; id: number };
export type FromVoices =
  | { is: 'heard'; turn: string; update: Update }
  | { is: 'separated'; turn: string; update: Update }
  /** And it will not come. */
  | { is: 'notSeparated'; turn: string }
  /** Nothing more is said about this turn. */
  | { is: 'broken'; turn: string }
  | { is: 'done'; id: number; update?: Update; examined?: Examined; sound?: Float32Array; error?: string }
  /** This computer cannot run the separator. */
  | { is: 'cannotSeparate'; error: string }
  | { is: 'failed'; error: string };

const { parentPort } = process;
const send = (m: FromVoices) => parentPort.postMessage(m);
const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** Of the sound of a turn, for a separator that starts later. */
const MOST = 60 * RATE;

interface Turn {
  pieces: Promise<Pieces>;
  sound: Float32Array[];
  /** How many samples have gone from the front. */
  gone: number;
  lone?: Promise<Lone>;
  /** It hears what comes in from now on. */
  live?: Lone;
}

let models: Promise<Models> | undefined;
let separator: Promise<Separator> | undefined;
let voices: Record<string, Float32Array> = {};
let samples: Record<string, Float32Array> = {};
const turns = new Map<string, Turn>();

/** Starts with what was heard since `from`, and catches up. */
async function separate(id: string, turn: Turn, member: string, from: number): Promise<Lone> {
  const voice = samples[member];
  if (!separator || !voice) throw new Error('This voice cannot be taken out.');
  const [ready, step] = [await models!, await (await separator).keep(voice)];
  // In one go from here, or a lump would be missed.
  const all = joinedSound(turn.sound);
  const start = Math.max(0, Math.round((from * RATE) / 1000) - turn.gone);
  const lone = new Lone({ step, pieces: new Pieces(ready, voices), from: Math.round(((turn.gone + start) * 1000) / RATE), tell: (update) => turns.get(id) === turn && send({ is: 'separated', turn: id, update }), failed: () => turns.get(id) === turn && send({ is: 'notSeparated', turn: id }) });
  if (start < all.length) lone.hear(all.slice(start));
  turn.live = lone;
  return lone;
}

/** Answers a question of the service, also with what went wrong. */
const answer = (id: number, work: Promise<Omit<Extract<FromVoices, { is: 'done' }>, 'is' | 'id'>>) =>
  void work.then((done) => send({ is: 'done', id, ...done }), (err: unknown) => send({ is: 'done', id, error: why(err) }));
const over = () => Promise.reject(new Error('That turn is over.'));

parentPort.on('message', (e) => {
  const m = e.data as ToVoices;
  if (m.do === 'load') {
    models = loadModels(m.dir);
    models.catch((err: unknown) => send({ is: 'failed', error: why(err) }));
    if (m.separator) {
      separator = loadSeparator(m.dir);
      separator.catch((err: unknown) => send({ is: 'cannotSeparate', error: why(err) }));
    }
    return;
  }
  if (m.do === 'voices') [voices, samples] = [m.voices, m.samples ?? {}];
  if (!models) return;
  const turn = 'turn' in m ? turns.get(m.turn) : undefined;
  switch (m.do) {
    case 'open': {
      const pieces = models.then((ready) => new Pieces(ready, voices));
      pieces.catch(() => undefined);
      turns.set(m.turn, { pieces, sound: [], gone: 0 });
      break;
    }
    case 'close':
      turns.delete(m.turn);
      break;
    case 'hear':
      if (!turn) break;
      if (separator) {
        turn.sound.push(m.samples);
        if (turn.sound.length * m.samples.length > MOST) turn.gone += turn.sound.shift()!.length;
        turn.live?.hear(m.samples);
      }
      turn.pieces.then((p) => p.hear(m.samples)).then(
        (update) => turns.has(m.turn) && send({ is: 'heard', turn: m.turn, update }),
        () => turns.delete(m.turn) && send({ is: 'broken', turn: m.turn }),
      );
      break;
    case 'separate':
      if (!turn || turn.lone) break;
      turn.lone = separate(m.turn, turn, m.member, m.from);
      turn.lone.catch(() => turns.get(m.turn) === turn && send({ is: 'notSeparated', turn: m.turn }));
      break;
    case 'finish':
      answer(m.id, turn ? turn.pieces.then(async (p) => ({ update: await p.finish() })) : over());
      break;
    case 'whole':
      answer(m.id, turn ? turn.pieces.then(async (p) => ({ examined: await p.examined() })) : over());
      break;
    case 'finishSeparated':
      answer(m.id, turn?.lone ? turn.lone.then(async (l) => ({ update: await l.finish() })) : over());
      break;
    case 'separated':
      answer(m.id, turn?.lone ? turn.lone.then((l) => ({ sound: l.sound(m.parts) })) : over());
      break;
    case 'examine':
      answer(m.id, models.then(async (ready) => ({ examined: await examine(ready, m.samples) })));
      break;
  }
});
