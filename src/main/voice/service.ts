import fs from 'node:fs';
import { chuteVoice, Examined, KnownVoice, Sample, SITUATIONS, troubleWith, Update, VoiceHeard, VoiceReply, VoiceRequest, VoiceState } from '../../shared/voice';
import { getModels, hasModels, modelId, MODELS, SEPARATOR } from './model';
import { keep, mayLearn, Moment, voiceOf, yardstick } from './learning';
import { alike, meanPrint } from './prints';
import type { FromVoices, ToVoices } from './process';
import type { Profile, Profiles } from './profiles';
import { VOICE_SAMPLE } from './separate';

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
/** Asked "was that you?", people have eight seconds; a moment more for the way here. */
const HELD_MS = 10_000;
const isSound = (s: unknown): s is Float32Array => s instanceof Float32Array && s.length > 0 && s.length <= LONGEST;

/** Recognizing voices, from one switch: while that is off there is no process, no model in memory and no download. */
export class VoiceService {
  private process?: Voices;
  private waiting = new Map<number, (m: Extract<FromVoices, { is: 'done' }>) => void>();
  private count = 0;
  private turns = new Set<string>();
  private idle?: NodeJS.Timeout;
  private usedAt = 0;
  private getting?: { what: 'model' | 'separator'; abort: AbortController; done: Promise<void>; percent: number };
  /** Three seconds of each voice. Only while separating is on. */
  private samples = new Map<string, Float32Array>();
  private cannot = false;
  private problem?: string;
  private profiles = new Map<string, Profile>();
  private learned = new Map<string, Moment[]>();
  /** What may be learned from once somebody says that it was them. */
  private held = new Map<string, { member: string; examined: Promise<Examined | undefined>; profile: Profile }>();
  private own = new Map<string, Float32Array>();
  private keeps = false;

  constructor(
    private host: {
      fork: () => Voices;
      dir: string;
      profiles: Profiles;
      on: () => boolean;
      learns: () => boolean;
      separates: () => boolean;
      /** Whether the native part is there for this computer. */
      canSeparate: boolean;
      isMember: (id: string) => boolean;
      changed: (state: VoiceState) => void;
      heard: (h: VoiceHeard) => void;
      fetch: typeof fetch;
      models?: typeof MODELS;
      separator?: typeof SEPARATOR;
    },
  ) {}

  /** Reads what there is. With recognition off nothing is opened, also not the key: then the system asks the user nothing. */
  async begin(): Promise<void> {
    this.keeps = await this.host.profiles.canKeep();
    await this.read();
    this.changed();
  }

  state(): VoiceState {
    const known = (id: string): KnownVoice => {
      const p = this.profiles.get(id);
      return p ? { seconds: p.seconds, madeAt: p.madeAt, learned: this.learned.get(id)?.length ?? 0, samples: p.extra.map((e) => e.about) } : { seconds: 0, madeAt: 0 };
    };
    const profiles = Object.fromEntries(this.host.profiles.who().filter((id) => this.host.isMember(id)).map((id) => [id, known(id)]));
    return {
      on: this.host.on(), canKeep: this.keeps, model: this.getting?.what === 'model' ? 'getting' : hasModels(this.host.dir, this.host.models) ? 'ready' : 'none',
      separator: !this.host.canSeparate || this.cannot ? 'cannot' : this.getting?.what === 'separator' ? 'getting' : this.hasSeparator ? 'ready' : 'none',
      ...(this.getting && { percent: this.getting.percent }), ...(this.problem && { problem: this.problem }), profiles,
    };
  }

  /** The switch was used. */
  async switched(): Promise<void> {
    if (!this.host.on()) {
      this.getting?.abort.abort();
      this.clear();
      this.own.clear();
      this.end();
    }
    this.problem = undefined;
    // The process has it in memory or not from its start on.
    if (this.process && this.withSeparator !== this.separating) this.end();
    if (!this.separating) this.samples.clear();
    await this.read();
    this.changed();
    // The model is gone, for example because everything was removed.
    if (this.host.on() && this.host.profiles.who().length > 0 && !hasModels(this.host.dir, this.host.models)) void this.get().catch(() => undefined);
  }

  private withSeparator = false;
  private get hasSeparator(): boolean {
    return hasModels(this.host.dir, this.host.separator ?? SEPARATOR);
  }
  private get separating(): boolean {
    return this.host.on() && this.host.separates() && this.host.canSeparate && !this.cannot && this.hasSeparator;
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
    this.learned.delete(member);
    this.samples.delete(member);
    this.tell();
    this.changed();
  }

  stop(): void {
    this.getting?.abort.abort();
    this.end();
  }

  /* ------------------------------------------------------------ what the page asks */

