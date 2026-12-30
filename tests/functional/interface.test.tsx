import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../../src/renderer/hud/HudApp';
import { advanceRun, useChuteStore } from '../../src/renderer/store/useChuteStore';
import { AgentQuestion, AppSettings } from '../../src/shared/types';

const initial = useChuteStore.getState();
const set = (patch: Partial<ReturnType<typeof useChuteStore.getState>>) => act(() => useChuteStore.setState(patch));
const settings = (patch: Partial<AppSettings>) => set({ settings: { ...useChuteStore.getState().settings, ...patch } });

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  settings({ setupDone: true, tour: 'done' });
});
afterEach(cleanup);

describe('bar and orb', () => {
  it('rolls up into the orb and back, and a second click during the move is honoured', async () => {
    const { container } = render(<HudApp />);
    const orb = () => screen.getByRole('button', { name: /Chute Orb/ });
    expect(screen.getByLabelText('What should Chute do?')).toBeInTheDocument();
    fireEvent.click(orb());
    await waitFor(() => expect(container.querySelector('[data-morph=orb]')).toBeTruthy());
    expect(screen.queryByLabelText('What should Chute do?')).toBeNull();
    fireEvent.click(orb());
    fireEvent.click(orb());
    fireEvent.click(orb());
    await waitFor(() => expect(container.querySelector('[data-morph=bar]')).toBeTruthy());
    expect(screen.getByLabelText('What should Chute do?')).toBeInTheDocument();
  });

  it('unrolls for a question and rolls up again after the answer while the task goes on', async () => {
    const { container } = render(<HudApp />);
    await act(() => useChuteStore.getState().setHudLevel('edge-pill'));
    const q: AgentQuestion = { id: 'q', sessionId: 's', question: 'Which account?', suggestions: ['Work', 'Home'], kind: 'choice' } as AgentQuestion;
    set({ pendingQuestion: q, status: 'question' });
    expect(await screen.findByText('Which account?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Work' }));
    set({ pendingQuestion: null, status: 'thinking' });
    await waitFor(() => expect(container.querySelector('[data-morph=orb]')).toBeTruthy());
  });
});

