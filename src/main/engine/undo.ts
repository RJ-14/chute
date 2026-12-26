import crypto from 'node:crypto';
import fs from 'node:fs';
import { ComputerAction, RunChange, UndoResult } from '../../shared/types';
import { OSDriver } from '../os/driver';
import { normalizeHotkey } from '../os/keys';

interface Entry extends RunChange {
  /** What undoing would do. */
  label?: string;
  /** Returns what happened, or throws with the reason it could not be put back. */
  revert?: () => Promise<string>;
  typedIn?: string;
}

const LATER = 'Something else happened after it';

/** What the last run changed, in order, and how to put it back where that is possible. */
export class UndoJournal {
  private entries: Entry[] = [];

  clear(): void {
    this.entries = [];
  }

  labels(): string[] {
    return this.entries.flatMap((e) => (e.undoable && e.label ? [e.label] : []));
  }

  changes(): RunChange[] {
    return this.entries.map(({ id, text, undoable, why, undone }) => ({ id, text, undoable, why, undone }));
  }

  private add(entry: Omit<Entry, 'id' | 'undoable'>): void {
    this.entries.push({ ...entry, id: crypto.randomUUID(), undoable: Boolean(entry.revert) });
  }

  /** Something that cannot be taken back from here. Text that went out with it is part of it. */
  did(text: string, why: string, app?: string): void {
    if (app) this.entries = this.entries.filter((e) => e.typedIn !== app);
    if (!this.entries.some((e) => e.text === text)) this.add({ text, why });
  }

  savedDocument(filePath: string, before: Buffer | undefined, written: string): void {
    const name = filePath.split(/[\\/]/).pop()!;
    this.add({
      text: `saved ${name}`,
      label: before ? `Restore the previous ${name}` : `Remove ${name}`,
      revert: async () => {
        if (!fs.existsSync(filePath)) return `${name} was already gone`;
        if (fs.readFileSync(filePath, 'utf8') !== written) throw new Error(`${name} has been changed since, so it was left alone`);
        if (before) fs.writeFileSync(filePath, before);
        else fs.rmSync(filePath);
        return before ? `Restored the previous ${name}` : `Removed ${name}`;
      },
    });
  }

  /** `text` says what will happen, `cancel` keeps it from happening. */
  planned(text: string, cancel: () => void): void {
    const short = text.replace(/\.$/, '');
    this.add({
      text: `planned “${text}”`,
      label: `Cancel “${short}”`,
      revert: async () => {
        cancel();
        return `Cancelled “${short}”`;
      },
    });
  }

  has(id: string): boolean {
    return this.entries.some((e) => e.id === id);
  }

  remembered(content: string, forget: () => void): void {
    const short = content.slice(0, 40);
    this.add({
      text: `remembered “${short}”`,
      label: `Forget “${short}”`,
      revert: async () => {
        forget();
        return `Forgot “${short}”`;
      },
    });
  }

  /** Typed text is taken back with the app's own Undo; that only means the text while nothing followed it. */
  input(action: ComputerAction, driver: OSDriver, app: { processName: string; title: string } | undefined): void {
    for (const e of this.entries) if (e.typedIn && e.undoable) Object.assign(e, { undoable: false, why: LATER });
    const enters = action.type === 'type' ? action.pressEnter : action.type === 'hotkey' && normalizeHotkey(action.keys).key === 'return';
    // Submitted text was a search or an address, or a message that is reported as such.
    if (enters) this.entries = this.entries.filter((e) => !e.typedIn || e.typedIn !== app?.processName);
    if (action.type !== 'type' || action.pressEnter || !app?.processName) return;
    const earlier = this.entries.find((e) => e.typedIn === app.processName);
    if (earlier) return;
    const meta = driver.platform === 'darwin' ? 'cmd' : 'ctrl';
    this.add({
      text: `typed in ${app.processName}`,
      typedIn: app.processName,
      label: `Undo typing in ${app.processName}`,
      revert: async () => {
        await driver.execute({ type: 'focus_window', appName: app.processName, titleContains: app.title || undefined });
        await driver.execute({ type: 'hotkey', keys: [meta, 'z'] });
        return `Pressed Undo in ${app.processName}`;
      },
    });
  }

  /** One change, or without an id all of them, newest first. */
  async revert(id?: string): Promise<UndoResult> {
    const todo = this.entries.filter((e) => e.undoable && e.revert && (id === undefined || e.id === id)).reverse();
    if (todo.length === 0) return { ok: false, message: 'There is nothing to undo.', changes: this.changes() };
    const lines: string[] = [];
    let ok = true;
    for (const entry of todo) {
      entry.undoable = false;
      try {
        lines.push(await entry.revert!());
        entry.undone = true;
      } catch (err) {
        ok = false;
        entry.why = err instanceof Error ? err.message : String(err);
        lines.push(entry.why);
      }
    }
    return { ok, message: `${lines.join('. ')}.`, changes: this.changes() };
  }
}
