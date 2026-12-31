import type { A11ySnapshot, ComputerAction } from '../../shared/types';
import { browseShortcut } from './browseShortcuts';

/**
 * Model-free execution of deterministic sequences, with the model kept in
 * the loop retroactively.
 *
 * Some browsing asks need no judgment: a literal address, "search X on
 * youtube", a learned sequence of reversible steps on a page that still
 * looks the way it did when the sequence was learned. Running those through
 * a model round trip costs seconds to decide something already known. This
 * module runs such a sequence directly — under strict conditions:
 *
 * - Only allowlisted, low-risk, reversible actions run. Anything sensitive
 *   or irreversible (submit/pay/send/delete/login, typing that presses
 *   Enter, unknown actions) stops the sequence *before* that step and
 *   hands back to the model, where the normal rules/approvals apply.
 * - Every step's precondition is checked against the current screen before
 *   it runs. A mismatch aborts to the model instead of guessing.
 * - Every executed step and its outcome is recorded as trajectory text.
 *   When the model next runs — because the sequence escalated, or because
 *   the task continues past it — it receives the full record of what ran,
 *   why, and what state things were left in. Nothing happens behind the
 *   model's back; it just hears about it afterwards instead of before.
 * - The user can always intervene: Esc aborts the run signal, and taking
 *   control pauses interfering work through the same gate every other
 *   action uses. The executor supplied by the orchestrator routes each
 *   action through the ordinary perform() pipeline, so rules, approvals,
 *   shield and control handover all still run per action. This module
 *   decides *whether* a step may run without a model; it never bypasses
 *   the checks that decide whether it may run at all.
 * - A hard budget (steps and wall time) bounds the whole sequence.
 */

export interface DeterministicPrecondition {
  /** Current URL must contain this (case-insensitive). */
  urlIncludes?: string;
  /** Current window title must contain this (case-insensitive). */
  titleIncludes?: string;
  /** A node with this name (case-insensitive substring) must be present. */
  nodeNameIncludes?: string;
  /** The screen fingerprint must equal this exactly (learned sequences). */
  fingerprint?: string;
}

export interface DeterministicStep {
  action: ComputerAction;
  /** Why this step is safe to run without asking the model. Shown in the record. */
  why: string;
  precondition?: DeterministicPrecondition;
}

export interface DeterministicSequence {
  /** Short name for the record, e.g. "literal address". */
  name: string;
  steps: DeterministicStep[];
  /**
   * True when finishing the sequence finishes the ask itself (the user asked
   * to open/search, and that is now done), so no model call is needed at
   * all. False when the sequence is only a head start on a larger task.
   */
  completesAsk: boolean;
  /** What to tell the user when completesAsk and everything ran. */
  doneSummary?: string;
}

export type DeterministicVerdict = 'allow' | 'sensitive' | 'deny';

/** Click labels that only move around a page; anything else needs judgment. */
const SAFE_CLICK_LABEL = /^(next|previous|prev|back|forward|show more|load more|more results)$/i;
/** Labels that must never be clicked without the model and approvals. */
const SENSITIVE_LABEL =
  /\b(submit|pay|buy|purchase|checkout|send|delete|remove|confirm|place order|sign in|log in|sign up|register|subscribe|unsubscribe|accept|agree|allow|install|download|save|post|publish|reply|transfer|withdraw|book|reserve)\b/i;
/** Hotkeys that only navigate or focus; Enter and editing shortcuts are absent on purpose. */
const SAFE_HOTKEYS = new Set([
  'tab',
  'shift+tab',
  'escape',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'pageup',
  'pagedown',
  'home',
  'end',
  'ctrl+l',
  'cmd+l',
  'meta+l',
  'ctrl+f',
  'cmd+f',
  'meta+f',
  'alt+arrowleft',
  'alt+arrowright',
  'ctrl+tab',
  'ctrl+shift+tab',
]);

function isPlainWebUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    // No credentials in the URL, no other schemes: a deterministic step must
    // never carry a secret or trigger a protocol handler.
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Whether an action may run without a model. Default is deny: a sequence
 * that contains anything unrecognised belongs to the model.
 */
