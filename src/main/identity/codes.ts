import crypto from 'node:crypto';
import { Say } from './say';

export interface CodeSettings {
  secret: Buffer;
  hash: 'sha1' | 'sha256' | 'sha512';
  digits: number;
  period: number;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const NOT_A_CODE = 'This is not the key of a one-time code. Copy the whole key, or the address that starts with otpauth://.';

function base32(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) throw new Say(NOT_A_CODE);
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const c of clean) {
    value = ((value << 5) | LETTERS.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) out.push((value >> (bits -= 8)) & 0xff);
  }
  // Real keys have at least 80 bits; less is something else the user copied.
  if (out.length < 10) throw new Say(NOT_A_CODE);
  return Buffer.from(out);
}

export function readCode(raw: string): CodeSettings {
  const text = raw.trim();
  if (!/^otpauth:/i.test(text)) return { secret: base32(text), hash: 'sha1', digits: 6, period: 30 };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Say(NOT_A_CODE);
  }
  if (!/^otpauth:\/\/totp\//i.test(text)) throw new Say('This kind of one-time code counts instead of using the clock. Chute cannot make those.');
  const q = url.searchParams;
  const hash = (q.get('algorithm') ?? 'SHA1').toLowerCase().replace('-', '') as CodeSettings['hash'];
  const digits = Number(q.get('digits') ?? 6), period = Number(q.get('period') ?? 30);
  if (!['sha1', 'sha256', 'sha512'].includes(hash) || ![6, 7, 8].includes(digits) || !(Number.isInteger(period) && period >= 10 && period <= 300)) {
    throw new Say('Chute does not know this kind of one-time code.');
  }
  return { secret: base32(q.get('secret') ?? ''), hash, digits, period };
}

/** RFC 6238. */
export function codeAt({ secret, hash, digits, period }: CodeSettings, ms: number): { code: string; secondsLeft: number } {
  const seconds = Math.floor(ms / 1000);
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(seconds / period)));
  const mac = crypto.createHmac(hash, secret).update(count).digest();
  const at = mac[mac.length - 1] & 0xf;
  const code = String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
  return { code, secondsLeft: period - (seconds % period) };
}
