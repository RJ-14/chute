import { POWER_TEXT } from './automation';
import { ComputerAction } from './types';

const clip = (s: string, max = 60) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return clip(url, 40);
  }
};
const named = (label: string | undefined, verb: string, fallback: string) => (label ? `${verb} “${clip(label)}”` : fallback);

/** "1 minute 35 seconds" */
export function lasted(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  const part = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
  return [part(Math.floor(s / 60), 'minute'), part(s % 60, 'second')].filter(Boolean).join(' ');
}

/** The address without who is signed in and without long codes. */
const address = (url: string) => {
  try {
    const u = new URL(url);
    u.username = u.password = u.hash = '';
    for (const [k, v] of [...u.searchParams]) if (v.length > 40 || /token|key|auth|session|sig|code/i.test(k)) u.searchParams.delete(k);
    return clip(u.toString(), 140);
  } catch {
    return clip(url, 140);
  }
};

/** One action, exact enough to do it again. */
export function describeStep(a: ComputerAction): string {
  if (a.type === 'open_url' || a.type === 'fetch_url') return `${a.type === 'open_url' ? 'Open' : 'Read'} ${address(a.url)}`;
  if (a.type === 'type') return `Type “${clip(a.text, 110)}”${a.pressEnter ? ' and press Enter' : ''}`;
  if (a.type === 'mcp_call') return `${describeAction(a)} with ${clip(JSON.stringify(a.arguments ?? {}), 110)}`;
  return describeAction(a);
}

/** One action as a person would say it, for the steps list, the history and saved shortcuts. */
export function describeAction(a: ComputerAction): string {
  switch (a.type) {
    case 'click':
      return named(a.label, a.button === 'right' ? 'Right-click' : a.button === 'double' ? 'Double-click' : 'Click', 'Click on the screen');
    case 'move':
      return named(a.label, 'Point at', 'Move the pointer');
    case 'drag':
      return named(a.label, 'Drag', 'Drag on the screen');
    case 'type':
      return `Type “${clip(a.text)}”${a.pressEnter ? ' and press Enter' : ''}`;
    case 'hotkey':
      return `Press ${a.keys.join('+')}`;
    case 'play_2048':
      return 'Play 2048';
    case 'key_hold':
      return `Hold ${a.key}`;
    case 'scroll':
      return `Scroll ${a.deltaY < 0 ? 'up' : 'down'}`;
    case 'focus_window':
      return `Switch to ${a.appName}`;
    case 'open_url':
      return `Open ${host(a.url)}`;
    case 'fetch_url':
      return `Read ${host(a.url)}`;
    case 'clipboard_write':
      return `Copy “${clip(a.text)}”`;
    case 'save_document':
      return `Save ${a.filename}`;
    case 'open_file':
      return `Open ${a.path.split(/[\\/]/).pop()}`;
    case 'remember':
      return `Remember “${clip(a.content ?? '')}”`;
    case 'annotate':
      return `Point out “${clip(a.label)}”`;
    case 'look_closer':
      return named(a.label, 'Look closely at', 'Look closely at part of the screen');
    case 'highlight_element':
      return named(a.label, 'Point out', 'Point out a control');
    case 'wait':
      return 'Wait a moment';
    case 'speak':
      return `Say “${clip(a.text)}”`;
    case 'ask_user':
      return `Ask “${clip(a.question)}”`;
    case 'mcp_call':
      return `Use ${a.toolName.replace(/[_-]+/g, ' ')}`;
    case 'automate':
      return 'Plan something for later';
    case 'sign_up':
      return 'Make an account';
    case 'sign_in':
      return 'Sign in';
    case 'power':
      return POWER_TEXT[a.what] ? POWER_TEXT[a.what][0].toUpperCase() + POWER_TEXT[a.what].slice(1) : 'Change the power';
    default:
      return String((a as { type?: string }).type ?? 'Unknown step').replace(/_/g, ' ');
  }
}
