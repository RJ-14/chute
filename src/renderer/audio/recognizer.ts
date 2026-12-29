import type { ListenTo } from '../../shared/voiceTurn';
import { both, Turn, TurnEnd } from '../../shared/voiceTurn';
import type { VoiceHeard } from '../../shared/voice';
import type { Microphone } from './microphone';
import { tap, TAP_RATE } from './tap';
import { wav } from './wav';

const PER_MS = TAP_RATE / 1000;
/** While nobody has started talking, no more than this is kept. */
const BEFORE_MS = 5_000;
/** A piece starts a little after the first sound of a word. */
const LEAD_MS = 250;
/** And ends a little after its last one. */
const TAIL_MS = 200;
/** Longer without a word from the model means that it is stuck. */
const STUCK_MS = 6_000;
const FRESH_MS = 120;
/** Less speech says too little about a voice. */
const LEARN_MS = 3000;
/** The separator gets this long after the last word. What it has not done by then is not used. */
const WAIT_MS = 300;
/** Longer when nothing of the user was recognized without it: then it is their only chance, and saying it again takes longer still. */
const CHANCE_MS = 2000;
/** Further behind than this it cannot say whether the user still talks. */
const BEHIND_MS = 1500;
/** The end of the waking words can still sound after they were heard; anything longer is something said. */
const WORD_MS = 200;
/** The separator hears a bit of what came before, or it can take the first word for part of the room. */
const BEFORE_WORD_MS = 1000;
/** Where the sound comes from. What there is already comes at once. Gives back what stops it. */
export type Source = (hear: (raw: Float32Array, filtered: Float32Array) => void) => Promise<() => void>;
type Parts = Array<[from: number, to: number]>;

/** Listens to an open microphone together with the model that tells voices apart. */
export class Recognition {
  turn: Turn;
  /** Nothing can be said about voices any more. What was said is not lost. */
  broken = false;
  private readonly id = crypto.randomUUID();
  private stopTap?: () => void;
  private off?: () => void;
  private closed = false;
  /** The same turn, of only the voice that is taken out of the others. */
  private lone?: Turn;
  /** How it ended there, when it was ready in time. */
  private loneEnd?: TurnEnd;
  private asked = false;
  private opened = false;
  /** Heard before the other side was ready for it. */
  private early: Float32Array[] = [];
  /** Up to here it were the waking words. */
  private wokenAt?: number;
  /** What the speech engine would get, from `keptFrom` ms on. */
  private kept: Float32Array[] = [];
  private keptFrom = 0;
  private sent = 0;
  private from = 0;
  private started = false;
  private tookAt = 0;

  /** `separates`: one voice can be taken out of others. `othersLately`: others were heard a moment ago, so do that at once. */
  constructor(private who: { listenTo: ListenTo; last?: () => { who: string; ago: number } | undefined; separates?: boolean; othersLately?: boolean }) {
    this.turn = this.fresh();
  }

  private fresh(strict = false): Turn {
    return new Turn({ listenTo: this.who.listenTo, last: this.who.last?.(), strict });
  }

  /** Begins at once; what is heard before the model is ready waits for it. */
  async open(mic: Microphone, trying = false, source: Source = (hear) => tap(mic.raw, mic.stream, hear)): Promise<void> {
    const api = window.chute;
    this.off = api?.onVoiceHeard?.((h) => this.heard(h));
    try {
      const [opened, stop] = await Promise.all([
        api!.voices({ do: 'open', turn: this.id, trying }),
        source((raw, filtered) => this.sound(raw, filtered)),
      ]);
      this.stopTap = stop;
      if (this.closed) return this.close();
      if (!opened.ok) this.broken = true;
      this.opened = opened.ok;
      if (opened.ok) for (const raw of this.early) window.chute?.hearVoice(this.id, raw);
      this.early = [];
      this.separate();
    } catch {
      this.broken = true;
    }
  }

  private sound(raw: Float32Array, filtered: Float32Array): void {
    if (this.closed) return;
    if (this.opened) window.chute?.hearVoice(this.id, raw);
    else this.early.push(raw);
    this.kept.push(filtered);
    this.sent += raw.length / PER_MS;
    while (!this.started && this.sent - this.keptFrom > BEFORE_MS) this.keptFrom += this.kept.shift()!.length / PER_MS;
    if (this.sent - this.turn.at > STUCK_MS && this.sent > STUCK_MS) this.broken = true;
  }

