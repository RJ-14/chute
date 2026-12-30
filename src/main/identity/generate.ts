import crypto from 'node:crypto';
import { isWeak } from './health';
import { WORDS } from './words';

// Without I, l, O, 0 and 1: they have to be typed over sometimes.
const KINDS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#%+:=?@-_*'];
const ALL = KINDS.join('');
const pick = <T>(from: ArrayLike<T>): T => from[crypto.randomInt(from.length)];

/** 20 characters are about 120 bits; 7 words about 70, for something to remember. */
export function newPassword(kind: 'characters' | 'words', length = kind === 'words' ? 7 : 20): string {
  if (kind === 'words') return Array.from({ length: Math.max(5, Math.min(12, length)) }, () => pick(WORDS)).join('-');
  const size = Math.max(8, Math.min(64, length));
  // Drawn again until every kind is there, so no place in it is predictable. A short one can also look like a word with
  // something behind it. Under ten characters is always weak, so there that says nothing.
  for (;;) {
    const text = Array.from({ length: size }, () => pick(ALL)).join('');
    if (KINDS.every((k) => [...text].some((c) => k.includes(c))) && (size < 10 || !isWeak(text))) return text;
  }
}
