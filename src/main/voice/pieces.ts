import { LEAST_MS, Part, PAUSE_MS, Piece, PIECE_MS, Update } from '../../shared/voice';
import { FRAME, Models, unit } from './engine';
import { RATE } from './fbank';

const FRAME_MS = (FRAME / RATE) * 1000;
const STARTS = 0.5;
const GOES_ON = 0.35;
/** How much speech there has to be for a look at whose voice it is, before the piece ends. */
const LOOKS = [700, 1200, 1700];
const PART = Math.round(1000 / FRAME_MS);
const STEP = Math.round(500 / FRAME_MS);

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

/** Turns the sound of one microphone into pieces of speech, and says of each how much it sounds like the voices it knows. */
export class Pieces {
  private rest = new Float32Array(0);
  private frames = 0;
  private count = 0;
  private piece?: Piece;
  private sound: Float32Array[] = [];
  private looked = 0;
  private changed = new Map<number, Piece>();
  /** Speech since the last pause, the last second of it. */
  private run: Array<{ sound: Float32Array; at: number }> = [];
  private fresh = 0;
  private parts: Part[] = [];
  private busy: Promise<unknown> = Promise.resolve();

  private speech: (frame: Float32Array) => Promise<number>;

  constructor(private models: Models, private voices: Record<string, Float32Array>) {
    this.speech = models.stream();
  }

  /** Listens in the order in which it is called. */
  hear(samples: Float32Array): Promise<Update> {
    return this.after(async () => {
      const all = new Float32Array(this.rest.length + samples.length);
      all.set(this.rest);
      all.set(samples, this.rest.length);
      let i = 0;
      for (; i + FRAME <= all.length; i += FRAME) await this.frame(all.slice(i, i + FRAME));
      this.rest = all.slice(i);
      return this.update();
    });
  }

  /** Nothing follows: what is open ends here. */
  finish(): Promise<Update> {
    return this.after(async () => {
      await this.pause();
      return this.update();
    });
  }

  private after(work: () => Promise<Update>): Promise<Update> {
    const done = this.busy.then(work);
    this.busy = done.catch(() => undefined);
    return done;
  }

  private update(): Update {
    const pieces = [...this.changed.values()].map((p) => ({ ...p }));
    this.changed.clear();
    const parts = this.parts.splice(0);
    return { at: Math.round(this.frames * FRAME_MS), pieces, ...(parts.length > 0 && { parts }) };
  }

  private async frame(frame: Float32Array): Promise<void> {
    const sure = await this.speech(frame);
    const from = this.frames++ * FRAME_MS;
    const now = from + FRAME_MS;
    if (sure < (this.piece ? GOES_ON : STARTS)) {
      if (this.run.length > 0 && now - this.run.at(-1)!.at - FRAME_MS >= PAUSE_MS) await this.pause();
      return;
    }
    this.piece ??= { n: this.count++, from: Math.round(from), to: 0, open: true, spoken: 0 };
    const { piece } = this;
    this.sound.push(frame);
    // A word dies out in the room for a while; it ends where it was surely speech.
    if (sure >= STARTS) piece.to = Math.round(now);
    piece.spoken = Math.round(this.sound.length * FRAME_MS);
    this.changed.set(piece.n, piece);
    this.run = [...this.run.slice(1 - PART), { sound: frame, at: from }];
    if (++this.fresh >= STEP && this.run.length === PART) await this.part();
    if (piece.spoken >= PIECE_MS) await this.end();
    else if (piece.spoken >= (LOOKS[this.looked] ?? Infinity)) {
      this.looked++;
      await this.look(piece);
    }
  }

  private async look(piece: Piece): Promise<void> {
    piece.scores = await this.scores(this.sound);
    this.changed.set(piece.n, piece);
  }

  private async part(): Promise<void> {
    this.fresh = 0;
    const [from, to] = [this.run[0].at, this.run.at(-1)!.at + FRAME_MS].map(Math.round);
    this.parts.push({ from, to, scores: await this.scores(this.run.map((f) => f.sound)) });
  }

  private async scores(sound: Float32Array[]): Promise<Record<string, number>> {
    const print = await this.models.print(joined(sound));
    return Object.fromEntries(Object.entries(this.voices).map(([id, voice]) => [id, Math.round(alike(print, voice) * 1000) / 1000]));
  }

  private async pause(): Promise<void> {
    // The end of it has not been looked at by itself yet.
    if (this.run.length === PART && this.fresh > STEP / 2) await this.part();
    this.run = [];
    this.fresh = 0;
    await this.end();
  }

  private async end(): Promise<void> {
    const { piece } = this;
    if (!piece) return;
    if (piece.spoken >= LEAST_MS) await this.look(piece);
    piece.open = false;
    this.changed.set(piece.n, piece);
    this.piece = undefined;
    this.sound = [];
    this.looked = 0;
  }
}
