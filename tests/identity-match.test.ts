// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { matching } from '../src/main/identity/match';
import { FocusIdentity } from '../src/main/os/driver';
import { AppRef, ItemView, Site } from '../src/shared/identity';

const login = (id: string, sites: Site[] = [], apps: AppRef[] = []): ItemView =>
  ({ id, kind: 'login', title: id, username: 'ada@example.com', sites, apps, hasPassword: true, hasCode: false, hasNotes: false, createdAt: 0, changedAt: 0 });
const page = (top: string, more: Partial<FocusIdentity> & { frame?: string } = {}): FocusIdentity =>
  ({ app: { name: 'Google Chrome', id: 'chrome', publisher: 'Google LLC', browser: true }, page: { top, frame: more.frame ?? top }, fields: [], ...(more.disagree ? { disagree: true } : {}) });
const app = (id: string, publisher?: string, name = id): FocusIdentity => ({ app: { name, id, publisher, browser: false }, fields: [] });

const mine = login('mine', [{ host: 'example.com', always: true }]);

describe('A login is only used where it belongs', () => {
  it.each<[string, string, 'sure' | 'asks' | 'none' | RegExp]>([
    ['the same place', 'https://example.com/login', 'sure'],
    ['with www, capitals and a dot at the end', 'https://WWW.Example.COM./x', 'sure'],
    ['another subdomain', 'https://id.example.com/', 'asks'],
    ['another port', 'https://example.com:8443/', 'asks'],
    ['the name in front of another site', 'https://example.com.evil.net/', 'none'],
    ['the name before an @', 'https://example.com@evil.net/', 'none'],
    ['a digit for a letter', 'https://examp1e.com/', 'none'],
    ['a Cyrillic letter', 'https://ex\u0430mple.com/', 'none'],
    ['the same in punycode', 'https://xn--exmple-4nf.com/', 'none'],
    ['an address in numbers', 'https://93.184.216.34/', 'none'],
    ['not secure', 'http://example.com/', /not secure/],
    ['a page inside an address', 'data:text/html,<input type=password>', /not secure/],
    ['nothing known', 'unknown:', /not secure/],
  ])('%s', (_name, address, wanted) => {
    const { matches, no } = matching([mine], page(address));
    if (wanted instanceof RegExp) expect([matches, no]).toEqual([[], expect.stringMatching(wanted)]);
    else expect([matches.length, matches[0]?.sure, no]).toEqual([wanted === 'none' ? 0 : 1, wanted === 'none' ? undefined : wanted === 'sure', undefined]);
  });

  it('two people on one hosting site are two sites', () => {
    expect(matching([login('a', [{ host: 'a.github.io' }])], page('https://b.github.io/')).matches).toEqual([]);
  });

  it('on this computer itself http is fine, with the same port', () => {
    const local = login('local', [{ host: 'localhost:3000', always: true }]);
    expect(matching([local], page('http://localhost:3000/')).matches[0].sure).toBe(true);
    expect(matching([local], page('http://localhost:4000/')).matches).toEqual([]);
  });

  it('a frame of another site: its own login, asked with both names, never that of the page around it', () => {
    const where = page('https://shop.test.nl/', { frame: 'https://example.com/login' });
    const { matches } = matching([mine, login('shop', [{ host: 'shop.test.nl', always: true }])], where);
    expect(matches.map((m) => [m.login.id, m.sure])).toEqual([['mine', false]]);
    expect(matches[0].note).toMatch(/example\.com.*shop\.test\.nl/);
    expect(matching([mine], page('https://example.com/', { frame: 'http://example.com/' })).no).toMatch(/not secure/);
    expect(matching([mine], page('http://evil.net/', { frame: 'https://example.com/' })).no).toMatch(/not secure/);
  });

  it('nothing when the page and the address bar say different things, or the browser is not a real one', () => {
    expect(matching([mine], page('https://example.com/', { disagree: true }))).toEqual({ matches: [], no: expect.stringMatching(/which site/) });
    expect(matching([mine], app('chrome', undefined, 'Google Chrome')).no).toMatch(/browser/);
    expect(matching([mine], { ...page('https://example.com/'), page: undefined }).matches).toEqual([]);
  });

  it('sites of one owner share a login, and ask', () => {
    const google = login('g', [{ host: 'accounts.google.com', always: true }]);
    expect(matching([google], page('https://www.youtube.com/')).matches[0]).toMatchObject({ sure: false });
    expect(matching([google], page('https://sites.googleusercontent.com/')).matches).toEqual([]);
  });

  it('an app counts by its maker and id; Apple logins also fit apps of Apple', () => {
    const steam = login('steam', [], [{ publisher: 'Valve Corp.', id: 'steam', name: 'Steam', always: true }]);
    expect(matching([steam], app('steam', 'Valve Corp.')).matches[0].sure).toBe(true);
    expect(matching([steam], app('steam', 'Evil Ltd')).matches).toEqual([]);
    expect(matching([steam], app('steam')).no).toMatch(/who made/);
    const apple = login('apple', [{ host: 'icloud.com', always: true }]);
    expect(matching([apple], app('com.apple.dt.Xcode', 'Apple')).matches[0]).toMatchObject({ sure: false });
    expect(matching([apple], app('steam', 'Valve Corp.')).matches).toEqual([]);
  });

  it('notes and empty logins never fit; the exact place comes first', () => {
    const near = login('near', [{ host: 'id.example.com' }]);
    expect(matching([{ ...mine, kind: 'note' }, { ...mine, hasPassword: false }], page('https://example.com/')).matches).toEqual([]);
    expect(matching([mine, near], page('https://id.example.com/')).matches.map((m) => m.login.id)).toEqual(['near', 'mine']);
  });
});
