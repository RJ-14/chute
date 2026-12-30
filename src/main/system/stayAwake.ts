/** Keeps the screen on while the computer is plugged in, when the user asked for that. */
export class StayAwake {
  private wanted = false;
  private held?: number;

  constructor(
    private readonly blocker: { start(): number; stop(id: number): void },
    private readonly plugged: () => boolean,
  ) {}

  /** Also when the plug goes in or out. */
  update(wanted = this.wanted): void {
    this.wanted = wanted;
    const hold = wanted && this.plugged();
    if (hold && this.held === undefined) this.held = this.blocker.start();
    if (!hold && this.held !== undefined) {
      this.blocker.stop(this.held);
      this.held = undefined;
    }
  }
}
