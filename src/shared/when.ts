import { Draft, MIN_EVERY, MINUTE, momentOf, nextTime, PowerAction, readDraft, StepWork, Trigger } from './automation';

/** Times in plain English and Dutch, for sentences so clear that no model is needed. Anything else is left alone. */

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12,
};
const DAY_NAMES: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  zondag: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6,
};
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const NUM = `(?:\\d{1,4}|${Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join('|')})`;
const UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|secon?den?|minuten|minuut|uren|uur)';
const ONE = `${NUM}[ -]?${UNIT}`;
const DUR = `(?:an hour and a half|one and a half hours?|anderhalf uur|half an hour|(?:een )?half uur|${ONE}(?: (?:and|en) ${ONE})?|hour|uur)`;
const TIME = "(?:\\d{1,2}[:.]\\d{2}(?: ?[ap]m)?(?: uur)?|\\d{1,2} ?[ap]m|\\d{1,2}(?: o['’]clock| uur)?|noon|midnight)";
const DAY = Object.keys(DAY_NAMES).join('|');
const AT = '(?:at|om) ';

const whole = (source: string) => new RegExp(`^${source}$`, 'iu');
/** Not inside a word, a number or a time. */
const within = (source: string) => new RegExp(`(?<![\\p{L}\\d:.])${source}(?![\\p{L}\\d]|[:.]\\d)`, 'giu');

function minutesOf(said: string): number | undefined {
  const s = said.toLowerCase();
  if (/^(an hour and a half|one and a half hours?|anderhalf uur)$/.test(s)) return 90;
  if (/^(half an hour|(een )?half uur)$/.test(s)) return 30;
  if (/^(hour|uur)$/.test(s)) return 60;
  let total = 0;
  for (const [, n, unit] of s.matchAll(new RegExp(`(${NUM})[ -]?(${UNIT})`, 'giu'))) {
    total += (NUMBERS[n] ?? Number(n)) * (/^(h|u)/.test(unit) ? 60 : /^s/.test(unit) ? 1 / 60 : 1);
  }
  return total > 0 ? total : undefined;
}

interface Hour {
  time: string;
  /** "At 5": morning or afternoon was not said. */
  open: boolean;
}

type Part = 'morning' | 'afternoon' | 'evening';

function hourOf(said: string, part?: Part): Hour | undefined {
  const s = said.toLowerCase();
  if (s === 'noon') return { time: '12:00', open: false };
  if (s === 'midnight') return { time: '00:00', open: false };
  const m = /^(\d{1,2})(?:[:.](\d{2}))? ?([ap]m)?/.exec(s)!;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59 || (m[3] && (h < 1 || h > 12))) return undefined;
  if (m[3]) h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  // "Tonight at 12" and "tonight at 3" are after midnight, so on another day.
  else if (part === 'evening' && (h < 5 || h === 12)) return undefined;
  else if (part && part !== 'morning' && h < 12) h += 12;
  const open = !m[2] && !m[3] && !part && h >= 1 && h < 12;
  return { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, open };
}
const afternoon = (time: string) => `${Number(time.slice(0, 2)) + 12}${time.slice(2)}`;
/** On another day, "at 5" is not five in the morning. */
const likely = ({ time, open }: Hour) => (open && Number(time.slice(0, 2)) < 7 ? afternoon(time) : time);

type Reader = (m: RegExpExecArray, now: Date) => Trigger | undefined;

