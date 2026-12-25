import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { LocalStore } from '../src/main/db/store';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { DryRunDriver } from '../src/main/os/dryrun';
import { SecretVault } from '../src/main/security/vault';
import { HudApp } from '../src/renderer/hud/HudApp';
import { OverlayApp } from '../src/renderer/overlay/OverlayApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { AppSettings, ComputerAction, OverlayState } from '../src/shared/types';

const initial = useChuteStore.getState();
beforeEach(() => useChuteStore.setState(initial, true));
afterEach(() => {
  cleanup();
  delete (window as unknown as { chute?: unknown }).chute;
});

async function runOnce(actions: ComputerAction[]) {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  vault.setSecret('apiKey:groq-free', 'fake-key');
  store.updateSettings({ activeMode: 'fast-path', activeProvider: 'groq-free', autoFailover: false, verifierEnabled: false });
  const reply = JSON.stringify({ summary: 'Clicking', answer: 'Done.', done: true, actions });
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
  const seen: OverlayState[] = [];
  const orchestrator = new SessionOrchestrator(store, new DryRunDriver(), new AIProviderRegistry(vault, store, fetchMock as unknown as typeof fetch), {
    onOverlayUpdate: (s) => seen.push(s),
  });
  const res = await orchestrator.runCommand({ prompt: 'Click there', mode: 'fast-path', dryRun: true });
  return { seen, res };
}

describe('Chute’s cursor', () => {
  it('is there while Chute clicks and gone when the task is done', async () => {
    const { seen, res } = await runOnce([{ type: 'click', x: 40, y: 50, label: 'Save' }]);
    expect(res.status).toBe('completed');
    expect(seen.some((s) => s.cursor.visible)).toBe(true);
    expect(seen.at(-1)!.cursor.visible).toBe(false);
    expect(seen.at(-1)!.active).toBe(false);
  });

  it('is only drawn while visible', () => {
    let push: (s: OverlayState) => void = () => undefined;
    (window as unknown as { chute: unknown }).chute = { onOverlayUpdate: (cb: typeof push) => ((push = cb), () => undefined) };
    const { container } = render(<OverlayApp />);
    const shown = () => container.querySelector('.chute-cursor')?.getAttribute('data-visible');
    const state: OverlayState = { active: true, mode: 'hybrid', status: 'acting', cursor: { visible: true, x: 5, y: 6, clicking: false, label: 'Save' }, annotations: [] };
    act(() => push(state));
    expect(shown()).toBe('true');
    act(() => push({ ...state, status: 'idle', active: false, cursor: { ...state.cursor, visible: false } }));
    expect(shown()).toBe('false');
  });
});

describe('the bar', () => {
  const api = (status: 'completed' | 'interrupted') => ({
    sendCommand: vi.fn(async () => {
      if (useChuteStore.getState().morph !== 'orb') await vi.waitFor(() => expect(useChuteStore.getState().morph).toBe('orb'));
      return { sessionId: 's', interactionId: 'i', status, summary: 'Done', answerText: 'Done', ttfaMs: 1, totalMs: 1, actionsCount: 0, stepsExecuted: 1 };
    }),
    setHudLevel: vi.fn(async (hudLevel: string) => ({ ...useChuteStore.getState().settings, hudLevel })),
    getMetricsSummary: vi.fn(async () => null),
    listSessions: vi.fn(async () => []),
  });

  it.each(['completed', 'interrupted'] as const)('comes back when a task it rolled up for is %s', async (status) => {
    const chute = api(status);
    (window as unknown as { chute: unknown }).chute = chute;
    useChuteStore.setState((s) => ({ settings: { ...s.settings, hudLevel: 'full', autoOrbMode: true, voiceFeedback: false } }));
    await useChuteStore.getState().sendCommand('do it');
    expect(chute.setHudLevel).toHaveBeenCalledWith('edge-pill');
    expect(useChuteStore.getState().settings.hudLevel).toBe('full');
  });

  it('stays an orb when the user had made it one', async () => {
    (window as unknown as { chute: unknown }).chute = api('completed');
    useChuteStore.setState((s) => ({ morph: 'orb', settings: { ...s.settings, hudLevel: 'edge-pill', autoOrbMode: true, voiceFeedback: false } }));
    await useChuteStore.getState().sendCommand('do it');
    expect(useChuteStore.getState().settings.hudLevel).toBe('edge-pill');
  });

  it('puts the input first at the top of the screen and last at the bottom', () => {
    const { container } = render(<HudApp />);
    const put = (edge: 'top' | 'bottom') =>
      act(() => useChuteStore.setState((s) => ({ expandedPanel: 'home', settings: { ...s.settings, setupDone: true, tour: 'done', barPosition: { x: 0, y: 0, edge } } })));
    const order = () => [...container.querySelector('.chute-surface')!.children].map((el) => el.tagName);
    put('top');
    const field = container.querySelector('form');
    expect(order()).toEqual(['FORM', 'DIV']);
    put('bottom');
    expect(order()).toEqual(['DIV', 'FORM']);
    expect(container.querySelector('form')).toBe(field);
  });
});

describe('settings from before the bar could be placed', () => {
  it('stop hiding the bar during a task, once', async () => {
    const store = new LocalStore(null);
    await store.init();
    expect(store.getSettings()).toMatchObject({ autoOrbMode: false, barPosition: null });
    const { barPosition: _new, ...old } = { ...store.getSettings(), autoOrbMode: true } as AppSettings;
    (store as unknown as { db: { run: (sql: string, p: unknown[]) => void } }).db.run(
      'INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', ['app_settings', JSON.stringify(old), 1]);
    expect(store.getSettings().autoOrbMode).toBe(false);
    store.updateSettings({ autoOrbMode: true });
    expect(store.getSettings().autoOrbMode).toBe(true);
  });
});
