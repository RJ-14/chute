/** "Hey Chute", from the open microphone to the command. Only the model is made up: the test says when it hears the words. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as player from '../../src/renderer/audio/ttsPlayer';
import { WakeWordSetting } from '../../src/renderer/components/WakeWordSetting';
import { closeFollowing } from '../../src/renderer/hud/following';
import { HudApp } from '../../src/renderer/hud/HudApp';
import { useVoiceInput } from '../../src/renderer/hud/useVoiceInput';
import { useChuteStore } from '../../src/renderer/store/useChuteStore';

const { taps } = vi.hoisted(() => ({ taps: [] as Array<(a: Float32Array, b: Float32Array) => void> }));
vi.mock('../../src/renderer/audio/tap', () => ({
  TAP_RATE: 16_000,
  tap: async (_a: unknown, _b: unknown, hear: (typeof taps)[number]) => (taps.push(hear), () => void taps.splice(taps.indexOf(hear), 1)),
}));

/** What is heard now; every 50 ms of sound carries this number, so the test can see what arrives. */
let now = 0;
const loud = () => (now ? 0.2 : 0);
class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  onstop?: () => void;
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.onstop?.(); }
}
class FakeAudioContext {
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(loud()) });
  createMediaStreamSource = () => ({ connect: () => {} });
  close = async () => {};
}

const PHRASE = { say: 'Hey Chute', names: ['chute', 'shoot'], threshold: 0.5 };
const initial = useChuteStore.getState();
const store = () => useChuteStore.getState();
let mics: Array<{ live: boolean; device?: string; ended?: () => void }> = [];
let devices: Array<Partial<MediaDeviceInfo>> = [];
let changed: Array<() => void> = [];
let sent: Array<{ numbers: number[]; seconds: number }> = [];
let words = '';
let may = true;
let denied = false;
let waits = false;
let wake = () => {};
let shown: boolean[] = [];
let heardByWake = 0;
let submit: ReturnType<typeof vi.fn>;
let voice: ReturnType<typeof useVoiceInput>;
let clock: ReturnType<typeof setInterval>;
const Voice = () => ((voice = useVoiceInput()), null);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const say = async (n: number, ms: number) => {
  now = n;
  await pass(ms);
  now = 0;
};
/** The words, and the moment the model needs to be sure. */
const heyChute = async () => {
  await say(1, 700);
  await pass(150);
  act(() => wake());
};

async function setup(settings: object = {}) {
  useChuteStore.setState(initial, true);
  submit = vi.fn(async () => {});
  useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeWord: true, voiceChimesEnabled: false, ...settings }, wake: { phrase: PHRASE, away: false }, submit: submit as never, setHudLevel: vi.fn(async () => {}) as never }));
  render(<Voice />);
  await pass(100);
}