  private async answer(r: VoiceRequest): Promise<{ state?: VoiceState; update?: Update; trouble?: ReturnType<typeof troubleWith>; sound?: Float32Array }> {
    switch (r.do) {
      case 'state':
        return { state: this.state() };
      case 'getModel':
        await this.get();
        return { state: this.state() };
      case 'getSeparator':
        if (!this.host.canSeparate) throw new Error('This does not run on this computer.');
        await this.get('separator');
        await this.switched();
        return { state: this.state() };
      case 'examine': {
        const read = r.adding === undefined ? undefined : this.yardstick(await this.known(r.adding));
        const bare = await this.examine(r.sample.bare);
        const early = troubleWith(bare, 1, read !== undefined);
        if (early) return { trouble: early };
        const standard = await this.examine(r.sample.standard);
        if (read) return { trouble: troubleWith(bare, alike(standard.print, read), true) };
        if (r.earlier.length === 0) return { trouble: undefined };
        // The last few are enough to hear that it is the same person.
        const rest = await Promise.all(r.earlier.slice(-2).map((s) => this.examine(s.standard)));
        return { trouble: troubleWith(bare, alike(standard.print, meanPrint(rest.map((e) => e.print)))) };
      }
      case 'save':
        await this.save(r.member, r.samples);
        return { state: this.state() };
      case 'addSample':
        await this.addSample(r.member, r.about, r.samples);
        return { state: this.state() };
      case 'forget':
        this.forget(r.member);
        return { state: this.state() };
      case 'forgetLearned':
        this.host.profiles.forgetLearned(r.member);
        this.learned.delete(r.member);
        this.held.clear();
        this.tell();
        this.changed();
        return { state: this.state() };
      case 'learn':
        await this.learn(r.turn, r.member, r.later);
        return {};
      case 'agreed': {
        const held = this.held.get(r.turn);
        this.held.delete(r.turn);
        const examined = await held?.examined;
        if (held && examined) await this.teach(held.member, held.profile, examined, true);
        return {};
      }
      case 'removeAll':
        for (const id of this.host.profiles.who()) this.host.profiles.remove(id);
        this.clear();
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
      case 'separate':
        if (!this.turns.has(r.turn) || !this.withSeparator || !this.samples.has(r.member)) throw new Error('This voice cannot be taken out.');
        this.process?.postMessage({ do: 'separate', turn: r.turn, member: r.member, from: r.from });
        return {};
      case 'finishSeparated':
      case 'separated': {
        if (!this.turns.has(r.turn)) throw new Error('That turn is over.');
        const { update, sound } = await this.request({ ...r, id: 0 });
        return { update, sound };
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

  private clear(): void {
    this.profiles.clear();
    this.learned.clear();
    this.held.clear();
    this.samples.clear();
  }

  private async known(member: string): Promise<Profile> {
    await this.read(true);
    const profile = this.host.isMember(member) ? this.profiles.get(member) : undefined;
    if (!profile) throw new Error(this.problem ?? 'Chute does not know this voice.');
    return profile;
  }
  private yardstick(p: Profile): Float32Array {
    return yardstick(p.prints, p.extra.map((e) => e.prints));
  }
  private voice(id: string): Float32Array {
    const p = this.profiles.get(id)!;
    return voiceOf(p.prints, p.extra.map((e) => e.prints), this.learned.get(id));
  }

  /** The sound of a turn is only in the other process; what comes back are numbers. */
  private async learn(turn: string, member: string, later = false): Promise<void> {
    const profile = this.profiles.get(member);
    if (!this.host.on() || !this.host.learns() || !profile || !this.turns.has(turn)) return;
    const examined = this.request({ do: 'whole', turn, id: 0 }).then((done) => done.examined, () => undefined);
    if (later) {
      this.held.set(turn, { member, examined, profile });
      setTimeout(() => this.held.delete(turn), HELD_MS).unref?.();
      return;
    }
    const e = await examined;
    if (e) await this.teach(member, profile, e, false);
  }

  private async teach(member: string, profile: Profile, examined: Examined, byHand: boolean): Promise<void> {
    // Switched off, removed or read again in the meantime.
    if (!this.host.on() || !this.host.learns() || !this.host.isMember(member) || this.profiles.get(member)?.madeAt !== profile.madeAt) return;
    const others = [...[...this.profiles.keys()].filter((id) => id !== member).map((id) => this.voice(id)), ...[...this.own.values()].filter((p) => p.length > 0)];
    if (!mayLearn(examined, { yardstick: this.yardstick(profile), others, byHand })) return;
    const next = keep(this.learned.get(member) ?? [], { print: examined.print, at: Date.now() });
    this.learned.set(member, next);
    await this.host.profiles.saveLearned(member, profile.madeAt, next);
    const now = this.profiles.get(member);
    // Only then: when it was merely switched off, what was learned stays.
    if (!this.host.isMember(member) || (now && now.madeAt !== profile.madeAt)) return this.host.profiles.forgetLearned(member);
    this.tell();
    this.changed();
  }

  private async prints(samples: Sample[]): Promise<{ prints: Float32Array[]; ms: number }> {
    const prints: Float32Array[] = [];
    let ms = 0;
    for (const s of samples) {
      const [bare, standard] = [await this.examine(s.bare), await this.examine(s.standard)];
      ms += bare.spoken;
      prints.push(...[bare, standard].flatMap((e) => (e.print.length > 0 ? [e.print] : [])));
    }
    if (prints.length === 0) throw new Error('Chute heard nobody in this.');
    return { prints, ms };
  }

  private async addSample(member: string, about: string, samples: Sample[]): Promise<void> {
    if (!SITUATIONS.some((s) => s.id === about) || samples.length === 0 || samples.length > SAMPLES) throw new Error('Read the sentences first.');
    const profile = await this.known(member);
    const { prints } = await this.prints(samples);
    if (this.profiles.get(member) !== profile) throw new Error('This voice was changed in the meantime.');
    this.profiles.set(member, await this.host.profiles.add(member, about, prints, samples));
    if (!this.host.isMember(member)) return this.forget(member);
    this.tell();
    this.changed();
  }

  private async save(member: string, samples: Sample[]): Promise<void> {
    if (!this.host.isMember(member)) throw new Error('This person is no longer there.');
    if (samples.length === 0 || samples.length > SAMPLES) throw new Error('Read the sentences first.');
    const { prints, ms } = await this.prints(samples);
    const profile: Profile = { model: modelId(this.host.models), madeAt: Date.now(), seconds: Math.round(ms / 1000), prints, extra: [] };
    await this.host.profiles.save(member, profile, samples);
    // Removed in the meantime.
    if (!this.host.isMember(member)) return this.forget(member);
    this.profiles.set(member, profile);
    this.learned.delete(member);
    this.samples.delete(member);
    this.problem = undefined;
    await this.read();
    this.tell();
    this.changed();
  }

  /** The profiles, from disk. Only when they are needed. */
  private async read(needed = this.host.on()): Promise<void> {
    if (!needed) return;
    for (const id of this.host.profiles.who()) {
      if (!this.host.isMember(id)) continue;
      try {
        if (!this.profiles.has(id)) {
          const p = await this.host.profiles.load(id);
          if (p.model !== modelId(this.host.models)) continue;
          const learned = await this.host.profiles.learned(id, p.madeAt);
          this.profiles.set(id, p);
          this.learned.set(id, learned);
        }
        if (!this.separating || this.samples.has(id)) continue;
        const sample = await this.host.profiles.sample(id, VOICE_SAMPLE);
        if (sample && this.profiles.has(id)) this.samples.set(id, sample);
      } catch {
        this.problem = 'Chute cannot open the voice profiles now. Your system keeps the key of them.';
      }
    }
    this.tell();
  }

  /* ------------------------------------------------------------ the model */

  private get(what: 'model' | 'separator' = 'model'): Promise<void> {
    const files = what === 'model' ? this.host.models : (this.host.separator ?? SEPARATOR);
    if (hasModels(this.host.dir, files)) return Promise.resolve();
    // One at a time.
    if (this.getting) return this.getting.what === what ? this.getting.done : this.getting.done.catch(() => undefined).then(() => this.get(what));
    const abort = new AbortController();
    const getting = { what, abort, percent: 0, done: Promise.resolve() };
    this.getting = getting;
    this.problem = undefined;
    this.changed();
    getting.done = getModels(this.host.dir, this.host.fetch, (percent) => {
      if (percent === getting.percent) return;
      getting.percent = percent;
      this.changed();
    }, abort.signal, files).catch((err: unknown) => {
      if (!abort.signal.aborted) this.problem = `Chute could not get the part that ${what === 'model' ? 'recognizes' : 'separates'} voices. ${err instanceof Error ? err.message : ''}`.trim();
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
    this.withSeparator = this.separating;
    process.postMessage({ do: 'load', dir: this.host.dir, ...(this.withSeparator && { separator: true }) });
    this.tell();
  }

  /** Whom it can recognize. */
  private tell(): void {
    this.process?.postMessage({ do: 'voices', voices: { ...Object.fromEntries([...this.profiles.keys()].map((id) => [id, this.voice(id)])), ...Object.fromEntries([...this.own].filter(([, p]) => p.length > 0)) }, ...(this.withSeparator && { samples: Object.fromEntries(this.samples) }) });
  }

  private take(m: FromVoices): void {
    if (m.is === 'heard' && this.turns.has(m.turn)) this.host.heard({ turn: m.turn, update: m.update });
    if (m.is === 'separated' && this.turns.has(m.turn)) this.host.heard({ turn: m.turn, separated: m.update });
    if (m.is === 'notSeparated' && this.turns.has(m.turn)) this.host.heard({ turn: m.turn, separated: null });
    if (m.is === 'cannotSeparate') {
      this.cannot = true;
      this.withSeparator = false;
      this.changed();
    }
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