const partOf = (word: string): Part | undefined => (/morning|ochtend/i.test(word) ? 'morning' : /afternoon|middag/i.test(word) ? 'afternoon' : /evening|night|avond/i.test(word) ? 'evening' : undefined);
const repeat = (word: string, said: string): Trigger | undefined => {
  const day = word.toLowerCase().replace(/s$/, '');
  const hour = hourOf(said, partOf(day));
  if (!hour) return undefined;
  const time = likely(hour);
  if (day in DAY_NAMES) return { kind: 'weekly', days: [DAY_NAMES[day]], time };
  return /weekday|werkdag/.test(day) ? { kind: 'weekly', days: [1, 2, 3, 4, 5], time } : { kind: 'daily', time };
};
const once = (word: string, said: string, now: Date): Trigger | undefined => {
  const part = partOf(word);
  const w = word.toLowerCase().replace(/^morgen(?=ochtend|middag|avond)/, 'morgen ').split(' ')[0];
  const today = /^(today|tonight|vandaag|vanavond)$/.test(w);
  const hour = hourOf(said, part);
  if (!hour) return undefined;
  if (today) return hour.open ? bare(hour, now) : later(momentOf('today', hour.time, now), now);
  return later(momentOf(/^(tomorrow|morgen)$/.test(w) ? 'tomorrow' : EN_DAYS[DAY_NAMES[w]], likely(hour), now), now);
};
const later = (at: number, now: Date): Trigger | undefined => (at > now.getTime() ? { kind: 'once', at } : undefined);
const bare = ({ time, open }: Hour, now: Date): Trigger => {
  const times = open ? [time, afternoon(time)] : [time];
  return { kind: 'once', at: Math.min(...times.map((t) => nextTime({ kind: 'daily', time: t }, now)!)) };
};
const after = (said: string, now: Date): Trigger | undefined => {
  const minutes = minutesOf(said);
  return minutes ? { kind: 'once', at: now.getTime() + Math.round(minutes * MINUTE) } : undefined;
};
const every = (said: string): Trigger | undefined => {
  const minutes = minutesOf(said);
  return minutes && Number.isInteger(minutes) && minutes >= MIN_EVERY ? { kind: 'every', minutes } : undefined;
};

const EACH = '(?:every|each|elke|iedere) ';
const REPEATED = `(days?|mornings?|evenings?|nights?|weekdays?|dag|ochtend|avond|werkdag|${DAY})`;
const ON = `(?:on |op )?(today|tonight|vandaag|vanavond|(?:tomorrow|morgen|${DAY})(?: morning| afternoon| evening| night| ?ochtend| ?middag| ?avond)?)`;
/** From most to least said: the first that fits is the one that was meant. */
const WHENS: Array<[RegExp, Reader]> = [
  [within(`${EACH}${REPEATED} ${AT}(${TIME})`), (m) => repeat(m[1], m[2])],
  [within(`${AT}(${TIME}) ${EACH}${REPEATED}`), (m) => repeat(m[2], m[1])],
  [within(`${EACH}(${DUR})`), (m) => every(m[1])],
  [within(`${ON} ${AT}(${TIME})`), (m, now) => once(m[1], m[2], now)],
  [within(`${AT}(${TIME}) ${ON}`), (m, now) => once(m[2], m[1], now)],
  [within(`(?:when|once|after|as soon as|als|wanneer|na) (${DUR}) (?:has passed|have passed|is over|voorbij is|voorbij zijn|om is|om zijn)`), (m, now) => after(m[1], now)],
  [within(`(?:in|over|after|na) (${DUR})`), (m, now) => after(m[1], now)],
  [within(`${AT}(${TIME})`), (m, now) => {
    const hour = hourOf(m[1]);
    return hour && bare(hour, now);
  }],
];

interface Found {
  trigger: Trigger;
  before: string;
  after: string;
}

/** The one time in this text, and what stands around it. */
function find(text: string, now: Date): Found | undefined {
  for (const [re, read] of WHENS) {
    const [m, second] = [...text.matchAll(re)] as RegExpExecArray[];
    if (!m) continue;
    const trigger = second ? undefined : read(m, now);
    return trigger && { trigger, before: text.slice(0, m.index).trim(), after: text.slice(m.index + m[0].length).trim() };
  }
  return undefined;
}

const speaksOfTime = (text: string) => WHENS.some(([re]) => [...text.matchAll(re)].length > 0) || new RegExp(within(DUR), 'iu').test(text);

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function draft(trigger: Trigger, step: StepWork, now: Date): Draft | undefined {
  const made: Draft = { trigger, conditions: [], steps: [step], oneTime: trigger.kind === 'once' || trigger.kind === 'idle', sendTo: [] };
  try {
    // The same limits on texts as for what a model writes.
    readDraft({ when: { in: 1 }, steps: made.steps }, now);
    return made;
  } catch {
    return undefined;
  }
}

