import { vi } from 'vitest';
import { LocalStore } from '../../src/main/db/store';
import { SecretVault } from '../../src/main/security/vault';
import { AIProviderRegistry } from '../../src/main/ai/providers';
import { SessionOrchestrator, OrchestratorHooks } from '../../src/main/engine/orchestrator';
import { expecting, FocusIdentity, IdentityField, OSDriver, ScreenFingerprint } from '../../src/main/os/driver';
import { TypeRequest } from '../../src/main/identity/typer';
import { RuleBook } from '../../src/main/rules/ruleBook';
import { Shield, UsedSecrets } from '../../src/main/rules/shield';
import { normalizeHotkey } from '../../src/main/os/keys';
import { A11yNode, A11ySnapshot, AppSettings, ComputerAction, OSPlatform, ScreenGeometry } from '../../src/shared/types';

export interface SimControl {
  id: string;
  role: string;
  name: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  value?: string;
  enabled?: boolean;
  onClick?: (d: SimDesktop) => void;
  onEnter?: (d: SimDesktop, value: string) => void;
  /** The field hides what is typed. */
  password?: boolean;
  checked?: boolean;
  /** After each character. */
  onInput?: (d: SimDesktop, value: string) => void;
}

export interface SimWindow {
  /** The folder a file manager shows. */
  folder?: string;
  app: string;
  title: string;
  url?: string;
  /** Address of the frame the fields are in. */
  frame?: string;
  publisher?: string;
  disagree?: boolean;
  blank?: boolean;
  controls: SimControl[];
}

/**
 * A desktop with real state: clicks hit what lies under the point, typing goes to the focused field, pages
 * need time to load. Tests check what happened to it, not which calls were made.
 */
export class SimDesktop implements OSDriver {
  readonly executed: ComputerAction[] = [];
  readonly missed: ComputerAction[] = [];
  inspections = 0;
  clipboard = '';
  focused?: SimControl;
  chuteInFront = false;
  accessibilityDenied = false;
  /** Runs before each action; throwing makes the action fail like a native helper error. */
  beforeAction?: (action: ComputerAction) => void;

  constructor(
    public windows: SimWindow[],
    readonly platform: OSPlatform = 'darwin',
    readonly loadMs = 60,
  ) {}

  get front(): SimWindow {
    return this.windows[0];
  }

  find(name: string): SimControl | undefined {
    return this.windows.flatMap((w) => w.controls).find((c) => c.name === name);
  }

  /** Changes the front window after a delay, as a page load does. */
  navigate(next: Partial<SimWindow>, ms = this.loadMs): void {
    setTimeout(() => Object.assign(this.front, next), ms);
  }

  private slow: Array<{ next: Partial<SimWindow>; looks: number }> = [];
  /** A slow page: there after Chute has waited this many times, on a fast and on a slow computer. */
  navigateAfter(next: Partial<SimWindow>, looks: number): void {
    this.slow.push({ next, looks });
  }
  waited(): void {
    for (const s of this.slow) if (--s.looks === 0) Object.assign(this.front, s.next);
  }

  getCapabilities() {
    return {
      platform: this.platform,
      driverName: 'Simulated desktop',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: '',
    };
  }

