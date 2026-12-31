import { spawn } from 'node:child_process';
import { A11ySnapshot, ComputerAction, OSCapabilities } from '../../shared/types';
import { FocusIdentity, OSDriver, OSPermissions, PointerStep, ScreenFingerprint, ScreenWindow } from './driver';
import { normalizeHotkey, toX11Combo, toYdotoolKeys } from './keys';
import { resolveNativeAsset } from './nativeAssets';
import { failedSnapshot, RawSnapshot, toSnapshot } from './snapshot';
import { toOpenableUrl } from '../security/urls';
import { NativeWorkerClient } from './workerClient';
import { ParallelWorkerClient, WorkerLike } from './workerPool';

export const isWayland = (env: NodeJS.ProcessEnv = process.env): boolean => env.XDG_SESSION_TYPE === 'wayland' || (Boolean(env.WAYLAND_DISPLAY) && env.XDG_SESSION_TYPE !== 'x11');

/** Runs a program without a shell; `stdin` is how text reaches the clipboard tools safely. */
export type RunTool = (command: string, args: string[], stdin?: string, encoding?: BufferEncoding) => Promise<string>;

export const runTool: RunTool = (command, args, stdin, encoding = 'utf8') =>
  new Promise((resolve, reject) => {
    // Clipboard tools fork and keep stdout open to serve pastes, so only wait for output when it is wanted.
    const child = spawn(command, args, { stdio: [stdin === undefined ? 'ignore' : 'pipe', stdin === undefined ? 'pipe' : 'ignore', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${command} timed out`));
    }, 10_000);
    child.stdout?.on('data', (d: Buffer) => out.push(d));
    child.stderr?.on('data', (d: Buffer) => (err += d.toString('utf8')));
    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(e.code === 'ENOENT' ? new Error(`"${command}" is not installed. Install it with your package manager to let Chute control this computer.`) : e);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString(encoding));
      else reject(new Error(`${command} failed${err ? `: ${err.trim().slice(0, 160)}` : ` (code ${code})`}`));
    });
    if (stdin !== undefined) child.stdin?.end(stdin, encoding);
  });

const px = (n: number) => String(Math.round(n));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const BROWSERS: Record<string, string[]> = {
  chrome: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
  chromium: ['chromium', 'chromium-browser'],
  edge: ['microsoft-edge', 'microsoft-edge-stable'],
  firefox: ['firefox'],
  brave: ['brave-browser', 'brave'],
  opera: ['opera', 'opera-stable'],
  vivaldi: ['vivaldi', 'vivaldi-stable'],
};

/** Accessibility through native/linux/helper.py; input through xdotool (X11) or ydotool (Wayland). */
export class LinuxDriver implements OSDriver {
  readonly platform = 'linux' as const;
  private readonly wayland: boolean;
  /** Under Wayland nobody can tell which window gets the keys, so there it is absent. */
  readonly identify?: () => Promise<FocusIdentity | null>;

  constructor(
    private readonly worker: WorkerLike = new ParallelWorkerClient(
      () =>
        new NativeWorkerClient('Linux', () => ({
          command: 'python3',
          args: ['-u', resolveNativeAsset('linux/helper.py')],
          env: { ...process.env, CHUTE_OWN_PIDS: String(process.pid) },
        })),
    ),
    private readonly run: RunTool = runTool,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    this.wayland = isWayland(env);
    if (!this.wayland) this.identify = async () => (await this.worker.send<FocusIdentity | null>({ op: 'identify' }, 6000)) ?? null;
  }

  getCapabilities(): OSCapabilities {
    return {
      platform: 'linux',
      driverName: this.wayland ? 'Linux Wayland (AT-SPI2 + ydotool)' : 'Linux X11 (AT-SPI2 + xdotool)',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: this.wayland
        ? 'Needs ydotool (with ydotoold running), wl-clipboard, python3-gi and gir1.2-atspi-2.0. Wayland does not let apps raise other windows.'
        : 'Needs xdotool, xclip, x11-utils, python3-gi and gir1.2-atspi-2.0.',
    };
  }

  async warmUp(): Promise<void> {
    await this.worker.ensure();
  }

  setReadWorkers(count: number): void {
    this.worker.setReadWorkers?.(count);
  }

  async permissions(): Promise<OSPermissions> {
    return this.worker.send<OSPermissions>({ op: 'permissions' });
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    try {
      return toSnapshot('linux', await this.worker.send<RawSnapshot>({ op: 'inspect', budgetMs: 400 }, 3000), start);
    } catch (err) {
      return failedSnapshot('linux', err, start);
    }
  }

  async listWindows(): Promise<ScreenWindow[]> {
    return this.worker.send<ScreenWindow[]>({ op: 'windows' }, 1000);
  }

  async listApps(): Promise<string[]> {
    return this.worker.send<string[]>({ op: 'apps' }, 2000);
  }

  async keepsAwake(): Promise<boolean | undefined> {
    return (await this.worker.send<boolean | null>({ op: 'awake' }, 3000)) ?? undefined;
  }

  async fingerprint(): Promise<ScreenFingerprint> {
    return this.worker.send<ScreenFingerprint>({ op: 'fingerprint' }, 1000);
  }

  private async moveTo(x: number, y: number): Promise<void> {
    if (this.wayland) await this.run('ydotool', ['mousemove', '--absolute', '-x', px(x), '-y', px(y)]);
    else await this.run('xdotool', ['mousemove', px(x), px(y)]);
  }

  /** X11 puts a point outside the screen on its edge without a word, where something else is. */
  private async onScreen(x: number, y: number): Promise<void> {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Missing coordinates');
    const size = await this.worker.send<{ width: number; height: number } | null>({ op: 'screen_size' }).catch(() => null);
    if (size && (x < -1 || y < -1 || x > size.width || y > size.height)) throw new Error(`Point (${px(x)}, ${px(y)}) is outside every display`);
  }

  private async button(down: boolean): Promise<void> {
    if (this.wayland) await this.run('ydotool', ['click', down ? '0x40' : '0x80']);
    else await this.run('xdotool', [down ? 'mousedown' : 'mouseup', '1']);
  }

  async pointer({ phase, x, y }: PointerStep): Promise<void> {
    if (phase === 'down') await this.onScreen(x, y);
    try {
      await this.moveTo(x, y);
    } finally {
      if (phase === 'up') await this.button(false);
    }
    if (phase === 'down') await this.button(true);
  }

  private async press(keys: string[]): Promise<void> {
    const { modifiers, key } = normalizeHotkey(keys);
    if (!key && modifiers.length === 0) throw new Error('hotkey needs at least one key');
    if (this.wayland) await this.run('ydotool', ['key', ...toYdotoolKeys(keys)]);
    else await this.run('xdotool', ['key', '--clearmodifiers', toX11Combo(keys)]);
  }

  private async setClipboard(text: string): Promise<void> {
    if (this.wayland) await this.run('wl-copy', [], text);
    else await this.run('xclip', ['-selection', 'clipboard'], text);
  }

  /** Remembers what the user copied and returns how to put it back. These tools offer one kind at a time: files and pictures before text. */
  private async keepClipboard(): Promise<() => Promise<unknown>> {
    const read = (args: string[], encoding?: BufferEncoding) => (this.wayland ? this.run('wl-paste', args, undefined, encoding) : this.run('xclip', ['-selection', 'clipboard', '-o', ...args], undefined, encoding));
    const kinds = (await read(this.wayland ? ['--list-types'] : ['-t', 'TARGETS']).catch(() => '')).split('\n').map((k) => k.trim());
    const kind = ['x-special/gnome-copied-files', 'text/uri-list', ...(kinds.some((k) => /^(UTF8_STRING|text\/plain.*)$/.test(k)) ? [] : ['image/png'])].find((k) => kinds.includes(k));
    if (kind) {
      const data = await read(this.wayland ? ['--no-newline', '--type', kind] : ['-t', kind], 'latin1').catch(() => undefined);
      if (data !== undefined) return () => (this.wayland ? this.run('wl-copy', ['--type', kind], data, 'latin1') : this.run('xclip', ['-selection', 'clipboard', '-t', kind], data, 'latin1'));
    }
    const text = await read(this.wayland ? ['--no-newline'] : []).catch(() => undefined);
    return async () => (text === undefined ? undefined : this.setClipboard(text));
  }

  private async typeText(text: string, pressEnter?: boolean): Promise<void> {
    if (await this.worker.send<boolean>({ op: 'password_focused' }, 4000).catch(() => false)) throw new Error('This is a password field. Never type a password: use sign_in');
    if (text.length > 60 || /[^\x20-\x7e]/.test(text)) {
      const restore = await this.keepClipboard();
      await this.setClipboard(text);
      await this.press(['ctrl', 'v']);
      await sleep(150);
      await restore();
    } else if (this.wayland) {
      await this.run('ydotool', ['type', '--key-delay', '4', '--', text]);
    } else {
      await this.run('xdotool', ['type', '--clearmodifiers', '--delay', '4', '--', text]);
    }
    if (pressEnter) {
      await sleep(25);
      await this.press(['return']);
    }
  }

  private async focusWindow(appName: string, titleContains = ''): Promise<void> {
    if (this.wayland) {
      // The compositor decides about focus; starting the app again raises its window on GNOME and KDE.
      await this.launch(appName);
      return;
    }
    const find = () =>
      this.worker.send<{ windowId: string } | null>({ op: 'find_window', appName, titleContains }).catch(() => null);
    let hit = await find();
    if (!hit) {
      await this.launch(appName);
      for (let i = 0; i < 60 && !hit; i++) {
        await sleep(100);
        hit = await find();
      }
      if (!hit) throw new Error(`"${appName}" was started but no window appeared`);
    }
    await this.run('xdotool', ['windowactivate', '--sync', hit.windowId]);
  }

  private async launch(appName: string): Promise<void> {
    const app = await this.worker.send<{ desktopId: string } | null>({ op: 'find_app', appName });
    if (!app) throw new Error(`No window or installed app matches "${appName}"`);
    await this.run('gtk-launch', [app.desktopId]);
  }

  private async openUrl(rawUrl: string, browser = ''): Promise<void> {
    const url = toOpenableUrl(rawUrl);
    const wanted = Object.keys(BROWSERS).find((b) => browser.toLowerCase().includes(b));
    for (const command of wanted ? BROWSERS[wanted] : []) {
      try {
        // A browser that is not running yet stays in the foreground of its launcher, so do not wait for it.
        await new Promise<void>((resolve, reject) => {
          const child = spawn(command, [url], { detached: true, stdio: 'ignore' });
          child.once('error', reject);
          child.once('spawn', () => {
            child.unref();
            resolve();
          });
        });
        return;
      } catch {
        // Not installed under this name.
      }
    }
    await this.run('xdg-open', [url]);
  }

  async execute(action: ComputerAction): Promise<void> {
    if (action.type === 'move' || action.type === 'click' || (action.type === 'scroll' && Number.isFinite(action.x))) await this.onScreen(action.x!, action.y!);
    if (action.type === 'drag') {
      await this.onScreen(action.fromX, action.fromY);
      await this.onScreen(action.toX, action.toY);
    }
    switch (action.type) {
      case 'move':
        await this.moveTo(action.x, action.y);
        return;
      case 'click': {
        await this.moveTo(action.x, action.y);
        const repeat = action.button === 'double' ? '2' : '1';
        if (this.wayland) {
          await this.run('ydotool', ['click', '--repeat', repeat, '--next-delay', '40', action.button === 'right' ? '0xC1' : '0xC0']);
        } else {
          await this.run('xdotool', ['click', '--repeat', repeat, '--delay', '40', action.button === 'right' ? '3' : '1']);
        }
        return;
      }
      case 'type':
        await this.typeText(action.text, action.pressEnter);
        return;
      case 'hotkey':
        await this.press(action.keys);
        return;
      case 'key_hold': {
        const ms = Math.max(50, Math.min(2500, action.durationMs));
        if (this.wayland) {
          const events = toYdotoolKeys([action.key]);
          const down = events.filter((e) => e.endsWith(':1'));
          await this.run('ydotool', ['key', ...down]);
          await sleep(ms);
          await this.run('ydotool', ['key', ...events.filter((e) => e.endsWith(':0'))]);
        } else {
          const key = toX11Combo([action.key]);
          await this.run('xdotool', ['keydown', key]);
          await sleep(ms);
          await this.run('xdotool', ['keyup', key]);
        }
        return;
      }
      case 'scroll': {
        if (Number.isFinite(action.x) && Number.isFinite(action.y)) await this.moveTo(action.x, action.y);
        const notches = Math.max(1, Math.min(30, Math.round(Math.abs(action.deltaY) / 120)));
        const down = action.deltaY > 0;
        if (this.wayland) await this.run('ydotool', ['mousemove', '--wheel', '-x', '0', '-y', String(down ? -notches : notches)]);
        else await this.run('xdotool', ['click', '--repeat', String(notches), '--delay', '8', down ? '5' : '4']);
        return;
      }
      case 'drag': {
        const steps = 12;
        const pause = Math.max(8, Math.min(1500, action.durationMs ?? 240) / steps);
        await this.moveTo(action.fromX, action.fromY);
        await this.button(true);
        try {
          for (let i = 1; i <= steps; i++) {
            await this.moveTo(
              action.fromX + ((action.toX - action.fromX) * i) / steps,
              action.fromY + ((action.toY - action.fromY) * i) / steps,
            );
            await sleep(pause);
          }
        } finally {
          await this.button(false);
        }
        return;
      }
      case 'clipboard_write':
        await this.setClipboard(action.text);
        return;
      case 'focus_window':
        await this.focusWindow(action.appName, action.titleContains);
        return;
      case 'open_url':
        await this.openUrl(action.url, action.browser);
        return;
      case 'wait':
        await sleep(Math.min(5000, Math.max(0, action.ms)));
        return;
      default:
        return;
    }
  }

  dispose(): void {
    this.worker.dispose();
  }
}
