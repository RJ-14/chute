import { sameTarget } from './rules';

export type SystemMoment = 'locked' | 'unlocked' | 'woken' | 'started' | 'online' | 'plugged' | 'unplugged';
export type PowerAction = 'shutdown' | 'restart' | 'sleep' | 'lock';

export type Trigger =
  | { kind: 'once'; at: number }
  /** Times are the time on the clock, "HH:mm"; days count from Sunday, 0. */
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; days: number[]; time: string }
  | { kind: 'monthly'; day: number; time: string }
  | { kind: 'every'; minutes: number }
  /** `evenIfAwake`: also while another app, such as a video, keeps the screen on. */
  | { kind: 'idle'; minutes: number; evenIfAwake?: boolean }
  | { kind: 'system'; event: SystemMoment }
  | { kind: 'app'; app: string; event: 'opened' | 'closed' }
  | { kind: 'file'; folder: string; contains?: string }
  | { kind: 'battery'; below: number };

export type Condition =
  | { kind: 'between'; from: string; to: string }
  | { kind: 'days'; days: number[] }
  | { kind: 'running'; app: string; is: boolean }
  | { kind: 'plugged'; is: boolean };

export type StepWork =
  | { do: 'remind'; text: string }
  | { do: 'ask'; question: string }
  | { do: 'task'; prompt: string }
  /** An https address or the name of an app. */
  | { do: 'open'; target: string }
  | { do: 'power'; what: PowerAction };
/** `afterMinutes` counts from the previous step. */
export type Step = StepWork & { afterMinutes?: number };

export interface Automation {
  id: string;
  trigger: Trigger;
  conditions: Condition[];
  steps: Step[];
  /** Done after it has run once. */
  oneTime: boolean;
  /** Messages to exactly these names were approved together with the automation. */
  sendTo: string[];
  state: 'on' | 'paused' | 'done';
  /** Why it was paused. */
  reason?: string;
  failures: number;
  nextAt?: number;
  createdAt: number;
}

export type Draft = Pick<Automation, 'trigger' | 'conditions' | 'steps' | 'oneTime' | 'sendTo'>;

export interface AutomationRun {
  id: string;
  automationId: string;
  /** What set it off, in words. */
  trigger: string;
  dueAt: number;
  startedAt: number;
  state: 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'needs-you';
  /** The step that is waiting or being done. */
  step: number;
  stepDueAt?: number;
  results: string[];
  note?: string;
}

export interface JournalEntry {
  id: string;
  automationId: string;
  question: string;
  answer: string;
  at: number;
}

export interface AutomationView extends Automation {
  sentence: string;
  runs: AutomationRun[];
}

/** What is shown before something that acts may start. */
export interface Proposal {
  id: string;
  draft: Draft;
  notes: string[];
  fromProgram?: boolean;
  /** The name of who asked, when that was not the owner. */
  askedBy?: string;
  /** Set when it changes an automation that exists. */
  replaces?: string;
}

export type Card =
  | { id: string; kind: 'reminder'; text: string; dueAt: number; late: boolean }
  | { id: string; kind: 'question'; question: string; dueAt: number; late: boolean }
  | { id: string; kind: 'starting' | 'power'; text: string; endsAt: number }
  | { id: string; kind: 'missed' | 'stopped' | 'needs-you' | 'paused'; text: string; automationId: string };

/** All of it, as the interface shows it. */
export interface AutomationState {
  automations: AutomationView[];
  proposals: Proposal[];
  cards: Card[];
}

/** What a task answers when its plan waits for a yes. */
export const CHECK_FIRST = 'Check this before it starts.';

export const MAX_STEPS = 10;
export const MIN_EVERY = 5;
export const MINUTE = 60_000;

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/* ---------------------------------------------------------------- when */

const parts = (time: string): [number, number] => time.split(':').map(Number) as [number, number];

/** This time on this day. When the clocks skip it, the first minute after the gap. */
export function onDay(day: Date, time: string): number {
  const [h, m] = parts(time);
  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  if (at.getHours() === h && at.getMinutes() === m) return at.getTime();
  // JavaScript moves a skipped time forward by the whole gap, so the gap ended somewhere in the hours before.
  let end = at.getTime();
  const offset = at.getTimezoneOffset();
  while (new Date(end - MINUTE).getTimezoneOffset() === offset) end -= MINUTE;
  return end;
}

