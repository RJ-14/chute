import { VaultAnswers, VaultReply, VaultRequest, VaultState } from '../../shared/identity';
import { Envelope, FillRequest, FromVault, OwnRequest } from './serve';

/** What is used of Electron's UtilityProcess. */
export interface VaultProcess {
  postMessage(m: Envelope): void;
  on(event: 'message', fn: (m: FromVault) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): boolean;
}

const FROM_THE_PAGE = new Set<VaultRequest['do']>([
  'state', 'lock', 'list', 'health', 'leaks', 'setAside', 'create', 'unlock', 'setMaster', 'add', 'change', 'remove', 'putBack', 'reveal', 'copy', 'copyText', 'generate', 'touch', 'made', 'copyMade', 'hold', 'people', 'savePerson', 'removePerson', 'mailboxes', 'addMailbox', 'removeMailbox', 'exportLosses',
  'importPassword', 'importApply', 'importCancel', 'importDelete',
]);
/** Where files are; the page never sees or sends a path. */
export interface FileDialogs {
  open(): Promise<string | undefined>;
  save(name: string): Promise<string | undefined>;
}

const LONGEST = 120_000;
/** What waits to be sent waits no longer than this for being cleaned, and is then not sent. */
const CLEAN_WITHIN = 1000;
const GONE = 'The vault stopped and is locked again. Try once more.';

/** The main process' side of the vault. It passes messages on and remembers only whether the vault is open. */
export class VaultClient {
  state: VaultState = { status: 'none' };
  private child?: VaultProcess;
  private waiting = new Map<number, (r: VaultReply<keyof VaultAnswers>) => void>();
  private count = 0;
  private listeners = new Set<(s: VaultState) => void>();
  private stopped = false;
  private busyFilling = 0;
  /** Something was filled in since the vault opened, so text that leaves this computer has to be looked through. */
  private used = false;

  constructor(private start: () => VaultProcess, private lockMinutes: () => number, private files?: FileDialogs) {}

  onState(fn: (s: VaultState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** From Chute's own window. Nothing of a request is ever logged. */
  fromPage(raw: unknown): Promise<VaultReply<keyof VaultAnswers>> {
    const request = raw as VaultRequest;
    if (request?.do === 'importFile') return this.importFile();
    if (request?.do === 'export') return this.export(request);
    if (!request || typeof request !== 'object' || !FROM_THE_PAGE.has(request.do)) return Promise.resolve({ ok: false, error: 'The vault does not know this question.' });
    return this.ask(request);
  }

  private async importFile(): Promise<VaultReply<keyof VaultAnswers>> {
    const path = await this.files?.open();
    return path ? this.ask({ do: 'readFile', path }) : { ok: true, data: null };
  }

  private async export(r: Extract<VaultRequest, { do: 'export' }>): Promise<VaultReply<keyof VaultAnswers>> {
    // Before choosing a place, not after it.
    const right = await this.ask({ do: 'check', secret: String(r.secret) });
    if (!right.ok) return right;
    const day = new Date().toLocaleDateString('sv');
    const path = await this.files?.save(r.format === 'chute' ? `chute-backup-${day}.chute` : `chute-${r.format.replace(/-(csv|json|xml)$/, '')}-${day}.${r.format === 'cxf' ? 'json' : (/(csv|json|xml)$/.exec(r.format)?.[0] ?? 'txt')}`);
    return path ? this.ask({ do: 'writeFile', path, format: r.format, password: r.password }) : { ok: true, data: null };
  }

  configure(): void {
    if (this.child) void this.ask({ do: 'configure', lockMinutes: this.lockMinutes() });
  }

  lock(): void {
    if (this.child) void this.ask({ do: 'lock' });
  }

  ask(request: VaultRequest | OwnRequest): Promise<VaultReply<keyof VaultAnswers>> {
    if (this.stopped) return Promise.resolve({ ok: false, error: GONE });
    const child = this.child ?? this.launch();
    const id = ++this.count;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done({ ok: false, error: 'The vault does not answer.' }), LONGEST);
      const done = (r: VaultReply<keyof VaultAnswers>) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        resolve(r);
      };
      this.waiting.set(id, done);
      child.postMessage({ id, request });
    });
  }

  filling(): boolean {
    return this.busyFilling > 0;
  }

  get hasFilled(): boolean {
    return this.used;
  }

  async fill(r: Omit<FillRequest, 'do'>): Promise<'all' | 'stopped'> {
    this.busyFilling++;
    this.used = true;
    try {
      const reply = await this.ask({ do: 'fill', ...r });
      if (!reply.ok) throw new Error(reply.error);
      return reply.data as unknown as 'all' | 'stopped';
    } finally {
      this.busyFilling--;
    }
  }

  /** Takes used passwords and codes out. Rejects when that is not certain. */
  async scrub(texts: string[]): Promise<string[]> {
    if (!this.used) return texts;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Chute could not check this for passwords, so it was not sent.')), CLEAN_WITHIN);
    });
    try {
      const reply = await Promise.race([this.ask({ do: 'scrub', texts }), late]);
      if (!reply.ok) throw new Error('Chute could not check this for passwords, so it was not sent.');
      return reply.data as unknown as string[];
    } finally {
      clearTimeout(timer);
    }
  }

  /** Locks, clears a copied password and ends the process. */
  async stop(): Promise<void> {
    const { child } = this;
    if (!child || this.stopped) return;
    await Promise.race([this.ask({ do: 'lock' }), new Promise((r) => setTimeout(r, 2500))]);
    this.stopped = true;
    child.kill();
  }

  private launch(): VaultProcess {
    const child = this.start();
    this.child = child;
    child.on('message', (m) => {
      if ('state' in m) return this.tell(m.state);
      const { id, ...reply } = m;
      this.waiting.get(id)?.(reply as VaultReply<keyof VaultAnswers>);
    });
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = undefined;
      for (const done of [...this.waiting.values()]) done({ ok: false, error: GONE });
      if (this.state.status === 'open') this.tell({ status: 'locked' });
    });
    this.configure();
    return child;
  }

  private tell(state: VaultState): void {
    this.state = state;
    if (state.status !== 'open') this.used = false;
    for (const fn of this.listeners) fn(state);
  }
}
