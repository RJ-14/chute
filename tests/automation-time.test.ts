// @vitest-environment node
process.env.TZ = 'Europe/Amsterdam';
import { describe, expect, it } from 'vitest';
import { acts, Draft, holds, inSentence, momentText, nextTime, readDraft, sameApp, sentence, stepText, Trigger } from '../src/shared/automation';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const now = at(2026, 12, 26, 14, 42); // a Saturday
const next = (t: Trigger, after: Date) => {
  const n = nextTime(t, after);
  return n === undefined ? undefined : new Date(n).toString().slice(0, 21);
};
const draft = (d: Partial<Draft>): Draft => ({ trigger: { kind: 'daily', time: '20:00' }, conditions: [], steps: [], oneTime: false, sendTo: [], ...d });

describe('when an automation is due', () => {
  it('runs in the time zone the tests assume', () => {
    expect(at(2027, 7, 1, 12).getTimezoneOffset()).toBe(-120);
  });

  it('daily 20:00 stays 20:00 across both clock changes', () => {
    const daily: Trigger = { kind: 'daily', time: '20:00' };
    expect(next(daily, at(2027, 3, 27, 20))).toBe('Sun Mar 28 2027 20:00');
    expect(next(daily, at(2027, 3, 28, 20))).toBe('Mon Mar 29 2027 20:00');
    expect(next(daily, at(2027, 10, 30, 20))).toBe('Sun Oct 31 2027 20:00');
    expect(next(daily, at(2027, 10, 31, 20))).toBe('Mon Nov 01 2027 20:00');
  });

  it('a missing 02:30 runs at the next valid minute', () => {
    expect(next({ kind: 'daily', time: '02:30' }, at(2027, 3, 27, 12))).toBe('Sun Mar 28 2027 03:00');
    expect(next({ kind: 'daily', time: '02:30' }, at(2027, 3, 28, 3))).toBe('Mon Mar 29 2027 02:30');
  });

  it('a double 02:30 runs once', () => {
    const t: Trigger = { kind: 'daily', time: '02:30' };
    const first = nextTime(t, at(2027, 10, 30, 12))!;
    expect(new Date(first).toString()).toContain('Oct 31 2027 02:30:00 GMT+0200');
    expect(next(t, new Date(first))).toBe('Mon Nov 01 2027 02:30');
  });

  it('weekly picks the next chosen day, not today when the time has passed', () => {
    const t: Trigger = { kind: 'weekly', days: [6, 1], time: '09:00' };
    expect(next(t, now)).toBe('Mon Dec 28 2026 09:00');
    expect(next(t, at(2026, 12, 26, 8))).toBe('Sat Dec 26 2026 09:00');
    expect(next({ kind: 'weekly', days: [6], time: '09:00' }, now)).toBe('Sat Jan 02 2027 09:00');
  });

  it('monthly on the 31st runs on the last day of a shorter month', () => {
    const t: Trigger = { kind: 'monthly', day: 31, time: '09:00' };
    expect(next(t, at(2027, 4, 1))).toBe('Fri Apr 30 2027 09:00');
    expect(next(t, at(2027, 4, 30, 9))).toBe('Mon May 31 2027 09:00');
    expect(next(t, at(2027, 12, 31, 10))).toBe('Mon Jan 31 2028 09:00');
  });

  it('once is due once, every counts from the last time, events have no time', () => {
    const later = now.getTime() + 60_000;
    expect(nextTime({ kind: 'once', at: later }, now)).toBe(later);
    expect(nextTime({ kind: 'once', at: later }, new Date(later))).toBeUndefined();
    expect(nextTime({ kind: 'every', minutes: 15 }, now)).toBe(now.getTime() + 15 * 60_000);
    expect(nextTime({ kind: 'idle', minutes: 30 }, now)).toBeUndefined();
  });
});

describe('conditions', () => {
  const facts = (h: number, m = 0) => ({ now: at(2026, 12, 26, h, m), apps: ['Google Chrome'], plugged: true });
  it('a period may pass midnight', () => {
    const night = [{ kind: 'between' as const, from: '22:00', to: '06:00' }];
    expect([23, 5].map((h) => holds(night, facts(h, 59)))).toEqual([true, true]);
    expect([6, 21].map((h) => holds(night, facts(h)))).toEqual([false, false]);
  });
  it('days, running apps and power', () => {
    expect(holds([{ kind: 'days', days: [6] }], facts(9))).toBe(true);
    expect(holds([{ kind: 'days', days: [1] }], facts(9))).toBe(false);
    expect(holds([{ kind: 'running', app: 'chrome', is: true }], facts(9))).toBe(true);
    expect(holds([{ kind: 'running', app: 'chrome', is: false }], facts(9))).toBe(false);
    expect(holds([{ kind: 'plugged', is: false }], facts(9))).toBe(false);
    expect(holds([{ kind: 'plugged', is: false }], { ...facts(9), plugged: undefined })).toBe(false);
  });
});

