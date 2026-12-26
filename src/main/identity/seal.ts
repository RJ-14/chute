import crypto from 'node:crypto';

const IV = 12, TAG = 16, KEY = 32;

export const newKey = (): Buffer => crypto.randomBytes(KEY);

/** AES-256-GCM. `bound` is not secret but has to be the same when opening, so parts of a file cannot trade places. */
export function seal(key: Buffer, plain: Buffer | string, bound: string): string {
  const iv = crypto.randomBytes(IV);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(bound));
  const body = Buffer.concat([cipher.update(plain as Buffer), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function open(key: Buffer, sealed: string, bound: string): Buffer {
  const raw = Buffer.from(sealed, 'base64');
  if (raw.length < IV + TAG) throw new Error('Too short');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV), { authTagLength: TAG });
  decipher.setAAD(Buffer.from(bound));
  decipher.setAuthTag(raw.subarray(IV, IV + TAG));
  return Buffer.concat([decipher.update(raw.subarray(IV + TAG)), decipher.final()]);
}

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/** OWASP's choice where Argon2id is not available, as in Electron 45. */
export const SCRYPT: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };
const HIGHEST_N = 2 ** 20;

export interface Wrapped extends ScryptParams {
  salt: string;
  key: string;
}

const derive = (secret: string, salt: Buffer, { N, r, p }: ScryptParams): Buffer =>
  crypto.scryptSync(secret.normalize('NFKC'), salt, KEY, { N, r, p, maxmem: 256 * N * r });

export function wrap(key: Buffer, secret: string, params: ScryptParams = SCRYPT): Wrapped {
  const salt = crypto.randomBytes(16);
  return { ...params, salt: salt.toString('base64'), key: seal(derive(secret, salt, params), key, 'key') };
}

/** Whether stored settings are ones Chute would write: a changed file may not weaken unlocking, or make it endless. */
export const sound = (w: Wrapped, floor: ScryptParams = SCRYPT): boolean =>
  Number.isInteger(Math.log2(w.N)) && w.N >= floor.N && w.N <= HIGHEST_N && w.r === floor.r && w.p === floor.p;

/** Throws when the secret is not the right one. */
export const unwrap = (w: Wrapped, secret: string): Buffer => open(derive(secret, Buffer.from(w.salt, 'base64'), w), w.key, 'key');

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 160 random bits, in eight groups to write down. */
export const newRecoveryCode = (): string =>
  Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(32)]).join('')).join('-');

/** 0 and 1 are not in it, so whoever reads those means O and I. */
export const plainCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '').replaceAll('0', 'O').replaceAll('1', 'I');
