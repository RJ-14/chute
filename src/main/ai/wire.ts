import { ProviderApiProtocol } from '../../shared/types';

export interface WireRequest {
  protocol: ProviderApiProtocol;
  baseUrl: string;
  model: string;
  /** Used in error messages. */
  name: string;
  apiKey?: string;
  systemPrompt: string;
  userPrompt: string;
  /** JPEG, base64. */
  image?: string;
  /** Additional JPEG images (e.g. a magnified close-up crop), sent after the main screenshot. */
  extraImages?: Array<{ base64: string; caption?: string }>;
  maxTokens: number;
  jsonMode: boolean;
  /** Ask the model to keep its hidden reasoning short; dropped automatically where unsupported. */
  lowEffort: boolean;
  /** Ask for no hidden thinking at all, in the way this model understands. Comes before `lowEffort`, which is the next best. */
  thinkingOff?: 'none' | 'switch';
  extraHeaders?: Record<string, string>;
  signal: AbortSignal;
  timeouts: WireTimeouts;
  /** Everything received so far. Return true to stop reading: the answer is complete. */
  onText?: (textSoFar: string) => boolean | void;
}

export interface WireTimeouts {
  /** Longest wait for the first sign of life (a header, a reasoning token, a text token). */
  firstByteMs: number;
  /** Longest silence once the model has started. */
  idleMs: number;
  totalMs: number;
}

export interface WireResult {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
  /** Time until the first event of the stream, when the provider streams. */
  firstTokenMs?: number;
}

type Optional = 'jsonMode' | 'thinkingOff' | 'effort' | 'stream' | 'temperature';

/** Which optional request fields a model has rejected; remembered so the 400 is paid only once. */
const rejectedFields = new Map<string, Set<Optional>>();

export function resetWireMemory(): void {
  rejectedFields.clear();
}

type Filter = (text: string) => Promise<string>;
let outgoing: Filter | undefined;
/** Runs over all text for a model or a voice, right before it is sent. When it fails, nothing is sent. */
export function setOutgoingFilter(fn?: Filter): void {
  outgoing = fn;
}
export const cleanOutgoing = async (text: string): Promise<string> => (outgoing ? outgoing(text) : text);

const ANSWER_COMPLETE = new Error('answer complete');
const USAGE_GRACE_MS = 120;

type Json = Record<string, unknown>;

function buildRequest(req: WireRequest, off: Set<string>): { url: string; headers: Record<string, string>; body: Json } {
  const base = req.baseUrl.replace(/\/+$/, '');
  const stream = !off.has('stream');
  const none = off.has('thinkingOff') ? undefined : req.thinkingOff;
  const effort = req.lowEffort && !none && !off.has('effort');
  const disabled = none === 'switch' ? { thinking: { type: 'disabled' } } : {};
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: stream ? 'text/event-stream, application/json' : 'application/json',
    ...req.extraHeaders,
  };

  const extra = req.extraImages?.filter((x) => x.base64) ?? [];

  switch (req.protocol) {
    case 'gemini': {
      // The key goes in a header: URLs end up in logs and error messages.
      if (req.apiKey) headers['x-goog-api-key'] = req.apiKey;
      const parts: Json[] = [{ text: req.userPrompt }];
      if (req.image) parts.push({ inline_data: { mime_type: 'image/jpeg', data: req.image } });
      for (const img of extra) {
        if (img.caption) parts.push({ text: img.caption });
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: img.base64 } });
      }
      const thinking = /gemini-2\.5-flash/.test(req.model)
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : /gemini-(3|[4-9])/.test(req.model)
          ? { thinkingConfig: { thinkingLevel: 'low' } }
          : {};
      const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
      return {
        url: `${base}/models/${encodeURIComponent(req.model)}:${method}`,
        headers,
        body: {
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: req.maxTokens,
            ...(effort ? thinking : {}),
          },
        },
      };
    }
    case 'messages': {
      headers['anthropic-version'] = '2023-06-01';
      if (req.apiKey) headers['x-api-key'] = req.apiKey;
      const content: Json[] = [];
      if (req.image) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: req.image } });
      content.push({ type: 'text', text: req.userPrompt });
      for (const img of extra) {
        if (img.caption) content.push({ type: 'text', text: img.caption });
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 } });
      }
      return {
        url: `${base}/messages`,
        headers,
        body: {
          model: req.model,
          // Thinking counts towards this limit, so a tight value cuts the JSON off mid-way.
          max_tokens: req.maxTokens,
          system: [{ type: 'text', text: req.systemPrompt, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content }],
          ...(effort ? { output_config: { effort: 'low' } } : {}),
          ...disabled,
          ...(stream ? { stream: true } : {}),
        },
      };
    }
    case 'responses': {
      if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;
      const input =
        req.image || extra.length > 0
          ? [
              {
                role: 'user',
                content: [
                  { type: 'input_text', text: req.userPrompt },
                  ...(req.image ? [{ type: 'input_image', image_url: `data:image/jpeg;base64,${req.image}` }] : []),
                  ...extra.flatMap((img) => [
                    ...(img.caption ? [{ type: 'input_text', text: img.caption }] : []),
                    { type: 'input_image', image_url: `data:image/jpeg;base64,${img.base64}` },
                  ]),
                ],
              },
            ]
          : req.userPrompt;
      return {
        url: `${base}/responses`,
        headers,
        body: {
          model: req.model,
          instructions: req.systemPrompt,
          input,
          max_output_tokens: req.maxTokens,
          ...(effort || none === 'none' ? { reasoning: { effort: none ?? 'low' } } : {}),
          ...(stream ? { stream: true } : {}),
        },
      };
    }
    default: {
      if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;
      const userContent =
        req.image || extra.length > 0
          ? [
              { type: 'text', text: req.userPrompt },
              ...(req.image ? [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${req.image}` } }] : []),
              ...extra.flatMap((img) => [
                ...(img.caption ? [{ type: 'text', text: img.caption }] : []),
                { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img.base64}` } },
              ]),
            ]
          : req.userPrompt;
      return {
        url: `${base}/chat/completions`,
        headers,
        body: {
          model: req.model,
          ...(off.has('temperature') ? {} : { temperature: 0.1 }),
          ...(req.jsonMode && !off.has('jsonMode') ? { response_format: { type: 'json_object' } } : {}),
          ...(effort || none === 'none' ? { reasoning_effort: none ?? 'low' } : {}),
          ...disabled,
          ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: userContent },
          ],
        },
      };
    }
  }
}

