import crypto from 'node:crypto';
import { ItemInput } from '../../../shared/identity';
import { readCode } from '../codes';
import { addressOf, collect, collected, Collected, text } from './common';

/** FIDO Credential Exchange Format 1.0: https://fidoalliance.org/specs/cx/cxf-v1.0-ps-errata-20260309.html */
interface Editable { value?: unknown }
interface Credential { type?: string; username?: Editable | string; password?: Editable; content?: Editable; secret?: string; period?: number; digits?: number; algorithm?: string }
interface Item { title?: string; scope?: { urls?: string[] }; credentials?: Credential[] }

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const base32 = (b: Buffer): string => [...b].map((n) => n.toString(2).padStart(8, '0')).join('').match(/.{1,5}/g)!.map((p) => LETTERS[parseInt(p.padEnd(5, '0'), 2)]).join('');
const value = (e?: Editable | string): string => (typeof e === 'string' ? e : text(e?.value));

export const isCxf = (json: unknown): boolean => {
  const j = json as { version?: { major?: unknown }; accounts?: unknown };
  return typeof j?.version?.major === 'number' && Array.isArray(j.accounts);
};

export function readCxf(json: unknown): Collected {
  const to = collected();
  for (const item of (json as { accounts: Array<{ items?: Item[] }> }).accounts.flatMap((a) => a.items ?? [])) {
    const of = (type: string) => (item.credentials ?? []).filter((c) => c.type === type);
    const [basic, ...more] = of('basic-auth');
    const [totp] = of('totp');
    const notes = of('note').map((n) => value(n.content));
    to.passkeys += of('passkey').length;
    const others = [...new Set((item.credentials ?? []).map((c) => c.type ?? '').filter((t) => !['basic-auth', 'totp', 'note', 'passkey'].includes(t)))];
    if (others.length) to.skipped.push({ title: item.title || 'Without a name', why: `Chute does not keep this part: ${others.join(', ')}.` });
    if (!basic && !totp && notes.length === 0) continue;
    const code = totp?.secret && `otpauth://totp/x?secret=${encodeURIComponent(totp.secret)}&algorithm=${encodeURIComponent(totp.algorithm ?? 'sha1')}&digits=${totp.digits ?? 6}&period=${totp.period ?? 30}`;
    const login = { title: item.title, code, notes: notes.join('\n'), addresses: item.scope?.urls ?? [], kind: !basic && !totp ? ('note' as const) : undefined };
    collect(to, { ...login, username: value(basic?.username), password: value(basic?.password) });
    for (const b of more) collect(to, { title: item.title, addresses: login.addresses, username: value(b.username), password: value(b.password) });
  }
  return to;
}

export function writeCxf(items: ItemInput[], now: number): string {
  const id = () => crypto.randomBytes(16).toString('base64url');
  const field = (fieldType: string, v: string) => ({ id: id(), fieldType, value: v });
  const seconds = Math.floor(now / 1000);
  return JSON.stringify({
    version: { major: 1, minor: 0 }, exporterRpId: 'chute.omnisyncfi.nl', exporterDisplayName: 'Chute', timestamp: seconds,
    accounts: [{
      id: id(), username: '', email: '', collections: [],
      items: items.map((i) => {
        const code = i.code && readCode(i.code);
        return {
          id: id(), creationAt: seconds, modifiedAt: seconds, title: i.title, ...(i.sites?.length && { scope: { urls: i.sites.map(addressOf), androidApps: [] } }),
          credentials: [
            ...(i.username || i.password ? [{ type: 'basic-auth', ...(i.username && { username: field('string', i.username) }), ...(i.password && { password: field('concealed-string', i.password) }) }] : []),
            ...(code ? [{ type: 'totp', secret: base32(code.secret), period: code.period, digits: code.digits, algorithm: code.hash, ...(i.username && { username: i.username }) }] : []),
            ...(i.notes ? [{ type: 'note', content: field('string', i.notes) }] : []),
          ],
        };
      }),
    }],
  }, null, 2);
}
