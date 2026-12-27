import crypto from 'node:crypto';
import { hostFrom, ItemInput, ItemView, OldPassword, Secrets, Site, VaultState } from '../../shared/identity';
import { Person, PERSON_KEYS, PersonInput } from '../../shared/person';
import { passwordProblem } from '../../shared/master';
import { readCode } from './codes';
import { newKey, newRecoveryCode, open, plainCode, SCRYPT, ScryptParams, seal, sound, unwrap, wrap } from './seal';
import type { Mailbox } from './mail';
import { Say } from './say';
import { VaultFile, VaultFiles } from './vaultFile';

export interface Item extends ItemInput {
  id: string;
  version: number;
  sites: Site[];
  history: OldPassword[];
  createdAt: number;
  changedAt: number;
}

const FREE_ATTEMPTS = 5;
const FIRST_WAIT = 30_000;
const LONGEST_WAIT = 15 * 60_000;
const HISTORY = 50;
const MADE = 10;
const MADE_FOR = 30 * 86_400_000;
const LOCKED = 'The vault is locked.';

const boundTo = (id: string, version: number): string => `${id}:${version}`;

/** A password Chute made that may not be in a login yet. */
export interface Made {
  id: string;
  password: string;
  at: number;
}

export interface Change {
  id: string;
  patch: Partial<ItemInput>;
  addSites?: Site[];
}

export const viewOf = (i: Item): ItemView => ({
  id: i.id, kind: i.kind, title: i.title, username: i.username, sites: i.sites, apps: i.apps ?? [], via: i.via,
  hasPassword: Boolean(i.password), hasCode: Boolean(i.code), hasNotes: Boolean(i.notes), ...(i.unconfirmed && { unconfirmed: true }), createdAt: i.createdAt, changedAt: i.changedAt,
});

/** Only what an item may hold, tidied. */
function clean(raw: Partial<ItemInput>): Partial<ItemInput> {
  const out: Partial<ItemInput> = {};
  const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
  if ('kind' in raw) out.kind = raw.kind === 'note' ? 'note' : 'login';
  if ('title' in raw) out.title = text(raw.title)?.trim();
  if ('username' in raw) out.username = text(raw.username)?.trim() || undefined;
  if ('password' in raw) out.password = text(raw.password);
  if ('code' in raw) out.code = text(raw.code)?.trim() || undefined;
  // Kept as written, so an export gives back what came in; but only when it works.
  if (out.code) readCode(out.code);
  if ('notes' in raw) out.notes = text(raw.notes);
  if ('unconfirmed' in raw) out.unconfirmed = raw.unconfirmed ? true : undefined;
  if ('via' in raw) out.via = raw.via && ['google', 'apple', 'microsoft'].includes(raw.via) ? raw.via : undefined;
  if ('sites' in raw) {
    const sites = (raw.sites ?? []).flatMap((s) => {
      const host = hostFrom(s.host);
      return host ? [{ host, ...(s.always ? { always: true } : {}) }] : [];
    });
    out.sites = sites.filter((s, i) => sites.findIndex((t) => t.host === s.host) === i);
  }
  if ('apps' in raw) out.apps = (raw.apps ?? []).filter((a) => a.publisher && a.id);
  return out;
}

/** What the sealed list in the file says: which items there are, in which version. */
export interface Contents {
  items: Array<[id: string, version: number]>;
  made: Made[];
  /** Not in files from before 0.8. */
  people?: Person[];
  mailboxes?: Mailbox[];
}

/** The logins, encrypted on disk. Lives in a process of its own; see process.ts. */
export class IdentityVault {
  private files: VaultFiles;
  private key?: Buffer;
  private file?: VaultFile;
  private items = new Map<string, Item>();
  /** Until it locks, so a removal can be taken back. */
  private removed = new Map<string, Item>();
  private made: Made[] = [];
  private persons: Person[] = [];
  private boxes: Mailbox[] = [];
  /** What a newer Chute kept here and this one does not know. */
  private unknown: Record<string, unknown> = {};
  private restoredFrom?: number;
  private wrong = 0;
  /** By `ticks`, which nobody can set. */
  private waitUntil = 0;

