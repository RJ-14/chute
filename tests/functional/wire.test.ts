// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetWireMemory, sendWireRequest, WireRequest } from '../../src/main/ai/wire';
import { ProviderApiProtocol } from '../../src/shared/types';

const PLAN = '{"summary":"ok","done":true,"actions":[]}';
const enc = new TextEncoder();

function sse(events: Array<unknown | { waitMs: number }>, close = true): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(c) {
        try {
          for (const e of events) {
            if (e && typeof e === 'object' && 'waitMs' in e) await new Promise((r) => setTimeout(r, Number(e.waitMs)));
            else c.enqueue(enc.encode(typeof e === 'string' ? e : `data: ${JSON.stringify(e)}\n\n`));
          }
          if (close) c.close();
        } catch {
          // reader hung up
        }
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

const request = (over: Partial<WireRequest> = {}): WireRequest => ({
  protocol: 'chat-completions', baseUrl: 'https://api.test/v1', model: 'm', name: 'Test', apiKey: 'secret-key',
  systemPrompt: 's', userPrompt: 'u', maxTokens: 8192, jsonMode: true, lowEffort: true,
  signal: new AbortController().signal, timeouts: { firstByteMs: 200, idleMs: 200, totalMs: 1000 }, ...over,
});
const send = (res: () => Response | Promise<Response>, over?: Partial<WireRequest>) => {
  const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => res());
  return { fetchFn, result: sendWireRequest(request(over), fetchFn as unknown as typeof fetch) };
};

beforeEach(() => resetWireMemory());

describe('Model streaming', () => {
  const half = [PLAN.slice(0, 15), PLAN.slice(15)];
  const streams: Record<ProviderApiProtocol, unknown[]> = {
    'chat-completions': [': PROCESSING\n\n', ...half.map((t) => ({ choices: [{ delta: { content: t } }] })), { choices: [], usage: { prompt_tokens: 5, completion_tokens: 7 } }, 'data: [DONE]\n\n'],
    messages: [
      { type: 'message_start', message: { usage: { input_tokens: 3, cache_read_input_tokens: 2 } } },
      { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm' } },
      ...half.map((t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })),
      { type: 'message_delta', usage: { output_tokens: 7 } },
    ],
    responses: [
      { type: 'response.created', response: {} },
      ...half.map((t) => ({ type: 'response.output_text.delta', delta: t })),
      { type: 'response.completed', response: { output_text: PLAN, usage: { input_tokens: 5, output_tokens: 7 } } },
    ],
    gemini: [
      { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }] } }] },
      ...half.map((t) => ({ candidates: [{ content: { parts: [{ text: t }] } }] })),
      { candidates: [], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 } },
    ],
  };
  it.each(Object.keys(streams) as ProviderApiProtocol[])('reads a %s stream with token counts', async (protocol) => {
    const { result } = send(() => sse(streams[protocol]), { protocol });
    expect(await result).toMatchObject({ text: PLAN, promptTokens: 5, completionTokens: 7, firstTokenMs: expect.any(Number) });
  });

  it('returns as soon as the answer is complete, even if the provider keeps the line open', async () => {
    const at = performance.now();
    const { result } = send(() => sse([{ choices: [{ delta: { content: PLAN } }] }, { waitMs: 900 }], false), { onText: (t) => t.endsWith('}') });
    expect((await result).text).toBe(PLAN);
    expect(performance.now() - at).toBeLessThan(400);
  });

  it('gives up on a provider that never answers, and on one that falls silent', async () => {
    const never = sendWireRequest(request(), ((_u: string, init: RequestInit) =>
      new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch);
    await expect(never).rejects.toThrow(/timed out: no response for 200ms/);
    await expect(send(() => sse([{ choices: [{ delta: { content: '{' } }] }, { waitMs: 900 }], false)).result).rejects.toThrow(/stream was silent/);
  });

  it('keeps waiting for a slow model that is still producing', async () => {
    const slow = Array.from({ length: 5 }, () => [{ waitMs: 120 }, { choices: [{ delta: { content: 'x' } }] }]).flat();
    expect((await send(() => sse(slow)).result).text).toBe('xxxxx');
  });

  it('drops an optional field a model rejects, once, and remembers it', async () => {
    let n = 0;
    const reply = () => (n++ === 0 ? new Response('Unsupported parameter: reasoning_effort', { status: 400 }) : sse([{ choices: [{ delta: { content: PLAN } }] }]));
    const first = send(reply);
    expect((await first.result).text).toBe(PLAN);
    expect(first.fetchFn).toHaveBeenCalledTimes(2);
    const second = send(reply);
    await second.result;
    expect(second.fetchFn).toHaveBeenCalledTimes(1);
    expect(String(second.fetchFn.mock.calls[0][1].body)).not.toContain('reasoning_effort');
  });

  it('never puts the Gemini key in a URL and never sends Claude a temperature', async () => {
    const gemini = send(() => sse(streams.gemini), { protocol: 'gemini' });
    await gemini.result;
    expect(gemini.fetchFn.mock.calls[0][0]).not.toContain('secret-key');
    const claude = send(() => sse(streams.messages), { protocol: 'messages' });
    await claude.result;
    const body = JSON.parse(String(claude.fetchFn.mock.calls[0][1].body));
    expect(body.temperature).toBeUndefined();
    expect(body.output_config).toEqual({ effort: 'low' });
  });

  it('asks for no thinking the way the model understands, and falls back when it is refused', async () => {
    const bodyOf = async (over: Partial<WireRequest>) => {
      const s = send(() => sse([{ choices: [{ delta: { content: PLAN } }] }]), over);
      await s.result;
      return JSON.parse(String(s.fetchFn.mock.calls[0][1].body));
    };
    const toggled = await bodyOf({ thinkingOff: 'switch' });
    expect(toggled).toMatchObject({ thinking: { type: 'disabled' } });
    expect(toggled.reasoning_effort).toBeUndefined();
    expect(await bodyOf({ thinkingOff: 'none' })).toMatchObject({ reasoning_effort: 'none' });
    expect((await bodyOf({})).thinking).toBeUndefined();

    let n = 0;
    const refused = send(() => (n++ === 0 ? new Response('Unsupported parameter: thinking', { status: 400 }) : sse([{ choices: [{ delta: { content: PLAN } }] }])), { thinkingOff: 'switch', model: 'other' });
    expect((await refused.result).text).toBe(PLAN);
    const second = JSON.parse(String(refused.fetchFn.mock.calls[1][1].body));
    expect(second).toMatchObject({ reasoning_effort: 'low' });
    expect(second.thinking).toBeUndefined();
  });
});
