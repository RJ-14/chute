import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Automation, MINUTE, minutesText, sameApp, SystemMoment, triggerText } from '../../shared/automation';
import { AutomationBook } from './book';

type Heard = Exclude<SystemMoment, 'online' | 'started'>;

export interface SignalSources {
  now(): number;
  /** Since the last key or movement. */
  idleSeconds(): number;
  /** Chute is working on something. */
  busy(): boolean;
  /** An app keeps the screen on; undefined when the system does not tell. */
  awake(): Promise<boolean | undefined>;
  apps(): Promise<string[]>;
  online(): boolean;
  on(event: Heard, fn: () => void): () => void;
  battery(fn: (percent: number) => void): () => void;
  /** This automation is at work right now. */
  working(id: string): boolean;
}

const HEARD: Heard[] = ['locked', 'unlocked', 'woken', 'plugged', 'unplugged'];
const APPS_MS = 5000;
const AWAKE_MS = 15_000;
const STILL_MS = 2000;
const AGAIN_MS = MINUTE;
const RENAME_MS = 1000;
/** A battery that hovers around the limit counts once. */
const REARM = 5;
const UNFINISHED = /(^[.~])|\.(crdownload|part|partial|tmp|download|opdownload)$/i;

interface Growing {
  size: number;
  since: number;
  /** It appeared while the automation was at work. */
  during?: 'renamed' | 'new';
}
interface Folder {
  watcher?: fs.FSWatcher;
  known: Set<string>;
  growing: Map<string, Growing>;
  retryAt: number;
  /** When a file last went away; the other half of a new name. */
  goneAt: number;
}

export const homePath = (folder: string): string => (/^~[\\/]/.test(folder) ? path.join(os.homedir(), folder.slice(2)) : folder);

/** Watches the computer for what automations wait for, and only for that. */
export class Signals {
  private stops: Array<() => void>;
  /** The latest thing that happened besides keys and movements. */
  private lastBusy = 0;
  private lastAwake = 0;
  private askedAwake = 0;
  private idleFired = new Map<string, number>();
  private lastApps = 0;
  /** Per automation: whether its app is open, and whether the last look said otherwise. */
  private appOpen = new Map<string, { open: boolean; doubt: boolean }>();
  private wasOnline?: boolean;
  private armed = new Map<string, boolean>();
  private folders = new Map<string, Folder>();
  private looking = false;

  constructor(private sources: SignalSources, private book: AutomationBook, private fire: (id: string, trigger: string) => void, private passed: (id: string, file: string) => void = () => {}) {
    this.stops = [
      ...HEARD.map((event) =>
        sources.on(event, () => {
          if (event === 'woken') this.lastBusy = sources.now();
          this.happened(event);
        }),
      ),
      sources.battery((percent) => this.power(percent)),
    ];
  }

  private waitingFor<K extends Automation['trigger']['kind']>(kind: K): Array<Automation & { trigger: Extract<Automation['trigger'], { kind: K }> }> {
    return this.book.list().filter((a) => a.state === 'on' && a.trigger.kind === kind) as never;
  }

  happened(event: SystemMoment): void {
    for (const a of this.waitingFor('system')) if (a.trigger.event === event) this.fire(a.id, told(a, this.sources.now()));
  }

  /** After every change to the list. */
  refresh(): void {
    const files = this.waitingFor('file');
    for (const [id, folder] of this.folders) {
      if (files.some((a) => a.id === id)) continue;
      folder.watcher?.close();
      this.folders.delete(id);
    }
    for (const a of files) if (!this.folders.has(a.id)) this.folders.set(a.id, this.open(a.id, homePath(a.trigger.folder)));
    const here = new Set(this.book.list().filter((a) => a.state === 'on').map((a) => a.id));
    for (const map of [this.idleFired, this.appOpen, this.armed]) for (const id of map.keys()) if (!here.has(id)) map.delete(id);
  }

  /** Once a second. */
  async look(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    try {
      const now = this.sources.now();
      if (this.sources.busy()) this.lastBusy = now;
      await this.quiet(now);
      await this.running(now);
      this.network();
      this.files(now);
    } finally {
      this.looking = false;
    }
  }

  private async quiet(now: number): Promise<void> {
    const idle = this.waitingFor('idle');
    if (idle.length === 0) return;
    const touched = Math.max(now - this.sources.idleSeconds() * 1000, this.lastBusy);
    if (now - touched >= AWAKE_MS && now - this.askedAwake >= AWAKE_MS && idle.some((a) => !a.trigger.evenIfAwake)) {
      this.askedAwake = now;
      if (await this.sources.awake().catch(() => undefined)) this.lastAwake = now;
    }
    for (const a of idle) {
      const since = Math.max(touched, a.createdAt, a.trigger.evenIfAwake ? 0 : this.lastAwake);
      if (now - since < a.trigger.minutes * MINUTE || since <= (this.idleFired.get(a.id) ?? 0)) continue;
      this.idleFired.set(a.id, now);
      this.fire(a.id, `Nothing happened for ${minutesText(a.trigger.minutes)}`);
    }
  }

