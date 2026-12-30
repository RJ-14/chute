/** Chute that knows voices, from the microphone to the command. Only the model is made up: it knows a voice by a number. */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Models } from '../../src/main/voice/engine';
import { Pieces } from '../../src/main/voice/pieces';
import * as player from '../../src/renderer/audio/ttsPlayer';
import { useVoiceInput } from '../../src/renderer/hud/useVoiceInput';
import { useChuteStore } from '../../src/renderer/store/useChuteStore';
import { OWNER, UNKNOWN } from '../../src/shared/people';
import type { Update, VoiceHeard, VoiceRequest } from '../../src/shared/voice';

const { taps } = vi.hoisted(() => ({ taps: [] as Array<(a: Float32Array, b: Float32Array) => void> }));
vi.mock('../../src/renderer/audio/tap', () => ({
  TAP_RATE: 16_000,
  tap: async (_a: unknown, _b: unknown, hear: (typeof taps)[number]) => (taps.push(hear), () => void taps.splice(taps.indexOf(hear), 1)),
}));

const VOICE: Record<string, [number, number[]]> = {
  me: [0.9, [1, 0, 0]], over: [0.75, [0.2, 0, 0.98]], anna: [0.8, [0, 1, 0]], tv: [0.7, [0, 0, 1]], vague: [0.6, [0.37, 0, 0.93]], chute: [0.5, [0, 0, -1]],
};
/** What is left when everybody but me is taken away. `over` is me with a loud television through it. */
const alone = (sound: Float32Array) => sound.map((x) => (Math.abs(x - 0.75) < 0.01 || Math.abs(x - 0.9) < 0.01 ? 0.9 : 0));
/** What the separator does: works, is too slow, fails, or lets the television through. */
let separator: 'works' | 'slow' | 'fails' | 'leaks' | 'behind' | 'cannot' = 'works';
/** Who makes a sound now. */
let talks: keyof typeof VOICE | null = null;
const loud = () => (talks ? 0.2 : 0);
const vector = (x: number) => Float32Array.from(Object.values(VOICE).find(([n]) => Math.abs(n - x) < 0.01)?.[1] ?? [0, 0, 0]);
const models: Models = { stream: () => async (f) => (f[1] > 0.1 ? 0.9 : 0.05), print: async (s) => vector(s[s.length >> 1]) };

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  private timer?: ReturnType<typeof setInterval>;
  start(ms: number) {
    this.state = 'recording';
    this.timer = setInterval(() => this.ondataavailable?.({ data: new Blob([talks ? talks[0] : '.']) }), ms);
  }
  stop() {
    clearInterval(this.timer);
    this.state = 'inactive';
    this.onstop?.();
  }
}
class FakeAudioContext {
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(loud()) });
  createMediaStreamSource = () => ({ connect: () => {} });
  close = async () => {};
}

/** Who is heard in what went to the speech engine: letters in a whole recording, numbers in one with parts cut out. */
const sent: Array<{ who: string; seconds: number; language?: string; wav: boolean }> = [];
const asked: VoiceRequest[] = [];
let words = 'Open my calendar';
let broken = false;
let clock: ReturnType<typeof setInterval>;
const HOLD = { held: false };
const initial = useChuteStore.getState();
let submit: ReturnType<typeof vi.fn>;
let voice: ReturnType<typeof useVoiceInput>;
const Voice = () => ((voice = useVoiceInput()), null);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const say = async (who: typeof talks, ms: number) => {
  talks = who;
  await pass(ms);
  talks = null;
};
const store = () => useChuteStore.getState();

function read(base64: string, mimeType: string): Omit<(typeof sent)[number], 'language'> {
  const raw = atob(base64);
  if (!mimeType.includes('wav')) return { who: [...new Set(raw.replace(/\./g, ''))].sort().join(''), seconds: raw.replace(/\./g, '').length / 10, wav: false };
  const view = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
  const heard: Record<string, number> = {};
  for (let i = 44; i + 1 < view.byteLength; i += 2) {
    const x = view.getInt16(i, true) / 32767;
    const name = Object.entries(VOICE).find(([, [n]]) => Math.abs(n - x) < 0.01)?.[0];
    if (name) heard[name[0]] = (heard[name[0]] ?? 0) + 1 / 16_000;
  }
  // Less than a syllable at an edge is no word of anybody.
  const who = Object.entries(heard).filter(([, s]) => s > 0.15).map(([n]) => n).sort().join('');
  return { who, seconds: Object.values(heard).reduce((a, b) => a + b, 0), wav: true };
}

