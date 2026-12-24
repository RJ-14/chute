import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalStore, DEFAULT_SETTINGS } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { generateSecMsGecV2 } from '../src/main/ai/edgeDrm';
import { pcm16ToWavBuffer, TTSService } from '../src/main/ai/tts';
import { splitIntoSpeechChunks } from '../src/renderer/audio/ttsPlayer';
import { VoiceTtsPanel } from '../src/renderer/components/VoiceTtsPanel';
import { TtsProviderId } from '../src/shared/types';

async function makeTts(fetchImpl: typeof fetch) {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  return { store, vault, tts: new TTSService(store, vault, fetchImpl) };
}

describe('Edge Neural v2 DRM & WAV Helper', () => {
  it('generates a valid v2 Sec-MS-GEC token (<16-HEX>-<64-HEX>)', () => {
    const token = generateSecMsGecV2(1700000000);
    expect(token).toMatch(/^[0-9A-F]{16}-[0-9A-F]{64}$/);
  });

  it('wraps raw PCM16 audio into a valid RIFF WAVE buffer', () => {
    const pcm = Buffer.alloc(4800, 1);
    const wav = pcm16ToWavBuffer(pcm, 24000, 1);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.length).toBe(44 + pcm.length);
  });
});

describe('TTSService (10 Cloud & Local Engines + STT Transcription)', () => {
  it('lists all 10 TTS engines and voices for every engine', async () => {
    const { tts } = await makeTts(vi.fn() as unknown as typeof fetch);
    const providers = tts.listProviders();
    const voices = tts.listVoices();

    const expected: TtsProviderId[] = [
      'edge-neural',
      'groq-orpheus',
      'gemini-tts',
      'openai-tts',
      'elevenlabs-tts',
      'cartesia-sonic',
      'deepgram-aura',
      'local-kokoro',
      'local-piper',
      'system-natural',
    ];
    for (const id of expected) {
      expect(providers.find((p) => p.id === id)).toBeDefined();
      expect(voices.some((v) => v.provider === id)).toBe(true);
    }
  });

  it('synthesizes via Groq Orpheus reusing Groq AI key and Gemini TTS wrapping PCM to WAV', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.groq.com/openai/v1/audio/speech')) {
        return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/L16;rate=24000',
                        data: Buffer.alloc(100, 2).toString('base64'),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('unexpected', { status: 404 });
    });

    const { vault, tts } = await makeTts(mockFetch as unknown as typeof fetch);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    vault.setSecret('apiKey:gemini-live', 'gem-test');

    const groqRes = await tts.synthesize({ text: 'Hello from Orpheus', provider: 'groq-orpheus', voice: 'autumn' });
    expect(groqRes.ok).toBe(true);
    expect(groqRes.providerUsed).toBe('groq-orpheus');
    expect(groqRes.mimeType).toBe('audio/wav');

    const geminiRes = await tts.synthesize({ text: 'Hello from Gemini', provider: 'gemini-tts', voice: 'Aoede' });
    expect(geminiRes.ok).toBe(true);
    expect(geminiRes.providerUsed).toBe('gemini-tts');
    expect(geminiRes.mimeType).toBe('audio/wav');
    const wavBytes = Buffer.from(geminiRes.audioBase64!, 'base64');
    expect(wavBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
  });

  it('synthesizes via ElevenLabs, Cartesia Sonic, Deepgram Aura, and Piper fallback', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.elevenlabs.io')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      if (url.includes('api.cartesia.ai')) return new Response(new Uint8Array([4, 5, 6]), { status: 200 });
      if (url.includes('api.deepgram.com')) return new Response(new Uint8Array([7, 8, 9]), { status: 200 });
      if (url.endsWith('/v1/audio/speech')) return new Response('not found', { status: 404 });
      if (url.endsWith('/')) {
        return new Response(new Uint8Array([10, 11, 12]), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        });
      }
      return new Response('nope', { status: 500 });
    });

    const { tts } = await makeTts(mockFetch as unknown as typeof fetch);
    tts.setApiKey('elevenlabs-tts', 'el-key');
    tts.setApiKey('cartesia-sonic', 'ct-key');
    tts.setApiKey('deepgram-aura', 'dg-key');

    const el = await tts.synthesize({ text: 'Hi', provider: 'elevenlabs-tts' });
    expect(el.providerUsed).toBe('elevenlabs-tts');
    expect(el.audioBase64).toBeTruthy();

    const ct = await tts.synthesize({ text: 'Hi', provider: 'cartesia-sonic' });
    expect(ct.providerUsed).toBe('cartesia-sonic');

    const dg = await tts.synthesize({ text: 'Hi', provider: 'deepgram-aura' });
    expect(dg.providerUsed).toBe('deepgram-aura');

    const piper = await tts.synthesize({ text: 'Hi', provider: 'local-piper' });
    expect(piper.providerUsed).toBe('local-piper');
    expect(piper.mimeType).toBe('audio/wav');
  });

  it('transcribes audio clips via Groq Whisper STT', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('api.groq.com/openai/v1/audio/transcriptions');
      return new Response(JSON.stringify({ text: 'Open Chrome analytics' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const { vault, tts } = await makeTts(mockFetch as unknown as typeof fetch);
    vault.setSecret('apiKey:groq-free', 'gsk-test');

    const res = await tts.transcribe({
      audioBase64: Buffer.from('fake-audio').toString('base64'),
      mimeType: 'audio/webm',
      language: 'en-US',
      engine: 'groq-whisper',
    });
    expect(res.ok).toBe(true);
    expect(res.text).toBe('Open Chrome analytics');
    expect(res.providerUsed).toBe('groq-whisper');
  });
});

