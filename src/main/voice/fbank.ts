/** Sound as the voice model wants it: 80 bands of pitch, every 10 ms, made the way the Kaldi library does. */
export const RATE = 16_000;
export const BANDS = 80;
const WINDOW = 400;
const SHIFT = 160;
const SIZE = 512;
const LOWEST = 1.1920929e-7;

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);

const shape = Float64Array.from({ length: WINDOW }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1))) ** 0.85);

/** Which part of each frequency goes to which band. */
const bands = (() => {
  const [low, high] = [mel(20), mel(RATE / 2)];
  const step = (high - low) / (BANDS + 1);
  return Array.from({ length: BANDS }, (_, b) => {
    const [left, centre, right] = [low + b * step, low + (b + 1) * step, low + (b + 2) * step];
    const parts: Array<[bin: number, weight: number]> = [];
    for (let bin = 0; bin < SIZE / 2; bin++) {
      const m = mel((bin * RATE) / SIZE);
      if (m > left && m < right) parts.push([bin, m <= centre ? (m - left) / (centre - left) : (right - m) / (right - centre)]);
    }
    return parts;
  });
})();

const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / SIZE));
const sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / SIZE));

function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const half = len >> 1;
    const by = SIZE / len;
    for (let i = 0; i < SIZE; i += len) {
      for (let k = 0; k < half; k++) {
        const [c, s] = [cos[k * by], sin[k * by]];
        const [a, b] = [i + k, i + k + half];
        const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
        [re[b], im[b]] = [re[a] - x, im[a] - y];
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** One row of bands for each 10 ms, without what the microphone and the room add everywhere. */
export function features(samples: Float32Array): { frames: number; data: Float32Array } {
  const n = samples.length;
  const frames = Math.floor((n + SHIFT / 2) / SHIFT);
  const data = new Float32Array(frames * BANDS);
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  // Past the edges the sound is mirrored.
  const at = (i: number): number => {
    let k = i;
    while (k < 0 || k >= n) k = k < 0 ? -k - 1 : 2 * n - 1 - k;
    return samples[k];
  };
  const mean = new Float64Array(BANDS);
  for (let f = 0; f < frames; f++) {
    const from = f * SHIFT + SHIFT / 2 - WINDOW / 2;
    re.fill(0);
    im.fill(0);
    let sum = 0;
    for (let i = 0; i < WINDOW; i++) sum += re[i] = at(from + i);
    for (let i = 0; i < WINDOW; i++) re[i] -= sum / WINDOW;
    for (let i = WINDOW - 1; i > 0; i--) re[i] -= 0.97 * re[i - 1];
    re[0] -= 0.97 * re[0];
    for (let i = 0; i < WINDOW; i++) re[i] *= shape[i];
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let power = 0;
      for (const [bin, weight] of bands[b]) power += weight * (re[bin] ** 2 + im[bin] ** 2);
      const value = Math.log(Math.max(power, LOWEST));
      data[f * BANDS + b] = value;
      mean[b] += value / frames;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] -= mean[i % BANDS];
  return { frames, data };
}
