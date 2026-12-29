import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ExtensionManifest } from '../../shared/extensions';

/** The makers' Ed25519 key, base64 of its 32 bytes. Without one, Chute accepts no extension at all. */
export const EXTENSION_KEY = '';

const MAX_BYTES = 30 * 1024 * 1024;
const NOT_SIGNED = 'The extension is not signed by the makers of this app, or was changed.';
const BAD_MANIFEST = 'The manifest of the extension is not right.';

/** Files are read once: what was checked is what runs. */
export interface LoadedExtension {
  manifest: ExtensionManifest;
  files: ReadonlyMap<string, Buffer>;
}

/** What is signed: every file by name, with its SHA-256. */
export function signedText(files: ReadonlyMap<string, Buffer>): Buffer {
  const lines = [...files.keys()].sort().map((name) => `${name}\0${crypto.createHash('sha256').update(files.get(name)!).digest('hex')}\n`);
  return Buffer.from(lines.join(''));
}

/** Undefined when there is no folder. Throws a sentence when something in it is wrong. */
export function loadExtension(dir: string, key: string = EXTENSION_KEY): LoadedExtension | undefined {
  if (!fs.existsSync(dir)) return undefined;
  const files = readAll(dir);
  const signature = files.get('signature');
  files.delete('signature');
  if (!signature || !isSigned(signedText(files), signature.toString('utf8'), key)) throw new Error(NOT_SIGNED);
  return { manifest: readManifest(files), files };
}

function readAll(root: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let bytes = 0;
  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file, `${prefix}${entry.name}/`);
      // A link can lead anywhere, also after the check.
      else if (!entry.isFile()) throw new Error(NOT_SIGNED);
      else {
        bytes += fs.statSync(file).size;
        if (bytes > MAX_BYTES) throw new Error('The extension is too large.');
        files.set(`${prefix}${entry.name}`, fs.readFileSync(file));
      }
    }
  };
  walk(root, '');
  return files;
}

function isSigned(text: Buffer, signature: string, key: string): boolean {
  const raw = Buffer.from(key, 'base64');
  if (raw.length !== 32) return false;
  try {
    const publicKey = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
    return crypto.verify(null, text, publicKey, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

/** Only the start of an address, so it cannot add a rule to the page's security policy. */
const isOrigin = (value: unknown, protocols: string[]): boolean => {
  if (typeof value !== 'string' || !URL.canParse(value) || /[*;,\s]/.test(value)) return false;
  const { protocol, host } = new URL(value);
  return protocols.includes(protocol) && value === `${protocol}//${host}`;
};

function readManifest(files: ReadonlyMap<string, Buffer>): ExtensionManifest {
  let m: Partial<Record<keyof ExtensionManifest, unknown>>;
  try {
    m = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '') as typeof m;
  } catch {
    throw new Error(BAD_MANIFEST);
  }
  const right =
    typeof m.id === 'string' && /^[a-z][a-z0-9-]{1,30}$/.test(m.id) &&
    typeof m.name === 'string' && m.name.trim() !== '' && m.name.length <= 40 &&
    typeof m.version === 'string' &&
    m.api === 1 &&
    Array.isArray(m.connect) && m.connect.every((a) => isOrigin(a, ['https:', 'wss:'])) &&
    Array.isArray(m.links) && m.links.every((a) => isOrigin(a, ['https:'])) &&
    (m.settingsPage === undefined || (typeof m.settingsPage === 'string' && files.has(m.settingsPage))) &&
    files.has('index.html');
  if (!right) throw new Error(BAD_MANIFEST);
  return m as ExtensionManifest;
}