const dayAfter = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

/** The first moment after `after`. Undefined for what does not depend on the clock, or is over. */
export function nextTime(trigger: Trigger, after: Date): number | undefined {
  const later = (at: number) => (at > after.getTime() ? at : undefined);
  switch (trigger.kind) {
    case 'once':
      return later(trigger.at);
    case 'every':
      return after.getTime() + trigger.minutes * MINUTE;
    case 'daily':
    case 'weekly':
      for (let n = 0; n <= 8; n++) {
        const day = dayAfter(after, n);
        const at = trigger.kind === 'daily' || trigger.days.includes(day.getDay()) ? later(onDay(day, trigger.time)) : undefined;
        if (at) return at;
      }
      return undefined;
    case 'monthly':
      for (let n = 0; n <= 1; n++) {
        const last = new Date(after.getFullYear(), after.getMonth() + n + 1, 0, 12);
        const at = later(onDay(new Date(last.getFullYear(), last.getMonth(), Math.min(trigger.day, last.getDate()), 12), trigger.time));
        if (at) return at;
      }
      return undefined;
    default:
      return undefined;
  }
}

export const sameApp = (running: string, wanted: string): boolean => {
  if (sameTarget(running, wanted)) return true;
  const key = (s: string) => s.toLowerCase().replace(/\.exe$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // "Microsoft Teams" runs as ms-teams.
  const name = key(wanted).replace(/^microsoft (?=.)/, '');
  return Boolean(name) && ` ${key(running)} `.includes(` ${name} `);
};

export function holds(conditions: Condition[], facts: { now: Date; apps: string[]; plugged?: boolean }): boolean {
  const minute = facts.now.getHours() * 60 + facts.now.getMinutes();
  const of = (time: string) => parts(time)[0] * 60 + parts(time)[1];
  return conditions.every((c) => {
    switch (c.kind) {
      case 'between':
        return of(c.from) <= of(c.to) ? minute >= of(c.from) && minute < of(c.to) : minute >= of(c.from) || minute < of(c.to);
      case 'days':
        return c.days.includes(facts.now.getDay());
      case 'running':
        return facts.apps.some((a) => sameApp(a, c.app)) === c.is;
      case 'plugged':
        return facts.plugged === c.is;
    }
  });
}

/** Set off by the time, and not by something that happens. */
export const ON_THE_CLOCK: Array<Trigger['kind']> = ['once', 'daily', 'weekly', 'monthly', 'every'];

/** Anything besides telling and asking the user. */
export const acts = (draft: Pick<Draft, 'steps'>): boolean => draft.steps.some((s) => s.do !== 'remind' && s.do !== 'ask');

/* ---------------------------------------------------------------- reading a draft */

type Raw = Record<string, unknown>;
const fail = (message: string): never => {
  throw new Error(message);
};
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const only = (raw: Raw, allowed: string[]) => {
  const extra = Object.keys(raw).find((k) => !allowed.includes(k));
  if (extra) fail(`Unknown field “${extra}”. Use: ${allowed.join(', ')}.`);
};
const text = (v: unknown, name: string, max = 500): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) fail(`${name} needs a text.`);
  if (s.length > max) fail(`${name} is too long; at most ${max} characters.`);
  return s;
};
const whole = (v: unknown, name: string, min: number, max: number): number => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) fail(`${name} has to be a whole number of at least ${min}${max < 1e6 ? ` and at most ${max}` : ''}.`);
  return n as number;
};
export function readTime(v: unknown): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(typeof v === 'string' ? v.trim() : '');
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return fail('Times are written as HH:mm, such as 20:00.');
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}
const weekday = (v: unknown): number => {
  const name = String(v).trim().toLowerCase();
  const i = name.length >= 3 ? DAYS.findIndex((d) => d.startsWith(name)) : -1;
  return i < 0 ? fail(`“${String(v)}” is not a day of the week.`) : i;
};
const weekdays = (v: unknown): number[] => {
  const days = [...new Set((Array.isArray(v) ? v : [v]).map(weekday))].sort((a, b) => a - b);
  return days.length ? days : fail('Choose at least one day.');
};

