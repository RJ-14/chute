import type { Part, Piece, Update } from '../../shared/voice';
import { RATE } from './fbank';
import type { Pieces } from './pieces';
import { joinedSound, Separated, Step } from './separate';

const PER_MS = RATE / 1000;
/** A quarter of a second at once. In smaller lumps it takes more of the processor. */
const LUMP = 4000;
/** So much of the original stays in it. It covers what separating damages: a speech engine makes fewer mistakes. */
const ORIGINAL = 0.1;

/** One voice, taken out of the sound of a turn from some moment on. Times are those of the turn. */
export class Lone {
  private readonly stream: Separated;
  private waiting: Float32Array[] = [];
  /** What went in and has not come out yet. */
  private original: Float32Array = new Float32Array(0);
  private kept: Float32Array[] = [];
  private busy?: Promise<void>;
  private ending = false;
  private failed?: unknown;

  constructor(private o: { step: Step; pieces: Pick<Pieces, 'hear' | 'finish'>; from: number; tell: (u: Update) => void; failed?: () => void }) {
    this.stream = new Separated(o.step);
  }

  hear(sound: Float32Array): void {
    if (this.ending || this.failed) return;
    this.waiting.push(sound);
    this.busy ??= this.work().catch((err: unknown) => {
      this.failed = err;
      this.o.failed?.();
    }).finally(() => (this.busy = undefined));
  }

  /** Nothing follows. Takes as long as it is behind. */
  async finish(): Promise<Update> {
    this.ending = true;
    await this.busy;
    if (this.failed) throw this.failed;
    await this.work(true);
    await this.out(await this.stream.end());
    return this.here(await this.o.pieces.finish());
  }

  sound(parts: Array<[from: number, to: number]>): Float32Array {
    const all = joinedSound(this.kept);
    const at = (ms: number) => Math.max(0, Math.round((ms - this.o.from) * PER_MS));
    return joinedSound(parts.map(([from, to]) => all.subarray(at(from), at(to))));
  }

  private async work(all = false): Promise<void> {
    for (;;) {
      const ready = this.waiting.reduce((n, w) => n + w.length, 0);
      if (ready === 0 || (!all && ready < LUMP)) return;
      const sound = joinedSound(this.waiting.splice(0));
      // Not everything it is behind on at once, or nothing would be known until the end of it.
      if (sound.length > 2 * LUMP) this.waiting.unshift(sound.slice(2 * LUMP));
      const lump = sound.slice(0, 2 * LUMP);
      this.original = joinedSound([this.original, lump]);
      await this.out(await this.stream.push(lump));
    }
  }

  private async out(voice: Float32Array): Promise<void> {
    if (voice.length === 0) return;
    this.kept.push(voice.map((x, i) => x + ORIGINAL * (this.original[i] ?? 0)));
    this.original = this.original.slice(voice.length);
    // Recognized without the original: that has the others in it.
    this.o.tell(this.here(await this.o.pieces.hear(voice)));
  }

  private here({ at, pieces, parts }: Update): Update {
    const moved = <T extends Piece | Part>(p: T): T => ({ ...p, from: p.from + this.o.from, to: p.to + this.o.from });
    return { at: at + this.o.from, pieces: pieces.map(moved), ...(parts && { parts: parts.map(moved) }) };
  }
}