describe('reading what a model wrote', () => {
  const remind = [{ do: 'remind', text: 'Call Tom' }];
  const once = (when: unknown) => {
    const t = readDraft({ when, steps: remind }, now).trigger;
    return t.kind === 'once' ? new Date(t.at).toString().slice(0, 21) : t;
  };

  it('calculates the moment itself', () => {
    expect(once({ in: 60 })).toBe('Sat Dec 26 2026 15:42');
    expect(once({ on: 'today', time: '20:00' })).toBe('Sat Dec 26 2026 20:00');
    expect(once({ on: 'tomorrow', time: '09:00' })).toBe('Sun Dec 27 2026 09:00');
    expect(once({ on: 'monday', time: '9:00' })).toBe('Mon Dec 28 2026 09:00');
    expect(once({ on: 'saturday', time: '09:00' })).toBe('Sat Jan 02 2027 09:00');
    expect(once({ on: 'saturday', time: '18:00' })).toBe('Sat Dec 26 2026 18:00');
    expect(once({ on: '2027-01-03', time: '09:00' })).toBe('Sun Jan 03 2027 09:00');
  });

  it('reads repeats and events', () => {
    const t = (when: unknown) => readDraft({ when, steps: remind }, now);
    expect(t({ daily: '20:00' }).trigger).toEqual({ kind: 'daily', time: '20:00' });
    expect(t({ weekly: ['monday', 'fri'], time: '9:05' }).trigger).toEqual({ kind: 'weekly', days: [1, 5], time: '09:05' });
    expect(t({ monthly: 31, time: '09:00' }).trigger).toEqual({ kind: 'monthly', day: 31, time: '09:00' });
    expect(t({ every: 30 }).trigger).toEqual({ kind: 'every', minutes: 30 });
    expect(t({ idle: 30 })).toMatchObject({ trigger: { kind: 'idle', minutes: 30 }, oneTime: true });
    expect(readDraft({ when: { idle: 30 }, steps: remind, oneTime: false }, now).oneTime).toBe(false);
    expect(t({ event: 'unlocked' })).toMatchObject({ trigger: { kind: 'system', event: 'unlocked' }, oneTime: false });
    expect(t({ app: 'Mail', event: 'opened' }).trigger).toEqual({ kind: 'app', app: 'Mail', event: 'opened' });
    expect(t({ folder: 'C:/Users/me/Downloads', contains: 'invoice' }).trigger).toEqual({ kind: 'file', folder: 'C:/Users/me/Downloads', contains: 'invoice' });
    expect(t({ batteryBelow: 20 }).trigger).toEqual({ kind: 'battery', below: 20 });
    expect(t({ in: 5 }).oneTime).toBe(true);
  });

  const refused: Array<[string, unknown, RegExp]> = [
    ['a past moment', { when: { on: 'today', time: '09:00' }, steps: remind }, /already passed/],
    ['a day that does not exist', { when: { on: '2027-02-30', time: '09:00' }, steps: remind }, /not a day/],
    ['a strange time', { when: { daily: '25:00' }, steps: remind }, /HH:mm/],
    ['too often', { when: { every: 1 }, steps: remind }, /at least 5 minutes/],
    ['no steps', { when: { in: 5 }, steps: [] }, /at least one step/],
    ['too many steps', { when: { in: 5 }, steps: Array(11).fill(remind[0]) }, /at most 10 steps/],
    ['an empty text', { when: { in: 5 }, steps: [{ do: 'remind', text: ' ' }] }, /needs a text/],
    ['an unsafe address', { when: { in: 5 }, steps: [{ do: 'open', target: 'file:///c:/x.exe' }] }, /https/],
    ['a program path', { when: { in: 5 }, steps: [{ do: 'open', target: 'C:\\x\\evil.exe' }] }, /name of an app/],
    ['an unknown step', { when: { in: 5 }, steps: [{ do: 'automate' }] }, /Unknown step/],
    ['an unknown field', { when: { in: 5 }, steps: remind, sudo: true }, /Unknown field “sudo”/],
    ['two triggers', { when: { in: 5, daily: '09:00' }, steps: remind }, /one trigger/],
    ['someone who is not in the steps', { when: { in: 5 }, steps: [{ do: 'task', prompt: 'Mail the plan to Noor' }], sendTo: ['Tom'] }, /“Tom” is not named/],
    ['a relative folder', { when: { folder: 'Downloads' }, steps: remind }, /full path/],
    ['nothing', undefined, /when and what/],
  ];
  it.each(refused)('refuses %s', (_name, raw, message) => {
    expect(() => readDraft(raw, now)).toThrow(message);
  });

  it('keeps names that occur in a step', () => {
    expect(readDraft({ when: { in: 5 }, steps: [{ do: 'task', prompt: 'Mail the plan to Noor' }], sendTo: ['Noor'] }, now).sendTo).toEqual(['Noor']);
    // Part of a word is not a name.
    expect(() => readDraft({ when: { in: 5 }, steps: [{ do: 'task', prompt: 'Use the Noordhoff site' }], sendTo: ['Noor'] }, now)).toThrow(/not named/);
  });
});

