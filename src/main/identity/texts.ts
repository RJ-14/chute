import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { TextMessage } from './confirm';
import { Say } from './say';

/** Apple counts from 2001, in billionths of a second. */
const APPLE_ZERO = Date.UTC(2001, 0, 1);
const toApple = (ms: number): string => `${Math.max(0, Math.floor(ms - APPLE_ZERO))}000000`;

/** Newer versions of macOS keep the words only in a packed form: "NSString", a few marks, the length, the text. */
export function unpack(hex: string): string {
  const bytes = Buffer.from(hex, 'hex');
  const at = bytes.indexOf('NSString');
  const plus = at < 0 ? -1 : bytes.indexOf(0x2b, at + 8);
  if (plus < 0 || plus - at > 24) return '';
  let start = plus + 1;
  let length = bytes[start++];
  if (length === 0x81) {
    length = bytes.readUInt16LE(start);
    start += 2;
  } else if (length === 0x82) {
    length = bytes.readUInt32LE(start);
    start += 4;
  }
  return bytes.subarray(start, start + length).toString('utf8');
}

type Run = (command: string, args: string[]) => Promise<string>;
const run: Run = (command, args) => new Promise((resolve, reject) => execFile(command, args, { timeout: 5000, maxBuffer: 4_000_000 }, (err, out, said) => (err ? reject(new Error(said || err.message)) : resolve(out))));

/** Messages others sent to this Mac since then: iMessage, and text messages when the iPhone passes them on. Reads only. */
export async function recentTexts(since: number, platform = process.platform, go: Run = run): Promise<TextMessage[] | undefined> {
  if (platform !== 'darwin') return undefined;
  const file = path.join(os.homedir(), 'Library/Messages/chat.db');
  const query = `SELECT text, hex(attributedBody) AS packed, date/1000000 AS ms FROM message WHERE is_from_me = 0 AND date > ${toApple(since)} ORDER BY date DESC LIMIT 10`;
  let out: string;
  try {
    out = await go('/usr/bin/sqlite3', ['-readonly', '-json', file, query]);
  } catch (err) {
    if (/authorization denied|unable to open|not permitted/i.test((err as Error).message)) throw new Say('To read the code from Messages, allow Chute under System Settings > Privacy & Security > Full Disk Access.');
    return undefined;
  }
  if (!out.trim()) return [];
  return (JSON.parse(out) as Array<{ text: string | null; packed: string | null; ms: number }>).map((m) => ({ text: m.text || unpack(m.packed ?? ''), at: m.ms + APPLE_ZERO }));
}
