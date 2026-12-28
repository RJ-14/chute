/** People in the settings, making a voice profile, and the question "was that you?". */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { readIntent } from '../src/renderer/intent';
import { listenLabel } from '../src/renderer/panels/listening';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { OWNER, SHARED, UNKNOWN } from '../src/shared/people';
import { sentencesFor } from '../src/shared/sentences';
import { Trouble, VoiceRequest, VoiceState } from '../src/shared/voice';

const { mics, taps } = vi.hoisted(() => ({ mics: [] as Array<{ id: string; open: boolean }>, taps: [] as Array<(a: Float32Array, b: Float32Array) => void> }));
vi.mock('../src/renderer/audio/microphone', () => ({
  microphoneName: async () => 'Headset',
  openMicrophone: async (_s: unknown, only?: { id: string }) => {
    const mic = { id: only?.id ?? 'chosen', open: true };
    mics.push(mic);
    return { raw: mic.id, stream: mic.id, failed: false, close: () => (mic.open = false) };
  },
}));
vi.mock('../src/renderer/audio/tap', () => ({ TAP_RATE: 16_000, tap: async (_a: unknown, _b: unknown, hear: (typeof taps)[number]) => (taps.push(hear), () => void taps.splice(taps.indexOf(hear), 1)) }));

const initial = useChuteStore.getState();
const s = () => useChuteStore.getState();
const anna = { id: 'anna', name: 'Anna', createdAt: 1 };
const memory = (id: string, content: string, of?: string) => ({ id, content, of, category: 'fact' as const, createdAt: 1, updatedAt: 1 });
let state: VoiceState;
let asked: VoiceRequest[];
let troubles: Array<Trouble | undefined>;
let refuses = false;
const bridge = {
  voices: vi.fn(async (r: VoiceRequest) => {
    asked.push(r);
    if (r.do === 'getModel') state = { ...state, model: 'ready' };
    if (r.do === 'getSeparator') {
      if (refuses) return { ok: false, error: 'No internet.' };
      state = { ...state, separator: 'ready' };
    }
    if (r.do === 'save') state = { ...state, profiles: { ...state.profiles, [r.member]: { seconds: 31, madeAt: 5 } } };
    if (r.do === 'removeAll') state = { ...state, model: 'none', profiles: {} };
    return { ok: true, state, ...(r.do === 'examine' && { trouble: troubles.shift() }) };
  }),
  savePerson: vi.fn(async (p: { id?: string; name?: string }) => (p.name === 'Anna' && !p.id && s().members.some((m) => m.name === 'Anna') ? { error: 'There already is somebody called Anna.' } : { members: p.id ? s().members.map((m) => (m.id === p.id ? { ...m, ...p } : m)) : [...s().members, { ...anna, ...p, id: 'new' }], byHand: s().byHand })),
  removePerson: vi.fn(async (id: string) => ({ members: s().members.filter((m) => m.id !== id), byHand: null })),
  choosePerson: vi.fn(async (byHand: string | null) => ({ members: s().members, byHand })),
  listMemories: vi.fn(async () => s().memories),
  shareMemory: vi.fn(async () => {}),
  deleteMemory: vi.fn(async () => ({ ok: true })),
  hearVoice: vi.fn(),
};
const update = vi.fn(async (patch: object) => useChuteStore.setState((x) => ({ settings: { ...x.settings, ...patch }, voices: { ...x.voices, on: (patch as { voiceRecognition?: boolean }).voiceRecognition ?? x.voices.on } })));

