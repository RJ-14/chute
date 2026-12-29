import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Signs a folder the way the makers of an extension do. Written apart from the loader, so the two check each other. */
export function signExtension(dir: string, key: crypto.KeyObject): void {
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f !== 'signature' && fs.statSync(path.join(dir, f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
  const text = files.map((f) => `${f}\0${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')}\n`).join('');
  fs.writeFileSync(path.join(dir, 'signature'), crypto.sign(null, Buffer.from(text), key).toString('base64'));
}
