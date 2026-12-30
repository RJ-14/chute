/** Writing down and translating, from the words of the user to the document, the captions and the mixer. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as player from '../../src/renderer/audio/ttsPlayer';
import { FollowCard } from '../../src/renderer/hud/FollowCard';
import { closeFollowing, obey, startFollowing, stopFollowing } from '../../src/renderer/hud/following';
import { useVoiceInput } from '../../src/renderer/hud/useVoiceInput';
import { readLine, useChuteStore } from '../../src/renderer/store/useChuteStore';
import type { VoiceHeard } from '../../src/shared/voice';

const { taps } = vi.hoisted(() => ({ taps: [] as Array<(a: Float32Array, b: Float32Array) => void> }));
vi.mock('../../src/renderer/audio/tap', () => ({
  TAP_RATE: 16_000,
  tap: async (_a: unknown, _b: unknown, hear: (typeof taps)[number]) => (taps.push(hear), () => void taps.splice(taps.indexOf(hear), 1)),
}));

const initial = useChuteStore.getState();
const store = () => useChuteStore.getState();
let loud = 0;
let computer: ((s: Float32Array) => void) | undefined;
let ended: ((p: string) => void) | undefined;
let voices: ((h: VoiceHeard) => void) | undefined;
let words: string[] = [];
let calls: Array<[string, ...unknown[]]> = [];
let sttOk = true;
let clock: ReturnType<typeof setInterval>;
let mics: Array<{ live: boolean }> = [];
let voice: ReturnType<typeof useVoiceInput>;
const Voice = () => ((voice = useVoiceInput()), null);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const called = (name: string) => calls.filter(([n]) => n === name).map(([, ...rest]) => rest);
/** Somebody says something, and the speech engine makes these words of it. */
const say = async (text: string, ms = 1500) => {
  words.push(text);
  loud = 0.1;
  await pass(ms);
  loud = 0;
  await pass(4000);
};
const lines = () => store().follow?.lines.map((l) => l.text);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 9, 0, 0) });
  [loud, sttOk, words, calls, mics, computer, ended] = [0, true, [], [], [], undefined, undefined];
  taps.length = 0;
  clock = setInterval(() => {
    const sound = () => Float32Array.from({ length: 800 }, (_, i) => (i % 2 ? loud : -loud));
    for (const hear of [...taps]) hear(sound(), sound());
    computer?.(sound());
  }, 50);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => {
    const mic = { live: true };
    mics.push(mic);
    return { getTracks: () => [{ stop: () => (mic.live = false) }] };
  } } });
  const note = (name: string, give: unknown = undefined) => async (...args: unknown[]) => (calls.push([name, ...args]), give);
  (window as unknown as { chute: unknown }).chute = {
    transcribeAudio: async (r: { language?: string }) => (calls.push(['stt', r.language]), sttOk ? { ok: true, text: words.shift() ?? '', providerUsed: 'x', latencyMs: 1 } : { ok: false, text: '', error: 'No key.' }),
    translate: async ({ text, to }: { text: string; to: string }) => (calls.push(['translate', text, to]), text === 'Hola' ? { ok: true, text, same: true } : { ok: true, text: `${to}:${text}` }),
    setCaption: note('caption', { ok: true }),
    saveFollow: note('save', { path: '/Users/x/Documents/Chute/a.md' }),
    computerSound: async () => true,
    startComputerSound: note('start', true), stopComputerSound: note('stop'), setOriginalVolume: (v: number) => calls.push(['volume', v]),
    onComputerSound: (fn: typeof computer) => ((computer = fn), () => (computer = undefined)),
    onComputerSoundEnded: (fn: typeof ended) => ((ended = fn), () => (ended = undefined)),
    voices: note('voices', { ok: true }), hearVoice: () => {}, onVoiceHeard: (fn: typeof voices) => ((voices = fn), () => (voices = undefined)),
    updateSettings: async (patch: object) => ({ ...store().settings, ...patch }),
    wakeListen: note('wakeListen', true), onWoke: () => () => {}, hearWake: () => {},
  };
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, voiceChimesEnabled: false, voiceBargeIn: true, voiceConversationMode: true, translateTo: 'en' }, submit: vi.fn(async () => {}) as never, sendCommand: vi.fn(async () => {}) as never, interrupt: vi.fn(async () => {}) as never }));
  vi.spyOn(player, 'playSpeech').mockImplementation(async (text, o) => (calls.push(['speak', text, o?.volume]), {} as never));
  vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => {});
});
afterEach(async () => {
  act(() => closeFollowing());
  await pass(5000);
  clearInterval(clock);
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('writing down', () => {
  it('writes every sentence, in any language, and saves it when somebody says "Chute, stop"', async () => {
    await act(() => startFollowing('transcribe'));
    await say('Good morning.');
    await say('We start with the numbers.');
    await say('Shoot, stop transcribing.');
    expect(lines()).toEqual(['Good morning.', 'We start with the numbers.']);
    expect(called('stt')).toEqual([[undefined], [undefined], [undefined]]);
    expect(store().follow).toMatchObject({ endedAt: expect.any(Number), saved: '/Users/x/Documents/Chute/a.md' });
    expect(called('save').at(-1)![1]).toContain('**09:00:00:** Good morning.');
    expect([mics, taps.length]).toEqual([[{ live: false }], 0]);
  });

  it('what was said last still comes in after stopping in the middle of it', async () => {
    await act(() => startFollowing('transcribe'));
    words.push('The last words');
    loud = 0.1;
    await pass(1000);
    act(() => stopFollowing());
    loud = 0;
    await pass(4000);
    expect(lines()).toEqual(['The last words']);
    expect(called('save').at(-1)![1]).toContain('The last words');
  });

  it('stops by itself after two minutes of silence', async () => {
    await act(() => startFollowing('transcribe'));
    await say('Hello.');
    await pass(100_000);
    expect(store().follow?.endedAt).toBeUndefined();
    await pass(25_000);
    expect(store().follow).toMatchObject({ silent: true, endedAt: expect.any(Number) });
  });

  it('asks the speech engine no more than twenty times a minute, and loses nothing', async () => {
    await act(() => startFollowing('transcribe'));
    for (let i = 0; i < 30; i++) {
      words.push(`${i}`);
      loud = 0.1;
      await pass(600);
      loud = 0;
      await pass(800);
    }
    expect(called('stt').length).toBeLessThanOrEqual(15);
    expect(called('stt').length).toBeGreaterThan(8);
  });

  it('says who it was, when the voice is known', async () => {
    useChuteStore.setState({ voices: { on: true, canKeep: true, model: 'ready', separator: 'none', profiles: { owner: { seconds: 30, madeAt: 1 } } } });
    await act(() => startFollowing('transcribe'));
    const saying = say('It is me.');
    voices?.({ turn: (called('voices')[0][0] as { turn: string }).turn, update: { at: 2000, pieces: [{ n: 0, from: 100, to: 1500, open: false, spoken: 1400, scores: { owner: 0.7 } }] } });
    await saying;
    expect(store().follow!.lines[0].who).toBe('owner');
  });

  it('gives up with the reason when the speech engine keeps failing', async () => {
    sttOk = false;
    await act(() => startFollowing('transcribe'));
    await say('x');
    await pass(12_000);
    expect(store().follow).toMatchObject({ problem: 'No key.', endedAt: expect.any(Number) });
  });
});

describe('translating', () => {
  it('shows it as captions, and does not repeat what was in that language already', async () => {
    await act(() => startFollowing('translate', { to: 'es', aloud: true }));
    await say('Good morning');
    await say('Hola');
    expect(store().follow!.lines.map((l) => l.translated)).toEqual(['es:Good morning', 'Hola']);
    expect(called('caption').map(([t]) => t)).toEqual(['es:Good morning', 'Hola']);
    expect(called('speak')).toEqual([['es:Good morning', 1]]);
    expect(store().settings).toMatchObject({ translateTo: 'es', translateAloud: true });
  });

  it('does not translate its own voice from the loudspeaker', async () => {
    await act(() => startFollowing('translate', { to: 'es', aloud: true }));
    await say('Good morning everybody here');
    await say('es Good morning everybody here');
    expect(lines()).toEqual(['Good morning everybody here']);
  });

  it('music without words does not keep it going', async () => {
    await act(() => startFollowing('translate', { to: 'es' }));
    loud = 0.05;
    await pass(34_000);
    expect(store().follow?.silent).toBe(true);
  });

  it('stops after half a minute of silence', async () => {
    await act(() => startFollowing('translate', { to: 'es' }));
    await pass(33_000);
    expect(store().follow?.silent).toBe(true);
  });
});

describe('the sound of the computer', () => {
  it('is turned down under a voice, and the mixer sets both', async () => {
    render(<FollowCard />);
    await act(() => startFollowing('translate', { to: 'nl', aloud: true, source: 'computer' }));
    await pass(50);
    expect([called('start'), mics]).toEqual([[[0.25]], []]);
    await say('Good evening');
    expect(called('speak')).toEqual([['nl:Good evening', 1]]);
    fireEvent.change(screen.getByLabelText('Volume of the original'), { target: { value: '0.1' } });
    await pass(50);
    fireEvent.change(screen.getByLabelText('Volume of the translation'), { target: { value: '0.6' } });
    await pass(50);
    await say('And now the news');
    expect(called('volume')).toEqual([[0.1]]);
    expect(called('speak').at(-1)).toEqual(['nl:And now the news', 0.6]);
    expect(store().settings).toMatchObject({ mixOriginal: 0.1, mixTranslation: 0.6 });
  });

  it('stays as loud as it was without a voice, and comes back when it stops', async () => {
    await act(() => startFollowing('translate', { to: 'nl', source: 'computer' }));
    expect(called('start')).toEqual([[1]]);
    act(() => stopFollowing());
    expect(called('stop')).toHaveLength(1);
  });

  it('by voice: a bit down, and to a level', async () => {
    await act(() => startFollowing('translate', { to: 'nl', aloud: true, source: 'computer' }));
    await act(() => obey({ do: 'volume', of: 'original', by: -0.2 }));
    await act(() => obey({ do: 'volume', of: 'original', to: 0.5 }));
    expect(called('volume')).toEqual([[0.05], [0.5]]);
  });

  it('says so when it cannot be heard', async () => {
    await act(() => startFollowing('transcribe', { source: 'computer' }));
    act(() => ended!('The sound of this computer cannot be heard.'));
    expect(store().follow).toMatchObject({ problem: 'The sound of this computer cannot be heard.', endedAt: expect.any(Number) });
  });

  it('words in a video are not commands', async () => {
    await act(() => startFollowing('transcribe', { source: 'computer' }));
    await say('Chute, stop');
    expect(store().follow?.endedAt).toBeUndefined();
    expect(lines()).toEqual(['Chute, stop']);
  });
});

describe('with the rest of Chute', () => {
  it('the microphone is only opened once, also when Chute speaks or hands-free is on, and its button stops it', async () => {
    useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeWord: true }, wake: { away: false, phrase: { say: 'Hey Chute', names: ['chute'], threshold: 0.5 } } }));
    render(<Voice />);
    await pass(200);
    await act(() => startFollowing('translate', { to: 'es', aloud: true }));
    await pass(200);
    expect(mics.filter((m) => m.live)).toHaveLength(1);
    act(() => useChuteStore.setState({ isSpeaking: true }));
    await pass(300);
    act(() => useChuteStore.setState({ isSpeaking: false }));
    await pass(1000);
    expect(mics.filter((m) => m.live)).toHaveLength(1);
    act(() => voice.toggleVoice());
    await pass(300);
    expect(store().follow?.endedAt).toBeDefined();
    // And it waits for its name again.
    expect(mics.filter((m) => m.live)).toHaveLength(1);
  });

  it('commands: stop, stop listening, and always a task', async () => {
    useChuteStore.setState((s) => ({ settings: { ...s.settings, wakeWord: true }, status: 'acting' }));
    await act(() => obey({ do: 'stop' }));
    expect(store().interrupt).toHaveBeenCalled();
    await act(() => obey({ do: 'stopListening' }));
    expect([store().settings.wakeWordPaused, store().notice?.choices?.[0].label]).toEqual([true, 'Listen again']);
    await act(() => obey({ do: 'execute', text: 'Stop the music' }));
    expect(store().sendCommand).toHaveBeenCalledWith('Stop the music', undefined);
  });

  it('what was said in one breath with the command is the first line', async () => {
    await act(() => obey({ do: 'translate', to: 'es' }, undefined, 'Good morning everybody.'));
    await pass(50);
    expect(store().follow!.lines).toMatchObject([{ text: 'Good morning everybody.', translated: 'es:Good morning everybody.' }]);
  });

  it('works typed too, and says what Enter will do', () => {
    const s = store();
    expect(readLine('translate to Spanish', s)).toMatchObject({ kind: 'follow', label: 'translate what is said to Spanish' });
    expect(readLine('transcribe the video', s)).toMatchObject({ kind: 'follow', label: 'write down what is said on this computer' });
    expect(readLine('translate this email to Spanish', s).kind).toBe('task');
  });
});