const TIMER = [
  whole(`(?:(?:set|start) )?(?:me )?(?:a |an )?(${DUR})[ -]timer`),
  whole(`(?:(?:set|start) )?(?:a )?timer (?:for |of )?(${DUR})`),
];
const TIMER_NL = whole(`(?:(?:zet|start) )?(?:een )?timer (?:van |voor |op )?(${DUR})`);

function upText(minutes: number, dutch: boolean): string {
  const seconds = Math.round(minutes * 60);
  const units: Array<[number, string, string]> = [
    [Math.floor(seconds / 3600), dutch ? 'uur' : 'hour', dutch ? 'uur' : 'hours'],
    [Math.floor((seconds % 3600) / 60), dutch ? 'minuut' : 'minute', dutch ? 'minuten' : 'minutes'],
    [seconds % 60, dutch ? 'seconde' : 'second', dutch ? 'seconden' : 'seconds'],
  ];
  const said = units.filter(([n]) => n > 0).map(([n, one, more]) => [n, `${n} ${n === 1 ? one : more}`] as const);
  const single = said.length === 1 && said[0][0] === 1;
  return `${said.map(([, t]) => t).join(dutch ? ' en ' : ' and ')} ${dutch ? (single ? 'is om' : 'zijn om') : single ? 'is up' : 'are up'}.`;
}

/** Then there is more to do than one reminder, or it depends on something. */
const MORE = /[,;]|\b(and|or|then|if|when|whenever|until|unless|en|dan|als|wanneer|totdat|tenzij)\b/i;

/** A day, date or repetition that was not understood. Leaving it in the words would put the reminder on the wrong day. */
const DATED = new RegExp(
  `(?<![\\p{L}\\d])(?:${[
    `(?:${DAY})s?|mon|tues?|wed|thu(?:rs?)?|fri|ma|di|wo|vr|za|zo`,
    'today|tonight|tomorrow|yesterday|mornings?|afternoons?|evenings?|nights?|days?|weeks?|weekends?|weekdays?|months?|years?|next|every|each|daily|weekly|monthly|yearly|except',
    'vandaag|van(?:ochtend|morgen|middag|avond|nacht)|morgen\\p{L}*|overmorgen|gisteren|ochtend|middag|avond|nacht|dag(?:en)?|dagelijks|week|weken|weekend|wekelijks|maand(?:en)?|maandelijks|jaar|jaarlijks|volgende?|elke?|iedere?|behalve',
    'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec',
    'januari|februari|maart|mei|juni|juli|augustus|oktober|mrt|okt',
    'birthday|anniversary|christmas|easter|verjaardag|kerst(?:mis)?|pasen',
    '\\d+(?:st|nd|rd|th|e|ste|de)|\\d{1,4}[/-]\\d{1,2}(?:[/-]\\d{1,4})?|(?:on|op) (?:the |de )?(?:\\d+|first|second|third|last|eerste|tweede|derde|laatste)',
  ].join('|')})(?![\\p{L}\\d])`,
  'iu',
);

function reminder(text: string, now: Date): Draft | undefined {
  const found = find(text, now);
  if (!found) return undefined;
  const said = /^(?:remind me|herinner (?:me|mij))\b ?(.*)$/i;
  const front = said.exec(found.before);
  const back = said.exec(found.after);
  // The time comes before the words, after them, or before all of it.
  const sides = front ? [front[1], found.after] : back && !found.before ? [back[1]] : [];
  const about = sides.filter((s) => s && !/^eraan$/i.test(s));
  if (about.length !== 1) return undefined;
  const words = about[0].replace(/^eraan /i, '').replace(/^(?:to|of|about|that|om|aan|dat)\b:? /i, '').trim();
  return !words || MORE.test(words) || DATED.test(words) || speaksOfTime(words) ? undefined : draft(found.trigger, { do: 'remind', text: capital(words) }, now);
}

