import { Device, ExtensionEvent, ExtensionInfo } from '../../shared/extensions';
import { SessionStreamEvent } from '../../shared/types';
import { ExtensionGate, GateDeps } from './gate';
import { LoadedExtension } from './loader';

/** The windows of an extension. */
export interface ExtensionHostLike {
  start(): void;
  stop(): void;
  openSettings(): void;
  send(event: ExtensionEvent): void;
}

export interface SessionBarLike {
  /** Resolves when the bar can really be seen. */
  show(device: string): Promise<void>;
  hide(): void;
  ask(device: string, pictures: [string, string, string]): Promise<boolean>;
  /** Takes the question away; the answer is no. */
  cancelAsk(): void;
  onDisconnect: () => void;
}

export interface ServiceDeps {
  load(): LoadedExtension | undefined;
  /** `died`: the window crashed or could not be opened. */
  createHost(ext: LoadedExtension, gate: ExtensionGate, died: () => void): ExtensionHostLike;
  bar: SessionBarLike;
  settings: { on(): boolean; setOn(on: boolean): void; devices(): Device[]; saveDevices(devices: Device[]): void };
  changed(): void;
  gate: Omit<GateDeps, 'links' | 'askDevice' | 'cancelAsk' | 'devices' | 'saveDevices'>;
}

const AGAIN_MS = 2000;
const MAX_AGAIN = 3;
const WITHIN_MS = 10 * 60_000;

/** Finds the one extension, and turns it on and off. Without one, nothing here does anything. */
export class ExtensionService {
  gate?: ExtensionGate;
  private ext?: LoadedExtension;
  private host?: ExtensionHostLike;
  private problem?: string;
  private again?: NodeJS.Timeout;
  private died: number[] = [];
  private session: string | null = null;

  constructor(private readonly deps: ServiceDeps) {}

  begin(): void {
    const { deps } = this;
    try {
      this.ext = deps.load();
    } catch (err) {
      console.error('[chute] Extension:', err instanceof Error ? err.message : err);
      this.problem = 'This extension was changed or is not from the makers of this app, so Chute did not start it.';
      return;
    }
    if (!this.ext) return;
    const gate = (this.gate = new ExtensionGate({
      ...deps.gate,
      links: this.ext.manifest.links,
      askDevice: (name, pictures) => deps.bar.ask(name, pictures),
      cancelAsk: () => deps.bar.cancelAsk(),
      devices: () => deps.settings.devices(),
      saveDevices: (devices) => {
        deps.settings.saveDevices(devices);
        deps.changed();
      },
    }));
    gate.onEvent = (event) => this.host?.send(event);
    gate.onSession = async (device) => {
      this.session = device?.id ?? null;
      try {
        if (device) await deps.bar.show(device.name);
        else deps.bar.hide();
      } finally {
        deps.changed();
      }
    };
    gate.onUnconfirmed = () => {
      console.error('[chute] The extension did not stop the picture in time, so it was closed.');
      this.crashed();
    };
    deps.bar.onDisconnect = () => this.disconnect();
    if (deps.settings.on()) this.open();
  }

  /** Null without an extension. */
  state(): ExtensionInfo | null {
    if (!this.ext) return this.problem ? { name: 'Extension', version: '', on: false, settingsPage: false, devices: [], session: null, problem: this.problem } : null;
    const { name, version, settingsPage } = this.ext.manifest;
    return { name, version, on: this.deps.settings.on(), settingsPage: Boolean(settingsPage), devices: this.deps.settings.devices(), session: this.session, ...(this.problem && { problem: this.problem }) };
  }

  setOn(on: boolean): void {
    if (!this.ext) return;
    this.problem = undefined;
    this.died = [];
    this.turn(on);
  }

  private turn(on: boolean): void {
    this.deps.settings.setOn(on);
    if (on) this.open();
    else this.close();
    this.deps.changed();
  }

  private open(): void {
    if (this.host || !this.ext || !this.gate) return;
    const host: ExtensionHostLike = this.deps.createHost(this.ext, this.gate, () => {
      if (this.host === host) this.crashed();
    });
    this.host = host;
    host.start();
  }

  private close(): void {
    clearTimeout(this.again);
    this.gate?.end('off');
    this.host?.stop();
    this.gone();
  }

  /** Without a window there is no picture either. */
  private gone(): void {
    this.host = undefined;
    void this.gate?.ask({ do: 'paused' });
  }

  private crashed(): void {
    this.gate?.end('off');
    this.host?.stop();
    this.gone();
    const now = Date.now();
    this.died = [...this.died.filter((at) => now - at < WITHIN_MS), now];
    if (this.died.length > MAX_AGAIN) {
      this.problem = 'This extension stopped several times, so Chute turned it off.';
      this.turn(false);
      return;
    }
    clearTimeout(this.again);
    this.again = setTimeout(() => {
      if (this.deps.settings.on()) this.open();
    }, AGAIN_MS);
  }

  disconnect(): void {
    this.gate?.end('user');
  }

  removeDevice(id: string): void {
    if (this.gate) this.gate.remove(id);
    else this.deps.settings.saveDevices(this.deps.settings.devices().filter((d) => d.id !== id));
    this.deps.changed();
  }

  openSettings(): void {
    this.host?.openSettings();
  }

  block(why: 'vault' | 'locked', on: boolean): void {
    this.gate?.block(why, on);
  }

  heard(event: SessionStreamEvent): void {
    this.gate?.heard(event);
  }

  screensChanged(): void {
    this.gate?.screensChanged();
  }

  /** Chute quits. A promise when a button is still held: Chute has to wait until it is let go. */
  stop(): Promise<void> | undefined {
    const held = this.gate?.holding;
    this.close();
    return held ? this.gate!.settled() : undefined;
  }
}
