/** One filter of the second order, after the formulas of Robert Bristow-Johnson. */
export class Biquad {
  private a1 = 0;
  private a2 = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private z1 = 0;
  private z2 = 0;

  /** Keeps what is above `hz`. */
  highPass(rate: number, hz: number): this {
    const { cos, alpha } = Biquad.at(rate, hz, Math.SQRT1_2);
    return this.set((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
  }

  /** Lifts or lowers what is around `hz`. */
  bell(rate: number, hz: number, q: number, db: number): this {
    const { cos, alpha } = Biquad.at(rate, hz, q);
    const a = 10 ** (db / 40);
    return this.set(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
  }

  next(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  private static at(rate: number, hz: number, q: number) {
    const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
    return { cos: Math.cos(w), alpha: Math.sin(w) / (2 * q) };
  }

  private set(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): this {
    [this.b0, this.b1, this.b2, this.a1, this.a2] = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    return this;
  }
}
