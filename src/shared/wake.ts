/** The words Chute wakes up for. They belong to the model that listens for them, and stand next to it in phrase.json. */
export interface WakePhrase {
  /** As people read it: "Hey Chute". */
  say: string;
  /** The name in it, as speech engines write it down. The first one is how it is really written. */
  names: string[];
  /** From 0 to 1: how sure the model has to be. */
  threshold: number;
}

export interface WakeState {
  /** What to say. Undefined: this copy of Chute has no model, so there is nothing to turn on. */
  phrase?: WakePhrase;
  /** The computer is locked or asleep: then the microphone is closed. */
  away: boolean;
  problem?: string;
}

/** "Hey", in the spellings and languages of speech engines. */
const HEY = /^(hey|hé|he|hee|hei|hej|hay|heej|ey|hi|hè)$/;
/** The memory reaches back a little further than the words, so the end of something else can come before them. */
const BEFORE = 2;

const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Without a model there is no list, and people can still say its name. */
export const NAMES = ['chute', 'shoot', 'shute', 'shoots', 'shoes', 'chutes', 'choot', 'chut', 'shut', 'schoot', 'schute', 'sjoet', 'sjoot', 'sjut'];

/** What was said after "Chute", with or without "hey" before it. Only for sentences that have to fit a command as a whole: "shoot" is a word too. */
export function calledChute(text: string, names: string[]): string | undefined {
  const m = text.match(/^[\s"“]*([^\s,.!?;:…-]+)[\s,.!?;:…-]*(.*)$/su);
  if (!m) return undefined;
  if (names.includes(bare(m[1]))) return m[2];
  const next = HEY.test(bare(m[1])) ? m[2].match(/^([^\s,.!?;:…-]+)[\s,.!?;:…-]*(.*)$/su) : null;
  return next && names.includes(bare(next[1])) ? next[2] : undefined;
}

/** What was said after the waking words. Undefined when they are not there: then it was not meant for Chute. */
export function afterWake(text: string, phrase: WakePhrase): string | undefined {
  let rest = afterOnce(text, phrase, BEFORE);
  // Whoever is not sure that it was heard says it again.
  for (let again = rest; again !== undefined; again = afterOnce(again, phrase, 0)) rest = again;
  return rest;
}

function afterOnce(text: string, phrase: WakePhrase, before: number): string | undefined {
  const words = [...text.matchAll(/[^\s,.!?;:…-]+/gu)].map((m) => ({ word: bare(m[0]), end: m.index + m[0].length }));
  const names = phrase.names.map((n) => n.split(' ').map(bare).join(''));
  for (let i = 0; i <= Math.min(before, words.length - 1); i++) {
    // "Heychute" in one word.
    if (names.some((n) => words[i].word === `hey${n}`)) return rest(text, words[i].end);
    const hey = HEY.test(words[i].word);
    if (!hey && i > 0) continue;
    // Some engines leave the "hey" out. Then only the name as it is really written counts, right at the start: "shoot" is a word too.
    const fits = hey ? names : before > 0 ? names.slice(0, 1) : [];
    for (const length of [2, 1]) {
      const some = words.slice(hey ? i + 1 : i, (hey ? i + 1 : i) + length);
      if (some.length === length && fits.includes(some.map((w) => w.word).join(''))) return rest(text, some[length - 1].end);
    }
  }
  return undefined;
}

function rest(text: string, from: number): string {
  const left = text.slice(from).replace(/^[\s,.!?;:…-]+/u, '');
  return left && left[0].toUpperCase() + left.slice(1);
}

/** Opening the microphone of such a thing makes its sound worse for as long as it is open. */
export const isWireless = (name: string): boolean =>
  /airpods|bluetooth|hands[- ]?free|\bbuds\b|\bbeats\b|\bbose\b|\bjabra\b|\bw[hf]-\d|powerbeats|earbuds|headset \(/i.test(name);

export const wakePhrase = (from: unknown): WakePhrase | undefined => {
  const p = from as Partial<WakePhrase> | null;
  if (typeof p?.say !== 'string' || !p.say || !Array.isArray(p.names) || p.names.length === 0 || !p.names.every((n) => typeof n === 'string' && bare(n))) return undefined;
  const threshold = typeof p.threshold === 'number' && p.threshold > 0 && p.threshold <= 1 ? p.threshold : 0.5;
  return { say: p.say, names: p.names, threshold };
};
