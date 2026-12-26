import { ItemInput } from '../../../shared/identity';
import type { Item } from '../vault';
import { Incoming } from './common';

export type Compared =
  | { is: 'new'; item: Incoming }
  | { is: 'same'; item: Incoming }
  | { is: 'different'; item: Incoming; mine: Item; fields: string[] };

const low = (s?: string): string => (s ?? '').trim().toLowerCase();
const shares = (a: ItemInput, b: ItemInput): boolean => (a.sites ?? []).some((s) => (b.sites ?? []).some((t) => t.host === s.host));
const bareCode = (c?: string): string => {
  const secret = /[?&]secret=([^&]+)/i.exec(c ?? '')?.[1] ?? c ?? '';
  return secret.toUpperCase().replace(/[\s=-]+/g, '');
};

/** About the same account, whatever the password. */
const alike = (a: ItemInput, b: ItemInput): boolean =>
  a.kind === b.kind && low(a.username) === low(b.username) && (shares(a, b) || ((!a.sites?.length || !b.sites?.length) && low(a.title) === low(b.title)));

/** Only what the file has counts: a CSV without notes does not mean that the note should go. */
export function differences(item: ItemInput, mine: ItemInput): string[] {
  const out: string[] = [];
  if (item.password && item.password !== mine.password) out.push('password');
  if (item.code && bareCode(item.code) !== bareCode(mine.code)) out.push('one-time codes');
  if (item.notes && item.notes.trim() !== (mine.notes ?? '').trim()) out.push('note');
  return out;
}

export function compare(items: Incoming[], mine: Item[]): Compared[] {
  const taken: Incoming[] = [];
  return items.map((item): Compared => {
    // The same thing twice in one file.
    if (taken.some((t) => alike(item, t) && low(item.title) === low(t.title) && item.password === t.password && differences(item, t).length === 0)) return { is: 'same', item };
    taken.push(item);
    const found = mine.filter((m) => alike(item, m)).map((m) => ({ m, fields: differences(item, m) })).sort((a, b) => a.fields.length - b.fields.length)[0];
    if (!found) return { is: 'new', item };
    return found.fields.length ? { is: 'different', item, mine: found.m, fields: found.fields } : { is: 'same', item };
  });
}
