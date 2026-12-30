import type { Source } from '../../shared/commands';
import { hasNoLimit } from '../../shared/listening';
import type { MicSettings } from '../../shared/micFilters';
import { cleanTranscript } from '../../shared/speech';
import type { SttProviderId } from '../../shared/types';
import { together, Utterance, Utterances } from '../../shared/utterances';
import type { Piece } from '../../shared/voice';
import { isChute } from '../../shared/voice';
import { SURE } from '../../shared/voiceTurn';
import { Microphone, openMicrophone } from './microphone';
import { tap, TAP_RATE } from './tap';
import { toBase64 } from './voicePipeline';
import { wav } from './wav';

/** A free key allows twenty requests a minute, and a command in between needs some of them. */
const APART_MS = 4_000;
/** An engine that is full for longer than this does not get better while somebody waits. */
const WORTH_WAITING_MS = 90_000;
/** So much in one request; more waits for the next one. */
const AT_ONCE_MS = 28_000;
/** Further behind than this nobody has any use for it, and it would never catch up. */
const BEHIND_MS = 180_000;
/** From the computer, silence is really silent. From a microphone the room is in it. */
const FLOOR = { microphone: 0.006, computer: 0.002 };
const FAILS = 3;

export interface FollowerOptions {
  source: Source;
  mic: MicSettings;
  engine: SttProviderId;
  /** The original, when it is the sound of the computer. */
  volume: number;
  /** Also say who it was. */
  recognizes: boolean;
  heard: (said: { at: number; text: string; who?: string }) => void;
  /** Ms since the last words, every second. */
  quiet: (ms: number) => void;
  problem: (text: string, over: boolean) => void;
}

/** Listens until it is stopped, and gives what is said sentence by sentence. */
export class Follower {
  private readonly cutter: Utterances;
  private waiting: Utterance[] = [];
  private busy = false;
  private sentAt = 0;
  /** The speech engine takes nothing before this. */
  private notBefore = 0;
  private startedAt = 0;
  private lastAt = 0;
  private fails = 0;
  private told = false;
  private closed = false;
  private mic?: Microphone;
  private off: Array<() => void> = [];
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private readonly turn = crypto.randomUUID();
  private pieces: Piece[] = [];
  private done = () => {};
  /** Everything that was heard has been written down. */
  readonly finished = new Promise<void>((r) => (this.done = r));

  constructor(private o: FollowerOptions) {
    this.cutter = new Utterances(FLOOR[o.source]);
  }

  async start(): Promise<boolean> {
    const api = window.chute!;
    try {
      if (this.o.source === 'computer') {
        this.off.push(api.onComputerSound((sound) => this.hear(sound)), api.onComputerSoundEnded((problem) => !this.closed && this.o.problem(problem, true)));
        if (!(await api.startComputerSound(this.o.volume))) throw new Error('Chute cannot hear the sound of this computer here.');
      } else {
        this.mic = await openMicrophone(this.o.mic);
        if (this.o.recognizes) {
          this.off.push(api.onVoiceHeard((h) => h.turn === this.turn && h.update?.pieces.forEach((p) => (this.pieces[p.n] = p))));
          await api.voices({ do: 'open', turn: this.turn }).catch(() => undefined);
        }
        this.off.push(await tap(this.mic.raw, this.mic.stream, (raw, filtered) => {
          if (this.o.recognizes && !this.closed) api.hearVoice(this.turn, raw);
          this.hear(filtered);
        }));
      }
    } catch (err) {
      this.close();
      const denied = err instanceof DOMException && err.name === 'NotAllowedError';
      this.o.problem(denied ? 'Chute may not use the microphone. Allow it in your system settings.' : this.o.source === 'microphone' ? 'No microphone found.' : err instanceof Error ? err.message : String(err), true);
      return false;
    }
    if (this.closed) {
      this.close();
      return false;
    }
    this.startedAt = this.lastAt = Date.now();
    this.timers.push(setInterval(() => this.o.quiet(Date.now() - this.lastAt), 1000), setInterval(() => void this.next(), 250));
    return true;
  }

