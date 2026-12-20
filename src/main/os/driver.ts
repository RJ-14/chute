import { A11ySnapshot, ComputerAction, OSCapabilities, OSPlatform } from '../../shared/types';
import { DryRunDriver } from './dryrun';
import { WindowsDriver } from './windows';
import { MacOSDriver } from './macos';
import { LinuxDriver } from './linux';

export interface OSDriver {
  readonly platform: OSPlatform;
  getCapabilities(): OSCapabilities;
  inspectA11yTree(): Promise<A11ySnapshot>;
  execute(action: ComputerAction): Promise<void>;
  dispose(): void;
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