  /** `params` is there for tests: with the real ones each attempt takes a second. */
  constructor(dir: string, private now: () => number = Date.now, private params: ScryptParams = SCRYPT, private ticks: () => number = now === Date.now ? () => performance.now() : now) {
    this.files = new VaultFiles(dir, now);
  }

  get isOpen(): boolean {
    return this.key !== undefined;
  }

  state(): VaultState {
    if (this.key) return { status: 'open', count: this.items.size, restoredFrom: this.restoredFrom };
    if (!this.files.exists) return { status: 'none' };
    const left = this.waitUntil - this.ticks();
    return { status: this.files.damaged ? 'damaged' : 'locked', waitUntil: left > 0 ? this.now() + left : undefined };
  }

  /** Returns the recovery code, which is not kept anywhere. */
  create(master: string): string {
    if (this.files.exists) throw new Say('There already is a vault.');
    this.fit(master);
    const key = newKey();
    const code = newRecoveryCode();
    this.file = { v: 1, savedAt: 0, era: crypto.randomUUID(), ...this.wraps(key, master, code), contents: '', items: {} };
    this.key = key;
    this.items.clear();
    try {
      this.save();
    } catch (err) {
      this.lock();
      throw err;
    }
    return code;
  }

  unlock(secret: string): void {
    if (!this.files.exists) throw new Say('There is no vault yet.');
    let any = false;
    // Damage on purpose passes the checksum but not the seals; then an older copy may still be whole.
    let whole: Error | undefined;
    for (const { file, current } of this.files.readable()) {
      any = true;
      if (!sound(file.master, this.params) || !sound(file.recovery, this.params)) continue;
      const key = this.attempt(file, secret);
      try {
        ({ items: this.items, made: this.made, persons: this.persons, boxes: this.boxes, unknown: this.unknown } = this.read(file, key));
      } catch (err) {
        whole ??= err as Error;
        continue;
      }
      this.key = key;
      this.file = file;
      this.restoredFrom = current ? undefined : file.savedAt;
      if (current) this.files.dropOthers(file.era);
      return;
    }
    throw new Say(any ? 'The vault has been changed by something else and cannot be read.' : 'The vault cannot be read.', { cause: whole });
  }

  lock(): void {
    this.key?.fill(0);
    this.key = undefined;
    this.file = undefined;
    this.items = new Map();
    this.removed.clear();
    this.made = [];
    this.persons = [];
    this.boxes = [];
    this.unknown = {};
    this.restoredFrom = undefined;
  }

  /** Throws unless this opens the vault. Takes as long as unlocking does. */
  check(secret: string): void {
    this.attempt(this.opened().file, secret).fill(0);
  }

  /** Everything gets a new key: whoever has an old copy of the file has nothing. Returns a new recovery code. */
  setMaster(secret: string, next: string): string {
    const { file, key: old } = this.opened();
    this.fit(next);
    this.check(secret);
    const code = newRecoveryCode();
    const key = newKey();
    this.key = key;
    this.file = { ...file, era: crypto.randomUUID(), ...this.wraps(key, next, code), items: {} };
    try {
      this.save();
    } catch (err) {
      this.key = old;
      this.file = file;
      throw err;
    }
    old.fill(0);
    this.files.dropOthers(this.file.era);
    return code;
  }

  setAside(): void {
    this.lock();
    this.files.setAside();
    this.wrong = 0;
    this.waitUntil = 0;
  }

  list(): ItemView[] {
    this.opened();
    return [...this.items.values()].map(viewOf);
  }

  /** With the secrets, for inside this process only. */
  all(): Item[] {
    this.opened();
    return [...this.items.values()];
  }

  add(input: ItemInput): ItemView {
    return this.addAll([input])[0];
  }

  addAll(inputs: Array<ItemInput & { history?: OldPassword[] }>): ItemView[] {
    return this.merge(inputs, []);
  }

