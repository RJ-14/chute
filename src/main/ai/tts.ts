import crypto from 'node:crypto';
import WebSocket from 'ws';
import { TtsProviderId, TtsSynthesizeResult, TtsVoiceOption } from '../../shared/types';
import { LocalStore } from '../db/store';
import { SecretVault } from '../security/vault';

export const TTS_VOICES: TtsVoiceOption[] = [
  // Free Cloud Neural (Microsoft Edge Neural Voices)
  {
    id: 'en-US-AvaMultilingualNeural',
    name: 'Ava (Warm Multilingual)',
    locale: 'en-US / Multi',
    provider: 'edge-neural',
    style: 'Warm, expressive & natural',
    isFree: true,
  },
  {
    id: 'en-US-AndrewMultilingualNeural',
    name: 'Andrew (Calm Multilingual)',
    locale: 'en-US / Multi',
    provider: 'edge-neural',
    style: 'Calm, conversational & clear',
    isFree: true,
  },
  {
    id: 'en-GB-SoniaNeural',
    name: 'Sonia (British Neural)',
    locale: 'en-GB',
    provider: 'edge-neural',
    style: 'Crisp, poised British',
    isFree: true,
  },
  {
    id: 'nl-NL-FennaNeural',
    name: 'Fenna (Dutch Neural)',
    locale: 'nl-NL',
    provider: 'edge-neural',
    style: 'Natural Dutch female',
    isFree: true,
  },
  {
    id: 'nl-NL-MaartenNeural',
    name: 'Maarten (Dutch Neural)',
    locale: 'nl-NL',
    provider: 'edge-neural',
    style: 'Warm Dutch male',
    isFree: true,
  },

  // Free Local Neural (Kokoro-FastAPI / Piper OpenAI-compatible)
  {
    id: 'af_heart',
    name: 'Heart (Kokoro Local)',
    locale: 'en-US',
    provider: 'local-kokoro',
    style: 'Lifelike local neural (Kokoro)',
    isFree: true,
  },
  {
    id: 'af_bella',
    name: 'Bella (Kokoro Local)',
    locale: 'en-US',
    provider: 'local-kokoro',
    style: 'Soft, pleasant local neural',
    isFree: true,
  },
  {
    id: 'am_michael',
    name: 'Michael (Kokoro Local)',
    locale: 'en-US',
    provider: 'local-kokoro',
    style: 'Deep, smooth local neural',
    isFree: true,
  },

  // Free Built-In OS Natural Voice (Zero-dependency offline)
  {
    id: 'auto-natural',
    name: 'System Natural Voice (Offline)',
    locale: 'Auto',
    provider: 'system-natural',
    style: 'Best built-in OS natural voice',
    isFree: true,
  },

  // OpenAI TTS (BYOK)
  {
    id: 'nova',
    name: 'Nova (OpenAI TTS)',
    locale: 'Multi',
    provider: 'openai-tts',
    style: 'Bright, natural & upbeat',
    isFree: false,
  },
  {
    id: 'shimmer',
    name: 'Shimmer (OpenAI TTS)',
    locale: 'Multi',
    provider: 'openai-tts',
    style: 'Warm & gentle',
    isFree: false,
  },
  {
    id: 'onyx',
    name: 'Onyx (OpenAI TTS)',
    locale: 'Multi',
    provider: 'openai-tts',
    style: 'Deep, studio-grade',
    isFree: false,
  },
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

export class TTSService {
  constructor(
    private store: LocalStore,
    private vault: SecretVault,
    private fetchFn: typeof fetch = globalThis.fetch,
  ) {}

  listVoices(): TtsVoiceOption[] {
    return TTS_VOICES;
  }

  async synthesize(req: {
    text: string;
    provider?: TtsProviderId;
    voice?: string;
    rate?: number;
  }): Promise<TtsSynthesizeResult> {
    const cleanText = req.text.trim().slice(0, 1200);
    if (!cleanText) {
      return { ok: false, providerUsed: 'system-natural', error: 'Empty text' };
    }

    const settings = this.store.getSettings();
    const provider: TtsProviderId = req.provider ?? settings.ttsProvider ?? 'edge-neural';
    const voice = req.voice ?? settings.ttsVoice ?? 'en-US-AvaMultilingualNeural';
    const rate = req.rate ?? settings.ttsRate ?? 1.05;

    if (provider === 'system-natural') {
      return {
        ok: true,
        providerUsed: 'system-natural',
        fallbackToSystem: true,
        voiceId: voice,
      };
    }

    if (provider === 'local-kokoro') {
      try {
        const base = (settings.ttsLocalBaseUrl || 'http://localhost:8880/v1').replace(/\/+$/, '');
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
        });
        if (!res.ok) throw new Error(`Local TTS HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          ok: true,
          providerUsed: 'local-kokoro',
          audioBase64: buf.toString('base64'),
          mimeType: 'audio/mpeg',
          voiceId: voice,
        };
      } catch (err) {
        return {
          ok: true,
          providerUsed: 'system-natural',
          fallbackToSystem: true,
          voiceId: 'auto-natural',
          error: `Local TTS unavailable (${err instanceof Error ? err.message : String(err)}); using System Natural voice.`,
        };
      }
    }

    if (provider === 'openai-tts') {
      const apiKey = this.vault.getSecret('apiKey:openai-realtime');
      if (!apiKey) {
        return {
          ok: true,
          providerUsed: 'system-natural',
          fallbackToSystem: true,
          voiceId: 'auto-natural',
          error: 'No OpenAI API key configured; using System Natural voice.',
        };
      }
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
            response_format: 'mp3',
          }),
        });
        if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          ok: true,
          providerUsed: 'openai-tts',
          audioBase64: buf.toString('base64'),
          mimeType: 'audio/mpeg',
          voiceId: voice,
        };
      } catch (err) {
        return {
          ok: true,
          providerUsed: 'system-natural',
          fallbackToSystem: true,
          voiceId: 'auto-natural',
          error: `OpenAI TTS failed (${err instanceof Error ? err.message : String(err)}); using System Natural voice.`,
        };
      }
    }

    // Default: Edge Neural Free Cloud TTS over WebSocket with graceful fallback
    try {
      const audio = await this.synthesizeEdgeNeural(cleanText, voice, rate);
      return {
        ok: true,
        providerUsed: 'edge-neural',
        audioBase64: audio.toString('base64'),
        mimeType: 'audio/mpeg',
        voiceId: voice,
      };
    } catch (err) {
      return {
        ok: true,
        providerUsed: 'system-natural',
        fallbackToSystem: true,
        voiceId: 'auto-natural',
        error: `Edge Neural offline (${err instanceof Error ? err.message : String(err)}); using System Natural voice.`,
      };
    }
  }

  private synthesizeEdgeNeural(text: string, voice: string, rate: number): Promise<Buffer> {
    const trustedClientToken = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
    const connectionId = crypto.randomUUID().replace(/-/g, '');
    const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${trustedClientToken}&ConnectionId=${connectionId}`;

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const ws = new WebSocket(url, {
        headers: {
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
        },
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error('Edge Neural TTS timed out'));
        }
      }, 6500);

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
          `<prosody pitch='+0Hz' rate='${rateToEdgePercent(rate)}' volume='+0%'>${escapeXml(text)}</prosody>` +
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
