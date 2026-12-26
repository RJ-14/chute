import { ExportFormat, FileFormat } from '../../../shared/identity';
import { Say } from '../say';
import { ScryptParams, SCRYPT } from '../seal';
import { isBackup, readBackup, readVaultFile, writeBackup } from './backup';
import { isBitwarden, readBitwarden, writeBitwarden } from './bitwarden';
import { Collected, Incoming } from './common';
import { isCsv, readCsv, writeCsv } from './csv';
import { isCxf, readCxf, writeCxf } from './cxf';
import { readKeePass, writeKeePass } from './keepass';
import { readOnePux } from './onepux';

export { NeedsPassword } from './bitwarden';
export type { Collected, Incoming } from './common';

const LARGEST = 50 * 1024 * 1024;
const MOST = 20_000;

/** Recognizes a file by what is in it, whatever it is called. */
export function read(file: Buffer, password?: string, params: ScryptParams = SCRYPT): Collected & { format: FileFormat } {
  if (file.length > LARGEST) throw new Say('This file is too large. Chute reads files up to 50 MB.');
  const found = recognize(file, password, params);
  if (found.items.length + found.archived.length > MOST) throw new Say('This file has more than 20,000 entries.');
  return found;
}

function recognize(file: Buffer, password: string | undefined, params: ScryptParams): Collected & { format: FileFormat } {
  if (file.length >= 22 && file.readUInt32LE(0) === 0x04034b50) return { ...readOnePux(file), format: '1pux' };
  // Excel and Windows tools also save as UTF-16.
  const text = file[0] === 0xff && file[1] === 0xfe ? file.subarray(2).toString('utf16le') : file.toString('utf8').replace(/^\uFEFF/, '');
  const own = readVaultFile(text, password, params);
  if (own) return { ...own, format: 'chute' };
  if (/^\s*</.test(text)) return { ...readKeePass(text), format: 'keepass-xml' };
  if (/^\s*[{[]/.test(text)) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Say('This file is damaged. Export it again.');
    }
    if (isBackup(json)) return { ...readBackup(json, password, params), format: 'chute' };
    if (isCxf(json)) return { ...readCxf(json), format: 'cxf' };
    if (isBitwarden(json)) return { ...readBitwarden(json, password), format: 'bitwarden-json' };
    throw new Say('Chute does not recognize what is in this file.');
  }
  if (text.includes('\0')) throw new Say('Chute does not recognize what is in this file. A KeePass database has to be exported as XML first.');
  return readCsv(text);
}

/** `left`: what this format has no place for. */
export function write(format: ExportFormat, items: Incoming[], now: number, password?: string, params: ScryptParams = SCRYPT): { text: string; left: number } {
  if (format === 'chute') {
    if (!password) throw new Say('A backup needs a password.');
    return { text: writeBackup(items, password, params), left: 0 };
  }
  if (format === 'bitwarden-json') return { text: writeBitwarden(items, password), left: 0 };
  if (format === 'keepass-xml') return { text: writeKeePass(items), left: 0 };
  if (format === 'cxf') return { text: writeCxf(items, now), left: 0 };
  if (isCsv(format)) return writeCsv(format, items);
  throw new Say('Chute cannot write this kind of file.');
}
