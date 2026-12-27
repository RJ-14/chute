// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { WindowsDriver } from '../src/main/os/windows';

it('gives the first look at the screen more time, and the next ones the usual', async () => {
  const send = vi.fn(async (_payload: object, _timeoutMs?: number) => ({ windowTitle: 'x', processName: 'x', nodes: [] }));
  const driver = new WindowsDriver({ send, ensure: async () => {}, dispose: () => {} } as never);
  await driver.inspectA11yTree();
  await driver.inspectA11yTree();
  expect(send.mock.calls.map((c) => c[1])).toEqual([12_000, 3000]);
});
