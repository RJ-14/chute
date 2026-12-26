// @vitest-environment node
/** Through the real engine: a task with detours, then the same task again. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetWireMemory } from '../../src/main/ai/wire';
import { FinishedRun, Learner } from '../../src/main/engine/learner';
import { ModelReply, SimDesktop, startSim } from './simDesktop';

beforeEach(() => resetWireMemory());
const PROMPT = 'Export the report as a PDF';
const DONE = { summary: 'Exported', done: true, actions: [], answer: 'The report is exported.' };
const app = () => new SimDesktop([{ app: 'Writer', title: 'Report', controls: [
  { id: 'a', role: 'Button', name: 'File', x: 10, y: 10 }, { id: 'b', role: 'Button', name: 'Help', x: 80, y: 10 }, { id: 'c', role: 'Button', name: 'Export', x: 10, y: 60 },
] }]);
const click = (elementId: string, label: string) => ({ type: 'click', elementId, label });
const step = (...actions: object[]) => ({ summary: 'Looking', done: false, actions });

async function sim(plans: ModelReply[], more: Partial<Parameters<typeof startSim>[0]> = {}) {
  const runs: FinishedRun[] = [];
  let learner!: Learner;
  const ask = vi.fn(async (_system: string, prompt: string) => ({ worked: true, general: true, keep: [...prompt.matchAll(/^(\d+)\. Click “(?:File|Export)”/gm)].map((m) => Number(m[1])) }));
  let last: Promise<string | undefined> = Promise.resolve(undefined);
  const s = await startSim({ desktop: app(), plans, ...more, hooks: {
    learner: { recall: (p) => learner.recall(p), finished: (r) => { runs.push(r); last = learner.finished(r); } },
    scrub: async (t) => t.replaceAll('hunter2', '•••'), ...more.hooks,
  } });
  learner = new Learner(s.store, ask);
  return { ...s, learner, ask, runs, said: () => last, run: (prompt = PROMPT, o = {}) => s.orchestrator.runCommand({ prompt, mode: 'hybrid', dryRun: false, ...o }) };
}

describe('learning by doing', () => {
  it('the second time the model gets only the steps that worked', async () => {
    const s = await sim([step(click('b', 'Help')), step(click('nope', 'Save as')), step(click('a', 'File'), { type: 'wait', ms: 50 }), step(click('c', 'Export')), DONE]);
    await s.run();
    expect(await s.said()).toBe('Chute learned how to do this. Next time it skips 2 of the 4 steps it tried.');
    expect(s.runs[0]).toMatchObject({ end: 'worked', answer: 'The report is exported.' });
    expect(s.learner.list()[0].steps).toEqual(['In Writer: Click “File”', 'Click “Export”']);
    expect(s.plans()[0].user).not.toMatch(/succeeded before/);

    const before = s.plans().length;
    await s.run('export the report as a PDF.');
    const { user } = s.plans()[before];
    expect(user).toMatch(/This goal succeeded before[^]*1\. In Writer: Click “File”\n2\. Click “Export”/);
    expect(user).not.toMatch(/Click “Help”|Save as/);
    await s.run('Export the invoice as a PDF');
    expect(s.plans().at(-1)!.user).toMatch(/A similar goal succeeded before: "Export the report as a PDF"[^]*which is the only goal/);
  });

  it('keeps no password that was used, and leaves talking and waiting out', async () => {
    const s = await sim([step({ type: 'type', text: 'say hunter2 now' }, { type: 'speak', text: 'Busy' }, { type: 'open_url', url: 'https://me:pw@x.test/a?token=abc&q=1' }), DONE]);
    await s.run();
    expect(s.runs[0].done).toEqual([{ text: 'Type “say ••• now”', ok: true, place: 'Writer' }, { text: 'Open https://x.test/a?q=1', ok: true }]);
    const reading = await sim([step({ type: 'fetch_url', url: 'ftp://x.test/a' }), DONE]);
    await reading.run();
    expect(reading.runs[0].done).toEqual([{ text: 'Read ftp://x.test/a', ok: false }]);
  });

  it('does not learn from what nobody saw working, from a preview, or from what ran out of steps', async () => {
    const unseen = await sim([{ summary: 'Done', done: true, actions: [click('a', 'File')], answer: 'Done.' }]);
    await unseen.run();
    expect(unseen.runs[0].end).toBe('unsure');
    const preview = await sim([step(click('a', 'File'))]);
    await preview.run(PROMPT, { dryRun: true });
    expect(preview.runs).toEqual([]);
    const lost = await sim([step(click('a', 'File'), click('c', 'Export'))], { settings: { maxAgentSteps: 2 } });
    await lost.run();
    expect(lost.runs[0].end).toBe('failed');
    for (const s of [unseen, preview, lost]) expect(s.learner.list()).toEqual([]);
  });

  it('a checked result counts, and what the check found missing is in the record', async () => {
    let checks = 0;
    const s = await sim([{ summary: 'Done', done: true, actions: [click('a', 'File')], answer: 'Done.' }, { summary: 'Now', done: true, actions: [click('c', 'Export')], answer: 'Done.' }],
      { verifier: () => (checks++ ? { achieved: true } : { achieved: false, steering: 'Press Export' }) });
    await s.run();
    expect(s.runs[0]).toMatchObject({ end: 'worked', done: [{ text: 'Click “File”' }, { ok: false, text: expect.stringMatching(/Press Export/) }, { text: 'Click “Export”' }] });
  });

  it('other programs neither teach it nor hear what it knows; what you steer is noted', async () => {
    const s = await sim([step(click('a', 'File'), click('c', 'Export')), DONE]);
    await s.run();
    await s.run(PROMPT, { origin: { kind: 'program', name: 'Other' } });
    expect(s.runs).toHaveLength(1);
    expect(s.plans().at(-1)!.user).not.toMatch(/succeeded before/);
    const steered = await sim([(() => (steered.orchestrator.queueSteering('Use the menu'), step(click('a', 'File')))) as ModelReply, DONE]);
    await steered.run();
    expect(steered.runs[0]).toMatchObject({ corrected: true });
  });
});