async function setup(o: { listenTo?: 'everyone' | string[]; on?: boolean; settings?: object } = {}) {
  useChuteStore.setState(initial, true);
  submit = vi.fn(async () => {});
  useChuteStore.setState((s) => ({
    settings: { ...s.settings, voiceChimesEnabled: false, voiceConversationMode: false, voiceRecognition: o.on !== false, voiceListenTo: o.listenTo ?? [OWNER], ...o.settings },
    members: [{ id: OWNER, name: 'Sam', createdAt: 1 }, { id: 'anna', name: 'Anna', language: 'nl-NL', createdAt: 1 }],
    voices: { on: o.on !== false, canKeep: true, model: 'ready', separator: 'ready', profiles: { [OWNER]: { seconds: 30, madeAt: 1 }, anna: { seconds: 30, madeAt: 1 } } },
    submit: submit as never,
  }));
  render(<Voice />);
  await pass(10);
}
const listen = async () => {
  act(() => voice.toggleVoice());
  await pass(150);
};

beforeEach(() => {
  vi.useFakeTimers();
  [talks, words, broken, separator] = [null, 'Open my calendar', false, 'works'];
  HOLD.held = false;
  sent.length = asked.length = taps.length = 0;
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }) } });
  clock = setInterval(() => {
    const sound = new Float32Array(1600).fill(talks ? VOICE[talks][0] : 0);
    for (const hear of [...taps]) hear(sound.slice(), sound.slice());
  }, 100);
  const turns = new Map<string, Pieces>();
  const listeners = new Set<(h: VoiceHeard) => void>();
  const sounds = new Map<string, Float32Array[]>();
  const lones = new Map<string, { more: (s: Float32Array) => Promise<Update>; end: () => Promise<Update>; kept: Float32Array[]; start: number }>();
  const known = { [OWNER]: vector(0.9), anna: vector(0.8), 'chute:x': vector(0.5) };
  (window as unknown as { chute: unknown }).chute = {
    setCaption: vi.fn(async () => ({ ok: true })),
    transcribeAudio: async (r: { audioBase64: string; mimeType: string; language?: string }) => (sent.push({ ...read(r.audioBase64, r.mimeType), language: r.language }), { ok: true, text: words, providerUsed: 'x', latencyMs: 1 }),
    voices: async (r: VoiceRequest) => {
      asked.push(r);
      if (r.do === 'open') {
        // It takes a moment, as in the real one.
        await new Promise((ok) => setTimeout(ok, 60));
        turns.set(r.turn, new Pieces(models, known));
      }
      if (r.do === 'separate' && (!turns.has(r.turn) || separator === 'cannot')) return { ok: false, error: 'x' };
      if (r.do === 'close') turns.delete(r.turn);
      if (r.do === 'separate') {
        const pieces = new Pieces(models, known);
        const start = Math.max(0, Math.round(r.from / 100));
        const kept: Float32Array[] = [];
        const more = async (sound: Float32Array) => {
          const out = separator === 'leaks' ? sound : alone(sound);
          kept.push(out);
          const u = await pieces.hear(out);
          const moved = <T extends { from: number; to: number }>(p: T): T => ({ ...p, from: p.from + start * 100, to: p.to + start * 100 });
          return { at: u.at + start * 100, pieces: u.pieces.map(moved), parts: u.parts?.map(moved) };
        };
        lones.set(r.turn, { more, end: async () => { const u = await pieces.finish(); return { at: u.at + start * 100, pieces: u.pieces.map((p) => ({ ...p, from: p.from + start * 100, to: p.to + start * 100 })) }; }, kept, start });
        if (separator === 'works' || separator === 'leaks') for (const s of sounds.get(r.turn)!.slice(start)) { const separated = await more(s); listeners.forEach((l) => l({ turn: r.turn, separated })); }
      }
      if (r.do === 'finishSeparated') {
        if (separator === 'behind') for (const s of sounds.get(r.turn)!.slice(lones.get(r.turn)!.start)) { const separated = await lones.get(r.turn)!.more(s); listeners.forEach((l) => l({ turn: r.turn, separated })); }
        if (separator === 'slow') await new Promise((ok) => setTimeout(ok, 2000));
        if (separator === 'fails') return { ok: false, error: 'x' };
        return { ok: true, update: await lones.get(r.turn)!.end() };
      }
      if (r.do === 'separated') {
        const { kept, start } = lones.get(r.turn)!;
        const flat = Float32Array.from(kept.flatMap((k) => [...k]));
        return { ok: true, sound: Float32Array.from(r.parts.flatMap(([a, b]) => [...flat.slice(Math.max(0, (a - start * 100) * 16), (b - start * 100) * 16)])) };
      }
      if (r.do === 'finish') return broken || !turns.has(r.turn) ? { ok: false, error: 'x' } : { ok: true, update: await turns.get(r.turn)!.finish() };
      return { ok: true };
    },
    hearVoice: (turn: string, samples: Float32Array) => {
      if (broken) return listeners.forEach((l) => l({ turn }));
      sounds.set(turn, [...(sounds.get(turn) ?? []), samples]);
      if (separator === 'works' || separator === 'leaks') void lones.get(turn)?.more(samples).then((separated) => listeners.forEach((l) => l({ turn, separated })));
      void turns.get(turn)?.hear(samples).then((update) => listeners.forEach((l) => l({ turn, update })));
    },
    onVoiceHeard: (l: (h: VoiceHeard) => void) => (listeners.add(l), () => listeners.delete(l)),
  };
  vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => useChuteStore.setState({ isSpeaking: false }));
  vi.spyOn(player, 'holdSpeech').mockImplementation(() => void (HOLD.held = true));
  vi.spyOn(player, 'releaseSpeech').mockImplementation(() => void (HOLD.held = false));
  vi.spyOn(player, 'playingLevel').mockImplementation(() => 0);
  vi.spyOn(player, 'speechText').mockReturnValue('Tomorrow it is sunny in Utrecht.');
});
afterEach(() => {
  clearInterval(clock);
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('only me', () => {
  it('my words are a command, as quick as without recognition', async () => {
    await setup();
    await listen();
    await say('me', 2000);
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(sent.every((s) => s.who === 'm' && !s.wav)).toBe(true);
    // The text of the pause before the end is the final one.
    expect(store().isListeningVoice).toBe(false);
  });

  it('a television is sent nowhere and does nothing but show for a moment', async () => {
    await setup();
    await listen();
    await say('tv', 9000);
    await pass(400);
    expect([sent.length, submit.mock.calls.length, store().otherVoice, store().voiceTranscript, store().doubt]).toEqual([0, 0, true, null, null]);
    await pass(3000);
    expect(store().otherVoice).toBe(false);
  });

  it('nor is Anna, whom Chute knows', async () => {
    await setup();
    await listen();
    await say('anna', 3000);
    await pass(6000);
    expect([sent.length, submit.mock.calls.length]).toEqual([0, 0]);
  });

  it('with the television on: the turn ends with my last word, and only my words are sent', async () => {
    await setup();
    await listen();
    await say('tv', 2000);
    await pass(400);
    await say('me', 2000);
    await pass(400);
    talks = 'tv';
    await pass(2600);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((s) => s.who === 'm' && s.wav)).toBe(true);
    expect(sent.at(-1)!.seconds).toBeGreaterThan(1.8);
  });

  it('"stop" works for everybody, also between the words of a television', async () => {
    await setup();
    useChuteStore.setState({ status: 'acting', interrupt: vi.fn(async () => {}) as never });
    words = 'Stop';
    await listen();
    await say('tv', 2000);
    await pass(500);
    await say('anna', 400);
    await pass(8000);
    expect(store().interrupt).toHaveBeenCalled();
    // Only the short bit went out.
    expect(sent.map((s) => s.who)).toEqual(['a']);
  });

  it('without anything to stop, bits are not sent either', async () => {
    await setup();
    await listen();
    await say('tv', 2000);
    await pass(500);
    await say('anna', 400);
    await pass(8000);
    expect(sent).toEqual([]);
  });
});

describe('in doubt', () => {
  it('asks, and runs nothing until the button says it was me', async () => {
    await setup();
    await listen();
    await say('vague', 2000);
    await pass(1700);
    expect(submit).not.toHaveBeenCalled();
    expect(store().doubt).toMatchObject({ text: 'Open my calendar', who: OWNER });
    await act(async () => store().settleDoubt(true));
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(store().doubt).toBeNull();
  });

  it.each([['the other button', async () => act(async () => store().settleDoubt(false))], ['eight seconds without an answer', () => pass(8100)]])('forgets it after %s', async (_what, after) => {
    await setup();
    await listen();
    await say('vague', 2000);
    await pass(1700);
    await after();
    await pass(10);
    expect([store().doubt, submit.mock.calls.length]).toEqual([null, 0]);
  });

  it('a short word is mine right after I was heard, and asked about later', async () => {
    await setup();
    await listen();
    await say('me', 2000);
    await pass(1500);
    await listen();
    await say('me', 300);
    await pass(1700);
    expect(submit).toHaveBeenCalledTimes(2);
    await pass(21_000);
    await listen();
    await say('me', 300);
    await pass(1700);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(store().doubt).not.toBeNull();
  });

  it('a chain of short words does not keep it going for ever', async () => {
    await setup();
    await listen();
    await say('me', 2000);
    await pass(1500);
    for (let i = 0; i < 5; i++) {
      await listen();
      await say('me', 300);
      await pass(6000);
    }
    // The fifth comes more than 20 seconds after the last time the voice itself was recognized.
    expect(submit).toHaveBeenCalledTimes(5);
  });

  it('recognition that breaks loses no words, and asks', async () => {
    await setup();
    await listen();
    await say('me', 1000);
    broken = true;
    await say('me', 1000);
    await pass(1700);
    expect(submit).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ doubt: { text: 'Open my calendar', who: OWNER }, voiceNotice: 'Chute cannot tell voices apart right now, so it asks.' });
  });

  it('nothing comes after Esc', async () => {
    await setup();
    await listen();
    await say('me', 1500);
    act(() => voice.cancelVoice());
    await pass(3000);
    expect([submit.mock.calls.length, store().doubt, store().isListeningVoice, taps.length]).toEqual([0, null, false, 0]);
    expect(asked.filter((r) => r.do === 'open').length).toBe(asked.filter((r) => r.do === 'close').length);
  });
});

