import { languageNamed } from './languages';
import { calledChute } from './wake';

/** Words that are for Chute itself. They are recognized here, and never go to a model as a task. */
export type Command =
  | { do: 'stop' }
  | { do: 'stopListening' }
  | { do: 'execute'; text: string }
  | { do: 'transcribe'; from?: Source }
  /** Without a language: the one from last time. */
  | { do: 'translate'; to?: string; aloud?: boolean; from?: Source }
  /** Of the mixer. `by`: a bit up or down. */
  | { do: 'volume'; of: 'original' | 'translation'; to?: number; by?: number };
export type Source = 'microphone' | 'computer';

const FROM: Array<[RegExp, Source]> = [
  [/ (?:from |of |on |for )?(?:the |this |my )?(?:computer|computer sound|sound of (?:the|this|my) computer|video|call|meeting|speakers?)$/, 'computer'],
  [/ (?:van |op )?(?:de |het |deze |mijn )?(?:computer|computergeluid|geluid van (?:de|deze|mijn) computer|video|gesprek op de computer|vergadering)$/, 'computer'],
  [/ (?:from |of |with )?(?:the |my )?(?:microphone|room)$/, 'microphone'],
  [/ (?:van |met )?(?:de |mijn )?(?:microfoon|kamer)$/, 'microphone'],
];
const ALOUD = /(?: and)? (?:out loud|aloud|and (?:say|speak) it)$|(?: en)? (?:hardop|en (?:zeg|spreek) het(?: uit)?)$/;
const STOP = /^(?:please )?(?:stop|cancel|quit|enough|stoppen|hou op|houd op|genoeg|annuleer)(?: (?:it|that|this|now|please|maar|nu|dat|alsjeblieft))*$/;
const STOP_WORK = /^(?:stop|end|finish|beëindig) (?:the )?(?:transcribing|transcription|transcript|translating|translation|writing(?: (?:it |this )?down)?|met (?:transcriberen|uitschrijven|opschrijven|vertalen|meeschrijven)|transcriberen|vertalen)$/;
const NOT_LISTENING = /^(?:stop listening|go to sleep|sleep|don['’]?t listen|stop met luisteren|niet (?:meer )?luisteren|ga slapen)(?: (?:now|please|nu|maar|alsjeblieft))?$/;
const EXECUTE = /^(?:execute|do this|run|voer uit|doe dit)(?: (?:the |this |de |het |deze )?(?:command|task|opdracht|commando|taak))?[\s,:.]+(.+)$/i;
const TRANSCRIBE = /^(?:(?:start )?(?:transcribes?|transcribed|transcribing|transcription)|write (?:this |it |everything )?down|take notes|(?:start (?:met )?)?(?:transcribeer|transcriberen|uitschrijven)|schrijf (?:dit |het |alles |dit allemaal )?(?:mee|op|uit))(?: (?:this|everything|now|dit|alles|nu))?$/;
const TRANSLATE = /^(?:start )?(?:translates?|translated|translating|translation|vertaal|vertalen|vertaling)(?: (?:this|everything|it|dit|alles|het|((?:the|this|my|de|het|deze|dit|mijn) (?:video|film|movie|call|meeting|computer|gesprek|vergadering))))?(?: (?:in)?(?:to|naar(?: het)?|in(?: het)?) (.+))?$/;
const AMOUNT: Record<string, number> = { off: 0, mute: 0, silent: 0, uit: 0, stil: 0, half: 0.5, helft: 0.5, full: 1, vol: 1, normal: 1, normaal: 1 };
const WHICH = '(?:the |de |het )?(original|origineel|originele geluid|original sound|video|translation|vertaling|your voice|je stem)';
const LEVEL = new RegExp(`^(?:(?:set|put|turn|zet) )?${WHICH}(?: (?:volume|sound|geluid))?(?: (?:to|at|op|naar))? (\\d{1,3})(?: ?(?:%|percent|procent))?$|^(?:(?:set|put|turn|zet) )?${WHICH}(?: (?:to|at|op))? (off|silent|uit|stil|half|full|vol|normal|normaal)$`);
const MOVE = new RegExp(`^(?:(?:turn|make|zet|maak) )?${WHICH} (louder|up|softer|quieter|down|lower|harder|luider|zachter|omhoog|omlaag)$|^(?:turn|zet) (up|down|harder|zachter) ${WHICH}$`);
const STEP = 0.2;

const tidy = (text: string) => text.trim().replace(/\s+/g, ' ').replace(/[\s.,!?…]+$/, '');
const which = (word: string): 'original' | 'translation' => (/transl|vertal|voice|stem/.test(word) ? 'translation' : 'original');

/** The command in these words. The whole sentence has to fit, so "translate this mail to Spanish" stays a task. */
export function readCommand(said: string): Command | undefined {
  const text = tidy(said);
  const execute = text.match(EXECUTE);
  if (execute) return { do: 'execute', text: execute[1][0].toUpperCase() + execute[1].slice(1) };
  let low = text.toLowerCase().replace(/,/g, '').replace(/^(?:please|alsjeblieft) /, '').replace(/ (?:please|alsjeblieft)$/, '');
  if (NOT_LISTENING.test(low)) return { do: 'stopListening' };
  if (STOP.test(low) || STOP_WORK.test(low)) return { do: 'stop' };

  const level = low.match(LEVEL);
  if (level) return { do: 'volume', of: which(level[1] ?? level[3]), to: level[2] !== undefined ? Math.min(1, Number(level[2]) / 100) : AMOUNT[level[4]] };
  const move = low.match(MOVE);
  if (move) return { do: 'volume', of: which(move[1] ?? move[4]), by: /soft|quiet|down|lower|zacht|omlaag/.test(move[2] ?? move[3]) ? -STEP : STEP };

  let from: Source | undefined;
  const aloud = ALOUD.test(low);
  low = low.replace(ALOUD, '');
  for (const [re, source] of FROM) {
    if (!re.test(low)) continue;
    const rest = low.replace(re, '');
    if (!TRANSCRIBE.test(rest) && !TRANSLATE.test(rest)) continue;
    [from, low] = [source, rest];
    break;
  }
  // "Translate the video": then nothing is left to say what.
  if (TRANSCRIBE.test(low)) return { do: 'transcribe', ...(from && { from }) };
  const translate = low.match(TRANSLATE);
  if (!translate) return undefined;
  if (translate[1]) from = 'computer';
  const named = translate[2];
  const to = named === undefined ? undefined : languageNamed(named);
  // "Translate to the client": no language, so a task.
  if (named !== undefined && !to) return undefined;
  return { do: 'translate', ...(to && { to }), ...(aloud && { aloud }), ...(from && { from }) };
}

/**
 * A command somebody says to Chute by its name: "Chute, stop". The name may be left out where nothing else can be meant.
 * People go on talking: "Chute, translate to Dutch. Good morning everybody." Then `more` is what came after it.
 */
export function commandFor(text: string, names: string[], named = false): { command: Command; more?: string } | undefined {
  const said = calledChute(text, names) ?? (named ? text : undefined);
  if (said === undefined) return undefined;
  const whole = readCommand(said);
  if (whole) return { command: whole };
  const [, first, more] = said.match(/^(.+?[.!?…])\s+(.+)$/s) ?? [];
  const command = first ? readCommand(first) : undefined;
  return command && { command, more };
}

/** For the speech engine: without it, "Chute" is written down as "shoot" nearly every time. */
export const SPEECH_HINT = 'Hey Chute. Chute, stop. Chute, transcribe. Chute, translate to Dutch.';
