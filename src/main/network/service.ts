import crypto from 'node:crypto';
import { callIt, devicesFor, deviceTarget, KIND_NAMES, NetworkDevice, NetworkRequest, NetworkState, Service } from '../../shared/network';
import { LocalStore } from '../db/store';
import { mayContact } from './addresses';
import { Finding } from './listen';
import { FromScanner, ToScanner } from './process';
import { kindOf, tidy } from './services';
import { Surroundings } from './system';

/** The process that does the talking; see process.ts. */
export interface Scanner {
  postMessage(m: ToScanner): void;
  on(event: 'message', fn: (m: FromScanner) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): unknown;
}

interface Kept {
  label: string;
  allowed?: boolean;
  devices: NetworkDevice[];
}
interface Saved {
  on: boolean;
  news: boolean;
  nets: Record<string, Kept>;
}
type Raw = Finding & { mac?: string };

const EVERY_MS = 10 * 60_000;
/** A device that has not been heard for this long is forgotten, unless the user gave it a name. */
const GONE_MS = 60 * 24 * 60 * 60_000;
const MOST_DEVICES = 300;
const short = (text: string): string => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);

const sameService = (a: Service, b: Service) => a.kind === b.kind && (a.port !== undefined && b.port !== undefined ? a.port === b.port : a.name === b.name);
/** The one that says more wins: "Shared folders" with a place, a page with its title. */
const merged = (old: Service[], fresh: Service[]): Service[] => {
  const out = [...old];
  for (const f of fresh) {
    const i = out.findIndex((o) => sameService(o, f));
    if (i < 0) out.push(f);
    else out[i] = { ...out[i], ...f, name: f.name.length >= out[i].name.length ? f.name : out[i].name };
  }
  return out.slice(0, 40);
};

/** Adds what was found to the list. The hardware address says whether it is the same device. */
export function addFindings(devices: NetworkDevice[], findings: Raw[], now: number, gateway?: string): { devices: NetworkDevice[]; fresh: NetworkDevice[] } {
  const all = devices.map((d) => ({ ...d }));
  const fresh: NetworkDevice[] = [];
  for (const f of findings) {
    const id = short(f.mac ?? `at ${f.address}`);
    let d = all.find((x) => x.id === id);
    // First only the address was known, now the hardware too.
    if (!d && f.mac) {
      d = all.find((x) => x.id === short(`at ${f.address}`));
      if (d) d.id = id;
    }
    if (!d) {
      if (all.length >= MOST_DEVICES) continue;
      d = { id, name: '', kind: 'other', address: f.address, services: [], firstSeen: now, lastSeen: now };
      all.push(d);
      fresh.push(d);
    }
    d.address = f.address;
    d.lastSeen = now;
    d.services = merged(d.services, f.services);
    const name = tidy(f.name);
    // A real name stays; an address or a bare kind is only a stopgap.
    if (name && (!d.name || d.name.length < 3)) d.name = name;
    if (f.address === gateway) d.kind = 'router';
    else if (f.kind && f.kind !== 'other' && (d.kind === 'other' || d.kind === 'web')) d.kind = f.kind;
    else if (d.kind === 'other' || d.kind === 'web') d.kind = kindOf(d.services);
  }
  return { devices: all, fresh };
}

/** What Chute knows of the networks the user let it look at. */
export class NetworkService {
  private scanner?: Scanner;
  private here?: Surroundings & { id?: string };
  private busy?: 'listening' | 'looking';
  private problem?: string;
  private findings: Finding[] = [];
  private timer?: NodeJS.Timeout;
  private waiting: Array<() => void> = [];

  constructor(
    private host: {
      store: LocalStore;
      scanner: () => Scanner;
      changed: (state: NetworkState) => void;
      appeared: (devices: NetworkDevice[]) => void;
      now?: () => number;
    },
  ) {}

