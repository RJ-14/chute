import { BarState } from '../../shared/extensions';
import { SessionBarLike } from './service';

/** Ctrl+Shift+Esc opens Task Manager on Windows, so not that. */
export const DISCONNECT_KEYS = 'CommandOrControl+Alt+Shift+D';
const KEYS_SHOWN = process.platform === 'darwin' ? '⌘⌥⇧D' : 'Ctrl+Alt+Shift+D';
/** A slow computer needs a moment for the first page. */
const APPEARS_MS = 5000;
const ANSWER_MS = 120_000;

export interface BarWindow {
  /** The page is there and the window can be seen. */
  ready: Promise<void>;
  destroy(): void;
  passThrough(on: boolean): void;
  bounds(): { x: number; y: number; width: number; height: number };
}

export interface BarDeps {
  /** `answer`: a button was pressed; on the bar that is Disconnect. `closed`: also when Chute closed it. */
  open(state: BarState, on: { answer(yes: boolean): void; closed(): void }): BarWindow;
  register(keys: string, fn: () => void): boolean;
  unregister(keys: string): void;
}

/** Shows which device is connected, and asks about a new one. Drawn by Chute, so an extension cannot leave it out. */
export class SessionBar implements SessionBarLike {
  onDisconnect: () => void = () => {};
  private bar?: BarWindow;
  private asking?: () => void;

  constructor(private readonly deps: BarDeps) {}

  async show(device: string): Promise<void> {
    this.hide();
    const free = this.takeKeys();
    let mine: BarWindow | undefined;
    let shown = false;
    const gone = () => {
      if (this.bar === mine && shown) this.onDisconnect();
    };
    mine = this.bar = this.deps.open({ kind: 'bar', device, ...(free && { keys: KEYS_SHOWN }) }, { answer: gone, closed: gone });
    try {
      await inTime(mine.ready);
      if (this.bar !== mine) throw new Error('The bar was closed.');
      shown = true;
    } catch (err) {
      if (this.bar === mine) this.hide();
      throw err;
    }
  }

  hide(): void {
    const { bar } = this;
    if (!bar) return;
    this.bar = undefined;
    this.deps.unregister(DISCONNECT_KEYS);
    bar.destroy();
  }

  private takeKeys(): boolean {
    return this.deps.register(DISCONNECT_KEYS, () => this.onDisconnect());
  }

  /** Changing a setting clears every shortcut of Chute first. */
  refreshKeys(): void {
    if (this.bar) this.takeKeys();
  }

  /** What Chute clicks may lie under the bar. */
  passThrough(on: boolean): void {
    this.bar?.passThrough(on);
  }

  /** Where it is, while there is one. */
  bounds(): ReturnType<BarWindow['bounds']> | undefined {
    return this.bar?.bounds();
  }

  /** Chute itself is about to click or type, and must never press yes here. */
  cancelAsk(): void {
    this.asking?.();
  }

  ask(device: string, pictures: [string, string, string]): Promise<boolean> {
    return new Promise((resolve) => {
      let win: BarWindow | undefined;
      let done = false;
      const answer = (yes: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(late);
        this.asking = undefined;
        resolve(yes);
        win?.destroy();
      };
      const late = setTimeout(() => answer(false), ANSWER_MS);
      this.asking = () => answer(false);
      win = this.deps.open({ kind: 'ask', device, pictures }, { answer, closed: () => answer(false) });
      inTime(win.ready).catch(() => answer(false));
    });
  }
}

function inTime(ready: Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('The window did not open.')), APPEARS_MS);
    ready.then(resolve, reject).finally(() => clearTimeout(late));
  });
}
