import crypto from 'node:crypto';
import { Automation, AutomationRun, Card, inSentence, MINUTE, momentText, PowerAction, sentence, Step, stepText } from '../../shared/automation';
import { AutomationBook } from './book';
import { Missed, ON_TIME, Scheduler, STARTED_IT } from './scheduler';

export type TaskEnd = { state: 'done' } | { state: 'failed'; note: string } | { state: 'stopped' } | { state: 'declined' } | { state: 'needs-you' } | { state: 'needs-vault' };

export interface RunnerDeps {
  now(): Date;
  idleSeconds(): number;
  /** Chute is working for the user. */
  busy(): boolean;
  locked(): boolean;
  preview(): boolean;
  task(prompt: string, automation: Automation, run: AutomationRun): Promise<TaskEnd>;
  /** Stops the task this runner started. */
  stopTask(): void;
  open(target: string): Promise<void>;
  /** Does it at once. */
  switchOff(what: PowerAction): Promise<void>;
  /** Cards that have to survive a restart. */
  saved: { read(): Card[]; write(cards: Card[]): void };
  changed(): void;
  /** Something the user should see now. */
  attention(card: Card): void;
}

interface Job {
  a: Automation;
  run: AutomationRun;
  since?: number;
  notBefore?: number;
  card?: string;
  /** Waits until the user opens the vault. */
  vault?: boolean;
}
interface Countdown {
  card: string;
  began: number;
  /** Movements in this time are not a sign. */
  grace: number;
  end(result: 'done' | 'stopped'): void;
}

const QUIET_S = 20;
const PATIENCE_MS = 2 * MINUTE;
const NOTICE_MS = 10_000;
const COUNTDOWN_MS = MINUTE;
/** The hand that has just asked for it still leaves the keyboard or mouse. */
const GRACE_MS = 3000;
const SNOOZE_MS = 10 * MINUTE;
const ANSWER_MS = 10 * MINUTE;
const LATE_MS = MINUTE;
const AWAKE_MS = 3000;

const COUNTING: Record<'shutdown' | 'restart', string> = { shutdown: 'Shutting down the computer', restart: 'Restarting the computer' };
const DID: Record<PowerAction, string> = { shutdown: 'Shut down the computer', restart: 'Restarted the computer', sleep: 'Put the computer to sleep', lock: 'Locked the computer' };
const fleeting = (c: Card) => c.kind === 'starting' || c.kind === 'power';

/** Does the steps, one automation at a time and only when it does not get in the way of the user. */
export class Runner {
  private lane: Job[] = [];
  private active?: Job & { superseded?: boolean; dropped?: boolean };
  private shown: Card[];
  private count?: Countdown;
  private answerBy?: number;
  private unanswered = false;
  private lastTick?: number;

  constructor(private deps: RunnerDeps, private book: AutomationBook, private scheduler: () => Scheduler) {
    this.shown = deps.saved.read();
  }

  cards(): Card[] {
    return this.shown;
  }

  working(id?: string): boolean {
    return Boolean(this.active) && (id === undefined || this.active!.a.id === id);
  }

  private show(card: Card): void {
    // The same reminder or question again takes the place of the one nobody has answered.
    const says = (c: Card) => (c.kind === 'reminder' ? c.text : c.kind === 'question' ? c.question : undefined);
    this.setCards([...this.shown.filter((c) => c.kind !== card.kind || says(c) === undefined || says(c) !== says(card)), card]);
    this.deps.attention(card);
  }

  private setCards(cards: Card[]): void {
    const lasting = (list: Card[]) => list.filter((c) => !fleeting(c));
    const ids = (list: Card[]) => lasting(list).map((c) => c.id).join();
    const save = ids(cards) !== ids(this.shown);
    this.shown = cards;
    if (save) this.deps.saved.write(lasting(cards));
    this.deps.changed();
  }

  private drop(id?: string): void {
    if (id && this.shown.some((c) => c.id === id)) this.setCards(this.shown.filter((c) => c.id !== id));
  }

