import type { MicSettings } from '../../shared/micFilters';
import { sleepingMicrophone } from './wakeMicrophone';
import { Microphone, openMicrophone } from './microphone';
import type { Source } from './recognizer';
import { tap, TAP_RATE } from './tap';
import { audioType, Heard } from './voicePipeline';
import { wav } from './wav';

/** How far back Chute remembers while it waits. Only in memory, and it goes nowhere until the words are heard. */
const REMEMBERS_MS = 2000;
/** The words themselves, and the moment the model needs. What came before is not part of the turn. */
const WORDS_MS = 1500;
const PER_MS = TAP_RATE / 1000;

const joined = (lumps: Float32Array[]): Float32Array => {
  const all = new Float32Array(lumps.reduce((n, l) => n + l.length, 0));
  let at = 0;
  for (const l of lumps) {
    all.set(l, at);
    at += l.length;
  }
  return all;
};

/** Sound that began before anybody knew that it was needed, and goes on. */
export class Remembered {
  private lumps: Array<[raw: Float32Array, filtered: Float32Array]> = [];
  private kept = false;
  private follower?: (raw: Float32Array, filtered: Float32Array) => void;

  hear(raw: Float32Array, filtered: Float32Array): void {
    this.lumps.push([raw, filtered]);
    if (!this.kept) this.trim(REMEMBERS_MS);
    this.follower?.(raw, filtered);
  }
  private trim(ms: number): void {
    while (this.lumps.length > 1 && (this.lumps.length - 1) * this.lumps[0][0].length >= ms * PER_MS) this.lumps.shift();
  }
  /** From now on nothing is forgotten: somebody is talking to Chute. */
  keep(): void {
    this.trim(WORDS_MS);
    this.kept = true;
  }
  /** All of it as a file for a speech engine. */
  sound(): Blob {
    return wav(joined(this.lumps.map(([, filtered]) => filtered)), TAP_RATE);
  }
  /** First what was heard already, at once, and then what follows. */
  source: Source = async (hear) => {
    for (const [raw, filtered] of this.lumps) hear(raw, filtered);
    this.follower = hear;
    return () => (this.follower = undefined);
  };
}

/** Waits for the waking words with an open microphone, and hands that over once they are heard. */
export class WakeListener {
  private mic?: Microphone;
  private stopTap?: () => void;
  private off?: () => void;
  private stopped = false;
  private readonly memory = new Remembered();

  /** `lost`: the microphone is gone, for example because it was unplugged. */
  constructor(private o: { mic: MicSettings; device: string; woke: (heard: Heard) => void; lost: () => void }) {}

  async start(): Promise<'waiting' | 'stopped' | 'no-microphone' | 'not-now'> {
    const api = window.chute!;
    try {
      if (!(await api.wakeListen(true))) return this.stopped ? 'stopped' : 'not-now';
      if (this.stopped) return this.stop(), 'stopped';
      const mic = await openMicrophone(this.o.mic, undefined, await sleepingMicrophone(this.o.device));
      this.mic = mic;
      if (this.stopped) return this.stop(), 'stopped';
      for (const track of mic.raw.getTracks()) track.addEventListener?.('ended', () => this.mic === mic && this.gone());
      this.off = api.onWoke(() => this.woke());
      this.stopTap = await tap(mic.raw, mic.stream, (raw, filtered) => {
        this.memory.hear(raw, filtered);
        if (!this.stopped) api.hearWake(raw);
      });
      if (this.stopped) return this.stop(), 'stopped';
      return 'waiting';
    } catch {
      const wasStopped = this.stopped;
      this.stop();
      return wasStopped ? 'stopped' : 'no-microphone';
    }
  }

  private gone(): void {
    this.stop();
    this.o.lost();
  }

  private woke(): void {
    const { mic, stopTap } = this;
    if (this.stopped || !mic || !stopTap) return;
    this.memory.keep();
    // From here on the turn closes them.
    this.mic = undefined;
    this.stopTap = undefined;
    this.stop();
    // The sound comes from the memory; this one only says when the turn is over.
    const recorder = new MediaRecorder(mic.stream, { mimeType: audioType() });
    recorder.start(100);
    this.o.woke({
      mic: { ...mic, close: () => (stopTap(), mic.close()) },
      recorder,
      chunks: [],
      echo: 0,
      woken: { sound: () => this.memory.sound(), source: this.memory.source },
    });
  }

  stop(): void {
    if (!this.stopped) void window.chute?.wakeListen(false).catch(() => undefined);
    this.stopped = true;
    this.off?.();
    this.off = undefined;
    this.stopTap?.();
    this.stopTap = undefined;
    this.mic?.close();
    this.mic = undefined;
  }
}

