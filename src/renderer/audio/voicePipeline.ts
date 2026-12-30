import { SttProviderId, SttTranscribeResult } from '../../shared/types';
import type { MicSettings } from '../../shared/micFilters';
import { Microphone, openMicrophone } from './microphone';
import { OwnVoice } from './ownVoice';
import { hasNoLimit, ownModel } from '../../shared/listening';
import { Recognition, Source } from './recognizer';
import { SpeechSense } from './sense';
import { plain } from './wav';
import { cleanTranscript, isStopPhrase } from '../../shared/speech';
import { UNKNOWN } from '../../shared/people';
import type { TurnEnd } from '../../shared/voiceTurn';

export function playVoiceChime(kind: 'listen' | 'barge-in' | 'done'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;

    if (kind === 'listen') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.09);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (kind === 'barge-in') {
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore audio context autoplay errors
  }
}

export const audioType = () => (MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm');

/** How loud a voice must be to count, from the slider: further to the right hears softer voices. */
export const voiceFloor = (sensitivity = 0.045): number => Math.min(0.08, Math.max(0.008, (0.0225 * 0.045) / Math.max(0.001, sensitivity)));

/** An open microphone and what it has recorded since somebody started talking. */
export interface Heard {
  mic: Microphone;
  recorder: MediaRecorder;
  chunks: Blob[];
  /** How loud it was, compared with Chute's own voice. */
  echo: number;
  /** Tells whose voice it is. Not there while Chute does not recognize voices. */
  recognition?: Recognition;
  /** Chute was woken by its name, and this is the sound from the name on. */
  woken?: { sound: () => Blob; source: Source };
}

const LOOK_MS = 50;
/** Until then Chute only listens how loud the room is. */
const ROOM_MS = 400;
/** So many loud looks are remembered while it is not known yet whether they are speech. */
const MOST_LOOKS = 8;
/** Noise is not kept for longer than this. */
const NOISE_MS = 4_000;

/** Listens while Chute speaks, and hands over the microphone with the first words once somebody talks. */
export class VoiceBargeInMonitor {
  private mic: Microphone | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private heard: Heard | null = null;
  private stopped = false;
  private recognition?: Recognition;
  private readonly sense = new SpeechSense();

  async start(opts: { recognition?: Recognition; mic: MicSettings; floor: number; own: OwnVoice; playing: () => number | undefined; onBargeIn: (heard: Heard) => void }): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return false;
    try {
      let mic: Microphone;
      try {
        mic = await openMicrophone(opts.mic);
      } catch (err) {
        const busyErr = err instanceof DOMException && (err.name === 'NotReadableError' || err.name === 'AbortError');
        if (!busyErr || this.stopped) throw err;
        // On Windows WASAPI, the wake-word stream may still be closing for a moment.
        await new Promise((r) => setTimeout(r, 250));
        if (this.stopped) return false;
        mic = await openMicrophone(opts.mic);
      }
      this.mic = mic;
      this.recognition = opts.recognition;
      if (this.stopped) {
        this.stop();
        return false;
      }
      void this.recognition?.open(mic);
      void this.sense.open(mic.stream);
      this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume?.().catch(() => {});
      }
      if (this.stopped) {
        this.stop();
        return false;
      }
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 2048;
      // Before our own filter: what is known about Chute's own voice in the room holds only there.
      this.ctx.createMediaStreamSource(mic.raw).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let voiced = 0;
      let since = 0;
      let looked = 0;
      let room = 0.003;
      let echo = 0;

      this.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((sum, x) => sum + x * x, 0) / buf.length);
        looked += LOOK_MS;
        const mine = opts.own.now(opts.playing());
        if (looked <= ROOM_MS) {
          if (mine === 0) room = Math.max(room, rms * 0.6);
          opts.own.learn(rms);
          return;
        }
        if (rms < Math.max(opts.floor, room * 2.5, mine * 2)) {
          if (mine === 0) room = room * 0.95 + rms * 0.05;
          opts.own.learn(rms);
          voiced = Math.max(0, voiced - 1);
          if (voiced === 0) {
            echo = 0;
            this.forget();
          }
        } else {
          // Recording starts with the first sound, or the first word would be gone. Long noise is thrown away.
          if (Date.now() - since > NOISE_MS) this.forget();
          if (!this.heard) since = Date.now();
          this.heard ??= this.record(mic);
          echo = Math.max(echo, opts.own.ratio(rms));
          voiced = Math.min(MOST_LOOKS, voiced + 1);
        }
        // About 200 ms: a cough or a key press is shorter. Whether it is speech is known a moment after it is loud,
        // so only the decision waits for that: what is loud until then is not Chute's own voice.
        if (voiced < 4 || !this.heard || this.sense.speaking === false) return;
        const { heard, recognition } = this;
        this.heard = null;
        this.mic = null;
        this.recognition = undefined;
        this.stop();
        recognition?.begin();
        opts.onBargeIn({ ...heard, echo, recognition });
      }, LOOK_MS);
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.forget();
    this.sense.close();
    this.recognition?.close();
    this.recognition = undefined;
    this.mic?.close();
    this.mic = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private record(mic: Microphone): Heard {
    const recorder = new MediaRecorder(mic.stream, { mimeType: audioType() });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start(100);
    return { mic, recorder, chunks, echo: 0 };
  }

  private forget(): void {
    if (this.heard && this.heard.recorder.state !== 'inactive') this.heard.recorder.stop();
    this.heard = null;
  }
}