describe('more people', () => {
  it('Anna is heard as Anna, and the last text is made in her language', async () => {
    await setup({ listenTo: [OWNER, 'anna'] });
    await listen();
    await say('anna', 2000);
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: 'anna' });
    expect(sent.at(-1)!.language).toBe('nl-NL');
    const captions = (window.chute!.setCaption as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(captions.at(-1)!.slice(0, 2)).toEqual(['Open my calendar', 'Anna said']);
    // The next turn starts in it.
    await listen();
    await say('anna', 2000);
    await pass(1500);
    expect(sent.at(-1)!.language).toBe('nl-NL');
  });

  it('everyone: also a voice nobody knows, as nobody', async () => {
    await setup({ listenTo: 'everyone' });
    await listen();
    await say('tv', 2000);
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: UNKNOWN });
    expect(store().doubt).toBeNull();
  });

  it('answers count from who may give them', async () => {
    await setup({ listenTo: [OWNER, 'anna'] });
    const answer = vi.fn(async () => {});
    const question = { id: 'q', sessionId: 's', question: 'Send this?', kind: 'approval' as const, suggestions: [], createdAt: 1, leave: true as const };
    useChuteStore.setState({ status: 'question', pendingQuestion: question, answerQuestion: answer as never });
    words = 'Yes';
    await listen();
    await say('anna', 2000);
    await pass(1500);
    expect([answer.mock.calls.length, store().voiceNotice]).toEqual([0, 'Answer this on the screen.']);
    await listen();
    await say('me', 2000);
    await pass(1500);
    expect(answer).toHaveBeenCalledWith('q', 'Yes', { who: OWNER });
  });
});

