import crypto from 'node:crypto';
import { acts, Automation, AutomationRun, conditionText, holds, MINUTE, nextTime, ON_THE_CLOCK, Trigger, triggerText } from '../../shared/automation';
import { AutomationBook } from './book';

export interface Missed {
  automation: Automation;
  dueAt: number;
  kind: 'skipped' | 'interrupted';
}
export interface Clock {
  now(): Date;
  /** Returns how to stop it. */
  every(ms: number, fn: () => void): () => void;
}
export interface Facts {
  apps: string[];
  plugged?: boolean;
}

/** Within this, it is simply on time. */
export const ON_TIME = MINUTE;
const LATE = 60 * MINUTE;
const HOUR = 60 * MINUTE;
const MOST_PER_HOUR = 20;
const TOO_OFTEN = 'More than 20 times in an hour.';
const MOST_FAILURES = 3;
export const STARTED_IT = 'You started it';

/**
 * Compares the clock with the list, once a second. A long timer would stop during sleep and not notice a changed clock.
 * Everything is on disk before a run starts: a shutdown that was not would come back after every start.
 */
export class Scheduler {
  private waiting: AutomationRun[] = [];
  private stopClock?: () => void;
  private ticking = false;

  constructor(
    private book: AutomationBook,
    private clock: Clock,
    private facts: () => Promise<Facts>,
    private start: (automation: Automation, run: AutomationRun) => void,
    private tell: (missed: Missed) => void,
  ) {}

  async begin(): Promise<void> {
    for (const run of this.book.unfinished()) {
      if (run.state === 'waiting') {
        this.waiting.push(run);
        continue;
      }
      const automation = this.book.get(run.automationId)!;
      this.book.saveRun({ ...run, state: 'failed', note: 'Chute stopped halfway this step, so it was not repeated.' });
      this.tell({ automation, dueAt: run.dueAt, kind: 'interrupted' });
    }
    this.stopClock = this.clock.every(1000, () => void this.tick());
  }

