// @vitest-environment node
import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { codeAt, readCode } from '../src/main/identity/codes';
import { newPassword } from '../src/main/identity/generate';
import { health, isWeak, leaked } from '../src/main/identity/health';
import { WORDS } from '../src/main/identity/words';

describe('one-time codes', () => {
  const key = (n: number) => Buffer.from('1234567890'.repeat(7).slice(0, n));
  // RFC 6238, appendix B.
  it.each([
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ])('at %i s', (s, sha1, sha256, sha512) => {
    const at = (hash: 'sha1' | 'sha256' | 'sha512', n: number) => codeAt({ secret: key(n), hash, digits: 8, period: 30 }, s * 1000).code;
    expect([at('sha1', 20), at('sha256', 32), at('sha512', 64)]).toEqual([sha1, sha256, sha512]);
  });

  it('reads a key with spaces and small letters, and a whole address', () => {
    const bare = readCode('gezd gnbv-gy3t qojq GEZD gnbv gy3t qojq');
    expect(bare.secret.toString()).toBe('12345678901234567890');
    expect(codeAt(bare, 59_000)).toEqual({ code: '287082', secondsLeft: 1 });
    expect(readCode('otpauth://totp/Site:me?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA256&digits=8&period=60')).toMatchObject({ hash: 'sha256', digits: 8, period: 60 });
  });

  it.each(['', '123456', 'not a key!', 'otpauth://hotp/x?secret=GEZDGNBVGY3TQOJQ&counter=1', 'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&digits=99', 'otpauth://totp/x'])('refuses "%s" with a sentence', (raw) => {
    expect(() => readCode(raw)).toThrow(/one-time code/);
  });
});

describe('new passwords', () => {
  it('have the right length, every kind of character, and never repeat', () => {
    const made = Array.from({ length: 10_000 }, () => newPassword('characters'));
    expect(new Set(made).size).toBe(made.length);
    expect(made.every((p) => p.length === 20 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p) && !/[IlO01]/.test(p))).toBe(true);
  });

  it('of words are long enough to stand by themselves', () => {
    const words = newPassword('words').split('-');
    expect(words.every((w) => WORDS.includes(w))).toBe(true);
    expect(words.length * Math.log2(WORDS.length)).toBeGreaterThan(65);
    expect(WORDS.every((w) => /^[a-z]{3,11}$/.test(w))).toBe(true);
  });
});

describe('what needs attention', () => {
  it('names weak and reused passwords', () => {
    const good = newPassword('characters');
    expect(health([{ id: 'a', password: good }, { id: 'b', password: good }, { id: 'c', password: 'Summer2024!' }, { id: 'd', password: newPassword('characters') }, { id: 'e' }])).toEqual({
      a: { weak: false, sameAs: ['b'] },
      b: { weak: false, sameAs: ['a'] },
      c: { weak: true, sameAs: [] },
    });
  });

  it('does not call its own passwords weak', () => {
    for (let i = 0; i < 5000; i++) for (const p of [newPassword('characters'), newPassword('words'), newPassword('characters', 12)]) expect(isWeak(p)).toBe(false);
  });

  it('draws again when chance makes a password that looks like a word with something behind it', () => {
    const all = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!#%+:=?@-_*';
    const drawn = [...'Rabbitsun23#', ...'r2Tq#w9Kx+mD'].map((c) => all.indexOf(c));
    const chance = vi.spyOn(crypto, 'randomInt').mockImplementation((() => drawn.shift()!) as never);
    try {
      expect(newPassword('characters', 12)).toBe('r2Tq#w9Kx+mD');
    } finally {
      chance.mockRestore();
    }
  });

  it('asks about leaks with five characters of a fingerprint and nothing else', async () => {
    const hash = crypto.createHash('sha1').update('planted-pass').digest('hex').toUpperCase();
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(`${'0'.repeat(35)}:0\r\n${hash.slice(5)}:42\r\n`));
    expect(await leaked('planted-pass', fetch as never)).toBe(42);
    expect(await leaked('another one', fetch as never)).toBe(0);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(init).toMatchObject({ headers: { 'Add-Padding': 'true' } });
    expect(Object.keys(init).sort()).toEqual(['headers', 'signal']);
  });
});
