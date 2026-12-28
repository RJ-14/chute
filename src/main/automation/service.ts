import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  acts, Automation, AutomationState, Card, Draft, JournalEntry, MINUTE, PowerAction, Proposal, readDraft, sentence,
} from '../../shared/automation';
import { SendCommandRequest, SendCommandResponse } from '../../shared/ipc';
import { Need } from '../../shared/permissions';
import { isPhone } from '../permissions/needs';
import { LocalStore } from '../db/store';
import { OSDriver } from '../os/driver';
import { tellsLock } from '../system/lock';
import { powerCommand } from '../system/power';
import { AutomationBook } from './book';
import { answersFor } from './journal';
import { Runner, TaskEnd } from './runner';
import { Scheduler } from './scheduler';
import { homePath, SignalSources, Signals } from './signals';

/** `name`: somebody other than the owner. */
export type AskedBy = 'user' | 'model' | 'program' | { name: string };

export interface AutomationHost {
  store: LocalStore;
  now(): Date;
  platform: NodeJS.Platform;
  sources: Pick<SignalSources, 'idleSeconds' | 'awake' | 'apps' | 'online' | 'on' | 'battery'> & { plugged?(): boolean };
  locked(): boolean;
  engine: { readonly busy: boolean; runCommand(req: SendCommandRequest): Promise<SendCommandResponse>; interrupt(): boolean };
  driver: OSDriver;
  /** Why the user's permissions rule this out, or undefined. */
  forbids?(need: Need): string | undefined;
  runSystem(command: string, args: string[]): Promise<void>;
  changed(state: AutomationState): void;
  attention(card?: Card): void;
}

const SHOWN_RUNS = 20;
const MOST_PROPOSALS = 5;
const MOST_AUTOMATIONS = 100;
const DAY = 24 * 60 * MINUTE;
const SHOWN_MS = 7 * DAY;
const KEPT_MS = 90 * DAY;

/** Everything about "later" and "when", in one place for the rest of Chute. */
export class AutomationService {
  readonly scheduler: Scheduler;
  private book: AutomationBook;
  private runner: Runner;
  private signals: Signals;
  private proposals: Proposal[] = [];
  private stopClock?: () => void;

  constructor(private host: AutomationHost) {
    const { store, sources, engine } = host;
    this.book = new AutomationBook(store, () => host.now());
    this.runner = new Runner(
      {
        now: () => host.now(),
        idleSeconds: () => sources.idleSeconds(),
        busy: () => engine.busy,
        locked: () => host.locked(),
        preview: () => store.getSettings().dryRun,
        task: (prompt, automation, run) => this.task(prompt, automation, run.trigger),
        stopTask: () => void engine.interrupt(),
        open: async (target) => {
          const web = /^https:/i.test(target);
          this.mayStill(web ? { kind: 'feature', id: 'openWeb' } : isPhone(target) ? { kind: 'device', id: 'phone' } : undefined);
          return host.driver.execute(web ? { type: 'open_url', url: target } : { type: 'focus_window', appName: target });
        },
        switchOff: async (what) => {
          if (what === 'shutdown' || what === 'restart') this.mayStill({ kind: 'feature', id: 'power' });
          const { command, args } = powerCommand(what, host.platform, process.env.XDG_CURRENT_DESKTOP);
          await host.runSystem(command, args);
        },
        saved: { read: () => store.getSettingValue<Card[]>('automationCards', []), write: (cards) => store.setSettingValue('automationCards', cards) },
        changed: () => this.changed(),
        attention: (card) => host.attention(card),
      },
      this.book,
      () => this.scheduler,
    );
    this.scheduler = new Scheduler(
      this.book,
      { now: () => host.now(), every: () => () => {} },
      async () => ({ apps: await sources.apps(), plugged: sources.plugged?.() }),
      (a, run) => this.runner.add(a, run),
      (missed) => this.runner.missed(missed),
    );
    this.signals = new Signals(
      { ...sources, now: () => host.now().getTime(), busy: () => engine.busy, working: (id) => this.runner.working(id) },
      this.book,
      (id, trigger) => void this.scheduler.fire(id, trigger).then(() => this.changed()),
      (id, name) => {
        this.scheduler.passed(id, `${name} arrived while this was already working, so nothing was done with it.`);
        this.changed();
      },
    );
  }

