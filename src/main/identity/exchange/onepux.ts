import { Say } from '../say';
import { collect, collected, Collected, text } from './common';
import { unzipOne } from './zip';

const LARGEST = 200 * 1024 * 1024;
const LOGIN = '001', NOTE = '003', PASSWORD = '005';

interface Field { title?: string; value?: Record<string, unknown> }
interface Item {
  state?: string;
  categoryUuid?: string;
  overview?: { title?: string; url?: string; urls?: Array<{ url?: string }> };
  details?: {
    loginFields?: Array<{ value?: string; designation?: string; name?: string }>;
    notesPlain?: string;
    password?: string;
    passkey?: unknown;
    sections?: Array<{ fields?: Field[] }>;
    passwordHistory?: Array<{ value?: string; time?: number }>;
  };
}

/** 1Password: https://support.1password.com/1pux-format/ */
export function readOnePux(file: Buffer): Collected {
  let accounts: Array<{ vaults?: Array<{ items?: Item[] }> }>;
  try {
    accounts = (JSON.parse(unzipOne(file, 'export.data', LARGEST).toString('utf8')) as { accounts: typeof accounts }).accounts;
    if (!Array.isArray(accounts)) throw new Error();
  } catch (err) {
    if (err instanceof Say) throw err;
    throw new Say('Chute does not recognize what is in this file.');
  }
  const to = collected();
  for (const item of accounts.flatMap((a) => a.vaults ?? []).flatMap((v) => v.items ?? [])) {
    const { overview = {}, details = {}, categoryUuid = LOGIN } = item;
    if (details.passkey) to.passkeys++;
    if (![LOGIN, NOTE, PASSWORD].includes(categoryUuid)) {
      to.skipped.push({ title: overview.title || 'Without a name', why: 'Chute keeps logins and notes, not this kind.' });
      continue;
    }
    const by = (d: string) => details.loginFields?.find((f) => f.designation === d)?.value;
    const extra: Array<[string, string]> = [];
    let code = '';
    for (const f of (details.sections ?? []).flatMap((s) => s.fields ?? [])) {
      for (const [kind, value] of Object.entries(f.value ?? {})) {
        const said = text(value);
        if (!code && said && (kind === 'totp' || /^otpauth:\/\//i.test(said))) code = said;
        else extra.push([f.title ?? kind, said || (value && typeof value === 'object' ? JSON.stringify(value) : '')]);
      }
    }
    collect(
      to,
      {
        kind: categoryUuid === NOTE ? 'note' : 'login', title: overview.title, username: by('username'), password: by('password') || details.password, code, notes: details.notesPlain, extra,
        addresses: [...new Set([overview.url, ...(overview.urls ?? []).map((u) => u.url)].filter((u): u is string => Boolean(u)))],
        history: (details.passwordHistory ?? []).flatMap((h) => (h.value ? [{ password: h.value, until: (h.time ?? 0) * 1000 }] : [])),
      },
      item.state === 'archived',
    );
  }
  return to;
}
