import { Device, DeviceInput, DeviceScreen, ExtensionEvent, ExtensionReply, ExtensionRequest, ExtensionState, SessionEnd } from '../../shared/extensions';
import { AgentQuestion, ComputerAction, SessionStatus, SessionStreamEvent } from '../../shared/types';
import { PointerStep } from '../os/driver';

export interface TaskEnd {
  status: SessionStatus;
  answer?: string;
  undoable?: string[];
}

/** What the gate needs from the rest of Chute. */
export interface GateDeps {
  /** Sites the extension may open. */
  links: string[];
  busy(): boolean;
  run(prompt: string, device: string): Promise<TaskEnd>;
  note(text: string): boolean;
  stop(): void;
  undo(): Promise<{ ok: boolean; message: string }>;
  answer(questionId: string, answer: string): boolean;
  perform(action: ComputerAction): Promise<void>;
  pointer(step: PointerStep): Promise<void>;
  screens(): DeviceScreen[];
  /** From 0 to 1 over a screen, to the coordinates of a click. */
  toScreen(id: string, x: number, y: number): { x: number; y: number };
  /** Whether Chute's own bar is there, which only the person at the computer may press. */
  covered(id: string, x: number, y: number): boolean;
  /** Whether Chute itself listens to these keys. */
  ownKeys(keys: string[]): boolean;
  previewOnly(): boolean;
  askDevice(name: string, pictures: [string, string, string]): Promise<boolean>;
  cancelAsk(): void;
  devices(): Device[];
  saveDevices(devices: Device[]): void;
  transcribe(audioBase64: string, mimeType: string): Promise<string>;
  /** Takes out what was filled in from the vault. */
  scrub(text: string): Promise<string>;
  secrets: { keys(): string[]; get(key: string): string | undefined; set(key: string, value: string | null): Promise<void> };
  openLink(url: string): void;
}

const LET_GO_MS = 1000;
const CONFIRM_MS = 500;
const MAX_DEVICES = 5;
const MAX_KEPT = 50;
const MAX_WAITING = 40;
const PER_SECOND = { input: 120, other: 20 };
const OVER = new Set<SessionStatus>(['interrupted', 'error', 'idle']);

/** A sentence the extension may show. Anything else that goes wrong stays inside. */
export class Refused extends Error {}

type Check = (value: unknown) => boolean;
const text = (max: number): Check => (v) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const matches = (re: RegExp): Check => (v) => typeof v === 'string' && re.test(v);
const oneOf = (...values: string[]): Check => (v) => values.includes(v as string);
const part: Check = (v) => typeof v === 'number' && v >= 0 && v <= 1;
const listOf = (check: Check, min: number, max: number): Check => (v) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(check);
const shape = (fields: Record<string, Check>): Check => (v) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  return keys.length === Object.keys(fields).length && keys.every((k) => Object.hasOwn(fields, k) && fields[k]((v as Record<string, unknown>)[k]));
};

const INPUT: Record<DeviceInput['type'], Check> = {
  pointer: shape({ type: oneOf('pointer'), phase: oneOf('down', 'move', 'up'), x: part, y: part }),
  click: shape({ type: oneOf('click'), button: oneOf('left', 'right', 'double'), x: part, y: part }),
  scroll: shape({ type: oneOf('scroll'), x: part, y: part, deltaY: (v) => typeof v === 'number' && Math.abs(v) <= 5000 }),
  text: shape({ type: oneOf('text'), text: (v) => typeof v === 'string' && v !== '' && v.length <= 4000 }),
  keys: shape({ type: oneOf('keys'), keys: listOf(text(20), 1, 5) }),
};
const isInput: Check = (v) => {
  const type = (v as DeviceInput | null)?.type;
  return typeof type === 'string' && Object.hasOwn(INPUT, type) && INPUT[type](v);
};
const deviceId = matches(/^[\w-]{8,64}$/);
const keptKey = matches(/^\w[\w-]{0,39}$/);