describe('Sentence Chunking, VoiceTtsPanel UI & UTF-8 Hygiene', () => {
  it('splits long text into natural sentence chunks', () => {
    const text =
      'First sentence is clear and concise. Second sentence provides a helpful metric of 1,420 visits this week! Third sentence wraps up the summary neatly for natural spoken turn-taking and smooth audio streaming across engines. Fourth sentence finishes the thought.';
    const chunks = splitIntoSpeechChunks(text, 120);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.join(' ')).toBe(text);
  });

  it('switches engines, shows Piper URL / ElevenLabs key box, and displays fallback notices', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <VoiceTtsPanel
        settings={{ ...DEFAULT_SETTINGS, ttsProvider: 'local-piper', ttsVoice: 'en_US-lessac-medium' }}
        voices={[
          { id: 'en_US-lessac-medium', name: 'Lessac', locale: 'en-US', provider: 'local-piper', style: 'Fast CPU', isFree: true },
          { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Warm', isFree: false },
        ]}
        lastNotice={{ ok: false, text: 'Fell back to OS voice: Piper offline' }}
        onUpdateSettings={onUpdate}
        onTestVoice={async () => {}}
      />,
    );

    expect(screen.getByLabelText('Piper Base URL')).toBeInTheDocument();
    expect(screen.getByText(/Fell back to OS voice/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('TTS Engine'), { target: { value: 'elevenlabs-tts' } });
    expect(onUpdate).toHaveBeenCalledWith({
      ttsProvider: 'elevenlabs-tts',
      ttsVoice: 'EXAVITQu4vr4xnSDxMaL',
    });

    rerender(
      <VoiceTtsPanel
        settings={{ ...DEFAULT_SETTINGS, ttsProvider: 'elevenlabs-tts', ttsVoice: 'EXAVITQu4vr4xnSDxMaL' }}
        voices={[
          { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', locale: 'Multi', provider: 'elevenlabs-tts', style: 'Warm', isFree: false },
        ]}
        onUpdateSettings={onUpdate}
        onTestVoice={async () => {}}
      />,
    );
    expect(screen.getByPlaceholderText(/Paste TTS API key/i)).toBeInTheDocument();
    expect(screen.getByText(/Interrupt by talking/)).toBeInTheDocument();
    expect(screen.getByText(/Keep the conversation going/)).toBeInTheDocument();
  });

  it('keeps media-src CSP in index.html and has zero UTF-8 mojibake in src/', () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    expect(html).toContain("media-src 'self' data: blob:;");

    const mojibake = /(?:â€|â†|Ã[\x80-\xbf]|Â[\x80-\xbf]|ðŸ|âœ|âš|ï¸|\ufffd)/;
    const walk = (dir: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (/\.(ts|tsx|css|html)$/.test(ent.name)) {
          const content = fs.readFileSync(full, 'utf8');
          expect(mojibake.test(content), `Mojibake found in ${full}`).toBe(false);
        }
      }
    };
    walk(path.resolve('src'));
  });
});