  async begin(everySecond?: (fn: () => void) => () => void): Promise<void> {
    const old = this.host.now().getTime() - KEPT_MS;
    for (const a of this.book.list()) if (a.state === 'done' && a.createdAt < old) this.book.remove(a.id);
    await this.scheduler.begin();
    this.signals.refresh();
    this.signals.happened('started');
    this.stopClock = everySecond?.(() => void this.tick());
    this.changed();
  }

  /** An automation was approved when it was made; a "never" that came later still stops it. */
  private mayStill(need?: Need): void {
    const no = need && this.host.forbids?.(need);
    if (no) throw new Error(no);
  }

  private ticking = false;
  /** One clock for everything, so sleep and a changed time need no special care. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.scheduler.tick();
      await this.signals.look();
      await this.runner.tick();
    } catch (err) {
      // The next second is another try.
      console.error('[chute] Automations:', err);
    } finally {
      this.ticking = false;
    }
  }

  stop(): void {
    this.stopClock?.();
    this.signals.stop();
  }

  state(): AutomationState {
    const now = this.host.now();
    const views = this.book.list().map((a) => ({ ...a, sentence: sentence(a, now), runs: this.book.runs(a.id).slice(0, SHOWN_RUNS) }));
    return {
      // What is over stays for a while, to look back at.
      automations: views.filter((a) => a.state !== 'done' || now.getTime() - (a.runs[0]?.startedAt ?? a.createdAt) < SHOWN_MS),
      proposals: this.proposals,
      cards: this.runner.cards(),
    };
  }

  private changed(): void {
    this.host.changed(this.state());
  }

  private settled(): AutomationState {
    this.signals.refresh();
    this.changed();
    return this.state();
  }

  /* ------------------------------------------------------------ making and changing */

  proposeRaw(raw: unknown, from: AskedBy) {
    return this.propose(readDraft(raw, this.host.now()), from);
  }

  async propose(draft: Draft, from: AskedBy, replaces?: string): Promise<{ started?: Automation; proposal?: Proposal; sentence: string }> {
    const said = sentence(draft, this.host.now());
    if (!replaces && this.book.list().filter((a) => a.state !== 'done').length >= MOST_AUTOMATIONS) throw new Error(`There are already ${MOST_AUTOMATIONS} automations.`);
    const notes = await this.check(draft);
    const guest = typeof from === 'object' ? from.name : undefined;
    if (!acts(draft) && from !== 'program' && !guest && !replaces) {
      const started = this.book.add(draft);
      this.settled();
      return { started, sentence: said };
    }
    if (!replaces && this.proposals.length >= MOST_PROPOSALS) throw new Error(`The user still has ${MOST_PROPOSALS} proposals to look at.`);
    const proposal: Proposal = { id: crypto.randomUUID(), draft, notes, ...(from === 'program' ? { fromProgram: true } : {}), ...(guest ? { askedBy: guest } : {}), ...(replaces ? { replaces } : {}) };
    this.proposals = [...this.proposals.filter((p) => !replaces || p.replaces !== replaces), proposal];
    this.changed();
    this.host.attention();
    return { proposal, sentence: said };
  }

  /** What cannot work on this computer is refused; what the user should know is returned. */
  private async check(draft: Draft): Promise<string[]> {
    const { trigger, steps } = draft;
    // Names are not checked again: someone may have been added with "Always in this automation".
    readDraft({ when: { in: 1 }, steps }, this.host.now());
    const notes: string[] = [];
    if (trigger.kind === 'system' && (trigger.event === 'locked' || trigger.event === 'unlocked') && !tellsLock(this.host.platform, process.env.XDG_CURRENT_DESKTOP)) {
      throw new Error('This Linux desktop does not tell Chute when the screen is locked or unlocked.');
    }
    if (trigger.kind === 'file') {
      const folder = homePath(trigger.folder);
      if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error(`There is no folder ${folder}.`);
      notes.push(`The folder is ${folder}.`);
    }
    if (trigger.kind === 'idle' && !trigger.evenIfAwake) {
      const awake = await this.host.sources.awake().catch(() => undefined);
      if (awake) notes.push('Another app keeps the screen on right now, so this waits for it.');
      if (awake === undefined) notes.push('This computer does not tell whether a video is playing, so only the keyboard and mouse count.');
    }
    return notes;
  }

