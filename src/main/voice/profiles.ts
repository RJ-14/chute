import fs from 'node:fs';
import path from 'node:path';
import { newKey, open, seal } from '../identity/seal';
import type { SafeStorageLike } from '../security/vault';
import type { Sample } from '../../shared/voice';

export interface Profile {
  /** Which model made the prints: another one hears other things. */
  model: string;
  madeAt: number;
  seconds: number;
  prints: Float32Array[];
}
interface Kept extends Omit<Profile, 'prints'> {
  prints: string[];
  /** The sentences themselves, so that a better model does not mean reading them again. */
  sound: Array<{ bare: string; standard: string }>;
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
    const { sound: _sound, ...kept } = JSON.parse(open(await this.open(), fs.readFileSync(this.file(member), 'utf8'), member).toString('utf8')) as Kept;
    return { ...kept, prints: kept.prints.map(floats) };
  }

  async save(member: string, profile: Profile, samples: Sample[]): Promise<void> {
    if (!(await this.canKeep())) throw new Error('This system does not encrypt what programs keep, so Chute keeps no voice.');
    const kept: Kept = { ...profile, prints: profile.prints.map(text), sound: samples.map((s) => ({ bare: small(s.bare), standard: small(s.standard) })) };
    this.write(this.file(member), seal(await this.open(), JSON.stringify(kept), member));
  }

  remove(member: string): void {
    fs.rmSync(this.file(member), { force: true });
  }

  private file(member: string): string {
    if (!NAME.test(member)) throw new Error('Unknown person.');
    return path.join(this.dir, `${member}.voice`);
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
