import crypto from 'node:crypto';
import { WORDS } from './words';

// Without I, l, O, 0 and 1: they have to be typed over sometimes.
const KINDS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#%+:=?@-_*'];
const ALL = KINDS.join('');
const pick = <T>(from: ArrayLike<T>): T => from[crypto.randomInt(from.length)];

/** 20 characters are about 120 bits; 7 words about 70, for something to remember. */
export function newPassword(kind: 'characters' | 'words', length = kind === 'words' ? 7 : 20): string {
  if (kind === 'words') return Array.from({ length: Math.max(5, Math.min(12, length)) }, () => pick(WORDS)).join('-');
  const size = Math.max(8, Math.min(64, length));
  // Drawn again until every kind is there, so no place in it is predictable.
  for (;;) {
    const text = Array.from({ length: size }, () => pick(ALL)).join('');
    if (KINDS.every((k) => [...text].some((c) => k.includes(c)))) return text;
  }
}