beforeEach(() => {
  vi.useFakeTimers();
  [now, words, may, denied, waits, heardByWake] = [0, 'Hey shoot, open my calendar', true, false, false, 0];
  [mics, changed, sent, shown] = [[], [], [], []];
  taps.length = 0;
  devices = [{ kind: 'audioinput', deviceId: 'default', groupId: 'a', label: 'Default - Laptop' }, { kind: 'audioinput', deviceId: '1', groupId: 'a', label: 'Laptop' }];
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    enumerateDevices: async () => devices,
    addEventListener: (_: string, fn: () => void) => changed.push(fn),
    removeEventListener: (_: string, fn: () => void) => (changed = changed.filter((x) => x !== fn)),
    getUserMedia: async ({ audio }: { audio: { deviceId?: { exact: string } } }) => {
      if (denied) throw new DOMException('no', 'NotAllowedError');
      const mic: (typeof mics)[number] = { live: true, device: audio.deviceId?.exact };
      mics.push(mic);
      return { getTracks: () => [{ stop: () => (mic.live = false), addEventListener: (_: string, fn: () => void) => (mic.ended = fn) }] };
    },
  } });
  clock = setInterval(() => {
    for (const hear of [...taps]) hear(new Float32Array(800).fill(now / 10), new Float32Array(800).fill(now / 10));
  }, 50);
  (window as unknown as { chute: unknown }).chute = {
    setCaption: async () => ({ ok: true }),
    transcribeAudio: async (r: { audioBase64: string; mimeType: string }) => {
      const view = new DataView(Uint8Array.from(atob(r.audioBase64), (c) => c.charCodeAt(0)).buffer);
      const numbers: number[] = [];
      for (let i = 44; i + 1 < view.byteLength; i += 1600) numbers.push(Math.round((view.getInt16(i, true) / 32767) * 10));
      sent.push({ numbers, seconds: (view.byteLength - 44) / 32000 });
      return { ok: true, text: words, providerUsed: 'x', latencyMs: 1 };
    },
    wakeListen: async (on: boolean) => ((waits = on && may), waits),
    hearWake: () => heardByWake++,
    onWoke: (fn: () => void) => ((wake = fn), () => (wake = () => {})),
    wakeShow: async (on: boolean) => (shown.push(on), true),
  };
  vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => useChuteStore.setState({ isSpeaking: false }));
  vi.spyOn(player, 'playingLevel').mockImplementation(() => 0);
});
afterEach(() => {
  clearInterval(clock);
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('waiting', () => {
  it('is off until the switch is on, and nothing is sent while it waits', async () => {
    await setup({ wakeWord: false });
    expect([mics, waits]).toEqual([[], false]);
    act(() => useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeWord: true } })));
    await pass(100);
    expect([mics.length, waits, store().wakeStatus]).toEqual([1, true, 'waiting']);
    await say(3, 5000);
    expect([sent, store().isListeningVoice]).toEqual([[], false]);
    expect(heardByWake).toBeGreaterThan(90);
  });

  it.each([['paused', { settings: { wakeWordPaused: true } }], ['locked', { wake: { phrase: PHRASE, away: true } }], ['without a model', { wake: { away: false } }], ['broken', { wake: { phrase: PHRASE, away: false, problem: 'x' } }], ['off', { settings: { wakeWord: false } }]])('closes the microphone when %s', async (_what, change) => {
    await setup();
    expect(mics).toMatchObject([{ live: true }]);
    act(() => useChuteStore.setState((s) => ({ ...change, settings: { ...s.settings, ...('settings' in change ? change.settings : {}) } }) as never));
    await pass(100);
    expect([mics[0].live, waits, taps.length, store().wakeStatus]).toEqual([false, false, 0, 'off']);
  });

  it('has one microphone open at a time, also with the button and while Chute speaks', async () => {
    await setup({ voiceBargeIn: true });
    act(() => voice.toggleVoice());
    await pass(200);
    expect(mics.map((m) => m.live)).toEqual([false, true]);
    act(() => voice.cancelVoice());
    await pass(200);
    expect(mics.map((m) => m.live)).toEqual([false, false, true]);
    act(() => useChuteStore.setState({ isSpeaking: true }));
    await pass(200);
    expect(mics.filter((m) => m.live)).toHaveLength(1);
  });

  it('takes another microphone than a wireless headset, unless told otherwise', async () => {
    devices = [{ kind: 'audioinput', deviceId: 'default', groupId: 'b', label: 'Default - AirPods Pro' }, { kind: 'audioinput', deviceId: '2', groupId: 'b', label: 'AirPods Pro' }, { kind: 'audioinput', deviceId: '1', groupId: 'a', label: 'Laptop' }];
    await setup();
    expect(mics.at(-1)?.device).toBe('1');
    act(() => useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeMicrophone: 'AirPods Pro' } })));
    await pass(100);
    expect(mics.at(-1)?.device).toBe('2');
    act(() => useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeMicrophone: 'Gone' } })));
    await pass(100);
    expect(mics.at(-1)?.device).toBeUndefined();
    expect(mics.filter((m) => m.live)).toHaveLength(1);
  });

  it('starts again when the microphone is unplugged, and says when there is none', async () => {
    await setup();
    act(() => mics[0].ended!());
    expect(store().wakeStatus).toBe('no-microphone');
    await pass(1200);
    expect([mics.map((m) => m.live), store().wakeStatus]).toEqual([[false, true], 'waiting']);
    denied = true;
    act(() => changed.forEach((fn) => fn()));
    await pass(1200);
    expect([mics.some((m) => m.live), waits, store().wakeStatus]).toEqual([false, false, 'no-microphone']);
    denied = false;
    act(() => changed.forEach((fn) => fn()));
    await pass(1200);
    expect(store().wakeStatus).toBe('waiting');
  });
});

