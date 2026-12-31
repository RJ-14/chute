import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, LocalStore } from '../src/main/db/store';
import { buildSystemPrompt } from '../src/main/ai/prompts';
import { buildUserContext } from '../src/main/ai/providers';
import { clearFetchCache, fetchReadableUrl } from '../src/main/engine/fetchPage';
import { ParallelWorkerClient, WorkerLike } from '../src/main/os/workerPool';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SecretVault } from '../src/main/security/vault';
import { DryRunDriver } from '../src/main/os/dryrun';
import {
  browsingPresetOf,
  CLASSIC_BROWSING_SETTINGS,
  RECOMMENDED_BROWSING_SETTINGS,
} from '../src/shared/browsingSettings';
import { findSetting, HomePanel } from '../src/renderer/panels/HomePanel';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import type { A11yNode, A11ySnapshot } from '../src/shared/types';

afterEach(() => cleanup());

const pick = (s: typeof DEFAULT_SETTINGS) =>
  Object.fromEntries(Object.keys(RECOMMENDED_BROWSING_SETTINGS).map((k) => [k, s[k as keyof typeof RECOMMENDED_BROWSING_SETTINGS]]));

describe('browsing and control settings: defaults and migration', () => {
  it('defaults to the new behaviour, fresh and for existing users', async () => {
    expect(pick(DEFAULT_SETTINGS)).toEqual(RECOMMENDED_BROWSING_SETTINGS);
    const store = new LocalStore(null);
    await store.init();
    expect(pick(store.getSettings())).toEqual(RECOMMENDED_BROWSING_SETTINGS);
    expect(browsingPresetOf(store.getSettings())).toBe('recommended');
  });

  it('never overwrites a value the user already saved', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ ...CLASSIC_BROWSING_SETTINGS });
    expect(pick(store.getSettings())).toEqual(CLASSIC_BROWSING_SETTINGS);
    // One switch changed back: a custom mix, the rest stays classic.
    store.updateSettings({ screenshotPolicy: 'adaptive' });
    const settings = store.getSettings();
    expect(settings.screenshotPolicy).toBe('adaptive');
    expect(settings.deterministicShortcuts).toBe(false);
    expect(browsingPresetOf(settings)).toBe('custom');
  });

  it('falls back to the default for values that make no sense', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({
      screenshotPolicy: 'sometimes' as never,
      backgroundWork: 'maybe' as never,
      controlIndicator: 'loud' as never,
      readWorkers: 7,
      promptDiet: 'yes' as never,
    });
    const settings = store.getSettings();
    expect(settings.screenshotPolicy).toBe('adaptive');
    expect(settings.backgroundWork).toBe('ask');
    expect(settings.controlIndicator).toBe('clear');
    expect(settings.readWorkers).toBe(2);
    expect(settings.promptDiet).toBe(true);
  });

  it('presets set every switch, and only those switches', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ verbosity: 'detailed' });
    store.updateSettings(CLASSIC_BROWSING_SETTINGS);
    expect(browsingPresetOf(store.getSettings())).toBe('classic');
    expect(store.getSettings().verbosity).toBe('detailed');
    store.updateSettings(RECOMMENDED_BROWSING_SETTINGS);
    expect(browsingPresetOf(store.getSettings())).toBe('recommended');
    expect(store.getSettings().verbosity).toBe('detailed');
  });
});