/** Names the optional field a 400 response complains about, so only that one is dropped. */
function rejectedField(errText: string, thinkingOff: boolean): Optional | undefined {
  if (/response_format|json_object|json mode/i.test(errText)) return 'jsonMode';
  if (/reasoning|effort|thinking|output_config/i.test(errText)) return thinkingOff ? 'thinkingOff' : 'effort';
  if (/temperature/i.test(errText)) return 'temperature';
  if (/stream/i.test(errText)) return 'stream';
  return undefined;
}

type Delta = { text?: string; promptTokens?: number; completionTokens?: number; error?: string; final?: string };

const asNumber = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c: { text?: string }) => c?.text || '').join('');
  return '';
}

/** Reads one JSON document: a whole response, or one stream event. */
function readEvent(protocol: ProviderApiProtocol, ev: Json): Delta {
  const err = ev.error as { message?: string } | string | undefined;
  if (err) return { error: typeof err === 'string' ? err : err.message || 'stream error' };
  switch (protocol) {
    case 'gemini': {
      const cand = (ev.candidates as Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> | undefined)?.[0];
      const usage = ev.usageMetadata as Json | undefined;
      return {
        text: (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text || '').join(''),
        promptTokens: asNumber(usage?.promptTokenCount),
        completionTokens: asNumber(usage?.candidatesTokenCount),
      };
    }
    case 'messages': {
      const delta = ev.delta as { type?: string; text?: string } | undefined;
      const usage = (ev.usage ?? (ev.message as Json | undefined)?.usage) as Json | undefined;
      const cached = (asNumber(usage?.cache_read_input_tokens) ?? 0) + (asNumber(usage?.cache_creation_input_tokens) ?? 0);
      const input = asNumber(usage?.input_tokens);
      const whole = Array.isArray(ev.content)
        ? (ev.content as Array<{ type?: string; text?: string }>).filter((c) => !c.type || c.type === 'text').map((c) => c.text || '').join('\n')
        : undefined;
      return {
        text: whole ?? (delta?.type === 'text_delta' ? delta.text : ''),
        promptTokens: input === undefined ? undefined : input + cached,
        completionTokens: asNumber(usage?.output_tokens),
      };
    }
    case 'responses': {
      const res = (ev.response as Json | undefined) ?? ev;
      const usage = res.usage as Json | undefined;
      const whole =
        (res.output_text as string | undefined) ||
        ((res.output as Array<{ content?: Array<{ text?: string }> }> | undefined) ?? [])
          .flatMap((o) => o.content ?? [])
          .map((c) => c.text || '')
          .join('');
      return {
        text: ev.type === 'response.output_text.delta' ? String(ev.delta ?? '') : ev.type ? '' : whole,
        final: ev.type === 'response.completed' ? whole : undefined,
        promptTokens: asNumber(usage?.input_tokens),
        completionTokens: asNumber(usage?.output_tokens),
      };
    }
    default: {
      const choice = (ev.choices as Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }> | undefined)?.[0];
      const usage = ev.usage as Json | undefined;
      return {
        text: contentToText(choice?.delta?.content ?? choice?.message?.content),
        promptTokens: asNumber(usage?.prompt_tokens),
        completionTokens: asNumber(usage?.completion_tokens),
      };
    }
  }
}