const QUESTIONS: Array<[RegExp, string]> = [
  [/^how i(?: feel|['’]?m feeling| am feeling|['’]?m doing| am doing)$/i, 'How do you feel?'],
  [/^how i slept$/i, 'How did you sleep?'],
  [/^how my day (?:was|went)$/i, 'How was your day?'],
  [/^hoe ik (?:me|mij) voel$/i, 'Hoe voel je je?'],
  [/^hoe het (?:met me )?gaat$/i, 'Hoe gaat het met je?'],
  [/^hoe ik (?:heb geslapen|geslapen heb)$/i, 'Hoe heb je geslapen?'],
  [/^hoe mijn dag was$/i, 'Hoe was je dag?'],
];

function question(text: string, now: Date): Draft | undefined {
  const found = find(text, now);
  if (!found) return undefined;
  const all = `${found.before} ${found.after}`.trim();
  const asked = /^(?:ask me|vraag (?:me|mij)) (.+)$/i.exec(all)?.[1];
  const known = asked && QUESTIONS.find(([re]) => re.test(asked));
  return known ? draft(found.trigger, { do: 'ask', question: known[1] }, now) : undefined;
}

const PC = '(?:my|the|this|mijn|de|deze|het) (?:computer|pc|laptop|mac)';
const POWER: Array<[RegExp, PowerAction]> = [
  [new RegExp(`^(?:shut ?down|turn off|switch off|power off) ${PC}\\b ?|^(?:shut|turn|switch) ${PC} (?:down|off)\\b ?|^sluit ${PC} af\\b ?|^zet ${PC} uit\\b ?`, 'i'), 'shutdown'],
  [new RegExp(`^(?:restart|reboot|herstart) ${PC}\\b ?|^start ${PC} opnieuw op\\b ?`, 'i'), 'restart'],
  [new RegExp(`^(?:lock|vergrendel) ${PC}\\b ?`, 'i'), 'lock'],
  [new RegExp(`^put ${PC} to sleep\\b ?|^zet ${PC} in (?:de )?slaapstand\\b ?`, 'i'), 'sleep'],
];
const QUIET = [
  whole(`(?:when|if|once|after) nothing (?:has happened|happens|happened) (?:for|in|within|during)(?: the)?(?: next| last)? (${DUR})`),
  whole(`(?:after|when idle for|when i['’]?m away for) (${DUR})(?: of inactivity| without activity)?`),
  whole(`(?:als|wanneer) er (${DUR}) niets (?:gebeurt|is gebeurd|gebeurd is)`),
  whole(`na (${DUR}) (?:zonder activiteit|inactiviteit)`),
];

function power(text: string, now: Date): Draft | undefined {
  for (const [re, what] of POWER) {
    const m = re.exec(text);
    if (!m) continue;
    const rest = text.slice(m[0].length).trim();
    const step: StepWork = { do: 'power', what };
    for (const quiet of QUIET) {
      const q = quiet.exec(rest);
      if (!q) continue;
      // "After 5 minutes" alone is a moment, not a quiet period.
      if (/^after /i.test(rest) && !/activity|nothing/i.test(rest)) continue;
      const minutes = minutesOf(q[1]);
      return minutes && Number.isInteger(minutes) ? draft({ kind: 'idle', minutes }, step, now) : undefined;
    }
    const found = find(rest, now);
    return found && !found.before && !found.after ? draft(found.trigger, step, now) : undefined;
  }
  return undefined;
}

/** The whole sentence has to fit. */
export function readWhen(said: string, now: Date): Draft | undefined {
  const text = said.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '')
    .replace(/^(?:please|could you|can you|kun je|wil je),? /i, '').replace(/,? (?:please|alsjeblieft|graag)$/i, '');
  if (!text || text.length > 300) return undefined;
  const dutch = TIMER_NL.exec(text);
  const timer = TIMER.map((re) => re.exec(text)).find(Boolean) ?? dutch;
  if (timer) {
    const minutes = minutesOf(timer[1]);
    const nl = Boolean(dutch) && /minuut|minuten|uur|uren|seconde/i.test(timer[1]);
    return minutes ? draft({ kind: 'once', at: now.getTime() + Math.round(minutes * MINUTE) }, { do: 'remind', text: upText(minutes, nl) }, now) : undefined;
  }
  return power(text, now) ?? question(text, now) ?? reminder(text, now);
}
