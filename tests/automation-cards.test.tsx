/** What the user sees and presses for anything that happens later. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { OverlayApp } from '../src/renderer/overlay/OverlayApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { AudioClipRecorder } from '../src/renderer/audio/voicePipeline';
import { AutomationView, Card, CHECK_FIRST, Draft, Proposal, sentence } from '../src/shared/automation';
import { SessionStreamEvent } from '../src/shared/types';

type Store = ReturnType<typeof useChuteStore.getState>;
const initial = useChuteStore.getState();
const set = (patch: Partial<Store>) => act(() => useChuteStore.setState(patch));
const state = () => useChuteStore.getState();
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const typeLine = (value: string) => {
  fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value } });
  fireEvent.submit(screen.getByLabelText('What should Chute do?').closest('form')!);
};

const idle: Draft = { trigger: { kind: 'idle', minutes: 30 }, conditions: [], steps: [{ do: 'power', what: 'shutdown' }], oneTime: true, sendTo: [] };
const proposal = (draft: Draft, more: Partial<Proposal> = {}): Proposal => ({ id: 'p', draft, notes: [], ...more });
const view = (d: Partial<Draft>, more: Partial<AutomationView> = {}): AutomationView => {
  const draft: Draft = { trigger: { kind: 'daily', time: '20:00' }, conditions: [], steps: [{ do: 'remind', text: 'Stretch' }], oneTime: false, sendTo: [], ...d };
  return { id: 'a', state: 'on', failures: 0, createdAt: 0, runs: [], ...draft, sentence: sentence(draft, new Date()), ...more };
};
const reminder = (id: string, text: string, more = {}): Card => ({ id, kind: 'reminder', text, dueAt: Date.now(), late: false, ...more });

let api: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  api = {
    proposeAutomation: vi.fn(async () => ({ startedId: 'new' })), acceptAutomation: vi.fn(async () => ({})), refuseAutomation: vi.fn(async () => undefined),
    changeAutomation: vi.fn(async () => ({})), automationAction: vi.fn(async () => undefined), answerCard: vi.fn(async () => undefined), listAnswers: vi.fn(async () => []),
    removeAnswers: vi.fn(async () => []), setHudLevel: vi.fn(async () => state().settings), updateSettings: vi.fn(async (p: object) => ({ ...state().settings, ...p })),
  };
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, tour: 'done', dryRun: false, voiceFeedback: false, voiceChimesEnabled: false, askedLater: ['startup'] } }));
});
afterEach(cleanup);
/** After the page has started, so starting needs no full stand-in. */
const show = () => {
  const r = render(<HudApp />);
  (window as unknown as { chute: unknown }).chute = api;
  return r;
};

describe('a timer', () => {
  it('starts on Enter, says when, and Undo takes it away', async () => {
    show();
    typeLine('remind me to call Tom in an hour');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^I will remind you (today|tomorrow) at \d\d:\d\d\.$/));
    expect(api.proposeAutomation).toHaveBeenCalledWith(expect.objectContaining({ steps: [{ do: 'remind', text: 'Call Tom' }] }));
    click('Undo');
    await waitFor(() => expect(api.automationAction).toHaveBeenCalledWith('new', 'remove'));
  });

  it('"cancel the timer" cancels the only one, and opens the list when there are more', async () => {
    show();
    const one = view({ trigger: { kind: 'once', at: Date.now() + 60_000 }, oneTime: true }, { id: 'one' });
    set({ automations: [one, view({})] });
    typeLine('cancel the timer');
    await waitFor(() => expect(api.automationAction).toHaveBeenCalledWith('one', 'remove'));
    set({ automations: [one, { ...one, id: 'two' }] });
    typeLine('cancel the timer');
    await waitFor(() => expect(state().expandedPanel).toBe('automations'));
  });
});

