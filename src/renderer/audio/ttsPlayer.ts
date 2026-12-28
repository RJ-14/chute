import { TtsProviderId } from '../../shared/types';

export interface SystemVoiceOption {
  id: string;
  name: string;
  lang: string;
}

export interface SpeechPlaybackOptions {
  provider?: TtsProviderId;
  voice?: string;
  rate?: number;
  pitch?: number;
  volume?: number;
  streamSentences?: boolean;
}

export interface SpeechPlaybackOutcome {
  ok: boolean;
  providerUsed: TtsProviderId;
  voiceUsed: string;
  fellBack: boolean;
  latencyMs?: number;
  error?: string;
  interrupted?: boolean;
}

let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let speakingState = false;
let playbackToken = 0;
/** Somebody may be talking: nothing plays until that is over. */
let held = false;
let released: Array<() => void> = [];
let spoken = '';
/** How loud the sound that plays is, for every LOUDNESS_STEP seconds. */
let loudness: number[] | null = null;
const LOUDNESS_STEP = 0.05;
const speakingListeners = new Set<(speaking: boolean) => void>();

function setSpeaking(next: boolean): void {
  if (speakingState === next) return;
  speakingState = next;
  for (const cb of speakingListeners) {
    try {
      cb(next);
    } catch {
      // Ignore listener errors
    }
  }
}

export function isSpeaking(): boolean {
  return speakingState;
}

/** What Chute is saying, or said last. */
export const speechText = (): string => spoken;

/** How loud Chute's voice plays at this moment; undefined when that cannot be known. */
export function playingLevel(): number | undefined {
  if (held) return 0;
  if (!activeAudio) return typeof window !== 'undefined' && window.speechSynthesis?.speaking ? undefined : 0;
  return loudness ? (loudness[Math.floor(activeAudio.currentTime / LOUDNESS_STEP)] ?? 0) * activeAudio.volume : undefined;
}

/** Gets what Chute's own voice sounds like, so that it is never taken for a person. */
let ownVoice: ((voice: string, samples: Float32Array) => void) | undefined;
export const onOwnVoice = (fn: typeof ownVoice): void => void (ownVoice = fn);

async function measure(audio: HTMLAudioElement, sound: ArrayBuffer, voice: string): Promise<void> {
  try {
    const rate = 16_000;
    const samples = (await new OfflineAudioContext(1, 1, rate).decodeAudioData(sound)).getChannelData(0);
    const step = rate * LOUDNESS_STEP;
    const levels = Array.from({ length: Math.ceil(samples.length / step) }, (_, i) => {
      const part = samples.subarray(i * step, (i + 1) * step);
      return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
    });
    if (activeAudio === audio) loudness = levels;
    ownVoice?.(voice, samples.slice(0, 10 * rate));
  } catch {
    // Then it stays unknown.
  }
}

/** Pauses the voice, and keeps new speech waiting, while somebody may be talking. */
export function holdSpeech(): void {
  held = true;
  if (activeAudio) activeAudio.pause();
  else if (typeof window !== 'undefined') window.speechSynthesis?.pause();
}

/** Goes on where it was, a moment earlier so no word is lost. */
export function releaseSpeech(): void {
  if (!held) return;
  held = false;
  if (activeAudio) {
    activeAudio.currentTime = Math.max(0, activeAudio.currentTime - 0.4);
    void activeAudio.play()?.catch(() => {});
  }
  if (typeof window !== 'undefined') window.speechSynthesis?.resume();
  const waiting = released;
  released = [];
  for (const go of waiting) go();
}

const untilReleased = async (): Promise<void> => {
  while (held) await new Promise<void>((resolve) => released.push(resolve));
};

export function onSpeakingStateChange(cb: (speaking: boolean) => void): () => void {
  speakingListeners.add(cb);
  return () => {
    speakingListeners.delete(cb);
  };
}

export function stopSpeechPlayback(): void {
  playbackToken++;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudio = null;
    loudness = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore URL cleanup errors
    }
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore TTS cancel errors
    }
  }
  setSpeaking(false);
}

