import { inWords, SpeechLimit } from './speechLimit';
import { modelsFor, nameAgain, ownModel, SPEECH_MODEL, SpeechModelId } from '../../shared/listening';
import { Listening, samplesOf } from '../voice/listening';
import { cleanOutgoing } from './wire';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import {
  ProviderId,
  SttProviderId,
  SttTranscribeResult,
  TtsProviderId,
  TtsProviderMeta,
  TtsSynthesizeResult,
  TtsVoiceOption,
} from '../../shared/types';
import { LocalStore } from '../db/store';
import { SecretVault } from '../security/vault';
import {
  adjustClockSkewFromDateHeader,
  EDGE_CHROMIUM_MAJOR_VERSION,
  EDGE_SEC_MS_GEC_VERSION,
  EDGE_TRUSTED_CLIENT_TOKEN,
  generateMuid,
  generateSecMsGecV2,
} from './edgeDrm';

interface TtsProviderCatalogEntry {
  id: TtsProviderId;
  name: string;
  tier: TtsProviderMeta['tier'];
  badge: string;
  description: string;
  requiresKey: boolean;
  reusesAiProviderKey?: ProviderId;
  apiKeyUrl?: string;
  isLocal: boolean;
}

const TTS_PROVIDER_CATALOG: TtsProviderCatalogEntry[] = [
  {
    id: 'edge-neural',
    name: 'Microsoft Edge Neural',
    tier: 'free-cloud',
    badge: 'free',
    description: 'Realistic voices in many languages, without a key.',
    requiresKey: false,
    isLocal: false,
  },
  {
    id: 'groq-orpheus',
    name: 'Groq Orpheus (Canopy Labs)',
    tier: 'free-tier-key',
    badge: 'FREE TIER',
    description: 'Expressive conversational voices on Groq free tier — reuses your Groq API key.',
    requiresKey: true,
    reusesAiProviderKey: 'groq-free',
    apiKeyUrl: 'https://console.groq.com/keys',
    isLocal: false,
  },
  {
    id: 'gemini-tts',
    name: 'Google Gemini TTS',
    tier: 'free-tier-key',
    badge: 'FREE TIER',
    description: 'High-fidelity Gemini 2.5 Flash neural speech — reuses your Gemini API key.',
    requiresKey: true,
    reusesAiProviderKey: 'gemini-live',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
    isLocal: false,
  },
  {
    id: 'openai-tts',
    name: 'OpenAI gpt-4o-mini-tts',
    tier: 'cloud-only',
    badge: 'CLOUD',
    description: 'Natural, expressive OpenAI speech — reuses your OpenAI API key.',
    requiresKey: true,
    reusesAiProviderKey: 'openai-realtime',
    apiKeyUrl: 'https://platform.openai.com/api-keys',
    isLocal: false,
  },
  {
    id: 'elevenlabs-tts',
    name: 'ElevenLabs Flash v2.5',
    tier: 'cloud-only',
    badge: 'ULTRA-REALISTIC',
    description: 'Gold-standard ultra-realistic human prosody with low latency (~75ms TTFB).',
    requiresKey: true,
    apiKeyUrl: 'https://elevenlabs.io/app/settings/api-keys',
    isLocal: false,
  },
  {
    id: 'cartesia-sonic',
    name: 'Cartesia Sonic 2',
    tier: 'cloud-only',
    badge: 'SUB-90MS',
    description: 'Conversational real-time voices engineered for sub-90ms turn taking.',
    requiresKey: true,
    apiKeyUrl: 'https://play.cartesia.ai/keys',
    isLocal: false,
  },
  {
    id: 'deepgram-aura',
    name: 'Deepgram Aura 2',
    tier: 'cloud-only',
    badge: 'CLOUD FAST',
    description: 'Crisp, fast conversational voices built for live desktop voice assistants.',
    requiresKey: true,
    apiKeyUrl: 'https://console.deepgram.com/',
    isLocal: false,
  },
  {
    id: 'local-kokoro',
    name: 'Kokoro-82M (Local Neural)',
    tier: 'local-ultra-realistic',
    badge: 'LOCAL 82M',
    description: 'Ultra-realistic 82M open-weights neural TTS via local Kokoro-FastAPI (CPU/GPU).',
    requiresKey: false,
    isLocal: true,
  },
  {
    id: 'local-piper',
    name: 'Piper TTS (Local Ultra-Light)',
    tier: 'local-ultra-light',
    badge: 'ULTRA-LIGHT',
    description: 'Blazing-fast 15–60MB offline CPU voice server (OpenAI-compat or native HTTP).',
    requiresKey: false,
    isLocal: true,
  },
  {
    id: 'system-natural',
    name: 'OS System Voices',
    tier: 'offline-os',
    badge: 'OFFLINE OS',
    description: 'Built-in operating system voices with instant zero-network playback.',
    requiresKey: false,
    isLocal: true,
  },
];

