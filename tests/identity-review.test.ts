// @vitest-environment node
/** Each of these was a real way to lose or leak something, found by an independent review. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecretClipboard } from '../src/main/identity/clipboard';
import { losses, read, write } from '../src/main/identity/exchange';
import { compare } from '../src/main/identity/exchange/compare';
import { Transfer } from '../src/main/identity/exchange/transfer';
import { Envelope, FromVault, serve, ServeDeps } from '../src/main/identity/serve';
import { IdentityVault, Item } from '../src/main/identity/vault';
import { ItemInput, VaultRequest } from '../src/shared/identity';

const MASTER = 'seven purple tea kettles', NEXT = 'nine quiet orange boats';
const KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const quick = { N: 2 ** 10, r: 8, p: 1 };
let dir: string, now: number;
const file = () => path.join(dir, 'identities.vault');
const make = () => new IdentityVault(dir, () => now, quick);
const login = (title: string, more: Partial<ItemInput> = {}): ItemInput => ({ kind: 'login', title, username: 'noor', password: `pass-${title}`, sites: [{ host: `${title.toLowerCase()}.example.com` }], ...more });
const titles = (v: IdentityVault) => v.list().map((i) => i.title).sort();

/** The file as another program holds it: every attempt fails for a while. */
const held = (times: number, what: 'readFileSync' | 'rmSync' | 'renameSync' | 'copyFileSync', which: (f: string) => boolean) => {
  const real = fs[what] as (...a: unknown[]) => unknown;
  let left = times;
  return vi.spyOn(fs, what).mockImplementation(((...a: unknown[]) => {
    if (which(String(a[0])) && left-- > 0) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
    return real(...a);
  }) as never);
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-review-'));
  now = 1_800_000_000_000;
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('a file that another program holds for a moment', () => {
  const two = () => {
    const v = make();
    v.create(MASTER);
    v.add(login('First'));
    v.add(login('Newest'));
    v.lock();
  };

  it('is waited for, not taken for damaged', () => {
    two();
    const v = make();
    held(2, 'readFileSync', (f) => f === file());
    v.unlock(MASTER);
    expect(titles(v)).toEqual(['First', 'Newest']);
    expect(v.state().restoredFrom).toBeUndefined();
  });

  it('gives "try again" when it stays held, never an older copy', () => {
    two();
    const v = make();
    held(1e9, 'readFileSync', (f) => f === file());
    expect(v.state().status).toBe('locked');
    expect(() => v.unlock(MASTER)).toThrow('in use');
    vi.restoreAllMocks();
    v.unlock(MASTER);
    expect(titles(v)).toEqual(['First', 'Newest']);
  });

  it('is not called damaged when there are no copies yet', () => {
    make().create(MASTER);
    held(1e9, 'readFileSync', (f) => f === file());
    expect(make().state().status).toBe('locked');
  });
});

it('keeps the file that did not open, whatever is saved after that', () => {
  const v = make();
  v.create(MASTER);
  v.add(login('First'));
  v.add(login('Newest'));
  const [sum, body] = fs.readFileSync(file(), 'utf8').split('\n');
  const f = JSON.parse(body);
  delete f.items[Object.keys(f.items)[0]];
  const harmed = JSON.stringify(f);
  fs.writeFileSync(file(), `${crypto.createHash('sha256').update(harmed).digest('hex')}\n${harmed}`);
  expect(sum).toHaveLength(64);
  const again = make();
  again.unlock(MASTER);
  expect(again.state().restoredFrom).toBeDefined();
  for (const t of ['A', 'B', 'C', 'D', 'E']) again.add(login(t));
  const aside = fs.readdirSync(dir).filter((n) => n.includes('.damaged-'));
  expect(aside).toHaveLength(1);
  expect(fs.readFileSync(path.join(dir, aside[0]), 'utf8')).toContain(harmed);
});

it('saves that fail while copying leave every copy where it was', () => {
  const v = make();
  v.create(MASTER);
  for (const t of ['A', 'B', 'C']) v.add(login(t));
  const copies = () => [1, 2, 3].map((n) => fs.readFileSync(`${file()}.${n}`, 'utf8'));
  const before = copies();
  held(1e9, 'copyFileSync', (f) => f === file());
  for (let i = 0; i < 2; i++) expect(() => v.add(login('Lost'))).toThrow();
  expect(copies()).toEqual(before);
});

describe('a new master password', () => {
  it('still gives its code when an old copy cannot be deleted yet, and deletes it later', () => {
    const v = make();
    v.create(MASTER);
    v.add(login('First'));
    held(1e9, 'rmSync', (f) => f.startsWith(file()));
    const code = v.setMaster(MASTER, NEXT);
    expect(code).toMatch(/^([A-Z2-7]{4}-){7}/);
    expect(fs.readdirSync(dir).length).toBeGreaterThan(1);
    vi.restoreAllMocks();
    const again = make();
    again.unlock(NEXT);
    expect(fs.readdirSync(dir)).toEqual(['identities.vault']);
  });
});

it('three saves that fail leave the copies as they were', () => {
  const v = make();
  v.create(MASTER);
  v.add(login('First'));
  v.add(login('Second'));
  const copies = () => [1, 2].map((n) => fs.readFileSync(`${file()}.${n}`, 'utf8'));
  const before = copies();
  held(1e9, 'renameSync', (f) => f.endsWith('.new'));
  for (let i = 0; i < 3; i++) expect(() => v.add(login('Lost'))).toThrow();
  vi.restoreAllMocks();
  expect(copies()[0]).toBe(fs.readFileSync(file(), 'utf8'));
  expect(copies()[1]).toBe(before[0]);
});

describe('bringing in two entries for one login', () => {
  const start = (csv: string) => {
    const v = make();
    v.create(MASTER);
    v.add(login('Mail', { password: 'P0' }));
    const from = path.join(dir, 'in.csv');
    fs.writeFileSync(from, csv);
    const t = new Transfer(v, () => now, quick);
    t.read(from);
    return { v, done: t.apply({ 0: 'theirs', 1: 'theirs' }, false) };
  };

  it('keeps every password', () => {
    const { v, done } = start('name,url,username,password\nMail,https://mail.example.com,noor,P1\nMail,https://mail.example.com,noor,P2\n');
    expect(v.all()).toMatchObject([{ password: 'P2', history: [{ password: 'P1' }, { password: 'P0' }] }]);
    expect(done.changed).toBe(1);
  });

  it('does not let a new note undo a new password', () => {
    const { v } = start('name,url,username,password,note\nMail,https://mail.example.com,noor,P1,\nMail,https://mail.example.com,noor,P0,hello\n');
    expect(v.all()).toMatchObject([{ password: 'P1', notes: 'hello', history: [{ password: 'P0' }] }]);
  });

  it('adds a website you did not have yet', () => {
    const { v } = start('type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Mail,"https://mail.example.com,https://m.example.org",,noor,P0,,,1,2,P\n');
    expect(v.all()[0].sites.map((s) => s.host)).toEqual(['mail.example.com', 'm.example.org']);
  });
});

describe('taking logins out', () => {
  const rich: ItemInput & { history: Array<{ password: string; until: number }> } = { ...login('Mail'), code: KEY, notes: 'hello', sites: [{ host: 'mail.example.com' }, { host: 'm.example.org' }], history: [{ password: 'older', until: 1_700_000_000_000 }] };
  it('says beforehand what a format has no place for', () => {
    const note: ItemInput = { kind: 'note', title: 'Wifi', notes: 'x' };
    expect(losses('chrome-csv', [rich, note])).toEqual(['1 key for one-time codes', 'the old passwords of 1 login', '1 separate note']);
    expect(losses('firefox-csv', [rich])).toEqual(['1 key for one-time codes', '1 note with a login', 'the names of 1 login', 'the old passwords of 1 login']);
    expect(losses('chute', [rich, note])).toEqual([]);
    expect(losses('bitwarden-json', [rich, note])).toEqual([]);
  });

  it.each(['chrome-csv', 'firefox-csv', 'apple-csv', '1password-csv', 'dashlane-csv', 'lastpass-csv'] as const)('%s gets every website', (format) => {
    const again = read(Buffer.from(write(format, [rich], 0).text));
    expect(again.items.flatMap((i) => i.sites!.map((s) => s.host))).toEqual(['mail.example.com', 'm.example.org']);
    expect(new Set(again.items.map((i) => i.password))).toEqual(new Set(['pass-Mail']));
  });

  it('Bitwarden also gets the old passwords', () => {
    expect(read(Buffer.from(write('bitwarden-json', [rich], 0).text)).items[0].history).toEqual(rich.history);
  });
});

describe('what other managers write', () => {
  const csv = (text: string) => read(Buffer.from(text));
  it('Dashlane’s older column for codes', () => expect(csv(`username,username2,username3,title,password,note,url,category,otpSecret\nnoor,,,Mail,pass,,https://mail.example.com,,${KEY}`).items[0]).toMatchObject({ code: KEY }));
  it('Bitwarden’s archive', () => {
    const head = 'folder,favorite,type,name,notes,fields,reprompt,archivedDate,login_uri,login_username,login_password,login_totp\n';
    const found = csv(`${head},,login,Mail,,,0,2026-01-02T00:00:00Z,https://mail.example.com,noor,pass,\n,,login,Shop,,,0,,https://shop.example.com,noor,pass,`);
    expect([found.archived.map((i) => [i.title, i.notes]), found.items.map((i) => i.title)]).toEqual([[['Mail', undefined]], ['Shop']]);
    expect(csv('{"encrypted":false,"items":[{"type":1,"name":"Mail","archivedDate":"2026-01-02","login":{"password":"x"}}]}').archived).toHaveLength(1);
  });
  it('KeePass attachments are named', () => {
    const xml = '<KeePassFile><Root><Group><Entry><String><Key>Title</Key><Value>Mail</Value></String><String><Key>Password</Key><Value>x</Value></String><Binary><Key>scan.pdf</Key><Value Ref="0"/></Binary></Entry></Group></Root></KeePassFile>';
    expect(csv(xml).skipped).toEqual([{ title: 'Mail', why: expect.stringContaining('scan.pdf') }]);
  });
  it('keeps two devices on one address apart', () => {
    const found = csv('name,url,username,password\nRouter,http://192.168.1.2:8080/,a,b\nNAS,http://192.168.1.2:5000/,a,c');
    expect(found.items.map((i) => i.sites![0].host)).toEqual(['192.168.1.2:8080', '192.168.1.2:5000']);
    expect(write('chrome-csv', found.items, 0).text).toContain('http://192.168.1.2:8080');
  });
  it('Bitwarden passwords are used as they are typed', () => {
    const password = 'ﬁne ½ day ™', salt = 'c2FsdHNhbHRzYWx0c2FsdA==';
    const base = crypto.pbkdf2Sync(password, salt, 5000, 32, 'sha256');
    const part = (info: string) => crypto.createHmac('sha256', base).update(info).update(Buffer.of(1)).digest();
    const seal = (plain: string) => {
      const iv = Buffer.alloc(16, 1), c = crypto.createCipheriv('aes-256-cbc', part('enc'), iv), ct = Buffer.concat([c.update(plain), c.final()]);
      return `2.${[iv, ct, crypto.createHmac('sha256', part('mac')).update(iv).update(ct).digest()].map((b) => b.toString('base64')).join('|')}`;
    };
    const text = JSON.stringify({ encrypted: true, passwordProtected: true, salt, kdfType: 0, kdfIterations: 5000, encKeyValidation_DO_NOT_EDIT: seal('x'), data: seal('{"items":[]}') });
    expect(read(Buffer.from(text), password).format).toBe('bitwarden-json');
  });
  it('compares thousands with thousands in a moment', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => ({ ...login(`S${i}`), id: String(i) }) as unknown as Item);
    const at = performance.now();
    expect(compare(many, many).every((c) => c.is === 'same')).toBe(true);
    expect(performance.now() - at).toBeLessThan(1500);
  });
});

