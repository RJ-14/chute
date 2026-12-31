import { describe, expect, it } from 'vitest';
import { classifyAction, ControlHandover, UserInputWatcher, WARNING_QUIET_MS } from '../src/main/engine/controlHandover';
import { browseShortcut, browseShortcutHint } from '../src/main/engine/browseShortcuts';
import type { ComputerAction } from '../src/shared/types';

describe('control handover: warn on input, pause only on explicit take-control', () => {
  it('user input while Chute controls warns but does not pause', () => {
    const h = new ControlHandover();
    h.runStarted();
    expect(h.current).toBe('controlling');
    expect(h.userInput(1000)).toEqual(['warn']);
    expect(h.current).toBe('warned');
    expect(h.paused).toBe(false);
    expect(h.canRun('interfering')).toBe(true);
  });

  it('continued input refreshes the warning without re-warning or auto-pausing', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.userInput(1000);
    expect(h.userInput(2000)).toEqual(['none']);
    expect(h.userInput(3000)).toEqual(['none']);
    expect(h.current).toBe('warned');
    expect(h.paused).toBe(false);
  });

  it('warning fades back to controlling after a quiet spell', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.userInput(1000);
    expect(h.warningQuiet(1000 + WARNING_QUIET_MS - 1)).toEqual(['none']);
    expect(h.current).toBe('warned');
    expect(h.warningQuiet(1000 + WARNING_QUIET_MS)).toEqual(['unwarn']);
    expect(h.current).toBe('controlling');
  });

  it('explicit take-control pauses interfering work and asks about background work', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.userInput(1000);
    expect(h.takeControl()).toEqual(['pause-interfering', 'ask-background']);
    expect(h.current).toBe('user-control');
    expect(h.interferingPaused).toBe(true);
    expect(h.background).toBe('undecided');
    // Nothing runs on assumption: background waits for the user's answer.
    expect(h.canRun('interfering')).toBe(false);
    expect(h.canRun('background')).toBe(false);
    expect(h.canRun('solicited')).toBe(true);
  });

  it('take-control also works without a preceding warning', () => {
    const h = new ControlHandover();
    h.runStarted();
    expect(h.takeControl()).toEqual(['pause-interfering', 'ask-background']);
    expect(h.current).toBe('user-control');
  });

  it('agreed background work runs; interfering work still waits', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.takeControl();
    expect(h.allowBackground()).toEqual(['background']);
    expect(h.current).toBe('background');
    expect(h.canRun('background')).toBe(true);
    expect(h.canRun('interfering')).toBe(false);
    // User input now is just the user using their PC: no warning.
    expect(h.userInput(5000)).toEqual(['none']);
    expect(h.current).toBe('background');
  });

  it('declining background work keeps everything paused, and can stop it later', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.takeControl();
    h.declineBackground();
    expect(h.current).toBe('user-control');
    expect(h.background).toBe('declined');
    expect(h.canRun('background')).toBe(false);

    const h2 = new ControlHandover();
    h2.runStarted();
    h2.takeControl();
    h2.allowBackground();
    h2.declineBackground();
    expect(h2.current).toBe('user-control');
    expect(h2.canRun('background')).toBe(false);
  });

  it('give Chute back control resumes; it is the only way back', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.takeControl();
    h.allowBackground();
    expect(h.giveBackControl()).toEqual(['resume']);
    expect(h.current).toBe('controlling');
    expect(h.canRun('interfering')).toBe(true);
    // No second resume, and user input alone never resumes or pauses.
    expect(h.giveBackControl()).toEqual(['none']);
  });

  it('solicited input bypasses the warning entirely', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.solicitedStart();
    expect(h.current).toBe('solicited');
    expect(h.userInput(1000)).toEqual(['none']);
    expect(h.takeControl()).toEqual(['none']);
    h.solicitedEnd();
    expect(h.current).toBe('controlling');
    expect(h.paused).toBe(false);
  });

  it('solicited waits nest, and a warning clears when Chute asks', () => {
    const h = new ControlHandover();
    h.runStarted();
    h.userInput(1000);
    expect(h.current).toBe('warned');
    h.solicitedStart();
    h.solicitedStart();
    h.solicitedEnd();
    expect(h.current).toBe('solicited');
    h.solicitedEnd();
    expect(h.current).toBe('controlling');
  });

  it('Esc stop works from every state', () => {
    for (const setup of [
      (h: ControlHandover) => h.runStarted(),
      (h: ControlHandover) => { h.runStarted(); h.userInput(1); },
      (h: ControlHandover) => { h.runStarted(); h.takeControl(); },
      (h: ControlHandover) => { h.runStarted(); h.takeControl(); h.allowBackground(); },
      (h: ControlHandover) => { h.runStarted(); h.solicitedStart(); },
    ]) {
      const h = new ControlHandover();
      setup(h);
      h.stop();
      expect(h.current).toBe('idle');
      expect(h.overlayControl).toBeUndefined();
    }
  });
});

