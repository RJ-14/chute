import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface WorkerMessage {
  ready?: boolean;
  id?: string;
  ok?: boolean;
  data?: unknown;
  error?: string;
}

export interface WorkerCommand {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

/**
 * One long-lived native helper speaking newline-delimited JSON over stdio.
 * Every OS driver uses this same protocol: `{id, op, ...}` in, `{id, ok, data|error}` out.
 * Keeping the process alive removes the 40-1500ms interpreter start-up from every action.
 */
export class NativeWorkerClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private pending = new Map<string, PendingRequest>();
  private counter = 0;

  constructor(
    private readonly name: string,
    private readonly resolveCommand: () => WorkerCommand,
    private readonly bootTimeoutMs = 10_000,
  ) {}

  private failAll(err: Error): void {
    for (const req of this.pending.values()) {
      clearTimeout(req.timer);
      req.reject(err);
    }
    this.pending.clear();
  }

  ensure(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        const cmd = this.resolveCommand();
        child = spawn(cmd.command, cmd.args, {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          env: cmd.env ?? process.env,
        });
      } catch (err) {
        this.readyPromise = null;
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      this.child = child;
      let stderrTail = '';

      const teardown = (err: Error) => {
        clearTimeout(bootTimer);
        // A newer worker may already have replaced this one; never tear that one down.
        if (this.child === child) {
          this.child = null;
          this.readyPromise = null;
          this.failAll(err);
        }
        reject(err);
      };

      const bootTimer = setTimeout(() => {
        teardown(new Error(`${this.name} worker timed out during startup${stderrTail ? `: ${stderrTail}` : ''}`));
        child.kill();
      }, this.bootTimeoutMs);

      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-300);
      });
      child.stdin.on('error', () => {
        // EPIPE after a crash; the exit handler reports it.
      });
      child.on('error', teardown);
      child.on('exit', (code) =>
        teardown(new Error(`${this.name} worker exited (code ${code ?? 'signal'})${stderrTail ? `: ${stderrTail}` : ''}`)),
      );

      readline.createInterface({ input: child.stdout }).on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        let msg: WorkerMessage;
        try {
          msg = JSON.parse(trimmed) as WorkerMessage;
        } catch {
          return;
        }
        if (msg.ready) {
          clearTimeout(bootTimer);
          resolve();
          return;
        }
        const req = msg.id ? this.pending.get(msg.id) : undefined;
        if (!req || !msg.id) return;
        clearTimeout(req.timer);
        this.pending.delete(msg.id);
        if (msg.ok) req.resolve(msg.data);
        else req.reject(new Error(msg.error || `${this.name} worker error`));
      });
    });

    return this.readyPromise;
  }

  async send<T = unknown>(payload: { op: string } & Record<string, unknown>, timeoutMs = 4000): Promise<T> {
    await this.ensure();
    const child = this.child;
    if (!child) throw new Error(`${this.name} worker unavailable`);
    const id = `w-${++this.counter}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${this.name} worker: "${payload.op}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin.write(`${JSON.stringify({ ...payload, id })}\n`);
    });
  }

  dispose(): void {
    const child = this.child;
    this.child = null;
    this.readyPromise = null;
    this.failAll(new Error(`${this.name} worker disposed`));
    child?.kill();
  }
}
