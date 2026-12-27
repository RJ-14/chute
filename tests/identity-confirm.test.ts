// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { codeIn, fromMail, fromTexts, Mail } from '../src/main/identity/confirm';
import { isForSigningIn, NEWS, readForm, submitOf, TERMS, valueFor } from '../src/main/identity/form';
import { linksOf, mailHost } from '../src/main/identity/mail';
import { recentTexts, unpack } from '../src/main/identity/texts';
import { Slot } from '../src/shared/person';

const field = (name: string, kind: 'text' | 'password' = 'text', width = 200) => ({ ref: name, kind, name, empty: true, focused: false, bounds: { x: 0, y: 0, width, height: 20 } });
const mail = (m: Partial<Mail>): Mail => ({ from: 'no-reply@example.com', subject: '', text: '', links: [], at: 100, ...m });

describe('the code in a message', () => {
  it.each([
    ['Your code is 482913', '482913'], ['482 913 is your Example verification code', '482913'], ['G-482913 is your Google verification code.', '482913'], ['Gebruik code 4829 om je aanmelding te bevestigen', '4829'],
    ['Your verification code: AB12CD\nExpires in 10 minutes', 'AB12CD'], ['Example © 2026. Enter code 123456 within 15 minutes', '123456'], ['Order 99812345 of 2026-12-26. Your code is 7741 for signing in at the shop today, thank you for waiting so patiently and reading this.', undefined],
    ['Total: € 1234.50', undefined], ['See you in 2026', undefined], ['Codes: 111111 or 222222', undefined], ['Call +31 20 1234567', undefined],
  ])('%s', (text, code) => expect(codeIn(text)).toBe(code));
});

describe('confirming by mail', () => {
  it('takes a code or a link, only from this site and only from after the sign-up', () => {
    const link = { url: 'https://accounts.example.com/verify?token=abc', words: 'Confirm your email' };
    expect(fromMail([mail({ subject: 'Your code is 482913' })], 'www.example.com', 50)).toEqual({ code: '482913' });
    expect(fromMail([mail({ subject: 'Your code is 482913', at: 40 })], 'example.com', 50)).toBeUndefined();
    expect(fromMail([mail({ from: 'x@other.net', subject: 'Your code is 482913' })], 'example.com', 50)).toBeUndefined();
    expect(fromMail([mail({ from: 'mail@sender.net', fromName: 'Example', text: 'Your code is 482913' })], 'example.com', 50)).toEqual({ code: '482913' });
    expect(fromMail([mail({ links: [link, { url: 'https://example.com/unsubscribe?token=1', words: 'Unsubscribe' }] })], 'example.com', 50)).toEqual({ link: link.url });
  });
  it.each([
    ['another site', 'https://evil.net/verify?token=1'], ['a look-alike', 'https://example.com.evil.net/verify'], ['not secure', 'http://example.com/verify'], ['a script', 'javascript:verify()'],
  ])('leaves a link to %s to the user', (_n, url) => expect(fromMail([mail({ links: [{ url, words: 'Verify' }] })], 'example.com', 50)).toBeUndefined());
  it('two different links leave the choice to the user', () => {
    expect(fromMail([mail({ links: ['a', 'b'].map((t) => ({ url: `https://example.com/verify/${t}`, words: 'Verify' })) })], 'example.com', 50)).toBeUndefined();
  });
  it('a link only from the site itself; a mail that merely names it can only give a code', () => {
    expect(fromMail([mail({ from: 'x@other.net', fromName: 'Example', links: [{ url: 'https://example.com/verify?token=1', words: 'Verify' }] })], 'example.com', 50)).toBeUndefined();
  });
  it('a mail made to be slow is not slow', () => {
    const start = performance.now();
    for (const evil of ['<a ', '<a href="x">', '<style ', '<a href="x"><style ', '<', '<a href=', '<!--']) linksOf(evil.repeat(400_000 / evil.length), '');
    fromMail([mail({ links: [{ url: `https://example.com/${'complete'.repeat(40_000)}`, words: 'complete'.repeat(20) }] })], 'example.com', 0);
    expect(performance.now() - start).toBeLessThan(1500);
  });
  it('reads links from both kinds of mail, and knows the servers', () => {
    expect(linksOf('<a class="b" href="https://e.com/v?a=1&amp;b=2"><b>Verify</b> now</a>', '')).toEqual([{ url: 'https://e.com/v?a=1&b=2', words: 'Verify now' }]);
    expect(linksOf('', 'Confirm here: https://e.com/confirm/x.')[0].url).toBe('https://e.com/confirm/x');
    expect([mailHost('a@gmail.com'), mailHost('a@me.com'), mailHost('a@own.nl')]).toEqual(['imap.gmail.com', 'imap.mail.me.com', undefined]);
    expect(() => mailHost('a@hotmail.com')).toThrow(/Microsoft/);
  });
});

