import { hostFrom, ItemInput, OldPassword, Site } from '../../../shared/identity';
import { readCode } from '../codes';

/** As it comes in, with the old passwords where another vault kept them. */
export type Incoming = ItemInput & { history?: OldPassword[] };

export interface Collected {
  items: Incoming[];
  /** In the other manager's archive: only brought in when the user wants that. */
  archived: Incoming[];
  skipped: Array<{ title: string; why: string }>;
  passkeys: number;
}

export const collected = (): Collected => ({ items: [], archived: [], skipped: [], passkeys: 0 });

interface Raw {
  kind?: 'login' | 'note';
  title?: string;
  username?: string;
  password?: string;
  code?: string;
  notes?: string;
  addresses?: string[];
  /** Fields of the user's own; Chute keeps them in the note. */
  extra?: Array<[name: string, value: string]>;
  history?: OldPassword[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** One entry of any manager as an item. What has no place of its own goes into the note, so nothing gets lost. */
export function collect(to: Collected, raw: Raw, archived = false): void {
  const extra = [...(raw.extra ?? [])].filter(([, v]) => text(v));
  const sites: Site[] = [];
  for (const address of raw.addresses ?? []) {
    const host = hostFrom(address);
    if (host) sites.push({ host });
    else if (address.trim()) extra.push(['Address', address]);
  }
  let code = text(raw.code).trim();
  try {
    if (code) readCode(code);
  } catch {
    extra.push(['Key for one-time codes', code]);
    code = '';
  }
  const notes = [text(raw.notes), ...extra.map(([k, v]) => `${k || 'Field'}: ${v}`)].filter((n) => n.trim()).join('\n');
  const username = text(raw.username).trim(), password = text(raw.password);
  const title = text(raw.title).trim() || sites[0]?.host || username;
  const kind = raw.kind ?? (username || password || sites.length || code ? 'login' : 'note');
  if (!username && !password && !code && !notes && sites.length === 0) {
    to.skipped.push({ title: title || 'Without a name', why: 'It is empty.' });
    return;
  }
  (archived ? to.archived : to.items).push({
    kind, title: title || 'Without a name', sites,
    ...(username && { username }), ...(password && { password }), ...(code && { code }), ...(notes && { notes }), ...(raw.history?.length && { history: raw.history }),
  });
}

/** For managers that want an address. */
export const addressOf = (site?: Site): string => (site ? `${/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(site.host) ? 'http' : 'https'}://${site.host}` : '');
export { text };
