import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanTranscript, isOwnVoice, isStopPhrase } from '../../src/shared/speech';
import { MIC_DEFAULTS } from '../../src/shared/micFilters';
import { AudioClipRecorder } from '../../src/renderer/audio/voicePipeline';
import { VoiceTranscript } from '../../src/renderer/components/VoiceTranscript';
import { AskLater } from '../../src/renderer/hud/AskLater';
import { useChuteStore } from '../../src/renderer/store/useChuteStore';
import { TTSService } from '../../src/main/ai/tts';
import { LocalStore } from '../../src/main/db/store';
import { SecretVault } from '../../src/main/security/vault';

/** Loudness the fake microphone reports; tests raise it to "speak". */
let level = 0;

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  private timer?: ReturnType<typeof setInterval>;
  start(ms: number) {
    this.state = 'recording';
    this.timer = setInterval(() => this.ondataavailable?.({ data: new Blob(['a'.repeat(10)]) }), ms);
  }
  stop() {
    clearInterval(this.timer);
    this.state = 'inactive';
    this.onstop?.();
  }
}
class FakeAudioContext {
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(level) });
  createMediaStreamSource = () => ({ connect: () => {} });
  close = async () => {};
}

const transcribe = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  level = 0;
  transcribe.mockReset();
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }) } });
  (window as unknown as { chute: unknown }).chute = { transcribeAudio: transcribe };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as unknown as { chute?: unknown }).chute;
});

const ok = (text: string) => ({ ok: true, text, providerUsed: 'groq-whisper', latencyMs: 1 });