describe('confirming by phone', () => {
  it('takes the message that names the site, or the only code there is', () => {
    const texts = [{ text: 'Bank code 111111', at: 90 }, { text: 'Example: your code is 222222', at: 80 }];
    expect(fromTexts(texts, 'example.com', 50)).toBe('222222');
    expect(fromTexts(texts, 'other.com', 50)).toBeUndefined();
    expect(fromTexts([texts[0]], 'other.com', 50)).toBe('111111');
    expect(fromTexts(texts, 'example.com', 85)).toBe('111111');
  });
  it('reads Messages on a Mac, packed text included; says which permission is missing; nothing elsewhere', async () => {
    const words = 'Your code is 482913 ☕';
    const packed = (s: string, len: Buffer) => Buffer.concat([Buffer.from('streamtyped…NSString'), Buffer.from([1, 0x94, 0x84, 1, 0x2b]), len, Buffer.from(s), Buffer.from([0x86])]).toString('hex');
    expect(unpack(packed(words, Buffer.from([Buffer.byteLength(words)])))).toBe(words);
    expect(unpack(packed('x'.repeat(300), Buffer.from([0x81, 0x2c, 0x01])))).toHaveLength(300);
    const since = Date.UTC(2026, 11, 26);
    let asked: string[] = [];
    const rows = [{ text: null, packed: packed(words, Buffer.from([Buffer.byteLength(words)])), ms: since + 5000 - Date.UTC(2001, 0, 1) }];
    expect(await recentTexts(since, 'darwin', async (_c, args) => ((asked = args), JSON.stringify(rows)))).toEqual([{ text: words, at: since + 5000 }]);
    expect(asked.slice(0, 2)).toEqual(['-readonly', '-json']);
    expect(asked[3]).toMatch(/date > \d{18} /);
    await expect(recentTexts(since, 'darwin', async () => Promise.reject(new Error('Error: unable to open database: authorization denied')))).rejects.toThrow('Full Disk Access');
    expect(await recentTexts(since, 'win32')).toBeUndefined();
  });
});

describe('reading a form', () => {
  it.each<[string, Slot]>([
    ['First name', 'given'], ['Voornaam', 'given'], ['Achternaam', 'family'], ['Full name', 'name'], ['Naam', 'name'], ['E-mailadres', 'email'], ['Username', 'handle'], ['Mobile number', 'phone'], ['Date of birth (MM/DD/YYYY)', 'birthday'],
    ['Day', 'day'], ['Month', 'month'], ['Year', 'year'], ['ZIP code', 'postal'], ['Postcode', 'postal'], ['Huisnummer', 'houseNumber'], ['Street', 'streetName'], ['Address', 'street'], ['Woonplaats', 'city'], ['Country', 'country'], ['Company name', 'company'],
  ])('%s', (name, slot) => expect(readForm([field(name)]).slots[0]?.slot).toBe(slot));
  it('keeps passwords, codes, unknown questions and cards apart', () => {
    const form = readForm([field('Search'), field('Email'), field('Password', 'password'), field('Repeat password', 'password'), field('Favourite colour'), field('Promo code')]);
    expect([form.slots.length, form.passwords.length, form.unknown.map((f) => f.name), form.code, form.money]).toEqual([1, 2, ['Favourite colour'], undefined, false]);
    expect(readForm([field('Enter the code we sent to your email')]).code).toBeDefined();
    expect(readForm(Array.from({ length: 6 }, (_, i) => field(`Digit ${i}`, 'text', 40))).code?.name).toBe('Digit 0');
    expect(readForm([field('Card number')])).toMatchObject({ money: true, unknown: [], slots: [] });
  });
  it('writes each detail as the field wants it', () => {
    const p = { id: '1', label: 'Me', given: 'Ada', family: 'Lovelace', birthday: '1990-02-05', street: 'Damrak 1a' };
    expect((['name', 'day', 'month', 'year', 'streetName', 'houseNumber'] as Slot[]).map((s) => valueFor(s, p))).toEqual(['Ada Lovelace', '5', '2', '1990', 'Damrak', '1a']);
    expect(['Birthday', 'Birthday (MM/DD/YYYY)', 'YYYY-MM-DD birth'].map((n) => valueFor('birthday', p, n))).toEqual(['05-02-1990', '02/05/1990', '1990-02-05']);
  });
  it('finds the button, never "with Google"; tells terms from newsletters and signing in from signing up', () => {
    const b = (name: string, enabled = true) => ({ role: 'Button', name, enabled });
    expect(submitOf([b('Continue with Google'), b('Create account'), b('Help')])?.name).toBe('Create account');
    expect(submitOf([b('Create account', false), b('Pay now')])).toBeUndefined();
    for (const news of ['I agree to receive emails about products', 'I agree to be contacted by phone and SMS', 'Ik ga akkoord met het ontvangen van commerciële e-mails', 'I accept personalised advertising and profiling']) expect([news, TERMS.test(news), NEWS.test(news)]).toEqual([news, false, true]);
    expect(['Place of birth', 'Country of birth', 'Geboorteplaats'].map((n) => readForm([field(n)]).slots)).toEqual([[], [], []]);
    expect([TERMS.test('I agree to the Terms'), NEWS.test('Send me offers and news'), TERMS.test('Ik ga akkoord met de voorwaarden')]).toEqual([true, true, true]);
    const form = readForm([field('Email'), field('Password', 'password')]);
    expect([isForSigningIn(form, [b('Log in')]), isForSigningIn(form, [b('Sign up')])]).toEqual([true, false]);
  });
});