/** other: somebody Chute does not listen to. doubt: only the user knows whether it was them. */
export type VoiceCaptureOutcome = 'spoken' | 'silent' | 'cancelled' | 'failed' | 'other' | 'doubt';

export interface VoiceCaptureResult {
  outcome: VoiceCaptureOutcome;
  text: string;
  error?: string;
  /** Only the waking words, and then nothing. */
  onlyWoken?: boolean;
  /** Somebody went on talking after Chute's own voice was paused. */
  wentOn?: boolean;
  /** The filter of the microphone could not start. */
  unfiltered?: boolean;
  /** Whose voice it was, or in doubt: who it sounds like. Nothing while Chute does not recognize voices. */
  who?: string;
  /** The voice itself was recognized, not only that it came right after. */
  sure?: boolean;
  /** Voices could not be told apart this time. */
  broken?: boolean;
  /** Somebody else was heard in it too. */
  others?: boolean;
  /** In doubt: the turn to learn from when it was them. */
  teach?: string;
  /** Why it was not written down on this computer, though that was chosen. */
  instead?: string;
}

const FRAME_MS = 60;
/** The first live words, and how long a pause has to be before it can be the end. An engine on this computer has no limit. */
const LIVE = { limited: { firstMs: 1200, grows: 2, pauseMs: 600 }, own: { firstMs: 500, grows: 1.2, pauseMs: 350 } };
/** Between two words it is quiet for a moment, though somebody is still talking. */
const FADES = 0.85;
/** A speech engine that is full for longer than this is not waited for. */
const WORTH_WAITING_MS = 25_000;
const MOST_WAITS = 3;
/** A cough or a key press is shorter than this. */
const MIN_VOICED_MS = 240;
/** After the waking words even "stop" is short, for part of it was over before they were recognized. */
const MIN_AFTER_WAKING_MS = 120;
/** The waking words themselves can still sound for this long. */
const WAKING_ENDS_MS = 250;
/** Woken by its name, Chute waits this long for what to do. */
const NOTHING_AFTER_WAKING_MS = 6_000;
const NOTHING_HEARD_MS = 8_000;
/** A paused voice still sounds in the room for this long. */
const DIES_OUT_MS = 350;
const WENT_ON_MS = 360;
/** After one word it is soon clear whether there comes more; Chute's own voice waits for it. */
const IN_DOUBT_MS = 700;
const MAX_TURN_MS = 60_000;
/** After somebody else was taken for the user twice, Chute talks on until the right voice has said this much. */
const SURE_MS = 1000;

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Records one spoken turn and transcribes it while the user is still talking.
 * Speech engines here take whole clips, so the live text comes from re-sending the clip so far, at growing
 * intervals: a free key allows 20 requests a minute, and a breath between two words is no reason for one. When nothing was said after the last of those,
 * it already is the final text and the user does not wait for another request.
 */
export class AudioClipRecorder {
  private recorder: MediaRecorder | null = null;
  private mic: Microphone | null = null;
  private ctx: AudioContext | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private chunks: Blob[] = [];
  private cancelled = false;
  private recognition?: Recognition;
  private sense?: SpeechSense;