/** A day in words and a time become a moment. The next such weekday, today included while the time is still to come. */
export function momentOf(on: string, time: string, now: Date): number {
  const day = on.trim().toLowerCase();
  if (day === 'today') return onDay(now, time);
  if (day === 'tomorrow') return onDay(dayAfter(now, 1), time);
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (date) {
    const [y, m, d] = date.slice(1).map(Number);
    const found = new Date(y, m - 1, d, 12);
    if (found.getMonth() !== m - 1 || found.getDate() !== d) fail(`${on} is not a day.`);
    return onDay(found, time);
  }
  return nextTime({ kind: 'weekly', days: [weekday(day)], time }, now)!;
}

const SYSTEM: SystemMoment[] = ['locked', 'unlocked', 'woken', 'started', 'online', 'plugged', 'unplugged'];
const TRIGGERS = ['in', 'on', 'daily', 'weekly', 'monthly', 'every', 'idle', 'app', 'folder', 'batteryBelow'];

function readTrigger(when: Raw, now: Date): Trigger {
  const kinds = TRIGGERS.filter((k) => when[k] !== undefined);
  if (kinds.length > 1) fail('An automation has one trigger. Use onlyIf for conditions.');
  const kind = kinds[0] ?? (when.event !== undefined ? 'event' : undefined);
  switch (kind) {
    case 'in': {
      only(when, ['in']);
      const minutes = Number(when.in);
      if (!(minutes > 0 && minutes <= 525_600)) fail('“in” is a number of minutes, at most a year.');
      return { kind: 'once', at: now.getTime() + Math.round(minutes * MINUTE) };
    }
    case 'on': {
      only(when, ['on', 'time']);
      const at = momentOf(String(when.on), readTime(when.time), now);
      if (at <= now.getTime()) fail('That moment has already passed.');
      return { kind: 'once', at };
    }
    case 'daily':
      only(when, ['daily']);
      return { kind: 'daily', time: readTime(when.daily) };
    case 'weekly':
      only(when, ['weekly', 'time']);
      return { kind: 'weekly', days: weekdays(when.weekly), time: readTime(when.time) };
    case 'monthly':
      only(when, ['monthly', 'time']);
      return { kind: 'monthly', day: whole(when.monthly, 'The day of the month', 1, 31), time: readTime(when.time) };
    case 'every':
      only(when, ['every']);
      if (Number(when.every) < MIN_EVERY) fail(`Repeating takes at least ${MIN_EVERY} minutes.`);
      return { kind: 'every', minutes: whole(when.every, '“every”', MIN_EVERY, 525_600) };
    case 'idle':
      only(when, ['idle', 'evenIfAwake']);
      return { kind: 'idle', minutes: whole(when.idle, '“idle”', 1, 1440), ...(when.evenIfAwake === true ? { evenIfAwake: true } : {}) };
    case 'app':
      only(when, ['app', 'event']);
      if (when.event !== 'opened' && when.event !== 'closed') fail('An app can be “opened” or “closed”.');
      return { kind: 'app', app: text(when.app, 'The app', 100), event: when.event as 'opened' | 'closed' };
    case 'folder': {
      only(when, ['folder', 'contains']);
      const folder = text(when.folder, 'The folder');
      if (!/^([a-z]:[\\/]|\/|~[\\/]|\\\\)/i.test(folder)) fail('Give the full path of the folder.');
      return { kind: 'file', folder, ...(when.contains ? { contains: text(when.contains, '“contains”', 100) } : {}) };
    }
    case 'batteryBelow':
      only(when, ['batteryBelow']);
      return { kind: 'battery', below: whole(when.batteryBelow, 'The battery level', 1, 99) };
    case 'event':
      only(when, ['event']);
      if (!SYSTEM.includes(when.event as SystemMoment)) fail(`Unknown event. Use: ${SYSTEM.join(', ')}.`);
      return { kind: 'system', event: when.event as SystemMoment };
    default:
      return fail(`“when” needs one of: ${[...TRIGGERS, 'event'].join(', ')}.`);
  }
}