/** Yields the JSON payload of each server-sent event. Any traffic, including keep-alives, calls `onActivity`. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
  onActivity: () => void,
  signal: AbortSignal,
): AsyncGenerator<Json> {
  const reader = body.getReader();
  // Cancelling settles a pending read at once, whether or not the fetch implementation watches the signal.
  const hangUp = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', hangUp, { once: true });
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw signal.reason;
      buffer += done ? `${decoder.decode()}\n\n` : decoder.decode(value, { stream: true });
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const data = block
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
          .join('\n');
        if (!data) continue; // comment-only keep-alive (": OPENROUTER PROCESSING")
        onActivity();
        if (data === '[DONE]') return;
        try {
          yield JSON.parse(data) as Json;
        } catch {
          // A malformed event is skipped; an incomplete answer surfaces when the plan is parsed.
        }
      }
      if (done) return;
    }
  } finally {
    // Also closes the connection when the caller stops early, so the provider stops generating.
    signal.removeEventListener('abort', hangUp);
    hangUp();
  }
}

/** One watchdog: rearmed on every event, bounded by the total budget and the caller's signal. */
class Watchdog {
  readonly controller = new AbortController();
  private timer?: NodeJS.Timeout;
  private readonly total: NodeJS.Timeout;
  private readonly onParentAbort = () => this.controller.abort(new Error('Interrupted'));

  constructor(
    private readonly parent: AbortSignal,
    private readonly name: string,
    totalMs: number,
  ) {
    if (parent.aborted) this.onParentAbort();
    else parent.addEventListener('abort', this.onParentAbort, { once: true });
    this.total = setTimeout(() => this.fail(`timed out after ${totalMs}ms`), totalMs);
  }

  private fail(why: string): void {
    this.controller.abort(new Error(`${this.name} ${why}`));
  }

  arm(ms: number, why: string): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(`timed out: ${why} for ${ms}ms`), ms);
  }

  stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.total);
    this.parent.removeEventListener('abort', this.onParentAbort);
  }
}

export async function sendWireRequest(raw: WireRequest, fetchFn: typeof fetch): Promise<WireResult> {
  const [systemPrompt, userPrompt] = await Promise.all([cleanOutgoing(raw.systemPrompt), cleanOutgoing(raw.userPrompt)]);
  const req = { ...raw, systemPrompt, userPrompt };
  const memoryKey = `${req.baseUrl}|${req.model}`;
  const off = rejectedFields.get(memoryKey) ?? new Set<Optional>();
  const started = performance.now();
  const dog = new Watchdog(req.signal, req.name, req.timeouts.totalMs);
  const { signal } = dog.controller;
  const result: WireResult = { text: '' };
  let usageTimer: NodeJS.Timeout | undefined;

  try {
    let res: Response;
    for (;;) {
      dog.arm(req.timeouts.firstByteMs, 'no response');
      const { url, headers, body } = buildRequest(req, off);
      res = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
      if (res.ok) break;
      const errText = await res.text();
      const field = res.status === 400 || res.status === 422 ? rejectedField(errText, Boolean(req.thinkingOff) && !off.has('thinkingOff')) : undefined;
      if (!field || off.has(field)) {
        throw new Error(`${req.name} HTTP ${res.status}: ${errText.slice(0, 180)}`);
      }
      off.add(field);
      rejectedFields.set(memoryKey, off);
    }

    const absorb = (d: Delta): void => {
      if (d.error) throw new Error(`${req.name} stream error: ${d.error.slice(0, 180)}`);
      if (d.text) result.text += d.text;
      if (d.final && !result.text) result.text = d.final;
      result.promptTokens = d.promptTokens ?? result.promptTokens;
      result.completionTokens = d.completionTokens ?? result.completionTokens;
    };

    const isStream = /event-stream/i.test(res.headers?.get?.('content-type') ?? '') && Boolean(res.body);
    if (!isStream) {
      // Gateways that ignore `stream` answer with one JSON document.
      dog.arm(req.timeouts.totalMs, 'no body');
      const raw = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
      let doc: Json;
      try {
        doc = JSON.parse(raw) as Json;
      } catch {
        throw new Error(`${req.name} returned a non-JSON response: ${raw.slice(0, 80).replace(/\s+/g, ' ')}`);
      }
      absorb(readEvent(req.protocol, doc));
      return result;
    }

    let complete = false;
    for await (const ev of readSse(res.body as ReadableStream<Uint8Array>, () => {
      result.firstTokenMs ??= Math.round(performance.now() - started);
      if (!complete) dog.arm(req.timeouts.idleMs, 'the stream was silent');
    }, signal)) {
      const before = result.text.length;
      absorb(readEvent(req.protocol, ev));
      if (complete && (result.text.trimEnd().length > before || result.completionTokens !== undefined)) break;
      if (!complete && result.text.length > before && req.onText?.(result.text)) {
        complete = true;
        // The answer is in. Give the usage numbers a moment to arrive, then hang up.
        clearTimeout(usageTimer);
        usageTimer = setTimeout(() => dog.controller.abort(ANSWER_COMPLETE), USAGE_GRACE_MS);
      }
    }
    return result;
  } catch (err) {
    // fetch reports our own timeout as a bare AbortError; surface the reason instead.
    if (signal.reason === ANSWER_COMPLETE && !req.signal.aborted) return result;
    if (signal.aborted && !req.signal.aborted && signal.reason instanceof Error) throw signal.reason;
    throw err;
  } finally {
    clearTimeout(usageTimer);
    dog.stop();
  }
}