describe('the switches change the engine, one at a time', () => {
  it('fetchCache off fetches again; on reuses the page', async () => {
    clearFetchCache();
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      return new Response('<html><body><p>Hello there, this is the page.</p></body></html>', { status: 200 });
    }) as typeof fetch;
    await fetchReadableUrl('https://example.com/a', fetchFn, false);
    await fetchReadableUrl('https://example.com/a', fetchFn, false);
    expect(calls).toBe(2);
    await fetchReadableUrl('https://example.com/a', fetchFn, true);
    await fetchReadableUrl('https://example.com/a', fetchFn, true);
    expect(calls).toBe(3);
  });

  it('fetchFirst off removes the fetch-first guidance', () => {
    expect(buildSystemPrompt('win32', false, true)).toContain('Browsing fast');
    const classic = buildSystemPrompt('win32', false, false);
    expect(classic).not.toContain('Browsing fast');
    expect(classic).toContain('Open pages in the browser');
  });

  it('snapshotDiff is separate from the prompt diet', () => {
    const node = (id: string, name: string): A11yNode => ({ id, role: 'Button', name, bounds: { x: 0, y: 0, width: 10, height: 10 }, enabled: true });
    const snap = (nodes: A11yNode[]): A11ySnapshot => ({
      platform: 'win32', windowTitle: 'Orders', processName: 'chrome', capturedAt: 0, captureDurationMs: 1, nodes,
    });
    const many = Array.from({ length: 12 }, (_, i) => node(`n${i}`, `Control ${i}`));
    const before = snap(many);
    const after = snap(many.map((n, i) => (i === 3 ? node(n.id, 'Print now') : n)));
    const base = { prompt: 'print it', mode: 'hybrid' as const, a11y: after, previousA11y: before, signal: new AbortController().signal };
    expect(buildUserContext({ ...base, diet: false, snapshotDiff: true })).toContain('changed since last step');
    expect(buildUserContext({ ...base, diet: true, snapshotDiff: false })).not.toContain('changed since last step');
    expect(buildUserContext({ ...base, diet: false, snapshotDiff: false })).toContain('UI Nodes [');
  });

  it('readWorkers 1 restores one serial reader; busy readers retire, never mid-read', async () => {
    const made: Array<WorkerLike & { disposed: boolean; release?: () => void }> = [];
    const pool = new ParallelWorkerClient(() => {
      const worker = {
        disposed: false,
        release: undefined as (() => void) | undefined,
        send: (() => new Promise<string>((resolve) => { worker.release = () => resolve('done'); })) as WorkerLike['send'],
        ensure: async () => undefined,
        dispose: () => { worker.disposed = true; },
      };
      made.push(worker);
      return worker;
    }, 2);
    expect(pool.readWorkers).toBe(2);
    const first = pool.send({ op: 'inspect' });
    const second = pool.send({ op: 'capture' });
    pool.setReadWorkers(1);
    expect(pool.readWorkers).toBe(1);
    // The removed reader is busy, so it is not disposed under its read.
    expect(made[2].disposed).toBe(false);
    made[1].release?.();
    made[2].release?.();
    await Promise.all([first, second]);
    expect(made[2].disposed).toBe(true);
    pool.setReadWorkers(2);
    expect(pool.readWorkers).toBe(2);
    pool.dispose();
  });

  async function controllingOrchestrator(patch: Parameters<LocalStore['updateSettings']>[0]) {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings(patch);
    const events: string[] = [];
    const orchestrator = new SessionOrchestrator(store, new DryRunDriver(), new AIProviderRegistry(new SecretVault(null), store), {
      onSessionEvent: (e) => events.push(e.message ?? ''),
    });
    const inner = orchestrator as unknown as { currentAbort: AbortController; handover: { runStarted(): void; current: string } };
    inner.currentAbort = new AbortController();
    inner.handover.runStarted();
    return { store, orchestrator, events, inner };
  }

  it('controlWarning off hides the warning; take-control still pauses', async () => {
    const { orchestrator, inner } = await controllingOrchestrator({ controlWarning: false });
    expect(orchestrator.noteUserInput()).toBe(false);
    expect(inner.handover.current).toBe('controlling');
    expect(orchestrator.takeControl()).toBe(true);
    expect(inner.handover.current).toBe('user-control');
  });

  it('backgroundWork always/never decide without asking; ask still asks', async () => {
    const always = await controllingOrchestrator({ backgroundWork: 'always' });
    expect(always.orchestrator.takeControl()).toBe(true);
    expect(always.inner.handover.current).toBe('background');
    expect(always.events.join(' ')).not.toContain('Should it keep working');

    const never = await controllingOrchestrator({ backgroundWork: 'never' });
    expect(never.orchestrator.takeControl()).toBe(true);
    expect(never.inner.handover.current).toBe('user-control');
    expect(never.events.join(' ')).toContain('will not work in the background');

    const ask = await controllingOrchestrator({ backgroundWork: 'ask' });
    expect(ask.orchestrator.takeControl()).toBe(true);
    expect(ask.events.join(' ')).toContain('Should it keep working in the background');
  });
});

describe('the settings UI', () => {
  it('is findable by typing', () => {
    expect(findSetting('browsing')[0].to).toBe('Browsing speed');
    expect(findSetting('take back control')[0].to).toBe('Who is in control');
  });

  it('shows every switch and both presets, and saving goes through updateSettings', () => {
    const updateSettings = vi.fn(async () => undefined);
    useChuteStore.setState({
      settings: { ...DEFAULT_SETTINGS },
      updateSettings,
    } as never);
    render(<HomePanel hits={null} onHit={() => undefined} />);
    expect(screen.getByText('Browsing and control')).toBeTruthy();
    for (const label of [
      'the recommended settings', 'runs at once', 'sent only when they help', 'only what fits the task',
      'only says what changed', 'are read directly when that is enough', 'is remembered briefly',
      'with two looks at once', 'clearly, with a border and a label', 'is asked about first',
    ]) {
      expect(screen.getByRole('button', { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Classic behaviour' }));
    expect(updateSettings).toHaveBeenCalledWith(CLASSIC_BROWSING_SETTINGS);
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
    expect(updateSettings).toHaveBeenCalledWith(RECOMMENDED_BROWSING_SETTINGS);
  });
});