  private tellAbout(kind: 'missed' | 'stopped' | 'needs-you' | 'paused', automation: Automation, text: string): void {
    // One line about each automation: the latest.
    const others = this.shown.filter((c) => !('automationId' in c && c.automationId === automation.id));
    this.shown = others;
    this.show({ id: crypto.randomUUID(), kind, automationId: automation.id, text });
  }

  private name(a: Automation): string {
    return `“${sentence(a, this.deps.now()).replace(/\.$/, '')}”`;
  }

  missed({ automation, dueAt, kind }: Missed): void {
    const text =
      kind === 'interrupted'
        ? `Chute stopped halfway ${this.name(automation)}. It was not repeated.`
        : `${this.name(automation)} was skipped: it was for ${inSentence(momentText(dueAt, this.deps.now()))}.`;
    this.tellAbout('missed', automation, text);
  }

  /** Starts with the first step that is due and goes on to the next that has to wait. */
  add(a: Automation, run: AutomationRun): void {
    this.advance({ a, run });
  }

  private advance(job: Job): void {
    for (;;) {
      const step = job.a.steps[job.run.step];
      if (!step) return this.finish(job, 'done');
      const due = job.run.stepDueAt ?? job.run.dueAt;
      if (step.do === 'remind' || step.do === 'ask') {
        const late = this.deps.now().getTime() - due > LATE_MS;
        const base = { id: `${job.run.id}:${job.run.step}`, dueAt: due, late };
        this.show(step.do === 'remind' ? { ...base, kind: 'reminder', text: step.text } : { ...base, kind: 'question', question: step.question });
        if (this.next(job, step.do === 'remind' ? 'Reminded you' : `Asked “${step.question}”`)) return undefined;
        continue;
      }
      this.lane.push({ ...job, since: undefined });
      return undefined;
    }
  }

  /** Says true when the next step is for later. */
  private next(job: Job, result: string): boolean {
    const step = job.run.step + 1;
    const wait = job.a.steps[step]?.afterMinutes;
    const at = this.deps.now().getTime();
    job.run = { ...job.run, state: 'waiting', step, stepDueAt: at + (wait ?? 0) * MINUTE, results: [...job.run.results, result] };
    if (wait) this.scheduler().wait(job.run);
    else this.book.saveRun(job.run);
    this.deps.changed();
    return Boolean(wait);
  }

  private finish(job: Job, state: AutomationRun['state'], note?: string): void {
    const paused = this.scheduler().finished({ ...job.run, state, stepDueAt: undefined, note });
    if (paused) this.tellAbout('paused', job.a, `${this.name(job.a)} is paused: it failed three times in a row. ${note ?? ''}`.trim());
    else if (state === 'failed') this.tellAbout('stopped', job.a, `${this.name(job.a)} did not work: ${note}`);
    this.deps.changed();
  }

  /** Once a second. */
  async tick(): Promise<void> {
    const now = this.deps.now().getTime();
    this.countDown(now);
    const slept = this.lastTick !== undefined && now - this.lastTick > ON_TIME;
    this.lastTick = now;
    for (const job of [...this.lane]) {
      const since = Math.max(job.run.stepDueAt ?? job.run.dueAt, job.notBefore ?? 0);
      if (!this.scheduler().expired(job.a, job.run, since, slept)) continue;
      this.drop(job.card);
      this.lane = this.lane.filter((j) => j !== job);
    }
    if (this.active) {
      if (this.answerBy && now >= this.answerBy) {
        this.answerBy = undefined;
        this.unanswered = true;
        this.deps.stopTask();
      }
      return;
    }
    if (this.count) return;
    const ready = this.lane.filter((j) => !j.vault && (j.notBefore ?? 0) <= now);
    // Behind a locked screen only this can go on, whatever is waiting before it.
    const power = (j: Job) => j.a.steps[j.run.step].do === 'power';
    const job = (this.deps.locked() ? ready.find(power) : undefined) ?? ready[0];
    if (!job) return;
    const step = job.a.steps[job.run.step];
    if (this.deps.busy() || (this.deps.locked() && !power(job))) {
      this.drop(job.card);
      Object.assign(job, { since: undefined, card: undefined });
      return;
    }
    // These count down first, or only open something.
    const direct = (step.do === 'power' && (step.what === 'shutdown' || step.what === 'restart')) || (step.do === 'open' && /^https:/i.test(step.target));
    if (!direct && this.deps.idleSeconds() < QUIET_S) {
      job.since ??= now;
      if (now - job.since < PATIENCE_MS) return;
      const card = this.shown.find((c) => c.id === job.card);
      if (!card) {
        job.card = crypto.randomUUID();
        this.show({ id: job.card, kind: 'starting', text: stepText(step), endsAt: now + NOTICE_MS });
        return;
      }
      if (card.kind === 'starting' && now < card.endsAt) return;
    }
    this.drop(job.card);
    this.lane = this.lane.filter((j) => j !== job);
    // Not awaited: the clock has to go on, for the countdown and for an answer that does not come.
    void this.perform(job, step);
  }

