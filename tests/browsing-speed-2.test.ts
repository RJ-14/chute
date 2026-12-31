import { describe, expect, it, vi } from 'vitest';
import type { A11yNode, A11ySnapshot, ComputerAction, MemoryItem, McpToolDefinition } from '../src/shared/types';
import {
  classifyDeterministic,
  literalBrowseSequence,
  runDeterministicSequence,
  DeterministicSequence,
} from '../src/main/engine/deterministic';
import { decideScreenshot, estimateImageTokens } from '../src/main/ai/screenshotPolicy';
import {
  compressPreviousSteps,
  dietMemories,
  dietTools,
  diffNodes,
  wantsFullNodes,
} from '../src/main/ai/promptDiet';
import { buildUserContext } from '../src/main/ai/providers';
import { stableNodeIds } from '../src/main/os/snapshot';
import { ParallelWorkerClient, WorkerLike } from '../src/main/os/workerPool';
import { formatBenchmark, runBenchmark } from '../src/main/engine/benchmark';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { DryRunDriver } from '../src/main/os/dryrun';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';

const node = (id: string, name: string, x = 100, y = 100, role = 'Button'): A11yNode => ({
  id,
  role,
  name,
  bounds: { x, y, width: 120, height: 32 },
  enabled: true,
});

const snapshot = (nodes: A11yNode[], extra: Partial<A11ySnapshot> = {}): A11ySnapshot => ({
  platform: 'win32',
  windowTitle: 'Orders',
  processName: 'chrome',
  activeUrl: 'https://app.example.com/orders',
  capturedAt: 0,
  captureDurationMs: 1,
  nodes,
  ...extra,
});

const richSnapshot = (count: number, goalWord = 'Export'): A11ySnapshot =>
  snapshot([
    node('n-goal', goalWord, 40, 40),
    ...Array.from({ length: count - 1 }, (_, i) => node(`n-${i}`, `Control ${i}`, 40 + (i % 5) * 160, 100 + Math.floor(i / 5) * 44)),
  ]);

