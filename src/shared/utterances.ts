/** A stretch of talking, as sound at 16 kHz. Times are in ms since the start. */
export interface Utterance {
  from: number;
  to: number;
  sound: Float32Array;
}

const PER_MS = 16;
/** A pause this long is the end of a sentence. */
const PAUSE_MS = 650;
/** Somebody who goes on for this long is cut at the first short breath, and later anywhere. */
const LONG_MS = 9_000;
const BREATH_MS = 200;
const LONGEST_MS = 15_000;
/** Kept from before the first sound: a word begins softer than it goes on. */
const LEAD_MS = 300;
/** A click or a cough. */
const LEAST_MS = 240;
/** Softer is silence, whatever the room. */
const SILENT = 0.004;
/** Louder than this is never taken for the room: under music somebody may be talking, and losing that is worse than asking for nothing. */
const ROOM = 0.01;

/** Cuts sound that goes on into sentences, by the pauses in it. */
export class Utterances {
  private lumps: Array<{ sound: Float32Array; at: number }> = [];
  private talking = false;
  private voiced = 0;
  private quiet = 0;
  private around = SILENT;
  /** Up to here has been listened. */
  at = 0;

  /** `floor`: how loud a voice has to be. */
  constructor(private floor = SILENT) {}

  hear(sound: Float32Array): Utterance | undefined {
    const ms = sound.length / PER_MS;
    const level = Math.sqrt(sound.reduce((sum, x) => sum + x * x, 0) / Math.max(1, sound.length));
    const loud = level > Math.max(this.floor, this.around * 2.2);
    // Down at once and up slowly: a sentence is not the room, music that goes on becomes it.
    this.around = level < this.around ? this.around * 0.7 + level * 0.3 : Math.min(ROOM, this.around * 0.997 + level * 0.003);
    this.lumps.push({ sound, at: this.at });
    this.at += ms;
    if (loud) {
      this.talking = true;
      this.voiced += ms;
      this.quiet = 0;
    } else if (this.talking) this.quiet += ms;
    else while (this.lumps.length > 0 && this.at - this.lumps[0].at > LEAD_MS + ms) this.lumps.shift();

    if (!this.talking) return undefined;
    const length = this.at - this.lumps[0].at;
    return this.quiet >= PAUSE_MS || (length >= LONG_MS && this.quiet >= BREATH_MS) || length >= LONGEST_MS ? this.cut() : undefined;
  }

  /** What there is, when it stops in the middle of a sentence. */
  cut(): Utterance | undefined {
    const { lumps, voiced } = this;
    this.lumps = [];
    this.talking = false;
    this.voiced = this.quiet = 0;
    return voiced >= LEAST_MS && lumps.length > 0 ? { from: lumps[0].at, to: this.at, sound: joined(lumps.map((l) => l.sound)) } : undefined;
  }
}

export function joined(parts: Float32Array[]): Float32Array {
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/** Several sentences as one, when the speech engine is asked less often than people pause. */
export const together = (some: Utterance[]): Utterance => ({ from: some[0].from, to: some[some.length - 1].to, sound: joined(some.map((u) => u.sound)) });