  async recordAndTranscribe(opts: {
    recognition?: Recognition;
    /** In which language this person speaks. */
    languageOf?: (who: string) => string | undefined;
    /** Words the speech engine can expect. */
    hint?: string;
    /** Leaves out the waking words. */
    bare?: (text: string) => string;
    /** Something is going on that "stop" would stop. */
    canStop?: () => boolean;
    /** It is the right voice, for a second already. */
    onSure?: () => void;
    mic: MicSettings;
    engine: SttProviderId;
    language?: string;
    silenceMs?: number;
    vadThreshold?: number;
    live?: boolean;
    /** Somebody is talking already, and this is what was heard so far. */
    heard?: Heard;
    onLevel?: (rms: number) => void;
    onPartial?: (text: string) => void;
    onStopped?: () => void;
    /** The speech engine is full; what was said is sent again after so many ms. */
    onWait?: (ms: number) => void;
  }): Promise<VoiceCaptureResult> {
    const api = window.chute;
    this.mic = opts.heard?.mic ?? null;
    this.recognition = opts.heard?.recognition ?? opts.recognition;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !api?.transcribeAudio) {
      this.cleanup();
      return { outcome: 'failed', text: '', error: 'Audio recording is not available here.' };
    }
    try {
      if (!this.mic) {
        try {
          this.mic = await openMicrophone(opts.mic);
        } catch (err) {
          const busyErr = err instanceof DOMException && (err.name === 'NotReadableError' || err.name === 'AbortError');
          if (!busyErr || this.cancelled) throw err;
          await new Promise((r) => setTimeout(r, 250));
          if (this.cancelled) return { outcome: 'cancelled', text: '' };
          this.mic = await openMicrophone(opts.mic);
        }
      }
    } catch (err) {
      const denied = err instanceof DOMException && err.name === 'NotAllowedError';
      return {
        outcome: 'failed',
        text: '',
        error: denied ? 'Chute may not use the microphone. Allow it in your system settings.' : 'No microphone found.',
      };
    }
    if (this.cancelled) {
      this.cleanup();
      return { outcome: 'cancelled', text: '' };
    }

    const { stream, failed } = this.mic;
    const here = ownModel(opts.engine) !== undefined;
    if (here) void api.listening?.({ do: 'warm', engine: opts.engine, language: opts.language }).catch(() => undefined);
    const recognition = this.recognition;
    const woken = opts.heard?.woken;
    /** Somebody talked over Chute, so it may have been Chute itself. */
    const over = Boolean(opts.heard) && !woken;
    if (recognition && !over) {
      void recognition.open(this.mic, false, woken?.source);
      recognition.begin(Boolean(woken));
    }
    const leastMs = woken ? MIN_AFTER_WAKING_MS : MIN_VOICED_MS;
    if (!recognition) {
      // With voices to tell apart, that already says who speaks and when.
      this.sense = new SpeechSense();
      void this.sense.open(stream);
    }
    const nothingMs = woken ? NOTHING_AFTER_WAKING_MS : NOTHING_HEARD_MS;
    const unfiltered = failed && { unfiltered: true };
    const mimeType = audioType();
    const recorder = opts.heard?.recorder ?? new MediaRecorder(stream, { mimeType });
    this.recorder = recorder;
    this.chunks = opts.heard?.chunks ?? [];

    const started = Date.now();
    let voicedMs = over ? MIN_VOICED_MS : 0;
    let laterMs = 0;
    let lastVoicedAt = over ? started : 0;
    let ambient = 0.005;
    let livePaused = opts.live === false;
    let interim: { at: number; result: Promise<SttTranscribeResult> } | undefined;
    let interimDone = true;
    const pace = hasNoLimit(opts.engine) ? LIVE.own : LIVE.limited;
    let nextInterimMs = pace.firstMs;
    let voicedAtInterim = 0;
    /** Which parts the last request left out. */
    let interimCut = '';
    let told = false;

    const ask = async (recording: Blob, language = opts.language, live = false): Promise<SttTranscribeResult> => {
      const sound = here ? await plain(recording).catch(() => recording) : recording;
      return api.transcribeAudio({ audioBase64: await toBase64(sound), mimeType: sound.type || mimeType, language, engine: opts.engine, ...(opts.hint && { hint: opts.hint }), ...(live && { live }) });
    };
    /** For a finished sentence: nobody wants to say it again because the engine was full for a moment. */
    const send = async (sound: Blob, language = opts.language): Promise<SttTranscribeResult> => {
      let res = await ask(sound, language);
      for (let n = 0; n < MOST_WAITS && !res.ok && res.retryInMs !== undefined && res.retryInMs <= WORTH_WAITING_MS && !this.cancelled; n++) {
        opts.onWait?.(res.retryInMs);
        for (const until = Date.now() + res.retryInMs; Date.now() < until && !this.cancelled; ) await new Promise((r) => setTimeout(r, Math.min(200, until - Date.now())));
        if (!this.cancelled) res = await ask(sound, language);
      }
      return res;
    };
    const everything = () => woken?.sound() ?? new Blob(this.chunks, { type: mimeType });
    const sofar = () => recognition?.sofar() ?? { key: '' };
    const sound = async (of: ReturnType<typeof sofar>) => (await of.sound?.()) ?? everything();
    const transcribe = async (language?: string) => send(await sound(sofar()), language);

