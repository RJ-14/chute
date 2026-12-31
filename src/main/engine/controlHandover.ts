import type { ComputerAction } from '../../shared/types';

/**
 * Who has the computer right now, and how control changes hands.
 *
 * While Chute controls the PC that must be unmistakable. If the user moves
 * the mouse or presses a key, Chute does NOT stop: it keeps working and
 * tells them, in effect, "I'm working — leave me alone, or take back
 * control", with a button for the latter. Only that explicit button pauses
 * Chute, and the notice then flips to "Give Chute back control"; clicking
 * it is the consent for Chute to retake the mouse/keyboard, so control is
 * never retaken silently.
 *
 * The pause is scoped to interfering work (mouse, clicks, typing, focus and
 * window changes — anything that fights the user for the desktop).
 * Non-interfering background work (model thinking, fetch_url, file/memory
 * writes that open nothing) is separate: when the user takes control Chute
 * asks whether it may keep doing that in the background, and does none of
 * it until they agree.
 *
 * When Chute itself asked for something (question, approval, sign-in,
 * captcha), the user's input is the solicited answer: no warning, no
 * takeover prompt, and Chute simply continues afterwards.
 */

export type ControlState = 'idle' | 'controlling' | 'warned' | 'solicited' | 'user-control' | 'background';

export type ControlEffect = 'warn' | 'unwarn' | 'pause-interfering' | 'ask-background' | 'background' | 'resume' | 'none';

/** Whether an action fights the user for the desktop, runs behind it, or needs the user. */
export type Interference = 'interfering' | 'background' | 'solicited';

/** MCP tools whose names say they only read; anything unknown may act, so it interferes. */
const READ_ONLY_TOOL = /^(get|list|search|read|fetch|lookup|query|find|check|describe|view|show)[_-]/i;

/**
 * Classifies one action for the pause gate. Default is interfering: when in
 * doubt, an action waits for control to come back rather than surprising
 * the user on their own desktop.
 */
export function classifyAction(action: ComputerAction): Interference {
  switch (action.type) {
    // Needs the user by definition; the solicited-input exception covers it.
    case 'ask_user':
      return 'solicited';
    // Network/file/memory work that touches neither mouse, keyboard, focus,
    // clipboard, speakers nor screen.
    case 'fetch_url':
    case 'remember':
    case 'wait':
      return 'background';
    case 'save_document':
      return action.openAfterSave ? 'interfering' : 'background';
    case 'mcp_call':
      return READ_ONLY_TOOL.test(action.toolName) ? 'background' : 'interfering';
    // move/click/drag/type/hotkey/key_hold/scroll/focus_window/open_url/
    // open_file/clipboard_write/annotate/highlight_element/look_closer/
    // speak/automate/power/sign_in/sign_up/play_2048: all grab the desktop,
    // the clipboard, the speakers, the screen, or the user's attention.
    default:
      return 'interfering';
  }
}

export type BackgroundDecision = 'undecided' | 'allowed' | 'declined';

/** How long the user must leave the mouse/keyboard alone for the warning to fade. */
export const WARNING_QUIET_MS = 5000;

export class ControlHandover {
  private state: ControlState = 'idle';
  /** Solicited waits can nest (approval inside a question flow); count them. */
  private solicitedDepth = 0;
  private lastUserInputAt = 0;
  private backgroundDecision: BackgroundDecision = 'undecided';

  get current(): ControlState {
    return this.state;
  }

  /** Chute may not do interfering work: the user took control explicitly. */
  get interferingPaused(): boolean {
    return this.state === 'user-control' || this.state === 'background';
  }

  /** Back-compat name: paused for interfering work (background may still run). */
  get paused(): boolean {
    return this.interferingPaused;
  }

  get background(): BackgroundDecision {
    return this.backgroundDecision;
  }

  /** What the overlay/HUD should show; solicited still counts as Chute's run. */
  get overlayControl(): 'controlling' | 'warned' | 'user-control' | 'background' | undefined {
    switch (this.state) {
      case 'idle':
        return undefined;
      case 'solicited':
        return 'controlling';
      default:
        return this.state;
    }
  }

  /** May an action of this class run right now? */
  canRun(kind: Interference): boolean {
    if (kind === 'solicited') return this.state !== 'idle';
    if (!this.interferingPaused) return true;
    return kind === 'background' && this.state === 'background';
  }

  runStarted(): void {
    this.state = 'controlling';
    this.solicitedDepth = 0;
    this.backgroundDecision = 'undecided';
  }

  runEnded(): void {
    this.state = 'idle';
    this.solicitedDepth = 0;
    this.backgroundDecision = 'undecided';
  }

  /** Chute is about to ask the user for something: their input is expected. */
  solicitedStart(): void {
    if (this.state === 'controlling' || this.state === 'warned' || this.state === 'solicited') {
      this.solicitedDepth++;
      this.state = 'solicited';
    }
  }

