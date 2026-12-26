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
  quality: number;
}

export interface NativeCapture {
  base64: string;
  width: number;
  height: number;
}

export interface OSPermissions {
  accessibility: boolean;
  screen: boolean;
}

/**
 * Contract every platform implements identically (see tests/driver-parity.test.ts).
 * Coordinates are in the platform's native input space: points on macOS, physical pixels on Windows and Linux.
 */
export interface OSDriver {
  readonly platform: OSPlatform;
  getCapabilities(): OSCapabilities;
  inspectA11yTree(): Promise<A11ySnapshot>;
  execute(action: ComputerAction): Promise<void>;
  dispose(): void;
  /** Starts the native helper ahead of the first command so nobody waits for it. */
  warmUp?(): Promise<void>;
  /** Milliseconds, not tens of milliseconds: used to poll for the effect of an action. */
  fingerprint?(): Promise<ScreenFingerprint>;
  /** Screenshot without Chute's own windows. Absent where Electron's capturer is used instead. */
  capture?(req: NativeCaptureRequest): Promise<NativeCapture>;
  permissions?(): Promise<OSPermissions>;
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