export function classifyDeterministic(action: ComputerAction): DeterministicVerdict {
  switch (action.type) {
    case 'open_url':
    case 'fetch_url':
      return isPlainWebUrl(action.url) ? 'allow' : 'deny';
    case 'wait':
      return action.ms >= 0 && action.ms <= 5000 ? 'allow' : 'deny';
    case 'scroll':
    case 'move':
    case 'focus_window':
      return 'allow';
    case 'hotkey': {
      const combo = action.keys.map((k) => k.toLowerCase()).join('+');
      if (combo === 'enter' || combo.endsWith('+enter')) return 'sensitive';
      return SAFE_HOTKEYS.has(combo) ? 'allow' : 'deny';
    }
    case 'click': {
      const label = (action.label ?? '').trim();
      if (SENSITIVE_LABEL.test(label)) return 'sensitive';
      // Only a named, plainly navigational control with a stable element id.
      return action.elementId && SAFE_CLICK_LABEL.test(label) ? 'allow' : 'deny';
    }
    case 'type':
      // Typing is only reversible until Enter submits it; even without Enter
      // the destination field needs judgment, so typing stays with the model.
      return action.pressEnter ? 'sensitive' : 'deny';
    case 'sign_in':
    case 'sign_up':
    case 'power':
    case 'clipboard_write':
    case 'save_document':
    case 'open_file':
    case 'mcp_call':
    case 'automate':
    case 'ask_user':
      return 'sensitive';
    default:
      return 'deny';
  }
}

/** Checks one precondition against the current screen; returns the mismatch, if any. */
export function preconditionMismatch(
  pre: DeterministicPrecondition | undefined,
  screen: A11ySnapshot | undefined,
  fingerprint?: string,
): string | undefined {
  if (!pre) return undefined;
  if (pre.fingerprint !== undefined && fingerprint !== pre.fingerprint) {
    return 'the screen no longer matches the one this sequence was learned on';
  }
  if (pre.urlIncludes && !(screen?.activeUrl ?? '').toLowerCase().includes(pre.urlIncludes.toLowerCase())) {
    return `expected to be on a page matching "${pre.urlIncludes}", but the current page is ${screen?.activeUrl ?? 'unknown'}`;
  }
  if (pre.titleIncludes && !(screen?.windowTitle ?? '').toLowerCase().includes(pre.titleIncludes.toLowerCase())) {
    return `expected a window titled like "${pre.titleIncludes}", but the current window is "${screen?.windowTitle ?? 'unknown'}"`;
  }
  if (
    pre.nodeNameIncludes &&
    !(screen?.nodes ?? []).some((n) => n.name.toLowerCase().includes(pre.nodeNameIncludes!.toLowerCase()))
  ) {
    return `expected a control named like "${pre.nodeNameIncludes}" on screen, but it is not there`;
  }
  return undefined;
}

export interface DeterministicOutcome {
  ok: boolean;
  /** What happened, in plain words, for the trajectory record. */
  note: string;
}

export interface DeterministicContext {
  /**
   * Runs one action through the ordinary pipeline (rules, approvals,
   * shield, control gate). Must not throw for an ordinary failure; report
   * it as ok:false. Throwing is reserved for abort.
   */
  execute: (action: ComputerAction) => Promise<DeterministicOutcome>;
  /** The screen as it is now, for precondition checks. */
  screen: () => A11ySnapshot | undefined;
  fingerprint?: () => string | undefined;
  signal: AbortSignal;
  /** True while the user has taken control: interfering work must wait/stop. */
  userHasControl?: () => boolean;
  maxSteps?: number;
  maxMs?: number;
  now?: () => number;
}

export interface DeterministicResult {
  status: 'completed' | 'escalated' | 'aborted';
  /** Trajectory lines for previousSteps: what ran, why, and how it ended. */
  records: string[];
  /** Why the model is being brought in, when status is escalated/aborted. */
  reason?: string;
  stepsRun: number;
}

const describe = (action: ComputerAction): string => {
  switch (action.type) {
    case 'open_url':
      return `open_url ${action.url}`;
    case 'fetch_url':
      return `fetch_url ${action.url}`;
    case 'click':
      return `click "${action.label ?? action.elementId ?? ''}"`;
    case 'hotkey':
      return `hotkey ${action.keys.join('+')}`;
    case 'scroll':
      return `scroll ${action.deltaY > 0 ? 'down' : 'up'}`;
    case 'focus_window':
      return `focus_window ${action.appName}`;
    case 'wait':
      return `wait ${action.ms}ms`;
    default:
      return action.type;
  }
};