  /** The solicited answer arrived: Chute continues, no warning or notify step. */
  solicitedEnd(): void {
    if (this.solicitedDepth > 0) this.solicitedDepth--;
    if (this.state === 'solicited' && this.solicitedDepth === 0) this.state = 'controlling';
  }

  /**
   * Unsolicited user input while Chute controls the PC. Chute keeps working;
   * the first input raises the "I'm working" warning, further input only
   * refreshes it (no re-warning spam, and never an automatic pause — only
   * the Take back control button pauses).
   */
  userInput(at: number = Date.now()): ControlEffect[] {
    if (this.state === 'warned') {
      this.lastUserInputAt = at;
      return ['none'];
    }
    if (this.state !== 'controlling') return ['none'];
    this.state = 'warned';
    this.lastUserInputAt = at;
    return ['warn'];
  }

  /** The user left it alone: the warning fades back to the controlling pill. */
  warningQuiet(at: number = Date.now(), quietMs: number = WARNING_QUIET_MS): ControlEffect[] {
    if (this.state !== 'warned' || at - this.lastUserInputAt < quietMs) return ['none'];
    this.state = 'controlling';
    return ['unwarn'];
  }

  /**
   * The user explicitly took control (the button). Interfering work pauses;
   * background work is asked about, not assumed.
   */
  takeControl(): ControlEffect[] {
    if (this.state !== 'controlling' && this.state !== 'warned') return ['none'];
    this.state = 'user-control';
    this.backgroundDecision = 'undecided';
    return ['pause-interfering', 'ask-background'];
  }

  /** The user agreed Chute may keep doing non-interfering work behind them. */
  allowBackground(): ControlEffect[] {
    if (this.state !== 'user-control') return ['none'];
    this.state = 'background';
    this.backgroundDecision = 'allowed';
    return ['background'];
  }

  /** The user said no to background work: everything waits for control back. */
  declineBackground(): ControlEffect[] {
    if (this.state !== 'user-control' && this.state !== 'background') return ['none'];
    this.state = 'user-control';
    this.backgroundDecision = 'declined';
    return ['none'];
  }

  /**
   * The user clicked "Give Chute back control". That click is the notice
   * and the consent in one; there is no other path back to controlling
   * from user-control/background, so Chute never retakes control silently.
   */
  giveBackControl(): ControlEffect[] {
    if (!this.interferingPaused) return ['none'];
    this.state = 'controlling';
    this.backgroundDecision = 'undecided';
    return ['resume'];
  }

  /** Esc / panic stop works from every state. */
  stop(): void {
    this.runEnded();
  }
}

export interface InputSample {
  at: number;
  cursor: { x: number; y: number };
  /** Seconds since the OS last saw any input, Chute's synthetic input included. */
  idleSeconds: number;
}

/**
 * Decides whether a sample looks like the user, not Chute. Chute's own input
 * also moves the cursor and resets the OS idle timer, so a sample only counts
 * once Chute has been quiet for a moment: the cursor is somewhere Chute did
 * not leave it, or the idle timer reset while Chute sent nothing (a key).
 * Pure and clock-injected so it can be tested without a desktop; the host
 * polls it and reports its own input through `noteOwnInput`. Its effect is
 * now only to raise the "I'm working" warning, never to pause by itself.
 */
export class UserInputWatcher {
  private lastOwnInputAt = 0;
  private ownCursor: { x: number; y: number } | undefined;
  private baseline: { x: number; y: number } | undefined;

  constructor(
    private readonly quietMs = 600,
    private readonly movePx = 10,
    private readonly keyQuietMs = 1500,
  ) {}

  /** Chute is about to send, or just sent, input; `cursor` is where it left the pointer. */
  noteOwnInput(at: number, cursor?: { x: number; y: number }): void {
    this.lastOwnInputAt = at;
    if (cursor) this.ownCursor = cursor;
    this.baseline = undefined;
  }

  /** Returns 'mouse' | 'keyboard' when the sample is the user interfering. */
  sample(s: InputSample): 'mouse' | 'keyboard' | undefined {
    if (s.at - this.lastOwnInputAt < this.quietMs) {
      this.baseline = s.cursor;
      return undefined;
    }
    const from = this.baseline ?? this.ownCursor;
    if (from && Math.hypot(s.cursor.x - from.x, s.cursor.y - from.y) > this.movePx) {
      this.baseline = s.cursor;
      return 'mouse';
    }
    this.baseline = s.cursor;
    // A key press resets the idle timer without moving the cursor. The timer
    // has one-second granularity, so only trust it after a longer quiet spell.
    if (s.idleSeconds === 0 && s.at - this.lastOwnInputAt >= this.keyQuietMs) return 'keyboard';
    return undefined;
  }
}
