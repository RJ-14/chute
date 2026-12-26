import fs from 'node:fs';
import path from 'node:path';
import { ExportDone, ExportFormat, ImportAnswer, ImportDone, ImportPreview } from '../../../shared/identity';
import { Say } from '../say';
import { ScryptParams } from '../seal';
import { Change, IdentityVault } from '../vault';
import { Compared, compare } from './compare';
import { Collected, NeedsPassword, read, write } from './index';

const LARGEST = 50 * 1024 * 1024;

/** Bringing logins in and taking them along. What was read waits here, in the vault's process, until the user has decided. */
export class Transfer {
  private file?: string;
  private found?: Collected & { list: Compared[] };
  private open = false;

  constructor(private vault: IdentityVault, private now: () => number, private params?: ScryptParams) {}

  read(file: string, password?: string): ImportPreview {
    this.vault.list();
    this.forget();
    this.file = file;
    if (fs.statSync(file).size > LARGEST) throw new Say('This file is too large. Chute reads files up to 50 MB.');
    const name = path.basename(file);
    try {
      const found = read(fs.readFileSync(file), password, this.params);
      // “Sign in here without asking” is something the user says in Chute, not something a file brings along.
      for (const i of [...found.items, ...found.archived]) i.sites = i.sites?.map(({ host }) => ({ host }));
      const list = compare(found.items, this.vault.all());
      this.found = { ...found, list };
      // A password of its own keeps a file closed to others; everything else can be read by anyone.
      this.open = password === undefined;
      const count = (is: Compared['is']) => list.filter((c) => c.is === is).length;
      return {
        name, format: found.format, experimental: found.format !== 'chute', fresh: count('new'), same: count('same'), archived: found.archived.length, passkeys: found.passkeys,
        skipped: found.skipped.slice(0, 200), skippedCount: found.skipped.length,
        different: list.flatMap((c, index) => (c.is === 'different' ? [{ index, title: c.item.title, username: c.item.username, fields: c.fields }] : [])),
      };
    } catch (err) {
      if (err instanceof NeedsPassword) return { name, needsPassword: true };
      throw err;
    }
  }

  /** The same file, with its password. */
  withPassword(password: string): ImportPreview {
    if (!this.file) throw new Say('Choose the file again.');
    return this.read(this.file, password);
  }

  apply(answers: Record<number, ImportAnswer>, archived: boolean): ImportDone {
    const { found } = this;
    if (!found) throw new Say('Choose the file again.');
    const add = archived ? compare(found.archived, this.vault.all()).filter((c) => c.is !== 'same').map((c) => c.item) : [];
    const changes: Change[] = [];
    found.list.forEach((c, i) => {
      if (c.is === 'new') add.push(c.item);
      // Another website for a login the user has replaces nothing.
      if (c.is === 'same' && c.mine && c.sites.length) changes.push({ id: c.mine.id, patch: {}, addSites: c.sites });
      if (c.is !== 'different') return;
      // Without an answer nothing of the user's changes.
      if (answers[i] === 'both') add.push(c.item);
      if (answers[i] === 'theirs') {
        const { password, code, notes } = c.item;
        const { fields } = c;
        changes.push({ id: c.mine.id, patch: { ...(fields.includes('password') && { password }), ...(fields.includes('one-time codes') && { code }), ...(fields.includes('note') && { notes }) }, addSites: c.sites });
      }
    });
    this.vault.merge(add, changes);
    const done = { added: add.length, changed: new Set(changes.map((c) => c.id)).size, canDelete: this.open };
    this.found = undefined;
    return done;
  }

  /** Only the file that was just brought in, and only when the user says so. */
  deleteFile(): void {
    if (!this.file || !this.open || this.found) throw new Say('There is no file to delete.');
    fs.rmSync(this.file);
    this.forget();
  }

  forget(): void {
    this.file = undefined;
    this.found = undefined;
    this.open = false;
  }

  write(file: string, format: ExportFormat, password?: string): ExportDone {
    const items = this.vault.all();
    const { text, count } = write(format, items, this.now(), password, this.params);
    try {
      // Never over something that is already there.
      fs.writeFileSync(file, text, { mode: 0o600, flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new Say('There already is a file with that name. Choose another name.');
      throw err;
    }
    return { name: path.basename(file), count };
  }
}
