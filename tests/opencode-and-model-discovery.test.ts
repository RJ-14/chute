// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry, extractBalancedJsonObject, parseJsonPlan } from '../src/main/ai/providers';

function makeResponse(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
}

async function createRegistry(fetchImpl: typeof fetch) {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  return { store, vault, registry: new AIProviderRegistry(vault, store, fetchImpl) };
}

describe('OpenCode Go/Zen, Dynamic Model Discovery & Provider Health', () => {
  it('lists opencode-go and opencode-zen with the OpenCode console API key URL', async () => {
    const { registry } = await createRegistry(vi.fn() as unknown as typeof fetch);
    const providers = registry.listProviders();

    const go = providers.find((p) => p.id === 'opencode-go');
    const zen = providers.find((p) => p.id === 'opencode-zen');

    expect(go).toBeDefined();
    expect(go?.model).toBe('deepseek-v4.1-flash');
    expect(go?.apiKeyUrl).toBe('https://opencode.ai/console');

    expect(zen).toBeDefined();
    expect(zen?.apiKeyUrl).toBe('https://opencode.ai/console');
  });

  it('parses live OpenCode Go model catalog across 3 protocols and falls back to curated when offline', async () => {
    const mockFetch = vi.fn(async () =>
      makeResponse(200, {
        data: [
          {
            id: 'deepseek-v4.1-flash',
            name: 'DeepSeek V4.1 Flash',
            type: 'chat',
            recommended_api: 'chat-completions',
            modalities: { input: ['text/plain', 'image/png'] },
            limit: { context: 1_000_000 },
            go: { featured: true },
            api: {
              'chat-completions': { base_url: 'https://opencode.ai/inference/go/openai/v1' },
            },
          },
          {
            id: 'claude-haiku-5-5',
            name: 'Claude Haiku 5.5',
            type: 'chat',
            recommended_api: 'messages',
            modalities: { input: ['text/plain', 'image/jpeg'] },
            go: { featured: true },
            api: {
              messages: { base_url: 'https://opencode.ai/inference/go/anthropic/v1' },
            },
          },
          {
            id: 'gpt-6-luna',
            name: 'GPT-6 Luna',
            type: 'chat',
            recommended_api: 'responses',
            modalities: { input: ['text/plain', 'image/png'] },
            go: { featured: true },
            api: {
              responses: { base_url: 'https://opencode.ai/inference/go/openai/v1' },
            },
          },
          {
            id: 'imagen-non-chat',
            name: 'Image Generator',
            type: 'image',
            recommended_api: 'images',
          },
        ],
      }),
    );

    const { registry } = await createRegistry(mockFetch as unknown as typeof fetch);
    const liveModels = await registry.listModelsForProvider('opencode-go', true);

    expect(liveModels.find((x) => x.id === 'imagen-non-chat')).toBeUndefined();
    expect(liveModels.find((x) => x.id === 'deepseek-v4.1-flash')).toMatchObject({
      apiProtocol: 'chat-completions',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      vision: true,
      featured: true,
    });
    expect(liveModels.find((x) => x.id === 'claude-haiku-5-5')).toMatchObject({
      apiProtocol: 'messages',
      baseUrl: 'https://opencode.ai/inference/go/anthropic/v1',
      vision: true,
      featured: true,
    });
    expect(liveModels.find((x) => x.id === 'gpt-6-luna')).toMatchObject({
      apiProtocol: 'responses',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      vision: true,
      featured: true,
    });

    // Offline fallback returns curated models
    const offlineFetch = vi.fn(async () => {
      throw new Error('Network unreachable');
    });
    const { registry: offlineRegistry } = await createRegistry(offlineFetch as unknown as typeof fetch);
    const fallback = await offlineRegistry.listModelsForProvider('opencode-go', true);
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback.map((x) => x.id)).toEqual(
      expect.arrayContaining(['deepseek-v4.1-flash', 'claude-haiku-5-5', 'gpt-6-luna']),
    );
  });

  it('routes OpenCode Go models to their exact wire protocol and endpoint', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, headers, body });

      if (url.endsWith('/chat/completions')) {
        return makeResponse(200, {
          choices: [{ message: { content: JSON.stringify({ summary: 'via chat', actions: [], done: true }) } }],
        });
      }
      if (url.endsWith('/messages')) {
        return makeResponse(200, {
          content: [{ type: 'text', text: JSON.stringify({ summary: 'via messages', actions: [], done: true }) }],
        });
      }
      if (url.endsWith('/responses')) {
        return makeResponse(200, {
          output_text: JSON.stringify({ summary: 'via responses', actions: [], done: true }),
        });
      }
      return makeResponse(404, 'Not found');
    });

    const { vault, registry } = await createRegistry(mockFetch as unknown as typeof fetch);
    vault.setSecret('apiKey:opencode-go', 'oc-test-key');

    // 1. deepseek-v4.1-flash -> chat-completions
    registry.configureProvider('opencode-go', { model: 'deepseek-v4.1-flash' });
    const r1 = await registry.plan('opencode-go', {
      prompt: 'hi',
      mode: 'fast-path',
      sessionId: 'conv-42',
      signal: new AbortController().signal,
    });
    expect(r1.summary).toBe('via chat');
    expect(calls[0].url).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer oc-test-key');
    expect(calls[0].headers['x-opencode-session']).toBe('ses_conv-42');
    expect(calls[0].headers['x-opencode-request']).toMatch(/^req_/);
    expect(calls[0].headers['x-opencode-client']).toBe('chute');
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });

    // 2. claude-haiku-5-5 -> messages
    registry.configureProvider('opencode-go', { model: 'claude-haiku-5-5' });
    const r2 = await registry.plan('opencode-go', {
      prompt: 'hi',
      mode: 'fast-path',
      sessionId: 'conv-42',
      signal: new AbortController().signal,
    });
    expect(r2.summary).toBe('via messages');
    expect(calls[1].url).toBe('https://opencode.ai/inference/go/anthropic/v1/messages');
    expect(calls[1].headers['x-api-key']).toBe('oc-test-key');
    expect(calls[1].headers.Authorization).toBe('Bearer oc-test-key');
    expect(calls[1].headers['anthropic-version']).toBe('2023-06-01');
    expect(calls[1].headers['x-opencode-session']).toBe('ses_conv-42');
    expect(calls[1].headers['x-opencode-request']).toMatch(/^req_/);
    expect(calls[1].headers['x-opencode-client']).toBe('chute');

    // 3. gpt-6-luna -> responses
    registry.configureProvider('opencode-go', { model: 'gpt-6-luna' });
    const r3 = await registry.plan('opencode-go', {
      prompt: 'hi',
      mode: 'fast-path',
      sessionId: 'conv-42',
      signal: new AbortController().signal,
    });
    expect(r3.summary).toBe('via responses');
    expect(calls[2].url).toBe('https://opencode.ai/inference/go/openai/v1/responses');
    expect(calls[2].headers.Authorization).toBe('Bearer oc-test-key');
    expect(calls[2].headers['x-opencode-session']).toBe('ses_conv-42');
    expect(calls[2].headers['x-opencode-request']).toMatch(/^req_/);
    expect(calls[2].headers['x-opencode-client']).toBe('chute');
    expect(calls[2].body.instructions).toBeDefined();
    expect(calls[2].body.input).toBeDefined();
  });

  it('extracts JSON cleanly from <think> blocks, fences, and handles plain-text answers', () => {
    expect(extractBalancedJsonObject('note {broken} then {"summary":"ok","actions":[],"done":true}')).toBe(
      '{"summary":"ok","actions":[],"done":true}',
    );

    const parsed = parseJsonPlan(
      '<think>Let me check {foo} and {bar}</think>\n```json\n{"summary":"ok","actions":[],"done":true}\n```',
    );
    expect(parsed.summary).toBe('ok');
    expect(parsed.actions).toEqual([]);
    expect(parsed.done).toBe(true);

    const plain = parseJsonPlan('There were 42 visits today.');
    expect(plain.done).toBe(true);
    expect(plain.actions).toEqual([]);
    expect(plain.answer).toBe('There were 42 visits today.');
  });

  it('tracks provider health via testProviderConnection for both success and 401 failure', async () => {
    let probeHeaders: Record<string, string> = {};
    const okFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      probeHeaders = (init?.headers || {}) as Record<string, string>;
      return makeResponse(200, {
        choices: [{ message: { content: '{"summary":"OK","answer":"OK","actions":[],"done":true}' } }],
      });
    });
    const { vault, registry } = await createRegistry(okFetch as unknown as typeof fetch);
    vault.setSecret('apiKey:opencode-go', 'oc-valid-key');

    const okRes = await registry.testProviderConnection('opencode-go');
    expect(okRes.ok).toBe(true);
    expect(okRes.latencyMs).toBeGreaterThanOrEqual(1);
    expect(probeHeaders['x-opencode-session']).toMatch(/^ses_probe_/);
    expect(probeHeaders['x-opencode-request']).toMatch(/^req_/);
    expect(probeHeaders['x-opencode-client']).toBe('chute');
    expect(registry.listProviders().find((p) => p.id === 'opencode-go')?.health?.status).toBe('healthy');

    const failFetch = vi.fn(async () => makeResponse(401, { error: 'Invalid API key' }));
    const { vault: failVault, registry: failRegistry } = await createRegistry(failFetch as unknown as typeof fetch);
    failVault.setSecret('apiKey:opencode-go', 'oc-bad-key');

    const failRes = await failRegistry.testProviderConnection('opencode-go');
    expect(failRes.ok).toBe(false);
    expect(failRegistry.listProviders().find((p) => p.id === 'opencode-go')?.health?.status).toBe('degraded');
  });
});
