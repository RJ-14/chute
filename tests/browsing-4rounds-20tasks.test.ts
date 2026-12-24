// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator, isLoggedInOrActiveBrowserGoal } from '../src/main/engine/orchestrator';
import { SkillManager } from '../src/main/skills/manager';
import { OSDriver } from '../src/main/os/driver';
import { normalizeHotkey } from '../src/main/os/keys';
import { WindowsDriver } from '../src/main/os/windows';
import {
  A11ySnapshot,
  ComputerAction,
  OverlayState,
  ScreenGeometry,
} from '../src/shared/types';

function makeJsonResponse(content: unknown) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

class MockDriver implements OSDriver {
  readonly platform = 'win32' as const;
  executed: ComputerAction[] = [];
  snapshots: A11ySnapshot[];
  snapIdx = 0;

  constructor(snapshots: A11ySnapshot[]) {
    this.snapshots = snapshots;
  }

  getCapabilities() {
    return {
      platform: 'win32' as const,
      driverName: 'MockDriver',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'test',
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const idx = Math.min(this.snapIdx, this.snapshots.length - 1);
    return this.snapshots[idx];
  }

  async execute(action: ComputerAction): Promise<void> {
    this.executed.push(action);
  }

  advanceSnapshot(): void {
    if (this.snapIdx < this.snapshots.length - 1) this.snapIdx++;
  }

  dispose(): void {}
}

async function setupHarness(opts: {
  snapshots: A11ySnapshot[];
  responses: Array<(body: string) => unknown>;
  geometry?: ScreenGeometry;
  verifierEnabled?: boolean;
}) {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  vault.setSecret('apiKey:groq-free', 'gsk-test');
  store.updateSettings({
    activeMode: 'hybrid',
    activeProvider: 'groq-free',
    autoFailover: false,
    dryRun: false,
    verifierEnabled: opts.verifierEnabled ?? false,
    maxAgentSteps: 8,
  });

  let callIdx = 0;
  const capturedBodies: string[] = [];
  const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = String(init?.body || '');
    capturedBodies.push(body);
    const fn = opts.responses[Math.min(callIdx, opts.responses.length - 1)];
    callIdx++;
    return makeJsonResponse(fn(body));
  });

  const driver = new MockDriver(opts.snapshots);
  const providers = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
  const skills = new SkillManager(store, driver, providers);
  const overlays: OverlayState[] = [];
  const orchestrator = new SessionOrchestrator(
    store,
    driver,
    providers,
    {
      captureScreenshotWithMeta: opts.geometry
        ? async () => ({ base64: 'fake-jpeg', geometry: opts.geometry! })
        : undefined,
      onOverlayUpdate: (s) => overlays.push(s),
    },
    skills,
  );

  return { store, driver, providers, skills, orchestrator, overlays, capturedBodies };
}

