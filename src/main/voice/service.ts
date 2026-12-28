import fs from 'node:fs';
import { chuteVoice, Examined, Sample, troubleWith, Update, VoiceHeard, VoiceReply, VoiceRequest, VoiceState } from '../../shared/voice';
import { getModels, hasModels, modelId, MODELS } from './model';
import { alike, meanPrint } from './pieces';
import type { FromVoices, ToVoices } from './process';
import type { Profile, Profiles } from './profiles';

/** The process with the models; see process.ts. */
export interface Voices {
  postMessage(m: ToVoices): void;
  on(event: 'message', fn: (m: FromVoices) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): unknown;
}

const UNUSED_MS = 10 * 60_000;
const SAMPLES = 12;
/** At 16 kHz: 20 seconds. */
const LONGEST = 320_000;
const isSound = (s: unknown): s is Float32Array => s instanceof Float32Array && s.length > 0 && s.length <= LONGEST;

/** Recognizing voices, from one switch: while that is off there is no process, no model in memory and no download. */
export class VoiceService {
  private process?: Voices;
  private waiting = new Map<number, (m: Extract<FromVoices, { is: 'done' }>) => void>();
  private count = 0;
  private turns = new Set<string>();
  private idle?: NodeJS.Timeout;
  private usedAt = 0;
  private getting?: { abort: AbortController; done: Promise<void>; percent: number };
  private problem?: string;
  private profiles = new Map<string, Profile>();
  private own = new Map<string, Float32Array>();
  private keeps = false;

  constructor(
    private host: {
      fork: () => Voices;
      dir: string;
      profiles: Profiles;
      on: () => boolean;
      isMember: (id: string) => boolean;
      changed: (state: VoiceState) => void;
      heard: (h: VoiceHeard) => void;
      fetch: typeof fetch;
      models?: typeof MODELS;
    },
  ) {}

  /** Reads what there is. With recognition off nothing is opened, also not the key: then the system asks the user nothing. */
  async begin(): Promise<void> {
    this.keeps = await this.host.profiles.canKeep();
    await this.read();
    this.changed();
  }

  state(): VoiceState {
    const profiles = Object.fromEntries(this.host.profiles.who().filter((id) => this.host.isMember(id)).map((id) => [id, { seconds: this.profiles.get(id)?.seconds ?? 0, madeAt: this.profiles.get(id)?.madeAt ?? 0 }]));
    return {
      on: this.host.on(), canKeep: this.keeps, model: this.getting ? 'getting' : hasModels(this.host.dir, this.host.models) ? 'ready' : 'none',
      ...(this.getting && { percent: this.getting.percent }), ...(this.problem && { problem: this.problem }), profiles,
    };
  }

  /** The switch was used. */
  async switched(): Promise<void> {
    if (!this.host.on()) {
      this.getting?.abort.abort();
      this.profiles.clear();
      this.own.clear();
      this.end();
    }
    this.problem = undefined;
    await this.read();
    this.changed();
    // The model is gone, for example because everything was removed.
    if (this.host.on() && this.host.profiles.who().length > 0 && !hasModels(this.host.dir, this.host.models)) void this.get().catch(() => undefined);
  }

