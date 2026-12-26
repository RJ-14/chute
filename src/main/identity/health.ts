import crypto from 'node:crypto';
import { Say } from './say';

export interface Health {
  weak: boolean;
  /** Other logins with exactly this password. */
  sameAs: string[];
}

const COMMON = /^(pass|wachtwoord|welkom|welcome|qwert|azert|admin|letmein|iloveyou|monkey|dragon|abc123|summer|winter|spring|zomer|lente|herfst|geheim|secret|login)/i;

/** A rough guess of the bits, low for what people really choose. */
export function isWeak(password: string): boolean {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((k) => k.test(password)).length;
  const different = new Set(password).size;
  if (password.length < 10 || different < 6) return true;
  // One word with a number behind it, whatever the capitals.
  if (password.length < 14 && (COMMON.test(password) || /^[A-Za-z]+[\d!@#$%?.]{0,6}$/.test(password))) return true;
  return password.length < 12 && kinds < 3;
}

export function health(items: Array<{ id: string; password?: string }>): Record<string, Health> {
  const by = new Map<string, string[]>();
  for (const { id, password } of items) if (password) by.set(password, [...(by.get(password) ?? []), id]);
  return Object.fromEntries(
    items.flatMap(({ id, password }) => {
      if (!password) return [];
      const found = { weak: isWeak(password), sameAs: by.get(password)!.filter((o) => o !== id) };
      return found.weak || found.sameAs.length ? [[id, found]] : [];
    }),
  );
}

/** How often a password is in known leaks. Only five characters of a fingerprint leave the computer (Have I Been Pwned). */
export async function leaked(password: string, fetch: typeof globalThis.fetch): Promise<number> {
  const hash = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
  const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Say('The list of leaks did not answer. Try again later.');
  const line = (await res.text()).split(/\r?\n/).find((l) => l.startsWith(`${hash.slice(5)}:`));
  return line ? Number(line.split(':')[1]) || 0 : 0;
}