  /** Adds and changes in one save: all of it, or nothing. */
  merge(inputs: Array<ItemInput & { history?: OldPassword[] }>, changes: Change[]): ItemView[] {
    this.opened();
    const at = this.now();
    // Two changes to one login build on each other.
    const changed = new Map<string, Item>();
    for (const { id, patch, addSites } of changes) {
      const base = changed.get(id) ?? this.item(id);
      changed.set(id, this.changed(base, { ...patch, ...(addSites?.length && { sites: [...base.sites, ...addSites] }) }));
    }
    const added = inputs.map((raw): Item => {
      const given = clean({ sites: [], apps: [], ...raw });
      const title = given.title || given.sites?.[0]?.host || given.username;
      if (!title) throw new Say('Give it a name.');
      return { ...given, kind: given.kind ?? 'login', title, sites: given.sites!, id: crypto.randomUUID(), version: 1, history: (raw.history ?? []).slice(0, HISTORY), createdAt: at, changedAt: at };
    });
    this.commit((items) => [...changed.values(), ...added].forEach((i) => items.set(i.id, i)));
    return added.map(viewOf);
  }

  change(id: string, patch: Partial<ItemInput>): ItemView {
    const next = this.changed(this.item(id), patch);
    this.commit((items) => items.set(id, next));
    return viewOf(next);
  }

  /** Keeps a password that was just made. No copy is spent on it: making five would push out what the copies are for. */
  remember(password: string): void {
    this.opened();
    const before = this.made;
    this.made = [{ id: crypto.randomUUID(), password, at: this.now() }, ...this.lately()].slice(0, MADE);
    try {
      this.save({ rotate: false });
    } catch (err) {
      this.made = before;
      throw err;
    }
  }

  /** Made in the last month and in no login. */
  lately(): Made[] {
    this.opened();
    const used = new Set([...this.items.values()].flatMap((i) => [i.password, ...i.history.map((h) => h.password)]));
    return this.made.filter((m) => !used.has(m.password) && this.now() - m.at < MADE_FOR);
  }

  people(): Person[] {
    this.opened();
    return this.persons;
  }