function readConditions(raw: unknown): Condition[] {
  if (raw === undefined || raw === null) return [];
  if (!isRaw(raw)) return fail('“onlyIf” is an object.');
  only(raw, ['between', 'days', 'running', 'notRunning', 'plugged']);
  const found: Condition[] = [];
  if (raw.between !== undefined) {
    const [from, to] = Array.isArray(raw.between) ? raw.between : [];
    found.push({ kind: 'between', from: readTime(from), to: readTime(to) });
  }
  if (raw.days !== undefined) found.push({ kind: 'days', days: weekdays(raw.days) });
  if (raw.running !== undefined) found.push({ kind: 'running', app: text(raw.running, 'The app', 100), is: true });
  if (raw.notRunning !== undefined) found.push({ kind: 'running', app: text(raw.notRunning, 'The app', 100), is: false });
  if (raw.plugged !== undefined) found.push({ kind: 'plugged', is: raw.plugged === true });
  return found;
}

const POWER: PowerAction[] = ['shutdown', 'restart', 'sleep', 'lock'];
const FIELD = { remind: 'text', ask: 'question', task: 'prompt', open: 'target', power: 'what' } as const;

function readStep(raw: unknown): Step {
  if (!isRaw(raw)) return fail('A step is an object.');
  const kind = raw.do as keyof typeof FIELD;
  if (typeof raw.do !== 'string' || !Object.hasOwn(FIELD, raw.do)) return fail(`Unknown step. Use: ${Object.keys(FIELD).join(', ')}.`);
  only(raw, ['do', FIELD[kind], 'afterMinutes']);
  const after = raw.afterMinutes ? { afterMinutes: whole(raw.afterMinutes, '“afterMinutes”', 1, 10_080) } : {};
  switch (kind) {
    case 'remind':
      return { do: kind, text: text(raw.text, 'A reminder'), ...after };
    case 'ask':
      return { do: kind, question: text(raw.question, 'A question'), ...after };
    case 'task':
      return { do: kind, prompt: text(raw.prompt, 'A task', 2000), ...after };
    case 'open': {
      const target = text(raw.target, 'Opening');
      if (/^[a-z][a-z\d+.-]*:\/\//i.test(target)) {
        if (!/^https:/i.test(target)) fail('Only https addresses can be opened.');
        if (/\s/.test(target) || !URL.canParse(target)) fail('That is not a web address.');
      } else if (/[\\/:]/.test(target)) fail('Give an https address or the name of an app.');
      return { do: kind, target, ...after };
    }
    case 'power':
      if (!POWER.includes(raw.what as PowerAction)) fail(`Use: ${POWER.join(', ')}.`);
      return { do: kind, what: raw.what as PowerAction, ...after };
  }
}