describe('something that acts', () => {
  it('starts only after the yes, with what was changed on the card', async () => {
    show();
    set({ settings: { ...state().settings, dryRun: true } });
    set({ proposals: [proposal(idle, { notes: ['Another app keeps the screen on right now, so this waits for it.'] })] });
    const card = screen.getByRole('dialog', { name: 'Start this automation?' });
    expect(card).toHaveTextContent('When nothing has happened for 30 minutes, shut down the computer.');
    expect(card).toHaveTextContent('Another app keeps the screen on right now');
    expect(api.acceptAutomation).not.toHaveBeenCalled();
    click('How long: 30 minutes');
    fireEvent.click(screen.getByRole('radio', { name: '1 hour' }));
    click('When an app keeps the screen on: waits');
    fireEvent.click(screen.getByRole('radio', { name: /goes ahead anyway/ }));
    expect(card).not.toHaveTextContent('Another app keeps the screen on right now');
    click('Start it and let Chute click and type');
    await waitFor(() => expect(api.acceptAutomation).toHaveBeenCalledWith('p', { ...idle, trigger: { kind: 'idle', minutes: 60, evenIfAwake: true } }));
  });

  it('says that Chute will click and type, also when preview was chosen after the card came', () => {
    show();
    set({ proposals: [proposal(idle)] });
    expect(screen.getByRole('button', { name: 'Start it' })).toBeInTheDocument();
    set({ settings: { ...state().settings, dryRun: true } });
    expect(screen.getByRole('button', { name: 'Start it and let Chute click and type' })).toBeInTheDocument();
  });

  it('does not take a moment that has passed', () => {
    show();
    set({ proposals: [proposal({ ...idle, trigger: { kind: 'once', at: Date.now() + 3_600_000 } })] });
    click(/^Moment: /);
    expect(screen.getByLabelText('Moment')).toHaveAttribute('min', expect.stringMatching(/^\d{4}-\d\d-\d\dT/));
  });

  it('every part of the sentence can be changed', () => {
    show();
    const draft: Draft = {
      trigger: { kind: 'weekly', days: [1], time: '09:00' }, conditions: [{ kind: 'running', app: 'Mail', is: true }], oneTime: false, sendTo: ['Noor'],
      steps: [{ do: 'task', prompt: 'Mail the plan to Noor' }, { do: 'open', target: 'Notes', afterMinutes: 5 }],
    };
    set({ proposals: [proposal(draft)] });
    const card = screen.getByRole('dialog', { name: 'Start this automation?' });
    expect(card).toHaveTextContent('Every Monday at 09:00, only if Mail is open, do “Mail the plan to Noor” and 5 minutes later open Notes.');
    expect(card).toHaveTextContent('It writes to Noor without asking.');
    click('Time: 09:00');
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '10:30' } });
    click('OK');
    click('Days: Monday');
    click('Friday');
    click('Condition 1: if Mail is open');
    fireEvent.click(screen.getByRole('radio', { name: 'Always' }));
    click('Step 2: Notes');
    fireEvent.change(screen.getByLabelText('Step 2'), { target: { value: 'Agenda' } });
    click('OK');
    click('Writing to Noor: Noor');
    fireEvent.click(screen.getByRole('radio', { name: 'asks first' }));
    click('Start it');
    expect(api.acceptAutomation).toHaveBeenCalledWith('p', {
      ...draft, trigger: { kind: 'weekly', days: [1, 5], time: '10:30' }, conditions: [], sendTo: [], steps: [draft.steps[0], { do: 'open', target: 'Agenda', afterMinutes: 5 }],
    });
  });

  it('leaves no old message behind', async () => {
    show();
    set({ notice: { text: 'I will remind you today at 15:42.' }, run: { prompt: 'x', steps: [], outcome: { ok: true, text: CHECK_FIRST, sessionId: 's', undoable: [], dryRun: false, actionsCount: 0 } } });
    set({ proposals: [proposal(idle)] });
    expect(screen.queryByText('I will remind you today at 15:42.')).toBeNull();
    expect(screen.queryByText(CHECK_FIRST)).toBeNull();
    click('Start it');
    await waitFor(() => expect(state()).toMatchObject({ run: null, notice: { text: 'It is on.' } }));
    act(() => state().applyAutomations({ automations: [], proposals: [], cards: [reminder('1', 'Call Tom')] }));
    expect(state().notice).toBeNull();
  });

  it('says so when it cannot start, and who asks', async () => {
    show();
    api.acceptAutomation.mockResolvedValue({ error: 'There is no folder X.' });
    set({ proposals: [proposal(idle, { fromProgram: true })] });
    expect(screen.getByText('Another program asks for this. Start it?')).toBeInTheDocument();
    click('Start it');
    expect(await screen.findByRole('alert')).toHaveTextContent('There is no folder X.');
    click('Not now');
    expect(api.refuseAutomation).toHaveBeenCalledWith('p');
  });
});

