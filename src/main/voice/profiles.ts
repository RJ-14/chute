import fs from 'node:fs';
import path from 'node:path';
import { newKey, open, seal } from '../identity/seal';
import type { SafeStorageLike } from '../security/vault';
import type { Sample } from '../../shared/voice';
import type { Moment } from './learning';

export interface Profile {
  /** Which model made the prints: another one hears other things. */
  model: string;
  madeAt: number;
  seconds: number;
  prints: Float32Array[];
  /** Samples of the same voice in other situations. */
  extra: Array<{ about: string; prints: Float32Array[] }>;
}
type Sound = Array<{ bare: string; standard: string }>;
interface Kept extends Omit<Profile, 'prints' | 'extra'> {
  prints: string[];
  /** The sentences themselves, so that a better model does not mean reading them again. */
  sound: Sound;
  extra?: Array<{ about: string; prints: string[]; sound: Sound }>;
}
/** `madeAt`: of the profile they were compared with. Of another one they say nothing. */
interface KeptMoments {
  madeAt: number;
  moments: Array<{ print: string; at: number }>;
}

const NAME = /^[a-z0-9-]{1,60}$/i;
const floats = (text: string): Float32Array => {
  const b = Buffer.from(text, 'base64');
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const text = (f: Float32Array): string => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64');
const small = (f: Float32Array): string => {
  const s = Int16Array.from(f, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767));
  return Buffer.from(s.buffer).toString('base64');
};

const large = (t: string): Float32Array => {
  const b = Buffer.from(t, 'base64');
  return Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32767);
};
const sounds = (s: Sample) => ({ bare: small(s.bare), standard: small(s.standard) });

/** Voice profiles on disk, one file for each person, with a key that the system keeps. Never without: a voice cannot be changed like a password. */
export class Profiles {
  private key?: Buffer;

  constructor(private dir: string, private system: SafeStorageLike & { plain?: () => boolean }) {}

  async canKeep(): Promise<boolean> {
    return !this.system.plain?.() && this.system.isAsyncEncryptionAvailable().catch(() => false);
  }

  /** Who has one, by the names of the files. */
  who(): string[] {
    try {
      return fs.readdirSync(this.dir).flatMap((f) => (f.endsWith('.voice') ? [f.slice(0, -6)] : []));
    } catch {
      return [];
    }
  }

  async load(member: string): Promise<Profile> {
    const { sound: _sound, extra = [], ...kept } = await this.read<Kept>(this.file(member), member);
    return { ...kept, prints: kept.prints.map(floats), extra: extra.map((e) => ({ about: e.about, prints: e.prints.map(floats) })) };
  }

  /** Three seconds of this voice for the separator: the loudest that was read aloud. */
  async sample(member: string, length: number): Promise<Float32Array | undefined> {
    const { sound } = await this.read<Kept>(this.file(member), member);
    let best: { loud: number; sound: Float32Array } | undefined;
    for (const s of sound) {
      const all = large(s.standard);
      const sums = new Float64Array(all.length + 1);
      all.forEach((x, i) => (sums[i + 1] = sums[i] + x * x));
      for (let i = 0; i + length <= all.length; i += 800) {
        const loud = sums[i + length] - sums[i];
        if (loud > (best?.loud ?? 0)) best = { loud, sound: all.slice(i, i + length) };
      }
    }
    if (!best) return undefined;
    // As loud as speech usually is.
    const level = Math.sqrt(best.loud / length);
    return best.sound.map((x) => (x * 0.056) / level);
  }

  /** The six sentences. What was there of this voice goes. */
  async save(member: string, profile: Profile, samples: Sample[]): Promise<void> {
    if (!(await this.canKeep())) throw new Error('This system does not encrypt what programs keep, so Chute keeps no voice.');
    const kept: Kept = { ...profile, prints: profile.prints.map(text), sound: samples.map(sounds), extra: [] };
    this.write(this.file(member), seal(await this.open(), JSON.stringify(kept), member));
    this.forgetLearned(member);
  }

  /** One more situation. The same one again takes its place. */
  async add(member: string, about: string, prints: Float32Array[], samples: Sample[]): Promise<Profile> {
    const kept = await this.read<Kept>(this.file(member), member);
    const extra = [...(kept.extra ?? []).filter((e) => e.about !== about), { about, prints: prints.map(text), sound: samples.map(sounds) }];
    this.write(this.file(member), seal(await this.open(), JSON.stringify({ ...kept, extra }), member));
    return this.load(member);
  }

  /** What was learned next to this profile. Damaged, or from before it was read again: nothing. */
  async learned(member: string, madeAt: number): Promise<Moment[]> {
    try {
      const kept = await this.read<KeptMoments>(this.file(member, 'learned'), `${member} learned`);
      return kept.madeAt === madeAt ? kept.moments.map((m) => ({ print: floats(m.print), at: m.at })) : [];
    } catch {
      return [];
    }
  }

  async saveLearned(member: string, madeAt: number, moments: Moment[]): Promise<void> {
    const kept: KeptMoments = { madeAt, moments: moments.map((m) => ({ print: text(m.print), at: m.at })) };
    this.write(this.file(member, 'learned'), seal(await this.open(), JSON.stringify(kept), `${member} learned`));
  }

  forgetLearned(member: string): void {
    fs.rmSync(this.file(member, 'learned'), { force: true });
  }

  remove(member: string): void {
    fs.rmSync(this.file(member), { force: true });
    this.forgetLearned(member);
  }

  private file(member: string, kind = 'voice'): string {
    if (!NAME.test(member)) throw new Error('Unknown person.');
    return path.join(this.dir, `${member}.${kind}`);
  }

  private async read<T>(file: string, bound: string): Promise<T> {
    return JSON.parse(open(await this.open(), fs.readFileSync(file, 'utf8'), bound).toString('utf8')) as T;
  }

  private async open(): Promise<Buffer> {
    if (this.key) return this.key;
    const file = path.join(this.dir, 'key');
    if (fs.existsSync(file)) {
      const { result } = await this.system.decryptStringAsync(fs.readFileSync(file));
      this.key = Buffer.from(result, 'base64');
    } else {
      // With files but without their key nothing can be read any more; a new key must not hide that.
      if (this.who().length > 0) throw new Error('The key of the voice profiles is gone.');
      const key = newKey();
      this.write(file, await this.system.encryptStringAsync(key.toString('base64')));
      this.key = key;
    }
    return this.key;
  }

  private write(file: string, data: string | Buffer): void {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${file}.new`, data, { mode: 0o600 });
    fs.renameSync(`${file}.new`, file);
  }
}