  begin(): void {
    if (!this.saved.on) return;
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.listen(), EVERY_MS);
    this.timer.unref?.();
    void this.listen();
  }

  end(): void {
    clearInterval(this.timer);
    this.scanner?.kill();
    this.scanner = undefined;
    this.finished();
  }

  // -------------------------------------------------------------- for the settings

  async handle(r: NetworkRequest): Promise<NetworkState> {
    const { saved } = this;
    if (r.do === 'on') {
      this.write({ ...saved, on: r.on });
      if (r.on) this.begin();
      else this.end();
    }
    if (r.do === 'news') this.write({ ...saved, news: r.on });
    if (r.do === 'allow' && saved.nets[r.id]) {
      this.write({ ...saved, nets: { ...saved.nets, [r.id]: { ...saved.nets[r.id], allowed: r.yes } } });
      if (r.yes) void this.listen();
    }
    if (r.do === 'listen') void this.listen();
    if (r.do === 'look') void this.look();
    if (r.do === 'rename') this.changeDevices((ds) => ds.map((d) => (d.id === r.id ? { ...d, given: tidy(r.name) || undefined } : d)));
    if (r.do === 'forgetDevice') this.changeDevices((ds) => ds.filter((d) => d.id !== r.id));
    if (r.do === 'forgetNetwork') {
      const { [r.id]: _gone, ...nets } = this.saved.nets;
      // The answer goes too, so nothing is looked at there until the user is asked again.
      this.write({ ...this.saved, nets: r.id === this.here?.id ? { ...nets, [r.id]: { label: _gone?.label ?? '', devices: [] } } : nets });
    }
    return this.state();
  }

  state(): NetworkState {
    const { on, news, nets } = this.saved;
    const id = this.here?.id;
    const kept = id ? nets[id] : undefined;
    return {
      on, news, busy: this.busy, problem: on ? this.problem : undefined,
      ...(on && id && kept && { here: { id, label: kept.label, allowed: kept.allowed, isPublic: this.here!.isPublic, devices: this.sorted(kept.devices) } }),
      earlier: Object.entries(nets).filter(([k]) => k !== id || !on).map(([k, n]) => ({ id: k, label: n.label, devices: n.devices.length })),
    };
  }

  // -------------------------------------------------------------- for tasks

  /** The device a link or path leads to. */
  at(host: string): { id: string; name: string } | undefined {
    const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.(local|lan|home)$/, '');
    const d = this.devices().find((x) => x.address === h || [x.name, x.given].some((n) => n && n.toLowerCase().replace(/[\s_]+/g, '-') === h));
    return d && { id: deviceTarget(d.id), name: callIt(d) };
  }

  /** The devices this task is about, in words for a model. */
  forTask(prompt: string, mayUse: (d: NetworkDevice) => boolean): string[] {
    return devicesFor(prompt, this.devices().filter(mayUse)).map((d) => {
      const services = d.services.slice(0, 8).map((s) => [s.name, s.url ?? s.path ?? (s.port && `port ${s.port}`)].filter(Boolean).join(' at '));
      return `${callIt(d)} (${KIND_NAMES[d.kind].toLowerCase()}, ${d.address})${services.length ? `: ${services.join('; ')}` : ''}`;
    });
  }

  private devices(): NetworkDevice[] {
    const id = this.here?.id;
    const { on, nets } = this.saved;
    return on && id && nets[id]?.allowed ? nets[id].devices : [];
  }

  // -------------------------------------------------------------- looking around

  listen(): Promise<void> {
    // Where the user has not said yes, only the system is asked which network this is.
    const kept = this.here?.id ? this.saved.nets[this.here.id] : undefined;
    return this.work(kept?.allowed ? { do: 'listen' } : { do: 'where' }, 'listening').then(() => {
      const now = this.here?.id ? this.saved.nets[this.here.id] : undefined;
      // Another network than the last time, or the first time since the start, and one that is allowed.
      if (now?.allowed && !kept?.allowed) return this.work({ do: 'listen' }, 'listening');
      return undefined;
    });
  }

  async look(): Promise<void> {
    if (this.busy === 'looking') return;
    await this.work({ do: 'where' }, 'listening');
    const id = this.here?.id;
    if (!id || !this.saved.nets[id]?.allowed) return;
    await this.work({ do: 'look', known: this.devices().map((d) => d.address) }, 'looking');
  }

  private work(what: ToScanner, busy: 'listening' | 'looking'): Promise<void> {
    if (!this.saved.on || (this.busy === 'looking' && busy === 'listening')) return Promise.resolve();
    this.finished();
    this.findings = [];
    this.busy = busy;
    this.problem = undefined;
    this.changed();
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      try {
        this.talk().postMessage(what);
      } catch {
        this.problem = 'Looking around did not start.';
        this.finished();
      }
    });
  }

  private talk(): Scanner {
    if (this.scanner) return this.scanner;
    const s = this.host.scanner();
    this.scanner = s;
    s.on('message', (m) => this.scanner === s && this.hear(m));
    s.on('exit', () => {
      if (this.scanner !== s) return;
      this.scanner = undefined;
      if (this.busy) this.problem = 'Looking around stopped. Try again.';
      this.finished();
    });
    return s;
  }

  private hear(m: FromScanner): void {
    if (m.is === 'where') this.arrive(m.here);
    if (m.is === 'found') {
      this.findings.push(m.finding);
      if (this.busy === 'looking') this.keep();
    }
    if (m.is === 'done') {
      this.keep();
      if (m.error) this.problem = 'Looking around did not work this time.';
      this.finished();
    }
  }

  private arrive(here: Surroundings): void {
    const { lan } = here;
    if (!lan) {
      this.here = undefined;
      this.problem = 'Chute sees no home or office network. A VPN is left alone.';
      return;
    }
    // Recognized by its router: a name can be copied.
    const router = (lan.gateway && here.neighbours[lan.gateway]) || `${lan.gateway ?? lan.address}/${lan.bits}`;
    const id = short(`net ${router}`);
    this.here = { ...here, id };
    const { saved } = this;
    const old = saved.nets[id];
    const label = here.label || old?.label || 'Your network';
    if (!old || old.label !== label) this.write({ ...saved, nets: { ...saved.nets, [id]: { allowed: old?.allowed, devices: old?.devices ?? [], label } } });
  }

  private keep(): void {
    const id = this.here?.id;
    const lan = this.here?.lan;
    const kept = id ? this.saved.nets[id] : undefined;
    if (!id || !lan || !kept?.allowed) return;
    const near = this.here!.neighbours;
    const known = this.here!.inUse.flatMap((u): Finding[] => {
      const address = mayContact(u.host, lan) ? u.host : kept.devices.find((d) => d.name.toLowerCase() === u.host.toLowerCase())?.address;
      return address ? [{ address, services: [u.service] }] : [];
    });
    // Whatever the other process says, only this network counts.
    const raw = [...this.findings, ...known].filter((f) => mayContact(f.address, lan)).map((f): Raw => ({ ...f, mac: near[f.address] }));
    const now = this.host.now?.() ?? Date.now();
    const { devices, fresh } = addFindings(kept.devices, raw, now, lan.gateway);
    this.findings = [];
    this.write({ ...this.saved, nets: { ...this.saved.nets, [id]: { ...kept, devices: devices.filter((d) => d.given || now - d.lastSeen < GONE_MS) } } });
    if (kept.devices.length > 0 && fresh.length > 0 && this.saved.news) this.host.appeared(fresh);
    this.changed();
  }

  private finished(): void {
    this.busy = undefined;
    const waiting = this.waiting.splice(0);
    this.changed();
    for (const go of waiting) go();
  }

  private sorted(devices: NetworkDevice[]): NetworkDevice[] {
    const named = devices.map((d) => ({ ...d, name: d.name || `${KIND_NAMES[d.kind]} at ${d.address}` }));
    return named.sort((a, b) => Number(b.kind === 'router') - Number(a.kind === 'router') || Number(b.services.length > 0) - Number(a.services.length > 0) || callIt(a).localeCompare(callIt(b)));
  }

  private changeDevices(change: (devices: NetworkDevice[]) => NetworkDevice[]): void {
    const id = this.here?.id;
    const { saved } = this;
    if (!id || !saved.nets[id]) return;
    this.write({ ...saved, nets: { ...saved.nets, [id]: { ...saved.nets[id], devices: change(saved.nets[id].devices) } } });
  }

  private get saved(): Saved {
    return { on: false, news: false, nets: {}, ...this.host.store.getSettingValue<Partial<Saved>>('network', {}) };
  }

  private write(saved: Saved): void {
    this.host.store.setSettingValue('network', saved);
  }

  private changed(): void {
    this.host.changed(this.state());
  }
}
