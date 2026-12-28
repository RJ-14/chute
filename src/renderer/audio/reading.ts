import { BUILT_IN, MicSettings, STANDARD } from '../../shared/micFilters';
import type { Sample } from '../../shared/voice';
import { Microphone, openMicrophone } from './microphone';
import { tap } from './tap';

const LUMP_MS = 100;
/** Enough to be a sentence, then this much silence ends it. */
const SPOKEN_MS = 1500;
const PAUSE_MS = 900;
const MOST_MS = 15_000;
const LEAD = 3;

const loudness = (s: Float32Array): number => Math.sqrt(s.reduce((sum, x) => sum + x * x, 0) / s.length);
function join(lumps: Float32Array[]): Float32Array {
  const all = new Float32Array(lumps.reduce((n, l) => n + l.length, 0));
  let at = 0;
  for (const l of lumps) {
    all.set(l, at);
    at += l.length;
  }
  return all;
}

/** Records sentences that are read aloud, bare and as the browser makes it, at the same time. */
export class Reading {
  private mics: Microphone[] = [];
  private stopTap?: () => void;
  private closed = false;
  private taking?: (bare: Float32Array, standard: Float32Array) => void;
  private give?: () => void;

  constructor(private settings: MicSettings, private onLevel: (level: number) => void) {}

  async open(): Promise<void> {
    for (const filter of [BUILT_IN[0], STANDARD]) {
      this.mics.push(await openMicrophone(this.settings, filter));
      if (this.closed) return this.close();
    }
    this.stopTap = await tap(this.mics[0].raw, this.mics[1].raw, (bare, standard) => {
      this.onLevel(Math.min(1, loudness(standard) * 8));
      this.taking?.(bare, standard);
    });
    if (this.closed) this.close();
    return undefined;
  }

  /** The next sentence: from the first word until a pause, or until `enough` is called. Undefined after `close`. */
  sentence(): Promise<Sample | undefined> {
    return new Promise((resolve) => {
      const bare: Float32Array[] = [];
      const standard: Float32Array[] = [];
      let room = 0.004;
      let spoken = 0;
      let quiet = 0;
      const done = () => {
        this.taking = this.give = undefined;
        resolve(this.closed || standard.length === 0 ? undefined : { bare: join(bare), standard: join(standard) });
      };
      this.give = done;
      this.taking = (b, s) => {
        bare.push(b);
        standard.push(s);
        const level = loudness(s);
        if (level > Math.max(0.008, room * 3)) {
          spoken += LUMP_MS;
          quiet = 0;
        } else {
          room = room * 0.9 + level * 0.1;
          quiet += LUMP_MS;
          // Waiting for the first word takes as long as it takes.
          if (spoken === 0 && bare.length > LEAD) {
            bare.shift();
            standard.shift();
          }
        }
        if ((spoken >= SPOKEN_MS && quiet >= PAUSE_MS) || bare.length * LUMP_MS >= MOST_MS) done();
      };
    });
  }

  enough(): void {
    this.give?.();
  }

  close(): void {
    this.closed = true;
    this.give?.();
    this.stopTap?.();
    this.stopTap = undefined;
    this.mics.splice(0).forEach((m) => m.close());
  }
}