    const startInterim = () => {
      interimDone = false;
      voicedAtInterim = voicedMs;
      // The first word appears after a second; later updates come less often.
      nextInterimMs = Math.min(8_000, Math.round(nextInterimMs * pace.grows));
      interimCut = sofar().key;
      const result = sound(sofar()).then((s) => ask(s, opts.language, true)).catch(
        (err: unknown): SttTranscribeResult => ({
          ok: false,
          text: '',
          providerUsed: opts.engine,
          latencyMs: 0,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      interim = { at: Date.now(), result };
      void result.then((res) => {
        interimDone = true;
        if (!res.ok) livePaused = true;
        else if (!this.cancelled) {
          const text = cleanTranscript(res.text);
          if (text) opts.onPartial?.(text);
        }
      });
    };

    await new Promise<void>((resolve) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) this.chunks.push(ev.data);
      };
      recorder.onstop = () => resolve();
      if (!opts.heard) recorder.start(100);

      this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume?.().catch(() => {});
      }
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      this.ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const floor = opts.vadThreshold ?? 0.035;
      const silenceMs = opts.silenceMs ?? 1300;
      let peak = 0;

      this.vadTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((sum, v) => sum + v * v, 0) / buf.length);
        opts.onLevel?.(rms);
        const now = Date.now();
        // A fan or a busy street raises the bar, otherwise the turn would never end.
        peak = Math.max(rms, peak * FADES);
        const speaking = this.sense?.speaking;
        // Speech from far away, such as a television next door, is not for Chute.
        const talking = speaking === undefined ? rms >= Math.max(floor, ambient * 2.5) : speaking && peak >= floor;
        if (talking && !(woken && now - started < WAKING_ENDS_MS)) {
          voicedMs += FRAME_MS;
          if (now - started > DIES_OUT_MS) laterMs += FRAME_MS;
          lastVoicedAt = now;
        } else {
          ambient = ambient * 0.95 + rms * 0.05;
        }

