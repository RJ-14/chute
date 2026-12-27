/** Talking while Chute speaks: it stops, and hears everything from the first word. */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVoiceInput } from '../../src/renderer/hud/useVoiceInput';
import { useChuteStore } from '../../src/renderer/store/useChuteStore';
import * as player from '../../src/renderer/audio/ttsPlayer';

let level = 0;
/** Milliseconds the microphone takes to open. */
let opens = 0;
const mics: Array<{ live: boolean }> = [];
const initial = useChuteStore.getState();

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  private timer?: ReturnType<typeof setInterval>;
  start(ms: number) {
    this.state = 'recording';
    // Loud pieces are L, quiet ones q.
    this.timer = setInterval(() => this.ondataavailable?.({ data: new Blob([level > 0.02 ? 'L' : 'q']) }), ms);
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
const sent: string[] = [];
const Voice = () => (useVoiceInput(), null);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const speaks = (on: boolean) => act(() => useChuteStore.setState({ isSpeaking: on }));
const setup = async (voiceVadSensitivity = 0.045) => {
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, voiceBargeIn: true, voiceVadSensitivity, voiceChimesEnabled: false, voiceConversationMode: false }, submit: vi.fn(async () => {}) as never }));
  render(<Voice />);
  await speaks(true);
  await pass(600);
};

beforeEach(() => {
  vi.useFakeTimers();
  [level, opens] = [0, 0];
  mics.length = sent.length = 0;
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => {
    if (opens) await new Promise((r) => setTimeout(r, opens));
    const mic = { live: true };
    mics.push(mic);
    return { getTracks: () => [{ stop: () => (mic.live = false) }] };
  } } });
  (window as unknown as { chute: unknown }).chute = {
    setCaption: async () => ({ ok: true }),
    transcribeAudio: async (r: { audioBase64: string }) => (sent.push(atob(r.audioBase64)), { ok: true, text: 'What about tomorrow', providerUsed: 'x', latencyMs: 1 }),
  };
  vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => useChuteStore.setState({ isSpeaking: false }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('talking while Chute speaks', () => {
  it.each([['as it comes', 0.045, 0.05], ['with the slider high, also for a soft voice', 0.1, 0.03]])('stops it %s, and what was said arrives from the start', async (_what, sensitivity, voice) => {
    await setup(sensitivity);
    level = voice;
    await pass(400);
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
    expect(useChuteStore.getState()).toMatchObject({ isSpeaking: false, isListeningVoice: true });
    await pass(600);
    level = 0;
    await pass(2500);
    expect(useChuteStore.getState().submit).toHaveBeenCalledWith('What about tomorrow', { spoken: true });
    // One second of talking: nothing was lost while Chute was deciding.
    expect(sent.at(-1)!.split('L').length - 1).toBeGreaterThanOrEqual(9);
    expect(mics).toEqual([{ live: false }]);
  });

  it('a slider further to the right hears softer voices', async () => {
    await setup(0.02);
    level = 0.03;
    await pass(600);
    expect(player.stopSpeechPlayback).not.toHaveBeenCalled();
  });

  it('does not stop for a click or for its own voice in the room', async () => {
    await setup();
    level = 0.3;
    await pass(100);
    level = 0;
    await pass(500);
    cleanup();
    level = 0.05; // from the loudspeaker, from the first moment
    await setup();
    for (let i = 0; i < 20; i++) {
      level = i % 3 ? 0.05 : 0.01;
      await pass(100);
    }
    expect(player.stopSpeechPlayback).not.toHaveBeenCalled();
  });

  it('closes the microphone also when Chute stopped before it was open', async () => {
    opens = 500;
    useChuteStore.setState(initial, true);
    render(<Voice />);
    await speaks(true);
    await pass(100);
    await speaks(false);
    await pass(1000);
    level = 0.2;
    await pass(1000);
    expect(mics).toEqual([{ live: false }]);
    expect(useChuteStore.getState().isListeningVoice).toBe(false);
  });
});
