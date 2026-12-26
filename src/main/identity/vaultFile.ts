import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Wrapped } from './seal';

export interface VaultFile {
  v: 1;
  savedAt: number;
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
    return file.v === 1 && file.master && file.recovery && typeof file.contents === 'string' && file.items ? file : undefined;
  } catch {
    return undefined;
  }
}

/** The file on disk and the three before it. */
export class VaultFiles {
  readonly path: string;

  constructor(private dir: string, private now: () => number = Date.now) {
    this.path = path.join(dir, NAME);
  }

  private copy = (n: number): string => `${this.path}.${n}`;
  private get all(): string[] {
    return [this.path, ...Array.from({ length: COPIES }, (_, i) => this.copy(i + 1))];
  }

  get exists(): boolean {
    return this.all.some((f) => fs.existsSync(f));
  }

  private readOne(file: string): VaultFile | undefined {
    try {
      return decode(fs.readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  }

  /** Newest first; `current` is the file itself, not one of the copies. */
  readable(): Array<{ file: VaultFile; current: boolean }> {
    return this.all.flatMap((f) => {
      const file = this.readOne(f);
      return file ? [{ file, current: f === this.path }] : [];
    });
  }

  write(file: VaultFile): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const fresh = `${this.path}.new`;
    const fd = fs.openSync(fresh, 'w', 0o600);
    try {
      fs.writeSync(fd, encode(file));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (this.readOne(this.path)) {
      for (let n = COPIES; n > 1; n--) if (fs.existsSync(this.copy(n - 1))) fs.renameSync(this.copy(n - 1), this.copy(n));
      // Copied, not moved: there is a vault at every moment.
      fs.copyFileSync(this.path, this.copy(1));
    } else if (fs.existsSync(this.path)) {
      fs.renameSync(this.path, `${this.path}.damaged-${this.now()}`);
    }
    fs.renameSync(fresh, this.path);
  }

  /** The copies open with an earlier master password. */
  dropCopies(): void {
    for (const f of this.all.slice(1)) fs.rmSync(f, { force: true });
  }

  /** For starting again. Nothing is thrown away. */
  setAside(): void {
    const stamp = this.now();
    for (const f of this.all) if (fs.existsSync(f)) fs.renameSync(f, `${f}.old-${stamp}`);
  }
}
