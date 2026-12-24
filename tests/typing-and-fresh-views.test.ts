// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { OSDriver } from '../src/main/os/driver';
import { shouldUseClipboardPaste, WindowsDriver } from '../src/main/os/windows';
import { A11ySnapshot, BoundingBox, ComputerAction, ScreenGeometry } from '../src/shared/types';

function makeJsonResponse(content: unknown) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

class SequenceDriver implements OSDriver {
  readonly platform = 'win32' as const;
  executed: ComputerAction[] = [];
  inspectCalls = 0;

  constructor(private readonly snapshots: A11ySnapshot[]) {}

  getCapabilities() {
    return {
      platform: 'win32' as const,
      driverName: 'SequenceDriver',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'test',
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const idx = Math.min(this.inspectCalls, this.snapshots.length - 1);
    this.inspectCalls++;
    return this.snapshots[idx];
  }

  async execute(action: ComputerAction): Promise<void> {
    this.executed.push(action);
  }

  dispose(): void {}
}

describe('Fast Clipboard-Paste Typing & Fresh Post-Navigation Views (v0.5.2)', () => {
  it('uses clipboard paste for long, multiline, or Unicode text and SendKeys for short ASCII', () => {
    expect(shouldUseClipboardPaste('hello')).toBe(false);
    expect(shouldUseClipboardPaste('chute')).toBe(false);
    expect(shouldUseClipboardPaste('https://www.reddit.com/r/SideProject/submit')).toBe(true);
    expect(shouldUseClipboardPaste('Line 1\n\nLine 2')).toBe(true);
    expect(shouldUseClipboardPaste('OmniSyncFi — sync')).toBe(true);
  });

  it('executes focus_window when Chute HUD held foreground (isForeground: false), skips when truly foreground', async () => {
    const runWithFg = async (isForeground: boolean) => {
      const store = new LocalStore(null);
      await store.init();
      const vault = new SecretVault(null);
      vault.setSecret('apiKey:groq-free', 'gsk-test');
      store.updateSettings({
        activeMode: 'hybrid',
        activeProvider: 'groq-free',
        autoFailover: false,
        dryRun: false,
        verifierEnabled: false,
      });

      const driver = new SequenceDriver([
        {
          platform: 'win32',
          windowTitle: 'Reddit - Chrome',
          processName: 'chrome',
          isForeground,
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [],
        },
      ]);
      const mockFetch = vi.fn(async () =>
        makeJsonResponse({
          summary: 'Focusing Chrome',
          done: true,
          actions: [{ type: 'focus_window', appName: 'chrome', titleContains: 'Reddit' }],
        }),
      );
      const orchestrator = new SessionOrchestrator(
        store,
        driver,
        new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      );
      await orchestrator.runCommand({ prompt: 'Focus Chrome', mode: 'hybrid', dryRun: false });
      return driver.executed;
    };

    const whenNotFg = await runWithFg(false);
    expect(whenNotFg.some((a) => a.type === 'focus_window')).toBe(true);

    const whenFg = await runWithFg(true);
    expect(whenFg.some((a) => a.type === 'focus_window')).toBe(false);
  });

  it('settles after navigation and passes updated windowTitle, activeUrl, and Page updated note to Step 2', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    store.updateSettings({
      activeMode: 'hybrid',
      activeProvider: 'groq-free',
      autoFailover: false,
      dryRun: false,
      verifierEnabled: false,
      maxAgentSteps: 4,
    });

    const homeSnap: A11ySnapshot = {
      platform: 'win32',
      windowTitle: 'Reddit - Dive into anything - Chrome',
      processName: 'chrome',
      activeUrl: 'https://www.reddit.com/',
      isForeground: true,
      capturedAt: Date.now(),
      captureDurationMs: 10,
      nodes: [],
    };
    const submitSnap: A11ySnapshot = {
      platform: 'win32',
      windowTitle: 'Submit to r/SideProject - Chrome',
      processName: 'chrome',
      activeUrl: 'https://www.reddit.com/r/SideProject/submit',
      isForeground: true,
      capturedAt: Date.now(),
      captureDurationMs: 10,
      nodes: [{ id: 'title-box', role: 'Edit', name: 'Title', bounds: { x: 400, y: 240, width: 500, height: 40 } }],
    };

    // Call 1: Step 1 initial inspect (home), Call 2: settle poll 1 (still home), Call 3: settle poll 2 (submit!), Call 4: Step 2 inspect (submit)
    const driver = new SequenceDriver([homeSnap, homeSnap, submitSnap, submitSnap]);
    const bodies: string[] = [];
    let llmCall = 0;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body || ''));
      llmCall++;
      if (llmCall === 1) {
        return makeJsonResponse({
          summary: 'Navigating to r/SideProject/submit',
          done: false,
          actions: [
            { type: 'hotkey', keys: ['ctrl', 'l'] },
            { type: 'type', text: 'https://www.reddit.com/r/SideProject/submit', pressEnter: true },
          ],
        });
      }
      return makeJsonResponse({
        summary: 'Draft ready on submit page',
        answer: 'Navigated to Submit to r/SideProject.',
        done: true,
        actions: [],
      });
    });

    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
    );
    const res = await orchestrator.runCommand({
      prompt: 'Go to r/SideProject submit page',
      mode: 'hybrid',
      dryRun: false,
    });

    expect(res.status).toBe('completed');
    expect(bodies[1]).toContain('Submit to r/SideProject');
    expect(bodies[1]).toContain('https://www.reddit.com/r/SideProject/submit');
    expect(bodies[1]).toContain('Page updated ->');
  });

  it('passes windowBounds to captureScreenshotWithMeta and offsets clicks on secondary monitor (originX: -1920)', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    store.updateSettings({
      activeMode: 'hybrid',
      activeProvider: 'groq-free',
      autoFailover: false,
      dryRun: false,
      verifierEnabled: false,
    });

    const secondaryBounds: BoundingBox = { x: -1920, y: 0, width: 1920, height: 1080 };
    const seenBounds: Array<BoundingBox | undefined> = [];
    const geometry: ScreenGeometry = {
      screenWidth: 1920,
      screenHeight: 1080,
      imageWidth: 1920,
      imageHeight: 1080,
      scaleFactor: 1,
      originX: -1920,
      originY: 0,
    };

    const driver = new SequenceDriver([
      {
        platform: 'win32',
        windowTitle: 'Chrome on Display 2',
        processName: 'chrome',
        isForeground: true,
        windowBounds: secondaryBounds,
        capturedAt: Date.now(),
        captureDurationMs: 10,
        nodes: [],
      },
    ]);

    const mockFetch = vi.fn(async () =>
      makeJsonResponse({
        summary: 'Clicking center on secondary display',
        done: true,
        actions: [{ type: 'click', x: 960, y: 540, coordSpace: 'image', label: 'Center button' }],
      }),
    );

    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      {
        captureScreenshotWithMeta: async (bounds) => {
          seenBounds.push(bounds);
          return { base64: 'fake', geometry };
        },
      },
    );

    await orchestrator.runCommand({ prompt: 'Click center', mode: 'hybrid', dryRun: false });
    expect(seenBounds[0]).toEqual(secondaryBounds);
    expect(driver.executed[0]).toMatchObject({ type: 'click', x: -960, y: 540 });
  });

  it.runIf(process.platform === 'win32')(
    'returns isForeground boolean from real Windows UIA worker',
    async () => {
      const driver = new WindowsDriver();
      try {
        const snap = await driver.inspectA11yTree();
        expect(typeof snap.isForeground).toBe('boolean');
        expect(snap.windowTitle).not.toBe('Desktop (Fallback)');
      } finally {
        driver.dispose();
      }
    },
    15_000,
  );

  it('emits live Thinking & failover progress messages instead of freezing on Observing updated screen', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:opencode-go', 'oc-test');
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    store.updateSettings({
      activeMode: 'hybrid',
      activeProvider: 'opencode-go',
      autoFailover: true,
      dryRun: false,
      verifierEnabled: false,
    });
    const providers = new AIProviderRegistry(
      vault,
      store,
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('opencode.ai')) {
          return new Response('server error', { status: 500 });
        }
        return makeJsonResponse({ summary: 'Recovered via Groq', done: true, actions: [] });
      }) as unknown as typeof fetch,
    );
    providers.setFailoverChain([
      {
        id: 'oc-1',
        providerId: 'opencode-go',
        model: 'glm-5.4',
        label: 'GLM-5.4',
        tier: 'paid',
        competenceRank: 1,
        enabled: true,
      },
      {
        id: 'gr-1',
        providerId: 'groq-free',
        model: 'openai/gpt-oss-120b',
        label: 'Groq Fast',
        tier: 'free-cloud',
        competenceRank: 2,
        enabled: true,
      },
    ]);

    const messages: string[] = [];
    const driver = new SequenceDriver([
      {
        platform: 'win32',
        windowTitle: 'Reddit - Chrome',
        processName: 'chrome',
        isForeground: true,
        capturedAt: Date.now(),
        captureDurationMs: 5,
        nodes: [],
      },
    ]);
    const orchestrator = new SessionOrchestrator(store, driver, providers, {
      onSessionEvent: (ev) => {
        if (ev.message) messages.push(ev.message);
      },
    });
    const res = await orchestrator.runCommand({ prompt: 'Check Reddit', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(messages.some((m) => m.includes('Thinking with GLM-5.4'))).toBe(true);
    expect(messages.some((m) => m.includes('failing over'))).toBe(true);
    expect(messages.some((m) => m.includes('Thinking with Groq Fast'))).toBe(true);
  });

  it('caps consecutive cloud failures at 4 before falling back to offline heuristic', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:opencode-go', 'oc-test');
    const mockFetch = vi.fn(async () => new Response('down', { status: 503 }));
    const providers = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    providers.setFailoverChain([
      { id: 'c1', providerId: 'opencode-go', model: 'glm-5.4', label: 'M1', tier: 'paid', competenceRank: 1, enabled: true },
      { id: 'c2', providerId: 'opencode-go', model: 'kimi-k3.2-flash', label: 'M2', tier: 'paid', competenceRank: 2, enabled: true },
      { id: 'c3', providerId: 'opencode-go', model: 'minimax-m4', label: 'M3', tier: 'paid', competenceRank: 3, enabled: true },
      { id: 'c4', providerId: 'opencode-go', model: 'deepseek-v4.1-flash', label: 'M4', tier: 'paid', competenceRank: 4, enabled: true },
      { id: 'c5', providerId: 'opencode-go', model: 'longcat-2.5', label: 'M5', tier: 'paid', competenceRank: 5, enabled: true },
      { id: 'c6', providerId: 'opencode-go', model: 'glm-5.3', label: 'M6', tier: 'paid', competenceRank: 6, enabled: true },
      { id: 'h1', providerId: 'demo-instant', model: 'local-fast-router-v1', label: 'Offline', tier: 'heuristic', competenceRank: 7, enabled: true },
    ]);

    const res = await providers.planWithFailover(
      { prompt: 'scroll down', mode: 'fast-path', signal: new AbortController().signal },
      { autoFailover: true },
    );
    expect(res.usedProviderId).toBe('demo-instant');
    expect(res.attempts.filter((a) => a.status === 'failed').length).toBe(4);
    expect(res.attempts.some((a) => a.label === 'M5' && a.status === 'skipped')).toBe(true);
    expect(res.attempts.some((a) => a.label === 'M6' && a.status === 'skipped')).toBe(true);
  });

  it('does not hang when screenshot capture promise stalls indefinitely', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    store.updateSettings({
      activeMode: 'hybrid',
      activeProvider: 'groq-free',
      autoFailover: false,
      dryRun: false,
      verifierEnabled: false,
    });
    const driver = new SequenceDriver([
      {
        platform: 'win32',
        windowTitle: 'Test - Chrome',
        processName: 'chrome',
        isForeground: true,
        capturedAt: Date.now(),
        captureDurationMs: 5,
        nodes: [],
      },
    ]);
    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(
        vault,
        store,
        vi.fn(async () => makeJsonResponse({ summary: 'Proceeded without hanging', done: true, actions: [] })) as unknown as typeof fetch,
      ),
      {
        captureTimeoutMs: 60,
        captureScreenshotWithMeta: () => new Promise(() => {}),
      },
    );

    const res = await orchestrator.runCommand({ prompt: 'Do task', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.summary).toBe('Proceeded without hanging');
  });

  it('compacts older previousSteps (>3 steps back) to keep multi-step prompts bounded', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    let sentBody = '';
    const providers = new AIProviderRegistry(
      vault,
      store,
      vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
        sentBody = String(init?.body || '');
        return makeJsonResponse({ summary: 'Done', done: true, actions: [] });
      }) as unknown as typeof fetch,
    );

    const driver = new SequenceDriver([]);
    await providers.plan('groq-free', {
      prompt: 'Summarize',
      mode: 'fast-path',
      signal: new AbortController().signal,
      previousSteps: [
        'OLD_STEP_1_' + 'A'.repeat(1500),
        'STEP_2_' + 'B'.repeat(200),
        'STEP_3_' + 'C'.repeat(200),
        'RECENT_STEP_4_' + 'D'.repeat(800),
      ],
    });
    expect(driver.executed).toEqual([]);
    expect(sentBody).not.toContain('A'.repeat(500));
    expect(sentBody).toContain('D'.repeat(800));
  });
});
