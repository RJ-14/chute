import type { FilterShape } from '../../../shared/micFilters';
import { Biquad } from './biquad';
import { Denoise } from './denoise';

const toDb = (x: number) => 20 * Math.log10(x + 1e-7);
const toGain = (db: number) => 10 ** (db / 20);
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/** How loud a voice leaves here. */
const TARGET = -20;
/** Below this the browser does it alone; above it, noise is also taken out here. */
const OWN_NOISE = 0.4;
const HOLD_BLOCKS = 30;

/** The sound processing of one filter. Knows nothing about browsers, so it can be tested and used on recordings. */
export class MicDsp {
  private readonly block: number;
  private readonly heard: Float32Array;
  private readonly ready: Float32Array;
  private readonly later: Float32Array;
  private laterLevel = -140;
  private at = 0;

  private low = new Biquad();
  private body = new Biquad();
  private edge = new Biquad();
  private readonly sharp = new Biquad();
  private readonly denoise: Denoise;

  /** The room without anybody talking, in decibels. */
  private room = NaN;
  private user: number;
  /** Whether somebody as loud as the user has talked since the microphone opened. */
  private sure = false;
  private open = HOLD_BLOCKS;
  private gate = 1;
  private lift = 0;
  private even = 0;
  private gain = 1;
  private hush = 1;

  /** `voice` is how loud the user was the last time, from `voice` below. */
  constructor(private readonly rate: number, private numbers: FilterShape, voice = NaN) {
    this.block = Math.round(rate / 100);
    [this.heard, this.ready, this.later] = [0, 0, 0].map(() => new Float32Array(this.block));
    this.denoise = new Denoise(rate);
    this.sharp.highPass(rate, 5500);
    this.user = voice;
    this.shape = numbers;
  }

  /** How loud the user is, in decibels. NaN before anybody has talked. */
  get voice(): number {
    return this.user;
  }

  /** Can be changed while it works. */
  set shape(shape: FilterShape) {
    this.numbers = shape;
    this.low = new Biquad();
    if (shape.rumble > 0) this.low.highPass(this.rate, shape.rumble);
    this.body = new Biquad().bell(this.rate, 300, 1, -3 * shape.clarity);
    this.edge = new Biquad().bell(this.rate, 3200, 0.8, 6 * shape.clarity);
  }

  /** Any number of samples; the same number comes out, a few hundredths of a second later. */
  process(input: Float32Array, output: Float32Array): void {
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      this.heard[this.at] = Number.isFinite(x) ? x : 0;
      output[i] = this.ready[this.at];
      if (++this.at === this.block) {
        this.at = 0;
        this.work();
      }
    }
  }

  private work(): void {
    const { heard, ready, later, numbers: n, block } = this;
    const strength = clamp((n.noise - OWN_NOISE) / (1 - OWN_NOISE), 0, 1);
    let sum = 0;
    for (let i = 0; i < block; i++) {
      let x = n.rumble > 0 ? this.low.next(heard[i]) : heard[i];
      if (strength > 0) x = this.denoise.next(x, strength);
      heard[i] = x;
      sum += x * x;
    }
    const level = toDb(Math.sqrt(sum / block));
    const talks = this.listen(level);

    // The gate knows this block already, and works on the one before it: a first sound is not cut off.
    const gateTo = this.gateFor(level, talks);
    const gateFrom = this.gate;
    this.gate = gateTo > gateFrom ? gateTo : gateFrom + (gateTo - gateFrom) * 0.12;

    const gainFrom = this.gain;
    this.gain = this.levelFor(this.laterLevel);

    let all = 0;
    let high = 0;
    for (let i = 0; i < block; i++) {
      const part = i / block;
      let x = later[i];
      if (n.clarity > 0) x = this.edge.next(this.body.next(x));
      if (n.hiss > 0) {
        const s = this.sharp.next(x);
        all += x * x;
        high += s * s;
        x -= s * (1 - this.hush);
      }
      x *= (gateFrom + (this.gate - gateFrom) * part) * (gainFrom + (this.gain - gainFrom) * part);
      const loud = Math.abs(x);
      ready[i] = loud < 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((loud - 0.7) / 0.29));
    }
    if (n.hiss > 0) {
      // An s is mostly high; a vowel never is.
      const share = all > 1e-9 ? high / all : 0;
      this.hush += (toGain(-14 * n.hiss * clamp((share - 0.25) / 0.35, 0, 1)) - this.hush) * 0.5;
    }
    later.set(heard);
    this.laterLevel = level;
  }

  /** Learns how loud the room is, and the user. Says whether somebody talks. */
  private listen(level: number): boolean {
    if (Number.isNaN(this.room)) this.room = level;
    this.room += level < this.room ? (level - this.room) * 0.3 : Math.min(level - this.room, 0.04);
    const talks = level > Math.max(this.room + 9, -62);
    if (!talks) return false;
    if (Number.isNaN(this.user)) this.user = level;
    if (level > this.user - 4) this.sure = true;
    // Up at once, down slowly: with a gate a television must not become the user during a pause.
    const seconds = !this.sure ? 0.8 : this.numbers.background > 0 ? 20 : 12 - 10.8 * this.numbers.evenness;
    this.user += (level - this.user) * (level > this.user ? 0.12 : 0.01 / seconds);
    return true;
  }

  private gateFor(level: number, talks: boolean): number {
    const { background } = this.numbers;
    if (background === 0 || Number.isNaN(this.user)) return 1;
    if (talks && level > this.user - (24 - 16 * background)) this.open = HOLD_BLOCKS;
    else if (this.open > 0) this.open--;
    return this.open > 0 ? 1 : toGain(-(8 + 22 * background));
  }

  private levelFor(level: number): number {
    const { evenness, volume } = this.numbers;
    if (Number.isNaN(this.user)) return toGain(volume);
    const lift = clamp(TARGET - this.user, -14, 30);
    this.lift = this.gain === 1 && this.lift === 0 ? lift : this.lift + (lift - this.lift) * 0.08;
    const soft = level > Math.max(this.room + 9, -62) ? clamp(0.6 * evenness * (this.user - level), -6, 10) : 0;
    this.even += (soft - this.even) * (soft < this.even ? 0.4 : 0.15);
    return toGain(this.lift + this.even + volume);
  }
}