export function listSystemVoices(): SystemVoiceOption[] {
  if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') return [];
  try {
    return window.speechSynthesis.getVoices().map((v) => ({
      id: v.voiceURI || v.name,
      name: v.name,
      lang: v.lang,
    }));
  } catch {
    return [];
  }
}

function pickSystemVoice(requestedVoice?: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  if (requestedVoice && requestedVoice !== 'auto-natural') {
    const exact = voices.find((v) => v.voiceURI === requestedVoice || v.name === requestedVoice);
    if (exact) return exact;
    const partial = voices.find((v) => v.name.toLowerCase().includes(requestedVoice.toLowerCase()));
    if (partial) return partial;
  }

  // Prefer realistic Neural / Natural OS voices over legacy robotic voices
  const preferredPatterns = [
    /natural/i,
    /neural/i,
    /emma|ava|aria|jenny|andrew|sonia|fenna/i,
    /samantha|zoe|allison|google us english/i,
  ];
  for (const rx of preferredPatterns) {
    const match = voices.find((v) => rx.test(v.name));
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) || voices[0];
}

function speakWithSystemVoice(
  text: string,
  opts: { voice?: string; rate?: number; pitch?: number; volume?: number },
  token: number,
): Promise<string> {
  return new Promise((resolve) => {
    if (
      token !== playbackToken ||
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined'
    ) {
      resolve('none');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voice = pickSystemVoice(opts.voice);
      if (voice) utter.voice = voice;
      utter.rate = Math.max(0.7, Math.min(1.5, opts.rate ?? 1.05));
      utter.pitch = Math.max(0.7, Math.min(1.3, opts.pitch ?? 1.0));
      utter.volume = Math.max(0, Math.min(1, opts.volume ?? 0.95));
      const voiceLabel = voice?.name || 'System Default';
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve(voiceLabel);
        }
      };
      utter.onend = finish;
      utter.onerror = finish;
      setSpeaking(true);
      window.speechSynthesis.speak(utter);
      // Safety fallback in environments that never fire onend
      const giveUp = (): unknown => (held ? setTimeout(giveUp, 1000) : finish());
      setTimeout(giveUp, Math.max(2500, Math.min(25_000, text.length * 110)));
    } catch {
      resolve('System Default');
    }
  });
}

function playAudioBlob(
  audioBase64: string,
  mimeType: string,
  volume: number,
  token: number,
  voice: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (token !== playbackToken) {
      resolve(false);
      return;
    }
    try {
      const binary = atob(audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      activeObjectUrl = url;
      const audio = new Audio(url);
      audio.volume = Math.max(0, Math.min(1, volume));
      activeAudio = audio;
      loudness = null;
      void measure(audio, bytes.buffer, voice);

      let settled = false;
      const cleanup = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (activeAudio === audio) {
          activeAudio = null;
          loudness = null;
        }
        if (activeObjectUrl === url) {
          try {
            URL.revokeObjectURL(url);
          } catch {}
          activeObjectUrl = null;
        }
        resolve(ok);
      };

      audio.onended = () => cleanup(true);
      audio.onerror = () => cleanup(false);
      setSpeaking(true);
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => cleanup(false));
      }
    } catch {
      resolve(false);
    }
  });
}

