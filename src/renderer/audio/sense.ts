import { tap } from './tap';

/**
 * Hears whether somebody speaks, instead of how loud it is: a door, a fan or typing is not speech.
 * `speaking` is undefined while that is not known, and then the loudness has to do.
 */
export class SpeechSense {
  speaking?: boolean;
  private readonly turn = crypto.randomUUID();
  private stopTap?: () => void;
  private off?: () => void;
  private closed = false;

  async open(stream: MediaStream): Promise<void> {
    const api = window.chute;
    if (!api?.listening || !api.onSensed) return;
    this.off = api.onSensed((turn, speaking) => {
      if (turn === this.turn) this.speaking = speaking;
    });
    try {
      if ((await api.listening({ do: 'sense', turn: this.turn })) !== true) return this.close();
      const stop = await tap(stream, stream, (sound) => !this.closed && api.hearSense(this.turn, sound));
      if (this.closed) stop();
      else this.stopTap = stop;
    } catch {
      this.close();
    }
  }

  close(): void {
    this.stopTap?.();
    this.stopTap = undefined;
    this.off?.();
    this.off = undefined;
    this.speaking = undefined;
    if (!this.closed) void window.chute?.listening?.({ do: 'close', turn: this.turn }).catch(() => undefined);
    this.closed = true;
  }
}
