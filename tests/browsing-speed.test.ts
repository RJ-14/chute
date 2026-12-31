// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { settleBudget, waitForSettle } from '../src/main/engine/settle';
import { selectPromptNodes, PROMPT_NODE_LIMIT } from '../src/main/ai/promptNodes';
import { clearFetchCache, extractReadableText, fetchReadableUrl, readBodyCapped } from '../src/main/engine/fetchPage';
import { A11yNode } from '../src/shared/types';
import { OSDriver } from '../src/main/os/driver';

function driverWithFingerprint(values: () => string): OSDriver {
  return {
    platform: 'win32',
    getCapabilities: () => ({
      platform: 'win32', driverName: 'fake', supportsA11yTree: true, supportsInputControl: true, supportsScreenCapture: true, notes: '',
    }),
    inspectA11yTree: async () => { throw new Error('not used'); },
    execute: async () => undefined,
    dispose: () => undefined,
    fingerprint: async () => ({ value: values() }),
  } as OSDriver;
}

describe('settle: busy pages cannot burn the whole budget', () => {
  it('returns near the busy cap when the fingerprint never goes quiet', async () => {
    let n = 0;
    const driver = driverWithFingerprint(() => `page-${n++}`);
    const budget = settleBudget([{ type: 'open_url', url: 'https://example.com' }])!;
    const started = performance.now();
    await waitForSettle(driver, { fingerprint: 'before' }, budget, new AbortController().signal);
    const elapsed = performance.now() - started;
    // Old behaviour: full 3000ms maxMs. Busy cap is 900ms after first change.
    expect(elapsed).toBeLessThan(1500);
    expect(elapsed).toBeGreaterThanOrEqual(850);
  });

  it('returns quickly once a click effect settles', async () => {
    let calls = 0;
    const driver = driverWithFingerprint(() => (++calls <= 2 ? 'before' : 'after'));
    const budget = settleBudget([{ type: 'click', x: 1, y: 1 }])!;
    const started = performance.now();
    await waitForSettle(driver, { fingerprint: 'before' }, budget, new AbortController().signal);
    expect(performance.now() - started).toBeLessThan(400);
  });

  it('still waits the change window when nothing happens', async () => {
    const driver = driverWithFingerprint(() => 'same');
    const budget = settleBudget([{ type: 'click', x: 1, y: 1 }])!;
    const started = performance.now();
    await waitForSettle(driver, { fingerprint: 'same' }, budget, new AbortController().signal);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(280);
    expect(elapsed).toBeLessThan(700);
  });
});

function node(id: string, role: string, name: string, x = 0, y = 0, extra: Partial<A11yNode> = {}): A11yNode {
  return { id, role, name, bounds: { x, y, width: 80, height: 24 }, ...extra };
}

describe('prompt node selection', () => {
  it('caps a full browser snapshot and keeps goal-relevant and unblocking controls', () => {
    const nodes: A11yNode[] = [];
    for (let i = 0; i < 80; i++) nodes.push(node(`ax-${i}`, 'Text', `Paragraph text number ${i} about unrelated things`, 0, i * 30));
    nodes.push(node('ax-goal', 'Button', 'Download invoice', 10, 900));
    nodes.push(node('ax-cookie', 'Button', 'Accept cookies', 10, 950));
    nodes.push(node('ax-search', 'Edit', 'Search', 10, 20));
    nodes.push(node('ax-focused', 'Edit', 'Email', 10, 60, { focused: true }));
    const picked = selectPromptNodes(nodes, 'Download the invoice for March');
    expect(picked.length).toBeLessThanOrEqual(PROMPT_NODE_LIMIT);
    const ids = picked.map((n) => n.id);
    expect(ids).toContain('ax-goal');
    expect(ids).toContain('ax-cookie');
    expect(ids).toContain('ax-search');
    expect(ids).toContain('ax-focused');
    // Reading order is preserved among the survivors.
    const orders = ids.map((id) => nodes.findIndex((n) => n.id === id));
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('drops exact duplicates and leaves small snapshots untouched', () => {
    const dup = node('ax-1', 'Hyperlink', 'Home', 5, 5);
    const nodes = [dup, { ...dup, id: 'ax-2' }, node('ax-3', 'Button', 'Save', 5, 40)];
    expect(selectPromptNodes(nodes, 'save it').map((n) => n.id)).toEqual(['ax-1', 'ax-3']);
  });

  it('measurably shrinks the serialized node list', () => {
    const nodes: A11yNode[] = Array.from({ length: 90 }, (_, i) =>
      node(`ax-${i}`, i % 3 ? 'Text' : 'Hyperlink', `Some reasonably long control label ${i}`, i * 10, i * 24),
    );
    const before = JSON.stringify(nodes.map((n) => [n.id, n.role, n.name.slice(0, 60), 0, 0])).length;
    const picked = selectPromptNodes(nodes, 'find the pricing');
    const after = JSON.stringify(picked.map((n) => [n.id, n.role, n.name.slice(0, 60), 0, 0])).length;
    expect(after).toBeLessThan(before * 0.85);
  });
});

describe('fetch_url body cap and cache', () => {
  it('stops reading a huge body at the cap', async () => {
    const chunk = new Uint8Array(64 * 1024).fill(97);
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        if (pulls > 100) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const text = await readBodyCapped(new Response(body), 128 * 1024);
    expect(text.length).toBeLessThanOrEqual(128 * 1024 + 64 * 1024);
    expect(pulls).toBeLessThan(10);
  });

  it('caches a fetched page so a repeat read is free', async () => {
    clearFetchCache();
    const fetchFn = vi.fn(async () => new Response('<html><body><h1>Hello</h1><p>World of browsing speed</p></body></html>', { status: 200 }));
    const first = await fetchReadableUrl('https://example.com/post', fetchFn as unknown as typeof fetch);
    const second = await fetchReadableUrl('https://example.com/post', fetchFn as unknown as typeof fetch);
    expect(first).toContain('Hello');
    expect(second).toBe(first);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    clearFetchCache();
  });

  it('still refuses non-http schemes and extracts links', async () => {
    await expect(fetchReadableUrl('file:///etc/passwd')).rejects.toThrow(/only supports/);
    const text = extractReadableText(
      '<p>Intro</p><a href="/next">Read the next chapter here</a>',
      new URL('https://example.com/a'),
    );
    expect(text).toContain('https://example.com/next');
  });
});
