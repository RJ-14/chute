import { SttProviderId, SttTranscribeResult } from '../../shared/types';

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

export class AudioClipRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private chunks: Blob[] = [];
  private heardSpeech = false;
  private silenceStart = 0;

  async recordAndTranscribe(opts: {
    engine: SttProviderId;
    language?: string;
    silenceMs?: number;
    vadThreshold?: number;
    onLevel?: (rms: number) => void;
    onStopped?: () => void;
  }): Promise<SttTranscribeResult> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      return { ok: false, text: '', providerUsed: opts.engine, latencyMs: 0, error: 'Audio recording unavailable.' };
    }

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.chunks = [];
    this.heardSpeech = false;
    this.silenceStart = 0;

    const recorder = new MediaRecorder(this.stream, { mimeType });
    this.recorder = recorder;

    const audioBlob = await new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) this.chunks.push(ev.data);
      };
      recorder.onstop = () => {
        opts.onStopped?.();
        resolve(new Blob(this.chunks, { type: mimeType }));
      };
      recorder.start(100);

      // End-of-turn silence detection so hands-free conversation stops naturally
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && this.stream) {
        this.ctx = new AudioCtx();
        const src = this.ctx.createMediaStreamSource(this.stream);
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const threshold = opts.vadThreshold ?? 0.035;
        const silenceMs = opts.silenceMs ?? 1300;

        this.vadTimer = setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          opts.onLevel?.(rms);

          if (rms >= threshold) {
            this.heardSpeech = true;
            this.silenceStart = 0;
          } else if (this.heardSpeech) {
            if (!this.silenceStart) this.silenceStart = Date.now();
            else if (Date.now() - this.silenceStart >= silenceMs) {
              this.stop();
            }
          }
        }, 60);
      }

      this.maxTimer = setTimeout(() => this.stop(), 20_000);
    });

    this.cleanup();

    if (audioBlob.size < 400) {
      return { ok: false, text: '', providerUsed: opts.engine, latencyMs: 0, error: 'No speech captured.' };
    }

    const arrayBuf = await audioBlob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const audioBase64 = btoa(bin);

    if (!window.chute?.transcribeAudio) {
      return { ok: false, text: '', providerUsed: opts.engine, latencyMs: 0, error: 'Transcription bridge unavailable.' };
    }

    return window.chute.transcribeAudio({
      audioBase64,
      mimeType,
      language: opts.language,
      engine: opts.engine,
    });
  }

  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {}
    }
  }

  private cleanup(): void {
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.recorder = null;
  }
}
