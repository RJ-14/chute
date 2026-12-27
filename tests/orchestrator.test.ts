import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { DryRunDriver } from '../src/main/os/dryrun';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { OverlayState } from '../src/shared/types';

// No network: a model running on this computer (Ollama) must not answer for the built-in rules.
const offline = (async () => {
  throw new TypeError('fetch failed');
}) as typeof fetch;

async function setupHarness() {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  const osDriver = new DryRunDriver();
  const providers = new AIProviderRegistry(vault, store, offline);
  const overlayUpdates: OverlayState[] = [];
  const captureScreenshotBase64 = vi.fn(async () => 'ZmFrZS1pbWFnZQ==');

  const orchestrator = new SessionOrchestrator(store, osDriver, providers, {
    captureScreenshotBase64,
    onOverlayUpdate: (s) => overlayUpdates.push(s),
  });

  return { store, osDriver, providers, orchestrator, overlayUpdates, captureScreenshotBase64 };
}

describe('SessionOrchestrator & Mode Switching', () => {
  it('fast-path skips screenshot capture and resolves A11y target coordinates', async () => {
    const { store, osDriver, orchestrator, captureScreenshotBase64, overlayUpdates } = await setupHarness();
    store.updateSettings({ activeMode: 'fast-path', dryRun: false });

    const res = await orchestrator.runCommand({ prompt: 'Click Save', mode: 'fast-path' });
    expect(res.status).toBe('completed');
    expect(captureScreenshotBase64).not.toHaveBeenCalled();
    expect(osDriver.executedActions.some((a) => a.type === 'click' && a.elementId === 'el-save')).toBe(true);
    expect(overlayUpdates.some((o) => o.annotations.length > 0)).toBe(true);
  });

  it('live-stream captures screenshot frames and does not require A11y tree', async () => {
    const { store, orchestrator, captureScreenshotBase64 } = await setupHarness();
    store.updateSettings({ activeMode: 'live-stream', dryRun: true });

    const res = await orchestrator.runCommand({ prompt: 'Open omnisyncfi.nl in chrome', mode: 'live-stream' });
    expect(res.status).toBe('completed');
    expect(captureScreenshotBase64).toHaveBeenCalledTimes(1);
    expect(res.actionsCount).toBe(2);
  });

  it('infers Chrome + Google Analytics intent instead of drawing a random box', async () => {
    const { store, osDriver, orchestrator } = await setupHarness();
    store.updateSettings({ activeMode: 'hybrid', dryRun: false });

    const res = await orchestrator.runCommand({
      prompt: 'Can you use my open google chrome to checkout the analytics for omnisyncfi.nl',
      mode: 'hybrid',
    });

    expect(res.status).toBe('completed');
    expect(osDriver.executedActions).toEqual([
      { type: 'focus_window', appName: 'chrome' },
      { type: 'open_url', url: 'https://analytics.google.com/', browser: 'chrome' },
    ]);
  });

  it('runs multi-step Observe -> Plan -> Act loop until model reports done: true', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'fake-groq-key');
    store.updateSettings({
      activeMode: 'fast-path',
      activeProvider: 'groq-free',
      autoFailover: false,
      verifierEnabled: false,
      dryRun: false,
    });

    let callCount = 0;
    const mockFetch = vi.fn(async () => {
      callCount++;
      const payload =
        callCount === 1
          ? {
              summary: 'Opening Google Analytics in Chrome',
              done: false,
              actions: [
                { type: 'focus_window', appName: 'chrome' },
                { type: 'open_url', url: 'https://analytics.google.com/', browser: 'chrome' },
              ],
            }
          : {
              summary: 'Clicked omnisyncfi.nl analytics property',
              done: true,
              actions: [{ type: 'click', x: 300, y: 200, label: 'omnisyncfi.nl' }],
            };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const osDriver = new DryRunDriver();
    const providers = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const orchestrator = new SessionOrchestrator(store, osDriver, providers);

    const res = await orchestrator.runCommand({
      prompt: 'Check analytics for omnisyncfi.nl in Chrome',
      mode: 'fast-path',
    });

    expect(res.status).toBe('completed');
    expect(callCount).toBe(2);
    expect(osDriver.executedActions.length).toBe(3);
    expect(osDriver.executedActions[0]).toEqual({ type: 'focus_window', appName: 'chrome' });
    expect(osDriver.executedActions[2]).toMatchObject({ type: 'click', label: 'omnisyncfi.nl' });
  });

  it('uses separate Verifier model to steer primary Actor until goal is truly achieved', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:gemini-live', 'fake-gemini');
    vault.setSecret('apiKey:groq-free', 'fake-groq');
    store.updateSettings({
      activeMode: 'fast-path',
      activeProvider: 'gemini-live',
      autoFailover: true,
      verifierEnabled: true,
      verifierProvider: 'auto',
      maxAgentSteps: 6,
      dryRun: false,
    });

    let actorCalls = 0;
    let verifierCalls = 0;
    let sawSteeringPrompt = false;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const bodyStr = String(init?.body || '');

      // Primary Actor: Gemini
      if (url.includes('generativelanguage.googleapis.com')) {
        actorCalls++;
        if (bodyStr.includes('Click the omnisyncfi.nl property')) {
          sawSteeringPrompt = true;
        }
        const payload =
          actorCalls === 1
            ? {
                summary: 'Opened Google Analytics homepage.',
                done: true, // Prematurely claims done!
                actions: [{ type: 'open_url', url: 'https://analytics.google.com/', browser: 'chrome' }],
              }
            : {
                summary: 'Selected omnisyncfi.nl and read weekly visits.',
                answer: 'omnisyncfi.nl had 1,420 visits this week.',
                done: true,
                actions: [{ type: 'click', x: 240, y: 120, label: 'omnisyncfi.nl' }],
              };
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      // Separate Verifier (auto-selected distinct model): Groq
      if (url.includes('api.groq.com')) {
        verifierCalls++;
        const verifyPayload =
          verifierCalls === 1
            ? {
                achieved: false,
                confidence: 0.95,
                steering: 'Click the omnisyncfi.nl property and read the exact visit count.',
              }
            : {
                achieved: true,
                confidence: 0.98,
                answer: 'omnisyncfi.nl had 1,420 visits this week.',
              };
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(verifyPayload) } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('unexpected', { status: 500 });
    });

    const osDriver = new DryRunDriver();
    const providers = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const orchestrator = new SessionOrchestrator(store, osDriver, providers);

    const res = await orchestrator.runCommand({
      prompt: 'Check weekly visits for omnisyncfi.nl in Chrome',
      mode: 'fast-path',
    });

    expect(res.status).toBe('completed');
    expect(actorCalls).toBe(2);
    expect(verifierCalls).toBe(2);
    expect(sawSteeringPrompt).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.answerText).toBe('omnisyncfi.nl had 1,420 visits this week.');
  });

  it('hybrid mode captures both A11y tree and visual frame and records metrics', async () => {
    const { store, orchestrator, captureScreenshotBase64 } = await setupHarness();
    store.updateSettings({ activeMode: 'hybrid', dryRun: true });

    const res = await orchestrator.runCommand({ prompt: 'Highlight Run', mode: 'hybrid' });
    expect(res.status).toBe('completed');
    expect(captureScreenshotBase64).toHaveBeenCalledTimes(1);
    const hybridStats = store.getMetricsSummary().find((m) => m.mode === 'hybrid')!;
    expect(hybridStats.runs).toBe(1);
  });

  it('blocks destructive commands when guardrails are enabled', async () => {
    const { store, osDriver, orchestrator } = await setupHarness();
    store.updateSettings({ activeMode: 'fast-path', dryRun: false, guardrailsEnabled: true });

    const res = await orchestrator.runCommand({ prompt: 'type rm -rf /tmp/test', mode: 'fast-path' });
    expect(res.status).toBe('completed');
    expect(res.actionsCount).toBe(0);
    expect(osDriver.executedActions.length).toBe(0);
  });
});