  private nodeOf(c: SimControl): A11yNode {
    return {
      id: c.id,
      role: c.role,
      name: c.name,
      bounds: { x: c.x, y: c.y, width: c.width ?? 100, height: c.height ?? 30 },
      value: c.password ? undefined : c.value,
      enabled: c.enabled !== false,
      ...(c.role === 'CheckBox' && { checked: Boolean(c.checked) }),
      focused: this.focused === c,
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    this.inspections++;
    return {
      platform: this.platform,
      windowTitle: this.front.title,
      processName: this.front.app,
      activeUrl: this.front.url,
      folder: this.front.folder,
      isForeground: !this.chuteInFront,
      windowBounds: { x: 0, y: 0, width: 1470, height: 956 },
      accessibilityDenied: this.accessibilityDenied || undefined,
      capturedAt: Date.now(),
      captureDurationMs: 1,
      nodes: this.accessibilityDenied ? [] : this.front.controls.map((c) => this.nodeOf(c)),
      openWindows: this.windows.map((w) => ({ title: w.title, processName: w.app })),
    };
  }

  async fingerprint(): Promise<ScreenFingerprint> {
    return {
      value: JSON.stringify([this.front.title, this.front.url, this.front.controls.map((c) => [c.name, c.value]), this.focused?.id]),
      processName: this.front.app,
      isForeground: !this.chuteInFront,
      windowBounds: { x: 0, y: 0, width: 1470, height: 956 },
    };
  }

  async identify(): Promise<FocusIdentity | null> {
    if (this.chuteInFront) return null;
    const { app, frame, publisher, disagree, blank } = this.front;
    // Between two pages a browser has none for a moment.
    const url = blank ? '' : this.front.url;
    const controls = blank ? [] : this.front.controls;
    return {
      app: { name: app, id: app.toLowerCase(), publisher: publisher ?? (url !== undefined ? 'Google LLC' : undefined), browser: url !== undefined },
      ...(url !== undefined && { page: { top: url, frame: frame ?? url } }),
      ...(disagree && { disagree }),
      fields: controls.filter((c) => c.role === 'Edit' || c.role === 'ComboBox').map((c): IdentityField => ({
        ref: c.id, kind: c.password ? 'password' : 'text', name: c.name, empty: !c.value, focused: this.focused === c, bounds: { x: c.x, y: c.y, width: c.width ?? 100, height: c.height ?? 30 },
      })),
    };
  }

  /** What the native helpers do with `fill_secret`. */
  readonly typedSecrets: Array<{ into: string; text: string }> = [];
  async typeInto(r: TypeRequest): Promise<'all' | 'stopped'> {
    const right = async () => {
      const now = await this.identify();
      return now && !now.disagree && JSON.stringify(expecting(now)) === JSON.stringify(expecting(r.where));
    };
    const field = this.front.controls.find((c) => c.id === r.ref);
    if (!(await right()) || !field || Boolean(field.password) !== r.password) return 'stopped';
    this.focused = field;
    if (field.value) field.value = '';
    for (const ch of r.text) {
      const at = this.focused as SimControl | undefined;
      if (!at || (!r.moves && at !== field) || this.chuteInFront) return 'stopped';
      at.value = (at.value ?? '') + ch;
      at.onInput?.(this, at.value);
    }
    this.typedSecrets.push({ into: `${this.front.url ?? this.front.app}#${field.name}`, text: r.text });
    if (r.enter) {
      if (!(await right())) return 'stopped';
      (this.focused ?? field).onEnter?.(this, field.value ?? '');
    }
    return 'all';
  }

  async execute(action: ComputerAction): Promise<void> {
    if (this.accessibilityDenied) throw new Error('Accessibility permission is missing. Allow Chute in System Settings.');
    this.beforeAction?.(action);
    this.executed.push(action);
    if (this.chuteInFront && action.type !== 'focus_window' && action.type !== 'open_url') {
      this.missed.push(action);
      return;
    }
    switch (action.type) {
      case 'click': {
        const hit = this.front.controls.find(
          (c) => action.x >= c.x && action.x <= c.x + (c.width ?? 100) && action.y >= c.y && action.y <= c.y + (c.height ?? 30),
        );
        if (!hit || hit.enabled === false) {
          this.missed.push(action);
          return;
        }
        this.focused = hit;
        if (hit.role === 'CheckBox') hit.checked = !hit.checked;
        hit.onClick?.(this);
        return;
      }
      case 'type': {
        if (this.focused?.role !== 'Edit') {
          this.missed.push(action);
          return;
        }
        if (this.focused.password) throw new Error('This is a password field. Never type a password: use sign_in');
        this.focused.value = (this.focused.value ?? '') + action.text;
        if (action.pressEnter) this.focused.onEnter?.(this, this.focused.value);
        return;
      }
      case 'hotkey': {
        const { modifiers, key } = normalizeHotkey(action.keys);
        if (key === 'return') this.focused?.onEnter?.(this, this.focused.value ?? '');
        if (key === 'v' && modifiers.length === 1 && this.focused) this.focused.value = (this.focused.value ?? '') + this.clipboard;
        return;
      }
      case 'clipboard_write':
        this.clipboard = action.text;
        return;
      case 'focus_window': {
        const i = this.windows.findIndex((w) => w.app.toLowerCase().includes(action.appName.toLowerCase()));
        if (i < 0) throw new Error(`No window or installed app matches "${action.appName}"`);
        this.windows.unshift(...this.windows.splice(i, 1));
        this.chuteInFront = false;
        return;
      }
      case 'open_url':
        this.navigate({ url: action.url, title: `Loaded ${action.url}` });
        return;
      default:
        return;
    }
  }

  dispose(): void {}
}

export interface ModelCall {
  system: string;
  user: string;
  hasImage: boolean;
  isVerifier: boolean;
  headers: Record<string, string>;
}

export type ModelReply = Record<string, unknown> | Response | ((call: ModelCall) => Record<string, unknown> | Response | Promise<Response>);

/** An OpenAI-style stream that sends the answer in small pieces, as providers do. */
export function streamed(reply: unknown, pieceMs = 0): Response {
  const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
  const pieces = text.match(/[\s\S]{1,24}/g) ?? [];
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const p of pieces) {
          if (pieceMs) await new Promise((r) => setTimeout(r, pieceMs));
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
        }
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 40 } })}\n\ndata: [DONE]\n\n`));
        controller.close();
      } catch {
        // The reader hung up early, which is allowed.
      }
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

export async function startSim(opts: {
  desktop: SimDesktop;
  plans: ModelReply[];
  verifier?: ModelReply;
  settings?: Partial<AppSettings>;
  hooks?: Partial<OrchestratorHooks>;
  geometry?: ScreenGeometry;
  secrets?: UsedSecrets;
}) {
  const store = new LocalStore(null);
  await store.init();
  const vault = new SecretVault(null);
  store.updateSettings({
    activeMode: 'hybrid',
    activeProvider: 'custom-openai',
    autoFailover: false,
    dryRun: false,
    verifierEnabled: Boolean(opts.verifier),
    maxAgentSteps: 10,
    ...opts.settings,
  });
  const calls: ModelCall[] = [];
  let next = 0;
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.body) return new Response('{"data":[]}', { headers: { 'content-type': 'application/json' } });
    const body = JSON.parse(String(init.body)) as { messages: Array<{ content: string | Array<{ text?: string; image_url?: unknown }> }> };
    const parts = body.messages[1].content;
    const system = String(body.messages[0].content);
    const call: ModelCall = {
      system,
      user: typeof parts === 'string' ? parts : parts.map((c) => c.text ?? '').join(''),
      hasImage: Array.isArray(parts) && parts.some((c) => c.image_url),
      isVerifier: system.startsWith('You check whether'),
      headers: init.headers as Record<string, string>,
    };
    calls.push(call);
    const reply = call.isVerifier ? (opts.verifier ?? {}) : opts.plans[Math.min(next++, opts.plans.length - 1)];
    const value = typeof reply === 'function' ? await reply(call) : reply;
    return value instanceof Response ? value : streamed(value);
  });
  const providers = new AIProviderRegistry(vault, store, fetchFn as unknown as typeof fetch);
  const geometry: ScreenGeometry = opts.geometry ?? {
    screenWidth: 1470, screenHeight: 956, imageWidth: 1470, imageHeight: 956, scaleFactor: 1, originX: 0, originY: 0,
  };
  const orchestrator = new SessionOrchestrator(store, opts.desktop, providers, {
    captureScreenshotWithMeta: async () => ({ base64: 'c2NyZWVu', geometry }),
    getGeometry: () => geometry,
    ...opts.hooks,
  }, undefined, undefined, new Shield(opts.desktop, new RuleBook(store), opts.secrets));
  return { store, vault, orchestrator, providers, calls, fetchFn, plans: () => calls.filter((c) => !c.isVerifier) };
}
