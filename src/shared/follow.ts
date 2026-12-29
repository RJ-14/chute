import type { Source } from './commands';
import { translationName } from './languages';

/** One thing that was said, while Chute writes along or translates. */
export interface FollowLine {
  id: number;
  /** When it was said. */
  at: number;
  who?: string;
  text: string;
  /** null: it could not be translated. Undefined: it is being done, or there is nothing to do. */
  translated?: string | null;
}
export interface Follow {
  id: string;
  mode: 'transcribe' | 'translate';
  to: string;
  /** Chute also speaks the translation. */
  aloud: boolean;
  source: Source;
  /** How loud the computer plays on now, from 0 to 1. */
  original: number;
  lines: FollowLine[];
  startedAt: number;
  /** Not there while it goes on. */
  endedAt?: number;
  /** Nothing was said for too long, so it stopped by itself. */
  silent?: boolean;
  /** Where the text is. */
  saved?: string;
  problem?: string;
}

/** This long without a word, and it stops by itself. A video may be paused for a while. */
export const QUIET_MS = { transcribe: { microphone: 120_000, computer: 120_000 }, translate: { microphone: 30_000, computer: 120_000 } } as const;

const two = (n: number) => String(n).padStart(2, '0');
export const clock = (at: number): string => {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

/** The text of it, as a document. */
export function document(f: Follow, nameOf: (id: string) => string): string {
  const day = new Date(f.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const what = f.mode === 'translate' ? `Translation to ${translationName(f.to)}` : 'Transcript';
  const lines = f.lines.map((l) => {
    const head = `**${clock(l.at)}${l.who ? ` ${nameOf(l.who)}` : ''}:**`;
    return f.mode === 'translate' && l.translated && l.translated !== l.text ? `${head} ${l.translated}  \n*${l.text}*` : `${head} ${l.text}`;
  });
  return `# ${what}, ${day}, ${clock(f.startedAt).slice(0, 5)}\n\n${f.source === 'computer' ? 'The sound of this computer' : 'From the microphone'}, written down by Chute. A speech engine can get words wrong.\n\n${lines.join('\n\n')}\n`;
}

/** The name of that document: made here, so that only Chute decides where it goes. */
export function documentTitle(mode: Follow['mode'], startedAt: number): string {
  const d = new Date(startedAt);
  return `${mode === 'translate' ? 'Translation' : 'Transcript'}_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.md`;
}