describe('the sentences', () => {
  const store = () => useChuteStore.getState();
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open what Chute can do and may do' }));
  const phrase = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}:`) });

  it.each([
    ['Clicking and typing', 'only shows what it would do', { dryRun: true }],
    ['Level', 'Permissive', { level: 'permissive' }],
    ['What Chute looks at', 'only a picture of the screen', { activeMode: 'live-stream' }],
    ['Checking the result', 'does not check', { verifierEnabled: false }],
    ['Most steps', '20 steps', { maxAgentSteps: 20 }],
    ['While working', 'every action', { verbosity: 'detailed' }],
    ['The bar while working', 'rolls up into the orb', { autoOrbMode: true }],
    ['Captions', 'no captions', { liveCaptionsEnabled: false }],
    ['Orb style', 'Cyber Neko', { orbStyle: 'cyber-cat' }],
    ['Size', 'very large', { size: 'larger' }],
    ['Speaking', 'stays silent', { voiceFeedback: false }],
  ])('%s can be changed in its sentence', async (name, choice, patch) => {
    settings({ dryRun: false });
    render(<HudApp />);
    open();
    fireEvent.click(phrase(name));
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(choice) }));
    await waitFor(() => expect(store().settings).toMatchObject(patch));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.activeElement).toBe(phrase(name));
  });

  it('works without a limit only after every box is ticked', async () => {
    settings({ maxAgentSteps: 12 });
    render(<HudApp />);
    open();
    const ask = () => {
      fireEvent.click(phrase('Most steps'));
      fireEvent.click(screen.getByRole('radio', { name: /^No limit/ }));
      return screen.getByRole('button', { name: 'Take the limit away' });
    };
    expect(ask()).toBeDisabled();
    const boxes = () => within(screen.getByRole('group', { name: 'Without a limit' })).getAllByRole('checkbox');
    expect(boxes()).toHaveLength(3);
    boxes().slice(1).forEach((b) => fireEvent.click(b));
    expect(screen.getByRole('button', { name: 'Take the limit away' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(store().settings.maxAgentSteps).toBe(12);

    ask();
    boxes().forEach((b) => fireEvent.click(b));
    fireEvent.click(screen.getByRole('button', { name: 'Take the limit away' }));
    await waitFor(() => expect(store().settings.maxAgentSteps).toBe(0));
    expect(phrase('Most steps')).toHaveTextContent('goes on without a limit');
    fireEvent.click(phrase('Most steps'));
    fireEvent.click(screen.getByRole('radio', { name: '20 steps' }));
    await waitFor(() => expect(store().settings.maxAgentSteps).toBe(20));
  });

  it('Escape closes only the choices, arrows move through them', () => {
    render(<HudApp />);
    open();
    fireEvent.click(phrase('While working'));
    const chosen = document.activeElement!;
    expect(chosen).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(chosen, { key: 'ArrowRight' });
    expect(document.activeElement).not.toBe(chosen);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(store().expandedPanel).toBe('home');
  });

  it('opens every subject', () => {
    render(<HudApp />);
    for (const [name, panel] of [['What Chute did', 'did'], ['Skills', 'skills'], ['What Chute knows', 'known'], ['Connected tools', 'tools'], ['Thinking and voice', 'thinking'], ['This computer', 'computer']]) {
      set({ expandedPanel: 'home' });
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
      expect(store().expandedPanel).toBe(panel);
      expect(screen.getByRole('slider', { name: 'Height' })).toBeInTheDocument();
    }
  });

  it('finds a setting by typing and goes there', () => {
    render(<HudApp />);
    open();
    fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value: 'ollama' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(store()).toMatchObject({ expandedPanel: 'thinking', heights: { thinking: ['local'] } });
  });

  it('changes a setting from the closed bar, says so, and can take it back', async () => {
    render(<HudApp />);
    const input = screen.getByLabelText('What should Chute do?');
    fireEvent.change(input, { target: { value: 'captions off' } });
    expect(screen.getByText('Enter: turn captions off')).toBeInTheDocument();
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText('Captions are off.')).toBeInTheDocument();
    expect(store().settings.liveCaptionsEnabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(store().settings.liveCaptionsEnabled).toBe(true));
  });

  it('shows, adds, changes and strikes out app rules', () => {
    const saveRule = vi.fn(async () => undefined);
    const removeRule = vi.fn(async () => undefined);
    render(<HudApp />);
    set({ saveRule, removeRule, rules: [{ id: 'r', target: 'Mail', ability: 'send', answer: 'yes', recipient: 'noor@x.nl', source: 'learned', createdAt: 0 }] });
    open();
    expect(screen.getByText('learned')).toBeInTheDocument();
    fireEvent.click(phrase('Mail'));
    fireEvent.click(screen.getByRole('radio', { name: /asks before sending to noor@x.nl/ }));
    expect(saveRule).toHaveBeenCalledWith({ target: 'Mail', ability: 'send', answer: 'ask', recipient: 'noor@x.nl' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the rule for Mail' }));
    expect(removeRule).toHaveBeenCalledWith('r');
    fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
    fireEvent.change(screen.getByLabelText('App or website'), { target: { value: 'Excel' } });
    fireEvent.change(screen.getByLabelText('What it is about'), { target: { value: 'act' } });
    fireEvent.click(screen.getByRole('radio', { name: 'never clicks and types' }));
    expect(saveRule).toHaveBeenLastCalledWith({ target: 'Excel', ability: 'act', answer: 'never' });
  });
});

describe('approval', () => {
  const ask = (approval: AgentQuestion['approval']) => {
    const answerQuestion = vi.fn(async () => undefined);
    render(<HudApp />);
    set({
      answerQuestion,
      pendingQuestion: { id: 'a', sessionId: 's', question: 'Send this message?', suggestions: [], kind: 'approval', approval, createdAt: 0 } as AgentQuestion,
    });
    return answerQuestion;
  };

  it('sends the draft as it is, or as you changed it', async () => {
    const answer = ask({ risk: 'send', app: 'Mail', draft: 'See you Monday' });
    const box = screen.getByLabelText('Text that will be sent');
    expect(box).toHaveValue('See you Monday');
    fireEvent.change(box, { target: { value: 'See you Tuesday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send my version' }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith('a', '__edit__:See you Tuesday'));
  });

  it('is not approved by a stray key', () => {
    const answer = ask({ risk: 'pay' });
    for (const key of ['y', '1', 'Enter']) fireEvent.keyDown(document.body, { key });
    expect(answer).not.toHaveBeenCalled();
  });

  it('typing y in the draft does not approve it', () => {
    const answer = ask({ risk: 'send', draft: 'Ok' });
    fireEvent.keyDown(screen.getByLabelText('Text that will be sent'), { key: 'y' });
    expect(answer).not.toHaveBeenCalled();
  });

  it('keeps it when declined', async () => {
    const answer = ask({ risk: 'delete' });
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith('a', '__cancel__'));
  });
});

describe('a run', () => {
  it('collects steps and actions in order and ignores technical progress', () => {
    const base = { sessionId: 's', mode: 'hybrid' as const, timestamp: 0 };
    let run = advanceRun({ prompt: 'x', steps: [] }, { ...base, status: 'thinking', message: 'Asking Groq' });
    expect(run!.steps).toEqual([]);
    run = advanceRun(run, { ...base, status: 'thinking', headline: 'Open the', step: 1, app: 'Mail' });
    run = advanceRun(run, { ...base, status: 'thinking', headline: 'Open the mail', step: 1 });
    run = advanceRun(run, {
      ...base, status: 'acting',
      action: { id: '1', action: { type: 'click', x: 1, y: 1, label: 'Inbox' }, status: 'executed', durationMs: 1 },
    } as Parameters<typeof advanceRun>[1]);
    expect(run).toMatchObject({ app: 'Mail', steps: [{ headline: 'Open the mail', actions: [{ text: 'Click “Inbox”' }] }] });
  });

  it('offers undo and saving when done', async () => {
    const undoLastRun = vi.fn(async () => undefined);
    const saveShortcut = vi.fn(async () => undefined);
    render(<HudApp />);
    set({
      undoLastRun, saveShortcut,
      run: {
        prompt: 'Rename the invoices', steps: [{ step: 1, headline: 'Rename', actions: [] }],
        outcome: { ok: true, text: 'Renamed 4 files.', sessionId: 's', undoable: ['Renamed files'], dryRun: false, actionsCount: 4 },
      },
    });
    expect(screen.getByText('Renamed 4 files.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undoLastRun).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save as shortcut' }));
    fireEvent.change(screen.getByLabelText('Shortcut name'), { target: { value: 'Invoices' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Say “Invoices”/)).toBeInTheDocument();
    expect(saveShortcut).toHaveBeenCalledWith('Invoices', { sessionId: 's', prompt: 'Rename the invoices' });
  });

  describe('that changed something', () => {
    const change = (id: string, text: string, undoable = true) => ({ id, text, undoable, why: undoable ? undefined : 'A sent message cannot be called back' });
    const done = (changes: object[], more: object = {}) =>
      set({ run: { prompt: 'x', app: 'Mail', steps: [{ step: 1, headline: 'x', actions: [] }], outcome: { ok: true, text: 'Done.', sessionId: 's', undoable: [], changes, dryRun: false, actionsCount: 1, ...more } } as never });

    it('is told in one sentence, with a phrase per change', () => {
      const undoLastRun = vi.fn(async () => undefined);
      render(<HudApp />);
      set({ undoLastRun });
      done([change('1', 'saved plan.md'), change('2', 'typed in Mail'), change('3', 'sent a message to Noor in Mail', false)]);
      expect(screen.getByLabelText('What changed')).toHaveTextContent('Chute saved plan.md, typed in Mail and sent a message to Noor in Mail.');
      expect(screen.queryByRole('button', { name: /sent a message/ })).toBeNull();
      expect(screen.getByTitle('A sent message cannot be called back')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo: saved plan.md' }));
      expect(undoLastRun).toHaveBeenCalledWith('1');
    });

    it('is one line when there is a lot, and leads to the steps', () => {
      render(<HudApp />);
      done(Array.from({ length: 7 }, (_, i) => change(String(i), 'typed in Mail')));
      expect(screen.getByText(/Made 7 changes in Mail\./)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));
      expect(useChuteStore.getState()).toMatchObject({ expandedPanel: 'did', heights: { did: ['s'] } });
    });

    it('adds nothing to a plain answer', () => {
      render(<HudApp />);
      done([]);
      expect(screen.queryByLabelText('What changed')).toBeNull();
    });

    it('asks once whether it may stop asking', () => {
      const answerSuggestion = vi.fn(async () => undefined);
      render(<HudApp />);
      set({ answerSuggestion });
      done([], { suggestion: { id: 'g', text: 'You approved the last 3 messages to Noor in Mail. Stop asking there?' } });
      fireEvent.click(screen.getByRole('button', { name: 'Keep asking' }));
      expect(answerSuggestion).toHaveBeenCalledWith('g', false);
    });
  });

  it('runs a shortcut when its name is said', async () => {
    set({ shortcuts: [{ id: 'k', name: 'Invoices', prompt: 'Rename the invoices', steps: [], createdAt: 0, runs: 0 }] });
    await act(() => useChuteStore.getState().sendCommand('invoices.'));
    expect(useChuteStore.getState().run?.prompt).toBe('Rename the invoices');
  });
});