describe('deterministic sequences', () => {
  it('classifies only low-risk reversible actions as allow', () => {
    expect(classifyDeterministic({ type: 'open_url', url: 'https://example.com' })).toBe('allow');
    expect(classifyDeterministic({ type: 'open_url', url: 'https://user:secret@example.com' })).toBe('deny');
    expect(classifyDeterministic({ type: 'open_url', url: 'file:///etc/passwd' })).toBe('deny');
    expect(classifyDeterministic({ type: 'click', x: 1, y: 2, elementId: 'n-1', label: 'Next' })).toBe('allow');
    expect(classifyDeterministic({ type: 'click', x: 1, y: 2, elementId: 'n-1', label: 'Pay now' })).toBe('sensitive');
    expect(classifyDeterministic({ type: 'click', x: 1, y: 2, label: 'Next' })).toBe('deny');
    expect(classifyDeterministic({ type: 'type', text: 'hello', pressEnter: true })).toBe('sensitive');
    expect(classifyDeterministic({ type: 'type', text: 'hello' })).toBe('deny');
    expect(classifyDeterministic({ type: 'hotkey', keys: ['ctrl', 'l'] })).toBe('allow');
    expect(classifyDeterministic({ type: 'hotkey', keys: ['enter'] })).toBe('sensitive');
    expect(classifyDeterministic({ type: 'sign_in' })).toBe('sensitive');
    expect(classifyDeterministic({ type: 'drag', fromX: 0, fromY: 0, toX: 9, toY: 9 })).toBe('deny');
  });

  it('records retroactive context for every executed step', async () => {
    const executed: ComputerAction[] = [];
    const sequence: DeterministicSequence = {
      name: 'learned pagination',
      completesAsk: false,
      steps: [
        { action: { type: 'open_url', url: 'https://example.com/list' }, why: 'known list page' },
        {
          action: { type: 'click', x: 10, y: 10, elementId: 'n-next', label: 'Next' },
          why: 'plain pagination',
          precondition: { urlIncludes: 'example.com', nodeNameIncludes: 'Next' },
        },
      ],
    };
    const result = await runDeterministicSequence(sequence, {
      signal: new AbortController().signal,
      screen: () => snapshot([node('n-next', 'Next')], { activeUrl: 'https://example.com/list' }),
      execute: async (action) => {
        executed.push(action);
        return { ok: true, note: 'done' };
      },
    });
    expect(result.status).toBe('completed');
    expect(executed).toHaveLength(2);
    const record = result.records.join('\n');
    expect(record).toContain('open_url https://example.com/list');
    expect(record).toContain('why: known list page');
    expect(record).toContain('click "Next"');
    expect(record).toContain('Current page: https://example.com/list');
    expect(record).toContain('The model continues the task from here');
  });

  it('stops before a sensitive step and escalates to the model', async () => {
    const executed: string[] = [];
    const result = await runDeterministicSequence(
      {
        name: 'checkout-ish',
        completesAsk: false,
        steps: [
          { action: { type: 'scroll', x: 1, y: 1, deltaY: 300 }, why: 'see the footer' },
          { action: { type: 'click', x: 1, y: 1, elementId: 'n-pay', label: 'Pay now' }, why: 'learned step' },
        ],
      },
      {
        signal: new AbortController().signal,
        screen: () => snapshot([]),
        execute: async (action) => {
          executed.push(action.type);
          return { ok: true, note: 'done' };
        },
      },
    );
    expect(result.status).toBe('escalated');
    expect(executed).toEqual(['scroll']);
    expect(result.reason).toContain('sensitive');
    expect(result.records.join('\n')).toContain('The model takes over from here');
  });

  it('escalates on precondition mismatch, failure, user control and budget', async () => {
    const base = {
      signal: new AbortController().signal,
      screen: () => snapshot([node('n-1', 'Other')], { activeUrl: 'https://elsewhere.example/' }),
      execute: async () => ({ ok: true, note: 'done' }),
    };
    const mismatch = await runDeterministicSequence(
      {
        name: 'x',
        completesAsk: false,
        steps: [{ action: { type: 'scroll', x: 1, y: 1, deltaY: 1 }, why: 'w', precondition: { urlIncludes: 'example.com/orders' } }],
      },
      base,
    );
    expect(mismatch.status).toBe('escalated');
    expect(mismatch.reason).toContain('precondition');

    const failed = await runDeterministicSequence(
      { name: 'x', completesAsk: false, steps: [{ action: { type: 'open_url', url: 'https://example.com' }, why: 'w' }] },
      { ...base, execute: async () => ({ ok: false, note: 'blocked by rules' }) },
    );
    expect(failed.status).toBe('escalated');
    expect(failed.records.join('\n')).toContain('did not run');

    const taken = await runDeterministicSequence(
      { name: 'x', completesAsk: false, steps: [{ action: { type: 'scroll', x: 1, y: 1, deltaY: 1 }, why: 'w' }] },
      { ...base, userHasControl: () => true },
    );
    expect(taken.status).toBe('escalated');
    expect(taken.reason).toContain('user took control');
    expect(taken.stepsRun).toBe(0);

    const overBudget = await runDeterministicSequence(
      {
        name: 'x',
        completesAsk: false,
        steps: Array.from({ length: 9 }, () => ({ action: { type: 'wait', ms: 1 } as ComputerAction, why: 'w' })),
      },
      base,
    );
    expect(overBudget.status).toBe('escalated');
    expect(overBudget.stepsRun).toBe(0);
  });

  it('aborts on the run signal (Esc)', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runDeterministicSequence(
      { name: 'x', completesAsk: true, steps: [{ action: { type: 'open_url', url: 'https://example.com' }, why: 'w' }] },
      { signal: controller.signal, screen: () => snapshot([]), execute: async () => ({ ok: true, note: 'done' }) },
    );
    expect(result.status).toBe('aborted');
    expect(result.stepsRun).toBe(0);
  });

  it('builds literal sequences only for literal asks', () => {
    expect(literalBrowseSequence('open example.com')?.steps[0].action).toEqual({ type: 'open_url', url: 'https://example.com' });
    expect(literalBrowseSequence('search chute on youtube')?.completesAsk).toBe(true);
    expect(literalBrowseSequence('open example.com and check the prices')).toBeUndefined();
    expect(literalBrowseSequence('what is on example.com today?')).toBeUndefined();
    // A filename is not an address, however domain-shaped it looks.
    expect(literalBrowseSequence('open report.md')).toBeUndefined();
    expect(literalBrowseSequence('open notes.txt')).toBeUndefined();
  });
});