describe('Live transcription', () => {
  it('shows words while the user is still talking and reuses the last text as the result', async () => {
    transcribe.mockResolvedValueOnce(ok('Open')).mockResolvedValue(ok('Open my calendar'));
    const partials: string[] = [];
    const pending = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'auto', silenceMs: 1000, onPartial: (t) => partials.push(t) });
    await vi.advanceTimersByTimeAsync(50);
    level = 0.2;
    await vi.advanceTimersByTimeAsync(2600);
    expect(partials).toContain('Open');
    level = 0;
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toEqual({ outcome: 'spoken', text: 'Open my calendar' });
    // The pause before the end already produced the final text: no extra request.
    expect(transcribe.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('does not ask again for every breath, and only one request of a sentence is not for live words', async () => {
    transcribe.mockResolvedValue(ok('Look for the best watering can and put it in the basket'));
    const pending = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'groq-whisper', silenceMs: 1300 });
    // Ten seconds of talking, with a short breath after every second.
    for (let i = 0; i < 10; i++) {
      level = 0.2;
      await vi.advanceTimersByTimeAsync(1000);
      level = 0;
      await vi.advanceTimersByTimeAsync(400);
    }
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toMatchObject({ outcome: 'spoken' });
    expect(transcribe.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('keeps the sentence when the engine is full for a moment, and says that it waits', async () => {
    const full = { ok: false, text: '', providerUsed: 'groq-whisper', latencyMs: 1, error: 'full', retryInMs: 6000 };
    transcribe.mockImplementation(async (r: { live?: boolean }) => (r.live || transcribe.mock.calls.filter(([q]) => !q.live).length === 1 ? full : ok('Open my calendar')));
    const waits: number[] = [];
    const pending = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'groq-whisper', silenceMs: 1000, onWait: (ms) => waits.push(ms) });
    level = 0.2;
    await vi.advanceTimersByTimeAsync(2000);
    level = 0;
    await vi.advanceTimersByTimeAsync(8500);
    expect(await pending).toEqual({ outcome: 'spoken', text: 'Open my calendar' });
    expect(waits).toEqual([6000]);
  });

  it('does not wait for an engine that is full for the rest of the day', async () => {
    transcribe.mockResolvedValue({ ok: false, text: '', providerUsed: 'groq-whisper', latencyMs: 1, error: 'Try again in 3 hours', retryInMs: 3 * 3_600_000 });
    const pending = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'groq-whisper', silenceMs: 1000 });
    level = 0.2;
    await vi.advanceTimersByTimeAsync(2000);
    level = 0;
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toEqual({ outcome: 'failed', text: '', error: 'Try again in 3 hours' });
  });

  it('goes by whether somebody speaks, not by how loud it is', async () => {
    let sensed: (turn: string, speaking: boolean | undefined) => void = () => {};
    let turn = '';
    vi.stubGlobal('AudioContext', class extends FakeAudioContext { audioWorklet = { addModule: async () => {} }; destination = {}; state = 'running'; });
    vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; connect() {} });
    Object.assign(window.chute!, {
      listening: async (r: { do: string; turn: string }) => (r.do === 'sense' ? ((turn = r.turn), true) : {}),
      onSensed: (fn: typeof sensed) => ((sensed = fn), () => {}),
      hearSense: () => {},
    });
    transcribe.mockResolvedValue(ok('Open my calendar'));
    // Ten seconds of a loud fan: nobody spoke.
    const fan = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'auto' });
    await vi.advanceTimersByTimeAsync(20);
    sensed(turn, false);
    level = 0.3;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await fan).toEqual({ outcome: 'silent', text: '' });
    expect(transcribe).not.toHaveBeenCalled();
    // The same fan, with somebody talking in it, who is done after two seconds.
    const said = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'auto', silenceMs: 1000 });
    await vi.advanceTimersByTimeAsync(20);
    sensed(turn, true);
    await vi.advanceTimersByTimeAsync(2000);
    sensed(turn, false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await said).toEqual({ outcome: 'spoken', text: 'Open my calendar' });
  });

  it('sends nothing when nobody spoke, or only a click was heard', async () => {
    const pending = new AudioClipRecorder().recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'auto' });
    await vi.advanceTimersByTimeAsync(100);
    level = 0.3;
    await vi.advanceTimersByTimeAsync(100);
    level = 0;
    await vi.advanceTimersByTimeAsync(9000);
    expect(await pending).toEqual({ outcome: 'silent', text: '' });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('throws the recording away when cancelled', async () => {
    transcribe.mockResolvedValue(ok('delete everything'));
    const rec = new AudioClipRecorder();
    const pending = rec.recordAndTranscribe({ mic: MIC_DEFAULTS, engine: 'auto' });
    level = 0.2;
    await vi.advanceTimersByTimeAsync(1500);
    rec.cancel();
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ outcome: 'cancelled', text: '' });
  });

  it('reports a missing speech engine instead of failing silently', async () => {
    vi.useRealTimers();
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    const tts = new TTSService(store, vault);
    const none = await tts.transcribe({ audioBase64: '', mimeType: 'audio/webm', engine: 'browser-webspeech' });
    expect(none.error).toMatch(/Add a free Groq key/);
    vault.setSecret('apiKey:groq-free', 'k');
    expect(tts.resolveSttEngine('auto')).toBe('groq-whisper');
    expect(tts.resolveSttEngine('local-whisper')).toBe('local-whisper');
  });

  it('drops what Whisper invents from noise and keeps real speech', () => {
    for (const noise of ['Thank you.', 'Thanks for watching!', ' you ', '[Music]', '...', 'Bedankt voor het kijken!']) expect(cleanTranscript(noise), noise).toBe('');
    expect(cleanTranscript(' Open  my calendar. ')).toBe('Open my calendar.');
    expect(cleanTranscript('Thank you mail to Anna')).toBe('Thank you mail to Anna');
  });

  it('knows when "stop" is a command and when it is part of one', () => {
    for (const s of ['Stop!', 'please stop', 'cancel that', 'Stop maar.', 'never mind']) expect(isStopPhrase(s), s).toBe(true);
    for (const s of ['stop the music in Spotify', 'cancel my 3pm meeting']) expect(isStopPhrase(s), s).toBe(false);
  });

  it('renders the words, the final text and errors in the HUD', () => {
    vi.useRealTimers();
    render(<VoiceTranscript />);
    act(() => useChuteStore.setState({ isListeningVoice: true, voiceTranscript: { text: '', final: false } }));
    expect(screen.getByTestId('voice-transcript')).toHaveTextContent('Listening...');
    act(() => useChuteStore.getState().setVoice({ voiceTranscript: { text: 'open my cal', final: false } }));
    expect(screen.getByTestId('voice-transcript')).toHaveTextContent('open my cal');
    act(() => useChuteStore.setState({ isListeningVoice: false, voiceTranscript: null, voiceNotice: 'No microphone found.' }));
    expect(screen.getByRole('alert')).toHaveTextContent('No microphone found.');
    act(() => useChuteStore.setState({ voiceNotice: null }));
  });

  it('asks for the macOS permission that is missing', async () => {
    vi.useRealTimers();
    (window as unknown as { chute: unknown }).chute = { getPermissions: async () => ({ required: true, accessibility: false, screen: true }) };
    render(<AskLater what="access" />);
    expect(await screen.findByRole('button', { name: 'Accessibility' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Screen Recording' })).not.toBeInTheDocument());
  });
});

describe('its own words', () => {
  const said = 'You have three meetings today. The first one, with Noor, starts at ten. Do you want me to move it to Tuesday?';
  it.each(['The first one with Noor starts at ten', 'meetings today the first one with more starts', 'Three meetings today.', 'Tuesday'])('knows "%s"', (heard) => expect(isOwnVoice(heard, said)).toBe(true));
  it.each(['', 'Stop', 'Yes, move it to Wednesday please', 'What about the one with Anna?', 'No, cancel the first meeting', 'to today one'])('"%s" is from a person', (heard) => expect(isOwnVoice(heard, said)).toBe(false));
});

describe('holding the voice', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('pauses, goes on a moment earlier, and lets new speech wait', async () => {
    vi.useRealTimers();
    const made: Array<{ currentTime: number; playing: boolean; onended?: () => void }> = [];
    vi.stubGlobal('Audio', class {
      currentTime = 0; playing = false; volume = 1; src = ''; onended?: () => void;
      constructor() { made.push(this); }
      play() { this.playing = true; return Promise.resolve(); }
      pause() { this.playing = false; }
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    (window as unknown as { chute: unknown }).chute = { synthesizeSpeech: async () => ({ ok: true, audioBase64: btoa('x'), mimeType: 'audio/mpeg', providerUsed: 'edge-neural' }) };
    const { holdSpeech, isSpeaking, playSpeech, releaseSpeech, speechText, stopSpeechPlayback } = await import('../../src/renderer/audio/ttsPlayer');
    const first = playSpeech('The first answer.');
    await vi.waitFor(() => expect(made[0]?.playing).toBe(true));
    made[0].currentTime = 2;
    holdSpeech();
    expect([made[0].playing, isSpeaking(), speechText()]).toEqual([false, true, 'The first answer.']);
    releaseSpeech();
    expect([made[0].playing, made[0].currentTime]).toEqual([true, 1.6]);

    holdSpeech();
    const second = playSpeech('The second answer.');
    await new Promise((r) => setTimeout(r, 30));
    expect(made).toHaveLength(1);
    releaseSpeech();
    await vi.waitFor(() => expect(made[1]?.playing).toBe(true));

    holdSpeech();
    const third = playSpeech('Not needed any more.');
    await new Promise((r) => setTimeout(r, 30));
    stopSpeechPlayback();
    releaseSpeech();
    expect((await third).interrupted).toBe(true);
    expect(made).toHaveLength(2);
    delete (window as unknown as { chute?: unknown }).chute;
    void first; void second;
  });
});