  private async perform(job: Job, step: Step): Promise<void> {
    this.active = job;
    try {
      if (this.deps.preview()) {
        this.finish(job, 'needs-you', 'Chute only shows what it would do.');
        this.tellAbout('needs-you', job.a, `${this.name(job.a)} did not run, because Chute now only shows what it would do. Let it click and type first.`);
        return;
      }
      if (step.do === 'power') {
        await this.powerStep(job, step.what);
        return;
      }
      // From here a restart in the middle means: do not do this again.
      this.book.saveRun({ ...job.run, state: 'running' });
      this.book.settle();
      this.deps.changed();
      if (step.do === 'open') {
        await this.deps.open(step.target);
        this.go(job, `Opened ${step.target}`);
        return;
      }
      if (step.do !== 'task') return;
      this.unanswered = false;
      const end = await this.deps.task(step.prompt, job.a, job.run);
      this.answerBy = undefined;
      if (end.state === 'done') this.go(job, `Done: ${step.prompt}`);
      else if (end.state === 'failed') this.finish(job, 'failed', end.note);
      else if (end.state === 'needs-vault' && !this.active?.dropped) {
        job.run = { ...job.run, state: 'waiting' };
        this.book.saveRun(job.run);
        this.lane.push({ ...job, vault: true, since: undefined, card: undefined });
        this.tellAbout('needs-you', job.a, `${this.name(job.a)} waits, because the vault is locked. It goes on when you open it.`);
      } else if (end.state === 'declined') this.finish(job, 'skipped', 'You said no.');
      else if (this.unanswered || end.state === 'needs-you') {
        this.finish(job, 'needs-you', 'It had a question and got no answer.');
        this.tellAbout('needs-you', job.a, `${this.name(job.a)} had a question and stopped, because there was no answer.`);
      } else if (this.active?.superseded) {
        this.finish(job, 'skipped', 'Stopped, because you gave Chute something to do.');
        this.tellAbout('stopped', job.a, `${this.name(job.a)} stopped halfway, because you gave Chute something to do.`);
      } else this.finish(job, 'skipped', 'You stopped it.');
    } catch (err) {
      this.finish(job, 'failed', err instanceof Error ? err.message : String(err));
    } finally {
      this.active = undefined;
      this.answerBy = undefined;
    }
  }

  private go(job: Job, result: string): void {
    if (this.active?.dropped) return this.finish({ ...job, run: { ...job.run, results: [...job.run.results, result] } }, 'skipped', 'You stopped it.');
    if (!this.next(job, result)) this.advance(job);
    return undefined;
  }

  private async powerStep(job: Job, what: PowerAction): Promise<void> {
    const before = job.run;
    if (what === 'shutdown' || what === 'restart') {
      // Whatever happens after the countdown, this one is over.
      this.finish({ ...job, run: { ...before, results: [...before.results, DID[what]] } }, 'done');
      if ((await this.power(what, undefined, before.trigger === STARTED_IT ? GRACE_MS : 0)) === 'stopped') this.book.saveRun({ ...before, state: 'skipped', stepDueAt: undefined, note: 'You stopped the countdown.' });
      this.deps.changed();
      return;
    }
    this.book.saveRun({ ...before, state: 'running' });
    this.book.settle();
    await this.deps.switchOff(what);
    this.go(job, DID[what]);
  }