describe('talking while Chute speaks', () => {
  const speaking = async (o?: Parameters<typeof setup>[0]) => {
    await setup({ ...o, settings: { voiceBargeIn: true } });
    await act(async () => useChuteStore.setState({ isSpeaking: true }));
    await pass(600);
  };

  it('I interrupt it', async () => {
    await speaking();
    talks = 'me';
    await pass(400);
    expect(HOLD.held).toBe(true);
    await pass(1200);
    talks = null;
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
  });

  it('a television only pauses it, and after two times not even that, until I talk for a second', async () => {
    await speaking();
    const pauses: number[] = [];
    let was = false;
    const watch = setInterval(() => {
      if (HOLD.held && !was) pauses.push(1);
      was = HOLD.held;
    }, 10);
    for (let i = 0; i < 4; i++) {
      await say('tv', 2500);
      await pass(1500);
      expect(HOLD.held).toBe(false);
      expect(store().isSpeaking).toBe(true);
    }
    expect(pauses).toHaveLength(2);
    expect([sent.filter((s) => s.seconds > 1.2).length, submit.mock.calls.length, store().isListeningVoice]).toEqual([0, 0, false]);
    talks = 'me';
    await pass(700);
    expect(HOLD.held).toBe(false);
    await pass(900);
    expect([HOLD.held, store().isListeningVoice]).toEqual([true, true]);
    talks = null;
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    clearInterval(watch);
  });

  it('"stop" also works then', async () => {
    await speaking();
    for (let i = 0; i < 3; i++) {
      await say('tv', 2500);
      await pass(1500);
    }
    words = 'Stop';
    await say('anna', 400);
    await pass(2500);
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
  });

  it('its own voice from the loudspeaker is nobody', async () => {
    await speaking({ listenTo: 'everyone' });
    await say('chute', 2500);
    await pass(1500);
    expect([submit.mock.calls.length, store().isSpeaking]).toEqual([0, true]);
  });
});

