import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Say } from './say';
import { Wrapped } from './seal';

export interface VaultFile {
  v: 1;
  savedAt: number;
  /** Changes with the master password: files of an earlier era open with an earlier one. */
  era: string;
  master: Wrapped;
  recovery: Wrapped;
  /** Which items there are, in which version; sealed. */
  contents: string;
  items: Record<string, string>;
}

const NAME = 'identities.vault';
const COPIES = 3;

const sumOf = (body: string): string => crypto.createHash('sha256').update(body).digest('hex');

/** Finds accidental damage before anyone is told that their password is wrong. Changes on purpose are found by the seals. */
export function encode(file: VaultFile): string {
  const body = JSON.stringify(file);
  return `${sumOf(body)}\n${body}`;
}

export function decode(text: string): VaultFile | undefined {
  const cut = text.indexOf('\n');
  const body = text.slice(cut + 1);
  if (cut < 0 || sumOf(body) !== text.slice(0, cut)) return undefined;
  try {
    const file = JSON.parse(body) as VaultFile;
    return file.v === 1 && file.era && file.master && file.recovery && typeof file.contents === 'string' && file.items ? file : undefined;
  } catch {
    return undefined;
  }
}

/** Virus scanners and cloud folders hold a file for a moment; that says nothing about what is in it. */
const PATIENCE = [20, 50, 100, 200, 300];
const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code;

function patiently<T>(work: () => T): T {
  for (const ms of PATIENCE) {
    try {
      return work();
    } catch (err) {
      if (codeOf(err) === 'ENOENT' || !codeOf(err)) throw err;
      pause(ms);
    }
  }
  return work();
}

/** The file on disk and the three before it. */
export class VaultFiles {
  readonly path: string;
  /** A copy of an earlier era could not be deleted yet. */
  private stale = false;

  constructor(private dir: string, private now: () => number = Date.now) {
    this.path = path.join(dir, NAME);
  }

  private copy = (n: number): string => `${this.path}.${n}`;
  private get copies(): string[] {
    return Array.from({ length: COPIES }, (_, i) => this.copy(i + 1));
  }

  get exists(): boolean {
    return [this.path, ...this.copies].some((f) => fs.existsSync(f));
  }

  /** undefined: there is no such file. Throws when it is there and cannot be read now. */
  private text(file: string): string | undefined {
    try {
      return patiently(() => fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return undefined;
      throw new Say('Another program is holding the file of the vault, so it is in use. Try again in a moment.');
    }
  }

  /** Whether all of it is damaged. A file that cannot be read now may well be whole. */
  get damaged(): boolean {
    return [this.path, ...this.copies].every((f) => {
      try {
        return !decode(fs.readFileSync(f, 'utf8'));
      } catch (err) {
        return codeOf(err) === 'ENOENT';
      }
    });
  }

  /** Newest first, and only as far as needed. An older one only comes after a newer one that is gone or damaged. */
  *readable(): Generator<{ file: VaultFile; current: boolean }> {
    for (const f of [this.path, ...this.copies]) {
      const file = decode(this.text(f) ?? '');
      if (file) yield { file, current: f === this.path };
    }
  }

  /** `rotate`: the version before this one becomes a copy. `aside`: the file there did not open, so it is kept apart. */
  write(file: VaultFile, { rotate = true, aside = false } = {}): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const before = this.text(this.path);
    const fresh = `${this.path}.new`;
    const fd = fs.openSync(fresh, 'w', 0o600);
    try {
      fs.writeFileSync(fd, encode(file));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // Copied, not moved: there is a vault at every moment.
    if (before !== undefined && (aside || !decode(before))) {
      fs.copyFileSync(this.path, `${this.path}.damaged-${this.now()}`);
    } else if (before !== undefined && rotate && before !== this.text(this.copy(1))) {
      // What is most likely to fail comes first, while every copy is still in its place.
      const next = `${this.path}.next`;
      patiently(() => fs.copyFileSync(this.path, next));
      for (let n = COPIES; n > 1; n--) if (fs.existsSync(this.copy(n - 1))) patiently(() => fs.renameSync(this.copy(n - 1), this.copy(n)));
      patiently(() => fs.renameSync(next, this.copy(1)));
    }
    patiently(() => fs.renameSync(fresh, this.path));
    if (this.stale) this.dropOthers(file.era);
  }

  /** The copies that open with an earlier master password. What cannot go now goes at the next save or unlock. */
  dropOthers(era: string): void {
    this.stale = false;
    for (const f of this.copies) {
      try {
        if (fs.existsSync(f) && decode(fs.readFileSync(f, 'utf8'))?.era !== era) fs.rmSync(f, { force: true });
      } catch {
        this.stale = true;
      }
    }
  }

  /** For starting again. Nothing is thrown away. */
  setAside(): void {
    const stamp = this.now();
    for (const f of [this.path, ...this.copies]) if (fs.existsSync(f)) patiently(() => fs.renameSync(f, `${f}.old-${stamp}`));
  }
}
