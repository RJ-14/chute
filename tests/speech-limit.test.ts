// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { inWords, SpeechLimit, waitIn } from '../src/main/ai/speechLimit';
import { TTSService } from '../src/main/ai/tts';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';

describe('how long a full speech engine asks to wait', () => {
  it.each([
    ['7', '', 7000], ['0.4', '', 400], [null, 'Rate limit reached. Please try again in 7.66s. Visit', 7660], [null, 'Please try again in 1m2.5s.', 62_500],
    [null, 'Please try again in 340ms', 340], [null, 'try again in 2h3m0s', 7_380_000], [null, 'Too many requests', undefined],
  ])('%s %s', (header, text, ms) => expect(waitIn(header, text)).toBe(ms));

  it('says it in words', () => expect([7660, 61_000, 720_000, 7_380_000].map(inWords)).toEqual(['8 seconds', '61 seconds', '12 minutes', '3 hours']));
});

it('keeps room for finished sentences', () => {
  let now = 0;
  const limit = new SpeechLimit(() => now);
  for (let i = 0; i < 10; i++, now += 1000) {
    expect(limit.wait('groq', true)).toBe(0);
    limit.asked('groq');
  }
  expect(limit.wait('groq', true)).toBe(50_000);
  expect(limit.wait('groq', false)).toBe(0);
  expect(limit.wait('openai', true)).toBe(0);
  now += 50_000;
  expect(limit.wait('groq', true)).toBe(0);
});

it('says how long it is full, asks nothing in the meantime, and goes on after it', async () => {
  vi.useFakeTimers();
  try {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'k');
    let full = true;
    const fetchFn = vi.fn(async () => (full ? new Response('Rate limit reached. Please try again in 6s.', { status: 429 }) : new Response('{"text":"Hello"}')));
    const tts = new TTSService(store, vault, fetchFn as unknown as typeof fetch);
    const ask = () => tts.transcribe({ audioBase64: 'aaaa', mimeType: 'audio/webm', engine: 'groq-whisper' });
    expect(await ask()).toMatchObject({ ok: false, retryInMs: 6000, error: expect.stringMatching(/Groq takes no more speech for now. Try again in 6 seconds/) });
    full = false;
    expect(await ask()).toMatchObject({ ok: false });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6001);
    expect(await ask()).toMatchObject({ ok: true, text: 'Hello' });
  } finally {
    vi.useRealTimers();
  }
});