  private heard({ turn, update, separated }: VoiceHeard): void {
    if (turn !== this.id || this.closed) return;
    if (separated === null) this.lone = undefined;
    else if (separated) this.lone?.take(separated);
    else if (!update) this.broken = true;
    else this.take(update);
  }

  /** From the beginning of the turn, however late it turned out to be needed. */
  private separate(): void {
    const { listenTo, separates } = this.who;
    if (this.asked || !separates || !this.started || !this.opened || listenTo === 'everyone') return;
    if (!this.who.othersLately && !this.turn.unclear) return;
    const member = this.turn.who ?? this.turn.likely ?? this.who.last?.()?.who;
    this.asked = true;
    this.lone = this.fresh(true);
    void window.chute?.voices({ do: 'separate', turn: this.id, member: member && listenTo.includes(member) ? member : listenTo[0], from: Math.max(0, this.from - BEFORE_WORD_MS) }).catch(() => undefined).then((r) => {
      if (!r?.ok) this.lone = undefined;
    });
  }

  private take(update: NonNullable<VoiceHeard['update']>): void {
    this.tookAt = Date.now();
    this.turn.take({ at: update.at, pieces: update.pieces.filter((p) => p.to > this.from), parts: update.parts?.filter((p) => p.from >= this.from) });
    this.separate();
  }

  /** Somebody starts talking about now: what was said before is not part of it. */
  begin(woken = false): void {
    this.started = true;
    // The waking words are part of it: they help to say whose voice it is. As a command they say nothing.
    if (woken) this.wokenAt = this.sent;
    this.from = woken ? 0 : Math.max(0, this.sent - 600);
    const pieces = this.turn.since(this.from);
    this.turn = this.fresh();
    this.turn.take(pieces);
    this.separate();
  }

  /** How long this turn has lasted, as far as was listened to. */
  get elapsed(): number {
    return Math.max(0, this.turn.at - this.from);
  }
  /** The voice that is taken out, unless that is not working or too far behind to be of use. */
  private get heardAlone(): Turn | undefined {
    return this.lone && this.lone.at > 0 && this.turn.at - this.lone.at <= BEHIND_MS ? this.lone : undefined;
  }
  /** How long nobody Chute listens to has said anything. Undefined while they have not said a word. */
  get quiet(): number | undefined {
    const alone = this.heardAlone;
    // It is still catching up, and the room says nothing about the user: they may be talking all the time.
    if (this.lone && !alone && !this.turn.who) return undefined;
    // Once the voice is recognized by itself, only that counts: the room can go on for hours.
    const words = [alone?.lastMine, alone?.who ? undefined : this.turn.lastMine].filter((t) => t !== undefined);
    if (words.length === 0) return undefined;
    // The time since the last word from the model counts too; what it has not heard yet comes within a moment.
    return (alone ?? this.turn).at - Math.max(...words) + Math.min(FRESH_MS, Date.now() - this.tookAt);
  }
  /** Something was said after the waking words. */
  get wentOn(): boolean {
    const last = Math.max(this.turn.lastMine ?? 0, this.lone?.lastMine ?? 0);
    return this.wokenAt === undefined || last > this.wokenAt + WORD_MS;
  }
  get sureMs(): number {
    return Math.max(this.turn.sureMs, this.lone?.sureMs ?? 0);
  }
  get others(): boolean {
    return this.turn.others;
  }
  get spoken(): number {
    return this.turn.spoken;
  }
  get maySend(): boolean {
    return this.turn.maySend || Boolean(this.lone?.who);
  }
  /** Not before it is known what is left when the others are taken away. */
  get clearlyOther(): boolean {
    if (!this.turn.clearlyOther) return false;
    if (!this.lone) return true;
    const alone = this.heardAlone;
    return Boolean(alone) && (this.turn.at - alone!.at < 600 && !['mine', 'doubt'].includes(alone!.end().verdict));
  }
  /** The voice was recognized in this turn, not only taken to be the same as before. */
  get sure(): boolean {
    return Boolean(this.turn.who ?? this.loneEnd?.verdict === 'mine');
  }

