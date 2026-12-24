import fs from 'node:fs';
import { ComputerAction, UndoResult } from '../../shared/types';
import { OSDriver } from '../os/driver';

interface UndoStep {
  label: string;
  /** Returns what happened, or throws with the reason it could not be put back. */
  revert: () => Promise<string>;
}

/** What the last run changed and how to put it back, newest first. Things that cannot be undone are not listed. */
export class UndoJournal {
  private steps: UndoStep[] = [];

  clear(): void {
    this.steps = [];
  }

  labels(): string[] {
    return this.steps.map((s) => s.label);
  }

  savedDocument(filePath: string, before: Buffer | undefined, written: string): void {
    const name = filePath.split(/[\\/]/).pop()!;
    this.steps.push({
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

  remembered(content: string, forget: () => void): void {
    this.steps.push({
      label: `Forget “${content.slice(0, 40)}”`,
      revert: async () => {
        forget();
        return `Forgot “${content.slice(0, 40)}”`;
      },
    });
  }

  /** Typed text is taken back with the app's own Undo; that only means the text while nothing followed it. */
  input(action: ComputerAction, driver: OSDriver, app: { processName: string; title: string } | undefined): void {
    this.steps = this.steps.filter((s) => !s.label.startsWith('Undo typing'));
    if (action.type !== 'type' || action.pressEnter || !app?.processName) return;
    const meta = driver.platform === 'darwin' ? 'cmd' : 'ctrl';
    this.steps.push({
      label: `Undo typing in ${app.processName}`,
      revert: async () => {
        await driver.execute({ type: 'focus_window', appName: app.processName, titleContains: app.title || undefined });
        await driver.execute({ type: 'hotkey', keys: [meta, 'z'] });
        return `Pressed Undo in ${app.processName}`;
      },
    });
  }

  async revertAll(): Promise<UndoResult> {
    if (this.steps.length === 0) return { ok: false, message: 'There is nothing to undo.' };
    const steps = this.steps.reverse();
    this.steps = [];
    const lines: string[] = [];
    let ok = true;
    for (const step of steps) {
      try {
        lines.push(await step.revert());
      } catch (err) {
        ok = false;
        lines.push(err instanceof Error ? err.message : String(err));
      }
    }
    return { ok, message: `${lines.join('. ')}.` };
  }
}
