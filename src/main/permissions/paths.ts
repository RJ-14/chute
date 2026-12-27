import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const expand = (raw: string): string => {
  const text = raw.trim().replace(/^["']|["']$/g, '');
  if (/^file:\/\//i.test(text)) {
    try {
      return fileURLToPath(text);
    } catch {
      return text;
    }
  }
  if (/^~(?=$|[\\/])/.test(text)) return path.join(os.homedir(), text.slice(1));
  return text.replace(/%([^%\s]+)%/g, (all, name: string) => process.env[name] ?? process.env[name.toUpperCase()] ?? all);
};

/** Where a path really leads: "..", links and short Windows names followed. What does not exist yet is judged by the folder it will be in. */
export function realPath(raw: string): string {
  // Windows also knows \\?\C:\x and \\.\C:\x for C:\x.
  let rest = path.resolve(expand(raw).replace(/^\\\\[?.]\\(?:UNC\\)?/i, (all) => (/unc/i.test(all) ? '\\\\' : '')));
  // Another computer that does not answer would hold up everything, and its links cannot be followed from here anyway.
  if (/^[\\/]{2}/.test(rest)) return rest;
  const missing: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(rest), ...missing);
    } catch {
      const up = path.dirname(rest);
      if (up === rest) return path.join(rest, ...missing);
      missing.unshift(path.basename(rest));
      rest = up;
    }
  }
}

const LOOKS_LIKE_A_PATH = /^\s*["']?(?:[a-z]:[\\/]|\\\\[^\\]|file:\/\/|~(?:[\\/]|$)|%\w+%[\\/]|\/(?!\/)[^\s/][^\n]*)/i;

/** Every path in the arguments of a tool, however deep. */
export function pathsIn(value: unknown, depth = 0): string[] {
  if (depth > 8) return [];
  if (typeof value === 'string') return value.length < 4000 && LOOKS_LIKE_A_PATH.test(value) ? value.trim().split(/\r?\n/).filter((line) => LOOKS_LIKE_A_PATH.test(line)) : [];
  if (Array.isArray(value)) return value.flatMap((v) => pathsIn(v, depth + 1));
  if (value && typeof value === 'object') return Object.values(value).flatMap((v) => pathsIn(v, depth + 1));
  return [];
}

export type Drive = 'usb' | 'networkDrive';
const run = (file: string, args: string[]) => new Promise<string>((resolve) => execFile(file, args, { timeout: 8000, windowsHide: true }, (_err, out) => resolve(String(out ?? ''))));

/** Windows letters of drives that are not built in. */
async function windowsDrives(): Promise<Map<string, Drive>> {
  const script =
    "Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,4 } | ForEach-Object { \"$($_.DeviceID) $($_.DriveType)\" }; " +
    "Get-CimInstance Win32_DiskDrive -Filter \"InterfaceType='USB'\" | Get-CimAssociatedInstance -ResultClassName Win32_DiskPartition | Get-CimAssociatedInstance -ResultClassName Win32_LogicalDisk | ForEach-Object { \"$($_.DeviceID) 2\" }";
  return new Map([...(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])).matchAll(/^([A-Z]:) ([24])\s*$/gm)].map((m) => [m[1], m[2] === '4' ? 'networkDrive' : 'usb']));
}

/** Mount points of other systems. */
async function mounts(): Promise<Array<[string, Drive]>> {
  const text = process.platform === 'darwin' ? await run('/sbin/mount', []) : await fs.promises.readFile('/proc/mounts', 'utf8').catch(() => '');
  return text.split('\n').flatMap((line): Array<[string, Drive]> => {
    const m = process.platform === 'darwin' ? line.match(/ on (.+) \((\w+)/) : line.match(/^\S+ (\S+) (\S+)/);
    if (!m) return [];
    const at = m[1].replace(/\\040/g, ' ');
    if (/^(smbfs|nfs4?|cifs|afpfs|webdav|sshfs|fuse\.sshfs)$/.test(m[2])) return [[at, 'networkDrive']];
    return /^\/(Volumes|media|run\/media|mnt)\//.test(at) ? [[at, 'usb']] : [];
  });
}

const FRESH_MS = 20_000;
let known: { at: number; windows?: Promise<Map<string, Drive>>; mounts?: Promise<Array<[string, Drive]>> } = { at: 0 };

/** Whether a path is on a USB or network drive. */
export async function driveKind(where: string): Promise<Drive | undefined> {
  if (/^(\\\\|\/\/)/.test(where)) return 'networkDrive';
  if (Date.now() - known.at > FRESH_MS) known = { at: Date.now() };
  if (process.platform === 'win32') {
    const letter = where.slice(0, 2).toUpperCase();
    // The drive with Windows is always built in.
    if (letter === (process.env.SystemDrive ?? 'C:').toUpperCase()) return undefined;
    return (await (known.windows ??= windowsDrives())).get(letter);
  }
  const hits = (await (known.mounts ??= mounts())).filter(([at]) => where === at || where.startsWith(`${at}/`));
  return hits.sort((a, b) => b[0].length - a[0].length)[0]?.[1];
}