describe('Round 1: Core Ultrawide Browsing, A11y Snapping & Hotkeys (Tasks 1–5)', () => {
  it('T01: scales image-space Matomo click (27, 139) on 3440x1440 ultrawide to exact physical pixels (73, 374)', async () => {
    const geometry: ScreenGeometry = {
      screenWidth: 3440,
      screenHeight: 1440,
      imageWidth: 1280,
      imageHeight: 535,
      scaleFactor: 1,
    };
    const { driver, orchestrator, capturedBodies } = await setupHarness({
      geometry,
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Matomo Analytics - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 12,
          activeUrl: 'https://analytics.omnisyncfi.nl/index.php',
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Clicking Behaviour icon in sidebar',
          done: true,
          actions: [{ type: 'click', x: 27, y: 139, coordSpace: 'image', label: 'Behaviour' }],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Open Behaviour in Matomo', mode: 'hybrid', dryRun: false });
    expect(capturedBodies[0]).toContain('3440x1440');
    expect(capturedBodies[0]).toContain('1280x535');
    expect(capturedBodies[0]).toContain('https://analytics.omnisyncfi.nl/index.php');

    const click = driver.executed.find((a) => a.type === 'click');
    expect(click).toMatchObject({
      type: 'click',
      x: Math.round((27 * 3440) / 1280), // 73
      y: Math.round((139 * 1440) / 535), // 374
      coordSpace: 'screen',
    });
  });

  it('T02: snaps unlabeled-elementId click to exact A11y MenuItem bounds even when model guesses wrong pixels', async () => {
    const { driver, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Matomo - Google Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [
            {
              id: 'uia-12',
              role: 'MenuItem',
              name: 'Behaviour',
              bounds: { x: 18, y: 390, width: 160, height: 38 },
            },
          ],
        },
      ],
      responses: [
        () => ({
          summary: 'Opening Behaviour menu',
          done: true,
          actions: [{ type: 'click', x: 24, y: 135, label: 'Behaviour menu' }],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Open Behaviour menu', mode: 'hybrid', dryRun: false });
    const click = driver.executed.find((a) => a.type === 'click');
    expect(click).toMatchObject({
      type: 'click',
      x: 98, // 18 + 80
      y: 409, // 390 + 19
      elementId: 'uia-12',
    });
  });

  it('T03: injects Universal Web & Dashboard Navigator built-in skill for browser tasks', async () => {
    const { skills } = await setupHarness({ snapshots: [], responses: [() => ({ done: true, actions: [] })] });
    const relevant = skills.findRelevantSkills(
      'Check analytics in Matomo',
      'Matomo - Google Chrome',
      'chrome',
    );
    expect(relevant.some((s) => s.slug === 'universal-web-browsing')).toBe(true);
  });

  it('T04: focuses Chrome and executes Ctrl+F find-and-activate workflow cleanly', async () => {
    const { driver, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'OmniSyncFi - Google Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 8,
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Using Ctrl+F to activate Events link',
          done: true,
          actions: [
            { type: 'focus_window', appName: 'chrome', titleContains: 'OmniSyncFi' },
            { type: 'hotkey', keys: ['ctrl', 'f'] },
            { type: 'type', text: 'Events', pressEnter: true },
            { type: 'hotkey', keys: ['esc'] },
            { type: 'hotkey', keys: ['enter'] },
          ],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Find and open Events in Chrome', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(driver.executed.map((a) => a.type)).toEqual(['hotkey', 'type', 'hotkey', 'hotkey']);
  });

  it('T05: understands every spelling of a shortcut (Home, End, +, -, arrows, PgDn, F5, Esc)', () => {
    expect(normalizeHotkey(['ctrl', 'home'])).toEqual({ modifiers: ['ctrl'], key: 'home' });
    expect(normalizeHotkey(['ctrl', '+'])).toEqual({ modifiers: ['ctrl'], key: '+' });
    expect(normalizeHotkey(['ctrl++'])).toEqual({ modifiers: ['ctrl'], key: '+' });
    expect(normalizeHotkey(['ctrl', '-'])).toEqual({ modifiers: ['ctrl'], key: '-' });
    expect(normalizeHotkey(['cmd+shift+P'])).toEqual({ modifiers: ['meta', 'shift'], key: 'p' });
    expect(normalizeHotkey(['alt', 'ArrowLeft'])).toEqual({ modifiers: ['alt'], key: 'left' });
    expect(normalizeHotkey(['PgDn'])).toEqual({ modifiers: [], key: 'pagedown' });
    expect(normalizeHotkey(['F5'])).toEqual({ modifiers: [], key: 'f5' });
    expect(normalizeHotkey(['Esc'])).toEqual({ modifiers: [], key: 'escape' });
    expect(normalizeHotkey(['Enter'])).toEqual({ modifiers: [], key: 'return' });
    expect(normalizeHotkey([' '])).toEqual({ modifiers: [], key: 'space' });
    expect(normalizeHotkey(['win'])).toEqual({ modifiers: ['meta'], key: '' });
  });
});

describe('Round 2: Modern Web UI/UX Patterns (Tasks 6–10)', () => {
  it('T06: navigates Matomo collapsed sidebar Behaviour -> Events and extracts Chute event count', async () => {
    const { driver, orchestrator } = await setupHarness({
      geometry: { screenWidth: 3440, screenHeight: 1440, imageWidth: 1920, imageHeight: 804, scaleFactor: 1 },
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'OmniSyncFi - Matomo - Chrome',
          processName: 'chrome',
          activeUrl: 'https://analytics.omnisyncfi.nl/index.php?idSite=2',
          capturedAt: Date.now(),
          captureDurationMs: 18,
          nodes: [
            { id: 'uia-1', role: 'MenuItem', name: 'Behaviour', bounds: { x: 20, y: 310, width: 170, height: 36 } },
            { id: 'uia-2', role: 'Hyperlink', name: 'Events', bounds: { x: 40, y: 355, width: 150, height: 30 } },
          ],
        },
        {
          platform: 'win32',
          windowTitle: 'Events - OmniSyncFi - Matomo - Chrome',
          processName: 'chrome',
          activeUrl: 'https://analytics.omnisyncfi.nl/index.php?module=CoreHome&subcategory=Events_Events',
          capturedAt: Date.now(),
          captureDurationMs: 15,
          nodes: [
            { id: 'uia-20', role: 'Text', name: 'chute_launch: 87 events since yesterday', bounds: { x: 300, y: 420, width: 400, height: 28 } },
          ],
        },
      ],
      responses: [
        () => ({
          summary: 'Clicking Behaviour menu',
          done: false,
          actions: [{ type: 'click', x: 105, y: 328, elementId: 'uia-1', label: 'Behaviour' }],
        }),
        () => {
          return {
            summary: 'Clicking Events submenu',
            done: false,
            actions: [{ type: 'click', x: 115, y: 370, elementId: 'uia-2', label: 'Events' }],
          };
        },
        () => ({
          summary: 'Found 87 Chute events since yesterday.',
          answer: 'Matomo recorded 87 events relating to the Chute app since yesterday.',
          done: true,
          actions: [],
        }),
      ],
    });

    const res = await orchestrator.runCommand({
      prompt: 'Check how many events relating to the chute app were registered since yesterday in Matomo',
      mode: 'hybrid',
      dryRun: false,
    });
    expect(res.status).toBe('completed');
    expect(res.answerText).toContain('87');
    expect(driver.executed.filter((a) => a.type === 'click').length).toBe(2);
  });

  it('T07: detects stuck repeated click on unchanged screen and prompts agent to pivot strategy', async () => {
    const { orchestrator, capturedBodies } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Dashboard - Chrome',
          processName: 'chrome',
          activeUrl: 'https://analytics.omnisyncfi.nl/',
          capturedAt: Date.now(),
          captureDurationMs: 12,
          nodes: [{ id: 'uia-0', role: 'Button', name: 'Matomo Logo', bounds: { x: 10, y: 110, width: 40, height: 40 } }],
        },
      ],
      responses: [
        () => ({
          summary: 'First click at logo area',
          done: false,
          actions: [{ type: 'click', x: 25, y: 130, label: 'Sidebar icon' }],
        }),
        () => ({
          summary: 'Second click at same area',
          done: false,
          actions: [{ type: 'click', x: 27, y: 132, label: 'Sidebar icon' }],
        }),
        () => ({
          summary: 'Pivoted to Ctrl+F after loop warning',
          answer: 'Navigated via keyboard search.',
          done: true,
          actions: [{ type: 'hotkey', keys: ['ctrl', 'f'] }],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Open Events menu', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(capturedBodies[2]).toContain('STUCK LOOP DETECTED');
  });

  it('T08: dismisses cookie consent modal via elementId before clicking target CTA', async () => {
    const { driver, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Example Site - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [
            { id: 'cookie-accept', role: 'Button', name: 'Accept all', bounds: { x: 1200, y: 800, width: 140, height: 44 } },
            { id: 'pricing-link', role: 'Hyperlink', name: 'Pricing', bounds: { x: 600, y: 80, width: 90, height: 32 } },
          ],
        },
      ],
      responses: [
        () => ({
          summary: 'Accepting cookies then opening Pricing',
          done: true,
          actions: [
            { type: 'click', x: 0, y: 0, elementId: 'cookie-accept', label: 'Accept all' },
            { type: 'click', x: 0, y: 0, elementId: 'pricing-link', label: 'Pricing' },
          ],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Dismiss cookies and open Pricing', mode: 'hybrid', dryRun: false });
    const clicks = driver.executed.filter((a) => a.type === 'click') as Array<Extract<ComputerAction, { type: 'click' }>>;
    expect(clicks).toHaveLength(2);
    expect(clicks[0]).toMatchObject({ x: 1270, y: 822 });
    expect(clicks[1]).toMatchObject({ x: 645, y: 96 });
  });

  it('T09: navigates SaaS app using Ctrl+K command palette', async () => {
    const { driver, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Notion - Workspace - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 9,
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Opening command palette to jump to Roadmap',
          done: true,
          actions: [
            { type: 'hotkey', keys: ['ctrl', 'k'] },
            { type: 'type', text: 'Roadmap', pressEnter: true },
          ],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Open Roadmap in Notion', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(driver.executed[0]).toEqual({ type: 'hotkey', keys: ['ctrl', 'k'] });
    expect(driver.executed[1]).toEqual({ type: 'type', text: 'Roadmap', pressEnter: true });
  });

  it('T10: operates date-range dropdown and filters table for "chute"', async () => {
    const { driver, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Analytics - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 11,
          nodes: [
            { id: 'date-picker', role: 'ComboBox', name: 'Date range', bounds: { x: 400, y: 120, width: 160, height: 36 } },
            { id: 'table-filter', role: 'Edit', name: 'Search table', bounds: { x: 800, y: 300, width: 220, height: 34 } },
          ],
        },
      ],
      responses: [
        () => ({
          summary: 'Selecting Last 7 days and filtering for chute',
          answer: 'Filtered analytics table for chute over the last 7 days.',
          done: true,
          actions: [
            { type: 'click', x: 0, y: 0, elementId: 'date-picker', label: 'Date range' },
            { type: 'hotkey', keys: ['arrowdown'] },
            { type: 'hotkey', keys: ['enter'] },
            { type: 'click', x: 0, y: 0, elementId: 'table-filter', label: 'Search table' },
            { type: 'type', text: 'chute', pressEnter: true },
          ],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Filter analytics for chute last 7 days', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(driver.executed.map((a) => a.type)).toEqual(['click', 'hotkey', 'hotkey', 'click', 'type']);
  });
});

describe('Round 3: Multi-Step Cross-App & Interactive Workflows (Tasks 11–15)', () => {
  it('T11: fetches blog page, saves real Markdown summary, and opens the saved file', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-r3-t11-'));
    const opened: string[] = [];

    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    store.updateSettings({
      activeMode: 'fast-path',
      activeProvider: 'groq-free',
      autoFailover: false,
      dryRun: false,
      verifierEnabled: false,
    });

    let call = 0;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('omnisyncfi.nl/blog')) {
        return new Response('<html><body><h1>OmniSyncFi Blog</h1><p>Audio DSP deep dive and sync tools.</p></body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      call++;
      if (call === 1) {
        return makeJsonResponse({
          summary: 'Fetching blog content',
          done: false,
          actions: [{ type: 'fetch_url', url: 'https://omnisyncfi.nl/blog', label: 'Read blog' }],
        });
      }
      return makeJsonResponse({
        summary: 'Saved and opened real summary.',
        answer: 'Saved real blog summary to blog-summary.md.',
        done: true,
        actions: [
          {
            type: 'save_document',
            filename: 'blog-summary.md',
            format: 'md',
            content: '# OmniSyncFi Blog\n\nCovers audio DSP deep dive and sync tools.',
            openAfterSave: true,
          },
        ],
      });
    });

    const driver = new MockDriver([]);
    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      {
        documentsDir: tmpDir,
        openFile: async (p) => { opened.push(p); },
      },
    );

    const res = await orchestrator.runCommand({
      prompt: 'Read omnisyncfi.nl/blog and save a summary then open it',
      mode: 'fast-path',
      dryRun: false,
    });
    expect(res.status).toBe('completed');
    expect(res.savedFiles).toHaveLength(1);
    expect(opened).toHaveLength(1);
    expect(fs.readFileSync(opened[0], 'utf8')).toContain('audio DSP deep dive');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('T12: pauses on login wall via ask_user and completes once user confirms login', async () => {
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

    let call = 0;
    const mockFetch = vi.fn(async () => {
      call++;
      if (call === 1) {
        return makeJsonResponse({
          summary: 'Login wall detected, asking user to sign in.',
          done: false,
          actions: [
            {
              type: 'ask_user',
              question: 'Please sign in to Matomo in Chrome, then let me know to continue.',
              kind: 'confirm',
              suggestions: ['I logged in, continue', 'Cancel'],
            },
          ],
        });
      }
      return makeJsonResponse({
        summary: 'Resumed after login and read events.',
        answer: 'Matomo shows 42 Chute events since yesterday.',
        done: true,
        actions: [],
      });
    });

    const driver = new MockDriver([
      {
        platform: 'win32',
        windowTitle: 'Sign in - Matomo - Chrome',
        processName: 'chrome',
        activeUrl: 'https://analytics.omnisyncfi.nl/login',
        capturedAt: Date.now(),
        captureDurationMs: 10,
        nodes: [{ id: 'pw', role: 'Edit', name: 'Password', bounds: { x: 600, y: 400, width: 240, height: 36 } }],
      },
    ]);

    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      {
        onSessionEvent: (ev) => {
          if (ev.pendingQuestion) {
            setTimeout(() => orchestrator.answerQuestion(ev.pendingQuestion!.id, 'I logged in, continue'), 20);
          }
        },
      },
    );

    const res = await orchestrator.runCommand({
      prompt: 'Check Matomo events for chute',
      mode: 'hybrid',
      dryRun: false,
    });
    expect(res.status).toBe('completed');
    expect(res.answerText).toContain('42 Chute events');
  });

  it('T13: handles infinite scroll until target bottom item appears in A11y tree', async () => {
    const { driver, orchestrator } = await setupHarness({
      geometry: { screenWidth: 1920, screenHeight: 1080, imageWidth: 1920, imageHeight: 1080, scaleFactor: 1 },
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Feed - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [{ id: 'item-1', role: 'ListItem', name: 'Top item', bounds: { x: 400, y: 200, width: 600, height: 80 } }],
        },
        {
          platform: 'win32',
          windowTitle: 'Feed - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [{ id: 'item-99', role: 'ListItem', name: 'Archive Footer v1.0', bounds: { x: 400, y: 800, width: 600, height: 80 } }],
        },
      ],
      responses: [
        () => {
          driver.advanceSnapshot();
          return {
            summary: 'Scrolling down to load more items',
            done: false,
            actions: [{ type: 'scroll', x: 700, y: 500, deltaY: 600 }],
          };
        },
        () => ({
          summary: 'Found bottom item after scrolling.',
          answer: 'Bottom item is "Archive Footer v1.0".',
          done: true,
          actions: [],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Scroll to bottom and read footer item', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.answerText).toContain('Archive Footer v1.0');
    expect(driver.executed.some((a) => a.type === 'scroll')).toBe(true);
  });

  it('T14: remembers user preference across steps via remember action', async () => {
    const { store, orchestrator } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Analytics - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 8,
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Saved your default analytics range preference.',
          answer: 'I will remember to use a 7-day range for analytics.',
          done: true,
          actions: [
            { type: 'remember', content: 'Prefer 7-day window in Matomo', category: 'preference', appScope: 'chrome' },
          ],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Always check 7-day window in Matomo', mode: 'hybrid', dryRun: false });
    const memories = store.listMemories(10);
    expect(memories.some((m) => m.content.includes('7-day window'))).toBe(true);
  });

  it('T15: aligns physical clicks and logical DIP overlay cursor on 150% HiDPI 4K display (3840x2160)', async () => {
    const geometry: ScreenGeometry = {
      screenWidth: 3840,
      screenHeight: 2160,
      imageWidth: 1920,
      imageHeight: 1080,
      scaleFactor: 1.5,
    };
    const { driver, orchestrator, overlays } = await setupHarness({
      geometry,
      snapshots: [
        {
          platform: 'win32',
          windowTitle: '4K App - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 9,
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Clicking button at image center',
          done: true,
          actions: [{ type: 'click', x: 960, y: 540, coordSpace: 'image', label: 'Center CTA' }],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Click center button', mode: 'hybrid', dryRun: false });
    const click = driver.executed.find((a) => a.type === 'click') as Extract<ComputerAction, { type: 'click' }>;
    expect(click.x).toBe(1920);
    expect(click.y).toBe(1080);

    const cursorOverlay = overlays.find((o) => o.cursor.visible && o.cursor.clicking);
    expect(cursorOverlay?.cursor.x).toBe(Math.round(1920 / 1.5)); // 1280
    expect(cursorOverlay?.cursor.y).toBe(Math.round(1080 / 1.5)); // 720
  });
});

describe('Round 4: Complex Autonomous Edge Cases & Stress Tests (Tasks 16–20)', () => {
  it('T16: Supervisor Verifier steers Actor from Overview to Behaviour -> Events until achieved', async () => {
    const { orchestrator } = await setupHarness({
      verifierEnabled: true,
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Overview - Matomo - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [{ id: 'ev', role: 'Hyperlink', name: 'Events', bounds: { x: 40, y: 360, width: 120, height: 30 } }],
        },
      ],
      responses: [
        () => ({
          summary: 'Opened Matomo Overview.',
          done: true,
          actions: [],
        }),
        // Verifier rejects Overview
        () => ({
          achieved: false,
          confidence: 0.9,
          steering: 'Click the Events link (elementId "ev") to see Chute events.',
        }),
        // Actor follows steering
        () => ({
          summary: 'Opened Events report.',
          answer: '19 Chute events recorded since yesterday.',
          done: true,
          actions: [{ type: 'click', x: 0, y: 0, elementId: 'ev', label: 'Events' }],
        }),
        // Verifier approves
        () => ({
          achieved: true,
          confidence: 0.95,
          answer: '19 Chute events recorded since yesterday.',
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Get Chute event count in Matomo', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.verified).toBe(true);
    expect(res.answerText).toContain('19 Chute events');
  });

  it('T17: incorporates mid-flight live user steering instruction on next step', async () => {
    const { orchestrator, capturedBodies } = await setupHarness({
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Matomo - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [],
        },
      ],
      responses: [
        () => {
          orchestrator.queueSteering('check last 7 days instead of yesterday', false);
          return {
            summary: 'Checking yesterday first.',
            done: false,
            actions: [{ type: 'wait', ms: 60 }],
          };
        },
        () => ({
          summary: 'Switched to 7 days per user steering.',
          answer: '312 Chute events over the last 7 days.',
          done: true,
          actions: [],
        }),
      ],
    });

    const res = await orchestrator.runCommand({ prompt: 'Check Chute events', mode: 'hybrid', dryRun: false });
    expect(res.status).toBe('completed');
    expect(capturedBodies[1]).toContain('check last 7 days instead of yesterday');
  });

  it('T18: blocks Playwright browser_* MCP calls on logged-in browser goals while allowing public ones', () => {
    expect(isLoggedInOrActiveBrowserGoal('Check analytics.omnisyncfi.nl in my open Chrome browser')).toBe(true);
    expect(isLoggedInOrActiveBrowserGoal('Analyze Matomo events since yesterday')).toBe(true);
    expect(isLoggedInOrActiveBrowserGoal('Inspect my Gmail inbox')).toBe(true);
    expect(isLoggedInOrActiveBrowserGoal('Scrape public pricing table from example.com')).toBe(false);
  });

  it('T19: scales norm1000 coordinates for click, drag, and scroll on 3440x1440 ultrawide display', async () => {
    const { driver, orchestrator } = await setupHarness({
      geometry: { screenWidth: 3440, screenHeight: 1440, imageWidth: 1920, imageHeight: 804, scaleFactor: 1 },
      snapshots: [
        {
          platform: 'win32',
          windowTitle: 'Canvas - Chrome',
          processName: 'chrome',
          capturedAt: Date.now(),
          captureDurationMs: 10,
          nodes: [],
        },
      ],
      responses: [
        () => ({
          summary: 'Executing norm1000 click, drag, and scroll',
          done: true,
          actions: [
            { type: 'click', x: 500, y: 500, coordSpace: 'norm1000', label: 'Center' },
            { type: 'drag', fromX: 250, fromY: 500, toX: 750, toY: 500, coordSpace: 'norm1000' },
            { type: 'scroll', x: 500, y: 500, deltaY: 300, coordSpace: 'norm1000' },
          ],
        }),
      ],
    });

    await orchestrator.runCommand({ prompt: 'Interact with canvas', mode: 'hybrid', dryRun: false });
    expect(driver.executed[0]).toMatchObject({ type: 'click', x: 1720, y: 720 });
    expect(driver.executed[1]).toMatchObject({ type: 'drag', fromX: 860, fromY: 720, toX: 2580, toY: 720 });
    expect(driver.executed[2]).toMatchObject({ type: 'scroll', x: 1720, y: 720, deltaY: 300 });
  });

  it('T20: mega-workflow handles stuck click + elementId click + rejects placeholder save_document + writes real report', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-r4-t20-'));
    const opened: string[] = [];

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
      maxAgentSteps: 8,
    });

    let call = 0;
    const mockFetch = vi.fn(async () => {
      call++;
      if (call === 1) {
        return makeJsonResponse({
          summary: 'Trying Behaviour icon',
          done: false,
          actions: [{ type: 'click', x: 25, y: 130, label: 'Sidebar icon' }],
        });
      }
      if (call === 2) {
        return makeJsonResponse({
          summary: 'Clicking same spot again',
          done: false,
          actions: [{ type: 'click', x: 26, y: 131, label: 'Sidebar icon' }],
        });
      }
      if (call === 3) {
        return makeJsonResponse({
          summary: 'Pivoting to exact elementId and accidentally emitting placeholder doc',
          done: false,
          actions: [
            { type: 'click', x: 0, y: 0, elementId: 'ev-btn', label: 'Events' },
            { type: 'save_document', filename: 'matomo.md', format: 'md', content: '# Report\n\nEvents: {{count}}' },
          ],
        });
      }
      return makeJsonResponse({
        summary: 'Saved real Matomo Events report.',
        answer: 'Saved real Matomo Events report (128 Chute events).',
        done: true,
        actions: [
          {
            type: 'save_document',
            filename: 'matomo.md',
            format: 'md',
            content: '# Matomo Chute Report\n\nTotal Chute events since yesterday: **128**.',
            openAfterSave: true,
          },
        ],
      });
    });

    const driver = new MockDriver([
      {
        platform: 'win32',
        windowTitle: 'Matomo - Chrome',
        processName: 'chrome',
        activeUrl: 'https://analytics.omnisyncfi.nl/index.php',
        capturedAt: Date.now(),
        captureDurationMs: 12,
        nodes: [{ id: 'ev-btn', role: 'Hyperlink', name: 'Events', bounds: { x: 40, y: 360, width: 140, height: 32 } }],
      },
    ]);

    const orchestrator = new SessionOrchestrator(
      store,
      driver,
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      { documentsDir: tmpDir, openFile: async (p) => { opened.push(p); } },
    );

    const res = await orchestrator.runCommand({
      prompt: 'Open Matomo Events, save report, and open it',
      mode: 'hybrid',
      dryRun: false,
    });
    expect(res.status).toBe('completed');
    expect(opened).toHaveLength(1);
    const saved = fs.readFileSync(opened[0], 'utf8');
    expect(saved).toContain('**128**');
    expect(saved).not.toContain('{{count}}');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.runIf(process.platform === 'win32')(
    'T21: boots real Windows UIA worker via temp -File with zero ENAMETOOLONG',
    async () => {
      const driver = new WindowsDriver();
      try {
        const snap = await driver.inspectA11yTree();
        expect(snap.error).toBeUndefined();
      } finally {
        driver.dispose();
      }
    },
    40_000,
  );
});
