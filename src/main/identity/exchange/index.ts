import { ExportFormat, FileFormat } from '../../../shared/identity';
import { Say } from '../say';
import { ScryptParams, SCRYPT } from '../seal';
import { isBackup, readBackup, readVaultFile, writeBackup } from './backup';
import { isBitwarden, readBitwarden, writeBitwarden } from './bitwarden';
import { Collected, Incoming } from './common';
import { csvHas, csvTakesNotes, isCsv, readCsv, writeCsv } from './csv';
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

const plural = (n: number, one: string): string => `${n} ${one.replace('*', n === 1 ? '' : 's')}`;

/** What a format has no place for, in words, so the user knows before the old place is gone. */
export function losses(format: ExportFormat, items: Incoming[]): string[] {
  const logins = items.filter((i) => i.kind === 'login');
  const count = (kept: boolean, which: (i: Incoming) => unknown, one: string): string[] => {
    const n = kept ? 0 : logins.filter(which).length;
    return n ? [plural(n, one).replace(/^(\d+) the (.+)$/, 'the $2').replace('#', String(n))] : [];
  };
  const csv = isCsv(format) ? format : undefined;
  const notes = items.length - logins.length;
  return [
    ...count(!csv || csvHas(csv, 'code'), (i) => i.code, 'key* for one-time codes'),
    ...count(!csv || csvHas(csv, 'notes'), (i) => i.notes, 'note* with a login'),
    ...count(!csv || csvHas(csv, 'title'), (i) => i.title !== i.sites?.[0]?.host, 'the names of # login*'),
    ...count(format === 'chute' || format === 'bitwarden-json', (i) => i.history?.length, 'the old passwords of # login*'),
    ...(csv && notes && !csvTakesNotes(csv) ? [plural(notes, 'separate note*')] : []),
  ];
}

export function write(format: ExportFormat, items: Incoming[], now: number, password?: string, params: ScryptParams = SCRYPT): { text: string; count: number } {
  if (format === 'chute') {
    if (!password) throw new Say('A backup needs a password.');
    return { text: writeBackup(items, password, params), count: items.length };
  }
  if (format === 'bitwarden-json') return { text: writeBitwarden(items, password), count: items.length };
  if (format === 'keepass-xml') return { text: writeKeePass(items), count: items.length };
  if (format === 'cxf') return { text: writeCxf(items, now), count: items.length };
  if (isCsv(format)) return writeCsv(format, items);
  throw new Say('Chute cannot write this kind of file.');
}