describe('adaptive screenshot policy', () => {
  const decide = (over: Partial<Parameters<typeof decideScreenshot>[0]>) =>
    decideScreenshot({ mode: 'hybrid', setting: 'adaptive', step: 2, goal: 'export the orders', a11y: richSnapshot(30), ...over });

  it('skips the screenshot when the tree is rich and matches the goal', () => {
    expect(decide({}).kind).toBe('none');
    expect(decide({ a11y: richSnapshot(45, 'Unrelated') }).kind).toBe('none');
  });

  it('shrinks when usable, full when sparse, missing or careful', () => {
    expect(decide({ a11y: richSnapshot(12, 'Unrelated') })).toMatchObject({ kind: 'small', maxWidth: 1024 });
    expect(decide({ a11y: richSnapshot(3) }).kind).toBe('full');
    expect(decide({ a11y: undefined }).kind).toBe('full');
    expect(decide({ careful: true }).kind).toBe('full');
    expect(decide({ a11y: snapshot([], { accessibilityDenied: true }) }).kind).toBe('full');
  });

  it('honours the setting and the mode', () => {
    expect(decide({ setting: 'always' }).kind).toBe('full');
    expect(decide({ setting: 'never', a11y: undefined }).kind).toBe('none');
    expect(decide({ mode: 'fast-path', setting: 'always' }).kind).toBe('none');
    expect(decide({ mode: 'live-stream', setting: 'never' }).kind).toBe('full');
  });

  it('estimates image tokens by area', () => {
    expect(estimateImageTokens(1600, 900)).toBe(1920);
    expect(estimateImageTokens(1024, 576)).toBeLessThan(estimateImageTokens(1600, 900) / 2);
  });
});