describe('others talking through me', () => {
  const separating = { voiceSeparation: true };
  const separated = () => asked.filter((r) => r.do === 'separate').length;

  it('without separating: nobody is recognized, and nothing happens', async () => {
    await setup();
    await listen();
    await say('over', 3000);
    await pass(8000);
    expect([submit.mock.calls.length, separated()]).toEqual([0, 0]);
  });

  it('with it: my words are taken out, from the first one, and only they are sent', async () => {
    await setup({ settings: separating });
    await listen();
    await say('over', 3000);
    talks = 'tv';
    await pass(2500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(separated()).toBe(1);
    expect(sent.every((s) => s.who === 'm' && s.wav)).toBe(true);
    expect(sent.at(-1)!.seconds).toBeGreaterThan(2.8);
  });

  it('a turn does not end while I talk through a television, though the room sounds like it alone', async () => {
    await setup({ settings: separating });
    await listen();
    await say('me', 1500);
    await say('over', 4000);
    expect(submit).not.toHaveBeenCalled();
    talks = 'tv';
    await pass(2500);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(sent.at(-1)!.seconds).toBeGreaterThan(5.2);
  });

  it('a television alone stays nobody, also when some of it leaks through', async () => {
    for (separator of ['works', 'leaks'] as const) {
      await setup({ settings: separating });
      await listen();
      await say('tv', 9000);
      await pass(1500);
      expect([submit.mock.calls.length, store().doubt, sent.length]).toEqual([0, null, 0]);
      cleanup();
    }
  });

  it('that is behind: the turn waits for it instead of ending in the middle of my words', async () => {
    separator = 'behind';
    await setup({ settings: separating });
    await listen();
    await say('vague', 1300);
    await say('over', 4000);
    // Nothing was heard from the separator yet, and the room has sounded like a television for long.
    expect(store().isListeningVoice).toBe(true);
    talks = 'tv';
    await pass(6000);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(sent.at(-1)!.seconds).toBeGreaterThan(3.8);
  });

  it.each(['slow', 'fails', 'cannot'] as const)('when the separator %s, the others are only cut out', async (how) => {
    separator = how;
    await setup({ settings: separating });
    await listen();
    await say('tv', 2000);
    await pass(400);
    await say('me', 2000);
    await pass(400);
    talks = 'tv';
    await pass(3000);
    expect(separated()).toBe(1);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(asked.some((r) => r.do === 'separated')).toBe(false);
    expect(sent.at(-1)).toMatchObject({ who: 'm', wav: true });
  });

  it('is not used for one voice, nor for everyone', async () => {
    await setup({ settings: separating });
    await listen();
    await say('me', 2500);
    await pass(1500);
    expect(sent.at(-1)).toMatchObject({ wav: false });
    cleanup();
    await setup({ settings: separating, listenTo: 'everyone' });
    await listen();
    await say('over', 2500);
    await pass(1500);
    expect(separated()).toBe(0);
  });

  it('starts at once when others were heard a moment ago', async () => {
    await setup({ settings: separating });
    await listen();
    await say('tv', 2000);
    await pass(8000);
    const before = separated();
    await listen();
    await pass(200);
    expect(separated()).toBe(before + 1);
    await say('me', 2000);
    await pass(1500);
    expect(submit).toHaveBeenCalledTimes(1);
    // Alone in the room after all: the recording as it was.
    expect(sent.at(-1)).toMatchObject({ who: 'm' });
    await pass(61_000);
    await listen();
    await pass(200);
    expect(separated()).toBe(before + 1);
    act(() => voice.cancelVoice());
    await pass(500);
  });

  it('teaches nothing, and nothing comes after Esc', async () => {
    await setup({ settings: separating });
    await listen();
    await say('over', 4000);
    talks = 'tv';
    await pass(2500);
    expect(asked.some((r) => r.do === 'learn')).toBe(false);
    submit.mockClear();
    await listen();
    await say('over', 2000);
    act(() => voice.cancelVoice());
    await pass(3000);
    expect([submit.mock.calls.length, store().doubt, store().isListeningVoice]).toEqual([0, null, false]);
  });

  it('works when I talk over Chute with a television on', async () => {
    await setup({ settings: { ...separating, voiceBargeIn: true } });
    await act(async () => useChuteStore.setState({ isSpeaking: true }));
    await pass(600);
    await say('over', 3000);
    talks = 'tv';
    await pass(2500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
    expect(player.stopSpeechPlayback).toHaveBeenCalled();
  });
});

describe('learning during use', () => {
  const learns = () => asked.filter((r) => r.do === 'learn' || r.do === 'agreed').map((r) => (r.do === 'learn' ? `${r.member}${r.later ? ' later' : ''}` : r.do));

  it('from a sentence of three seconds that is all mine, before the turn is closed', async () => {
    await setup();
    await listen();
    await say('me', 3500);
    await pass(1500);
    expect(learns()).toEqual([OWNER]);
    expect(asked.findIndex((r) => r.do === 'learn')).toBeLessThan(asked.findIndex((r) => r.do === 'close'));
  });

  it.each<[string, () => Promise<void>]>([
    ['a short sentence', async () => say('me', 2000)],
    ['one with a television in it', async () => { await say('tv', 2000); await pass(400); await say('me', 3500); }],
    ['one that is partly in doubt', async () => { await say('me', 3500); await pass(500); await say('vague', 1500); }],
    ['one with a word that can be anybody’s', async () => { await say('me', 3500); await pass(500); await say('tv', 300); }],
    ['another voice', async () => say('anna', 4000)],
    ['noise that no speech engine makes words of', async () => { words = ''; await say('me', 3500); }],
  ])('not from %s', async (_what, talk) => {
    await setup();
    await listen();
    await talk();
    await pass(6000);
    expect(learns()).toEqual([]);
  });

  it('not from somebody Chute does not know, when it listens to everyone', async () => {
    await setup({ listenTo: 'everyone' });
    await listen();
    await say('tv', 3500);
    await pass(1500);
    expect(submit).toHaveBeenCalled();
    expect(learns()).toEqual([]);
    await listen();
    await say('anna', 3500);
    await pass(1500);
    expect(learns()).toEqual(['anna']);
  });

  it('not from what was said while Chute was speaking', async () => {
    await setup({ settings: { voiceBargeIn: true } });
    await act(async () => useChuteStore.setState({ isSpeaking: true }));
    await pass(600);
    await say('me', 3500);
    await pass(1500);
    expect(submit).toHaveBeenCalled();
    expect(learns()).toEqual([]);
  });

  it.each([[true, [`${OWNER} later`, 'agreed']], [false, [`${OWNER} later`]]])('in doubt only when I say that it was me: %s', async (mine, what) => {
    await setup();
    await listen();
    await say('vague', 3500);
    await pass(1700);
    await act(async () => store().settleDoubt(mine));
    await pass(9000);
    expect(learns()).toEqual(what);
  });

  it('without recognition not at all', async () => {
    await setup({ on: false });
    await listen();
    await say('me', 3500);
    await pass(1500);
    expect(asked).toEqual([]);
  });
});

describe('switched off', () => {
  it('is the way it was: nothing is asked of the model, and nobody has a name', async () => {
    await setup({ on: false });
    await listen();
    await say('tv', 2000);
    await pass(1500);
    expect([asked.length, taps.length]).toEqual([0, 0]);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: undefined });
    expect(sent.at(-1)).toMatchObject({ who: 't', wav: false, language: 'en-US' });
  });

  it.each(['none', 'standard'])('and on it goes with the filter "%s"', async (micFilter) => {
    await setup({ settings: { micFilter } });
    await listen();
    await say('me', 2000);
    await pass(1500);
    expect(submit).toHaveBeenCalledWith('Open my calendar', { spoken: true, who: OWNER });
  });
});

