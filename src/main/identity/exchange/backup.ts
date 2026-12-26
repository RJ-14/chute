import { open, seal, newKey, plainCode, SCRYPT, ScryptParams, sound, unwrap, wrap, Wrapped } from '../seal';
import { Say } from '../say';
import type { Contents } from '../vault';
import { decode } from '../vaultFile';
import { NeedsPassword } from './bitwarden';
import { collected, Collected, Incoming } from './common';

interface Backup {
  chute: 'backup';
  v: 1;
  key: Wrapped;
  items: string;
}

const whole = (i: Incoming): Incoming => ({ ...i, apps: i.apps?.map(({ always: _always, ...a }) => a), history: Array.isArray(i.history) ? i.history.filter((h) => typeof h?.password === 'string') : [] });
const WRONG = 'That is not the password of this file.';

export const writeBackup = (items: Incoming[], password: string, params: ScryptParams = SCRYPT): string => {
  const key = newKey();
  const all = items.map(({ kind, title, username, password: p, code, notes, sites, apps, via, history }): Incoming => ({ kind, title, username, password: p, code, notes, sites, apps, via, history }));
  const out: Backup = { chute: 'backup', v: 1, key: wrap(key, password, params), items: seal(key, JSON.stringify(all), 'backup') };
  return JSON.stringify(out);
};

export const isBackup = (json: unknown): boolean => (json as Backup)?.chute === 'backup';

function keyOf(w: Wrapped, password: string, params: ScryptParams): Buffer {
  if (!sound(w, params)) throw new Say('This file is damaged.');
  try {
    return unwrap(w, password);
  } catch {
    throw new Say(WRONG);
  }
}

export function readBackup(json: unknown, password?: string, params: ScryptParams = SCRYPT): Collected {
  if (password === undefined) throw new NeedsPassword();
  const b = json as Backup;
  const key = keyOf(b.key, password, params);
  try {
    return { ...collected(), items: JSON.parse(open(key, b.items, 'backup').toString()).map(whole) as Incoming[] };
  } catch {
    throw new Say('This file is damaged.');
  }
}

/** Another vault file of Chute: one that was set aside, or from another computer. */
export function readVaultFile(text: string, password?: string, params: ScryptParams = SCRYPT): Collected | undefined {
  const file = decode(text);
  if (!file) return undefined;
  if (password === undefined) throw new NeedsPassword();
  const code = plainCode(password);
  const key = code.length === 32 ? keyOf(file.recovery, code, params) : keyOf(file.master, password, params);
  try {
    const { items: contents } = JSON.parse(open(key, file.contents, `contents:${file.savedAt}`).toString()) as Contents;
    return { ...collected(), items: contents.map(([id, version]) => JSON.parse(open(key, file.items[id], `${id}:${version}`).toString()) as Incoming).map(whole) };
  } catch {
    throw new Say('This file is damaged.');
  }
}
