import type { ListenTo } from '../../shared/voiceTurn';
import { Turn, TurnEnd } from '../../shared/voiceTurn';
import type { VoiceHeard } from '../../shared/voice';
import type { Microphone } from './microphone';
import { tap, TAP_RATE } from './tap';
import { wav } from './wav';

const PER_MS = TAP_RATE / 1000;
/** While nobody has started talking, no more than this is kept. */
const BEFORE_MS = 5_000;
/** A piece starts a little after the first sound of a word. */
const LEAD_MS = 250;
/** Longer without a word from the model means that it is stuck. */
const STUCK_MS = 6_000;
const FRESH_MS = 120;
/** Less speech says too little about a voice. */
const LEARN_MS = 3000;

/** Listens to an open microphone together with the model that tells voices apart. */
export class Recognition {
  turn: Turn;
  /** Nothing can be said about voices any more. What was said is not lost. */
  broken = false;
  private readonly id = crypto.randomUUID();
  private stopTap?: () => void;
  private off?: () => void;
  private closed = false;
  /** What the speech engine would get, from `keptFrom` ms on. */
  private kept: Float32Array[] = [];
  private keptFrom = 0;
  private sent = 0;
  private from = 0;
  private started = false;
  private tookAt = 0;

  constructor(private who: { listenTo: ListenTo; last?: () => { who: string; ago: number } | undefined }) {
    this.turn = this.fresh();
  }

  private fresh(): Turn {
    return new Turn({ listenTo: this.who.listenTo, last: this.who.last?.() });
  }

  /** Begins at once; what is heard before the model is ready waits for it. */
  async open(mic: Microphone, trying = false): Promise<void> {
    const api = window.chute;
    this.off = api?.onVoiceHeard?.((h) => this.heard(h));
    try {
      const [opened, stop] = await Promise.all([
        api!.voices({ do: 'open', turn: this.id, trying }),
        tap(mic.raw, mic.stream, (raw, filtered) => this.sound(raw, filtered)),
      ]);
      this.stopTap = stop;
      if (this.closed) return this.close();
      if (!opened.ok) this.broken = true;
    } catch {
      this.broken = true;
    }
  }

  private sound(raw: Float32Array, filtered: Float32Array): void {
    if (this.closed) return;
    window.chute?.hearVoice(this.id, raw);
    this.kept.push(filtered);
    this.sent += raw.length / PER_MS;
    while (!this.started && this.sent - this.keptFrom > BEFORE_MS) this.keptFrom += this.kept.shift()!.length / PER_MS;
    if (this.sent - this.turn.at > STUCK_MS && this.sent > STUCK_MS) this.broken = true;
  }

  private heard({ turn, update }: VoiceHeard): void {
    if (turn !== this.id || this.closed) return;
    if (!update) this.broken = true;
    else this.take(update);
  }

  private take(update: NonNullable<VoiceHeard['update']>): void {
    this.tookAt = Date.now();
    this.turn.take({ at: update.at, pieces: update.pieces.filter((p) => p.to > this.from), parts: update.parts?.filter((p) => p.from >= this.from) });
  }

  /** Somebody starts talking about now: what was said before is not part of it. */
  begin(): void {
    this.started = true;
    this.from = Math.max(0, this.sent - 600);
    const pieces = this.turn.since(this.from);
    this.turn = this.fresh();
    this.turn.take(pieces);
  }

  /** How long this turn has lasted, as far as was listened to. */
  get elapsed(): number {
    return Math.max(0, this.turn.at - this.from);
  }
  /** How long nobody Chute listens to has said anything. Undefined while they have not said a word. */
  get quiet(): number | undefined {
    const { lastMine, at } = this.turn;
    // The time since the last word from the model counts too; what it has not heard yet comes within a moment.
    return lastMine === undefined ? undefined : at - lastMine + Math.min(FRESH_MS, Date.now() - this.tookAt);
  }

  async finish(): Promise<TurnEnd | undefined> {
    this.stopTap?.();
    this.stopTap = undefined;
    if (this.broken) return undefined;
    // After a pause everything is known already.
    if (this.turn.settled) return this.turn.end();
    const reply = await window.chute?.voices({ do: 'finish', turn: this.id }).catch(() => undefined);
    // It broke on the last word.
    if (!reply?.ok || this.broken) return undefined;
    if (reply.update) this.take(reply.update);
    return this.turn.end();
  }

  /**
   * Chute may get to know this voice better from this turn. `later`: when they say that it was them; gives what to say
   * it about. Undefined when there is nothing to learn from.
   */
  learn(who: string, later = false): string | undefined {
    if (this.broken || this.turn.spoken < LEARN_MS || (later ? this.turn.others : !this.turn.clean)) return undefined;
    void window.chute?.voices({ do: 'learn', turn: this.id, member: who, ...(later && { later }) }).catch(() => undefined);
    return this.id;
  }

  /** The turn as a sound file, without these parts. */
  without(cut: Array<[from: number, to: number]>, until = Infinity): Blob {
    const parts: Array<[number, number]> = [];
    let at = Math.max(this.keptFrom, (this.turn.first ?? 0) - LEAD_MS);
    for (const [from, to] of [...cut].sort((a, b) => a[0] - b[0])) {
      if (from > at) parts.push([at, from]);
      at = Math.max(at, to);
    }
    const end = Math.min(until, this.sent);
    if (end > at) parts.push([at, end]);
    return this.only(parts.map(([a, b]) => [a, Math.min(b, end)]));
  }

  only(parts: Array<[from: number, to: number]>): Blob {
    const all = new Float32Array(this.kept.reduce((n, k) => n + k.length, 0));
    let n = 0;
    for (const k of this.kept) {
      all.set(k, n);
      n += k.length;
    }
    const cut = parts.map(([a, b]) => all.subarray(Math.max(0, Math.round((a - this.keptFrom) * PER_MS)), Math.max(0, Math.round((b - this.keptFrom) * PER_MS))));
    const joined = new Float32Array(cut.reduce((sum, c) => sum + c.length, 0));
    let to = 0;
    for (const c of cut) {
      joined.set(c, to);
      to += c.length;
    }
    return wav(joined, TAP_RATE);
  }

  close(): void {
    this.stopTap?.();
    this.stopTap = undefined;
    this.off?.();
    if (!this.closed) void window.chute?.voices?.({ do: 'close', turn: this.id }).catch(() => undefined);
    this.closed = true;
    this.kept = [];
  }
}
