import { SttProviderId, SttTranscribeResult } from '../../shared/types';
import { cleanTranscript } from '../../shared/speech';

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

export class VoiceBargeInMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeFrames = 0;
  private running = false;

  async start(opts: {
    threshold: number;
    onLevel?: (rms: number) => void;
    onBargeIn: () => void;
  }): Promise<boolean> {
    if (this.running) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.ctx = new AudioCtx();
      const source = this.ctx.createMediaStreamSource(this.stream);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      this.running = true;
      this.activeFrames = 0;

      this.timer = setInterval(() => {
        if (!this.running) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        opts.onLevel?.(rms);

        if (rms >= opts.threshold) {
          this.activeFrames++;
          // Require 4 consecutive frames (~200ms) of sustained speech before interrupting
          if (this.activeFrames >= 4) {
            this.activeFrames = 0;
            opts.onBargeIn();
          }
        } else {
          this.activeFrames = Math.max(0, this.activeFrames - 1);
        }
      }, 50);
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  stop(): void {
    this.running = false;
    this.activeFrames = 0;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export type VoiceCaptureOutcome = 'spoken' | 'silent' | 'cancelled' | 'failed';

export interface VoiceCaptureResult {
  outcome: VoiceCaptureOutcome;
  text: string;
  error?: string;
}

const MIC: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

const FRAME_MS = 60;
/** A cough or a key press is shorter than this. */
const MIN_VOICED_MS = 240;
const NOTHING_HEARD_MS = 8_000;
const MAX_TURN_MS = 60_000;

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Records one spoken turn and transcribes it while the user is still talking.
 * Speech engines here take whole clips, so the live text comes from re-sending the clip so far, at growing
 * intervals (free Groq keys allow 20 requests a minute). When nothing was said after the last of those,
 * it already is the final text and the user does not wait for another request.
 */
export class AudioClipRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private chunks: Blob[] = [];
  private cancelled = false;

  async recordAndTranscribe(opts: {
    engine: SttProviderId;
    language?: string;
    silenceMs?: number;
    vadThreshold?: number;
    live?: boolean;
    onLevel?: (rms: number) => void;
    onPartial?: (text: string) => void;
    onStopped?: () => void;
  }): Promise<VoiceCaptureResult> {
    const api = window.chute;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !api?.transcribeAudio) {
      return { outcome: 'failed', text: '', error: 'Audio recording is not available here.' };
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia(MIC);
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

    const preferred = 'audio/webm;codecs=opus';
    const mimeType = MediaRecorder.isTypeSupported(preferred) ? preferred : 'audio/webm';
    const recorder = new MediaRecorder(this.stream, { mimeType });
    this.recorder = recorder;
    this.chunks = [];

    const started = Date.now();
    let voicedMs = 0;
    let lastVoicedAt = 0;
    let ambient = 0.005;
    let livePaused = opts.live === false;
    let interim: { at: number; result: Promise<SttTranscribeResult> } | undefined;
    let interimDone = true;
    let nextInterimMs = 900;
    let voicedAtInterim = 0;

    const transcribe = async (): Promise<SttTranscribeResult> =>
      api.transcribeAudio({
        audioBase64: await toBase64(new Blob(this.chunks, { type: mimeType })),
        mimeType,
        language: opts.language,
        engine: opts.engine,
      });

    const startInterim = () => {
      interimDone = false;
      voicedAtInterim = voicedMs;
      // The first word appears after a second; later updates come less often.
      nextInterimMs = Math.min(8_000, Math.round(nextInterimMs * 1.6));
      const result = transcribe().catch(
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
      recorder.start(100);

      this.ctx = new AudioContext();
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      this.ctx.createMediaStreamSource(this.stream!).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const floor = opts.vadThreshold ?? 0.035;
      const silenceMs = opts.silenceMs ?? 1300;

      this.vadTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((sum, v) => sum + v * v, 0) / buf.length);
        opts.onLevel?.(rms);
        const now = Date.now();
        // A fan or a busy street raises the bar, otherwise the turn would never end.
        if (rms >= Math.max(floor, ambient * 2.5)) {
          voicedMs += FRAME_MS;
          lastVoicedAt = now;
        } else {
          ambient = ambient * 0.95 + rms * 0.05;
        }

        const spoke = voicedMs >= MIN_VOICED_MS;
        const quietMs = now - (lastVoicedAt || started);
        if (now - started >= MAX_TURN_MS || quietMs >= (spoke ? silenceMs : NOTHING_HEARD_MS)) {
          this.stop();
          return;
        }
        const fresh = voicedMs - voicedAtInterim;
        const due = fresh >= nextInterimMs || (fresh >= MIN_VOICED_MS && quietMs >= 350);
        if (!livePaused && interimDone && spoke && due) startInterim();
      }, FRAME_MS);
    });

    opts.onStopped?.();
    this.cleanup();
    if (this.cancelled) return { outcome: 'cancelled', text: '' };
    if (voicedMs < MIN_VOICED_MS) return { outcome: 'silent', text: '' };

    const covered = interim !== undefined && interim.at >= lastVoicedAt + 150;
    let final = covered ? await interim!.result : await transcribe();
    if (covered && !final.ok) final = await transcribe();
    if (this.cancelled) return { outcome: 'cancelled', text: '' };
    if (!final.ok) return { outcome: 'failed', text: '', error: final.error || 'Speech could not be transcribed.' };
    const text = cleanTranscript(final.text);
    return text ? { outcome: 'spoken', text } : { outcome: 'silent', text: '' };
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
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.recorder = null;
  }
}
