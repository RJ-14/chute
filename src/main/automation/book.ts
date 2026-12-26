import crypto from 'node:crypto';
import { Automation, AutomationRun, Draft, JournalEntry, nextTime } from '../../shared/automation';
import { LocalStore } from '../db/store';

const KEEP_MS = 90 * 24 * 60 * 60_000;
const KEEP_RUNS = 200;

/** The automations, what they did, and the answers to their questions, as they are on disk. */
export class AutomationBook {
  /** The scheduler looks every second. */
  private all: Automation[];

  constructor(private store: LocalStore, private now: () => Date = () => new Date()) {
    this.all = store.listRecords<Automation>('automations');
  }

  list(): Automation[] {
    return this.all;
  }

  get(id: string): Automation | undefined {
    return this.all.find((a) => a.id === id);
  }

  add(draft: Draft): Automation {
    const { trigger, conditions, steps, oneTime, sendTo } = draft;
    const automation: Automation = { id: crypto.randomUUID(), trigger, conditions, steps, oneTime, sendTo, state: 'on', failures: 0, createdAt: this.now().getTime() };
    automation.nextAt = this.plan(automation);
    this.all = [automation, ...this.all];
    this.save(automation);
    return automation;
  }

  /** Planned again from now when it is switched on or its trigger changes. */
  update(id: string, patch: Partial<Omit<Automation, 'id'>>): Automation {
    const old = this.get(id);
    if (!old) throw new Error('That automation no longer exists.');
    const next: Automation = { ...old, ...patch };
    if ((patch.state === 'on' && old.state !== 'on') || patch.trigger) {
      Object.assign(next, { failures: 0, reason: undefined });
      if (!('nextAt' in patch)) next.nextAt = this.plan(next);
    }
    this.all = this.all.map((a) => (a.id === id ? next : a));
    this.save(next);
    return next;
  }

  remove(id: string): void {
    this.all = this.all.filter((a) => a.id !== id);
    this.store.dropRecords('automations', [id]);
    this.store.dropRecords('automation_runs', this.runs(id).map((r) => r.id));
  }

  /** One moment stays that moment, also when the yes came a little late. */
  private plan(a: Automation): number | undefined {
    return a.trigger.kind === 'once' ? a.trigger.at : nextTime(a.trigger, this.now());
  }

  private save(a: Automation): void {
    this.store.putRecord('automations', a, a.id, a.createdAt);
  }

  runs(id: string): AutomationRun[] {
    return this.store.listRecords<AutomationRun>('automation_runs', id);
  }

  saveRun(run: AutomationRun): void {
    // Removed while it was at work: nothing is kept of it.
    if (!this.get(run.automationId)) return;
    this.store.putRecord('automation_runs', run, run.automationId, run.startedAt);
    const oldest = this.now().getTime() - KEEP_MS;
    const over = this.runs(run.automationId).filter((r, i) => r.id !== run.id && (i >= KEEP_RUNS || r.startedAt < oldest));
    this.store.dropRecords('automation_runs', over.map((r) => r.id));
  }

  /** Runs that have a step to come, or had one under way when Chute stopped. */
  unfinished(): AutomationRun[] {
    return this.all.flatMap((a) => this.runs(a.id)).filter((r) => r.state === 'waiting' || r.state === 'running');
  }

  /** Now, not in a moment: what follows may switch the computer off. */
  settle(): void {
    this.store.flush();
  }

  /** Minutes from UTC when the times were last worked out. */
  get offset(): number | undefined {
    return this.store.getSettingValue<number | undefined>('automationOffset', undefined);
  }
  set offset(minutes: number) {
    this.store.setSettingValue('automationOffset', minutes);
  }

  journal(): JournalEntry[] {
    return this.store.listRecords<JournalEntry>('journal');
  }

  addEntry(entry: Omit<JournalEntry, 'id'>): void {
    this.store.putRecord('journal', { ...entry, id: crypto.randomUUID() } as JournalEntry, entry.automationId, entry.at);
  }

  removeEntry(id: string): void {
    this.store.dropRecords('journal', [id]);
  }
}