/** What each request must look like; nothing more and nothing less. */
const REQUESTS: Record<ExtensionRequest['do'], Record<string, Check>> = {
  state: {},
  addDevice: { id: deviceId, name: text(200), pictures: listOf(text(16), 3, 3) },
  open: { device: deviceId },
  close: {},
  screen: { id: text(80) },
  task: { prompt: text(8000) },
  note: { text: text(4000) },
  stop: {},
  undo: {},
  answer: { question: text(80), answer: text(4000) },
  input: { input: isInput },
  alive: {},
  paused: {},
  transcribe: { audioBase64: (v) => typeof v === 'string' && v.length <= 13_981_014 && /^[A-Za-z0-9+/]+={0,2}$/.test(v), mimeType: matches(/^audio\/[\w.+-]+(;[\w=.+ -]+)?$/) },
  keep: { key: keptKey, value: (v) => v === null || (typeof v === 'string' && v.length <= 65_536) },
  kept: { key: keptKey },
  link: { url: text(2000) },
};
/** Everything else touches the computer, so it needs a device that is connected. */
const WITHOUT_SESSION = new Set<ExtensionRequest['do']>(['state', 'addDevice', 'open', 'close', 'alive', 'paused', 'keep', 'kept', 'link']);

/** Decides about every request of an extension. It knows the rules, not the windows. */
export class ExtensionGate {
  onEvent: (event: ExtensionEvent) => void = () => {};
  /** Shows or hides the bar. Without the bar there is no session. */
  onSession: (device: Device | null) => Promise<void> = async () => {};
  /** The extension did not say in time that the picture stopped. */
  onUnconfirmed: () => void = () => {};

  private session?: { device: Device; screen: string };
  private opening?: { cancelled: boolean };
  private asking?: { cancelled: boolean };
  private readonly blocks = new Set<'vault' | 'locked'>();
  /** Runs until the extension says that the picture stopped. */
  private stopping?: NodeJS.Timeout;
  private paused = false;

  private held?: { x: number; y: number };
  private letGoTimer?: NodeJS.Timeout;
  private line: Promise<void> = Promise.resolve();
  private waiting = 0;
  private lastMove?: { x: number; y: number };

  private question?: AgentQuestion;
  /** The same, as a device may see it. */
  private asked?: ExtensionEvent;
  private task?: ExtensionEvent;
  /** The task that a device started. `end`: it was over while nobody was connected. */
  private own?: { running: boolean; end?: ExtensionEvent };
  private telling: Promise<void> = Promise.resolve();
  private readonly counts = { input: { since: 0, n: 0 }, other: { since: 0, n: 0 } };

  constructor(private readonly deps: GateDeps) {}

  /** The screen that may be seen now. */
  get maySee(): string | undefined {
    return this.session && this.blocks.size === 0 && !this.stopping ? this.session.screen : undefined;
  }

  async ask(request: unknown): Promise<ExtensionReply> {
    try {
      const data = await this.answer(request);
      return data === undefined ? { ok: true } : { ok: true, data };
    } catch (err) {
      return { ok: false, error: err instanceof Refused ? err.message : 'That did not work.' };
    }
  }

  private answer(request: unknown): unknown {
    const what = (request as ExtensionRequest | null)?.do;
    if (typeof what !== 'string' || !Object.hasOwn(REQUESTS, what) || !shape({ do: oneOf(what), ...REQUESTS[what] })(request)) throw new Refused('Chute does not know this request.');
    // The only one that may never be lost: without it Chute stops the extension.
    if (what === 'paused') return this.confirmed();
    this.count(what === 'input' || what === 'alive' ? 'input' : 'other');
    if (!WITHOUT_SESSION.has(what) && !this.session) throw new Refused('No device is connected.');
    return this.handle(request as ExtensionRequest);
  }

  private count(kind: 'input' | 'other'): void {
    const c = this.counts[kind];
    if (Date.now() - c.since >= 1000) Object.assign(c, { since: Date.now(), n: 0 });
    if (++c.n > PER_SECOND[kind]) throw new Refused('Too many requests.');
  }

  private handle(r: ExtensionRequest): unknown {
    switch (r.do) {
      case 'state': return this.state();
      case 'addDevice': return this.addDevice(r.id, r.name, r.pictures);
      case 'open': return this.open(r.device);
      case 'close': return this.close('device');
      case 'screen': {
        if (!this.deps.screens().some((s) => s.id === r.id)) throw new Refused('That screen is not there.');
        this.letGo();
        this.session!.screen = r.id;
        return;
      }
      case 'task': return this.start(r.prompt);
      case 'note':
        this.notLocked();
        if (!this.deps.note(r.text)) throw new Refused('There is no task to add this to.');
        return;
      case 'stop': return void this.deps.stop();
      case 'undo':
        this.notLocked();
        return this.deps.undo().then(async ({ ok, message }) => ({ ok, message: await this.deps.scrub(message) }));
      case 'answer': return this.reply(r.question, r.answer);
      case 'input': return this.input(r.input);
      case 'alive':
        if (this.held && this.whyNoInput()) this.letGo();
        else if (this.held) this.holdOn();
        return;
      case 'transcribe': return this.deps.transcribe(r.audioBase64, r.mimeType);
      case 'keep': {
        const keys = this.deps.secrets.keys();
        if (r.value !== null && !keys.includes(r.key) && keys.length >= MAX_KEPT) throw new Refused('Too many things kept.');
        return this.deps.secrets.set(r.key, r.value);
      }
      case 'kept': return this.deps.secrets.get(r.key) ?? null;
      case 'link': {
        const url = URL.canParse(r.url) ? new URL(r.url) : undefined;
        if (!url || url.username || url.password || !this.deps.links.includes(url.origin)) throw new Refused('The extension may not open that site.');
        return void this.deps.openLink(url.href);
      }
      case 'paused': return this.confirmed();
    }
  }