describe('waking up', () => {
  it('a sentence in one breath arrives whole, without the waking words in the command', async () => {
    await setup();
    await say(5, 4000);
    await pass(800);
    await heyChute();
    await say(2, 1500);
    await pass(2500);
    expect(submit).toHaveBeenCalledExactlyOnceWith('Open my calendar', { spoken: true, who: undefined });
    const { numbers } = sent.at(-1)!;
    // All of the words, all of the command, and nothing of what was said long before.
    expect(numbers.filter((n) => n === 1).length).toBeGreaterThanOrEqual(13);
    expect(numbers.filter((n) => n === 2).length).toBeGreaterThanOrEqual(29);
    expect(numbers).not.toContain(5);
    // And it waits again, with a new microphone.
    expect([mics.filter((m) => m.live).length, waits, store().wakeStatus]).toEqual([1, true, 'waiting']);
  });

  it('a command starts what it says, and never becomes a task; the speech engine is told what to expect', async () => {
    words = "Hey Chute. Translate to Dutch out loud. The weather isn't great today.";
    const asked = vi.spyOn(window.chute!, 'transcribeAudio');
    Object.assign(window.chute!, { translate: async () => ({ ok: true, text: 'x' }), updateSettings: async (p: object) => ({ ...store().settings, ...p }) });
    await setup();
    await heyChute();
    await say(2, 1500);
    await pass(2500);
    expect(submit).not.toHaveBeenCalled();
    expect(store().follow).toMatchObject({ mode: 'translate', to: 'nl', aloud: true, lines: [{ text: "The weather isn't great today." }] });
    expect((asked.mock.calls[0][0] as { hint?: string }).hint).toMatch(/Chute, stop/);
    act(() => closeFollowing());
  });

  it('gives time to think after the words', async () => {
    await setup();
    await heyChute();
    await pass(3000);
    expect(store().isListeningVoice).toBe(true);
    await say(2, 1000);
    await pass(2500);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('only the words: nothing is sent, and it goes back to waiting where it was', async () => {
    await setup({ hudLevel: 'edge-pill' });
    await heyChute();
    await pass(100);
    expect([shown, store().isListeningVoice]).toEqual([[true], true]);
    expect(store().setHudLevel).toHaveBeenLastCalledWith('full');
    await pass(7000);
    expect([sent, submit.mock.calls, shown]).toEqual([[], [], [true, false]]);
    expect(store().setHudLevel).toHaveBeenLastCalledWith('edge-pill');
    expect([store().isListeningVoice, waits]).toEqual([false, true]);
  });

  it('the end of the words, still sounding, is not a command; a short word after them is', async () => {
    words = 'Hey Chute, stop';
    await setup();
    await heyChute();
    await say(1, 200);
    await pass(7000);
    expect(sent).toEqual([]);
    await heyChute();
    await say(2, 450);
    await pass(2500);
    expect(sent.length).toBeGreaterThan(0);
  });

  it('something that only sounded like it starts nothing, and waits in the bar', async () => {
    words = 'He should have opened the door';
    await setup();
    await heyChute();
    await say(2, 1000);
    await pass(2500);
    expect([submit.mock.calls, store().offered]).toEqual([[], words]);
  });

  it('stops the voice of Chute, as the button does', async () => {
    words = 'Hey Chute, and tomorrow?';
    await setup({ voiceBargeIn: false });
    act(() => useChuteStore.setState({ isSpeaking: true }));
    await pass(100);
    await heyChute();
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
    await say(2, 800);
    await pass(2500);
    expect(submit).toHaveBeenCalledWith('And tomorrow?', expect.anything());
  });

  it('leaves the words out with the button too, for whoever is used to saying them', async () => {
    await setup();
    act(() => voice.toggleVoice());
    await pass(200);
    await say(2, 1000);
    await pass(2500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', expect.anything());
  });

  it('without the switch the words are part of the sentence', async () => {
    await setup({ wakeWord: false });
    act(() => voice.toggleVoice());
    await pass(200);
    await say(2, 1000);
    await pass(2500);
    expect(submit).toHaveBeenCalledWith('Hey shoot, open my calendar', expect.anything());
  });
});

describe('the settings', () => {
  const show = async (change: object = {}) => {
    const updateSettings = vi.fn(async () => {});
    useChuteStore.setState(initial, true);
    useChuteStore.setState((s) => ({ wake: { phrase: PHRASE, away: false }, updateSettings: updateSettings as never, ...change, settings: { ...s.settings, ...((change as { settings?: object }).settings ?? {}) } }) as never);
    render(<WakeWordSetting />);
    await pass(50);
    return updateSettings;
  };

  it('offers nothing in a copy without a model', async () => {
    await show({ wake: { away: false } });
    expect(document.body.textContent).toBe('');
  });

  it('turns it on, and says what that means for the microphone', async () => {
    const update = await show();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(update).toHaveBeenCalledWith({ wakeWord: true, wakeWordPaused: false });
    cleanup();
    const again = await show({ settings: { wakeWord: true }, wakeStatus: 'no-microphone' });
    expect(document.body.textContent).toMatch(/stays on this computer until Chute hears the words/);
    expect(screen.getByRole('alert').textContent).toMatch(/cannot open a microphone/);
    fireEvent.click(screen.getByLabelText('Pause this for now'));
    expect(again).toHaveBeenCalledWith({ wakeWordPaused: true });
    fireEvent.change(screen.getByLabelText('Microphone while it waits'), { target: { value: 'Laptop' } });
    expect(again).toHaveBeenCalledWith({ wakeMicrophone: 'Laptop' });
  });
});

describe('the bar', () => {
  const show = async () => {
    useChuteStore.setState(initial, true);
    delete (window as unknown as { chute?: unknown }).chute;
    useChuteStore.setState((s) => ({ settings: { ...s.settings, tour: 'done', hudLevel: 'full' }, submit: (submit = vi.fn(async () => {})) as never }) as never);
    render(<HudApp />);
    await pass(50);
    return screen.getByLabelText('What should Chute do?') as HTMLInputElement;
  };

  it('asks whether it was meant for Chute, and Enter starts it', async () => {
    const input = await show();
    act(() => useChuteStore.setState({ offered: 'Open the door' }));
    expect([input.value, document.body.textContent?.includes('Was that for me? Press Enter to start.')]).toEqual(['Open the door', true]);
    expect(submit).not.toHaveBeenCalled();
    fireEvent.submit(input.form!);
    expect(submit).toHaveBeenCalledWith('Open the door');
  });

  it('never writes over what somebody is typing, and No clears it', async () => {
    const input = await show();
    fireEvent.change(input, { target: { value: 'my own' } });
    act(() => useChuteStore.setState({ offered: 'Open the door' }));
    expect([input.value, store().offered]).toEqual(['my own', null]);
    fireEvent.change(input, { target: { value: '' } });
    act(() => useChuteStore.setState({ offered: 'Open the door' }));
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect([input.value, store().notice]).toEqual(['', null]);
  });

  it('shows on the orb that Chute is asleep and listens for its name', async () => {
    await show();
    act(() => useChuteStore.setState({ wake: { phrase: PHRASE, away: false } }));
    act(() => useChuteStore.setState({ wakeStatus: 'waiting' }));
    expect(screen.getByLabelText(/Asleep\. Say “Hey Chute”/)).toBeTruthy();
    act(() => useChuteStore.setState({ isListeningVoice: true }));
    expect(screen.queryByLabelText(/Asleep/)).toBeNull();
  });
});
