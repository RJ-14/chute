import { VaultAnswers, VaultReply, VaultRequest, VaultState } from '../../shared/identity';
import { Envelope, FromVault, OwnRequest } from './serve';

/** What is used of Electron's UtilityProcess. */
export interface VaultProcess {
  postMessage(m: Envelope): void;
  on(event: 'message', fn: (m: FromVault) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): boolean;
}

const FROM_THE_PAGE = new Set<VaultRequest['do']>([
  'state', 'lock', 'list', 'health', 'leaks', 'setAside', 'create', 'unlock', 'setMaster', 'add', 'change', 'remove', 'putBack', 'reveal', 'copy', 'copyText', 'generate',
]);
const LONGEST = 120_000;
const GONE = 'The vault stopped and is locked again. Try once more.';

/** The main process' side of the vault. It passes messages on and remembers only whether the vault is open. */
export class VaultClient {
  state: VaultState = { status: 'none' };
  private child?: VaultProcess;
  private waiting = new Map<number, (r: VaultReply<keyof VaultAnswers>) => void>();
  private count = 0;
  private listeners = new Set<(s: VaultState) => void>();
  private stopped = false;

  constructor(private start: () => VaultProcess, private lockMinutes: () => number) {}

  onState(fn: (s: VaultState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** From Chute's own window. Nothing of a request is ever logged. */
  fromPage(raw: unknown): Promise<VaultReply<keyof VaultAnswers>> {
    const request = raw as VaultRequest;
    if (!request || typeof request !== 'object' || !FROM_THE_PAGE.has(request.do)) return Promise.resolve({ ok: false, error: 'The vault does not know this question.' });
    return this.ask(request);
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

  /** Locks, clears a copied password and ends the process. */
  async stop(): Promise<void> {
    const { child } = this;
    if (!child || this.stopped) return;
    await Promise.race([this.ask({ do: 'lock' }), new Promise((r) => setTimeout(r, 1000))]);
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
    for (const fn of this.listeners) fn(state);
  }
}
