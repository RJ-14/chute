import { ItemInput, Site } from '../../../shared/identity';
import type { Item } from '../vault';
import { Incoming } from './common';

export type Compared =
  | { is: 'new'; item: Incoming }
  /** `mine` is missing when it is the same as something earlier in the file. */
  | { is: 'same'; item: Incoming; mine?: Item; sites: Site[] }
  | { is: 'different'; item: Incoming; mine: Item; fields: string[]; sites: Site[] };

const low = (s?: string): string => (s ?? '').trim().toLowerCase();
const shares = (a: ItemInput, b: ItemInput): boolean => (a.sites ?? []).some((s) => (b.sites ?? []).some((t) => t.host === s.host));
const bareCode = (c?: string): string => {
  const secret = /[?&]secret=([^&]+)/i.exec(c ?? '')?.[1] ?? c ?? '';
  return secret.toUpperCase().replace(/[\s=-]+/g, '');
};

/** About the same account, whatever the password. */
const alike = (a: ItemInput, b: ItemInput): boolean =>
  a.kind === b.kind && low(a.username) === low(b.username) && (shares(a, b) || ((!a.sites?.length || !b.sites?.length) && low(a.title) === low(b.title)));

/** Finds what is alike without looking at everything: by website, or by name. */
class Shelf<T extends ItemInput> {
  private by = new Map<string, T[]>();
  private keys = (i: ItemInput): string[] => [`t|${low(i.title)}`, ...(i.sites ?? []).map((s) => `h|${s.host}`)].map((k) => `${i.kind}|${low(i.username)}|${k}`);

  constructor(items: T[] = []) {
    items.forEach((i) => this.add(i));
  }

  add(item: T): void {
    for (const k of this.keys(item)) {
      const there = this.by.get(k);
      if (there) there.push(item);
      else this.by.set(k, [item]);
    }
  }

  like(item: ItemInput): T[] {
    return [...new Set(this.keys(item).flatMap((k) => this.by.get(k) ?? []))].filter((i) => alike(item, i));
  }
}

/** Only what the file has counts: a CSV without notes does not mean that the note should go. */
export function differences(item: ItemInput, mine: ItemInput): string[] {
  const out: string[] = [];
  if (item.password && item.password !== mine.password) out.push('password');
  if (item.code && bareCode(item.code) !== bareCode(mine.code)) out.push('one-time codes');
  if (item.notes && item.notes.trim() !== (mine.notes ?? '').trim()) out.push('note');
  return out;
}

export function compare(items: Incoming[], mine: Item[]): Compared[] {
  const own = new Shelf(mine), taken = new Shelf<Incoming>();
  return items.map((item): Compared => {
    // The same thing twice in one file.
    if (taken.like(item).some((t) => low(item.title) === low(t.title) && item.password === t.password && differences(item, t).length === 0)) return { is: 'same', item, sites: [] };
    taken.add(item);
    const found = own.like(item).map((m) => ({ m, fields: differences(item, m) })).sort((a, b) => a.fields.length - b.fields.length)[0];
    if (!found) return { is: 'new', item };
    const sites = (item.sites ?? []).filter((s) => !found.m.sites.some((t) => t.host === s.host));
    return found.fields.length ? { is: 'different', item, mine: found.m, fields: found.fields, sites } : { is: 'same', item, mine: found.m, sites };
  });
}