  stop(): void {
    this.stopClock?.();
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = this.clock.now();
      const at = now.getTime();
      for (const run of this.waiting.filter((r) => (r.stepDueAt ?? r.dueAt) <= at)) {
        const automation = this.book.get(run.automationId);
        this.waiting = this.waiting.filter((r) => r.id !== run.id);
        if (!automation) continue;
        const due = run.stepDueAt ?? run.dueAt;
        if (this.tooLate(automation, at - due, run.step)) this.skip(automation, run, due, at);
        else this.hand(automation, run);
      }
      // The clocks have changed, or the computer has travelled; possibly while Chute was off.
      const moved = now.getTimezoneOffset() !== (this.book.offset ?? now.getTimezoneOffset());
      if (moved || this.book.offset === undefined) this.book.offset = now.getTimezoneOffset();
      for (const a of this.book.list()) {
        if (a.state !== 'on' || a.nextAt === undefined) continue;
        if (a.nextAt <= at) await this.due(a, now);
        else if (a.trigger.kind === 'every' ? a.nextAt - at > a.trigger.minutes * MINUTE : moved && a.trigger.kind !== 'once') this.book.update(a.id, { nextAt: nextTime(a.trigger, now) });
      }
    } finally {
      this.ticking = false;
    }
  }

  private async due(a: Automation, now: Date): Promise<void> {
    const dueAt = lastBefore(a.trigger, a.nextAt!, now);
    const over = a.trigger.kind === 'once';
    const met = await this.meets(a, now);
    // Paused, removed or changed in the meantime.
    const still = this.book.get(a.id);
    if (still?.state !== 'on' || still.nextAt !== a.nextAt) return;
    this.book.update(a.id, over ? { state: 'done', nextAt: undefined } : { nextAt: nextTime(a.trigger, now) });
    const run = this.newRun(a, triggerText(a.trigger, a.oneTime, new Date(dueAt)), dueAt);
    if (!met) {
      if (over) this.book.saveRun({ ...run, state: 'skipped', note: `Not done: only ${a.conditions.map(conditionText).join(' and ')}.` });
      return;
    }
    if (this.tooLate(a, now.getTime() - dueAt, 0)) this.skip(a, run, dueAt, now.getTime());
    else this.begins(a, run);
  }

  /** Something happened that this automation waits for. */
  async fire(id: string, trigger: string): Promise<void> {
    const now = this.clock.now();
    const asked = this.book.get(id);
    if (asked?.state !== 'on' || !(await this.meets(asked, now))) return;
    // Looked up again: it may have been switched off meanwhile, or have started for the file next to this one.
    const a = this.book.get(id);
    if (a?.state !== 'on') return;
    if (a.oneTime) this.book.update(id, { state: 'done' });
    this.begins(a, this.newRun(a, trigger, now.getTime()));
  }

  /** Asked for by the user, whatever the conditions say. */
  runNow(id: string): void {
    const a = this.book.get(id);
    if (a) this.hand(a, this.store(this.newRun(a, STARTED_IT, this.clock.now().getTime())));
  }

  /** Something came that it could not take on; kept with its runs. */
  passed(id: string, note: string): void {
    const a = this.book.get(id);
    if (a) this.book.saveRun({ ...this.newRun(a, note, this.clock.now().getTime()), state: 'skipped', note });
  }

  private async meets(a: Automation, now: Date): Promise<boolean> {
    if (a.conditions.length === 0) return true;
    const needs = a.conditions.some((c) => c.kind === 'running' || c.kind === 'plugged');
    const facts = needs ? await this.facts().catch(() => undefined) : { apps: [] };
    // Not known is not the same as met.
    return facts !== undefined && holds(a.conditions, { now, ...facts });
  }

  private newRun(a: Automation, trigger: string, dueAt: number): AutomationRun {
    return { id: crypto.randomUUID(), automationId: a.id, trigger, dueAt, startedAt: this.clock.now().getTime(), state: 'waiting', step: 0, results: [] };
  }

  private begins(a: Automation, run: AutomationRun): void {
    const runs = this.book.runs(a.id);
    const since = run.startedAt - HOUR;
    // The previous round is still busy: a repeat does not pile up.
    if (a.trigger.kind === 'every' && runs.some((r) => r.state === 'waiting' || r.state === 'running')) return;
    if (runs.filter((r) => r.startedAt > since && r.state !== 'skipped').length >= MOST_PER_HOUR) {
      if (runs[0].note !== TOO_OFTEN) this.book.saveRun({ ...run, state: 'skipped', note: TOO_OFTEN });
      return;
    }
    this.hand(a, this.store(run));
  }

  private store(run: AutomationRun): AutomationRun {
    this.book.saveRun(run);
    this.book.settle();
    return run;
  }

  private hand(a: Automation, run: AutomationRun): void {
    this.start(a, run);
  }

  /** The runner has done a step and the next one is for later. */
  wait(run: AutomationRun): void {
    this.book.saveRun(run);
    this.waiting.push(run);
  }

  /** Paused, changed or removed: nothing of it may still start. */
  forget(automationId: string): void {
    this.waiting = this.waiting.filter((r) => r.automationId !== automationId);
    for (const run of this.book.runs(automationId)) if (run.state === 'waiting') this.book.saveRun({ ...run, state: 'skipped', stepDueAt: undefined, note: 'You stopped it.' });
  }

  /**
   * A run that had to wait for the user, the lock screen or another run. Says true when it is too late for it now.
   * What waits for a moment on the clock is not for hours later, and nothing switches a computer off after it has slept.
   */
  expired(a: Automation, run: AutomationRun, since: number, slept: boolean): boolean {
    const now = this.clock.now().getTime();
    const late = now - since;
    const power = a.steps.slice(run.step).some((s) => s.do === 'power');
    if (!(power && slept && late > ON_TIME) && !(late > LATE && (power || ON_THE_CLOCK.includes(a.trigger.kind)))) return false;
    this.skip(a, run, run.stepDueAt ?? run.dueAt, now);
    return true;
  }

  /** Too long ago to still do. A computer that has just been switched on is never switched off for yesterday. */
  private tooLate(a: Automation, late: number, step: number): boolean {
    if (late <= ON_TIME) return false;
    const steps = a.steps.slice(step);
    return steps.some((s) => s.do === 'power') || (acts({ steps }) && late > LATE);
  }

  private skip(automation: Automation, run: AutomationRun, dueAt: number, now: number): void {
    this.book.saveRun({ ...run, state: 'skipped', stepDueAt: undefined, note: `Skipped, because it was ${Math.round((now - dueAt) / MINUTE)} minutes late.` });
    this.tell({ automation, dueAt, kind: 'skipped' });
  }

  /** The last word about a run. Says "paused" when it failed too often. */
  finished(run: AutomationRun): 'paused' | undefined {
    this.book.saveRun(run);
    const a = this.book.get(run.automationId);
    if (!a) return undefined;
    if (run.state === 'done' && a.failures > 0) this.book.update(a.id, { failures: 0 });
    if (run.state !== 'failed') return undefined;
    const failures = a.failures + 1;
    const pause = failures >= MOST_FAILURES && a.state === 'on';
    this.book.update(a.id, pause ? { failures, state: 'paused', reason: `It failed three times in a row. Last: ${run.note ?? 'unknown'}` } : { failures });
    return pause ? 'paused' : undefined;
  }
}

/** After days of sleep the last missed moment is the one that still means something. */
function lastBefore(trigger: Trigger, first: number, now: Date): number {
  if (trigger.kind === 'every') return first + Math.floor((now.getTime() - first) / (trigger.minutes * MINUTE)) * trigger.minutes * MINUTE;
  let last = first;
  for (let i = 0; i < 1000; i++) {
    const next = trigger.kind === 'once' ? undefined : nextTime(trigger, new Date(last));
    if (next === undefined || next > now.getTime()) return last;
    last = next;
  }
  return last;
}