  async ask(r: VoiceRequest): Promise<VoiceReply> {
    try {
      return { ok: true, ...(await this.answer(r)) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  hear(turn: string, samples: Float32Array): void {
    if (!this.turns.has(turn) || !isSound(samples)) return;
    this.usedAt = Date.now();
    this.process?.postMessage({ do: 'hear', turn, samples });
  }

  /** Somebody was removed, and their voice with them. */
  forget(member: string): void {
    this.host.profiles.remove(member);
    this.profiles.delete(member);
    this.tell();
    this.changed();
  }

  stop(): void {
    this.getting?.abort.abort();
    this.end();
  }

  /* ------------------------------------------------------------ what the page asks */

  private async answer(r: VoiceRequest): Promise<{ state?: VoiceState; update?: Update; trouble?: ReturnType<typeof troubleWith> }> {
    switch (r.do) {
      case 'state':
        return { state: this.state() };
      case 'getModel':
        await this.get();
        return { state: this.state() };
      case 'examine': {
        const bare = await this.examine(r.sample.bare);
        const early = troubleWith(bare);
        if (early) return { trouble: early };
        const standard = await this.examine(r.sample.standard);
        if (r.earlier.length === 0) return { trouble: undefined };
        // The last few are enough to hear that it is the same person.
        const rest = await Promise.all(r.earlier.slice(-2).map((s) => this.examine(s.standard)));
        return { trouble: troubleWith(bare, alike(standard.print, meanPrint(rest.map((e) => e.print)))) };
      }
      case 'save':
        await this.save(r.member, r.samples);
        return { state: this.state() };
      case 'forget':
        this.forget(r.member);
        return { state: this.state() };
      case 'removeAll':
        for (const id of this.host.profiles.who()) this.host.profiles.remove(id);
        this.profiles.clear();
        this.getting?.abort.abort();
        this.end();
        fs.rmSync(this.host.dir, { recursive: true, force: true });
        this.changed();
        return { state: this.state() };
      case 'open':
        if (!this.host.on() && !r.trying) throw new Error('Recognizing voices is off.');
        await this.read(r.trying);
        if (this.profiles.size === 0) throw new Error(this.problem ?? 'There is no voice to recognize.');
        this.start();
        this.turns.add(r.turn);
        this.process!.postMessage({ do: 'open', turn: r.turn });
        return {};
      case 'finish': {
        if (!this.turns.has(r.turn)) throw new Error('That turn is over.');
        const { update } = await this.request({ do: 'finish', turn: r.turn, id: 0 });
        return { update };
      }
      case 'close':
        this.turns.delete(r.turn);
        this.process?.postMessage({ do: 'close', turn: r.turn });
        this.rest();
        return {};
      case 'own': {
        const id = chuteVoice(r.voice);
        if (!this.host.on() || this.own.has(id) || this.profiles.size === 0 || !isSound(r.samples)) return {};
        this.own.set(id, new Float32Array(0));
        const { spoken, print } = await this.examine(r.samples);
        // A few words say too little; the next answer is another chance.
        if (spoken < 1500) this.own.delete(id);
        else this.own.set(id, print);
        this.tell();
        return {};
      }
    }
  }

  private async examine(samples: Float32Array): Promise<Examined> {
    if (!isSound(samples)) throw new Error('There was no sound.');
    this.start();
    const { examined } = await this.request({ do: 'examine', samples, id: 0 });
    return examined!;
  }

  private async save(member: string, samples: Sample[]): Promise<void> {
    if (!this.host.isMember(member)) throw new Error('This person is no longer there.');
    if (samples.length === 0 || samples.length > SAMPLES) throw new Error('Read the sentences first.');
    const prints: Float32Array[] = [];
    let ms = 0;
    for (const s of samples) {
      const [bare, standard] = [await this.examine(s.bare), await this.examine(s.standard)];
      ms += bare.spoken;
      prints.push(...[bare, standard].flatMap((e) => (e.print.length > 0 ? [e.print] : [])));
    }
    if (prints.length === 0) throw new Error('Chute heard nobody in this.');
    const profile: Profile = { model: modelId(this.host.models), madeAt: Date.now(), seconds: Math.round(ms / 1000), prints };
    await this.host.profiles.save(member, profile, samples);
    // Removed in the meantime.
    if (!this.host.isMember(member)) return this.forget(member);
    this.profiles.set(member, profile);
    this.problem = undefined;
    this.tell();
    this.changed();
  }

  /** The profiles, from disk. Only when they are needed. */
  private async read(needed = this.host.on()): Promise<void> {
    if (!needed) return;
    for (const id of this.host.profiles.who()) {
      if (this.profiles.has(id) || !this.host.isMember(id)) continue;
      try {
        const p = await this.host.profiles.load(id);
        if (p.model === modelId(this.host.models)) this.profiles.set(id, p);
      } catch {
        this.problem = 'Chute cannot open the voice profiles now. Your system keeps the key of them.';
      }
    }
    this.tell();
  }

  /* ------------------------------------------------------------ the model */

  private get(): Promise<void> {
    if (hasModels(this.host.dir, this.host.models)) return Promise.resolve();
    if (this.getting) return this.getting.done;
    const abort = new AbortController();
    const getting = { abort, percent: 0, done: Promise.resolve() };
    this.getting = getting;
    this.problem = undefined;
    this.changed();
    getting.done = getModels(this.host.dir, this.host.fetch, (percent) => {
      if (percent === getting.percent) return;
      getting.percent = percent;
      this.changed();
    }, abort.signal, this.host.models).catch((err: unknown) => {
      if (!abort.signal.aborted) this.problem = `Chute could not get the part that recognizes voices. ${err instanceof Error ? err.message : ''}`.trim();
      throw new Error(this.problem ?? 'Stopped.');
    }).finally(() => {
      this.getting = undefined;
      this.changed();
    });
    return getting.done;
  }

  /* ------------------------------------------------------------ the process */

  private start(): void {
    if (!hasModels(this.host.dir, this.host.models)) throw new Error('The part that recognizes voices is not there yet.');
    this.rest();
    if (this.process) return;
    const process = this.host.fork();
    this.process = process;
    process.on('message', (m) => this.process === process && this.take(m));
    process.on('exit', () => this.process === process && this.broke());
    process.postMessage({ do: 'load', dir: this.host.dir });
    this.tell();
  }

  /** Whom it can recognize. */
  private tell(): void {
    this.process?.postMessage({ do: 'voices', voices: { ...Object.fromEntries([...this.profiles].map(([id, p]) => [id, meanPrint(p.prints)])), ...Object.fromEntries([...this.own].filter(([, p]) => p.length > 0)) } });
  }

  private take(m: FromVoices): void {
    if (m.is === 'heard' && this.turns.has(m.turn)) this.host.heard({ turn: m.turn, update: m.update });
    if (m.is === 'broken' && this.turns.delete(m.turn)) this.host.heard({ turn: m.turn });
    if (m.is === 'done') {
      const done = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      done?.(m);
    }
    if (m.is === 'failed') {
      this.problem = 'The part that recognizes voices does not start.';
      this.end();
      this.changed();
    }
  }

  private request(m: Extract<ToVoices, { id: number }>): Promise<Extract<FromVoices, { is: 'done' }>> {
    const id = ++this.count;
    return new Promise((resolve, reject) => {
      if (!this.process) return reject(new Error('Recognizing voices stopped.'));
      this.waiting.set(id, (done) => (done.error ? reject(new Error(done.error)) : resolve(done)));
      this.process.postMessage({ ...m, id });
    });
  }

  private broke(): void {
    this.process = undefined;
    this.end();
  }

  /** Whoever waits for something hears that it will not come. */
  private end(): void {
    clearTimeout(this.idle);
    const { process } = this;
    this.process = undefined;
    process?.kill();
    const open = [...this.turns];
    this.turns.clear();
    for (const turn of open) this.host.heard({ turn });
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const fn of waiting) fn({ is: 'done', id: 0, error: 'Recognizing voices stopped.' });
  }

  /** Goes by the last sound: a page that was reloaded closes nothing. */
  private rest(ms = UNUSED_MS): void {
    clearTimeout(this.idle);
    if (ms === UNUSED_MS) this.usedAt = Date.now();
    this.idle = setTimeout(() => {
      const left = this.usedAt + UNUSED_MS - Date.now();
      if (left > 0) this.rest(left);
      else this.end();
    }, ms);
    this.idle.unref?.();
  }

  private changed(): void {
    this.host.changed(this.state());
  }
}
