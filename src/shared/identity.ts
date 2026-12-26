/** What the rest of Chute may know about the vault. Nothing in a view is secret; see main/identity/vault.ts. */
export interface Site {
  /** Lower case, punycode, without "www."; with the port only on this computer itself. */
  host: string;
  /** The user said: sign in here without asking. */
  always?: boolean;
}

export interface AppRef {
  publisher: string;
  id: string;
  name: string;
  always?: boolean;
}

export type Via = 'google' | 'apple' | 'microsoft';
export type ItemKind = 'login' | 'note';

export interface ItemInput {
  kind: ItemKind;
  title: string;
  username?: string;
  password?: string;
  /** An otpauth:// address or the bare secret of a one-time code. */
  code?: string;
  notes?: string;
  sites?: Site[];
  apps?: AppRef[];
  via?: Via;
}

export interface ItemView {
  id: string;
  kind: ItemKind;
  title: string;
  username?: string;
  sites: Site[];
  apps: AppRef[];
  via?: Via;
  hasPassword: boolean;
  hasCode: boolean;
  hasNotes: boolean;
  createdAt: number;
  changedAt: number;
}

export interface OldPassword {
  password: string;
  /** When it was replaced. */
  until: number;
}

/** Shown to the user after the master password, and only then. */
export interface Secrets {
  password?: string;
  notes?: string;
  history: OldPassword[];
}

export interface VaultState {
  status: 'none' | 'locked' | 'open' | 'damaged';
  /** How many items, while it is open. */
  count?: number;
  /** The newest file was damaged; this older one, from then, was opened instead. */
  restoredFrom?: number;
  /** Too many wrong attempts: the next one counts from then on. */
  waitUntil?: number;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** The host a login belongs to, from whatever the user or another manager wrote down. */
export function hostFrom(raw: string): string | undefined {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return undefined;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (LOCAL.test(url.hostname)) return url.host;
    const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\.(?=.+\.)/, '');
    return host.includes('.') || host.startsWith('[') ? host : undefined;
  } catch {
    return undefined;
  }
}
