import { ItemInput } from '../../../shared/identity';
import { Say } from '../say';
import { addressOf, collect, collected, Collected } from './common';

/** RFC 4180, and the ways programs differ from it: other separators, a byte order mark, loose quotes. */
export function parseCsv(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, '');
  const first = text.slice(0, text.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw new Say('This file stops halfway. Export it again.');
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((v) => v !== ''));
}

const quote = (v: string): string => (/[",\r\n]|^\s|\s$/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const toCsv = (rows: string[][]): string => rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';

type Field = 'title' | 'address' | 'username' | 'password' | 'code' | 'notes' | 'kind' | 'archived' | 'also';
interface Sheet {
  id: string;
  /** Columns that together give it away. */
  signs: string[];
  columns: Record<string, Field | null>;
}

/** In the order the other manager writes them. `null`: known, and not something Chute keeps. */
const SHEETS = [
  { id: 'proton-csv', signs: ['type', 'name', 'vault', 'totp'], columns: { type: 'kind', name: 'title', url: 'address', email: 'also', username: 'username', password: 'password', note: 'notes', totp: 'code', createTime: null, modifyTime: null, vault: null } },
  { id: 'bitwarden-csv', signs: ['login_uri', 'login_username'], columns: { folder: null, favorite: null, type: 'kind', name: 'title', notes: 'notes', fields: 'also', reprompt: null, login_uri: 'address', login_username: 'username', login_password: 'password', login_totp: 'code' } },
  { id: 'lastpass-csv', signs: ['extra', 'grouping'], columns: { url: 'address', username: 'username', password: 'password', totp: 'code', extra: 'notes', name: 'title', grouping: null, fav: null } },
  { id: 'dashlane-csv', signs: ['title', 'otpurl|otpsecret'], columns: { username: 'username', username2: 'also', username3: 'also', title: 'title', password: 'password', note: 'notes', url: 'address', category: null, otpUrl: 'code' } },
  { id: '1password-csv', signs: ['otpauth', 'archived'], columns: { Title: 'title', Url: 'address', Username: 'username', Password: 'password', OTPAuth: 'code', Favorite: null, Archived: 'archived', Tags: null, Notes: 'notes' } },
  { id: 'apple-csv', signs: ['title', 'otpauth'], columns: { Title: 'title', URL: 'address', Username: 'username', Password: 'password', Notes: 'notes', OTPAuth: 'code' } },
  { id: 'firefox-csv', signs: ['formactionorigin', 'httprealm'], columns: { url: 'address', username: 'username', password: 'password', httpRealm: null, formActionOrigin: null, guid: null, timeCreated: null, timeLastUsed: null, timePasswordChanged: null } },
  { id: 'chrome-csv', signs: ['name', 'url', 'username', 'password'], columns: { name: 'title', url: 'address', username: 'username', password: 'password', note: 'notes' } },
] as const satisfies Sheet[];

export type CsvFormat = (typeof SHEETS)[number]['id'];

/** For a manager nobody told us about. */
const GUESS: Array<[RegExp, Field]> = [
  [/^(title|name|naam|titel|account|item)$/, 'title'], [/^(url|uri|website|web ?site|site|address|login ?url)$/, 'address'],
  [/^(user ?name|user|login|e-?mail|login ?name|gebruikersnaam)$/, 'username'], [/^(password|pass|wachtwoord|passwort)$/, 'password'],
  [/^(totp|otp|otp ?auth|otpsecret|otpurl|2fa|one-time password)$/, 'code'], [/^(notes?|comments?|extra|notities)$/, 'notes'], [/^archived ?date$/, 'archived'],
];
const NOTE = /^(note|notes|securenote|secure note)$/i;
const OTHER = /^(card|credit ?card|identity|alias|ssh|sshkey|custom|wifi|passkey)/i;

export function readCsv(raw: string): Collected & { format: CsvFormat | 'other-csv' } {
  const [head, ...rows] = parseCsv(raw);
  const names = (head ?? []).map((h) => h.trim().toLowerCase());
  const sheet = SHEETS.find((s) => s.signs.every((sign) => sign.split('|').some((n) => names.includes(n))));
  const known = new Map(Object.entries(sheet?.columns ?? {}).map(([k, v]) => [k.toLowerCase(), v as Field | null]));
  const fields = names.map((n) => (known.has(n) ? known.get(n) : GUESS.find(([re]) => re.test(n))?.[1]));
  if (!fields.includes('password')) throw new Say('Chute does not recognize this file. It has no column with passwords.');
  const to = collected();
  for (const row of rows) {
    const all = (f: Field) => row.flatMap((v, i) => (fields[i] === f && v ? [v] : []));
    const one = (f: Field) => all(f)[0] ?? '';
    const kind = one('kind');
    if (OTHER.test(kind)) {
      to.skipped.push({ title: one('title') || 'Without a name', why: 'Chute keeps logins and notes, not this kind.' });
      continue;
    }
    // LastPass writes a note as a login to this address.
    const note = NOTE.test(kind) || (one('address') === 'http://sn' && !one('password'));
    const also = row.flatMap((v, i): Array<[string, string]> => (v && (fields[i] === undefined || (fields[i] === 'also' && v !== one('username'))) ? [[head[i].trim(), v]] : []));
    // Proton keeps an address and a username apart; without a username the address is what signs in.
    const byMail = sheet?.id === 'proton-csv' && !one('username') ? also.findIndex(([k]) => k === 'email') : -1;
    const username = byMail >= 0 ? also.splice(byMail, 1)[0][1] : one('username');
    collect(
      to,
      { kind: note ? 'note' : undefined, title: one('title'), username, password: one('password'), code: one('code'), notes: one('notes'), addresses: note ? [] : splitAddresses(one('address')), extra: also },
      Boolean(one('archived')) && !/^(false|0|no)$/i.test(one('archived')),
    );
  }
  return { ...to, format: sheet?.id ?? 'other-csv' };
}

/** Some put more than one in a cell; a comma can also be part of one address. */
const splitAddresses = (cell: string): string[] => cell.split(/[\r\n]+|,(?=\s*[a-z][a-z0-9+.-]*:\/\/)/i).map((a) => a.trim()).filter(Boolean);

export const isCsv = (format: string): format is CsvFormat => SHEETS.some((s) => s.id === format);

/** Whether a format has a column for this. */
export const csvHas = (format: CsvFormat, field: Field): boolean => Object.values((SHEETS.find((s) => s.id === format) as Sheet).columns).includes(field);
/** Without a place for notes, a note would arrive as an empty login. */
export const csvTakesNotes = (format: CsvFormat): boolean => format === 'lastpass-csv' || (csvHas(format, 'notes') && csvHas(format, 'kind'));

export function writeCsv(format: CsvFormat, items: ItemInput[]): { text: string; count: number } {
  const sheet: Sheet = SHEETS.find((s) => s.id === format)!;
  const columns = Object.entries(sheet.columns);
  const has = (f: Field) => columns.some(([, v]) => v === f);
  const fit = items.filter((i) => i.kind === 'login' || csvTakesNotes(format));
  // One address in a row, so a login for two websites becomes two rows.
  const lines = fit.flatMap((i) => (has('kind') || (i.sites?.length ?? 0) < 2 ? [i] : i.sites!.map((s) => ({ ...i, sites: [s] }))));
  const cell = (i: ItemInput, f: Field | null): string => {
    switch (f) {
      case 'title': return i.title;
      case 'address': return i.kind === 'note' ? (format === 'lastpass-csv' ? 'http://sn' : '') : has('kind') ? (i.sites ?? []).map(addressOf).join(',') : addressOf(i.sites?.[0]);
      case 'username': return i.username ?? '';
      case 'password': return i.password ?? '';
      case 'code': return i.code ?? '';
      case 'notes': return i.notes ?? '';
      case 'kind': return i.kind;
      case 'archived': return 'false';
      default: return '';
    }
  };
  return { text: toCsv([columns.map(([name]) => name), ...lines.map((i) => columns.map(([, f]) => cell(i, f)))]), count: fit.length };
}