  savePerson(raw: PersonInput, id?: string): Person {
    const word = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined);
    const person: Person = { id: id ?? crypto.randomUUID(), label: word(raw.label) ?? word(raw.given) ?? 'Personal' };
    for (const key of PERSON_KEYS) if (word(raw[key])) person[key] = word(raw[key]);
    if (person.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) throw new Say('That is not an email address.');
    if (person.birthday && (!/^\d{4}-\d\d-\d\d$/.test(person.birthday) || Number.isNaN(Date.parse(person.birthday)))) throw new Say('That is not a date.');
    if (id && !this.people().some((p) => p.id === id)) throw new Say('This identity no longer exists.');
    this.keepBeside({ persons: id ? this.people().map((p) => (p.id === id ? person : p)) : [...this.people(), person] });
    return person;
  }

  removePerson(id: string): void {
    this.keepBeside({ persons: this.people().filter((p) => p.id !== id) });
  }

  /** With their passwords, for inside this process only. */
  mailboxes(): Mailbox[] {
    this.opened();
    return this.boxes;
  }

  addMailbox(box: Omit<Mailbox, 'id'>): Mailbox {
    const made = { ...box, id: crypto.randomUUID() };
    this.keepBeside({ boxes: [...this.mailboxes().filter((b) => b.address.toLowerCase() !== box.address.toLowerCase()), made] });
    return made;
  }

  removeMailbox(id: string): void {
    this.keepBeside({ boxes: this.mailboxes().filter((b) => b.id !== id) });
  }

  /** Nothing changes in memory unless it is on disk. */
  private keepBeside(next: { persons?: Person[]; boxes?: Mailbox[] }): void {
    this.opened();
    const before = { persons: this.persons, boxes: this.boxes };
    Object.assign(this, next);
    try {
      this.save();
    } catch (err) {
      Object.assign(this, before);
      throw err;
    }
  }

  private changed(now: Item, patch: Partial<ItemInput>): Item {
    const given = clean(patch);
    delete given.kind;
    if ('title' in given && !given.title) throw new Say('Give it a name.');
    const replaced = 'password' in given && now.password && given.password !== now.password;
    const history = replaced ? [{ password: now.password!, until: this.now() }, ...now.history].slice(0, HISTORY) : now.history;
    return { ...now, ...given, title: given.title ?? now.title, sites: given.sites ?? now.sites, history, version: now.version + 1, changedAt: this.now() };
  }

  remove(id: string): void {
    const gone = this.item(id);
    this.commit((items) => items.delete(id));
    this.removed.set(id, gone);
  }

  putBack(id: string): ItemView {
    const gone = this.removed.get(id);
    if (!gone) throw new Say('This can no longer be put back.');
    this.commit((items) => items.set(id, gone));
    this.removed.delete(id);
    return viewOf(gone);
  }

  reveal(id: string, secret: string): Secrets {
    const { password, notes, history } = this.item(id);
    this.check(secret);
    return { password, notes, history };
  }

  item(id: string): Item {
    this.opened();
    const found = this.items.get(id);
    if (!found) throw new Say('This login no longer exists.');
    return found;
  }

  private opened(): { key: Buffer; file: VaultFile } {
    if (!this.key || !this.file) throw new Say(LOCKED);
    return { key: this.key, file: this.file };
  }

  private fit(master: string): void {
    const problem = passwordProblem(master);
    if (problem) throw new Say(problem);
  }

  private wraps(key: Buffer, master: string, code: string): Pick<VaultFile, 'master' | 'recovery'> {
    return { master: wrap(key, master, this.params), recovery: wrap(key, plainCode(code), this.params) };
  }

  /** The key, or an error that says to try again or to wait. */
  private attempt(file: VaultFile, secret: string): Buffer {
    const left = this.waitUntil - this.ticks();
    if (left > 0) throw new Say(`Too many attempts. Try again in ${left > 60_000 ? `${Math.ceil(left / 60_000)} minutes` : `${Math.ceil(left / 1000)} seconds`}.`);
    const code = plainCode(secret);
    // Only something that looks like the code is tried as one, so a wrong password costs one calculation.
    const tries = code.length === 32 ? [() => unwrap(file.recovery, code), () => unwrap(file.master, secret)] : [() => unwrap(file.master, secret)];
    for (const go of tries) {
      try {
        const key = go();
        this.wrong = 0;
        return key;
      } catch {
        // Not this one.
      }
    }
    this.wrong++;
    if (this.wrong >= FREE_ATTEMPTS) this.waitUntil = this.ticks() + Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (this.wrong - FREE_ATTEMPTS));
    throw new Say('That is not the right password.');
  }

  private read(file: VaultFile, key: Buffer): { items: Map<string, Item>; made: Made[]; persons: Person[]; boxes: Mailbox[]; unknown: Record<string, unknown> } {
    const { items: contents, made, people = [], mailboxes = [], ...unknown } = JSON.parse(open(key, file.contents, `contents:${file.savedAt}`).toString()) as Contents;
    if (contents.length !== Object.keys(file.items).length) throw new Error('Items are missing');
    return { items: new Map(contents.map(([id, version]) => [id, JSON.parse(open(key, file.items[id] ?? '', boundTo(id, version)).toString()) as Item])), made, persons: people, boxes: mailboxes, unknown };
  }

  /** Nothing changes in memory unless it is on disk. */
  private commit(edit: (items: Map<string, Item>) => void): void {
    this.opened();
    const before = this.items;
    this.items = new Map(before);
    edit(this.items);
    try {
      this.save();
    } catch (err) {
      this.items = before;
      throw err;
    }
  }

  private save({ rotate = true } = {}): void {
    const { key, file } = this.opened();
    const savedAt = this.now();
    const known = new Map([...this.items.values()].map((i) => [i.id, i]));
    const items: Record<string, string> = {};
    for (const i of known.values()) items[i.id] = seal(key, JSON.stringify(i), boundTo(i.id, i.version));
    const contents = seal(key, JSON.stringify({ ...this.unknown, items: [...known.values()].map((i) => [i.id, i.version]), made: this.made, people: this.persons, mailboxes: this.boxes } satisfies Contents), `contents:${savedAt}`);
    const next: VaultFile = { ...file, savedAt, contents, items };
    this.files.write(next, { rotate, aside: this.restoredFrom !== undefined });
    this.file = next;
    this.restoredFrom = undefined;
  }
}
