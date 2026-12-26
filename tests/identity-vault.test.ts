// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRYPT, sound, wrap, newKey } from '../src/main/identity/seal';
import { IdentityVault } from '../src/main/identity/vault';
import { decode, encode, VaultFile } from '../src/main/identity/vaultFile';
import { hostFrom } from '../src/shared/identity';
import { passwordProblem } from '../src/shared/master';

const MASTER = 'seven purple tea kettles';
const quick = { N: 2 ** 10, r: 8, p: 1 };
let dir: string, now: number;
const make = () => new IdentityVault(dir, () => now, quick);
const file = () => path.join(dir, 'identities.vault');
const edit = (fn: (f: VaultFile) => void) => {
  const f = decode(fs.readFileSync(file(), 'utf8'))!;
  fn(f);
  fs.writeFileSync(file(), encode(f));
};
const noor = { kind: 'login' as const, title: 'Webmail', username: 'noor@example.com', password: 'planted-pass-1', notes: 'planted-note', sites: [{ host: 'https://www.Mail.example.com/login?x=1' }] };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-identity-'));
  now = 1_800_000_000_000;
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the vault', () => {
  it('opens with the master password and with the recovery code, not with anything else', () => {
    const v = make();
    expect(v.state()).toEqual({ status: 'none' });
    const code = v.create(MASTER);
    expect(code).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    v.add(noor);
    v.lock();
    for (const secret of [MASTER, code, code.toLowerCase().replaceAll('-', ' ')]) {
      const again = make();
      expect(again.state().status).toBe('locked');
      again.unlock(secret);
      expect(again.list()).toMatchObject([{ title: 'Webmail', username: 'noor@example.com', hasPassword: true, sites: [{ host: 'mail.example.com' }] }]);
    }
    expect(() => make().unlock(`${MASTER}s`)).toThrow('That is not the right password.');
  });

  it('keeps what a newer Chute put in the vault', () => {
    const v = make();
    v.create(MASTER);
    v.savePerson({ label: 'Personal', email: 'ada@example.org' });
    const inside = v as unknown as { unknown: object };
    inside.unknown = { passkeys: ['later'] };
    v.add(noor);
    const again = make();
    again.unlock(MASTER);
    again.add({ ...noor, title: 'Second' });
    const last = make();
    last.unlock(MASTER);
    expect([(last as unknown as { unknown: object }).unknown, last.people().length, last.list().length]).toEqual([{ passkeys: ['later'] }, 1, 2]);
    last.lock();
    expect((last as unknown as { unknown: object }).unknown).toEqual({});
  });

  it('gives views without secrets, and secrets only for the master password', () => {
    const v = make();
    v.create(MASTER);
    const { id } = v.add(noor);
    expect(JSON.stringify(v.list())).not.toMatch(/planted/);
    expect(() => v.reveal(id, 'something else entirely')).toThrow('not the right password');
    expect(v.reveal(id, MASTER)).toEqual({ password: 'planted-pass-1', notes: 'planted-note', history: [] });
  });

  it('keeps no name, website or password readable in any file', () => {
    const v = make();
    v.create(MASTER);
    const { id } = v.add(noor);
    v.change(id, { password: 'planted-pass-2' });
    const all = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'latin1')).join('\n');
    for (const secret of ['planted', 'Webmail', 'noor', 'example.com', MASTER]) {
      expect(all).not.toContain(secret);
      expect(all).not.toContain(Buffer.from(secret).toString('base64').slice(0, 8));
    }
  });

  it('does not open with two items swapped, or with one left out: the copy before it does', () => {
    const v = make();
    v.create(MASTER);
    const a = v.add(noor).id;
    now += 1000;
    const b = v.add({ ...noor, title: 'Other' }).id;
    now += 1000;
    v.change(a, { username: 'last' });
    const kept = fs.readFileSync(file(), 'utf8');
    for (const harm of [
      (f: VaultFile) => ([f.items[a], f.items[b]] = [f.items[b], f.items[a]]),
      (f: VaultFile) => delete f.items[b],
    ]) {
      fs.writeFileSync(file(), kept);
      edit(harm);
      const again = make();
      again.unlock(MASTER);
      expect(again.state()).toMatchObject({ status: 'open', restoredFrom: 1_800_000_001_000 });
      expect(again.list()).toHaveLength(2);
    }
  });

  it('notices an older version of one item put back', () => {
    const v = make();
    v.create(MASTER);
    const { id } = v.add(noor);
    const old = decode(fs.readFileSync(file(), 'utf8'))!.items[id];
    v.change(id, { password: 'planted-pass-2' });
    edit((f) => (f.items[id] = old));
    for (const n of [1, 2, 3]) fs.rmSync(`${file()}.${n}`, { force: true });
    expect(() => make().unlock(MASTER)).toThrow('changed by something else');
  });

  it('stops halfway a save: the previous version opens, and memory agrees with the disk', () => {
    const v = make();
    v.create(MASTER);
    v.add(noor);
    const rename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(from).endsWith('.new')) throw new Error('disk gone');
      rename(from, to);
    });
    expect(() => v.add({ ...noor, title: 'Lost' })).toThrow('disk gone');
    expect(v.list()).toHaveLength(1);
    vi.restoreAllMocks();
    const again = make();
    again.unlock(MASTER);
    expect(again.list().map((i) => i.title)).toEqual(['Webmail']);
    expect(again.state().restoredFrom).toBeUndefined();
  });

  it('opens the copy when the file is damaged, says its date, and keeps the damaged one', () => {
    const v = make();
    v.create(MASTER);
    v.add(noor);
    now += 60_000;
    v.add({ ...noor, title: 'Newest' });
    fs.writeFileSync(file(), fs.readFileSync(file(), 'utf8').slice(0, 300));
    const again = make();
    expect(again.state().status).toBe('locked');
    again.unlock(MASTER);
    expect(again.state()).toEqual({ status: 'open', count: 1, restoredFrom: 1_800_000_000_000 });
    again.add({ ...noor, title: 'After' });
    expect(again.state().restoredFrom).toBeUndefined();
    expect(fs.readdirSync(dir).some((f) => f.includes('.damaged-'))).toBe(true);
  });

  it('never starts an empty vault over one it cannot read', () => {
    fs.writeFileSync(file(), 'nonsense');
    const v = make();
    expect(v.state().status).toBe('damaged');
    expect(() => v.create(MASTER)).toThrow('There already is a vault.');
    expect(() => v.unlock(MASTER)).toThrow('cannot be read');
    v.setAside();
    expect(v.state().status).toBe('none');
    expect(fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))).toEqual(['nonsense']);
  });

  it('refuses weaker or endless stored settings', () => {
    const w = { ...wrap(newKey(), MASTER, quick), N: SCRYPT.N };
    expect(sound(w)).toBe(true);
    for (const bad of [{ N: 2 ** 14 }, { N: 2 ** 21 }, { N: 2 ** 17 + 1 }, { r: 1 }, { p: 9 }]) expect(sound({ ...w, ...bad })).toBe(false);
    const v = make();
    v.create(MASTER);
    edit((f) => (f.master.N = 2 ** 5));
    expect(() => make().unlock(MASTER)).toThrow('changed by something else');
  });

  it('uses a whole copy when the settings of the newest file were changed', () => {
    const v = make();
    v.create(MASTER);
    v.add(noor);
    edit((f) => (f.recovery.r = 1));
    const again = make();
    again.unlock(MASTER);
    expect(again.state().restoredFrom).toBeDefined();
  });

  it('keeps old passwords with their date, and only when they change', () => {
    const v = make();
    v.create(MASTER);
    const { id } = v.add(noor);
    v.change(id, { password: 'planted-pass-1', title: 'Mail' });
    now += 5000;
    v.change(id, { password: 'planted-pass-2' });
    expect(v.reveal(id, MASTER)).toMatchObject({ password: 'planted-pass-2', history: [{ password: 'planted-pass-1', until: now }] });
    expect(v.list()[0].title).toBe('Mail');
  });

  it('a new master password makes the old one, the old code and the old copies useless', () => {
    const v = make();
    const code = v.create(MASTER);
    v.add(noor);
    v.add(noor);
    expect(() => v.setMaster('wrong wrong wrong!', 'nine quiet orange boats')).toThrow('not the right password');
    const next = v.setMaster(MASTER, 'nine quiet orange boats');
    expect(fs.readdirSync(dir)).toEqual(['identities.vault']);
    expect(() => make().unlock(MASTER)).toThrow();
    expect(() => make().unlock(code)).toThrow();
    const again = make();
    again.unlock(next);
    expect(again.list()).toHaveLength(2);
  });

  it('makes guessing slower and slower', () => {
    const v = make();
    v.create(MASTER);
    v.lock();
    const guess = () => v.unlock('not this one at all');
    for (let i = 0; i < 5; i++) expect(guess).toThrow('not the right password');
    expect(() => v.unlock(MASTER)).toThrow('Try again in 30 seconds');
    expect(v.state().waitUntil).toBe(now + 30_000);
    now += 30_000;
    expect(guess).toThrow('not the right password');
    expect(() => v.unlock(MASTER)).toThrow('Try again in 60 seconds');
    now += 60_000;
    v.unlock(MASTER);
    expect(v.state().status).toBe('open');
  });

  it('gives nothing once it is locked', () => {
    const v = make();
    v.create(MASTER);
    const { id } = v.add(noor);
    v.lock();
    for (const go of [() => v.list(), () => v.all(), () => v.item(id), () => v.reveal(id, MASTER), () => v.add(noor), () => v.remove(id), () => v.check(MASTER)]) expect(go).toThrow('The vault is locked.');
  });

  it('takes é in both of its forms', () => {
    const v = make();
    v.create('caf\u00e9 naar de zee');
    v.lock();
    v.unlock('cafe\u0301 naar de zee');
    expect(v.state().status).toBe('open');
  });
});