/**
 * Runs a sequence step by step. Stops before the first step that is
 * sensitive, unrecognised, precondition-mismatched, over budget, or after
 * a failure — and says so in the record, so the model can pick up exactly
 * where the deterministic part left off.
 */
export async function runDeterministicSequence(
  sequence: DeterministicSequence,
  ctx: DeterministicContext,
): Promise<DeterministicResult> {
  const now = ctx.now ?? Date.now;
  const startedAt = now();
  const maxSteps = ctx.maxSteps ?? 8;
  const maxMs = ctx.maxMs ?? 15_000;
  const records: string[] = [
    `[Deterministic sequence "${sequence.name}" ran without a model round trip; this record is its full context.]`,
  ];
  let stepsRun = 0;

  const escalate = (reason: string): DeterministicResult => {
    records.push(
      `[Deterministic sequence stopped after ${stepsRun} of ${sequence.steps.length} steps: ${reason}. The model takes over from here; trust the current screen over this record.]`,
    );
    return { status: 'escalated', records, reason, stepsRun };
  };

  if (sequence.steps.length > maxSteps) {
    return escalate(`the sequence has ${sequence.steps.length} steps, over the ${maxSteps}-step budget`);
  }

  for (const [i, step] of sequence.steps.entries()) {
    if (ctx.signal.aborted) {
      records.push('[Deterministic sequence aborted by the user.]');
      return { status: 'aborted', records, reason: 'aborted by the user', stepsRun };
    }
    if (ctx.userHasControl?.()) {
      return escalate('the user took control');
    }
    if (now() - startedAt > maxMs) {
      return escalate(`the ${Math.round(maxMs / 1000)}s time budget ran out`);
    }
    const verdict = classifyDeterministic(step.action);
    if (verdict === 'sensitive') {
      return escalate(
        `step ${i + 1} (${describe(step.action)}) is sensitive or irreversible, so it always goes through the model and approvals`,
      );
    }
    if (verdict === 'deny') {
      return escalate(`step ${i + 1} (${describe(step.action)}) is not on the deterministic allowlist`);
    }
    const mismatch = preconditionMismatch(step.precondition, ctx.screen(), ctx.fingerprint?.());
    if (mismatch) {
      return escalate(`step ${i + 1} precondition failed: ${mismatch}`);
    }

    const stepStart = now();
    const outcome = await ctx.execute(step.action);
    stepsRun++;
    const screen = ctx.screen();
    const where = screen?.activeUrl ? ` Current page: ${screen.activeUrl}.` : screen?.windowTitle ? ` Current window: "${screen.windowTitle}".` : '';
    records.push(
      `[Deterministic step ${i + 1}/${sequence.steps.length}] ${describe(step.action)} — why: ${step.why} — result: ${outcome.ok ? 'ok' : 'did not run'} (${Math.max(0, now() - stepStart)}ms). ${outcome.note}${where}`,
    );
    if (!outcome.ok) {
      return escalate(`step ${i + 1} did not run (${outcome.note})`);
    }
  }

  records.push(
    `[Deterministic sequence "${sequence.name}" finished all ${stepsRun} steps.${sequence.completesAsk ? ' That completes the ask.' : ' The model continues the task from here.'}]`,
  );
  return { status: 'completed', records, stepsRun };
}

/**
 * The sequence for a literal browsing ask ("open example.com", "search X on
 * youtube"), or undefined when the ask needs judgment. Navigation is the
 * whole ask, so completing the sequence completes the task.
 */
export function literalBrowseSequence(prompt: string): DeterministicSequence | undefined {
  const url = browseShortcut(prompt);
  if (!url || !isPlainWebUrl(url)) return undefined;
  const isSearch = /^(?:please\s+)?(?:search|look\s+up|find)\b/i.test(prompt.trim());
  return {
    name: isSearch ? 'literal search' : 'literal address',
    completesAsk: true,
    doneSummary: isSearch ? `Opened the search results: ${url}` : `Opened ${url}`,
    steps: [
      {
        action: { type: 'open_url', url },
        why: 'the ask names the destination directly, so no navigation judgment is needed',
      },
    ],
  };
}