describe('prompt diet', () => {
  it('keeps app-scoped and relevant memories, caps the rest', () => {
    const memories: MemoryItem[] = [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `m${i}`,
        category: 'fact' as const,
        content: `Unrelated note about topic ${i} and other things`,
        createdAt: 0,
        updatedAt: 0,
      })),
      { id: 'scoped', category: 'preference', content: 'Always export as CSV', appScope: 'chrome', createdAt: 0, updatedAt: 0 },
      { id: 'relevant', category: 'fact', content: 'The orders export lives under Reports', createdAt: 0, updatedAt: 0 },
    ];
    const { kept, omitted } = dietMemories(memories, { goal: 'export the orders', processName: 'chrome' });
    expect(kept.map((m) => m.id)).toContain('scoped');
    expect(kept.map((m) => m.id)).toContain('relevant');
    expect(kept).toHaveLength(6);
    expect(omitted).toBe(6);
    expect(dietMemories(memories.slice(0, 3), { goal: 'x' }).omitted).toBe(0);
  });

  it('keeps relevant MCP tools and still shows some when none match', () => {
    const tools: McpToolDefinition[] = [
      ...Array.from({ length: 20 }, (_, i) => ({ serverId: 's', serverName: 'misc', name: `tool_${i}`, description: 'does a thing' })),
      { serverId: 's', serverName: 'files', name: 'search_orders', description: 'search orders by id' },
    ];
    const { kept, omitted } = dietTools(tools, { goal: 'search the orders' });
    expect(kept.map((t) => t.name)).toContain('search_orders');
    expect(kept.length).toBeLessThanOrEqual(12);
    expect(omitted).toBeGreaterThan(0);
    const none = dietTools(tools, { goal: 'paint a fence' });
    expect(none.kept.length).toBeGreaterThan(0);
    expect(none.kept.length).toBeLessThanOrEqual(8);
  });

  it('compresses old steps harder than recent and factual ones', () => {
    const steps = [
      ...Array.from({ length: 12 }, (_, i) => `Summary ${i} ${'with plenty of detail '.repeat(20)}`),
      `[Fetched https://example.com]: ${'page text '.repeat(100)}`,
      'Latest summary',
    ];
    const compressed = compressPreviousSteps(steps);
    const raw = steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
    expect(compressed.length).toBeLessThan(raw.length * 0.6);
    expect(compressed).toContain('Latest summary');
    expect(compressed).toContain('[Fetched https://example.com]');
    expect(compressed).toContain('1. Summary 0');
  });

  it('diffs nodes only for the same window with mostly unchanged nodes', () => {
    const before = richSnapshot(24);
    const afterNodes = before.nodes.map((n, i) => (i === 0 ? { ...n, name: 'Export CSV' } : n));
    const after = snapshot(afterNodes);
    const diff = diffNodes(before, before.nodes, after, after.nodes);
    expect(diff.useDiff).toBe(true);
    expect(diff.changed.map((n) => n.id)).toEqual(['n-goal']);
    expect(diff.unchangedCount).toBe(23);

    const otherWindow = snapshot(afterNodes, { windowTitle: 'Elsewhere' });
    expect(diffNodes(before, before.nodes, otherWindow, afterNodes).useDiff).toBe(false);
    const mostlyNew = snapshot(Array.from({ length: 24 }, (_, i) => node(`x-${i}`, `New ${i}`)));
    expect(diffNodes(before, before.nodes, mostlyNew, mostlyNew.nodes).useDiff).toBe(false);
    expect(wantsFullNodes('Please send the full node list')).toBe(true);
    expect(wantsFullNodes('Clicked the button')).toBe(false);
  });

  it('stable ids survive an inserted node', () => {
    const base = [node('ax-0', 'Save', 100, 100), node('ax-1', 'Cancel', 300, 100)];
    const inserted = [node('ax-0', 'New banner', 100, 20), node('ax-1', 'Save', 100, 100), node('ax-2', 'Cancel', 300, 100)];
    const a = stableNodeIds(base);
    const b = stableNodeIds(inserted);
    expect(b[1].id).toBe(a[0].id);
    expect(b[2].id).toBe(a[1].id);
    const twins = stableNodeIds([node('ax-0', 'Delete', 100, 100), node('ax-1', 'Delete', 100, 100)]);
    expect(twins[0].id).not.toBe(twins[1].id);
  });

  it('buildUserContext shrinks with the diet and sends diffs', () => {
    const before = richSnapshot(30);
    const after = snapshot(before.nodes.map((n, i) => (i === 0 ? { ...n, name: 'Export CSV' } : n)));
    const req = {
      prompt: 'export the orders',
      mode: 'hybrid' as const,
      stepNumber: 3,
      a11y: after,
      previousA11y: before,
      previousSteps: Array.from({ length: 14 }, (_, i) => `Step ${i} ${'detail '.repeat(40)}`),
      memories: Array.from({ length: 12 }, (_, i) => ({
        id: `m${i}`,
        category: 'fact' as const,
        content: `Memory ${i} about unrelated subject matter and more words here`,
        createdAt: 0,
        updatedAt: 0,
      })),
      mcpTools: Array.from({ length: 28 }, (_, i) => ({
        serverId: 's',
        serverName: 'misc',
        name: `tool_${i}`,
        description: 'does an unrelated thing with arguments',
      })),
      signal: new AbortController().signal,
    };
    const diet = buildUserContext(req);
    const full = buildUserContext({ ...req, diet: false, previousA11y: undefined });
    expect(diet.length).toBeLessThan(full.length * 0.75);
    expect(diet).toContain('UI Nodes changed since last step');
    expect(diet).toContain('unchanged from last step');
    expect(full).toContain('UI Nodes [id,role,name,cx,cy,state?]');
  });
});

