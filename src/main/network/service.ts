import crypto from 'node:crypto';
import { callIt, devicesFor, deviceTarget, KIND_NAMES, NetworkDevice, NetworkRequest, NetworkState, Service } from '../../shared/network';
import { LocalStore } from '../db/store';
import { bareHost, mayContact } from './addresses';
import { Finding } from './listen';
import { FromScanner, ToScanner } from './process';
import { kindOf, tidy } from './services';
import { networkId, Surroundings } from './system';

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
const SOON_MS = 30_000;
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

/** Only its address was ever known. */
const nameless = (d: NetworkDevice): boolean => !d.mac && d.id === short(`at ${d.address}`);

/**
 * Adds what was found to the list. The hardware address says whether it is the same device. A device keeps its id,
 * because the user's rules are about that id. `same`: two entries that turned out to be one device.
 */
export function addFindings(devices: NetworkDevice[], findings: Raw[], now: number, gateway?: string): { devices: NetworkDevice[]; fresh: NetworkDevice[]; same: Array<[gone: string, kept: string]> } {
  let all = devices.map((d) => ({ ...d }));
  const fresh: NetworkDevice[] = [];
  const same: Array<[string, string]> = [];
  for (const f of findings) {
    const there = all.find((x) => x.address === f.address);
    let d = f.mac ? all.find((x) => x.mac === f.mac || x.id === short(f.mac!)) : there;
    // First only the address was known, now the hardware too.
    if (f.mac && there && there !== d && nameless(there)) {
      if (d) {
        same.push([there.id, d.id]);
        all = all.filter((x) => x !== there);
      } else d = there;
    }
    if (!d) {
      if (all.length >= MOST_DEVICES) continue;
      d = { id: short(f.mac ?? `at ${f.address}`), name: '', kind: 'other', address: f.address, services: [], firstSeen: now, lastSeen: now };
      all.push(d);
      fresh.push(d);
    }
    // An address belongs to one device at a time.
    for (const x of all) if (x !== d && x.address === f.address) Object.assign(x, { address: '', services: x.services.map(({ url: _u, path: _p, ...s }) => s) });
    if (d.address !== f.address) d.services = d.services.map((s) => ({ ...s, ...(s.url && d!.address && { url: s.url.replace(d!.address, f.address) }), ...(s.path && d!.address && { path: s.path.replace(d!.address, f.address) }) }));
    d.address = f.address;
    if (f.mac) d.mac = f.mac;
    if (f.host) d.host = f.host;
    d.lastSeen = now;
    d.services = merged(d.services, f.services);
    const name = tidy(f.name);
    // A real name stays; an address or a bare kind is only a stopgap.
    if (name && (!d.name || d.name.length < 3)) d.name = name;
    if (f.address === gateway) d.kind = 'router';
    else if (f.kind && f.kind !== 'other' && (d.kind === 'other' || d.kind === 'web')) d.kind = f.kind;
    else if (d.kind === 'other' || d.kind === 'web') d.kind = kindOf(d.services);
  }
  return { devices: all, fresh, same };
}

/** What Chute knows of the networks the user let it look at. */
export class NetworkService {
  private scanner?: Scanner;
  private here?: Surroundings & { id?: string };
  private busy?: 'listening' | 'looking';
  private problem?: string;
  private findings: Finding[] = [];
  private timer?: NodeJS.Timeout;
  private again?: NodeJS.Timeout;
  private waiting: Array<() => void> = [];

  constructor(
    private host: {
      store: LocalStore;
      scanner: () => Scanner;
      changed: (state: NetworkState) => void;
      appeared: (devices: NetworkDevice[]) => void;
      /** Two entries were one device: what the user said about the first counts for the second. */
      same?: (gone: string, kept: string) => void;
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
    clearTimeout(this.again);
    this.here = undefined;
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

  /** The devices a link or path can lead to. Rules also count while looking around is off, or before the network is recognized. */
  at(host: string): Array<{ id: string; name: string }> {
    const h = bareHost(host);
    const { nets } = this.saved;
    const id = this.here?.id;
    const near = id ? (nets[id]?.devices ?? []) : Object.values(nets).flatMap((n) => n.devices);
    return near.filter((x) => x.address === h || [x.host, x.name, x.given].some((n) => n && bareHost(n).replace(/[\s_]+/g, '-') === h)).map((d) => ({ id: deviceTarget(d.id), name: callIt(d) || d.address || host }));
  }

  /** The devices this task is about, in words for a model. */
  forTask(prompt: string, mayUse: (d: NetworkDevice) => boolean): string[] {
    return devicesFor(prompt, this.devices().filter(mayUse)).map((d) => {
      const services = d.services.slice(0, 8).map((s) => [s.name, s.url ?? s.path ?? (s.port && `port ${s.port}`)].filter(Boolean).join(' at '));
      return `${callIt(d)} (${KIND_NAMES[d.kind].toLowerCase()}, ${d.address || 'not there now'})${services.length ? `: ${services.join('; ')}` : ''}`;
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
    const allowed = () => (this.here?.id && this.saved.nets[this.here.id]?.allowed ? this.here.id : undefined);
    const before = allowed();
    return this.work(before ? { do: 'listen', on: before } : { do: 'where' }, 'listening').then(() => {
      const now = allowed();
      // Another network than the last time, or the first time since the start, and one that is allowed.
      if (now && now !== before) return this.work({ do: 'listen', on: now }, 'listening');
      return undefined;
    });
  }

  async look(): Promise<void> {
    if (this.busy === 'looking') return;
    await this.work({ do: 'where' }, 'listening');
    const id = this.here?.id;
    if (!id || !this.saved.nets[id]?.allowed) return;
    await this.work({ do: 'look', on: id, known: this.devices().flatMap((d) => d.address || []) }, 'looking');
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
      this.findings = [];
      this.here = undefined;
      this.problem = 'Chute sees no home or office network. A VPN is left alone.';
      return;
    }
    const id = networkId(here);
    if (id !== this.here?.id) this.findings = [];
    clearTimeout(this.again);
    if (!id) {
      this.here = undefined;
      this.problem = 'Chute does not recognize this network yet.';
      // Right after joining, the system does not know the router yet.
      this.again = setTimeout(() => void this.listen(), SOON_MS);
      this.again.unref?.();
      return;
    }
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
      const address = mayContact(u.host, lan) ? u.host : kept.devices.find((d) => [d.host, d.name].some((n) => n && bareHost(n) === bareHost(u.host)))?.address;
      return address ? [{ address, services: [u.service] }] : [];
    });
    // Whatever the other process says, only this network counts.
    const raw = [...this.findings, ...known].filter((f) => mayContact(f.address, lan)).map((f): Raw => ({ ...f, mac: near[f.address] }));
    const now = this.host.now?.() ?? Date.now();
    const { devices, fresh, same } = addFindings(kept.devices, raw, now, lan.gateway);
    this.findings = [];
    for (const [gone, left] of same) this.host.same?.(deviceTarget(gone), deviceTarget(left));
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
    const named = devices.map((d) => ({ ...d, name: d.name || (d.address ? `${KIND_NAMES[d.kind]} at ${d.address}` : KIND_NAMES[d.kind]) }));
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
