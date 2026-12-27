/** In place, for a power of two. */
function fft(re: Float64Array, im: Float64Array, back: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const turn = ((back ? 2 : -2) * Math.PI) / size;
    const stepRe = Math.cos(turn), stepIm = Math.sin(turn);
    for (let from = 0; from < n; from += size) {
      let wRe = 1, wIm = 0;
      for (let i = from; i < from + size / 2; i++) {
        const j = i + size / 2;
        const tRe = re[j] * wRe - im[j] * wIm, tIm = re[j] * wIm + im[j] * wRe;
        [re[j], im[j]] = [re[i] - tRe, im[i] - tIm];
        re[i] += tRe;
        im[i] += tIm;
        [wRe, wIm] = [wRe * stepRe - wIm * stepIm, wRe * stepIm + wIm * stepRe];
      }
    }
  }
}

const PARTS = 5;
/** The least power is lower than the usual power of the same noise. */
const BIAS = 2.4;

/** Takes out steady noise: what is always there at a pitch is taken for noise, what comes on top for a voice. */
export class Denoise {
  private readonly size: number;
  private readonly hop: number;
  private readonly window: Float64Array;
  private readonly heard: Float64Array;
  private readonly made: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly power: Float64Array;
  private readonly gain: Float64Array;
  /** The least power of each pitch, in the last parts of a second. */
  private readonly least: Float64Array[];
  private readonly partFrames: number;
  private frames = 0;
  private at = 0;

  constructor(rate: number) {
    this.size = 2 ** Math.round(Math.log2(rate * 0.021));
    this.hop = this.size / 4;
    this.window = Float64Array.from({ length: this.size }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size)));
    [this.heard, this.made, this.re, this.im] = [0, 0, 0, 0].map(() => new Float64Array(this.size));
    const bins = this.size / 2 + 1;
    this.power = new Float64Array(bins);
    this.gain = new Float64Array(bins).fill(1);
    this.least = Array.from({ length: PARTS }, () => new Float64Array(bins).fill(Infinity));
    this.partFrames = Math.round((0.25 * rate) / this.hop);
  }

  /** `strength` from 0 to 1. The sound comes out one window later. */
  next(x: number, strength: number): number {
    const { hop, size, at } = this;
    const y = this.made[at];
    this.heard[size - hop + at] = x;
    if (++this.at === hop) {
      this.at = 0;
      this.frame(strength);
    }
    return y;
  }

  private frame(strength: number): void {
    const { size, hop, re, im, window, heard, made, power, gain, least } = this;
    for (let i = 0; i < size; i++) re[i] = heard[i] * window[i];
    im.fill(0);
    fft(re, im, false);

    const part = Math.floor(this.frames / this.partFrames) % PARTS;
    if (this.frames % this.partFrames === 0) least[part].fill(Infinity);
    // At the start nobody knows yet what is noise, and it could be the first word.
    const sure = Math.min(1, (this.frames * hop) / size / 25);
    const floor = 10 ** ((-(4 + 10 * strength) * sure) / 20);
    const over = (0.9 + 0.7 * strength) * sure;
    this.frames++;

    const bins = power.length;
    const wanted = this.wanted;
    for (let k = 0; k < bins; k++) {
      power[k] = 0.8 * power[k] + 0.2 * (re[k] * re[k] + im[k] * im[k]);
      least[part][k] = Math.min(least[part][k], power[k]);
      let noise = Infinity;
      for (const l of least) noise = Math.min(noise, l[k]);
      wanted[k] = power[k] > 0 ? Math.max(floor, 1 - (over * BIAS * noise) / power[k]) : 1;
    }
    for (let k = 0; k < bins; k++) {
      // Neighbours together: one pitch alone going on and off sounds like water.
      const now = (wanted[Math.max(0, k - 1)] + wanted[k] + wanted[Math.min(bins - 1, k + 1)]) / 3;
      gain[k] += (now - gain[k]) * (now > gain[k] ? 0.6 : 0.25);
      re[k] *= gain[k];
      im[k] *= gain[k];
      if (k > 0 && k < bins - 1) {
        re[size - k] = re[k];
        im[size - k] = -im[k];
      }
    }
    fft(re, im, true);
    made.copyWithin(0, hop);
    made.fill(0, size - hop);
    for (let i = 0; i < size; i++) made[i] += (re[i] / size) * window[i] * 0.5;
    heard.copyWithin(0, hop);
  }

  private get wanted(): Float64Array {
    return (this.room ??= new Float64Array(this.power.length));
  }
  private room?: Float64Array;
}
