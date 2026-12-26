import type { MailboxView, Person, PersonInput } from './person';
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
  /** Made during a sign-up that is not known to have worked yet. */
  unconfirmed?: boolean;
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
  unconfirmed?: boolean;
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

/** Without a name, only the port tells two devices or programs apart. */
const NUMBER = /^(localhost|\d+(\.\d+){3}|\[.+\])$/;

/** The host a login belongs to, from whatever the user or another manager wrote down. */
export function hostFrom(raw: string): string | undefined {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return undefined;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (NUMBER.test(url.hostname)) return url.host;
    const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\.(?=.+\.)/, '');
    return host.includes('.') ? host : undefined;
  } catch {
    return undefined;
  }
}

export type CopyField = 'username' | 'password' | 'code';

export interface Attention {
  weak: boolean;
  /** Ids of other logins with the same password. */
  sameAs: string[];
  /** How often it was seen in leaks; only after the user asked for that check. */
  leaks?: number;
}

/** What Chute's own window can ask the vault. None of the answers holds a stored password, except `reveal`. */
export type VaultRequest =
  /** `touch`: the user is writing something, which is using the vault. `made`: passwords Chute made that are in no login. */
  | { do: 'state' | 'lock' | 'list' | 'health' | 'leaks' | 'setAside' | 'touch' | 'made' }
  | { do: 'copyMade'; id: string }
  /** A code the user reads elsewhere, for the sign-in that is asking for it; used once. */
  | { do: 'hold'; text: string; key?: string }
  | { do: 'people' | 'mailboxes' }
  | { do: 'savePerson'; id?: string; person: PersonInput }
  | { do: 'removePerson' | 'removeMailbox'; id: string }
  /** Tries it before keeping it. Without a host Chute looks up the server of well-known providers. */
  | { do: 'addMailbox'; address: string; password: string; host?: string }
  | { do: 'exportLosses'; format: ExportFormat }
  | { do: 'create' | 'unlock'; secret: string }
  | { do: 'setMaster'; secret: string; next: string }
  | { do: 'add'; item: ItemInput }
  | { do: 'change'; id: string; patch: Partial<ItemInput> }
  | { do: 'remove' | 'putBack'; id: string }
  | { do: 'reveal'; id: string; secret: string }
  | { do: 'copy'; id: string; field: CopyField }
  /** Puts text on the clipboard that is not in the vault: a new password, the recovery code. */
  | { do: 'copyText'; text: string }
  | { do: 'generate'; kind: 'characters' | 'words'; length?: number }
  /** Chute asks for the file itself; null when the user chooses none. */
  | { do: 'importFile' | 'importCancel' | 'importDelete' }
  | { do: 'importPassword'; password: string }
  | { do: 'importApply'; answers: Record<number, ImportAnswer>; archived: boolean }
  | { do: 'export'; format: ExportFormat; secret: string; password?: string };

export interface VaultAnswers {
  state: VaultState;
  lock: null;
  list: ItemView[];
  health: Record<string, Attention>;
  leaks: Record<string, Attention>;
  setAside: null;
  create: string;
  unlock: null;
  setMaster: string;
  add: ItemView;
  change: ItemView;
  remove: null;
  putBack: ItemView;
  reveal: Secrets;
  copy: null;
  copyText: null;
  generate: string;
  touch: null;
  made: Array<{ id: string; at: number }>;
  copyMade: null;
  hold: null;
  people: Person[];
  mailboxes: MailboxView[];
  savePerson: Person;
  removePerson: null;
  removeMailbox: null;
  addMailbox: MailboxView;
  /** What this format has no place for, in words. */
  exportLosses: string[];
  importFile: ImportPreview | null;
  importPassword: ImportPreview;
  importCancel: null;
  importApply: ImportDone;
  importDelete: null;
  export: ExportDone | null;
}

export type VaultReply<K extends keyof VaultAnswers> = { ok: true; data: VaultAnswers[K] } | { ok: false; error: string };

export type ExportFormat =
  | 'chute' | 'bitwarden-json' | 'keepass-xml' | 'cxf'
  | 'chrome-csv' | 'firefox-csv' | 'apple-csv' | 'lastpass-csv' | 'dashlane-csv' | 'proton-csv' | '1password-csv' | 'bitwarden-csv';
export type FileFormat = ExportFormat | '1pux' | 'other-csv';

export type ImportPreview =
  | { name: string; needsPassword: true }
  | {
      name: string;
      needsPassword?: undefined;
      format: FileFormat;
      /** Never tried with a real export of that manager. */
      experimental: boolean;
      fresh: number;
      same: number;
      /** What the user has to decide about; which fields differ, never how. */
      different: Array<{ index: number; title: string; username?: string; fields: string[] }>;
      archived: number;
      skipped: Array<{ title: string; why: string }>;
      skippedCount: number;
      passkeys: number;
    };

export type ImportAnswer = 'mine' | 'theirs' | 'both';

export interface ImportDone {
  added: number;
  changed: number;
  /** Anyone can read the file, so it is better gone. */
  canDelete: boolean;
}

export interface ExportDone {
  name: string;
  count: number;
}