describe('the master password', () => {
  it.each([
    ['short one', 'Use at least 15'],
    ['ababababababababab', 'repeats itself'],
    ['aaaaaaaaaaaaaaaaaaaa', 'repeats itself'],
    ['welkom welkom welkom', 'repeats itself'],
    ['abcdefghijklmnopq', 'row of letters'],
    ['123456789012345', 'row of letters'],
    ['Correct Horse Battery Staple', 'Many people'],
    ['mypassword12345', 'Many people'],
  ])('refuses %s', (text, why) => expect(passwordProblem(text)).toContain(why));

  it.each([MASTER, 'zeven paarse theepotten', '日本語のとても長い秘密の言葉です', 'x9$kQ!2mVb7&Lr4z'])('accepts %s', (text) => expect(passwordProblem(text)).toBeUndefined());
});

it('reads a website from whatever was written down', () => {
  expect(hostFrom('https://www.Example.com:8443/a?b')).toBe('example.com');
  expect(hostFrom('mail.example.com')).toBe('mail.example.com');
  expect(hostFrom('https://bücher.example')).toBe('xn--bcher-kva.example');
  expect(hostFrom('http://localhost:4000/x')).toBe('localhost:4000');
  for (const no of ['', 'just words', 'android://abc@com.example', 'router', 'ftp://example.com']) expect(hostFrom(no)).toBeUndefined();
});
