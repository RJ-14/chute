// @vitest-environment node
/** Permissions, seen from outside: what happens on the desktop, what is asked, and what the model is told. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetWireMemory } from '../../src/main/ai/wire';
import { ALWAYS, APPROVE, CANCEL, NEVER, THIS_TASK } from '../../src/shared/approval';
import { PermissionInput, SavedLevel } from '../../src/shared/permissions';
import { AgentQuestion } from '../../src/shared/types';
import { SimDesktop, SimWindow, startSim } from './simDesktop';

let dir: string;
beforeEach(() => {
  resetWireMemory();
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'chute-perm-')));
  for (const d of ['Chute', 'Work', 'Tax']) fs.mkdirSync(path.join(dir, d));
  for (const d of ['Work', 'Tax']) for (const f of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(dir, d, f), d);
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

const at = (...p: string[]) => path.join(dir, ...p);
const done = { summary: 'Done', answer: 'ok', done: true, actions: [] };
const step = (...actions: object[]) => ({ summary: 'Busy', done: false, actions });
const open = (...p: string[]) => ({ type: 'open_file', path: at(...p) });
const terminal = (): SimWindow => ({ app: 'WindowsTerminal', title: 'PowerShell', controls: [{ id: 'ax-0', role: 'Edit', name: 'Text Area', x: 10, y: 10, width: 800, height: 600 }] });
const notes = (): SimWindow => ({ app: 'Notes', title: 'Shopping', controls: [{ id: 'ax-0', role: 'Edit', name: 'Note', x: 100, y: 100 }, { id: 'ax-1', role: 'Button', name: 'Next', x: 100, y: 300 }] });

async function start(plans: Parameters<typeof startSim>[0]['plans'], o: { level?: SavedLevel; rules?: PermissionInput[]; replies?: string[]; windows?: SimWindow[] } = {}) {
  const asked: AgentQuestion[] = [];
  const opened: string[] = [];
  const messages: string[] = [];
  const replies = [...(o.replies ?? [])];
  const desktop = new SimDesktop(o.windows ?? [notes()]);
  const s = await startSim({
    desktop, plans, settings: { level: o.level ?? 'sensible' },
    hooks: {
      documentsDir: at('Chute'),
      openFile: async (f: string) => void opened.push(path.relative(dir, f)),
      onSessionEvent: (e) => {
        if (e.message) messages.push(e.message);
        if (!e.pendingQuestion) return;
        const { id } = e.pendingQuestion;
        asked.push(e.pendingQuestion);
        const reply = replies.shift();
        if (reply !== undefined) setTimeout(() => s.orchestrator.answerQuestion(id, reply), 5);
      },
    },
  });
  const { permissions } = s.orchestrator.rules;
  for (const r of o.rules ?? []) permissions.save(r);
  const run = (more = {}) => s.orchestrator.runCommand({ prompt: 'Do it', mode: 'hybrid', dryRun: false, ...more });
  return { ...s, permissions, desktop, asked, opened, messages, run, told: () => s.calls.map((c) => c.user).join('\n') };
}

describe('folders and files', () => {
  it('a "never" is not opened, also through a detour, and the model hears why', async () => {
    const s = await start([step({ type: 'open_file', path: `${at('Work')}/../Tax/a.txt` }), done], { level: 'permissive', rules: [{ kind: 'file', target: at('Tax'), answer: 'never' }] });
    await s.run();
    expect(s.opened).toEqual([]);
    expect(s.asked).toEqual([]);
    expect(s.told()).toContain('It never touches Tax.');
  });

  it('asks once about a folder; "Always" becomes a rule for that folder only', async () => {
    const s = await start([step(open('Work', 'a.txt')), step(open('Work', 'b.txt')), done], { replies: [ALWAYS] });
    await s.run();
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]).toMatchObject({ question: 'May Chute open files in Work?', context: at('Work', 'a.txt'), suggestions: [THIS_TASK, ALWAYS, NEVER] });
    expect(s.opened).toEqual([path.join('Work', 'a.txt'), path.join('Work', 'b.txt')]);
    expect(s.permissions.list()[0]).toMatchObject({ kind: 'file', target: at('Work'), answer: 'read' });
    // Opening was allowed; about changing nothing was said yet.
    expect((await s.permissions.check({ type: 'mcp_call', serverId: 'x', toolName: 'write_file', arguments: { path: at('Work', 'a.txt') } }, undefined)).map((r) => r.question)).toEqual(['May Chute use the tool x?', 'May Chute change files in Work?']);
  });

  it('"Only this task" is forgotten afterwards, and "Never" stays', async () => {
    const s = await start([step(open('Work', 'a.txt')), step(open('Work', 'b.txt')), done, step(open('Work', 'a.txt')), done], { replies: [THIS_TASK, NEVER] });
    await s.run();
    expect([s.asked.length, s.opened.length]).toEqual([1, 2]);
    await s.run();
    expect([s.asked.length, s.opened.length]).toEqual([2, 2]);
    expect(s.permissions.list()[0]).toMatchObject({ target: at('Work'), answer: 'never' });
  });

  it('Chute saves in its own folder without asking, except at Safe', async () => {
    const save = step({ type: 'save_document', filename: 'x.md', content: 'Hello there' });
    const s = await start([save, done]);
    await s.run();
    expect([s.asked.length, fs.existsSync(at('Chute', 'x.md'))]).toEqual([0, true]);
    const safe = await start([step({ type: 'save_document', filename: 'y.md', content: 'Hello there' }), done], { level: 'safe', replies: [CANCEL] });
    await safe.run();
    expect(safe.asked[0]).toMatchObject({ question: 'May Chute change files in its own folder?', kind: 'approval' });
    expect(fs.existsSync(at('Chute', 'y.md'))).toBe(false);
  });

  it('knows a folder inside a forbidden one, also when it was opened a click ago', async () => {
    const made: string[] = [];
    const explorer = (folder: string): SimWindow => ({
      app: 'explorer', title: `${path.basename(folder)} - File Explorer`, folder,
      controls: [
        { id: 'ax-0', role: 'Button', name: 'Forward', x: 10, y: 10, onClick: (d) => Object.assign(d.front, { folder: at('Tax', '2026'), title: '2026 - File Explorer' }) },
        { id: 'ax-1', role: 'Button', name: 'New folder', x: 10, y: 60, onClick: (d) => void made.push(d.front.folder!) },
      ],
    });
    const fresh = { type: 'click', elementId: 'ax-1' };
    const forbid: PermissionInput[] = [{ kind: 'file', target: at('Tax'), answer: 'never' }];
    const inside = await start([step(fresh), done], { level: 'permissive', windows: [explorer(at('Tax', '2026'))], rules: forbid });
    await inside.run();
    const onward = await start([step(fresh, { type: 'click', elementId: 'ax-0' }, fresh), done], { level: 'permissive', windows: [explorer(at('Work'))], rules: forbid });
    await onward.run();
    expect(made).toEqual([at('Work')]);
    for (const s of [inside, onward]) expect(s.told()).toContain('It never touches Tax.');
  });

  it('asks nothing in a preview, and still refuses what is forbidden', async () => {
    const s = await start([step(open('Work', 'a.txt'), open('Tax', 'a.txt')), done], { rules: [{ kind: 'file', target: at('Tax'), answer: 'never' }] });
    await s.run({ dryRun: true });
    expect([s.asked, s.opened]).toEqual([[], []]);
    expect(s.messages).toContain('It never touches Tax.');
  });
});

describe('features and apps', () => {
  const command = (text: string) => step({ type: 'click', elementId: 'ax-0' }, { type: 'type', text, pressEnter: true });
  it('shutting down is out of the question at Safe', async () => {
    const s = await start([done], { level: 'safe' });
    const off = { type: 'power', what: 'shutdown' } as const;
    expect((await s.permissions.check(off, undefined))[0].reason).toContain('no permission for shutting down');
    s.permissions.setLevel('sensible');
    expect(await s.permissions.check(off, undefined)).toEqual([]);
    s.permissions.save({ kind: 'feature', target: 'power', answer: 'never' });
    expect(s.permissions.forbids({ kind: 'feature', id: 'power' })).toBe('It has no permission for shutting down the computer.');
  });
  it('shows every command before it runs in a terminal', async () => {
    const s = await start([command('dir'), command('whoami'), done], { windows: [terminal()], replies: [APPROVE, CANCEL] });
    await s.run();
    expect(s.asked.map((q) => [q.question, q.context, q.kind])).toEqual([['Run this command?', 'dir', 'approval'], ['Run this command?', 'whoami', 'approval']]);
    expect(s.desktop.find('Text Area')!.value).toBe('dir');
  });
  it.each<[SavedLevel, number, RegExp]>([['leash', 0, /destructive/], ['permissive', 1, /./]])('commands that wipe, at %s', async (level, questions, told) => {
    const s = await start([command('rm -rf /'), done], { windows: [terminal()], level, replies: [CANCEL] });
    await s.run();
    expect(s.asked).toHaveLength(questions);
    expect(s.told()).toMatch(told);
    expect(s.desktop.find('Text Area')!.value ?? '').not.toContain('rm');
  });
  it('asks once per app about saving when the folder does not show', async () => {
    const win = { ...notes(), controls: [...notes().controls, { id: 'ax-2', role: 'Button', name: 'Save', x: 10, y: 500 }] };
    const s = await start([step({ type: 'click', elementId: 'ax-2' }), step({ type: 'click', elementId: 'ax-0' }), step({ type: 'click', elementId: 'ax-2' }), done], { windows: [win], replies: [ALWAYS] });
    await s.run();
    expect(s.asked.map((q) => [q.question, q.context])).toEqual([['May Chute save or change files in Notes?', '“Shopping”']]);
    expect(s.permissions.list()[0]).toMatchObject({ kind: 'feature', target: 'files:notes', answer: 'yes' });
  });
  it('at Safe, asks once about each app and never pays', async () => {
    const pay = { ...notes(), controls: [...notes().controls, { id: 'ax-2', role: 'Button', name: 'Pay €10', x: 10, y: 500 }] };
    const s = await start([step({ type: 'click', elementId: 'ax-1' }), step({ type: 'click', elementId: 'ax-0' }), step({ type: 'click', elementId: 'ax-2' }), done], { level: 'safe', windows: [pay], replies: [ALWAYS] });
    await s.run();
    expect(s.asked.map((q) => q.question)).toEqual(['May Chute click and type in Notes?']);
    expect(s.orchestrator.rules.list()[0]).toMatchObject({ target: 'Notes', ability: 'act', answer: 'yes' });
    expect(s.told()).toContain('At “Safe” Chute never pays.');
  });
});

describe('God mode', () => {
  const command = step({ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'dir', pressEnter: true });
  it('asks nothing, and the user\'s own "never" still counts', async () => {
    const s = await start([command, step(open('Work', 'a.txt')), step(open('Tax', 'a.txt')), done], { level: 'safe', windows: [terminal()], rules: [{ kind: 'file', target: at('Tax'), answer: 'never' }] });
    s.permissions.startGod();
    await s.run();
    expect(s.asked).toEqual([]);
    expect([s.desktop.find('Text Area')!.value, s.opened]).toEqual(['dir', [path.join('Work', 'a.txt')]]);
  });
  it('is not for automations and other programs', async () => {
    for (const origin of [{ kind: 'automation', automationId: 'a', name: 'Every day', sendTo: () => [] }, { kind: 'program', name: 'Other' }]) {
      const s = await start([step(open('Work', 'a.txt')), done], { level: 'safe' });
      s.permissions.startGod();
      await s.run({ origin });
      expect(s.opened, origin.kind).toEqual([]);
    }
    const s = await start([done], { level: 'safe', windows: [terminal()] });
    s.permissions.startGod();
    await expect(s.orchestrator.performExternal({ type: 'type', text: 'dir', pressEnter: true })).rejects.toThrow(/Not allowed|did not approve/);
  });
  it('ends in the middle of a task, and the next step is asked about', async () => {
    const s = await start([step(open('Work', 'a.txt')), (() => (s.permissions.endGod(), step(open('Tax', 'a.txt')))) as never, done], { replies: [NEVER] });
    s.permissions.startGod();
    await s.run();
    expect([s.asked.length, s.opened]).toEqual([1, [path.join('Work', 'a.txt')]]);
  });
  it('ends after an hour, when the computer locks and by hand', async () => {
    const s = await start([done]);
    const heard: unknown[] = [];
    s.permissions.onGod = (g) => heard.push(g);
    vi.useFakeTimers();
    s.permissions.startGod();
    vi.advanceTimersByTime(3_599_000);
    expect(s.permissions.god).not.toBeNull();
    vi.advanceTimersByTime(2000);
    expect(s.permissions.god).toBeNull();
    s.permissions.startGod();
    s.permissions.locked();
    expect(s.permissions.god).toBeNull();
    s.permissions.startGod(true);
    s.permissions.locked();
    vi.advanceTimersByTime(90_000_000);
    expect(s.permissions.god).toEqual({ until: null });
    s.permissions.setLevel('safe');
    expect(s.permissions.god).toBeNull();
    expect(heard.filter((g) => g === null)).toHaveLength(3);
  });
  it('is never saved, and cannot be a setting', async () => {
    const s = await start([done]);
    s.permissions.startGod();
    expect(JSON.stringify(s.store.getSettings())).not.toContain('god');
    expect(() => s.permissions.setLevel('god' as never)).toThrow();
    s.store.updateSettings({ level: 'god' as never });
    expect(s.store.getSettings().level).toBe('sensible');
  });
});

it('other programs get the same limits, and see no more in God mode', async () => {
  const bank: SimWindow = { app: 'Bitwarden', title: 'My secrets', controls: [{ id: 'ax-0', role: 'Edit', name: 'Secret', x: 1, y: 1 }] };
  const s = await start([done], { windows: [bank] });
  s.permissions.startGod(true);
  expect(JSON.stringify(await s.orchestrator.seenByPrograms())).not.toContain('Secret');
});

it('carries the two old switches over', async () => {
  const s = await start([done]);
  const old = (patch: object) => {
    s.store.setSettingValue('app_settings', { ...s.store.getSettings(), level: undefined, ...patch });
    return s.store.getSettings();
  };
  expect(old({ confirmRisky: false, guardrailsEnabled: true }).level).toBe('permissive');
  expect(old({ confirmRisky: true, guardrailsEnabled: false }).level).toBe('sensible');
  expect(old({ level: 'nonsense' }).level).toBe('sensible');
  expect(old({ confirmRisky: true })).not.toHaveProperty('confirmRisky');
});
