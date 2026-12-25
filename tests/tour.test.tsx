/** First launch, and the questions that wait until they matter. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { AppSettings, ProviderConfig } from '../src/shared/types';

const initial = useChuteStore.getState();
const set = (patch: Partial<ReturnType<typeof useChuteStore.getState>>) => act(() => useChuteStore.setState(patch));
const settings = () => useChuteStore.getState().settings;
const setup = (patch: Partial<AppSettings>) => useChuteStore.setState((s) => ({ settings: { ...s.settings, ...patch } }));
const finished = (patch: object = {}, prompt = 'What is on my screen?') => ({
  prompt, steps: [], outcome: { ok: true, text: 'Your mail.', sessionId: 's', undoable: [], changes: [], dryRun: false, actionsCount: 0, ...patch },
});
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  setup({ setupDone: false, tour: 'new', askedLater: [], dryRun: false });
});
afterEach(cleanup);

describe('the tour', () => {
  it('takes three steps, the first one is a real task', async () => {
    const sendCommand = vi.fn(async () => undefined);
    render(<HudApp />);
    set({ sendCommand });
    click('What is on my screen?');
    expect(sendCommand).toHaveBeenCalledWith('What is on my screen?');
    set({ status: 'thinking', run: { prompt: 'What is on my screen?', steps: [] } });
    expect(screen.queryByLabelText('Tour')).toBeNull();
    set({ status: 'idle', run: finished() as never, sessions: [{ id: 's', title: 'What is on my screen?' }] as never });
    expect(screen.getByText('Your mail.')).toBeInTheDocument();
    await waitFor(() => expect(useChuteStore.getState()).toMatchObject({ expandedPanel: 'did', heights: { did: ['s'] } }));
    click('Next');
    expect(useChuteStore.getState().expandedPanel).toBe('none');
    expect(screen.getByText(/I stay here at the top/)).toBeInTheDocument();
    click('Done');
    await waitFor(() => expect(settings().tour).toBe('done'));
    expect(screen.queryByLabelText('Tour')).toBeNull();
  });

  it('can be skipped at every step, for good', async () => {
    render(<HudApp />);
    click('Skip');
    await waitFor(() => expect(settings()).toMatchObject({ tour: 'done', setupDone: true }));
    set({ run: finished() as never });
    expect(screen.queryByLabelText('Tour')).toBeNull();
  });

  it('counts your own request as the first step', async () => {
    render(<HudApp />);
    set({ run: finished({}, 'My own question') as never });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument());
  });

  it('is one line for someone who already used Chute, and can be replayed', async () => {
    setup({ setupDone: true, tour: 'news' });
    render(<HudApp />);
    expect(screen.getByLabelText('What is new')).toBeInTheDocument();
    click('Close');
    await waitFor(() => expect(settings().tour).toBe('done'));
    expect(screen.queryByLabelText('What is new')).toBeNull();
    fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value: 'show me around' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(screen.getByLabelText('Tour')).toBeInTheDocument());
  });

  it('knows who is new from settings saved by an older version', async () => {
    const store = new LocalStore(null);
    await store.init();
    expect(store.getSettings().tour).toBe('new');
    const save = (s: object) =>
      (store as unknown as { db: { run: (sql: string, p: unknown[]) => void } }).db.run('INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', ['app_settings', JSON.stringify(s), 1]);
    save({ setupDone: true });
    expect(store.getSettings().tour).toBe('news');
    save({ setupDone: false });
    expect(store.getSettings().tour).toBe('new');
  });
});

describe('questions that wait until they matter', () => {
  const preview = (prompt = 'Click it') => finished({ dryRun: true, actionsCount: 2 }, prompt) as never;

  it('asks to click after the first preview, and does it on yes', async () => {
    const sendCommand = vi.fn(async () => undefined);
    setup({ tour: 'done', dryRun: true });
    render(<HudApp />);
    expect(screen.queryByText('May Chute click and type?')).toBeNull();
    set({ sendCommand, run: preview() });
    expect(screen.getByText('May Chute click and type?')).toBeInTheDocument();
    click('Yes, do it');
    await waitFor(() => expect(sendCommand).toHaveBeenCalledWith('Click it'));
    expect(settings().dryRun).toBe(false);
  });

  it('remembers Not now', async () => {
    setup({ tour: 'done', dryRun: true });
    render(<HudApp />);
    set({ run: preview() });
    click('Not now');
    await waitFor(() => expect(settings().askedLater).toEqual(['act']));
    set({ run: preview('Another') });
    expect(screen.queryByText('May Chute click and type?')).toBeNull();
  });

  it('does not appear while typing', () => {
    setup({ tour: 'done', dryRun: true });
    render(<HudApp />);
    fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value: 'hel' } });
    set({ run: preview() });
    expect(screen.queryByText('May Chute click and type?')).toBeNull();
  });

  it('asks for one thing per task, the most needed first', async () => {
    (window as unknown as { chute: unknown }).chute = undefined;
    setup({ tour: 'done', dryRun: true });
    render(<HudApp />);
    set({ modelWorks: false, run: preview() });
    expect(screen.getByText(/needs a model/)).toBeInTheDocument();
    expect(screen.queryByText('May Chute click and type?')).toBeNull();
    click('Not now');
    await waitFor(() => expect(settings().askedLater).toEqual(['model']));
    expect(screen.queryByText('May Chute click and type?')).toBeNull();
    set({ run: preview('Next task') });
    expect(screen.getByText('May Chute click and type?')).toBeInTheDocument();
  });

  it('asks for access on a Mac only once a task was started', async () => {
    (window as unknown as { chute: unknown }).chute = {
      getPermissions: async () => ({ required: true, accessibility: false, screen: true }), resizeHud: async () => undefined, onSessionEvent: () => () => undefined, onLocalModelProgress: () => () => undefined,
    };
    useChuteStore.setState({ hydrate: async () => undefined });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    setup({ tour: 'done' });
    render(<HudApp />);
    await act(async () => undefined);
    expect(screen.queryByText(/Your Mac has to let/)).toBeNull();
    set({ run: finished({ ok: false }) as never });
    expect(screen.getByText(/Your Mac has to let/)).toBeInTheDocument();
  });

  it('tests the models by itself and says nothing when one works', async () => {
    const provider = (id: string) => ({ id, name: id, model: 'm', hasApiKey: true, requiresApiKey: true }) as ProviderConfig;
    const testProvider = vi.fn(async (id: string) => ({ ok: id === 'groq', latencyMs: 1, message: '' }) as never);
    set({ testProvider, providers: [provider('gemini-live'), provider('groq')], failoverChain: [{ providerId: 'gemini-live', model: 'a', enabled: true }, { providerId: 'groq', model: 'b', enabled: true }] as never });
    await act(() => useChuteStore.getState().checkModels());
    expect(testProvider).toHaveBeenCalledTimes(2);
    expect(useChuteStore.getState().modelWorks).toBe(true);
    set({ providers: [] });
    await act(() => useChuteStore.getState().checkModels());
    expect(useChuteStore.getState().modelWorks).toBe(false);
  });
});
