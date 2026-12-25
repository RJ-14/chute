import { execFile } from 'node:child_process';

export type MacPermission = 'accessibility' | 'screen';

const SERVICE: Record<MacPermission, string> = { accessibility: 'Accessibility', screen: 'ScreenCapture' };

const tccutil = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    execFile('/usr/bin/tccutil', args, { timeout: 5000 }, (err) => (err ? reject(err) : resolve()));
  });

/**
 * macOS ties a permission to the exact build it was given to. After an update the old switch still looks on, but
 * no longer counts, and flipping it does not help. Removing Chute's own entry makes macOS add this build afresh.
 *
 * Once per permission per launch: Screen Recording only counts after a restart, so a second click must not
 * wipe what the user has just allowed.
 */
export function createStaleGrantCleaner(bundleId: string, run: (args: string[]) => Promise<void> = tccutil) {
  const cleaned = new Set<MacPermission>();
  return async (kind: MacPermission, granted: boolean): Promise<void> => {
    if (granted || cleaned.has(kind)) return;
    cleaned.add(kind);
    await run(['reset', SERVICE[kind], bundleId]).catch((err) => console.warn('[permissions] could not clear the old entry:', err));
  };
}