describe('cards', () => {
  it('come one after the other, the urgent one first, and leave the keyboard where it is', async () => {
    show();
    const input = screen.getByLabelText('What should Chute do?');
    input.focus();
    set({ cards: [reminder('1', 'Call Tom'), { id: '2', kind: 'power', text: 'Shutting down the computer', endsAt: Date.now() + 60_000 }] });
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole('alert')).toHaveTextContent(/Shutting down the computer in (60|59) s/);
    click('Stop');
    expect(api.answerCard).toHaveBeenCalledWith('2', 'stop');
    expect(screen.getByRole('alert')).toHaveTextContent('Call Tom');
    click('In 10 minutes');
    expect(api.answerCard).toHaveBeenCalledWith('1', 'later');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a question is answered with the keyboard', async () => {
    show();
    set({ cards: [{ id: 'q', kind: 'question', question: 'How do you feel?', dueAt: Date.now() - 3 * 3_600_000, late: true }] });
    expect(screen.getByText(/^This was for (today|yesterday) at/)).toBeInTheDocument();
    const field = screen.getByLabelText('Your answer');
    fireEvent.change(field, { target: { value: 'Fine' } });
    fireEvent.submit(field.closest('form')!);
    expect(api.answerCard).toHaveBeenCalledWith('q', 'Fine');
    await waitFor(() => expect(api.listAnswers).toHaveBeenCalled());
  });

  it('about to start, and what went wrong', () => {
    show();
    set({ cards: [{ id: 's', kind: 'starting', text: 'do “Tidy up”', endsAt: Date.now() + 10_000 }] });
    click('Wait');
    expect(api.answerCard).toHaveBeenCalledWith('s', 'wait');
    set({ cards: [{ id: 'x', kind: 'paused', text: 'It is paused', automationId: 'a' }] });
    click('Switch on again');
    expect(api.answerCard).toHaveBeenCalledWith('x', 'on');
    set({ cards: [{ id: 'y', kind: 'missed', text: 'It was skipped', automationId: 'a' }] });
    click('Run now');
    expect(api.answerCard).toHaveBeenCalledWith('y', 'again');
  });

  it('an orb unrolls for them and rolls up again', async () => {
    show();
    const setHudLevel = vi.fn(async (hudLevel: string) => void useChuteStore.setState((s) => ({ settings: { ...s.settings, hudLevel: hudLevel as never } })));
    set({ setHudLevel: setHudLevel as never, settings: { ...state().settings, hudLevel: 'edge-pill' } });
    set({ cards: [reminder('1', 'Call Tom')] });
    await waitFor(() => expect(setHudLevel).toHaveBeenLastCalledWith('full'));
    set({ cards: [] });
    await waitFor(() => expect(setHudLevel).toHaveBeenLastCalledWith('edge-pill'));
  });

  it('the countdown is large on the whole screen', () => {
    let tell: (s: object) => void = () => {};
    (window as unknown as { chute: unknown }).chute = { onOverlayUpdate: () => () => {}, onAutomationsChanged: (cb: typeof tell) => ((tell = cb), () => {}) };
    render(<OverlayApp />);
    act(() => tell({ automations: [], proposals: [], cards: [{ id: 'c', kind: 'power', text: 'Shutting down the computer', endsAt: Date.now() + 30_000 }] }));
    expect(screen.getByText('30')).toBeInTheDocument();
    act(() => tell({ automations: [], proposals: [], cards: [] }));
    expect(screen.queryByText('Shutting down the computer')).toBeNull();
  });
});