export const contentOf = (s: StepWork): string => (s.do === 'remind' ? s.text : s.do === 'ask' ? s.question : s.do === 'task' ? s.prompt : s.do === 'open' ? s.target : s.what);

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Turns what a model wrote into an automation, or throws a sentence that says what is wrong. All dates are calculated here. */
export function readDraft(raw: unknown, now: Date): Draft {
  if (!isRaw(raw) || !isRaw(raw.when)) return fail('Say when and what: { "when": {…}, "steps": […] }.');
  only(raw, ['when', 'onlyIf', 'steps', 'oneTime', 'sendTo']);
  const trigger = readTrigger(raw.when, now);
  if (raw.oneTime === true && ON_THE_CLOCK.includes(trigger.kind) && trigger.kind !== 'once') fail('“oneTime” does not go with a repeating time. Use “in” or “on” for one moment.');
  const list = Array.isArray(raw.steps) ? raw.steps : [];
  if (list.length === 0) fail('An automation needs at least one step.');
  if (list.length > MAX_STEPS) fail(`An automation has at most ${MAX_STEPS} steps.`);
  const steps = list.map(readStep);
  const sendTo = (Array.isArray(raw.sendTo) ? raw.sendTo : []).map((n) => text(n, 'A name', 100));
  if (sendTo.length > 10) fail('At most 10 names.');
  for (const name of sendTo) {
    const named = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped(name)}($|[^\\p{L}\\p{N}])`, 'iu');
    if (!steps.some((s) => s.do === 'task' && named.test(s.prompt))) fail(`“${name}” is not named in a step.`);
  }
  return {
    trigger,
    conditions: readConditions(raw.onlyIf),
    steps,
    oneTime: trigger.kind === 'once' || (trigger.kind === 'idle' ? raw.oneTime !== false : raw.oneTime === true),
    sendTo,
  };
}

/* ---------------------------------------------------------------- in words */

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function momentText(at: number, now: Date): string {
  const d = new Date(at);
  const is = (other: Date) => d.toDateString() === other.toDateString();
  const day = is(now) ? 'Today' : is(dayAfter(now, 1)) ? 'Tomorrow' : is(dayAfter(now, -1)) ? 'Yesterday'
    : `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() || Math.abs(at - now.getTime()) < 180 * 24 * 60 * MINUTE ? '' : ` ${d.getFullYear()}`}`;
  return `${day} at ${clock(d)}`;
}

/** "Today" becomes "today"; "3 January" stays. */
export const inSentence = (said: string): string => said[0].toLowerCase() + said.slice(1);

const listed = (items: string[]) => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const minutesText = (n: number): string => (n % 60 === 0 ? (n === 60 ? '1 hour' : `${n / 60} hours`) : n === 1 ? '1 minute' : `${n} minutes`);
export const daysText = (days: number[]): string => {
  const key = days.join();
  return key === '1,2,3,4,5' ? 'weekday' : key === '0,6' ? 'Saturday and Sunday' : key === '0,1,2,3,4,5,6' ? 'day' : listed(days.map((d) => capital(DAYS[d])));
};
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const lastPart = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;

const EVENT: Record<SystemMoment, string> = {
  locked: 'the computer is locked', unlocked: 'the computer is unlocked', woken: 'the computer wakes up', started: 'Chute starts',
  online: 'the network is back', plugged: 'the power is connected', unplugged: 'the power is disconnected',
};

export function triggerText(t: Trigger, oneTime: boolean, now: Date): string {
  const on = oneTime ? 'When' : 'Every time';
  switch (t.kind) {
    case 'once':
      return momentText(t.at, now);
    case 'daily':
      return `Every day at ${t.time}`;
    case 'weekly':
      return `Every ${daysText(t.days)} at ${t.time}`;
    case 'monthly':
      return `Every month on the ${ordinal(t.day)} at ${t.time}`;
    case 'every':
      return `Every ${minutesText(t.minutes)}`;
    case 'idle':
      return `${on} nothing has happened for ${minutesText(t.minutes)}${t.evenIfAwake ? ', even while an app keeps the screen on' : ''}`;
    case 'system':
      return `${on} ${EVENT[t.event]}`;
    case 'app':
      return `${on} ${t.app} is ${t.event}`;
    case 'file':
      return `${on} a file ${t.contains ? `with “${t.contains}” in its name ` : ''}arrives in ${lastPart(t.folder)}`;
    case 'battery':
      return `${on} the battery drops below ${t.below}%`;
  }
}

export function conditionText(c: Condition): string {
  switch (c.kind) {
    case 'between':
      return `between ${c.from} and ${c.to}`;
    case 'days':
      return `on ${c.days.join() === '1,2,3,4,5' ? 'weekdays' : daysText(c.days)}`;
    case 'running':
      return `if ${c.app} is ${c.is ? 'open' : 'closed'}`;
    case 'plugged':
      return c.is ? 'on mains power' : 'on battery';
  }
}

export const POWER_TEXT: Record<PowerAction, string> = {
  shutdown: 'shut down the computer', restart: 'restart the computer', sleep: 'put the computer to sleep', lock: 'lock the computer',
};

const hostOf = (target: string) => (/^https:/i.test(target) && URL.canParse(target) ? new URL(target).host.replace(/^www\./, '') : target);

/** Never throws: the whole list is shown with it. */
export function stepText(s: StepWork): string {
  switch (s.do) {
    case 'remind':
      return `remind you: ${s.text}`;
    case 'ask':
      return `ask “${s.question}”`;
    case 'task':
      return `do “${s.prompt}”`;
    case 'open':
      return `open ${hostOf(s.target)}`;
    case 'power':
      return POWER_TEXT[s.what];
  }
}

export function sentence(draft: Pick<Draft, 'trigger' | 'conditions' | 'steps' | 'oneTime'>, now: Date): string {
  const only = draft.conditions.length ? `, only ${listed(draft.conditions.map(conditionText))}` : '';
  const steps = listed(draft.steps.map((s) => `${s.afterMinutes ? `${minutesText(s.afterMinutes)} later ` : ''}${stepText(s)}`));
  return `${triggerText(draft.trigger, draft.oneTime, now)}${only}, ${steps.replace(/[.!]$/, '')}.`;
}
