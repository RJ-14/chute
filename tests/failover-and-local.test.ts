import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { LocalModelManager } from '../src/main/ai/localModels';
import { LocalModelDownloadProgress } from '../src/shared/types';

function makeResponse(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
}

describe('Free-Model Failover Chain', () => {
  it('fails over from rate-limited primary free cloud model to next competent model in order', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:gemini-live', 'fake-gemini-key');
    vault.setSecret('apiKey:groq-free', 'fake-groq-key');

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return makeResponse(429, { error: 'Rate limit exceeded' });
      }
      if (url.includes('api.groq.com')) {
        return makeResponse(200, {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Clicked Save via Groq Llama 3.3 70B',
                  actions: [{ type: 'hotkey', keys: ['ctrl', 's'] }],
                }),
              },
            },
          ],
        });
      }
      return makeResponse(500, 'Unexpected');
    });

    const registry = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const controller = new AbortController();

    const result = await registry.planWithFailover(
      { prompt: 'Save the file', mode: 'fast-path', signal: controller.signal },
      { autoFailover: true },
    );

    expect(result.usedProviderId).toBe('groq-free');
    expect(result.failoverUsed).toBe(true);
    expect(result.attempts.length).toBe(2);
    expect(result.attempts[0]).toMatchObject({ providerId: 'gemini-live', status: 'failed' });
    expect(result.attempts[1]).toMatchObject({ providerId: 'groq-free', status: 'succeeded' });
    expect(result.actions).toEqual([{ type: 'hotkey', keys: ['ctrl', 's'] }]);
  });

  it('supports user-definable chain reordering and gracefully falls back to offline heuristic when no keys or Ollama exist', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);

    const mockFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED localhost:11434');
    });

    const registry = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const initial = registry.getFailoverChain();
    expect(initial[0].providerId).toBe('gemini-live');

    // User moves groq-free above gemini-live
    const reordered = [initial[1], initial[0], ...initial.slice(2)];
    const saved = registry.setFailoverChain(reordered);
    expect(saved[0].providerId).toBe('groq-free');
    expect(saved[0].competenceRank).toBe(1);
    expect(saved[1].competenceRank).toBe(2);

    const result = await registry.planWithFailover(
      { prompt: 'scroll down', mode: 'fast-path', signal: new AbortController().signal },
      { autoFailover: true },
    );

    expect(result.usedProviderId).toBe('demo-instant');
    expect(result.failoverUsed).toBe(true);
    expect(result.attempts.some((a) => a.status === 'skipped')).toBe(true);
    expect(result.attempts.some((a) => a.providerId === 'ollama-local' && a.status === 'failed')).toBe(true);
  });
});

describe('LocalModelManager (Download & Use)', () => {
  it('streams download progress, detects installed models, and activates selected model in failover chain', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/tags')) {
        return makeResponse(200, {
          models: [{ name: 'qwen2.5:7b', size: 4_700_000_000 }],
        });
      }
      if (url.endsWith('/api/pull')) {
        const chunks = [
          JSON.stringify({ status: 'downloading', completed: 50, total: 100 }) + '\n',
          JSON.stringify({ status: 'verifying sha256 digest', completed: 100, total: 100 }) + '\n',
          JSON.stringify({ status: 'success' }) + '\n',
        ];
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            for (const c of chunks) controller.enqueue(encoder.encode(c));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }
      return makeResponse(404, 'Not found');
    });

    const registry = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const manager = new LocalModelManager(store, registry, mockFetch as unknown as typeof fetch);

    const catalog = await manager.getCatalog();
    expect(catalog.find((m) => m.tag === 'qwen2.5:7b')?.installed).toBe(true);
    expect(catalog.find((m) => m.tag === 'llama3.2:3b')?.installed).toBe(false);

    const events: LocalModelDownloadProgress[] = [];
    const dl = await manager.downloadModel('llama3.2:3b', (p) => events.push(p));
    expect(dl.ok).toBe(true);
    expect(events.some((e) => e.percent === 50)).toBe(true);
    expect(events.at(-1)?.status).toBe('completed');

    const activated = manager.useModel('llama3.2:3b');
    expect(activated.ok).toBe(true);
    expect(activated.settings.activeProvider).toBe('ollama-local');
    const localEntry = activated.chain.find((e) => e.providerId === 'ollama-local')!;
    expect(localEntry.model).toBe('llama3.2:3b');
    expect(localEntry.enabled).toBe(true);
  });
});
