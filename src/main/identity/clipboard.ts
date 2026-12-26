import { NativeWorkerClient } from '../os/workerClient';
import { helperCommand } from '../os/helperCommand';
import { RunTool, runTool } from '../os/linux';

export const CLEAR_AFTER = 30_000;

/** Copies something secret: marked so clipboard histories skip it where the system can, and gone after half a minute. */
export class SecretClipboard {
  private turn = 0;
  private placing: Promise<unknown> = Promise.resolve();
  private pending?: { clear: () => Promise<unknown>; timer: NodeJS.Timeout };

  constructor(
    private platform: NodeJS.Platform = process.platform,
    private worker: Pick<NativeWorkerClient, 'send' | 'ensure' | 'dispose'> = new NativeWorkerClient('Vault', () => helperCommand(platform), 25_000),
    private run: RunTool = runTool,
    private wayland = process.env.XDG_SESSION_TYPE === 'wayland',
  ) {}

  /** The Windows helper needs a few seconds to start. */
  warmUp(): void {
    if (this.platform !== 'linux') void this.worker.ensure().catch(() => undefined);
  }

  async copy(text: string): Promise<void> {
    const turn = ++this.turn;
    clearTimeout(this.pending?.timer);
    this.pending = undefined;
    const placed = this.platform === 'linux' ? this.copyOnLinux(text) : this.copyByHelper(text);
    this.placing = placed.then((undo) => (turn === this.turn ? undefined : undo().catch(() => undefined)), () => undefined);
    const clear = await placed;
    // Locked, or something else copied, while this was on its way.
    if (turn !== this.turn) return void (await this.placing);
    this.pending = { clear, timer: setTimeout(() => void this.clear(), CLEAR_AFTER) };
  }

  /** Only when it is still what was copied here. */
  async clear(): Promise<void> {
    this.turn++;
    await this.placing;
    const { pending } = this;
    this.pending = undefined;
    clearTimeout(pending?.timer);
    await pending?.clear().catch(() => undefined);
  }

  private async copyByHelper(text: string): Promise<() => Promise<unknown>> {
    const mark = await this.worker.send<number>({ op: 'clipboard_secret', text }, 30_000);
    return () => this.worker.send({ op: 'clipboard_clear', mark });
  }

  private async copyOnLinux(text: string): Promise<() => Promise<unknown>> {
    const [write, read] = this.wayland
      ? [['wl-copy'], ['wl-paste', '--no-newline']]
      : [['xclip', '-selection', 'clipboard'], ['xclip', '-selection', 'clipboard', '-o']];
    const put = (value: string) => this.run(write[0], write.slice(1), value);
    await put(text);
    return async () => {
      if ((await this.run(read[0], read.slice(1))) === text) await put('');
    };
  }

  dispose(): void {
    clearTimeout(this.pending?.timer);
    this.worker.dispose();
  }
}
