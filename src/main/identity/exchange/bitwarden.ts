import crypto from 'node:crypto';
import { Say } from '../say';
import { addressOf, collect, collected, Collected, Incoming, text } from './common';

interface Protected {
  encrypted: true;
  passwordProtected?: boolean;
  salt: string;
  kdfType: number;
  kdfIterations: number;
  encKeyValidation_DO_NOT_EDIT: string;
  data: string;
}
interface Entry {
  type?: number;
  name?: string;
  notes?: string | null;
  archivedDate?: string | null;
  login?: { username?: string | null; password?: string | null; totp?: string | null; uris?: Array<{ uri?: string | null }> | null; fido2Credentials?: unknown[] | null } | null;
  fields?: Array<{ name?: string | null; value?: string | null }> | null;
  passwordHistory?: Array<{ password?: string; lastUsedDate?: string }> | null;
}

export class NeedsPassword extends Error {}

const ITERATIONS = 600_000;
const hmac = (key: Buffer, ...parts: Array<Buffer | string>): Buffer => parts.reduce((h, p) => h.update(p), crypto.createHmac('sha256', key)).digest();

/** PBKDF2, then one step of HKDF for each of the two keys. The salt is used as it is written, not decoded. */
function keys(password: string, salt: string, iterations: number): { enc: Buffer; mac: Buffer } {
  const base = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  return { enc: hmac(base, 'enc', Buffer.of(1)), mac: hmac(base, 'mac', Buffer.of(1)) };
}

function decrypt(sealed: string, k: { enc: Buffer; mac: Buffer }): string | undefined {
  const [iv, body, mac] = sealed.replace(/^2\./, '').split('|').map((p) => Buffer.from(p, 'base64'));
  if (!sealed.startsWith('2.') || !mac || mac.length !== 32 || !crypto.timingSafeEqual(mac, hmac(k.mac, iv, body))) return undefined;
  const d = crypto.createDecipheriv('aes-256-cbc', k.enc, iv);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

function encrypt(plain: string, k: { enc: Buffer; mac: Buffer }): string {
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', k.enc, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `2.${[iv, body, hmac(k.mac, iv, body)].map((b) => b.toString('base64')).join('|')}`;
}

export const isBitwarden = (json: unknown): boolean => {
  const j = json as { items?: unknown; encrypted?: unknown };
  return typeof j?.encrypted === 'boolean' && (j.encrypted || Array.isArray(j.items));
};

export function readBitwarden(json: unknown, password?: string): Collected {
  let plain = json as { items?: Entry[] };
  if ((json as Protected).encrypted) {
    const p = json as Protected;
    if (!p.passwordProtected) throw new Say('Only your Bitwarden account can open this file. Export again and choose “Password protected”.');
    if (p.kdfType !== 0) throw new Say('This export uses Argon2id, which Chute cannot calculate. In Bitwarden, set the KDF algorithm to PBKDF2 under Security, Keys, and export again; or export without protection and delete that file afterwards.');
    if (!(p.kdfIterations >= 1000 && p.kdfIterations <= 5_000_000) || typeof p.salt !== 'string' || typeof p.data !== 'string') throw new Say('This file is damaged. Export it again.');
    if (password === undefined) throw new NeedsPassword();
    // As typed; the other form is for é typed on another system.
    const k = [...new Set([password, password.normalize('NFC'), password.normalize('NFKC')])].map((t) => keys(t, p.salt, p.kdfIterations)).find((x) => decrypt(String(p.encKeyValidation_DO_NOT_EDIT), x) !== undefined);
    if (!k) throw new Say('That is not the password of this file.');
    const data = decrypt(p.data, k);
    if (data === undefined) throw new Say('This file is damaged. Export it again.');
    plain = JSON.parse(data) as typeof plain;
  }
  const to = collected();
  for (const e of plain.items ?? []) {
    to.passkeys += e.login?.fido2Credentials?.length ?? 0;
    if (e.type !== 1 && e.type !== 2) {
      to.skipped.push({ title: e.name || 'Without a name', why: 'Chute keeps logins and notes, not this kind.' });
      continue;
    }
    collect(to, {
      kind: e.type === 2 ? 'note' : 'login', title: e.name, username: text(e.login?.username), password: text(e.login?.password), code: text(e.login?.totp), notes: text(e.notes),
      addresses: (e.login?.uris ?? []).flatMap((u) => (u.uri ? [u.uri] : [])),
      extra: (e.fields ?? []).map((f) => [f.name ?? '', text(f.value)]),
      history: (e.passwordHistory ?? []).flatMap((h) => (h.password ? [{ password: h.password, until: Date.parse(h.lastUsedDate ?? '') || 0 }] : [])),
    }, Boolean(e.archivedDate));
  }
  return to;
}

export function writeBitwarden(items: Incoming[], password?: string): string {
  const plain = JSON.stringify({
    encrypted: false,
    folders: [],
    items: items.map((i) => ({
      id: crypto.randomUUID(), organizationId: null, folderId: null, type: i.kind === 'note' ? 2 : 1, reprompt: 0, name: i.title, notes: i.notes ?? null, favorite: false, collectionIds: null,
      ...(i.kind === 'note'
        ? { secureNote: { type: 0 } }
        : { login: { uris: (i.sites ?? []).map((s) => ({ match: null, uri: addressOf(s) })), username: i.username ?? null, password: i.password ?? null, totp: i.code ?? null } }),
      passwordHistory: i.history?.length ? i.history.map((h) => ({ password: h.password, lastUsedDate: new Date(h.until).toISOString() })) : null,
    })),
  }, null, 2);
  if (!password) return plain;
  const salt = crypto.randomBytes(16).toString('base64');
  const k = keys(password, salt, ITERATIONS);
  return JSON.stringify({ encrypted: true, passwordProtected: true, salt, kdfType: 0, kdfIterations: ITERATIONS, encKeyValidation_DO_NOT_EDIT: encrypt(crypto.randomUUID(), k), data: encrypt(plain, k) }, null, 2);
}