  private state(): ExtensionState {
    return {
      devices: this.deps.devices(),
      session: this.session?.device.id ?? null,
      screens: this.session ? this.deps.screens() : [],
      paused: this.paused,
      previewOnly: this.deps.previewOnly(),
    };
  }

  // -------------------------------------------------------------- devices and sessions

  private async addDevice(id: string, given: string, pictures: [string, string, string]): Promise<void> {
    // Somebody who is connected could press yes from there, and so could a task.
    if (this.session || this.opening) throw new Refused('Disconnect first, then add a device.');
    if (this.deps.busy()) throw new Refused('Chute is working. Add the device when it is done.');
    if (this.asking) throw new Refused('Chute is already asking about a device.');
    const name = given.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) throw new Refused('The device needs a name.');
    if (this.deps.devices().some((d) => d.id === id)) throw new Refused('This device was already added.');
    if (this.deps.devices().length >= MAX_DEVICES) throw new Refused(`There are ${MAX_DEVICES} devices already. Remove one first.`);
    const asking = { cancelled: false } as { cancelled: boolean };
    this.asking = asking;
    try {
      if (!(await this.deps.askDevice(name, pictures)) || asking.cancelled) throw new Refused('The user said no at the computer.');
      this.deps.saveDevices([...this.deps.devices(), { id, name, addedAt: Date.now() }]);
    } finally {
      this.asking = undefined;
    }
  }

  private async open(id: string): Promise<ExtensionState> {
    const device = this.deps.devices().find((d) => d.id === id);
    if (!device) throw new Refused('Chute does not know this device.');
    if (this.session?.device.id === id) return this.state();
    if (this.session || this.opening) throw new Refused('Another device is connected.');
    if (this.asking) throw new Refused('Chute is asking about a device. Answer that first.');
    const [screen] = this.deps.screens();
    if (!screen) throw new Refused('There is no screen.');
    const opening = { cancelled: false } as { cancelled: boolean };
    this.opening = opening;
    try {
      await this.onSession(device);
    } catch {
      opening.cancelled = true;
    } finally {
      this.opening = undefined;
    }
    if (opening.cancelled || !this.deps.devices().some((d) => d.id === id)) {
      await this.onSession(null).catch(() => {});
      throw new Refused('The connection was not made.');
    }
    this.session = { device, screen: screen.id };
    this.deps.saveDevices(this.deps.devices().map((d) => (d.id === id ? { ...d, lastUsedAt: Date.now() } : d)));
    if (this.blocks.size > 0) this.pause();
    this.tellWhatHappened();
    return this.state();
  }

  /** What the device started goes on. The picture has to stop, whoever asked for this. */
  private close(why: SessionEnd): void {
    if (this.opening) this.opening.cancelled = true;
    if (!this.session) return;
    this.letGo();
    this.session = undefined;
    this.paused = false;
    void this.onSession(null).catch(() => {});
    this.expectStop();
    this.onEvent({ type: 'closed', why });
  }

  /** The user, or Chute itself, ends it. */
  end(why: SessionEnd): void {
    if (this.own?.running) this.deps.stop();
    this.close(why);
  }

  remove(id: string): void {
    if (this.session?.device.id === id) this.end('removed');
    this.deps.saveDevices(this.deps.devices().filter((d) => d.id !== id));
  }

  // -------------------------------------------------------------- the picture

  block(why: 'vault' | 'locked', on: boolean): void {
    if (on) this.blocks.add(why);
    else this.blocks.delete(why);
    if (!this.session) return;
    if (on) this.pause();
    else this.resume();
  }

  private pause(): void {
    this.letGo();
    if (this.paused) return;
    this.paused = true;
    this.expectStop();
    this.onEvent({ type: 'pause' });
  }

  private resume(): void {
    if (!this.session || !this.paused || this.stopping || this.blocks.size > 0) return;
    this.paused = false;
    this.onEvent({ type: 'resume' });
  }

  private expectStop(): void {
    clearTimeout(this.stopping);
    this.stopping = setTimeout(() => {
      this.stopping = undefined;
      this.onUnconfirmed();
    }, CONFIRM_MS);
  }

  private confirmed(): void {
    clearTimeout(this.stopping);
    this.stopping = undefined;
    this.resume();
  }

  screensChanged(): void {
    if (!this.session) return;
    const screens = this.deps.screens();
    if (!screens.some((s) => s.id === this.session!.screen)) {
      this.letGo();
      if (!screens[0]) return this.end('off');
      this.session.screen = screens[0].id;
    }
    this.onEvent({ type: 'screens', screens });
  }

  // -------------------------------------------------------------- mouse and keyboard

  private whyNoInput(): string | undefined {
    if (!this.session) return 'No device is connected.';
    if (this.blocks.has('locked')) return 'The computer is locked.';
    if (this.blocks.size > 0) return 'The picture is paused.';
    if (this.deps.previewOnly()) return 'Chute only shows what it would do. Change that at the computer.';
    if (this.deps.busy()) return 'Chute is working. Stop the task first.';
    if (!this.deps.screens().some((s) => s.id === this.session!.screen)) return 'That screen is not there.';
    return undefined;
  }

  private input(input: DeviceInput): void {
    const why = this.whyNoInput();
    if (why) throw new Refused(why);
    if (input.type === 'keys' && this.deps.ownKeys(input.keys)) throw new Refused('Chute uses these keys itself.');
    if ((input.type === 'click' || (input.type === 'pointer' && input.phase === 'down')) && this.deps.covered(this.session!.screen, input.x, input.y)) throw new Refused('Only somebody at the computer can press that.');
    if (this.waiting >= MAX_WAITING) throw new Refused('Too many requests.');
    const at = 'x' in input ? this.deps.toScreen(this.session!.screen, input.x, input.y) : undefined;
    if (input.type !== 'pointer') {
      const action: ComputerAction =
        input.type === 'text' ? { type: 'type', text: input.text }
        : input.type === 'keys' ? { type: 'hotkey', keys: input.keys }
        : input.type === 'click' ? { type: 'click', button: input.button, ...at! }
        : { type: 'scroll', ...at!, deltaY: input.deltaY };
      this.lastMove = undefined;
      return this.later(() => this.deps.perform(action));
    }
    if (input.phase === 'up') {
      if (this.held) this.held = at;
      return this.letGo();
    }
    if (input.phase === 'down') {
      this.letGo();
      this.held = at;
      this.holdOn();
      this.lastMove = undefined;
      return this.later(() => this.deps.pointer({ phase: 'down', ...at! }));
    }
    if (this.held) {
      this.held = at;
      this.holdOn();
    }
    // Only the newest place counts while the one before is still on its way.
    if (this.lastMove) return void Object.assign(this.lastMove, at);
    const move = (this.lastMove = { ...at! });
    this.later(() => {
      if (this.lastMove === move) this.lastMove = undefined;
      return this.deps.pointer({ phase: 'move', ...move });
    });
  }

  /** One after the other, and not at all when it is no longer allowed by then. */
  private later(work: () => Promise<void>, always = false): void {
    this.waiting++;
    this.line = this.line
      .then(() => (always || !this.whyNoInput() ? work() : undefined))
      .catch((err: unknown) => console.error('[chute] Input from a device:', err instanceof Error ? err.message : err))
      .finally(() => void this.waiting--);
  }

  private holdOn(): void {
    clearTimeout(this.letGoTimer);
    this.letGoTimer = setTimeout(() => this.letGo(), LET_GO_MS);
  }

  private letGo(): void {
    clearTimeout(this.letGoTimer);
    this.lastMove = undefined;
    const at = this.held;
    if (!at) return;
    this.held = undefined;
    this.later(() => this.deps.pointer({ phase: 'up', ...at }), true);
  }

  /** Something is still on its way to the computer, or held down. */
  get holding(): boolean {
    return Boolean(this.held) || this.waiting > 0;
  }

  async settled(): Promise<void> {
    while (this.waiting > 0) await this.line;
  }

  // -------------------------------------------------------------- tasks

  private notLocked(): void {
    if (this.blocks.has('locked')) throw new Refused('The computer is locked.');
  }

  private start(prompt: string): void {
    this.notLocked();
    this.letGo();
    const own: NonNullable<typeof this.own> = (this.own = { running: true });
    void this.deps
      .run(prompt, this.session!.device.name)
      .catch((): TaskEnd => ({ status: 'error', answer: 'That did not work.' }))
      .then((end) => {
        // A newer task took its place.
        if (this.own !== own) return;
        own.running = false;
        this.tell({ type: 'task', ...end }, (event, told) => {
          own.end = told ? undefined : event;
        });
      });
  }

  /** Everything the user sees of a task, also of one that was started at the computer. */
  heard(e: SessionStreamEvent): void {
    if (e.sessionId === 'system') return;
    if (this.deps.busy()) {
      this.letGo();
      if (this.asking && !this.asking.cancelled) {
        this.asking.cancelled = true;
        this.deps.cancelAsk();
      }
    }
    if (e.pendingQuestion) {
      const q = (this.question = e.pendingQuestion);
      this.tell(this.asDeviceSees(q), (event) => {
        if (this.question === q) this.asked = event;
      });
      return;
    }
    if (e.pendingQuestion === null && this.question) {
      this.question = this.asked = undefined;
      this.tell({ type: 'questionGone' });
    }
    const over = OVER.has(e.status);
    if (over) {
      this.task = undefined;
      if (this.question) {
        this.question = this.asked = undefined;
        this.tell({ type: 'questionGone' });
      }
    }
    // Its own task ends with the answer of `run`, which knows more.
    if (over && this.own?.running) return;
    if (!e.headline && !e.answerText && !over) return;
    const event: ExtensionEvent = { type: 'task', status: e.status, ...(e.headline && { headline: e.headline }), ...(e.answerText && { answer: e.answerText }), ...(e.undoable && { undoable: e.undoable }) };
    this.tell(event, (clean) => {
      if (!over) this.task = clean;
    });
  }

  private onlyAtComputer(q: AgentQuestion): boolean {
    return q.kind === 'signin' || Boolean(q.signIn) || q.approval?.risk === 'signin';
  }

  private asDeviceSees(q: AgentQuestion): ExtensionEvent {
    const base = { type: 'question' as const, id: q.id, text: q.question, kind: q.kind };
    if (this.onlyAtComputer(q)) return { ...base, suggestions: [], atComputer: true };
    return {
      ...base,
      ...(q.context && { context: q.context }),
      suggestions: q.suggestions.filter((s) => !q.lasting?.includes(s)),
      ...(q.approval?.draft && { draft: q.approval.draft }),
    };
  }

  private reply(id: string, answer: string): void {
    const q = this.question;
    if (!q || q.id !== id) throw new Refused('That question is no longer open.');
    if (this.onlyAtComputer(q)) throw new Refused('Answer this at the computer.');
    this.notLocked();
    if (q.lasting?.includes(answer.trim())) throw new Refused('Only the computer itself can change a rule.');
    if (!this.deps.answer(id, answer)) throw new Refused('That question is no longer open.');
  }

  /**
   * In order, and without what came out of the vault. Cleaned at once, also when nobody is connected:
   * later, when the vault is locked again, nobody knows any more what has to go.
   */
  private tell(event: ExtensionEvent, keep?: (clean: ExtensionEvent, told: boolean) => void): void {
    const to = this.session;
    const cleaned = this.clean(event);
    cleaned.catch(() => {});
    this.telling = this.telling
      .then(async () => {
        const clean = await cleaned;
        const told = to !== undefined && this.session === to;
        keep?.(clean, told);
        if (told) this.onEvent(clean);
      })
      .catch(() => {});
  }

  /** For a device that just connected: how its last task ended, and what is going on now. */
  private tellWhatHappened(): void {
    const to = this.session;
    this.telling = this.telling.then(() => {
      if (this.session !== to) return;
      const { own } = this;
      const now = this.deps.busy() ? [this.task, this.asked] : [];
      for (const event of [own?.end, ...now]) if (event) this.onEvent(event);
      if (own?.end) own.end = undefined;
    });
  }

  private async clean(event: ExtensionEvent): Promise<ExtensionEvent> {
    const plain = new Set(['type', 'id', 'status', 'kind']);
    const scrub = async (value: unknown): Promise<unknown> => {
      if (typeof value === 'string') return this.deps.scrub(value);
      return Array.isArray(value) ? Promise.all(value.map(scrub)) : value;
    };
    const entries = await Promise.all(Object.entries(event).map(async ([k, v]) => [k, plain.has(k) ? v : await scrub(v)]));
    return Object.fromEntries(entries) as ExtensionEvent;
  }
}
