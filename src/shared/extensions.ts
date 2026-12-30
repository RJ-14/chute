import type { AgentQuestion, SessionStatus } from './types';

/** What an extension says about itself, in `manifest.json`. */
export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  api: 1;
  /** Addresses its page may reach: https or wss, without a path. */
  connect: string[];
  /** Sites it may open in the browser. */
  links: string[];
  /** The page behind "Open", one of its own files. */
  settingsPage?: string;
}

/** What somebody does on a device. `x` and `y` go from 0 to 1 over the chosen screen. */
export type DeviceInput =
  | { type: 'pointer'; phase: 'down' | 'move' | 'up'; x: number; y: number }
  | { type: 'click'; button: 'left' | 'right' | 'double'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; deltaY: number }
  | { type: 'text'; text: string }
  | { type: 'keys'; keys: string[] };

export interface DeviceScreen {
  id: string;
  name: string;
  width: number;
  height: number;
}

/** A device the user said yes to. */
export interface Device {
  id: string;
  name: string;
  addedAt: number;
  lastUsedAt?: number;
}

/** Everything an extension can ask of Chute. */
export type ExtensionRequest =
  | { do: 'state' }
  | { do: 'addDevice'; id: string; name: string; pictures: [string, string, string] }
  | { do: 'open'; device: string }
  | { do: 'close' }
  | { do: 'screen'; id: string }
  | { do: 'task'; prompt: string }
  | { do: 'note'; text: string }
  | { do: 'stop' }
  | { do: 'undo' }
  /** `yes`, `no`, one of the suggestions, own words, or `__edit__:` with the changed draft. */
  | { do: 'answer'; question: string; answer: string }
  | { do: 'input'; input: DeviceInput }
  /** Somebody is still holding the button. */
  | { do: 'alive' }
  /** The picture has stopped. Expected within half a second after `pause` and `closed`. */
  | { do: 'paused' }
  | { do: 'transcribe'; audioBase64: string; mimeType: string }
  | { do: 'keep'; key: string; value: string | null }
  | { do: 'kept'; key: string }
  | { do: 'link'; url: string };

export type ExtensionReply = { ok: true; data?: unknown } | { ok: false; error: string };

export type ExtensionEvent =
  | { type: 'task'; status: SessionStatus; headline?: string; answer?: string; undoable?: string[] }
  /** `atComputer`: it can only be answered there. */
  | { type: 'question'; id: string; text: string; kind: AgentQuestion['kind']; context?: string; suggestions: string[]; draft?: string; atComputer?: true }
  | { type: 'questionGone' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'screens'; screens: DeviceScreen[] }
  | { type: 'closed'; why: SessionEnd };

/** `device`: it closed the connection itself. */
export type SessionEnd = 'user' | 'removed' | 'off' | 'device';

export interface ExtensionState {
  devices: Device[];
  /** The device that is connected now. */
  session: string | null;
  screens: DeviceScreen[];
  paused: boolean;
  previewOnly: boolean;
}

/** What Chute's own settings show about it. */
export interface ExtensionInfo {
  name: string;
  version: string;
  on: boolean;
  settingsPage: boolean;
  devices: Device[];
  session: string | null;
  /** Why it is not running, as a sentence. */
  problem?: string;
}

/** What the settings ask about it. */
export type ExtensionSettingsRequest = { do: 'state' } | { do: 'on'; on: boolean } | { do: 'open' } | { do: 'disconnect' } | { do: 'remove'; id: string };

/** What the small window of Chute itself shows. `keys`: only when no other program has them. */
export type BarState = { kind: 'bar'; device: string; keys?: string } | { kind: 'ask'; device: string; pictures: [string, string, string] };