describe('woken by its name', () => {
  const setupWake = async (o: Parameters<typeof setup>[0] = {}) => {
    let wake = () => {};
    Object.assign(window.chute!, { wakeListen: async (on: boolean) => on, hearWake: () => {}, onWoke: (fn: () => void) => ((wake = fn), () => (wake = () => {})), wakeShow: async () => false });
    await setup({ ...o, settings: { wakeWord: true, ...o.settings } });
    act(() => useChuteStore.setState({ wake: { phrase: { say: 'Hey Chute', names: ['chute'], threshold: 0.5 }, away: false } }));
    await pass(200);
    return async (who: typeof talks) => {
      await say(who, 700);
      await pass(200);
      act(() => wake());
    };
  };

  it('my voice counts from the first word, so a short command is recognized too', async () => {
    words = 'Hey Chute, open my calendar';
    const wake = await setupWake();
    await wake('me');
    await say('me', 600);
    await pass(2500);
    expect(submit).toHaveBeenCalledExactlyOnceWith('Open my calendar', { spoken: true, who: OWNER });
  });

  it('a television that says it starts nothing, and nothing of it is sent', async () => {
    words = 'Hey Chute, open my calendar';
    const wake = await setupWake();
    await wake('tv');
    await say('tv', 4000);
    await pass(3000);
    expect([sent, submit.mock.calls, store().doubt]).toEqual([[], [], null]);
  });

  it('only the words of me: nothing is sent, also with a television after them', async () => {
    const wake = await setupWake();
    await wake('me');
    await pass(7000);
    expect([sent, submit.mock.calls, store().isListeningVoice]).toEqual([[], [], false]);
    await wake('me');
    await pass(500);
    await say('tv', 9000);
    await pass(2000);
    expect(submit).not.toHaveBeenCalled();
  });

  it('time to think, and then the command', async () => {
    words = 'Hey Chute. Open my calendar';
    const wake = await setupWake();
    await wake('me');
    await pass(3500);
    await say('me', 1500);
    await pass(2500);
    expect(submit).toHaveBeenCalledExactlyOnceWith('Open my calendar', { spoken: true, who: OWNER });
  });
});
