import { A11ySnapshot, BoundingBox, ComputerAction, OSCapabilities, OSPlatform } from '../../shared/types';
import { DryRunDriver } from './dryrun';
import { WindowsDriver } from './windows';
import { MacOSDriver } from './macos';
import { LinuxDriver } from './linux';

/** Cheap summary of the foreground window; two equal `value`s mean nothing visible changed. */
export interface ScreenFingerprint {
  value: string;
  processName?: string;
  isForeground?: boolean;
  windowBounds?: BoundingBox;
}

/** Any window on screen except Chute's own, front first, menus and pop-ups included. */
export interface ScreenWindow {
  app: string;
  title: string;
  /** Missing where the system does not tell. */
  bounds?: BoundingBox;
  /** Nothing shows through it. */
  solid: boolean;
}

export interface NativeCaptureRequest {
  displayId: number;
  width: number;
  height: number;
  /** 1 to 100. */
  quality: number;
}

export interface NativeCapture {
  base64: string;
  width: number;
  height: number;
}

/** Which program and page is in front, told by the system. Nothing here comes from the text of a page. */
export interface FocusIdentity {
  /** `publisher` only with a valid signature; on Linux "system" when only root can change the program. */
  app: { name: string; id: string; publisher?: string; browser: boolean };
  /** Addresses as the browser reports them: of the whole page, and of the frame the fields are in. */
  page?: { top: string; frame: string };
  /** The address bar and the page do not match, or the frame does not say where it is from. */
  disagree?: boolean;
  /** All of one page or frame: the one with the cursor, else the one that asks for a password. */
  fields: IdentityField[];
}

export interface IdentityField {
  ref: string;
  kind: 'password' | 'text';
  name: string;
  empty: boolean;
  focused: boolean;
  bounds: BoundingBox;
}

/** What has to be in front, exactly, before and while something secret is typed. */
export interface Expect {
  app: string;
  publisher?: string;
  top?: string;
  frame?: string;
}

export const expecting = (w: FocusIdentity): Expect => ({ app: w.app.id, publisher: w.app.publisher, top: w.page?.top, frame: w.page?.frame });

export interface OSPermissions {
  accessibility: boolean;
  screen: boolean;
}

/**
 * Contract every platform implements identically (see tests/driver-parity.test.ts).
 * Coordinates are in the platform's native input space: points on macOS, physical pixels on Windows and Linux.
 */
/** One part of a drag. Not an action: a model cannot ask for it, so no button stays down because of one. */
export interface PointerStep {
  phase: 'down' | 'move' | 'up';
  x: number;
  y: number;
}

export interface OSDriver {
  readonly platform: OSPlatform;
  getCapabilities(): OSCapabilities;
  inspectA11yTree(): Promise<A11ySnapshot>;
  execute(action: ComputerAction): Promise<void>;
  /** The left button, in the coordinates of a click. `up` always lets go, also when the pointer cannot get there. */
  pointer?(step: PointerStep): Promise<void>;
  dispose(): void;
  /** Starts the native helper ahead of the first command so nobody waits for it. */
  warmUp?(): Promise<void>;
  /** Parallel read-only helpers; 1 restores the older serial behaviour. */
  setReadWorkers?(count: number): void;
  /** Milliseconds, not tens of milliseconds: used to poll for the effect of an action. */
  fingerprint?(): Promise<ScreenFingerprint>;
  /** Screenshot without Chute's own windows. Absent where Electron's capturer is used instead. */
  capture?(req: NativeCaptureRequest): Promise<NativeCapture>;
  permissions?(): Promise<OSPermissions>;
  /** Absent where the system cannot tell for certain; then nothing is filled in. Null when no other program is in front. */
  identify?(): Promise<FocusIdentity | null>;
  listWindows?(): Promise<ScreenWindow[]>;
  /** Names of the apps with a window, minimized ones included. */
  listApps?(): Promise<string[]>;
  /** Whether an app keeps the screen on, as a video does; undefined when the system does not tell. */
  keepsAwake?(): Promise<boolean | undefined>;
}

export function createOSDriver(options?: { forceDryRun?: boolean; platform?: NodeJS.Platform }): OSDriver {
  if (options?.forceDryRun) {
    return new DryRunDriver();
  }
  const plat = options?.platform ?? process.platform;
  switch (plat) {
    case 'win32':
      return new WindowsDriver();
    case 'darwin':
      return new MacOSDriver();
    case 'linux':
      return new LinuxDriver();
    default:
      return new DryRunDriver();
  }
}