export function splitIntoSpeechChunks(text: string, maxChars = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [clean];
  const chunks: string[] = [];
  let buf = '';

  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (!buf) {
      buf = trimmed;
    } else if (buf.length + 1 + trimmed.length <= maxChars) {
      buf = `${buf} ${trimmed}`;
    } else {
      chunks.push(buf);
      buf = trimmed;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export async function playSpeech(
  text: string,
  opts?: SpeechPlaybackOptions,
): Promise<SpeechPlaybackOutcome> {
  const clean = text.trim();
  if (!clean) {
    return { ok: false, providerUsed: opts?.provider ?? 'system-natural', voiceUsed: '', fellBack: false };
  }

  stopSpeechPlayback();
  const token = playbackToken;
  spoken = clean;
  const requestedProvider: TtsProviderId = opts?.provider ?? 'edge-neural';
  const requestedVoice = opts?.voice ?? 'en-US-EmmaMultilingualNeural';
  const rate = opts?.rate ?? 1.05;
  const pitch = opts?.pitch ?? 1.0;
  const volume = opts?.volume ?? 0.95;

  const api = typeof window !== 'undefined' ? window.chute : undefined;
  if (!api?.synthesizeSpeech || requestedProvider === 'system-natural') {
    await untilReleased();
    const voiceUsed = await speakWithSystemVoice(clean, { voice: requestedVoice, rate, pitch, volume }, token);
    if (token === playbackToken) setSpeaking(false);
    return {
      ok: true,
      providerUsed: 'system-natural',
      voiceUsed,
      fellBack: requestedProvider !== 'system-natural',
      interrupted: token !== playbackToken,
    };
  }

  const chunks =
    opts?.streamSentences !== false ? splitIntoSpeechChunks(clean, 220) : [clean];

  let lastProvider: TtsProviderId = requestedProvider;
  let lastVoice = requestedVoice;
  let fellBack = false;
  let firstLatencyMs: number | undefined;
  let lastError: string | undefined;

  // Prefetch next sentence while current sentence plays for crisp conversational turn-taking
  const synth = (chunk: string) =>
    api.synthesizeSpeech({
      text: chunk,
      provider: requestedProvider,
      voice: requestedVoice,
      rate,
      pitch,
    });

  let nextPromise = synth(chunks[0]);

  try {
    for (let i = 0; i < chunks.length; i++) {
      if (token !== playbackToken) {
        return {
          ok: true,
          providerUsed: lastProvider,
          voiceUsed: lastVoice,
          fellBack,
          latencyMs: firstLatencyMs,
          interrupted: true,
        };
      }

      const res = await nextPromise;
      await untilReleased();
      if (token !== playbackToken) {
        return {
          ok: true,
          providerUsed: lastProvider,
          voiceUsed: lastVoice,
          fellBack,
          latencyMs: firstLatencyMs,
          interrupted: true,
        };
      }

      if (i + 1 < chunks.length) {
        nextPromise = synth(chunks[i + 1]);
      }

      if (firstLatencyMs === undefined && typeof res.latencyMs === 'number') {
        firstLatencyMs = res.latencyMs;
      }

      if (res.ok && res.audioBase64 && !res.fallbackToSystem) {
        lastProvider = res.providerUsed;
        lastVoice = res.voiceId || requestedVoice;
        const played = await playAudioBlob(
          res.audioBase64,
          res.mimeType || 'audio/mpeg',
          volume,
          token,
          `${lastProvider} ${lastVoice}`,
        );
        if (!played && token === playbackToken) {
          fellBack = true;
          lastError = 'Audio element playback blocked or failed; used OS voice.';
          lastProvider = 'system-natural';
          lastVoice = await speakWithSystemVoice(chunks[i], { voice: 'auto-natural', rate, pitch, volume }, token);
        }
      } else {
        fellBack = true;
        lastError = res.error;
        lastProvider = 'system-natural';
        lastVoice = await speakWithSystemVoice(chunks[i], { voice: 'auto-natural', rate, pitch, volume }, token);
      }
    }
  } catch (err) {
    if (token === playbackToken) {
      fellBack = true;
      lastError = err instanceof Error ? err.message : String(err);
      lastProvider = 'system-natural';
      lastVoice = await speakWithSystemVoice(clean, { voice: 'auto-natural', rate, pitch, volume }, token);
    }
  } finally {
    if (token === playbackToken) setSpeaking(false);
  }

  return {
    ok: true,
    providerUsed: lastProvider,
    voiceUsed: lastVoice,
    fellBack,
    latencyMs: firstLatencyMs,
    error: lastError,
    interrupted: token !== playbackToken,
  };
}
