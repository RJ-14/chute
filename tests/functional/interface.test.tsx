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
  settings({ setupDone: true });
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

describe('panels', () => {
  it('opens every section and tab', () => {
    render(<HudApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Open activity and settings' }));
    const nav = screen.getByRole('navigation');
    const expected: Record<string, string[]> = {
      Activity: [], Behaviour: [], Appearance: [], Voice: [], Models: ['Order', 'Keys', 'On this computer'],
      Knowledge: ['Skills', 'Memory', 'Tools'], System: [], Details: ['Speed and tokens', 'What Chute sees'],
    };
    for (const [section, tabs] of Object.entries(expected)) {
      fireEvent.click(within(nav).getByRole('button', { name: section }));
      expect(within(nav).getByRole('button', { name: section })).toHaveAttribute('aria-current', 'page');
      for (const tab of tabs) {
        fireEvent.click(screen.getByRole('tab', { name: tab }));
        expect(screen.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      }
    }
  });

  it('finds a setting by typing and goes there', () => {
    render(<HudApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Open activity and settings' }));
    fireEvent.change(screen.getByLabelText('Find a setting'), { target: { value: 'ollama' } });
    fireEvent.click(screen.getByRole('button', { name: /Models on this computer/ }));
    expect(screen.getByRole('tab', { name: 'On this computer' })).toHaveAttribute('aria-selected', 'true');
  });

  it('changes safety settings and the orb', () => {
    render(<HudApp />);
    set({ expandedPanel: 'behaviour' });
    fireEvent.click(screen.getByRole('switch', { name: /Ask before sending/ }));
    expect(useChuteStore.getState().settings.confirmRisky).toBe(false);
    set({ expandedPanel: 'appearance' });
    fireEvent.click(screen.getByRole('radio', { name: /Cyber Neko/ }));
    expect(useChuteStore.getState().settings.orbStyle).toBe('cyber-cat');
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

  it('runs a shortcut when its name is said', async () => {
    set({ shortcuts: [{ id: 'k', name: 'Invoices', prompt: 'Rename the invoices', steps: [], createdAt: 0, runs: 0 }] });
    await act(() => useChuteStore.getState().sendCommand('invoices.'));
    expect(useChuteStore.getState().run?.prompt).toBe('Rename the invoices');
  });
});

describe('first start', () => {
  it('shows the checks once', async () => {
    settings({ setupDone: false });
    render(<HudApp />);
    expect(screen.getByLabelText('Set up Chute')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start using Chute' }));
    await waitFor(() => expect(screen.queryByLabelText('Set up Chute')).toBeNull());
  });
});
