import { A11ySnapshot, ComputerAction } from '../../shared/types';
import { OSDriver } from '../os/driver';

export interface SettleBudget {
  /** How long to wait for the first visible effect. */
  changeMs: number;
  /** How long the screen must stay the same afterwards. */
  stableMs: number;
  /**
   * Longest wait after the first change, even if the screen keeps changing.
   * Pages with spinners, ads or live counters never go quiet; without this cap
   * every navigation burned the full maxMs before the next step could look.
   */
  busyMs: number;
  maxMs: number;
}

const PAGE_LOAD: SettleBudget = { changeMs: 1500, stableMs: 200, busyMs: 900, maxMs: 2200 };
const CLICK: SettleBudget = { changeMs: 300, stableMs: 80, busyMs: 500, maxMs: 1000 };
const INPUT: SettleBudget = { changeMs: 150, stableMs: 40, busyMs: 250, maxMs: 500 };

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
    let firstChangeAt: number | undefined;
    let changedAt: number | undefined;
    while (!signal.aborted && elapsed() < budget.maxMs) {
      await pause(20);
      let now: string;
      try {
        now = (await driver.fingerprint()).value;
      } catch {
        return undefined;
      }
      if (now !== last) {
        last = now;
        changedAt = elapsed();
        firstChangeAt ??= changedAt;
      }
      if (changedAt === undefined) {
        if (elapsed() >= budget.changeMs) return undefined;
      } else if (elapsed() - changedAt >= budget.stableMs || elapsed() - (firstChangeAt ?? changedAt) >= budget.busyMs) {
        return undefined;
      }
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