  private async running(now: number): Promise<void> {
    const waiting = this.waitingFor('app');
    if (waiting.length === 0 || now - this.lastApps < APPS_MS) return;
    this.lastApps = now;
    const apps = await this.sources.apps().catch(() => undefined);
    if (!apps) return;
    for (const a of waiting) {
      const open = apps.some((name) => sameApp(name, a.trigger.app));
      const known = this.appOpen.get(a.id);
      if (!known) this.appOpen.set(a.id, { open, doubt: false });
      else if (known.open === open) known.doubt = false;
      else if (!known.doubt) known.doubt = true;
      else {
        this.appOpen.set(a.id, { open, doubt: false });
        if (open === (a.trigger.event === 'opened')) this.fire(a.id, told(a, now));
      }
    }
  }

  private network(): void {
    const online = this.sources.online();
    if (online && this.wasOnline === false) this.happened('online');
    this.wasOnline = online;
  }

  private power(percent: number): void {
    for (const a of this.waitingFor('battery')) {
      const { below } = a.trigger;
      const armed = this.armed.get(a.id);
      if (percent >= below + REARM || (armed === undefined && percent >= below)) this.armed.set(a.id, true);
      else if (percent < below && armed) {
        this.armed.set(a.id, false);
        this.fire(a.id, `The battery is at ${percent}%`);
      } else if (armed === undefined) this.armed.set(a.id, false);
    }
  }

  private open(id: string, dir: string): Folder {
    const folder: Folder = { known: new Set(), growing: new Map(), retryAt: 0, goneAt: 0 };
    try {
      folder.known = new Set(fs.readdirSync(dir));
      folder.watcher = fs.watch(dir, (_event, name) => {
        const file = name && String(name);
        if (!file || UNFINISHED.test(file)) return;
        const here = fs.existsSync(path.join(dir, file));
        if (folder.known.has(file)) {
          if (here) return;
          // Removed: the next one with this name is new.
          folder.known.delete(file);
          folder.goneAt = Date.now();
        } else if (here && !folder.growing.has(file)) {
          const during = !this.sources.working(id) ? undefined : Date.now() - folder.goneAt < RENAME_MS ? 'renamed' : 'new';
          folder.growing.set(file, { size: -1, since: this.sources.now(), during });
        }
      });
      folder.watcher.on('error', () => {
        folder.watcher?.close();
        folder.watcher = undefined;
      });
    } catch {
      // An unplugged disk may come back.
    }
    if (!folder.watcher) folder.retryAt = this.sources.now() + AGAIN_MS;
    return folder;
  }

  private files(now: number): void {
    for (const a of this.waitingFor('file')) {
      const dir = homePath(a.trigger.folder);
      const folder = this.folders.get(a.id);
      if (!folder) continue;
      if (!folder.watcher) {
        if (now >= folder.retryAt) this.folders.set(a.id, this.open(a.id, dir));
        continue;
      }
      for (const [name, growing] of [...folder.growing]) {
        const file = path.join(dir, name);
        let size: number;
        try {
          const stat = fs.statSync(file);
          size = stat.isFile() ? stat.size : NaN;
        } catch {
          size = NaN;
        }
        // Gone again, or a folder.
        if (Number.isNaN(size)) {
          folder.growing.delete(name);
          continue;
        }
        if (size !== growing.size) {
          folder.growing.set(name, { ...growing, size, since: now });
          continue;
        }
        if (now - growing.since < STILL_MS) continue;
        folder.growing.delete(name);
        folder.known.add(name);
        const wanted = a.trigger.contains?.toLowerCase();
        if (wanted && !name.toLowerCase().includes(wanted)) continue;
        // What appears while it works is most likely its own doing, and would start it again and again.
        if (growing.during) {
          if (growing.during === 'new') this.passed(a.id, name);
          continue;
        }
        this.fire(a.id, `${file} arrived`);
      }
    }
  }

  stop(): void {
    for (const stop of this.stops) stop();
    for (const folder of this.folders.values()) folder.watcher?.close();
    this.folders.clear();
  }
}

/** "The computer is unlocked": the trigger as something that has happened. */
function told(a: Automation, now: number): string {
  const said = triggerText(a.trigger, true, new Date(now)).replace(/^When /, '');
  return said[0].toUpperCase() + said.slice(1);
}