  /** The yes of the user, to the card as it was when they gave it. */
  async accept(proposalId: string, draft: Draft): Promise<AutomationState> {
    const proposal = this.proposals.find((p) => p.id === proposalId);
    if (!proposal) throw new Error('That proposal is no longer there.');
    await this.check(draft);
    this.proposals = this.proposals.filter((p) => p.id !== proposalId);
    if (acts(draft) && this.host.store.getSettings().dryRun) this.host.store.updateSettings({ dryRun: false });
    if (proposal.replaces && this.book.get(proposal.replaces)) this.replace(proposal.replaces, draft);
    else this.book.add(draft);
    return this.settled();
  }

  refuse(proposalId: string): AutomationState {
    this.proposals = this.proposals.filter((p) => p.id !== proposalId);
    this.changed();
    return this.state();
  }

  async change(id: string, draft: Draft): Promise<AutomationState> {
    if (!this.book.get(id)) throw new Error('That automation no longer exists.');
    if (acts(draft)) await this.propose(draft, 'user', id);
    else {
      await this.check(draft);
      this.replace(id, draft);
    }
    return this.settled();
  }

  private replace(id: string, { trigger, conditions, steps, oneTime, sendTo }: Draft): void {
    this.runner.forget(id);
    this.scheduler.forget(id);
    const paused = this.book.get(id)?.state === 'paused';
    this.book.update(id, { trigger, conditions, steps, oneTime, sendTo, state: paused ? 'paused' : 'on' });
  }

  setState(id: string, state: 'on' | 'paused'): AutomationState {
    if (state === 'paused') {
      this.runner.forget(id);
      this.scheduler.forget(id);
    }
    this.book.update(id, { state, ...(state === 'paused' ? { reason: undefined } : {}) });
    return this.settled();
  }

  remove(id: string): AutomationState {
    this.runner.forget(id);
    this.scheduler.forget(id);
    this.book.remove(id);
    return this.settled();
  }

  runNow(id: string): AutomationState {
    this.scheduler.runNow(id);
    return this.settled();
  }

  /** From now on this automation may write to this one without asking. */
  allow(id: string, name: string): void {
    const a = this.book.get(id);
    if (a && !a.sendTo.some((n) => n.toLowerCase() === name.toLowerCase())) this.book.update(id, { sendTo: [...a.sendTo, name] });
    this.changed();
  }

  /* ------------------------------------------------------------ running */

  private async task(prompt: string, automation: Automation, trigger: string): Promise<TaskEnd> {
    const res = await this.host.engine.runCommand({
      prompt, dryRun: false, origin: { kind: 'automation', automationId: automation.id, name: sentence(automation, this.host.now()), trigger, sendTo: () => this.book.get(automation.id)?.sendTo ?? [] },
    });
    if (res.status === 'interrupted') return { state: 'stopped' };
    if (res.needsVault) return { state: 'needs-vault' };
    if (res.notSignedIn) return { state: 'failed', note: res.notSignedIn };
    if (res.declined) return { state: 'declined' };
    if (res.status === 'error' || res.incomplete) return { state: 'failed', note: res.error ?? res.summary };
    return { state: 'done' };
  }

  working(id?: string): boolean {
    return this.runner.working(id);
  }
  /** The vault was opened: what waited for it goes on. */
  vaultOpened(): void {
    this.runner.vaultOpened();
  }
  userStarts(): void {
    this.runner.userStarts();
  }
  asking(open: boolean): void {
    this.runner.asking(open);
  }
  power(what: PowerAction, signal?: AbortSignal): Promise<'done' | 'stopped'> {
    return this.runner.power(what, signal);
  }
  answer(cardId: string, value: string): AutomationState {
    this.runner.answer(cardId, value);
    return this.settled();
  }

  answersFor(prompt: string): string | undefined {
    return answersFor(prompt, this.journal());
  }
  journal(): JournalEntry[] {
    return this.book.journal();
  }
  removeEntry(id: string): JournalEntry[] {
    this.book.removeEntry(id);
    return this.journal();
  }
}
