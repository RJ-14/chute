// @vitest-environment node
/** What a task changed, and taking back one thing of it. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetWireMemory } from '../../src/main/ai/wire';
import { SimDesktop, SimWindow, startSim } from './simDesktop';

const run = (prompt: string, dryRun = false) => ({ prompt, mode: 'hybrid' as const, dryRun });
let dir: string;
beforeEach(() => {
  resetWireMemory();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-changes-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true }));

const mail = (): SimWindow => ({
  app: 'Mail', title: 'New message',
  controls: [
    { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 }, { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20 },
    { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: 'noor@x.nl' }, { id: 'ax-3', role: 'Button', name: 'Bold', x: 20, y: 60 },
  ],
});
const start = (actions: object[], answer = 'ok') =>
  startSim({ desktop: new SimDesktop([mail()]), hooks: { documentsDir: dir }, settings: { confirmRisky: false }, plans: [{ summary: 'x', answer, done: true, actions }] });
const focus = { type: 'click', elementId: 'ax-0' };
const type = (text: string, pressEnter?: boolean) => ({ type: 'type', text, pressEnter });

describe('what changed', () => {
  it('takes back one of three and leaves the others', async () => {
    const s = await start([{ type: 'save_document', filename: 'plan.md', content: 'the whole plan' }, { type: 'save_document', filename: 'list.md', content: 'the whole list' }, { type: 'remember', content: 'Likes tea' }]);
    const { changes } = await s.orchestrator.runCommand(run('Save'));
    expect(changes?.map((c) => [c.text, c.undoable])).toEqual([['saved plan.md', true], ['saved list.md', true], ['remembered “Likes tea”', true]]);
    const res = await s.orchestrator.undoLastRun(changes![0].id);
    expect(res).toMatchObject({ ok: true, message: 'Removed plan.md.' });
    expect(res.changes?.map((c) => Boolean(c.undone))).toEqual([true, false, false]);
    expect(fs.readdirSync(dir)).toEqual(['list.md']);
    expect(s.store.listMemories()).toHaveLength(1);
    expect((await s.orchestrator.undoLastRun(changes![0].id)).ok).toBe(false);
    expect((await s.orchestrator.undoLastRun()).ok).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('says why something cannot be taken back', async () => {
    const s = await start([{ type: 'save_document', filename: 'plan.md', content: 'the whole plan' }]);
    const { changes } = await s.orchestrator.runCommand(run('Save'));
    fs.writeFileSync(path.join(dir, 'plan.md'), 'mine');
    const res = await s.orchestrator.undoLastRun(changes![0].id);
    expect(res.ok).toBe(false);
    expect(res.changes![0]).toMatchObject({ undoable: false, why: 'plan.md has been changed since, so it was left alone' });
  });

  it('names a message by who got it, not by the typing', async () => {
    const s = await start([focus, type('Hi Noor'), { type: 'click', elementId: 'ax-1' }]);
    const { changes } = await s.orchestrator.runCommand(run('Reply'));
    expect(changes).toMatchObject([{ text: 'sent a message to noor@x.nl in Mail', undoable: false }]);
    expect(changes![0].why).toBeTruthy();
  });

  it('keeps typing that something followed, but no longer offers to undo it', async () => {
    const s = await start([focus, type('Hi'), { type: 'click', elementId: 'ax-3' }]);
    expect((await s.orchestrator.runCommand(run('Type'))).changes).toMatchObject([{ text: 'typed in Mail', undoable: false, why: 'Something else happened after it' }]);
    const t = await start([focus, type('Hi')]);
    expect((await t.orchestrator.runCommand(run('Type'))).changes).toMatchObject([{ text: 'typed in Mail', undoable: true }]);
  });

  it('keeps the answer itself in the history, not only what it was doing', async () => {
    const s = await start([], 'It is 3 pm');
    const { sessionId } = await s.orchestrator.runCommand(run('What time is it?'));
    expect(s.store.listInteractions(sessionId).at(-1)).toMatchObject({ role: 'assistant', content: 'It is 3 pm' });
  });

  it('has nothing to report for an answer, a search or a preview', async () => {
    expect((await (await start([], 'It is 3 pm')).orchestrator.runCommand(run('What time is it?'))).changes).toEqual([]);
    expect((await (await start([focus, type('weather', true)])).orchestrator.runCommand(run('Search'))).changes).toEqual([]);
    expect((await (await start([{ type: 'save_document', filename: 'a.md', content: 'the whole plan' }])).orchestrator.runCommand(run('Save', true))).changes).toEqual([]);
  });
});
