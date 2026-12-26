/** What the user sees of it: that Chute learned, that it helps, and everything it kept. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { LearnedTask } from '../src/shared/types';

const initial = useChuteStore.getState();
const task: LearnedTask = { id: 't', goal: 'Export the report', steps: ['In Writer: Click “File”', 'Click “Export”'], sessionId: 's', runs: 3, misses: 0, firstMs: 95_000, lastMs: 20_000, createdAt: 1, lastUsedAt: 2 };
const api = { listLearned: vi.fn(async () => [task]), forgetLearned: vi.fn(async () => []), listAnswers: vi.fn(async () => []) };
const set = (patch: Partial<typeof initial>) => act(() => useChuteStore.setState(patch));
const show = () => {
  render(<HudApp />);
  (window as unknown as { chute: unknown }).chute = api;
};

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  vi.clearAllMocks();
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, setupDone: true, tour: 'done' } }));
});
afterEach(() => (cleanup(), delete (window as unknown as { chute?: unknown }).chute));

const learned = (sessionId: string) => act(async () => useChuteStore.getState().applyStreamEvent({ sessionId, status: 'idle', mode: 'hybrid', timestamp: 0, learned: 'Chute learned how to do this.' }));
const outcome = (sessionId: string) => ({ prompt: 'Export the report', steps: [], outcome: { ok: true, text: 'Exported.', sessionId, undoable: [], dryRun: false, actionsCount: 2 } });

describe('Chute learns', () => {
  it('says so with the result, whichever comes first, and only with its own', async () => {
    show();
    await learned('s');
    expect(screen.queryByText(/Chute learned/)).toBeNull();
    set({ run: outcome('s') });
    expect(screen.getByText('Chute learned how to do this.')).toBeInTheDocument();
    set({ run: outcome('other') });
    expect(screen.queryByText(/Chute learned/)).toBeNull();
  });

  it('news about learning does not end the task that is running', async () => {
    show();
    set({ status: 'acting', run: { prompt: 'Next', steps: [] } });
    await learned('s');
    expect(useChuteStore.getState()).toMatchObject({ status: 'acting', run: { prompt: 'Next' } });
  });

  it('shows what it kept, and forgets it', async () => {
    show();
    set({ expandedPanel: 'known' });
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Tasks it learned/ }));
    fireEvent.click(document.querySelector('[data-stop="t"]') ?? screen.queryByRole('button', { name: /Export the report/ })!);
    expect(screen.getByText('Click “Export”')).toBeInTheDocument();
    expect(screen.getByText(/1 minute 35 seconds the first time, 20 seconds the last time/)).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Forget this' })));
    expect(api.forgetLearned).toHaveBeenCalledWith('t');
    expect(useChuteStore.getState().learnedTasks).toEqual([]);
  });

  it('can be switched off in the settings', () => {
    show();
    set({ expandedPanel: 'home' });
    expect(screen.getByRole('button', { name: /Learning: remembers the steps/ })).toBeInTheDocument();
  });
});
