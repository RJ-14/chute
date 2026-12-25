import { describe, expect, it, vi } from 'vitest';
import { createStaleGrantCleaner } from '../src/main/system/macPermissions';

describe('clearing a permission that belonged to an older build', () => {
  it("removes only Chute's own entry for the missing permission", async () => {
    const run = vi.fn(async () => undefined);
    const clean = createStaleGrantCleaner('dev.chute.app', run);
    await clean('accessibility', false);
    await clean('screen', false);
    expect(run.mock.calls).toEqual([[['reset', 'Accessibility', 'dev.chute.app']], [['reset', 'ScreenCapture', 'dev.chute.app']]]);
  });

  it('never touches a permission that works', async () => {
    const run = vi.fn(async () => undefined);
    await createStaleGrantCleaner('dev.chute.app', run)('accessibility', true);
    expect(run).not.toHaveBeenCalled();
  });

  it('does not wipe a fresh grant when the button is clicked again before a restart', async () => {
    const run = vi.fn(async () => undefined);
    const clean = createStaleGrantCleaner('dev.chute.app', run);
    await clean('screen', false);
    await clean('screen', false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('still lets the settings open when macOS refuses', async () => {
    const clean = createStaleGrantCleaner('dev.chute.app', async () => Promise.reject(new Error('no')));
    await expect(clean('screen', false)).resolves.toBeUndefined();
  });
});
