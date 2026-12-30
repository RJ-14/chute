/**
 * One key vocabulary for all platforms. Models write "Enter", "return", "ArrowLeft", "Esc", "cmd"...
 * Each driver maps the canonical name to its own key codes, so a key that works on one OS works on all.
 */
export type ModifierKey = 'ctrl' | 'alt' | 'shift' | 'meta';

const MODIFIER_ALIASES: Record<string, ModifierKey> = {
  ctrl: 'ctrl', control: 'ctrl', '⌃': 'ctrl',
  alt: 'alt', option: 'alt', opt: 'alt', '⌥': 'alt',
  shift: 'shift', '⇧': 'shift',
  cmd: 'meta', command: 'meta', meta: 'meta', super: 'meta', win: 'meta', windows: 'meta', '⌘': 'meta',
};

const KEY_ALIASES: Record<string, string> = {
  enter: 'return', return: 'return', numpadenter: 'return',
  esc: 'escape', escape: 'escape',
  tab: 'tab',
  space: 'space', spacebar: 'space', ' ': 'space',
  backspace: 'backspace',
  delete: 'delete', del: 'delete', forwarddelete: 'delete',
  up: 'up', arrowup: 'up', down: 'down', arrowdown: 'down',
  left: 'left', arrowleft: 'left', right: 'right', arrowright: 'right',
  home: 'home', end: 'end',
  pageup: 'pageup', pgup: 'pageup', pagedown: 'pagedown', pgdn: 'pagedown', pgdown: 'pagedown',
  insert: 'insert', ins: 'insert',
  plus: '+', minus: '-', comma: ',', period: '.', slash: '/',
};

export function normalizeKeyName(raw: string): string {
  const low = raw === ' ' ? ' ' : raw.trim().toLowerCase();
  return KEY_ALIASES[low] ?? low;
}

export interface NormalizedHotkey {
  modifiers: ModifierKey[];
  /** Empty only when the combination is a bare modifier (e.g. tapping the Windows key). */
  key: string;
}

/** Accepts ["cmd","shift","p"], ["cmd+shift+p"] and mixed forms. */
export function normalizeHotkey(keys: string[]): NormalizedHotkey {
  const parts = keys.flatMap((k) => {
    if (k === ' ' || k === '+') return [k];
    // "ctrl++" means ctrl and plus
    return k.replace(/\+\+$/, '+plus').split('+').filter((p) => p !== '');
  });
  const modifiers: ModifierKey[] = [];
  let key = '';
  for (const part of parts) {
    const mod = MODIFIER_ALIASES[part.trim().toLowerCase()];
    if (mod) {
      if (!modifiers.includes(mod)) modifiers.push(mod);
    } else {
      key = normalizeKeyName(part);
    }
  }
  return { modifiers, key };
}

/** Whether these keys are one of Chute's own shortcuts, which Electron writes as "CommandOrControl+Shift+M". */
export function sameShortcut(keys: string[], accelerator: string, platform: NodeJS.Platform): boolean {
  const a = normalizeHotkey(keys);
  const b = normalizeHotkey([accelerator.replace(/CommandOrControl|CmdOrCtrl/i, platform === 'darwin' ? 'cmd' : 'ctrl')]);
  return a.key === b.key && a.modifiers.length === b.modifiers.length && a.modifiers.every((m) => b.modifiers.includes(m));
}

const X11_KEYSYMS: Record<string, string> = {
  return: 'Return', escape: 'Escape', tab: 'Tab', space: 'space', backspace: 'BackSpace', delete: 'Delete',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End',
  pageup: 'Prior', pagedown: 'Next', insert: 'Insert',
  '+': 'plus', '-': 'minus', '=': 'equal', ',': 'comma', '.': 'period', '/': 'slash', '\\': 'backslash',
  ';': 'semicolon', "'": 'apostrophe', '[': 'bracketleft', ']': 'bracketright', '`': 'grave',
};

export function toX11Keysym(key: string): string {
  const k = normalizeKeyName(key);
  if (/^f\d{1,2}$/.test(k)) return k.toUpperCase();
  return X11_KEYSYMS[k] ?? k;
}

export function toX11Combo(keys: string[]): string {
  const { modifiers, key } = normalizeHotkey(keys);
  const mods = modifiers.map((m) => (m === 'meta' ? 'super' : m));
  return [...mods, ...(key ? [toX11Keysym(key)] : [])].join('+');
}

/** Linux input-event-codes for ydotool, which has no notion of key names. */
const EVDEV: Record<string, number> = {
  escape: 1, '1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10, '0': 11, '-': 12, '=': 13,
  backspace: 14, tab: 15, q: 16, w: 17, e: 18, r: 19, t: 20, y: 21, u: 22, i: 23, o: 24, p: 25, '[': 26, ']': 27,
  return: 28, ctrl: 29, a: 30, s: 31, d: 32, f: 33, g: 34, h: 35, j: 36, k: 37, l: 38, ';': 39, "'": 40, '`': 41,
  shift: 42, '\\': 43, z: 44, x: 45, c: 46, v: 47, b: 48, n: 49, m: 50, ',': 51, '.': 52, '/': 53, alt: 56, space: 57,
  f1: 59, f2: 60, f3: 61, f4: 62, f5: 63, f6: 64, f7: 65, f8: 66, f9: 67, f10: 68, f11: 87, f12: 88,
  home: 102, up: 103, pageup: 104, left: 105, right: 106, end: 107, down: 108, pagedown: 109, insert: 110,
  delete: 111, meta: 125,
};

export function toYdotoolKeys(keys: string[]): string[] {
  const { modifiers, key } = normalizeHotkey(keys);
  const codes = [...modifiers, ...(key ? [key] : [])].map((k) => {
    const code = EVDEV[k];
    if (code === undefined) throw new Error(`Unsupported key "${k}"`);
    return code;
  });
  return [...codes.map((c) => `${c}:1`), ...codes.reverse().map((c) => `${c}:0`)];
}