  private hear(sound: Float32Array): void {
    if (this.closed) return;
    const said = this.cutter.hear(sound);
    if (said) this.waiting.push(said);
  }

  /** The next request, not sooner than the speech engine allows. What was said in the meantime goes along. */
  private async next(): Promise<void> {
    if (this.busy) return;
    if (this.waiting.length === 0) {
      if (this.closed) this.finish();
      return;
    }
    if (!hasNoLimit(this.o.engine) && (Date.now() - this.sentAt < APART_MS || Date.now() < this.notBefore)) return;
    while (this.cutter.at - this.waiting[0].from > BEHIND_MS && this.waiting.length > 1) this.waiting.shift();
    const some = [this.waiting.shift()!];
    // Somebody else begins a line of their own.
    while (this.waiting.length > 0 && this.waiting[0].to - some[0].from <= AT_ONCE_MS && this.who(this.waiting[0]) === this.who(some[0])) some.push(this.waiting.shift()!);
    const said = together(some);
    this.busy = true;
    this.sentAt = Date.now();
    try {
      // No language: it hears that by itself, and here it can be any.
      const res = await window.chute!.transcribeAudio({ audioBase64: await toBase64(wav(said.sound, TAP_RATE)), mimeType: 'audio/wav', engine: this.o.engine });
      if (res.ok) {
        this.fails = 0;
        if (res.instead && !this.told) this.o.problem(res.instead, false);
        this.told ||= Boolean(res.instead);
        const text = cleanTranscript(res.text);
        // Words count, not sound: music would keep it going for ever.
        if (text) this.lastAt = Date.now();
        if (text) this.o.heard({ at: this.startedAt + said.from, text, who: this.who(said) });
      } else if (res.retryInMs !== undefined && res.retryInMs <= WORTH_WAITING_MS) {
        // Full is not broken: what was said waits, and goes along with what comes after it.
        this.notBefore = Date.now() + res.retryInMs;
        this.waiting.unshift(said);
      } else if (++this.fails >= FAILS) {
        this.o.problem(res.error || 'Speech could not be written down.', true);
      } else this.waiting.unshift(said);
    } catch (err) {
      if (++this.fails >= FAILS) this.o.problem(err instanceof Error ? err.message : String(err), true);
      else this.waiting.unshift(said);
    } finally {
      this.busy = false;
    }
  }

  /** Whose voice it was, when that is beyond doubt. */
  private who({ from, to }: Utterance): string | undefined {
    const best = this.pieces.filter((p) => p?.scores && p.from < to && p.to > from).flatMap((p) => Object.entries(p.scores!)).sort((a, b) => b[1] - a[1])[0];
    return best && best[1] >= SURE && !isChute(best[0]) ? best[0] : undefined;
  }

  setVolume(to: number): void {
    if (this.o.source === 'computer') window.chute?.setOriginalVolume(to);
  }

  /** Stops listening at once. What was heard already is still written down, unless `forget`. */
  close(forget = false): void {
    if (forget) this.waiting = [];
    if (this.closed) return;
    const last = this.cutter.cut();
    if (last && !forget && this.startedAt) this.waiting.push(last);
    this.closed = true;
    clearInterval(this.timers[0]);
    for (const off of this.off) off();
    this.off = [];
    this.mic?.close();
    this.mic = undefined;
    if (this.o.source === 'computer') void window.chute?.stopComputerSound().catch(() => undefined);
    else if (this.o.recognizes) void window.chute?.voices({ do: 'close', turn: this.turn }).catch(() => undefined);
    if (!this.startedAt) this.finish();
  }

  private finish(): void {
    this.timers.forEach(clearInterval);
    this.done();
  }
}
