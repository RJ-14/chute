import { A11ySnapshot, ComputerAction } from '../../shared/types';
import { OSDriver } from '../os/driver';

export interface SettleBudget {
  /** How long to wait for the first visible effect. */
  changeMs: number;
  /** How long the screen must stay the same afterwards. */
  stableMs: number;
  maxMs: number;
}

const PAGE_LOAD: SettleBudget = { changeMs: 1500, stableMs: 350, maxMs: 3000 };
const CLICK: SettleBudget = { changeMs: 400, stableMs: 120, maxMs: 1200 };
const INPUT: SettleBudget = { changeMs: 150, stableMs: 60, maxMs: 500 };

const isEnter = (k: string) => /^(enter|return)$/i.test(k.trim());

/** The wait depends on what was done: a page load needs seconds, a keystroke almost nothing. */
export function settleBudget(actions: ComputerAction[]): SettleBudget | undefined {
  let budget: SettleBudget | undefined;
  for (const a of actions) {
    if (
      a.type === 'open_url' ||
      (a.type === 'type' && a.pressEnter) ||
      (a.type === 'hotkey' && a.keys.some((k) => isEnter(k) || /^f5$/i.test(k.trim())))
    ) {
      return PAGE_LOAD;
    }
    if (a.type === 'click' || a.type === 'focus_window' || a.type === 'open_file' || a.type === 'drag') budget = CLICK;
    else if (!budget && (a.type === 'type' || a.type === 'hotkey' || a.type === 'scroll' || a.type === 'move' || a.type === 'key_hold' || a.type === 'play_2048')) budget = INPUT;
  }
  return budget;
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function snapshotFingerprint(s?: A11ySnapshot): string {
  if (!s) return '';
  const nodes = s.nodes.map((n) => `${n.role}:${n.name.slice(0, 32)}:${n.value ?? ''}${n.checked ? ':on' : ''}:${n.bounds.x},${n.bounds.y}`);
  return `${s.windowTitle}|${s.activeUrl ?? ''}|${nodes.join('|')}`;
}

/**
 * Waits until the screen reacted and came to rest, never longer than needed.
 * Uses the driver's millisecond fingerprint; without one it falls back to a few full inspections and
 * returns the last of them, so the next step does not have to inspect again.
 */
export async function waitForSettle(
  driver: OSDriver,
  before: { fingerprint?: string; snapshot?: A11ySnapshot },
  budget: SettleBudget,
  signal: AbortSignal,
): Promise<A11ySnapshot | undefined> {
  const started = performance.now();
  const elapsed = () => performance.now() - started;

  if (driver.fingerprint) {
    let last = before.fingerprint;
    let changedAt: number | undefined;
    while (!signal.aborted && elapsed() < budget.maxMs) {
      await pause(30);
      let now: string;
      try {
        now = (await driver.fingerprint()).value;
      } catch {
        return undefined;
      }
      if (now !== last) {
        last = now;
        changedAt = elapsed();
      }
      if (changedAt === undefined ? elapsed() >= budget.changeMs : elapsed() - changedAt >= budget.stableMs) return undefined;
    }
    return undefined;
  }

  const initial = snapshotFingerprint(before.snapshot);
  let fresh: A11ySnapshot | undefined;
  for (const ms of budget === PAGE_LOAD ? [150, 250, 400] : budget === CLICK ? [120, 200] : [60]) {
    if (signal.aborted) break;
    await pause(ms);
    fresh = await driver.inspectA11yTree().catch(() => undefined);
    if (fresh && snapshotFingerprint(fresh) !== initial) return fresh;
  }
  return fresh;
}
