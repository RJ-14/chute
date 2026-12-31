import { NativeWorkerClient } from './workerClient';

/**
 * Parallel native helpers: one input worker, two read workers.
 *
 * Each platform driver used to talk to a single helper process, so reads
 * that are independent in principle — accessibility inspect, fingerprint,
 * window list for the shield, screenshot capture — queued inside that one
 * process, and a slow inspect also delayed the next click. The helpers are
 * stateless per request (each op reads or acts on the live desktop), so
 * running several of them is safe as long as input stays serialised:
 *
 * - Read ops go to a small pool of read workers, least-busy first, so
 *   inspect, fingerprint, windows and capture genuinely overlap.
 * - Everything else — mouse, keyboard, focus, clipboard, opening URLs,
 *   and any op not explicitly known to be a read — goes to the single
 *   input worker through a serial queue. Input order is exactly the order
 *   callers sent it, and two input ops can never interleave.
 * - A read may observe the desktop mid-input (that was already true: reads
 *   and input raced through the same queue only by accident of timing).
 *   Callers that need a settled view use the settle wait, as before.
 *
 * Cost: extra idle helper processes (a Python/PowerShell/Swift process per
 * read worker). They start lazily on first use except warmUp, which starts
 * all of them in parallel so the first step pays no extra wall time.
 */

export type WorkerLike = Pick<NativeWorkerClient, 'send' | 'ensure' | 'dispose'> & { setReadWorkers?: (count: number) => void };

/** Ops that only look at the desktop. Anything not listed here is input. */
export const READ_OPS = new Set([
  'inspect',
  'fingerprint',
  'windows',
  'apps',
  'permissions',
  'identify',
  'capture',
  'awake',
  'screen_size',
  'password_focused',
  'find_window',
  'find_app',
]);

export function isReadOp(op: string): boolean {
  return READ_OPS.has(op);
}

export class ParallelWorkerClient implements WorkerLike {
  private readonly input: WorkerLike;
  private readers: WorkerLike[];
  private readerLoad = new Map<WorkerLike, number>();
  /** Removed while busy: disposed when their last read finishes, never mid-read. */
  private retiring = new Set<WorkerLike>();
  private inputQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly makeWorker: () => WorkerLike, readWorkers = 2) {
    this.input = makeWorker();
    this.readers = Array.from({ length: Math.max(1, readWorkers) }, () => makeWorker());
    for (const reader of this.readers) this.readerLoad.set(reader, 0);
  }

  /** How many read workers run side by side; 1 is the older serial way. Takes effect at once. */
  get readWorkers(): number {
    return this.readers.length;
  }

  setReadWorkers(count: number): void {
    const wanted = Math.max(1, Math.floor(count) || 1);
    while (this.readers.length < wanted) {
      const worker = this.makeWorker();
      this.readers.push(worker);
      this.readerLoad.set(worker, 0);
    }
    while (this.readers.length > wanted) {
      const worker = this.readers.pop()!;
      if ((this.readerLoad.get(worker) ?? 0) > 0) this.retiring.add(worker);
      else {
        this.readerLoad.delete(worker);
        worker.dispose();
      }
    }
  }

  async ensure(): Promise<void> {
    await Promise.all([this.input.ensure(), ...this.readers.map((r) => r.ensure())]);
  }

  async send<T = unknown>(payload: { op: string } & Record<string, unknown>, timeoutMs = 4000): Promise<T> {
    if (isReadOp(payload.op)) {
      const reader = this.readers.reduce((a, b) => ((this.readerLoad.get(a) ?? 0) <= (this.readerLoad.get(b) ?? 0) ? a : b));
      this.readerLoad.set(reader, (this.readerLoad.get(reader) ?? 0) + 1);
      try {
        return await reader.send<T>(payload, timeoutMs);
      } finally {
        const left = (this.readerLoad.get(reader) ?? 1) - 1;
        if (left <= 0 && this.retiring.delete(reader)) {
          this.readerLoad.delete(reader);
          reader.dispose();
        } else {
          this.readerLoad.set(reader, Math.max(0, left));
        }
      }
    }
    // Serial input lane: run after every earlier input op, whatever its
    // outcome, and keep the queue alive across failures.
    const run = this.inputQueue.then(
      () => this.input.send<T>(payload, timeoutMs),
      () => this.input.send<T>(payload, timeoutMs),
    );
    this.inputQueue = run.catch(() => undefined);
    return run;
  }

  dispose(): void {
    this.input.dispose();
    for (const reader of this.readers) reader.dispose();
    for (const reader of this.retiring) reader.dispose();
    this.retiring.clear();
  }
}