describe('parallel native helpers', () => {
  function fakeWorker(delayMs: number, log: string[], name: string): WorkerLike {
    return {
      ensure: async () => {},
      dispose: () => log.push(`${name}:dispose`),
      send: async (payload) => {
        log.push(`${name}:start:${payload.op}`);
        await new Promise((r) => setTimeout(r, delayMs));
        log.push(`${name}:end:${payload.op}`);
        return payload.op as never;
      },
    };
  }

  it('overlaps reads, serialises input, routes unknown ops to input', async () => {
    const log: string[] = [];
    let made = 0;
    const pool = new ParallelWorkerClient(() => fakeWorker(20, log, `w${made++}`), 2);
    const started = Date.now();
    const [a, b] = await Promise.all([pool.send({ op: 'inspect' }), pool.send({ op: 'fingerprint' })]);
    expect([a, b]).toEqual(['inspect', 'fingerprint']);
    expect(Date.now() - started).toBeLessThan(38);

    log.length = 0;
    await Promise.all([pool.send({ op: 'click' }), pool.send({ op: 'type' }), pool.send({ op: 'mystery_op' })]);
    const inputWorker = log[0].split(':')[0];
    expect(log).toEqual([
      `${inputWorker}:start:click`,
      `${inputWorker}:end:click`,
      `${inputWorker}:start:type`,
      `${inputWorker}:end:type`,
      `${inputWorker}:start:mystery_op`,
      `${inputWorker}:end:mystery_op`,
    ]);
    pool.dispose();
    expect(log.filter((l) => l.endsWith(':dispose'))).toHaveLength(3);
  });

  it('keeps the input lane alive after a failure', async () => {
    let calls = 0;
    const flaky: WorkerLike = {
      ensure: async () => {},
      dispose: () => {},
      send: async (payload) => {
        calls++;
        if (payload.op === 'click') throw new Error('boom');
        return payload.op as never;
      },
    };
    const pool = new ParallelWorkerClient(() => flaky, 1);
    await expect(pool.send({ op: 'click' })).rejects.toThrow('boom');
    await expect(pool.send({ op: 'type' })).resolves.toBe('type');
    expect(calls).toBeGreaterThanOrEqual(2);
  });
});

describe('browsing benchmark', () => {
  it('current policy beats baseline on calls, bytes and prompt size', () => {
    const results = runBenchmark();
    const sum = (side: 'baseline' | 'current', pick: (t: (typeof results)[0]['baseline']) => number) =>
      results.reduce((acc, r) => acc + pick(r[side]), 0);
    expect(sum('current', (t) => t.modelCalls)).toBeLessThan(sum('baseline', (t) => t.modelCalls));
    expect(sum('current', (t) => t.screenshotBytes)).toBeLessThan(sum('baseline', (t) => t.screenshotBytes) * 0.4);
    expect(sum('current', (t) => t.promptChars)).toBeLessThan(sum('baseline', (t) => t.promptChars));
    const literal = results.find((r) => r.task === 'open a literal address')!;
    expect(literal.current.modelCalls).toBe(0);
    const sparse = results.find((r) => r.task === 'a sparse video page')!;
    expect(sparse.current.screenshotBytes).toBe(sparse.baseline.screenshotBytes);
    expect(formatBenchmark(results)).toContain('Human seconds are stated assumptions');
  });
});

describe('orchestrator deterministic integration', () => {
  const offline = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;

  async function harness() {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    const osDriver = new DryRunDriver();
    const providers = new AIProviderRegistry(vault, store, offline);
    const orchestrator = new SessionOrchestrator(store, osDriver, providers, {
      captureScreenshotBase64: vi.fn(async () => 'ZmFrZS1pbWFnZQ=='),
    });
    store.updateSettings({ activeMode: 'hybrid', dryRun: false, level: 'permissive', verifierEnabled: false });
    return { store, osDriver, orchestrator };
  }

  it('opens a literal address with no model call', async () => {
    const { osDriver, orchestrator } = await harness();
    const res = await orchestrator.runCommand({ prompt: 'open example.com', mode: 'hybrid' });
    expect(res.status).toBe('completed');
    expect(res.summary).toContain('Opened https://example.com');
    expect(osDriver.executedActions).toContainEqual({ type: 'open_url', url: 'https://example.com' });
    expect(res.actionsCount).toBe(1);
  });

  it('falls back to the model when deterministic execution is off', async () => {
    const { store, orchestrator } = await harness();
    store.updateSettings({ deterministicShortcuts: false });
    const res = await orchestrator.runCommand({ prompt: 'open example.com', mode: 'hybrid' });
    // Offline model: whatever the heuristic path does, it is not the
    // deterministic summary, proving the setting reverses the behaviour.
    expect(res.summary).not.toContain('Opened https://example.com');
  });
});
