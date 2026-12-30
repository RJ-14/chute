// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadExtension } from '../src/main/extensions/loader';
import { signExtension } from './extensionFixture';

const MANIFEST = { id: 'sample', name: 'Sample', version: '1.0.0', api: 1, connect: ['wss://meet.example'], links: ['https://shop.example'] };

describe('loading an extension', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const KEY = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  let dir: string;
  const write = (name: string, text: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const signed = (manifest: object = MANIFEST) => {
    write('manifest.json', JSON.stringify(manifest));
    write('index.html', '<!doctype html>');
    write('js/app.js', 'let a;');
    signExtension(dir, privateKey);
  };

  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-ext-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('loads what was signed', () => {
    signed();
    const ext = loadExtension(dir, KEY)!;
    expect(ext.manifest).toEqual(MANIFEST);
    expect(ext.files.get('index.html')?.toString()).toBe('<!doctype html>');
    expect([...ext.files.keys()].sort()).toEqual(['index.html', 'js/app.js', 'manifest.json']);
  });

  it('gives nothing without a folder', () => expect(loadExtension(path.join(dir, 'none'), KEY)).toBeUndefined());

  it.each<[string, () => void]>([
    ['a changed file', () => write('js/app.js', 'let b;')],
    ['an added file', () => write('js/more.js', '')],
    ['a removed file', () => fs.rmSync(path.join(dir, 'js/app.js'))],
    ['no signature', () => fs.rmSync(path.join(dir, 'signature'))],
    ['a signature that is no signature', () => write('signature', 'hello')],
  ])('refuses %s', (_name, change) => {
    signed();
    change();
    expect(() => loadExtension(dir, KEY)).toThrow('not signed');
  });

  it('refuses everything with another key, or without one', () => {
    signed();
    const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
    for (const key of [other, '', 'x', undefined]) expect(() => loadExtension(dir, key)).toThrow('not signed');
  });

  it.skipIf(process.platform === 'win32')('refuses a link inside the folder', () => {
    signed();
    fs.symlinkSync(os.tmpdir(), path.join(dir, 'elsewhere'));
    expect(() => loadExtension(dir, KEY)).toThrow('not signed');
  });

  it.each<[string, object]>([
    ['another version of the agreement', { api: 2 }],
    ['an id that is a path', { id: '../x' }],
    ['an address without encryption', { connect: ['http://a.example'] }],
    ['every address', { connect: ['*'] }],
    ['an address that adds a rule', { connect: ["https://a.example; script-src 'unsafe-eval'"] }],
    ['any subdomain', { connect: ['https://*.example'] }],
    ['a link that is not to a site', { links: ['file:///etc'] }],
    ['a settings page it does not have', { settingsPage: 'other.html' }],
    ['a name that is too long', { name: 'x'.repeat(41) }],
  ])('refuses a manifest with %s', (_name, change) => {
    signed({ ...MANIFEST, ...change });
    expect(() => loadExtension(dir, KEY)).toThrow('manifest');
  });

  it('refuses one that is far too large', () => {
    write('big', Buffer.alloc(31 * 1024 * 1024));
    signed();
    expect(() => loadExtension(dir, KEY)).toThrow('too large');
  });
});
