// @vitest-environment node
import { beforeEach, expect, it } from 'vitest';
import { resetWireMemory } from '../src/main/ai/wire';
import { SimDesktop, startSim } from './functional/simDesktop';

beforeEach(() => resetWireMemory());

it('answers at once, thinks longer after something failed, and is quick again after that', async () => {
  const sim = await startSim({
    desktop: new SimDesktop([{ app: 'Notes', title: 'Notes', controls: [{ id: 'ax-0', role: 'Button', name: 'New', x: 10, y: 10 }] }]),
    settings: { activeProvider: 'opencode-go' },
    plans: [
      { summary: 'Switch', done: false, actions: [{ type: 'focus_window', appName: 'Nowhere' }] },
      { summary: 'Click', done: false, actions: [{ type: 'click', elementId: 'ax-0' }] },
      { summary: 'Done', answer: 'Done.', done: true, actions: [] },
    ],
  });
  sim.vault.setSecret('apiKey:opencode-go', 'test');
  sim.providers.configureProvider('opencode-go', { model: 'deepseek-v4.1-flash-fast' });
  await sim.orchestrator.runCommand({ prompt: 'Make a new note' });
  const bodies = sim.fetchFn.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(String(init!.body)));
  expect(bodies.map((b) => (b.thinking?.type === 'disabled' ? 'quick' : b.reasoning_effort))).toEqual(['quick', 'low', 'quick']);
  expect(bodies[0].model).toBe('deepseek-v4.1-flash-fast');
});