async function open(path: string[] = [], o: { members?: object[]; voices?: Partial<VoiceState>; panel?: 'people' | 'home' | 'known' } = {}) {
  state = { on: false, canKeep: true, separator: 'none', model: 'none', profiles: {}, ...o.voices };
  render(<HudApp />);
  await act(async () =>
    useChuteStore.setState((x) => ({
      updateSettings: update as never, members: (o.members ?? [{ id: OWNER, name: 'Sam', createdAt: 0 }, anna]) as never, voices: state,
      settings: { ...x.settings, setupDone: true, tour: 'done', voiceRecognition: state.on, voiceLanguage: 'nl-NL', voiceListenTo: state.on ? [OWNER] : 'everyone' },
      memories: [memory('1', 'Likes tea'), memory('2', 'The lamp is upstairs', SHARED), memory('3', 'Has a dog', 'anna')],
    })),
  );
  (window as unknown as { chute: unknown }).chute = bridge;
  await act(async () => s().openAt(o.panel ?? 'people', path));
}
const click = (name: string | RegExp, role = 'button') => act(async () => void fireEvent.click(screen.getByRole(role, { name })));
const type = (name: string, value: string) => act(async () => void fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } }));
/** A sentence, then silence. */
const read = () => act(async () => {
  for (const level of [...Array<number>(20).fill(0.2), ...Array<number>(9).fill(0)]) for (const hear of [...taps]) hear(new Float32Array(1600).fill(level), new Float32Array(1600).fill(level));
  await new Promise((r) => setTimeout(r, 0));
});

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  vi.clearAllMocks();
  asked = [];
  troubles = [];
  refuses = false;
  mics.length = taps.length = 0;
  useChuteStore.setState(initial, true);
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('people', () => {
  it('are listed, and somebody can be added, with a reason when that does not work', async () => {
    await open(['add']);
    await type('Name', 'Anna');
    await click('Add');
    expect(screen.getByRole('alert')).toHaveTextContent('There already is somebody called Anna.');
    await type('Name', 'Bo');
    await click('Add');
    expect(s().members.map((m) => m.name)).toEqual(['Sam', 'Anna', 'Bo']);
    expect(s().heights.people).toEqual(['new']);
  });

  it('have a page of their own; the owner’s is about the settings', async () => {
    await open(['anna']);
    await click(/^Language: Dutch/);
    await click('German', 'radio');
    expect(bridge.savePerson).toHaveBeenLastCalledWith({ id: 'anna', language: 'de-DE' });
    expect(update).not.toHaveBeenCalled();
    await act(async () => s().openAt('people', [OWNER]));
    await click(/^Language: Dutch/);
    await click('English', 'radio');
    expect(update).toHaveBeenLastCalledWith({ voiceLanguage: 'en-US' });
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('go for good after one question', async () => {
    await open(['anna']);
    await click('Remove Anna');
    expect(bridge.removePerson).not.toHaveBeenCalled();
    await click('Keep it');
    await click('Remove Anna');
    await click('Remove Anna');
    expect(bridge.removePerson).toHaveBeenCalledWith('anna');
    expect(s().members).toHaveLength(1);
  });

  it('can be chosen by hand, which shows in the bar', async () => {
    await open(['anna']);
    await click('Type as Anna');
    expect(s().byHand).toBe('anna');
    await click('As Anna');
    expect(s().byHand).toBeNull();
  });

  it('see their own memories there; the owner’s are elsewhere, and one click shares one', async () => {
    await open(['anna', 'facts']);
    expect(screen.getByText('Has a dog')).toBeInTheDocument();
    expect(screen.queryByText('Likes tea')).toBeNull();
    await act(async () => s().openAt('known', ['general']));
    expect(screen.getByText('Likes tea')).toBeInTheDocument();
    expect(screen.queryByText('Has a dog')).toBeNull();
    await act(async () => s().openAt('known', ['general', '1']));
    await click('Use it for everybody');
    expect(bridge.shareMemory).toHaveBeenCalledWith('1', true);
    await act(async () => s().openAt('known', ['general', '2']));
    await click('Only for me');
    expect(bridge.shareMemory).toHaveBeenLastCalledWith('2', false);
  });
});

describe('making a voice profile', () => {
  const start = async (who = OWNER) => {
    await open([who, 'voice']);
    await click('Let Chute learn it');
  };

  it('starts only after a yes, and records nothing before', async () => {
    await start();
    expect(screen.getByRole('button', { name: 'Start reading' })).toBeDisabled();
    expect([mics.length, asked.length]).toEqual([0, 0]);
    expect(screen.getByText(/30 MB/)).toBeInTheDocument();
    await click(/my own voice/, 'checkbox');
    await click('Start reading');
    expect(asked[0]).toEqual({ do: 'getModel' });
    await waitFor(() => expect(taps).toHaveLength(1));
    expect(mics.map((m) => m.id)).toEqual(['none', 'standard']);
  });

  it('six sentences in the person’s own language; a bad one is read again, with the reason', async () => {
    await start();
    await click(/my own voice/, 'checkbox');
    await click('Start reading');
    await waitFor(() => expect(taps).toHaveLength(1));
    const dutch = sentencesFor('nl-NL');
    expect(screen.getByText(dutch[0])).toBeInTheDocument();
    troubles = ['noisy', undefined];
    await read();
    expect(screen.getByRole('status')).toHaveTextContent('too much other sound');
    expect(screen.getByText(dutch[0])).toBeInTheDocument();
    await read();
    expect(screen.getByText(dutch[1])).toBeInTheDocument();
    for (let i = 0; i < 5; i++) await read();
    await waitFor(() => expect(asked.some((r) => r.do === 'save')).toBe(true));
    const saved = asked.find((r) => r.do === 'save') as Extract<VoiceRequest, { do: 'save' }>;
    expect([saved.member, saved.samples.length]).toEqual([OWNER, 6]);
    // The microphones that read are closed; the one of the meter is open.
    await waitFor(() => expect(mics.map((m) => [m.id, m.open])).toEqual([['none', false], ['standard', false], ['chosen', true]]));

    // Then Chute asks whom to listen to, and suggests only the one it learned.
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(expect.arrayContaining(['Only you', 'Everyone']));
    expect(screen.getByRole('button', { name: 'Only you' }).className).toBe('btn-primary');
    await click('Only you');
    expect(update).toHaveBeenLastCalledWith({ voiceRecognition: true, voiceListenTo: [OWNER] });
    expect(mics.every((m) => !m.open)).toBe(true);
  });

  it('for somebody else asks for them to be there, and suggests both', async () => {
    await open(['anna', 'voice'], { voices: { on: true, model: 'ready', profiles: { [OWNER]: { seconds: 30, madeAt: 1 } } } });
    await click('Let Chute learn it');
    await click('Anna is here and agrees.', 'checkbox');
    await click('Start reading');
    await waitFor(() => expect(taps).toHaveLength(1));
    for (let i = 0; i < 6; i++) await read();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Anna and you' }).className).toBe('btn-primary'));
  });

  it('closes the microphone when somebody walks away', async () => {
    await start();
    await click(/my own voice/, 'checkbox');
    await click('Start reading');
    await waitFor(() => expect(taps).toHaveLength(1));
    await act(async () => s().setExpandedPanel('none'));
    expect([mics.every((m) => !m.open), taps.length]).toEqual([true, 0]);
    expect(asked.some((r) => r.do === 'save')).toBe(false);
  });

  it('is not offered where the system encrypts nothing', async () => {
    await open([OWNER, 'voice'], { voices: { canKeep: false } });
    await click('Let Chute learn it');
    await click(/my own voice/, 'checkbox');
    expect(screen.getByRole('button', { name: 'Start reading' })).toBeDisabled();
    expect(screen.getByText(/does not encrypt/)).toBeInTheDocument();
  });
});

describe('making a voice better known', () => {
  const known = { on: true, model: 'ready' as const, profiles: { [OWNER]: { seconds: 30, madeAt: 1, learned: 12, samples: ['soft'] } } };

  it('says what it is made of, in the list too', async () => {
    await open([OWNER], { voices: known });
    expect(screen.getByText('Chute knows it, 1 sample, 12 moments learned')).toBeInTheDocument();
    await act(async () => s().openAt('people', [OWNER, 'voice']));
    expect(screen.getByText(/30 seconds read aloud.*Also softly\. Since then it learned from 12 moments of talking\./)).toBeInTheDocument();
  });

  it('forgets what it learned with one click, and removes a voice after one question', async () => {
    await open([OWNER, 'voice'], { voices: known });
    await click('Forget what it learned from talking');
    expect(asked).toEqual([{ do: 'forgetLearned', member: OWNER }]);
    await click('Remove this voice');
    expect(asked).toHaveLength(1);
    await click('Remove this voice');
    expect(asked.at(-1)).toEqual({ do: 'forget', member: OWNER });
  });

  it('a sample is two sentences in a situation, compared with the profile', async () => {
    await open([OWNER, 'voice'], { voices: known });
    await click('Add a sample');
    expect(screen.getByRole('button', { name: 'Start reading' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Softly.*this replaces it/ })).toBeInTheDocument();
    await click('From across the room', 'radio');
    expect(screen.getByText(/walk to the place/)).toBeInTheDocument();
    await click('Start reading');
    await waitFor(() => expect(taps).toHaveLength(1));
    expect(screen.getByText(/Read this aloud from across the room\. Sentence 1 of 2/)).toBeInTheDocument();
    await read();
    await read();
    await waitFor(() => expect(asked.at(-1)!.do).toBe('addSample'));
    expect(asked.filter((r) => r.do === 'examine').map((r) => (r as { adding?: string }).adding)).toEqual([OWNER, OWNER]);
    const added = asked.at(-1) as Extract<VoiceRequest, { do: 'addSample' }>;
    expect([added.member, added.about, added.samples.length]).toEqual([OWNER, 'far', 2]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a sample' })).toBeInTheDocument());
    expect(mics.every((m) => !m.open)).toBe(true);
  });

  it('reading again says what goes, and asks for the same yes', async () => {
    await open([OWNER, 'voice'], { voices: known });
    await click('Read the sentences again');
    expect(screen.getByText(/This starts over/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start reading' })).toBeDisabled();
  });

  it('has a switch, only where voices are recognized', async () => {
    await open(['voices'], { voices: known });
    await click(/gets to know these voices better/, 'switch');
    expect(update).toHaveBeenLastCalledWith({ voiceLearning: false });
    await act(async () => useChuteStore.setState((x) => ({ voices: { ...x.voices, on: false } })));
    expect(screen.queryByRole('switch', { name: /gets to know/ })).toBeNull();
  });
});

describe('the switch', () => {
  const two = { on: true, canKeep: true, separator: 'none' as const, model: 'ready' as const, profiles: { [OWNER]: { seconds: 30, madeAt: 1 }, anna: { seconds: 30, madeAt: 1 } } };

  it('turns all of it on and off, and says that the voices are kept', async () => {
    await open(['voices'], { voices: two });
    await click('Chute recognizes voices', 'switch');
    expect(update).toHaveBeenLastCalledWith({ voiceRecognition: false });
    expect(screen.getByText(/kept until you remove them/)).toBeInTheDocument();
    await click('Remove all voices');
    expect(asked).toEqual([]);
    await click('Remove all voices');
    expect(asked).toEqual([{ do: 'removeAll' }]);
    expect(s().voices.profiles).toEqual({});
  });

  it('whom Chute listens to is a sentence, also on the first page', async () => {
    await open([], { voices: two, panel: 'home' });
    await click(/^Whom Chute listens to: only you/);
    await click('Anna and you', 'radio');
    expect(update).toHaveBeenLastCalledWith({ voiceListenTo: [OWNER, 'anna'] });
    await act(async () => useChuteStore.setState({ voices: { ...two, on: false } }));
    await click(/^Whom Chute listens to: whoever talks/);
    expect([s().expandedPanel, s().heights.people]).toEqual(['people', ['voices']]);
  });

  it('separating has its own switch and download; when that fails it stays off, with the reason', async () => {
    await open(['voices'], { voices: two });
    const it = /takes your voice out of others/;
    expect(screen.getByRole('switch', { name: it })).not.toBeChecked();
    expect(screen.getByText(/78 MB/)).toBeInTheDocument();
    refuses = true;
    await click(it, 'switch');
    expect(screen.getByRole('alert')).toHaveTextContent('No internet.');
    expect(update).not.toHaveBeenCalled();
    refuses = false;
    await click(it, 'switch');
    expect(update).toHaveBeenLastCalledWith({ voiceSeparation: true });
    await click(it, 'switch');
    expect(update).toHaveBeenLastCalledWith({ voiceSeparation: false });
    expect(asked.filter((r) => r.do === 'getSeparator')).toHaveLength(2);
  });

  it('and is not there for everyone, nor to be used where it does not run', async () => {
    await open(['voices'], { voices: { ...two, separator: 'cannot' } });
    expect(screen.getByRole('switch', { name: /takes your voice out/ })).toBeDisabled();
    expect(screen.getByText('This does not run on this computer.')).toBeInTheDocument();
    await act(async () => update({ voiceListenTo: 'everyone' }));
    expect(screen.queryByRole('switch', { name: /takes your voice out/ })).toBeNull();
  });

  it('names people the way one says it', () => {
    const members = [{ id: OWNER, name: 'Sam', createdAt: 0 }, anna, { id: 'bo', name: 'Bo', createdAt: 0 }];
    expect([listenLabel('everyone', members), listenLabel([OWNER], members), listenLabel(['anna'], members), listenLabel([OWNER, 'anna', 'bo'], members)]).toEqual(['everyone', 'only you', 'only Anna', 'Anna, Bo and you']);
  });
});

describe('words', () => {
  it.each(['Only listen to me', 'listen to me only', 'Luister alleen naar mij', 'luister alleen nog naar mij.'])('"%s" makes it stricter', (said) => expect(readIntent(said, s().settings)).toMatchObject({ kind: 'setting', patch: { voiceListenTo: [OWNER] } }));
  it.each(['Listen to everyone', 'luister naar iedereen'])('"%s" only opens the page', (said) => expect(readIntent(said, s().settings)).toMatchObject({ kind: 'open', panel: 'people', path: ['voices'] }));

  it('mean nothing without a voice, and say so', async () => {
    await open();
    await act(async () => s().submit('only listen to me'));
    expect(update).not.toHaveBeenCalled();
    expect(s().notice?.text).toBe('For that Chute has to know your voice.');
  });

  it.each([['anna', 'Anna wants to talk slower. Do it?'], [UNKNOWN, 'Somebody wants to talk slower. Do it?']])('of %s about how Chute works wait for a yes on the screen', async (who, text) => {
    await open();
    await act(async () => s().submit('talk slower', { spoken: true, who }));
    expect(update).not.toHaveBeenCalled();
    expect(s().notice?.text).toBe(text);
    await click('Yes');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('of the owner work at once, as they did', async () => {
    await open();
    for (const o of [{}, { spoken: true }, { spoken: true, who: OWNER }]) await act(async () => s().submit('talk slower', o));
    expect(update).toHaveBeenCalledTimes(3);
  });
});

describe('was that you?', () => {
  it('shows the words with two buttons', async () => {
    await open();
    await act(async () => useChuteStore.setState({ expandedPanel: 'none', doubt: { text: 'Open the door', who: OWNER, until: Date.now() + 8000 } }));
    expect(screen.getByRole('dialog', { name: 'Was that you?' })).toHaveTextContent('“Open the door”');
    await click('Not me');
    expect(s().doubt).toBeNull();
    await act(async () => useChuteStore.setState({ doubt: { text: 'Open the door', who: 'anna', until: Date.now() + 8000 } }));
    const submit = vi.fn(async () => {});
    await act(async () => useChuteStore.setState({ submit: submit as never }));
    await click('That was Anna');
    expect(submit).toHaveBeenCalledWith('Open the door', { spoken: true, who: 'anna' });
  });
});