describe('interfering vs background action classification', () => {
  const action = (partial: Record<string, unknown>) => partial as unknown as ComputerAction;

  it('desktop-grabbing actions interfere', () => {
    for (const type of ['move', 'click', 'drag', 'type', 'hotkey', 'key_hold', 'scroll', 'focus_window', 'open_url', 'open_file', 'clipboard_write', 'annotate', 'highlight_element', 'look_closer', 'speak', 'automate', 'power', 'sign_in', 'sign_up', 'play_2048']) {
      expect(classifyAction(action({ type })), type).toBe('interfering');
    }
    expect(classifyAction(action({ type: 'save_document', openAfterSave: true }))).toBe('interfering');
    expect(classifyAction(action({ type: 'mcp_call', toolName: 'create_issue' }))).toBe('interfering');
    expect(classifyAction(action({ type: 'mcp_call', toolName: 'send_message' }))).toBe('interfering');
    expect(classifyAction(action({ type: 'something_new' }))).toBe('interfering');
  });

  it('non-interfering work is background; asking the user is solicited', () => {
    expect(classifyAction(action({ type: 'fetch_url' }))).toBe('background');
    expect(classifyAction(action({ type: 'remember' }))).toBe('background');
    expect(classifyAction(action({ type: 'wait' }))).toBe('background');
    expect(classifyAction(action({ type: 'save_document' }))).toBe('background');
    expect(classifyAction(action({ type: 'mcp_call', toolName: 'search_issues' }))).toBe('background');
    expect(classifyAction(action({ type: 'mcp_call', toolName: 'list_files' }))).toBe('background');
    expect(classifyAction(action({ type: 'ask_user' }))).toBe('solicited');
  });
});

describe('user input watcher: telling the user apart from Chute itself', () => {
  it('ignores cursor movement right after Chute sent input', () => {
    const w = new UserInputWatcher();
    w.noteOwnInput(1000, { x: 100, y: 100 });
    expect(w.sample({ at: 1200, cursor: { x: 300, y: 300 }, idleSeconds: 0 })).toBeUndefined();
  });

  it('detects the user moving the mouse once Chute is quiet', () => {
    const w = new UserInputWatcher();
    w.noteOwnInput(1000, { x: 100, y: 100 });
    expect(w.sample({ at: 2000, cursor: { x: 101, y: 100 }, idleSeconds: 1 })).toBeUndefined();
    expect(w.sample({ at: 2200, cursor: { x: 180, y: 100 }, idleSeconds: 0 })).toBe('mouse');
  });

  it('detects a key press via the idle timer resetting while Chute sent nothing', () => {
    const w = new UserInputWatcher();
    w.noteOwnInput(1000, { x: 100, y: 100 });
    expect(w.sample({ at: 2000, cursor: { x: 100, y: 100 }, idleSeconds: 0 })).toBeUndefined(); // too soon to trust
    expect(w.sample({ at: 3000, cursor: { x: 100, y: 100 }, idleSeconds: 0 })).toBe('keyboard');
  });

  it('a still cursor and a growing idle timer mean nobody touched anything', () => {
    const w = new UserInputWatcher();
    w.noteOwnInput(1000, { x: 100, y: 100 });
    expect(w.sample({ at: 5000, cursor: { x: 100, y: 100 }, idleSeconds: 4 })).toBeUndefined();
  });
});

describe('classical browse shortcuts', () => {
  it('maps site searches straight to a results URL', () => {
    expect(browseShortcut('search lofi beats on youtube')).toBe(
      'https://www.youtube.com/results?search_query=lofi%20beats',
    );
    expect(browseShortcut('look up Alan Turing on Wikipedia')).toBe(
      'https://en.wikipedia.org/w/index.php?search=Alan%20Turing',
    );
    expect(browseShortcut('find react hooks on github')).toBe('https://github.com/search?q=react%20hooks');
  });

  it('maps literal addresses, with or without a scheme or verb', () => {
    expect(browseShortcut('open example.com')).toBe('https://example.com');
    expect(browseShortcut('go to https://news.ycombinator.com/item?id=1')).toBe(
      'https://news.ycombinator.com/item?id=1',
    );
    expect(browseShortcut('example.org/docs')).toBe('https://example.org/docs');
  });

  it('leaves anything needing judgment to the model', () => {
    expect(browseShortcut('open my email and check for invoices')).toBeUndefined();
    expect(browseShortcut('search for the cheapest flight to Berlin')).toBeUndefined();
    expect(browseShortcut('search cats on some random site')).toBeUndefined();
    expect(browseShortcutHint('do my taxes')).toBeUndefined();
  });
});
