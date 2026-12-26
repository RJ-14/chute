// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VaultClient } from '../src/main/identity/client';
import { NeedsPassword, read, write } from '../src/main/identity/exchange';
import { parseCsv } from '../src/main/identity/exchange/csv';
import { Transfer } from '../src/main/identity/exchange/transfer';
import { IdentityVault } from '../src/main/identity/vault';
import { ExportFormat, ImportPreview, ItemInput } from '../src/shared/identity';

const quick = { N: 2 ** 10, r: 8, p: 1 };
const KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const from = (text: string, password?: string) => read(Buffer.from(text), password, quick);

/** A zip with one file, as other programs make them. */
function zip(name: string, body: Buffer): Buffer {
  const packed = zlib.deflateRawSync(body), n = Buffer.from(name);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(n.length, 26);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(n.length, 28);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + n.length + packed.length, 16);
  return Buffer.concat([local, n, packed, central, n, end]);
}

describe('files of other managers', () => {
  const site = [{ host: 'mail.example.com' }];
  // Made up after what each manager writes; none of these is a real export.
  it.each([
    ['chrome-csv', 'name,url,username,password,note\nmail.example.com,https://mail.example.com/login,noor,"p,a""ss","two\nlines"\n', { title: 'mail.example.com', username: 'noor', password: 'p,a"ss', notes: 'two\nlines', sites: site }],
    ['firefox-csv', '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\r\n"https://mail.example.com","noor","pass",,"https://mail.example.com","{x}","1","2","3"', { title: 'mail.example.com', username: 'noor', password: 'pass', sites: site }],
    ['apple-csv', `Title,URL,Username,Password,Notes,OTPAuth\nMail (noor),https://mail.example.com/,noor,pass,,otpauth://totp/x?secret=${KEY}`, { title: 'Mail (noor)', username: 'noor', password: 'pass', code: `otpauth://totp/x?secret=${KEY}`, sites: site }],
    ['lastpass-csv', `url,username,password,totp,extra,name,grouping,fav\nhttps://mail.example.com,noor,pass,${KEY},hello,Mail,Work,0`, { title: 'Mail', username: 'noor', password: 'pass', code: KEY, notes: 'hello', sites: site }],
    ['dashlane-csv', 'username,username2,username3,title,password,note,url,category,otpUrl\nnoor,noor2,,Mail,pass,,https://mail.example.com,,', { title: 'Mail', username: 'noor', password: 'pass', notes: 'username2: noor2', sites: site }],
    ['proton-csv', 'type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Mail,"https://mail.example.com,https://m.example.com",noor@example.com,,pass,,,1,2,Personal', { title: 'Mail', username: 'noor@example.com', password: 'pass', sites: [...site, { host: 'm.example.com' }] }],
    ['1password-csv', 'Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nMail,https://mail.example.com,noor,pass,,false,false,,hello', { title: 'Mail', username: 'noor', password: 'pass', notes: 'hello', sites: site }],
    ['bitwarden-csv', 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Mail,,PIN: 1,0,https://mail.example.com,noor,pass,', { title: 'Mail', username: 'noor', password: 'pass', notes: 'fields: PIN: 1', sites: site }],
    ['other-csv', '\uFEFFAccount;Website;Login;Wachtwoord;Kleur\nMail;mail.example.com;noor;pass;blauw', { title: 'Mail', username: 'noor', password: 'pass', notes: 'Kleur: blauw', sites: site }],
  ])('reads %s', (format, text, item) => {
    const found = from(text);
    expect(found.format).toBe(format);
    expect(found.items).toEqual([{ kind: 'login', ...item }]);
    expect(found.skipped).toEqual([]);
  });

  it('reads notes of LastPass, skips cards, and keeps a key it does not understand in the note', () => {
    expect(from('url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,,,secret text,Wifi,,0').items).toEqual([{ kind: 'note', title: 'Wifi', notes: 'secret text', sites: [] }]);
    const proton = from('type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\ncreditCard,Visa,,,,,,,1,2,P\nlogin,Mail,,,noor,pass,,steam://ABC,1,2,P');
    expect(proton.skipped).toEqual([{ title: 'Visa', why: expect.stringContaining('not this kind') }]);
    expect(proton.items).toEqual([{ kind: 'login', title: 'Mail', username: 'noor', password: 'pass', notes: 'Key for one-time codes: steam://ABC', sites: [] }]);
  });

  it('reads 1PUX: fields of your own, codes, old passwords, and the archive apart', () => {
    const item = (title: string, more: object) => ({ categoryUuid: '001', state: 'active', overview: { title, url: 'https://mail.example.com', urls: [{ label: '', url: 'https://mail.example.com' }, { label: '', url: 'https://m.example.com' }] }, ...more });
    const data = { accounts: [{ vaults: [{ items: [
      item('Mail', { details: {
        loginFields: [{ value: 'noor', designation: 'username' }, { value: 'pass', designation: 'password' }], notesPlain: 'hello', passkey: {}, passwordHistory: [{ value: 'older', time: 1_700_000_000 }],
        sections: [{ fields: [{ title: 'one-time password', value: { totp: `otpauth://totp/x?secret=${KEY}` } }, { title: 'PIN', value: { concealed: '1234' } }] }],
      } }),
      item('Old', { state: 'archived', details: { loginFields: [{ value: 'x', designation: 'password' }] } }),
      item('Visa', { categoryUuid: '002', details: {} }),
    ] }] }] };
    const found = read(zip('export.data', Buffer.from(JSON.stringify(data))));
    expect(found).toMatchObject({ format: '1pux', passkeys: 1, skipped: [{ title: 'Visa' }], archived: [{ title: 'Old', password: 'x' }] });
    expect(found.items).toEqual([{ kind: 'login', title: 'Mail', username: 'noor', password: 'pass', code: `otpauth://totp/x?secret=${KEY}`, notes: 'hello\nPIN: 1234', sites: [...site, { host: 'm.example.com' }], history: [{ password: 'older', until: 1_700_000_000_000 }] }]);
  });

  it('reads KeePass, without its history and its bin', () => {
    const entry = (title: string, more = '') => `<Entry><String><Key>Title</Key><Value>${title}</Value></String><String><Key>UserName</Key><Value>noor</Value></String><String><Key>Password</Key><Value ProtectInMemory="True">a&lt;b&#x26;c</Value></String><String><Key>URL</Key><Value>https://mail.example.com</Value></String>${more}</Entry>`;
    const xml = `<?xml version="1.0"?><!-- x --><KeePassFile><Meta><RecycleBinUUID>BIN</RecycleBinUUID></Meta><Root><Group><UUID>A</UUID><Name>Top</Name>${entry('Mail', `<String><Key>PIN</Key><Value><![CDATA[<12>]]></Value></String><String><Key>otp</Key><Value>${KEY}</Value></String><History>${entry('Older')}</History>`)}<Group><UUID>BIN</UUID>${entry('Gone')}</Group></Group></Root></KeePassFile>`;
    expect(from(xml).items).toEqual([{ kind: 'login', title: 'Mail', username: 'noor', password: 'a<b&c', code: KEY, notes: 'PIN: <12>', sites: site }]);
  });

  it('reads the FIDO format, counts passkeys and names what it leaves', () => {
    const f = (value: string) => ({ fieldType: 'string', value });
    const found = from(JSON.stringify({ version: { major: 1, minor: 0 }, accounts: [{ items: [
      { title: 'Mail', scope: { urls: ['https://mail.example.com'] }, credentials: [{ type: 'basic-auth', username: f('noor'), password: f('pass') }, { type: 'totp', secret: KEY, period: 30, digits: 6, algorithm: 'sha1' }, { type: 'passkey' }, { type: 'note', content: f('hello') }] },
      { title: 'House', credentials: [{ type: 'wifi' }] },
    ] }] }));
    expect(found).toMatchObject({ format: 'cxf', passkeys: 1, skipped: [{ title: 'House', why: expect.stringContaining('wifi') }], items: [{ title: 'Mail', username: 'noor', password: 'pass', notes: 'hello', sites: site }] });
    expect(found.items).toHaveLength(1);
  });
});

describe('Bitwarden', () => {
  it('opens a protected export only with its password', () => {
    const text = write('bitwarden-json', [{ kind: 'login', title: 'Mail', username: 'noor', password: 'planted' }], 0, 'file password').text;
    expect(text).not.toContain('planted');
    expect(() => from(text)).toThrow(NeedsPassword);
    expect(() => from(text, 'another')).toThrow('not the password of this file');
    expect(from(text, 'file password').items).toMatchObject([{ title: 'Mail', password: 'planted' }]);
  }, 20_000);

  // Calculated here a second time, from the description and with other functions, so a mistake cannot hide in both directions.
  it('derives its keys as described: PBKDF2 over the written salt, then HKDF-Expand', () => {
    const salt = Buffer.alloc(16, 7).toString('base64');
    const base = crypto.pbkdf2Sync('pw', Buffer.from(salt, 'utf8'), 5000, 32, 'sha256');
    const expand = (info: string) => crypto.createHmac('sha256', base).update(Buffer.concat([Buffer.from(info), Buffer.from([1])])).digest();
    const seal = (plain: string) => {
      const iv = Buffer.alloc(16, 3), c = crypto.createCipheriv('aes-256-cbc', expand('enc'), iv);
      const ct = Buffer.concat([c.update(plain), c.final()]);
      return `2.${iv.toString('base64')}|${ct.toString('base64')}|${crypto.createHmac('sha256', expand('mac')).update(Buffer.concat([iv, ct])).digest('base64')}`;
    };
    const file = { encrypted: true, passwordProtected: true, salt, kdfType: 0, kdfIterations: 5000, encKeyValidation_DO_NOT_EDIT: seal('x'), data: seal('{"items":[{"type":1,"name":"Mail","login":{"password":"pass","fido2Credentials":[{}]}},{"type":3,"name":"Visa"}]}') };
    expect(from(JSON.stringify(file), 'pw')).toMatchObject({ passkeys: 1, skipped: [{ title: 'Visa' }], items: [{ title: 'Mail', password: 'pass' }] });
    expect(() => from(JSON.stringify({ ...file, kdfType: 1 }), 'pw')).toThrow('Argon2id');
    expect(() => from(JSON.stringify({ ...file, kdfIterations: 1e12 }), 'pw')).toThrow('damaged');
    expect(() => from(JSON.stringify({ ...file, passwordProtected: undefined }))).toThrow('Password protected');
  });
});

describe('out and in again', () => {
  const items: ItemInput[] = [
    { kind: 'login', title: 'Mail, "work"', username: 'noor@example.com', password: ' spaces, "quotes" & <tags> é日 ', code: KEY, notes: 'line one\r\nline; two', sites: [{ host: 'mail.example.com' }] },
    { kind: 'login', title: '=1+1', username: '-noor', password: '@sum', sites: [{ host: 'localhost:4000' }] },
  ];
  const note: ItemInput = { kind: 'note', title: 'Wifi', notes: 'planted-note', sites: [] };
  it.each<[ExportFormat, string | undefined, string[]]>([
    ['chute', 'seven purple tea kettles', []], ['bitwarden-json', undefined, []], ['keepass-xml', undefined, []], ['cxf', undefined, []], ['chrome-csv', undefined, ['code']], ['apple-csv', undefined, []], ['lastpass-csv', undefined, []],
    ['firefox-csv', undefined, ['code', 'notes', 'title']], ['1password-csv', undefined, []], ['proton-csv', undefined, []], ['bitwarden-csv', undefined, []], ['dashlane-csv', undefined, []],
  ])('%s keeps everything it has a place for', (format, password, without) => {
    const { text, left } = write(format, [...items, note], 0, password, quick);
    const again = read(Buffer.from(text), password, quick);
    expect(again.format).toBe(format);
    const bare = (i: ItemInput) => ({ kind: i.kind, title: without.includes('title') ? '' : i.title, username: i.username, password: i.password, sites: i.sites, code: without.includes('code') ? undefined : /secret=(\w+)/.exec(i.code ?? '')?.[1] ?? i.code, notes: without.includes('notes') ? undefined : i.notes });
    expect(again.items.map(bare)).toEqual([...items, ...(left ? [] : [note])].map(bare));
    expect(again.items.length + left).toBe(3);
  });
});

describe('files that are not what they say', () => {
  it.each([
    ['a login page', '<html><body>Sign in</body></html>', 'does not recognize'],
    ['a document type', '<!DOCTYPE x [<!ENTITY a "aaaa">]><KeePassFile>&a;</KeePassFile>', 'cannot read'],
    ['XML cut off', '<KeePassFile><Root><Group>', 'halfway'],
    ['CSV cut off', 'name,url,username,password\n"a', 'halfway'],
    ['a list without passwords', 'name,phone\nTom,123', 'no column with passwords'],
    ['other JSON', '{"a":1}', 'does not recognize'],
    ['JSON cut off', '{"encrypted":', 'damaged'],
    ['nothing', '', 'no column with passwords'],
  ])('refuses %s with a sentence', (_what, text, why) => expect(() => from(text)).toThrow(why));

  it('refuses a zip that grows without end, and one that is damaged', () => {
    const bomb = zip('export.data', Buffer.alloc(210 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(() => read(bomb)).toThrow('too large');
    expect(() => read(bomb.subarray(0, 2000))).toThrow('damaged');
    expect(() => read(zip('other.txt', Buffer.from('x')))).toThrow('does not recognize');
  });

  it('reads long and strange CSV without trouble', () => {
    expect(parseCsv('a,b\r\n\r\n"x""y",\n,"1\r\n2"')).toEqual([['a', 'b'], ['x"y', ''], ['', '1\r\n2']]);
    const many = `name,url,username,password\n${'x,https://e.example.com,u,p\n'.repeat(20_001)}`;
    expect(() => from(many)).toThrow('more than 20,000');
  });
});

describe('bringing it into the vault', () => {
  const MASTER = 'seven purple tea kettles';
  let dir: string, vault: IdentityVault, transfer: Transfer;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-move-'));
    vault = new IdentityVault(path.join(dir, 'v'), () => 5000, quick);
    vault.create(MASTER);
    vault.addAll([
      { kind: 'login', title: 'My mail', username: 'noor', password: 'mine', notes: 'my note', sites: [{ host: 'mail.example.com', always: true }] },
      { kind: 'login', title: 'Shop', username: 'noor', password: 'same', sites: [{ host: 'shop.example.org' }] },
    ]);
    transfer = new Transfer(vault, () => 5000, quick);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, text: string) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const CSV = 'name,url,username,password\nMail,https://mail.example.com/x,Noor,planted-theirs\nShop,https://shop.example.org,noor,same\nForum,https://forum.example.net,noor,planted-new\nForum,https://forum.example.net,noor,planted-new\n';

  it('shows what is new, the same and different, without a value, and changes nothing yet', () => {
    const found = transfer.read(put('a.csv', CSV)) as Extract<ImportPreview, { fresh: number }>;
    expect(found).toMatchObject({ format: 'chrome-csv', experimental: true, fresh: 1, same: 2, different: [{ index: 0, title: 'Mail', fields: ['password'] }] });
    expect(JSON.stringify(found)).not.toMatch(/planted|mine/);
    expect(vault.list()).toHaveLength(2);
  });

  it.each([['mine', ['mine', 'same', 'planted-new']], ['theirs', ['planted-theirs', 'same', 'planted-new']], ['both', ['mine', 'same', 'planted-theirs', 'planted-new']], [undefined, ['mine', 'same', 'planted-new']]] as const)('answer %s', (answer, passwords) => {
    const file = put('a.csv', CSV);
    transfer.read(file);
    expect(transfer.apply(answer ? { 0: answer } : {}, false)).toMatchObject({ canDelete: true });
    expect(vault.all().map((i) => i.password).sort()).toEqual([...passwords].sort());
    const mail = vault.all().find((i) => i.title === 'My mail')!;
    expect(mail).toMatchObject({ notes: 'my note', sites: [{ host: 'mail.example.com', always: true }], history: answer === 'theirs' ? [{ password: 'mine', until: 5000 }] : [] });
    expect(fs.existsSync(file)).toBe(true);
    transfer.deleteFile();
    expect(fs.existsSync(file)).toBe(false);
    expect(() => transfer.deleteFile()).toThrow('no file');
    expect(() => transfer.apply({}, false)).toThrow('Choose the file again');
  });

  it('does not delete a file that was not brought in, or one that is encrypted', () => {
    const file = put('a.csv', CSV);
    transfer.read(file);
    expect(() => transfer.deleteFile()).toThrow();
    transfer.write(path.join(dir, 'b.chute'), 'chute', 'nine quiet orange boats');
    transfer.read(path.join(dir, 'b.chute'));
    transfer.withPassword('nine quiet orange boats');
    expect(transfer.apply({}, false).canDelete).toBe(false);
    expect(() => transfer.deleteFile()).toThrow();
    expect(fs.existsSync(file)).toBe(true);
  });

  it('puts a backup into an empty vault, with old passwords and without old permissions', () => {
    vault.change(vault.list()[0].id, { password: 'newer' });
    const file = path.join(dir, 'b.chute');
    transfer.write(file, 'chute', 'nine quiet orange boats');
    expect(fs.readFileSync(file, 'latin1')).not.toMatch(/mine|newer|noor|example/);
    const other = new IdentityVault(path.join(dir, 'other'), () => 9000, quick);
    other.create(MASTER);
    const t = new Transfer(other, () => 9000, quick);
    expect(t.read(file)).toEqual({ name: 'b.chute', needsPassword: true });
    expect(() => t.withPassword('wrong')).toThrow('not the password of this file');
    expect(t.withPassword('nine quiet orange boats')).toMatchObject({ fresh: 2, experimental: false });
    t.apply({}, false);
    expect(other.all()).toMatchObject([{ password: 'newer', history: [{ password: 'mine' }], sites: [{ host: 'mail.example.com' }] }, { password: 'same' }]);
    expect(other.all()[0].sites[0].always).toBeUndefined();
  });

  it('also reads a vault file that was set aside', () => {
    vault.setAside();
    const old = path.join(dir, 'v', fs.readdirSync(path.join(dir, 'v')).find((f) => f.startsWith('identities.vault.old'))!);
    vault.create('nine quiet orange boats');
    transfer.read(old);
    transfer.withPassword(MASTER);
    expect(transfer.apply({}, false).added).toBe(2);
  });

  it('never writes over a file, and says what had no place', () => {
    vault.add({ kind: 'note', title: 'Wifi', notes: 'x' });
    const file = put('mine.csv', 'precious');
    expect(() => transfer.write(file, 'chrome-csv')).toThrow('already is a file');
    expect(fs.readFileSync(file, 'utf8')).toBe('precious');
    expect(transfer.write(path.join(dir, 'new.csv'), 'chrome-csv')).toEqual({ name: 'new.csv', count: 2, left: 1 });
  });

  it('keeps nothing of an unfinished import, and needs an open vault', () => {
    const file = put('a.csv', CSV);
    transfer.read(file);
    vault.lock();
    expect(() => transfer.apply({ 0: 'theirs' }, false)).toThrow('locked');
    expect(() => transfer.read(file)).toThrow('locked');
  });
});

it('the page never sends or sees a path, and an export needs the master password before a place is chosen', async () => {
  const sent: unknown[] = [];
  let right = false, chosen = 0;
  const child = { on: (e: string, fn: (m: unknown) => void) => void (e === 'message' && (hear = fn)), kill: () => true, postMessage: ({ id, request }: { id: number; request: { do: string } }) => {
    sent.push(request);
    hear(request.do === 'check' && !right ? { id, ok: false, error: 'no' } : { id, ok: true, data: {} });
  } };
  let hear: (m: unknown) => void = () => {};
  const c = new VaultClient(() => child as never, () => 10, { open: async () => 'C:/chosen.csv', save: async () => `C:/${++chosen}` });
  for (const request of [{ do: 'readFile', path: 'C:/other' }, { do: 'writeFile', path: 'C:/other', format: 'chrome-csv' }]) expect((await c.fromPage(request)).ok).toBe(false);
  await c.fromPage({ do: 'importFile', path: 'C:/other' });
  expect(sent.at(-1)).toEqual({ do: 'readFile', path: 'C:/chosen.csv' });
  expect(await c.fromPage({ do: 'export', format: 'chute', secret: 'x' })).toEqual({ ok: false, error: 'no' });
  expect(chosen).toBe(0);
  right = true;
  await c.fromPage({ do: 'export', format: 'chute', secret: 'x', password: 'y' });
  expect(sent.at(-1)).toEqual({ do: 'writeFile', path: 'C:/1', format: 'chute', password: 'y' });
});
