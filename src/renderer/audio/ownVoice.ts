/** Speech reaches the microphone up to this many looks after it was played. */
const DELAY_LOOKS = 12;
/** A system voice cannot be measured, so it counts as evenly loud. */
const UNMEASURED = 0.1;
const LEARN_LOOKS = 8;

/** Knows how loud Chute's own voice comes back into the microphone, so that is not taken for a person. */
export class OwnVoice {
  /** Loudness in the microphone for each unit of loudness played. */
  private echo = 0;
  private learned = 0;
  private played: number[] = [];

  /** The loudest its own voice may be at this moment. Call it at every look. */
  now(playing: number | undefined): number {
    this.played = [...this.played, playing ?? UNMEASURED].slice(-DELAY_LOOKS);
    if (this.loudest < 0.005) return 0;
    return this.learned < LEARN_LOOKS ? Infinity : this.echo * this.loudest;
  }

  /** What the microphone heard while nobody seemed to talk. */
  learn(level: number): void {
    if (this.loudest < 0.005) return;
    const echo = level / this.loudest;
    if (this.learned < LEARN_LOOKS) {
      this.learned++;
      this.echo = Math.max(this.echo, echo);
    } else this.echo += (echo - this.echo) * (echo > this.echo ? 0.25 : 0.005);
  }

  /** That was not a person after all. `echo` is what `ratio` gave at its loudest. */
  wasMe(echo: number): void {
    this.echo = Math.max(this.echo, echo);
  }

  ratio(level: number): number {
    return this.loudest < 0.005 ? 0 : level / this.loudest;
  }

  private get loudest(): number {
    return Math.max(0, ...this.played);
  }
}
