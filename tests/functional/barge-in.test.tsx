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
/** What the speech engine makes of it. */
let words = 'What about tomorrow';
/** How loud Chute's own voice leaves the loudspeaker. */
let playing: number | undefined = 0;
const HOLD = { held: false };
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
  [level, opens, playing, words] = [0, 0, 0, 'What about tomorrow'];
  HOLD.held = false;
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
    transcribeAudio: async (r: { audioBase64: string }) => (sent.push(atob(r.audioBase64)), { ok: true, text: words, providerUsed: 'x', latencyMs: 1 }),
  };
  vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => useChuteStore.setState({ isSpeaking: false }));
  vi.spyOn(player, 'holdSpeech').mockImplementation(() => void (HOLD.held = true));
  vi.spyOn(player, 'releaseSpeech').mockImplementation(() => void (HOLD.held = false));
  vi.spyOn(player, 'playingLevel').mockImplementation(() => (HOLD.held ? 0 : playing));
  vi.spyOn(player, 'speechText').mockReturnValue('Tomorrow it is sunny in Utrecht, with a light wind from the west.');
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
    expect(HOLD.held).toBe(true);
    expect(useChuteStore.getState()).toMatchObject({ isListeningVoice: true });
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

describe('its own voice in the room', () => {
  /** Speech from the loudspeaker as the microphone gets it: louder and softer all the time, a little later. */
  const talk = async (looks: number, echo: number, extra: (i: number) => number = () => 0) => {
    const said = Array.from({ length: looks + 4 }, (_, i) => 0.02 + 0.13 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.23)));
    for (let i = 0; i < looks; i++) {
      playing = said[i];
      level = (HOLD.held ? 0 : (said[i - 3] ?? 0) * echo) + extra(i);
      await pass(50);
    }
    playing = level = 0;
  };

  it.each([['soft', 0.2], ['loud', 0.6], ['louder than a person', 1.5]])('%s: it goes on speaking, also when the first words were quiet', async (_how, echo) => {
    await setup(0.065);
    await talk(200, echo);
    expect(HOLD.held).toBe(false);
    expect(player.stopSpeechPlayback).not.toHaveBeenCalled();
    expect(useChuteStore.getState().submit).not.toHaveBeenCalled();
  });

  it('still hears a person through it', async () => {
    await setup(0.065);
    await talk(60, 0.2);
    await talk(12, 0.2, () => 0.12);
    expect(HOLD.held).toBe(true);
    level = 0;
    await pass(2500);
    expect(useChuteStore.getState().submit).toHaveBeenCalledWith('What about tomorrow', { spoken: true });
  });

  it('pauses when in doubt, and goes on when the words were its own', async () => {
    await setup(0.065);
    await talk(40, 0.1);
    words = 'sunny in Utrecht with a light';
    // Somebody turned up the volume.
    for (let i = 0; i < 20 && !HOLD.held; i++) {
      [playing, level] = [0.1, 0.09];
      await pass(50);
    }
    expect(HOLD.held).toBe(true);
    level = 0;
    await pass(1500);
    expect(HOLD.held).toBe(false);
    expect(useChuteStore.getState()).toMatchObject({ isSpeaking: true, isListeningVoice: false, voiceTranscript: null });
    expect(useChuteStore.getState().submit).not.toHaveBeenCalled();
    // And it has learned from it.
    for (let i = 0; i < 40; i++) {
      [playing, level] = [0.1, 0.09];
      await pass(50);
    }
    expect(HOLD.held).toBe(false);
  });

  it('goes on when nobody said anything', async () => {
    await setup();
    words = '';
    level = 0.1;
    await pass(300);
    level = 0;
    await pass(1500);
    expect(HOLD.held).toBe(false);
    expect(useChuteStore.getState().isSpeaking).toBe(true);
  });

  it('is not left silent when the speech engine breaks', async () => {
    await setup();
    window.chute!.transcribeAudio = async () => Promise.reject(new Error('gone'));
    level = 0.1;
    await pass(300);
    level = 0;
    await pass(2000);
    expect(HOLD.held).toBe(false);
    expect(useChuteStore.getState()).toMatchObject({ isListeningVoice: false, voiceNotice: 'gone' });
  });

  it('one short word is enough for a person, and work goes on until it is "stop"', async () => {
    const interrupt = vi.fn(async () => {});
    await setup();
    useChuteStore.setState({ status: 'acting', interrupt: interrupt as never });
    words = 'Stop';
    level = 0.1;
    await pass(350);
    expect(interrupt).not.toHaveBeenCalled();
    level = 0;
    await pass(1500);
    expect(interrupt).toHaveBeenCalled();
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
  });

  it('somebody who goes on talking is a person, even with the same words', async () => {
    await setup();
    words = 'Sunny in Utrecht';
    level = 0.1;
    await pass(1300);
    level = 0;
    await pass(2500);
    expect(useChuteStore.getState().submit).toHaveBeenCalledWith('Sunny in Utrecht', { spoken: true });
  });
});

describe('with the detector that knows speech from noise', () => {
  let sensed: (speaking: boolean | undefined) => void = () => {};
  const setupSense = async () => {
    let turn = '';
    let tell: (turn: string, speaking: boolean | undefined) => void = () => {};
    vi.stubGlobal('AudioContext', class extends FakeAudioContext { audioWorklet = { addModule: async () => {} }; destination = {}; state = 'running'; });
    vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; connect() {} });
    Object.assign(window.chute!, {
      listening: async (r: { do: string; turn: string }) => (r.do === 'sense' ? ((turn = r.turn), true) : undefined),
      onSensed: (fn: typeof tell) => ((tell = fn), () => {}),
      hearSense: () => {},
    });
    sensed = (speaking) => tell(turn, speaking);
    // Chute speaks, and a little of that comes back into the microphone.
    [playing, level] = [0.1, 0.005];
    await setup();
    sensed(false);
    await pass(1000);
  };

  it('hears a person although the detector is a moment later, from the first sound', async () => {
    await setupSense();
    level = 0.08;
    await pass(300);
    expect(HOLD.held).toBe(false);
    sensed(true);
    await pass(100);
    expect(HOLD.held).toBe(true);
    await pass(600);
    level = 0;
    sensed(false);
    await pass(2500);
    expect(useChuteStore.getState().submit).toHaveBeenCalledWith('What about tomorrow', { spoken: true });
    expect(sent.at(-1)!.split('L').length - 1).toBeGreaterThanOrEqual(8);
  });

  it('hears one short word that is over when the detector knows it', async () => {
    await setupSense();
    level = 0.08;
    await pass(300);
    level = 0.005;
    await pass(50);
    sensed(true);
    await pass(50);
    expect(HOLD.held).toBe(true);
  });

  it('talks on through noise, and hears a person after it', async () => {
    await setupSense();
    level = 0.08;
    await pass(10_000);
    expect(HOLD.held).toBe(false);
    level = 0.005;
    await pass(1000);
    level = 0.08;
    await pass(200);
    sensed(true);
    await pass(100);
    expect(HOLD.held).toBe(true);
  });
});