  async finish(): Promise<TurnEnd | undefined> {
    this.stopTap?.();
    this.stopTap = undefined;
    if (this.broken) return undefined;
    const room = await this.finishRoom();
    if (!room) return undefined;
    const lone = await this.finishLone(room.verdict === 'mine' ? WAIT_MS : CHANCE_MS);
    const end = both(room, lone);
    this.loneEnd = end.lone ? lone : undefined;
    return end;
  }

  private async finishRoom(): Promise<TurnEnd | undefined> {
    // After a pause everything is known already.
    if (this.turn.settled) return this.turn.end();
    const reply = await window.chute?.voices({ do: 'finish', turn: this.id }).catch(() => undefined);
    // It broke on the last word.
    if (!reply?.ok || this.broken) return undefined;
    if (reply.update) this.take(reply.update);
    return this.turn.end();
  }

  /** Undefined when there is none, or when it takes too long: then the others are only cut out. */
  private async finishLone(wait: number): Promise<TurnEnd | undefined> {
    const { lone } = this;
    if (!lone) return undefined;
    if (lone.settled && this.turn.at - lone.at < 600) return lone.end();
    const reply = await Promise.race([
      window.chute?.voices({ do: 'finishSeparated', turn: this.id }).catch(() => undefined),
      new Promise<undefined>((r) => setTimeout(r, wait, undefined)),
    ]);
    if (!reply?.ok) return undefined;
    if (reply.update) lone.take(reply.update);
    return lone.end();
  }

  /**
   * What a speech engine may have of this turn so far: nothing that is clearly from somebody else, and with others in it
   * also nothing that is not known yet. `sound` is nothing when all of the recording will do. The same `key`: the same sound.
   */
  sofar(): { sound?: () => Promise<Blob>; key: string } {
    if (this.broken) return { key: '' };
    const alone = this.loneEnd ? this.lone : this.lone?.who && !this.stopped ? this.lone : undefined;
    if (alone) {
      const parts = this.parts(alone, alone.end().cut, (alone.lastMine ?? 0) + TAIL_MS, 0);
      return { key: `alone ${JSON.stringify(parts)}`, sound: () => this.loneSound(parts) };
    }
    if (!this.turn.others) return { key: '' };
    const parts = this.parts(this.turn, this.turn.end().cut, Math.min(this.turn.known, (this.turn.lastMine ?? 0) + TAIL_MS), this.keptFrom);
    return { key: JSON.stringify(parts), sound: async () => this.only(parts) };
  }
  private get stopped(): boolean {
    return this.stopTap === undefined;
  }

  private async loneSound(parts: Parts): Promise<Blob> {
    const reply = await window.chute!.voices({ do: 'separated', turn: this.id, parts }).catch(() => undefined);
    // It stopped just now. Then only without what is clearly from others.
    return reply?.ok && reply.sound ? wav(reply.sound, TAP_RATE) : this.only(this.parts(this.turn, this.turn.end().cut, this.sent, this.keptFrom));
  }

  /**
   * Chute may get to know this voice better from this turn. `later`: when they say that it was them; gives what to say
   * it about. Undefined when there is nothing to learn from.
   */
  learn(who: string, later = false): string | undefined {
    if (this.broken || this.loneEnd || this.turn.spoken < LEARN_MS || (later ? this.turn.others : !this.turn.clean)) return undefined;
    void window.chute?.voices({ do: 'learn', turn: this.id, member: who, ...(later && { later }) }).catch(() => undefined);
    return this.id;
  }

  /** What is left of a turn without the parts to leave out. */
  private parts(turn: Turn, cut: Parts, until: number, least: number): Parts {
    const parts: Parts = [];
    let at = Math.max(least, (turn.first ?? 0) - LEAD_MS);
    for (const [from, to] of [...cut].sort((a, b) => a[0] - b[0])) {
      if (from > at) parts.push([at, Math.min(from, until)]);
      at = Math.max(at, to);
    }
    const end = Math.min(until, this.sent);
    if (end > at) parts.push([at, end]);
    return parts.filter(([a, b]) => b > a);
  }

  only(parts: Parts): Blob {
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