export const TTS_VOICES: TtsVoiceOption[] = [
  // Microsoft Edge Neural (Free Cloud, no key)
  { id: 'en-US-EmmaMultilingualNeural', name: 'Emma (Warm Multilingual)', locale: 'en-US / Multi', provider: 'edge-neural', style: 'Soft, natural & conversational', isFree: true },
  { id: 'en-US-AvaMultilingualNeural', name: 'Ava (Expressive Multilingual)', locale: 'en-US / Multi', provider: 'edge-neural', style: 'Warm, expressive & friendly', isFree: true },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (Calm Multilingual)', locale: 'en-US / Multi', provider: 'edge-neural', style: 'Calm, poised & clear', isFree: true },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian (Relaxed Multilingual)', locale: 'en-US / Multi', provider: 'edge-neural', style: 'Easygoing & natural', isFree: true },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (British Neural)', locale: 'en-GB', provider: 'edge-neural', style: 'Crisp British female', isFree: true },
  { id: 'nl-NL-FennaNeural', name: 'Fenna (Dutch Neural)', locale: 'nl-NL', provider: 'edge-neural', style: 'Natural Dutch female', isFree: true },
  { id: 'nl-NL-MaartenNeural', name: 'Maarten (Dutch Neural)', locale: 'nl-NL', provider: 'edge-neural', style: 'Warm Dutch male', isFree: true },
  { id: 'de-DE-SeraphinaMultilingualNeural', name: 'Seraphina (German / Multi)', locale: 'de-DE / Multi', provider: 'edge-neural', style: 'Smooth & articulated', isFree: true },
  { id: 'fr-FR-VivienneMultilingualNeural', name: 'Vivienne (French / Multi)', locale: 'fr-FR / Multi', provider: 'edge-neural', style: 'Light & expressive', isFree: true },

  // Groq Orpheus (Free Tier, reuses Groq key)
  { id: 'autumn', name: 'Autumn (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Warm & lively female', isFree: true },
  { id: 'diana', name: 'Diana (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Clear & confident female', isFree: true },
  { id: 'hannah', name: 'Hannah (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Gentle & natural female', isFree: true },
  { id: 'austin', name: 'Austin (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Friendly casual male', isFree: true },
  { id: 'daniel', name: 'Daniel (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Smooth studio male', isFree: true },
  { id: 'troy', name: 'Troy (Orpheus)', locale: 'en-US', provider: 'groq-orpheus', style: 'Deep & upbeat male', isFree: true },

  // Google Gemini TTS (Free Tier, reuses Gemini key)
  { id: 'Aoede', name: 'Aoede (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Breezy & warm', isFree: true },
  { id: 'Kore', name: 'Kore (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Firm & articulate', isFree: true },
  { id: 'Puck', name: 'Puck (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Upbeat & playful', isFree: true },
  { id: 'Zephyr', name: 'Zephyr (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Bright & friendly', isFree: true },
  { id: 'Fenrir', name: 'Fenrir (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Excitable & dynamic', isFree: true },
  { id: 'Charon', name: 'Charon (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Informative & steady', isFree: true },
  { id: 'Leda', name: 'Leda (Gemini)', locale: 'Multi', provider: 'gemini-tts', style: 'Youthful & gentle', isFree: true },

  // OpenAI gpt-4o-mini-tts (Cloud Only)
  { id: 'coral', name: 'Coral (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Warm & conversational', isFree: false },
  { id: 'sage', name: 'Sage (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Calm & thoughtful', isFree: false },
  { id: 'ash', name: 'Ash (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Clear & grounded', isFree: false },
  { id: 'ballad', name: 'Ballad (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Smooth & melodic', isFree: false },
  { id: 'nova', name: 'Nova (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Bright & upbeat', isFree: false },
  { id: 'shimmer', name: 'Shimmer (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Gentle & airy', isFree: false },
  { id: 'onyx', name: 'Onyx (OpenAI)', locale: 'Multi', provider: 'openai-tts', style: 'Deep studio grade', isFree: false },

  // ElevenLabs Flash v2.5 (Cloud Only Ultra-Realistic)
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (ElevenLabs)', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Soft, mature & reassuring', isFree: false },
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (ElevenLabs)', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Calm, classic narration', isFree: false },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (ElevenLabs)', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Deep, crisp & natural', isFree: false },
  { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice (ElevenLabs)', locale: 'en-GB / Multi', provider: 'elevenlabs-tts', style: 'Confident British', isFree: false },
  { id: 'CwhRBWXzGAHq8TQ4Fs17', name: 'Roger (ElevenLabs)', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Laid-back & conversational', isFree: false },

  // Cartesia Sonic 2 (Cloud Only Sub-90ms)
  { id: '694f9389-aac1-45b6-b726-9d9369183238', name: 'Sarah Soothing (Cartesia)', locale: 'en-US', provider: 'cartesia-sonic', style: 'Sub-90ms warm female', isFree: false },
  { id: 'f786b574-daa5-4673-aa0c-cbe3e8534c02', name: 'Katie Friendly (Cartesia)', locale: 'en-US', provider: 'cartesia-sonic', style: 'Sub-90ms cheerful female', isFree: false },
  { id: '79a125e8-cd45-4c13-8a67-188112f4dd22', name: 'British Lady (Cartesia)', locale: 'en-GB', provider: 'cartesia-sonic', style: 'Sub-90ms poised British', isFree: false },
  { id: 'a0e99841-438c-4a64-b679-ae501e7d6091', name: 'Barbershop Man (Cartesia)', locale: 'en-US', provider: 'cartesia-sonic', style: 'Sub-90ms natural male', isFree: false },

  // Deepgram Aura 2 (Cloud Only Fast)
  { id: 'aura-2-thalia-en', name: 'Thalia (Deepgram Aura 2)', locale: 'en-US', provider: 'deepgram-aura', style: 'Clear & energetic', isFree: false },
  { id: 'aura-2-andromeda-en', name: 'Andromeda (Deepgram Aura 2)', locale: 'en-US', provider: 'deepgram-aura', style: 'Smooth & professional', isFree: false },
  { id: 'aura-2-helena-en', name: 'Helena (Deepgram Aura 2)', locale: 'en-US', provider: 'deepgram-aura', style: 'Warm & caring', isFree: false },
  { id: 'aura-2-apollo-en', name: 'Apollo (Deepgram Aura 2)', locale: 'en-US', provider: 'deepgram-aura', style: 'Confident & crisp male', isFree: false },
  { id: 'aura-2-arcas-en', name: 'Arcas (Deepgram Aura 2)', locale: 'en-US', provider: 'deepgram-aura', style: 'Natural & relaxed male', isFree: false },

  // Local Kokoro-82M (Ultra-Realistic Open Weights)
  { id: 'af_heart', name: 'Heart (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Top-ranked warm local neural', isFree: true },
  { id: 'af_bella', name: 'Bella (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Soft, pleasant local neural', isFree: true },
  { id: 'af_sky', name: 'Sky (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Bright & breezy local neural', isFree: true },
  { id: 'af_nicole', name: 'Nicole (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Whisper-soft local neural', isFree: true },
  { id: 'bf_emma', name: 'Emma (Kokoro British)', locale: 'en-GB', provider: 'local-kokoro', style: 'Poised British local neural', isFree: true },
  { id: 'am_michael', name: 'Michael (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Deep, smooth local neural', isFree: true },
  { id: 'am_fenrir', name: 'Fenrir (Kokoro 82M)', locale: 'en-US', provider: 'local-kokoro', style: 'Warm & energetic local male', isFree: true },
  { id: 'bm_george', name: 'George (Kokoro British)', locale: 'en-GB', provider: 'local-kokoro', style: 'Crisp British local male', isFree: true },

  // Local Piper TTS (Ultra-Light 15-60MB CPU)
  { id: 'en_US-lessac-medium', name: 'Lessac (Piper Ultra-Light)', locale: 'en-US', provider: 'local-piper', style: 'Fast clear CPU voice', isFree: true },
  { id: 'en_US-amy-medium', name: 'Amy (Piper Ultra-Light)', locale: 'en-US', provider: 'local-piper', style: 'Light friendly CPU voice', isFree: true },
  { id: 'en_US-ryan-high', name: 'Ryan High (Piper)', locale: 'en-US', provider: 'local-piper', style: 'Higher-fidelity CPU male', isFree: true },
  { id: 'en_GB-alba-medium', name: 'Alba (Piper British)', locale: 'en-GB', provider: 'local-piper', style: 'Crisp Scottish/British CPU', isFree: true },
  { id: 'nl_NL-mls-medium', name: 'MLS (Piper Dutch)', locale: 'nl-NL', provider: 'local-piper', style: 'Offline Dutch CPU voice', isFree: true },

  // Built-in OS System Voices (Offline Zero-Dep)
  { id: 'auto-natural', name: 'Auto-Pick Best OS Voice', locale: 'Auto', provider: 'system-natural', style: 'Best built-in natural OS voice', isFree: true },
];

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rateToEdgePercent(rate: number): string {
  const pct = Math.round((Math.max(0.6, Math.min(1.6, rate)) - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

function pitchToEdgeHz(pitch: number): string {
  const hz = Math.round((Math.max(0.7, Math.min(1.3, pitch)) - 1) * 50);
  return hz >= 0 ? `+${hz}Hz` : `${hz}Hz`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function pcm16ToWavBuffer(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export class TTSService {
  constructor(
    private store: LocalStore,
    private vault: SecretVault,
    private fetchFn: typeof fetch = globalThis.fetch,
    /** Writes speech down on this computer. */
    private own?: Pick<Listening, 'has' | 'write'>,
  ) {}

  listVoices(): TtsVoiceOption[] {
    return TTS_VOICES;
  }

  private resolveKey(provider: TtsProviderId): string | undefined {
    const dedicated = this.vault.getSecret(`ttsKey:${provider}`);
    if (dedicated) return dedicated;
    if (provider === 'groq-orpheus') return this.vault.getSecret('apiKey:groq-free');
    if (provider === 'gemini-tts') {
      return this.vault.getSecret('apiKey:gemini-live') || this.vault.getSecret('apiKey:gemini-pro');
    }
    if (provider === 'openai-tts') return this.vault.getSecret('apiKey:openai-realtime');
    return undefined;
  }

  listProviders(): TtsProviderMeta[] {
    return TTS_PROVIDER_CATALOG.map((p) => ({
      ...p,
      hasKey: !p.requiresKey || Boolean(this.resolveKey(p.id)),
    }));
  }

  setApiKey(provider: TtsProviderId, apiKey: string): TtsProviderMeta[] {
    this.vault.setSecret(`ttsKey:${provider}`, apiKey.trim());
    return this.listProviders();
  }

  private resolveVoiceForProvider(provider: TtsProviderId, requested?: string): string {
    const validForProvider = TTS_VOICES.filter((v) => v.provider === provider);
    if (provider === 'system-natural') {
      return requested || 'auto-natural';
    }
    if (requested && validForProvider.some((v) => v.id === requested)) {
      return requested;
    }
    // Allow custom voice IDs for ElevenLabs / Cartesia / Local servers if non-empty
    if (
      requested &&
      !TTS_VOICES.some((v) => v.id === requested && v.provider !== provider) &&
      (provider === 'elevenlabs-tts' ||
        provider === 'cartesia-sonic' ||
        provider === 'local-kokoro' ||
        provider === 'local-piper')
    ) {
      return requested;
    }
    return validForProvider[0]?.id || 'auto-natural';
  }

  private withTimeout(ms: number): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Timed out after ${ms}ms`)), ms);
    return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
  }

  async synthesize(req: {
    text: string;
    provider?: TtsProviderId;
    voice?: string;
    rate?: number;
    pitch?: number;
  }): Promise<TtsSynthesizeResult> {
    const cleanText = (await cleanOutgoing(req.text)).trim().slice(0, 1600);
    if (!cleanText) {
      return { ok: false, providerUsed: 'system-natural', error: 'Empty text' };
    }

    const settings = this.store.getSettings();
    const provider: TtsProviderId = req.provider ?? settings.ttsProvider ?? 'edge-neural';
    const voice = this.resolveVoiceForProvider(provider, req.voice ?? settings.ttsVoice);
    const rate = clamp(req.rate ?? settings.ttsRate ?? 1.05, 0.65, 1.6);
    const pitch = clamp(req.pitch ?? settings.ttsPitch ?? 1.0, 0.7, 1.3);
    const started = performance.now();

    if (provider === 'system-natural') {
      return {
        ok: true,
        providerUsed: 'system-natural',
        fallbackToSystem: true,
        voiceId: voice,
        latencyMs: 1,
      };
    }

    const fallback = (reason: string): TtsSynthesizeResult => ({
      ok: true,
      providerUsed: 'system-natural',
      fallbackToSystem: true,
      voiceId: 'auto-natural',
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      error: reason,
    });

    const elapsed = () => Math.max(1, Math.round(performance.now() - started));

    try {
      if (provider === 'local-kokoro') {
        const base = (settings.ttsLocalBaseUrl || 'http://localhost:8880/v1').replace(/\/+$/, '');
        const { signal, cleanup } = this.withTimeout(10_000);
        try {
          const res = await this.fetchFn(`${base}/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: 'kokoro',
              input: cleanText,
              voice,
              speed: rate,
              response_format: 'mp3',
            }),
            signal,
          });
          if (!res.ok) throw new Error(`Kokoro HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'local-kokoro',
            audioBase64: buf.toString('base64'),
            mimeType: res.headers.get('content-type') || 'audio/mpeg',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'local-piper') {
        const base = (settings.ttsPiperBaseUrl || 'http://localhost:5000').replace(/\/+$/, '');
        const { signal, cleanup } = this.withTimeout(8_000);
        try {
          // 1) Try OpenAI-compatible Piper/Speaches endpoint
          let res = await this.fetchFn(`${base}/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: 'piper',
              input: cleanText,
              voice,
              speed: rate,
              response_format: 'wav',
            }),
            signal,
          });
          // 2) Fallback to native Piper HTTP server endpoint
          if (!res.ok && (res.status === 404 || res.status === 405)) {
            res = await this.fetchFn(`${base}/`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: cleanText, voice }),
              signal,
            });
          }
          if (!res.ok) throw new Error(`Piper HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          const ct = res.headers.get('content-type') || 'audio/wav';
          return {
            ok: true,
            providerUsed: 'local-piper',
            audioBase64: buf.toString('base64'),
            mimeType: ct.includes('mpeg') ? 'audio/mpeg' : 'audio/wav',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'groq-orpheus') {
        const apiKey = this.resolveKey('groq-orpheus');
        if (!apiKey) return fallback('No Groq API key saved (Settings → Keys → Groq).');
        const { signal, cleanup } = this.withTimeout(12_000);
        try {
          const res = await this.fetchFn('https://api.groq.com/openai/v1/audio/speech', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: 'canopylabs/orpheus-v1-english',
              input: cleanText,
              voice,
              response_format: 'wav',
            }),
            signal,
          });
          if (!res.ok) throw new Error(`Groq Orpheus HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'groq-orpheus',
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/wav',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'gemini-tts') {
        const apiKey = this.resolveKey('gemini-tts');
        if (!apiKey) return fallback('No Gemini API key saved (Settings → Keys → Google Gemini).');
        const { signal, cleanup } = this.withTimeout(15_000);
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await this.fetchFn(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: cleanText }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voice },
                  },
                },
              },
            }),
            signal,
          });
          if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
          const json = (await res.json()) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
              };
            }>;
          };
          const part = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (!part?.data) throw new Error('Gemini TTS returned no audio data');
          const rawBuf = Buffer.from(part.data, 'base64');
          const isWavOrMp3 = (part.mimeType || '').includes('wav') || (part.mimeType || '').includes('mpeg');
          const outBuf = isWavOrMp3 ? rawBuf : pcm16ToWavBuffer(rawBuf, 24000, 1);
          return {
            ok: true,
            providerUsed: 'gemini-tts',
            audioBase64: outBuf.toString('base64'),
            mimeType: (part.mimeType || '').includes('mpeg') ? 'audio/mpeg' : 'audio/wav',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'openai-tts') {
        const apiKey = this.resolveKey('openai-tts');
        if (!apiKey) return fallback('No OpenAI API key configured.');
        const { signal, cleanup } = this.withTimeout(12_000);
        try {
          const res = await this.fetchFn('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini-tts',
              input: cleanText,
              voice,
              speed: rate,
              instructions: 'Speak naturally, warmly, and concisely like a helpful desktop companion.',
              response_format: 'mp3',
            }),
            signal,
          });
          if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'openai-tts',
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'elevenlabs-tts') {
        const apiKey = this.resolveKey('elevenlabs-tts');
        if (!apiKey) return fallback('No ElevenLabs API key saved in Voice settings.');
        const { signal, cleanup } = this.withTimeout(12_000);
        try {
          const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`;
          const res = await this.fetchFn(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'xi-api-key': apiKey,
              Accept: 'audio/mpeg',
            },
            body: JSON.stringify({
              text: cleanText,
              model_id: 'eleven_flash_v2_5',
              voice_settings: {
                stability: 0.45,
                similarity_boost: 0.78,
                speed: clamp(rate, 0.7, 1.2),
              },
            }),
            signal,
          });
          if (!res.ok) throw new Error(`ElevenLabs HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'elevenlabs-tts',
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'cartesia-sonic') {
        const apiKey = this.resolveKey('cartesia-sonic');
        if (!apiKey) return fallback('No Cartesia API key saved in Voice settings.');
        const { signal, cleanup } = this.withTimeout(10_000);
        try {
          const res = await this.fetchFn('https://api.cartesia.ai/tts/bytes', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': apiKey,
              'Cartesia-Version': '2025-04-16',
            },
            body: JSON.stringify({
              model_id: 'sonic-2',
              transcript: cleanText,
              voice: { mode: 'id', id: voice },
              output_format: {
                container: 'mp3',
                bit_rate: 128000,
                sample_rate: 44100,
              },
            }),
            signal,
          });
          if (!res.ok) throw new Error(`Cartesia HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'cartesia-sonic',
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      if (provider === 'deepgram-aura') {
        const apiKey = this.resolveKey('deepgram-aura');
        if (!apiKey) return fallback('No Deepgram API key saved in Voice settings.');
        const { signal, cleanup } = this.withTimeout(10_000);
        try {
          const res = await this.fetchFn(
            `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voice)}&encoding=mp3`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Token ${apiKey}`,
              },
              body: JSON.stringify({ text: cleanText }),
              signal,
            },
          );
          if (!res.ok) throw new Error(`Deepgram HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
          const buf = Buffer.from(await res.arrayBuffer());
          return {
            ok: true,
            providerUsed: 'deepgram-aura',
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            voiceId: voice,
            latencyMs: elapsed(),
          };
        } finally {
          cleanup();
        }
      }

      // Default: Microsoft Edge Neural Free Cloud TTS with v2 Sec-MS-GEC + clock-skew retry
      const audio = await this.synthesizeEdgeNeuralWithRetry(cleanText, voice, rate, pitch);
      return {
        ok: true,
        providerUsed: 'edge-neural',
        audioBase64: audio.toString('base64'),
        mimeType: 'audio/mpeg',
        voiceId: voice,
        latencyMs: elapsed(),
      };
    } catch (err) {
      return fallback(
        `${provider} unavailable (${err instanceof Error ? err.message : String(err)}); using OS voice.`,
      );
    }
  }

  private readonly speechLimit = new SpeechLimit();

  /**
   * Picks an engine that can actually run. Chromium's own Web Speech needs Google keys that Electron does
   * not ship, so that old default failed without a word; it now means "auto" as well.
   */
  resolveSttEngine(wanted?: SttProviderId): SttProviderId {
    if (wanted && wanted !== 'auto' && wanted !== 'browser-webspeech') return wanted;
    if (this.vault.getSecret('apiKey:groq-free') || this.vault.getSecret('ttsKey:groq-orpheus')) return 'groq-whisper';
    if (this.vault.getSecret('apiKey:openai-realtime') || this.vault.getSecret('ttsKey:openai-tts')) return 'openai-whisper';
    return 'auto';
  }

  /** On this computer. What it cannot do goes to a service the user has a key for, and then that is said. */
  private async writeHere(chosen: SpeechModelId, engine: SttProviderId, req: Parameters<TTSService['transcribe']>[0]): Promise<SttTranscribeResult> {
    const started = performance.now();
    const model = modelsFor(chosen, req.language).find((id) => this.own?.has(id));
    const samples = model && samplesOf(Buffer.from(req.audioBase64, 'base64'));
    let why = `${SPEECH_MODEL[chosen].name} is not on this computer yet`;
    if (model && !samples) why = 'This sound cannot be read here';
    else if (!model && this.own?.has(chosen)) why = `${SPEECH_MODEL[chosen].name} does not know this language`;
    if (model && samples) {
      try {
        const text = nameAgain(await this.own!.write(model, samples));
        return { ok: true, text, providerUsed: engine, latencyMs: Math.max(1, Math.round(performance.now() - started)) };
      } catch (err) {
        why = err instanceof Error ? err.message.replace(/\.$/, '') : String(err);
      }
    }
    const other = this.resolveSttEngine('auto');
    // Words that only show for a moment are not worth sending anywhere.
    if (req.live || other === 'auto') {
      return { ok: false, text: '', providerUsed: engine, latencyMs: 0, error: `${why}. ${model ? 'Try again, or choose' : 'Download a model for it under Voice, or choose'} another speech engine.` };
    }
    const done = await this.transcribe({ ...req, engine: other });
    return { ...done, instead: `${why}, so ${other === 'groq-whisper' ? 'Groq' : 'OpenAI'} wrote this down.` };
  }

  async transcribe(req: {
    audioBase64: string;
    mimeType: string;
    language?: string;
    engine?: SttProviderId;
    /** Words it can expect, such as a name it does not know. */
    hint?: string;
    /** Only for words that show while somebody still talks: left out when the service needs its room for finished sentences. */
    live?: boolean;
  }): Promise<SttTranscribeResult> {
    const settings = this.store.getSettings();
    const engine = this.resolveSttEngine(req.engine ?? settings.voiceSttEngine);
    const own = ownModel(engine);
    if (own) return this.writeHere(own, engine, req);
    const started = performance.now();
    const elapsed = () => Math.max(1, Math.round(performance.now() - started));

    if (engine === 'auto') {
      return {
        ok: false,
        text: '',
        providerUsed: engine,
        latencyMs: 0,
        error: 'Voice input needs a speech engine. Add a free Groq key in Settings, or pick a local Whisper server.',
      };
    }

    let url = 'https://api.groq.com/openai/v1/audio/transcriptions';
    let model = 'whisper-large-v3-turbo';
    let apiKey: string | undefined;

    if (engine === 'groq-whisper') {
      apiKey = this.vault.getSecret('apiKey:groq-free') || this.vault.getSecret('ttsKey:groq-orpheus');
      if (!apiKey) {
        return {
          ok: false,
          text: '',
          providerUsed: engine,
          latencyMs: 0,
          error: 'No Groq API key saved for Groq Whisper STT.',
        };
      }
    } else if (engine === 'openai-whisper') {
      url = 'https://api.openai.com/v1/audio/transcriptions';
      model = 'whisper-1';
      apiKey = this.vault.getSecret('apiKey:openai-realtime') || this.vault.getSecret('ttsKey:openai-tts');
      if (!apiKey) {
        return {
          ok: false,
          text: '',
          providerUsed: engine,
          latencyMs: 0,
          error: 'No OpenAI API key saved for OpenAI Whisper STT.',
        };
      }
    } else if (engine === 'local-whisper') {
      const base = (settings.voiceLocalSttBaseUrl || 'http://localhost:8000/v1').replace(/\/+$/, '');
      url = `${base}/audio/transcriptions`;
      model = 'whisper-1';
    }

    const limited = engine !== 'local-whisper';
    const full = (retryInMs: number): SttTranscribeResult => ({
      ok: false,
      text: '',
      providerUsed: engine,
      latencyMs: elapsed(),
      retryInMs,
      error: `${engine === 'groq-whisper' ? 'Groq' : 'OpenAI'} takes no more speech for now. Try again in ${inWords(retryInMs)}, or choose another speech engine.`,
    });
    const wait = limited ? this.speechLimit.wait(engine, Boolean(req.live)) : 0;
    if (wait > 0) return full(wait);

    const { signal, cleanup } = this.withTimeout(15_000);
    try {
      const audioBuf = Buffer.from(req.audioBase64, 'base64');
      const ext = req.mimeType.includes('wav') ? 'wav' : req.mimeType.includes('mp4') ? 'mp4' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([audioBuf], { type: req.mimeType || 'audio/webm' }), `speech.${ext}`);
      form.append('model', model);
      if (req.language) {
        form.append('language', req.language.split('-')[0]);
      }
      if (req.hint) form.append('prompt', req.hint);

      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      if (limited) this.speechLimit.asked(engine);
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers,
        body: form,
        signal,
      });
      if (limited && res.status === 429) return full(this.speechLimit.refused(engine, res.headers?.get?.('retry-after'), await res.text()));
      if (!res.ok) {
        throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      }
      const json = (await res.json()) as { text?: string };
      return {
        ok: true,
        text: (json.text || '').trim(),
        providerUsed: engine,
        latencyMs: elapsed(),
      };
    } catch (err) {
      return {
        ok: false,
        text: '',
        providerUsed: engine,
        latencyMs: elapsed(),
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      cleanup();
    }
  }

  private async synthesizeEdgeNeuralWithRetry(
    text: string,
    voice: string,
    rate: number,
    pitch: number,
  ): Promise<Buffer> {
    try {
      return await this.synthesizeEdgeNeural(text, voice, rate, pitch);
    } catch (err) {
      if (err instanceof Error && /403/.test(err.message)) {
        return this.synthesizeEdgeNeural(text, voice, rate, pitch);
      }
      throw err;
    }
  }

  private synthesizeEdgeNeural(
    text: string,
    voice: string,
    rate: number,
    pitch: number,
  ): Promise<Buffer> {
    const connectionId = crypto.randomUUID().replace(/-/g, '');
    const gec = generateSecMsGecV2();
    const url =
      `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
      `?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
      `&ConnectionId=${connectionId}` +
      `&Sec-MS-GEC=${gec}` +
      `&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const ws = new WebSocket(url, {
        headers: {
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${EDGE_CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${EDGE_CHROMIUM_MAJOR_VERSION}.0.0.0`,
          Cookie: `muid=${generateMuid()};`,
        },
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {}
          reject(new Error('Edge Neural TTS timed out'));
        }
      }, 8000);

      ws.on('unexpected-response', (_req, res) => {
        if (res.headers.date) {
          adjustClockSkewFromDateHeader(String(res.headers.date));
        }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Edge Neural HTTP ${res.statusCode}`));
        }
      });

      ws.on('open', () => {
        const timestamp = new Date().toUTCString();
        const configMsg =
          `X-Timestamp:${timestamp}\r\n` +
          `Content-Type:application/json; charset=utf-8\r\n` +
          `Path:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                },
              },
            },
          });
        ws.send(configMsg);

        const requestId = crypto.randomUUID().replace(/-/g, '');
        const ssml =
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
          `<voice name='${escapeXml(voice)}'>` +
          `<prosody pitch='${pitchToEdgeHz(pitch)}' rate='${rateToEdgePercent(rate)}' volume='+0%'>${escapeXml(text)}</prosody>` +
          `</voice></speak>`;
        const ssmlMsg =
          `X-RequestId:${requestId}\r\n` +
          `Content-Type:application/ssml+xml\r\n` +
          `X-Timestamp:${timestamp}\r\n` +
          `Path:ssml\r\n\r\n` +
          ssml;
        ws.send(ssmlMsg);
      });

      ws.on('message', (data, isBinary) => {
        if (isBinary && Buffer.isBuffer(data)) {
          const marker = Buffer.from('Path:audio\r\n');
          const idx = data.indexOf(marker);
          if (idx >= 0) {
            chunks.push(data.subarray(idx + marker.length));
          }
        } else {
          const msg = data.toString('utf8');
          if (msg.includes('Path:turn.end')) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              ws.close();
              if (chunks.length > 0) resolve(Buffer.concat(chunks));
              else reject(new Error('No audio returned'));
            }
          }
        }
      });

      ws.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (chunks.length > 0) resolve(Buffer.concat(chunks));
          else reject(new Error('Edge Neural TTS connection closed'));
        }
      });
    });
  }
}
