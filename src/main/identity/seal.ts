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

export const plainCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const SHORTEST = 15;
const KNOWN = [
  'correcthorsebatterystaple', 'thequickbrownfox', 'iloveyousomuch', 'letmeinletmein', 'opensesame', 'passwordpassword', 'wachtwoordwachtwoord',
  'mijnwachtwoord', 'mypassword', 'masterpassword', 'hoofdwachtwoord', 'onceuponatime', 'administrator', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop',
  '1q2w3e4r5t6y', 'qazwsxedc', '1qaz2wsx', 'tobeornottobe', 'maytheforcebewithyou', 'supercalifragilisticexpialidocious', 'welkomwelkom', 'chutechutechute',
];
const RUNS = 'abcdefghijklmnopqrstuvwxyz abcdefghijklmnopqrstuvwxyz 01234567890123456789012345678901234567890123456789 zyxwvutsrqponmlkjihgfedcba 98765432109876543210987654321098765432109876543210';

/** Why this cannot be the master password, or nothing. No rules about symbols: length is what counts (NIST SP 800-63B-4). */
export function passwordProblem(master: string): string | undefined {
  const text = master.normalize('NFKC');
  if ([...text].length < SHORTEST) return `Use at least ${SHORTEST} characters. A few words that only you would put together work well.`;
  const low = text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  if (new Set(low).size < 5 || /^(.{1,8}?)\1+$/.test(low)) return 'This repeats itself too much.';
  if (RUNS.includes(low)) return 'This is a row of letters or digits.';
  // What is left when the well-known part is taken out has to stand by itself.
  if (KNOWN.some((k) => low.includes(k) && low.replace(k, '').length < 8)) return 'Many people use this one. Choose something of your own.';
  return undefined;
}