  /** Shutdown and restart count down first, over everything, and any sign of the user stops them. */
  async power(what: PowerAction, signal?: AbortSignal, grace = GRACE_MS): Promise<'done' | 'stopped'> {
    if (signal?.aborted) return 'stopped';
    if (what === 'shutdown' || what === 'restart') {
      if (this.count) return 'stopped';
      const began = this.deps.now().getTime();
      const card = crypto.randomUUID();
      const result = await new Promise<'done' | 'stopped'>((resolve) => {
        this.count = { card, began, grace, end: resolve };
        signal?.addEventListener('abort', () => resolve('stopped'), { once: true });
        this.show({ id: card, kind: 'power', text: COUNTING[what], endsAt: began + COUNTDOWN_MS });
      });
      this.count = undefined;
      this.drop(card);
      if (result === 'stopped') return result;
      this.book.settle();
    }
    await this.deps.switchOff(what);
    return 'done';
  }

  private countDown(now: number): void {
    if (!this.count) return;
    // Whole seconds, so the last touch can be up to a second earlier than this says.
    const touched = now - this.deps.idleSeconds() * 1000 - 1000;
    // Well past the end: the computer slept through it, and has just been woken.
    const slept = now > this.count.began + COUNTDOWN_MS + AWAKE_MS;
    if (slept || touched > this.count.began + this.count.grace) this.count.end('stopped');
    else if (now >= this.count.began + COUNTDOWN_MS) this.count.end('done');
  }

  vaultOpened(): void {
    for (const job of this.lane.filter((j) => j.vault)) {
      job.vault = undefined;
      this.setCards(this.shown.filter((c) => !(c.kind === 'needs-you' && c.automationId === job.a.id)));
    }
  }

  /** The user starts something: what an automation was doing stops. */
  userStarts(): void {
    if (this.active) this.active.superseded = true;
    this.count?.end('stopped');
  }

  /** A question of the running task is on the screen, or no longer. */
  asking(open: boolean): void {
    this.answerBy = open && this.active ? this.deps.now().getTime() + ANSWER_MS : undefined;
  }

  answer(cardId: string, value: string): void {
    const card = this.shown.find((c) => c.id === cardId);
    if (!card) return;
    const job = this.lane.find((j) => j.card === cardId);
    const now = this.deps.now().getTime();
    this.drop(cardId);
    switch (card.kind) {
      case 'reminder':
        if (value === 'later') this.book.add({ trigger: { kind: 'once', at: now + SNOOZE_MS }, conditions: [], steps: [{ do: 'remind', text: card.text }], oneTime: true, sendTo: [] });
        break;
      case 'question':
        if (value.trim()) this.book.addEntry({ automationId: this.ownerOf(cardId), question: card.question, answer: value.trim(), at: now });
        break;
      case 'starting':
        if (!job) break;
        if (value === 'wait') Object.assign(job, { notBefore: now + SNOOZE_MS, since: undefined, card: undefined });
        else {
          this.lane = this.lane.filter((j) => j !== job);
          this.finish(job, 'skipped', 'You skipped it.');
        }
        break;
      case 'power':
        this.count?.end('stopped');
        break;
      default:
        if (value === 'again') this.scheduler().runNow(card.automationId);
        if (value === 'on') this.book.update(card.automationId, { state: 'on' });
    }
    this.deps.changed();
  }

  private ownerOf(cardId: string): string {
    const runId = cardId.split(':')[0];
    return this.book.list().find((a) => this.book.runs(a.id).some((r) => r.id === runId))?.id ?? '';
  }

  /** Removed, changed or paused by the user: nothing of it may still start. */
  forget(automationId: string): void {
    for (const job of this.lane.filter((j) => j.a.id === automationId)) {
      this.drop(job.card);
      this.finish(job, 'skipped', 'You stopped it.');
    }
    this.lane = this.lane.filter((j) => j.a.id !== automationId);
    if (this.active?.a.id === automationId) {
      this.active.dropped = true;
      if (this.count) this.count.end('stopped');
      else if (this.active.a.steps[this.active.run.step]?.do === 'task') this.deps.stopTask();
    }
    this.setCards(this.shown.filter((c) => !('automationId' in c && c.automationId === automationId)));
  }
}