describe('as a sentence', () => {
  it('says moments as people do', () => {
    expect(momentText(at(2026, 12, 26, 15, 42).getTime(), now)).toBe('Today at 15:42');
    expect(momentText(at(2026, 12, 27, 9).getTime(), now)).toBe('Tomorrow at 09:00');
    expect(momentText(at(2027, 1, 3, 9).getTime(), now)).toBe('3 January at 09:00');
    expect(momentText(at(2028, 1, 3, 9).getTime(), now)).toBe('3 January 2028 at 09:00');
  });

  it.each<[Partial<Draft>, string]>([
    [{ steps: [{ do: 'ask', question: 'How do you feel?' }] }, 'Every day at 20:00, ask “How do you feel?”.'],
    [{ trigger: { kind: 'idle', minutes: 30 }, oneTime: true, steps: [{ do: 'power', what: 'shutdown' }] }, 'When nothing has happened for 30 minutes, shut down the computer.'],
    [{ trigger: { kind: 'idle', minutes: 30 }, steps: [{ do: 'power', what: 'lock' }] }, 'Every time nothing has happened for 30 minutes, lock the computer.'],
    [{ trigger: { kind: 'once', at: at(2026, 12, 26, 15, 42).getTime() }, oneTime: true, steps: [{ do: 'remind', text: 'Call Tom' }] }, 'Today at 15:42, remind you: Call Tom.'],
    [{ trigger: { kind: 'file', folder: 'C:\\Users\\me\\Downloads' }, steps: [{ do: 'task', prompt: 'Rename it' }, { do: 'open', target: 'Mail', afterMinutes: 5 }] }, 'Every time a file arrives in Downloads, do “Rename it” and 5 minutes later open Mail.'],
    [{ trigger: { kind: 'weekly', days: [1, 5], time: '09:00' }, conditions: [{ kind: 'running', app: 'Mail', is: true }], steps: [{ do: 'open', target: 'https://example.com/a' }] }, 'Every Monday and Friday at 09:00, only if Mail is open, open example.com.'],
    [{ trigger: { kind: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' }, steps: [{ do: 'remind', text: 'Stand up' }] }, 'Every weekday at 09:00, remind you: Stand up.'],
  ])('%#', (d, text) => {
    expect(sentence(draft(d), now)).toBe(text);
  });

  it('fits in the middle of a sentence without spoiling the month', () => {
    expect(inSentence(momentText(at(2026, 12, 26, 20).getTime(), now))).toBe('today at 20:00');
    expect(inSentence(momentText(at(2027, 1, 3, 9).getTime(), now))).toBe('3 January at 09:00');
  });

  it('knows what acts', () => {
    expect(acts(draft({ steps: [{ do: 'remind', text: 'x' }, { do: 'ask', question: 'y' }] }))).toBe(false);
    expect(acts(draft({ steps: [{ do: 'remind', text: 'x' }, { do: 'open', target: 'Mail' }] }))).toBe(true);
  });
});

describe('what goes wrong quietly', () => {
  const at = new Date(2026, 11, 26, 14, 42);
  it('once does not go with a repeating time', () => {
    expect(() => readDraft({ when: { daily: '15:00' }, steps: [{ do: 'remind', text: 'x' }], oneTime: true }, at)).toThrow('“oneTime” does not go with a repeating time');
  });
  it('an app is found by the name of its maker too', () => {
    expect(sameApp('ms-teams', 'Microsoft Teams')).toBe(true);
    expect(sameApp('ms-teams', 'Microsoft')).toBe(false);
  });
  it('a sentence can always be made', () => {
    expect(stepText({ do: 'open', target: 'https://my site.com' })).toBe('open https://my site.com');
  });
});