describe('the vault process', () => {
  const run = (deps: Partial<ServeDeps> = {}) => {
    const v = make();
    let hear: (m: Envelope) => void = () => {};
    const waiting = new Map<number, (r: { ok: boolean; data?: any; error?: string }) => void>(), ticks: Array<() => void> = [];
    let id = 0;
    serve(v, { on: (fn) => (hear = fn), send: (m: FromVault) => void ('id' in m && waiting.get(m.id)!(m)) }, { now: () => now, every: (_ms, fn) => void ticks.push(fn), clipboard: { copy: async () => {}, clear: async () => {}, warmUp: () => {} }, fetch: (async () => new Response('')) as never, ...deps });
    return { v, tick: () => ticks.forEach((f) => f()), ask: (request: VaultRequest) => new Promise<{ ok: boolean; data?: any; error?: string }>((r) => (waiting.set(++id, r), hear({ id, request }))) };
  };

  it('remembers leaks until the password changes, also of strong passwords', async () => {
    const strong = 'k7RwQz#pTn4+Yb2=VcXa', hash = crypto.createHash('sha1').update(strong).digest('hex').toUpperCase();
    const { ask } = run({ fetch: (async (url: string) => new Response(url.endsWith(hash.slice(0, 5)) ? `${hash.slice(5)}:9` : '')) as never });
    await ask({ do: 'create', secret: MASTER });
    const { id } = (await ask({ do: 'add', item: login('Mail', { password: strong }) })).data;
    await ask({ do: 'leaks' });
    await ask({ do: 'change', id, patch: { title: 'Post' } });
    expect((await ask({ do: 'health' })).data).toEqual({ [id]: { weak: false, sameAs: [], leaks: 9 } });
    await ask({ do: 'change', id, patch: { password: 'Summer2024!' } });
    expect((await ask({ do: 'health' })).data).toEqual({ [id]: { weak: true, sameAs: [] } });
  });

  it('keeps a password it made, until it is in a login', async () => {
    const { ask, v } = run();
    await ask({ do: 'create', secret: MASTER });
    const made = (await ask({ do: 'generate', kind: 'characters' })).data as string;
    await ask({ do: 'lock' });
    expect(fs.readFileSync(file(), 'latin1')).not.toContain(made);
    await ask({ do: 'unlock', secret: MASTER });
    const list = await ask({ do: 'made' });
    expect(list.data).toEqual([{ id: expect.any(String), at: now }]);
    expect(fs.existsSync(`${file()}.1`)).toBe(false);
    await ask({ do: 'add', item: login('Mail', { password: made }) });
    expect((await ask({ do: 'made' })).data).toEqual([]);
    expect(v.all()).toHaveLength(1);
  });

  it('counts writing and making a password as use', async () => {
    const { ask, tick, v } = run();
    await ask({ do: 'create', secret: MASTER });
    for (const r of [{ do: 'touch' }, { do: 'generate', kind: 'words' }] as VaultRequest[]) {
      now += 9 * 60_000;
      tick();
      await ask(r);
    }
    now += 9 * 60_000;
    tick();
    expect(v.isOpen).toBe(true);
  });

  it('locks on time when the clock is set back, and does not make you wait for a year', async () => {
    let ticks = 0;
    const { ask, tick, v } = run({ ticks: () => ticks });
    await ask({ do: 'create', secret: MASTER });
    now -= 365 * 86_400_000;
    ticks += 11 * 60_000;
    tick();
    expect(v.isOpen).toBe(false);
    const w = new IdentityVault(dir, () => now, quick, () => ticks);
    for (let i = 0; i < 5; i++) expect(() => w.unlock('not this one at all')).toThrow('not the right');
    now -= 365 * 86_400_000;
    expect(() => w.unlock(MASTER)).toThrow('in 30 seconds');
    ticks += 31_000;
    w.unlock(MASTER);
  });

  it('answers a lock only when the clipboard is clean', async () => {
    let clean = false;
    const { ask } = run({ clipboard: { copy: async () => {}, clear: () => new Promise<void>((r) => setTimeout(() => ((clean = true), r()), 30)), warmUp: () => {} } });
    await ask({ do: 'create', secret: MASTER });
    await ask({ do: 'lock' });
    expect(clean).toBe(true);
  });
});

it('a copy that is still on its way when the vault locks does not stay on the clipboard', async () => {
  const sent: string[] = [];
  let finish: (mark: number) => void = () => {};
  const send = (p: { op: string }) => (sent.push(p.op), p.op === 'clipboard_secret' ? new Promise((r) => (finish = r)) : Promise.resolve(null));
  const board = new SecretClipboard('win32', { send, ensure: async () => {}, dispose: () => {} } as never);
  const copying = board.copy('planted');
  const clearing = board.clear();
  finish(7);
  await Promise.all([copying, clearing]);
  expect(sent).toEqual(['clipboard_secret', 'clipboard_clear']);
});