        if (recognition && !recognition.broken) {
          const { elapsed, spoken } = recognition;
          // After only the waking words the user is still thinking.
          const quiet = recognition.wentOn ? recognition.quiet : undefined;
          // The voice counts, not the room: a television does not keep a turn open.
          if (quiet !== undefined) lastVoicedAt = now - quiet;
          voicedMs = spoken;
          if (!told && recognition.sureMs >= SURE_MS) {
            told = true;
            opts.onSure?.();
          }
          const ended = quiet === undefined ? elapsed >= nothingMs : quiet >= (over && laterMs < WENT_ON_MS ? Math.min(silenceMs, IN_DOUBT_MS) : silenceMs);
          if (now - started >= MAX_TURN_MS || ended || (opts.heard && recognition.clearlyOther)) return this.stop();
          const fresh = voicedMs - voicedAtInterim;
          const due = fresh >= nextInterimMs || (fresh >= MIN_VOICED_MS && (quiet ?? 0) >= pace.pauseMs);
          if (!livePaused && interimDone && recognition.maySend && recognition.wentOn && due) startInterim();
          return;
        }
        const spoke = voicedMs >= leastMs;
        const quietMs = now - (lastVoicedAt || started);
        if (now - started >= MAX_TURN_MS || quietMs >= (!spoke ? nothingMs : over && laterMs < WENT_ON_MS ? Math.min(silenceMs, IN_DOUBT_MS) : silenceMs)) {
          this.stop();
          return;
        }
        const fresh = voicedMs - voicedAtInterim;
        const due = fresh >= nextInterimMs || (fresh >= MIN_VOICED_MS && quietMs >= pace.pauseMs);
        // Broken in the middle: then nobody knows whose words these are, and that is asked first.
        if (!livePaused && interimDone && spoke && due && !recognition) startInterim();
      }, FRAME_MS);
    });

    opts.onStopped?.();
    if (this.cancelled) {
      this.cleanup();
      return { outcome: 'cancelled', text: '' };
    }
    if (recognition) {
      const end = await recognition.finish();
      if (end && !recognition.wentOn && end.verdict !== 'other') {
        this.cleanup();
        return { outcome: 'silent', text: '', onlyWoken: true };
      }
      if (!end) voicedMs = Math.max(voicedMs, recognition.turn.spoken);
      const said = await this.judged(recognition, end, { voicedMs, lastVoicedAt, interim: interim && { ...interim, cut: interimCut }, transcribe, send, opts });
      this.cleanup();
      if (this.cancelled) return { outcome: 'cancelled', text: '' };
      return { ...said, ...unfiltered, ...(recognition.others && { others: true }), ...(said.outcome === 'spoken' && over && laterMs >= WENT_ON_MS && { wentOn: true }) };
    }
    this.cleanup();
    if (voicedMs < leastMs) return { outcome: 'silent', text: '', ...(woken && { onlyWoken: true }) };

    const covered = interim !== undefined && interim.at >= lastVoicedAt + 150;
    let final = covered ? await interim!.result : await transcribe();
    if (covered && !final.ok) final = await transcribe();
    if (this.cancelled) return { outcome: 'cancelled', text: '' };
    if (!final.ok) return { outcome: 'failed', text: '', error: final.error || 'Speech could not be transcribed.' };
    const text = cleanTranscript(final.text);
    return text ? { outcome: 'spoken', text, ...unfiltered, ...(final.instead && { instead: final.instead }), ...(over && laterMs >= WENT_ON_MS && { wentOn: true }) } : { outcome: 'silent', text: '' };
  }

  /** What becomes of the words, now that it is known whose they are. */
  private async judged(
    recognition: Recognition,
    end: TurnEnd | undefined,
    { voicedMs, lastVoicedAt, interim, transcribe, send, opts }: {
      voicedMs: number;
      lastVoicedAt: number;
      interim?: { at: number; result: Promise<SttTranscribeResult>; cut: string };
      transcribe: (language?: string) => Promise<SttTranscribeResult>;
      send: (sound: Blob, language?: string) => Promise<SttTranscribeResult>;
      opts: { heard?: Heard; bare?: (text: string) => string; language?: string; languageOf?: (who: string) => string | undefined; canStop?: () => boolean };
    },
  ): Promise<VoiceCaptureResult> {
    const silent: VoiceCaptureResult = { outcome: 'silent', text: '' };
    if (end ? end.verdict === 'none' : voicedMs < MIN_VOICED_MS) return silent;
    if (end?.verdict === 'other') {
      const other: VoiceCaptureResult = { outcome: 'other', text: '' };
      // "Stop" always works, whoever says it.
      if (!end.short || !opts.canStop?.()) return other;
      const bits = await send(recognition.only(recognition.turn.bits));
      const text = bits.ok ? cleanTranscript(bits.text) : '';
      return isStopPhrase(opts.bare?.(text) ?? text) ? { outcome: 'spoken', text, who: UNKNOWN } : other;
    }

    const language = end?.verdict === 'mine' ? (opts.languageOf?.(end.who) ?? opts.language) : opts.language;
    const covered = interim !== undefined && interim.at >= lastVoicedAt + 150 && interim.cut === recognition.sofar().key && language === opts.language;
    let final = covered ? await interim.result : await transcribe(language);
    if (covered && !final.ok) final = await transcribe(language);
    if (!final.ok) return { outcome: 'failed', text: '', error: final.error || 'Speech could not be transcribed.' };
    const text = cleanTranscript(final.text);
    if (!text) return silent;
    // While Chute was speaking its own voice may be in it.
    const learn = (later: boolean) => (end && (!opts.heard || opts.heard.woken) ? recognition.learn(end.who, later) : undefined);
    if (end?.verdict === 'mine') {
      if (recognition.sure) learn(false);
      return { outcome: 'spoken', text, who: end.who, ...(recognition.sure && { sure: true }), ...(final.instead && { instead: final.instead }) };
    }
    if (isStopPhrase(opts.bare?.(text) ?? text)) return { outcome: 'spoken', text, who: UNKNOWN };
    const teach = learn(true);
    return { outcome: 'doubt', text, ...(end && { who: end.who }), ...(teach && { teach }), ...(!end && { broken: true }) };
  }

  /** Ends the turn now and uses what was said. */
  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
  }

  /** Ends the turn and throws it away. */
  cancel(): void {
    this.cancelled = true;
    this.stop();
  }

  private cleanup(): void {
    if (this.vadTimer) clearInterval(this.vadTimer);
    this.vadTimer = null;
    this.recognition?.close();
    this.recognition = undefined;
    this.sense?.close();
    this.sense = undefined;
    this.mic?.close();
    this.mic = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.recorder = null;
  }
}