describe('while an automation works', () => {
  const event = (patch: Partial<SessionStreamEvent>): SessionStreamEvent => ({ sessionId: 's', status: 'thinking', mode: 'hybrid', timestamp: 0, automation: 'Every day at 09:00, do “Tidy up”.', ...patch });
  const mine = { prompt: 'Mine', steps: [], outcome: { ok: true, text: 'My result', sessionId: 'm', undoable: [], dryRun: false, actionsCount: 0 } };

  it('shows its steps, and afterwards your own result again', () => {
    show();
    set({ run: mine });
    act(() => state().applyStreamEvent(event({ headline: 'Tidying', step: 1 })));
    expect(screen.getByText('Tidying')).toBeInTheDocument();
    act(() => state().applyStreamEvent(event({ status: 'error', message: 'no' })));
    expect(state()).toMatchObject({ run: mine, status: 'idle' });
  });

  it('what you type is a new task, not a change to the automation', async () => {
    show();
    Object.assign(api, { steerSession: vi.fn(async () => undefined), sendCommand: vi.fn(() => new Promise(() => {})) });
    act(() => state().applyStreamEvent(event({ headline: 'Tidying', step: 1 })));
    click('Do something else');
    expect(screen.queryByRole('button', { name: 'Change now' })).toBeNull();
    const field = screen.getByLabelText('What should Chute do?');
    fireEvent.change(field, { target: { value: 'Open my calendar' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(() => expect(api.sendCommand).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Open my calendar' })));
    expect(api.steerSession).not.toHaveBeenCalled();
  });

  it('what you say is a new task too', async () => {
    show();
    Object.assign(api, { steerSession: vi.fn(async () => undefined), sendCommand: vi.fn(() => new Promise(() => {})), setCaption: vi.fn(async () => undefined) });
    vi.spyOn(AudioClipRecorder.prototype, 'recordAndTranscribe').mockResolvedValue({ outcome: 'spoken', text: 'Open my calendar' } as never);
    act(() => state().applyStreamEvent(event({ headline: 'Tidying', step: 1 })));
    click('Start voice input');
    await waitFor(() => expect(api.sendCommand).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Open my calendar' })));
    expect(api.steerSession).not.toHaveBeenCalled();
  });

  it('does not touch the task you started meanwhile', () => {
    show();
    set({ status: 'thinking', run: { prompt: 'Mine', steps: [] } });
    act(() => state().applyStreamEvent(event({ status: 'interrupted' })));
    expect(state()).toMatchObject({ status: 'thinking', run: { prompt: 'Mine' } });
  });
});

describe('starting Chute', () => {
  it('works without the automations when those cannot be read', async () => {
    const settings = { ...state().settings, activeMode: 'fast-path' };
    const page: Record<string, unknown> = {
      getSettings: async () => settings, getAutomations: async () => Promise.reject(new Error('broken')), listAnswers: async () => Promise.reject(new Error('broken')),
    };
    (window as unknown as { chute: unknown }).chute = new Proxy(page, { get: (t, k: string) => t[k] ?? (async () => (/^(list|get(Failover|LocalModelCatalog))/.test(k) ? [] : null)) });
    await act(() => state().hydrate());
    expect(state()).toMatchObject({ settings: { activeMode: 'fast-path' }, automations: [], answers: [] });
  });
});

describe('starting with the computer', () => {
  it('is asked once, when something has to last', async () => {
    show();
    set({ settings: { ...state().settings, askedLater: [] } });
    set({ automations: [view({ trigger: { kind: 'once', at: Date.now() + 60_000 }, oneTime: true })] });
    expect(screen.queryByText('Start Chute with the computer?')).toBeNull();
    set({ automations: [view({})] });
    expect(screen.getByText('Start Chute with the computer?')).toBeInTheDocument();
    click('Not now');
    await waitFor(() => expect(state().settings.askedLater).toContain('startup'));
    expect(screen.queryByText('Start Chute with the computer?')).toBeNull();
  });
});

describe('the list', () => {
  const run = { id: 'r', automationId: 'a', trigger: 'Every day at 20:00', dueAt: 0, startedAt: Date.now() - 3_600_000, state: 'failed' as const, step: 0, results: ['Opened Mail'], note: 'No model answered' };

  it('shows each as its sentence, with what it did', async () => {
    show();
    set({ automations: [view({}, { state: 'paused', id: 'b', reason: 'It failed three times in a row.' }), view({}, { runs: [run], nextAt: Date.now() + 2 * 3_600_000 })] });
    typeLine('automations');
    await waitFor(() => expect(screen.getByLabelText('Where you are')).toHaveTextContent('Automations'));
    const [first] = screen.getAllByRole('button', { name: /Every day at 20:00, remind you: Stretch/ });
    fireEvent.click(first);
    expect(screen.getByText(/^Next: (today|tomorrow) at/)).toBeInTheDocument();
    click('Pause');
    expect(api.automationAction).toHaveBeenCalledWith('a', 'paused');
    click('Run now');
    expect(api.automationAction).toHaveBeenCalledWith('a', 'run');
    fireEvent.click(screen.getByRole('button', { name: /No model answered/ }));
    expect(screen.getByText('Set off by: Every day at 20:00')).toBeInTheDocument();
    expect(within(screen.getByRole('list')).getByText('Opened Mail')).toBeInTheDocument();
  });

  it('home says how many there are and what comes next', () => {
    show();
    set({ expandedPanel: 'home', automations: [view({}, { nextAt: Date.now() + 26 * 3_600_000 })] });
    expect(screen.getByRole('button', { name: /^Automations ?1 on, next / })).toBeInTheDocument();
  });

  it('answers are kept by question and can be removed', async () => {
    show();
    const answers = [{ id: '1', automationId: 'a', question: 'How do you feel?', answer: 'Fine', at: Date.now() }, { id: '2', automationId: 'a', question: 'How do you feel?', answer: 'Tired', at: Date.now() - 86_400_000 }];
    api.listAnswers.mockResolvedValue(answers);
    set({ answers });
    typeLine('memory');
    fireEvent.click(await screen.findByRole('button', { name: /Your answers/ }));
    fireEvent.click(screen.getByRole('button', { name: /How do you feel\?.*2 answers/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tired/ }));
    click('Remove');
    await waitFor(() => expect(api.removeAnswers).toHaveBeenCalledWith(['2']));
  });
});
