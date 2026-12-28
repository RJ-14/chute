// @vitest-environment node
/** A task by somebody other than the owner: what it knows, what it may do, and who has to say yes. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetWireMemory } from '../../src/main/ai/wire';
import { Learner } from '../../src/main/engine/learner';
import { APPROVE, NEVER, THIS_TASK } from '../../src/shared/approval';
import { OWNER, UNKNOWN } from '../../src/shared/people';
import { PermissionInput, SavedLevel } from '../../src/shared/permissions';
import { AgentQuestion } from '../../src/shared/types';
import { startAutomations } from './automationSim';
import { loginPage, signInSim } from './signInSim';
import { SimDesktop, SimWindow, startSim } from './simDesktop';

let dir: string;
beforeEach(() => {
  resetWireMemory();
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'chute-guest-')));
  for (const d of ['Chute', 'Work', 'Tax']) fs.mkdirSync(path.join(dir, d));
  for (const d of ['Work', 'Tax']) fs.writeFileSync(path.join(dir, d, 'a.txt'), d);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const at = (...p: string[]) => path.join(dir, ...p);
const done = { summary: 'Done', answer: 'ok', done: true, actions: [] };
const step = (...actions: object[]) => ({ summary: 'Busy', done: false, actions });
const open = { type: 'open_file', path: '' };
const notes = (): SimWindow => ({ app: 'Notes', title: 'Shopping', controls: [{ id: 'ax-0', role: 'Edit', name: 'Note', x: 100, y: 100 }, { id: 'ax-1', role: 'Button', name: 'Delete', x: 100, y: 300 }] });
const mail = (sent: string[]): SimWindow => ({
  app: 'Mail', title: 'New message',
  controls: [
    { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
    { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: (d) => void sent.push(d.find('Message')?.value ?? '') },
    { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: 'noor@x.nl' },
  ],
});
const send = { summary: 'Reply', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'Hi' }, { type: 'click', elementId: 'ax-1' }] };

async function start(plans: Parameters<typeof startSim>[0]['plans'], o: { level?: SavedLevel; rules?: PermissionInput[]; replies?: Array<string | { say: string; who?: string }>; windows?: SimWindow[] } = {}) {
  const asked: AgentQuestion[] = [];
  const opened: string[] = [];
  const took: boolean[] = [];
  const replies = [...(o.replies ?? [])];
  const desktop = new SimDesktop(o.windows ?? [notes()]);
  let learner!: Learner;
  const s = await startSim({
    desktop, plans, settings: { level: o.level ?? 'permissive' },
    hooks: {
      documentsDir: at('Chute'),
      openFile: async (f: string) => void opened.push(path.relative(dir, f)),
      learner: { recall: (p, by) => learner.recall(p, by), finished: (run) => void learner.finished(run) },
      onSessionEvent: (e) => {
        if (!e.pendingQuestion) return;
        const { id } = e.pendingQuestion;
        asked.push(e.pendingQuestion);
        const answer = () => {
          const r = replies.shift();
          if (r === undefined) return;
          if (typeof r === 'string') s.orchestrator.answerQuestion(id, r);
          else if (!took[took.push(s.orchestrator.answerQuestion(id, r.say, { who: r.who })) - 1]) setTimeout(answer, 5);
        };
        setTimeout(answer, 5);
      },
    },
  });
  learner = new Learner(s.store, async () => null);
  const { orchestrator } = s;
  for (const r of o.rules ?? []) orchestrator.rules.permissions.save(r);
  const anna = orchestrator.people.save({ name: 'Anna' }).at(-1)!.id;
  const run = (who?: string, more = {}) => orchestrator.runCommand({ prompt: 'Do it', mode: 'hybrid', dryRun: false, who, ...more });
  return { ...s, desktop, asked, opened, took, anna, run, learner, told: () => s.calls.map((c) => c.user).join('\n') };
}
const file = () => ({ ...open, path: at('Work', 'a.txt') });

describe('memories', () => {
  it('own and shared for Anna, only shared for a voice nobody knows', async () => {
    const s = await start([done]);
    s.store.addMemory('The owner likes tea');
    s.store.addMemory('Anna has a dog', 'fact', undefined, s.anna);
    s.store.shareMemory(s.store.addMemory('The lamp is upstairs').id, true);
    for (const [who, sees, not] of [[s.anna, ['dog', 'lamp'], ['tea']], [UNKNOWN, ['lamp'], ['dog', 'tea']], [undefined, ['tea', 'lamp'], ['dog']], [OWNER, ['tea', 'lamp'], ['dog']]] as const) {
      s.calls.length = 0;
      await s.run(who);
      for (const w of sees) expect(s.told(), String(who)).toContain(w);
      for (const w of not) expect(s.told(), String(who)).not.toContain(w);
    }
  });

  it('are kept for whoever asked, and for nobody when that is not known', async () => {
    const remember = step({ type: 'remember', content: 'Likes jazz' });
    const s = await start([remember, done, remember, done]);
    await s.run(s.anna);
    await s.run(UNKNOWN);
    expect(s.store.listMemories(9, 'all').map((m) => [m.content, m.of])).toEqual([['Likes jazz', s.anna]]);
    expect(s.told()).toContain('does not know whose voice this is');
  });

  it('that everybody had already do not go when Anna takes her task back', async () => {
    const s = await start([step({ type: 'remember', content: 'The lamp is upstairs' }), done]);
    s.store.shareMemory(s.store.addMemory('The lamp is upstairs').id, true);
    await s.run(s.anna);
    await s.orchestrator.undoLastRun();
    expect(s.store.listMemories(9, 'all')).toHaveLength(1);
  });

  it('what was said before, and learned steps, stay with who they are from', async () => {
    const s = await start([done]);
    await s.run(OWNER, { prompt: 'Plan the surprise party' });
    s.store.setSettingValue('learned', [{ id: '1', goal: 'Water the garden', steps: ['Open the secret app'], sessionId: 'x', runs: 1, misses: 0, firstMs: 1, lastMs: 1, createdAt: 1, lastUsedAt: 1 }]);
    s.calls.length = 0;
    await s.run(s.anna, { prompt: 'Water the garden' });
    expect(s.told()).not.toMatch(/surprise|secret app/);
    await s.run(OWNER, { prompt: 'Water the garden' });
    expect(s.told()).toMatch(/surprise/);
    expect(s.told()).toMatch(/secret app/);
    // The name is in the list of what Chute did, for whoever is not the owner.
    expect(s.store.listSessions().map((x) => x.askedBy).sort()).toEqual(['Anna', undefined, undefined]);
  });

  it('steps learned from her task are hers', async () => {
    const s = await start([done]);
    const run = { prompt: 'Open the door', sessionId: 's', end: 'worked' as const, answer: 'ok', ms: 9, done: [{ text: 'a', ok: true }, { text: 'b', ok: true }] };
    await s.learner.finished({ ...run, by: s.anna });
    await s.learner.finished({ ...run, by: UNKNOWN });
    expect(s.learner.list().map((t) => t.by)).toEqual([s.anna]);
    expect(s.learner.recall('Open the door')).toBeUndefined();
    expect(s.learner.recall('Open the door', s.anna)?.same).toBe(true);
    await s.learner.finished(run);
    expect(s.learner.list()).toHaveLength(2);
  });
});

describe('permissions', () => {
  it('Permissive and God mode are the owner’s', async () => {
    const s = await start([step(file()), done], { replies: [THIS_TASK] });
    s.orchestrator.rules.permissions.startGod();
    await s.run();
    expect([s.asked.length, s.opened.length]).toEqual([0, 1]);
    s.orchestrator.rules.permissions.endGod();
    const t = await start([step(file()), done], { replies: [THIS_TASK] });
    t.orchestrator.rules.permissions.startGod();
    await t.run(t.anna);
    expect(t.asked[0]).toMatchObject({ question: 'May Chute open files in Work?', suggestions: [THIS_TASK, NEVER], leave: true, by: t.anna });
    expect(t.asked[0].context).toContain('Anna asked for this.');
    expect(t.opened).toHaveLength(1);
    t.orchestrator.rules.permissions.endGod();
  });

  it('"always" does not count for Anna, and "never" and "may only open" do', async () => {
    const s = await start([step(file()), done, step(file()), done], { replies: [THIS_TASK], rules: [{ kind: 'file', target: at('Work'), answer: 'yes' }] });
    await s.run();
    expect(s.asked).toHaveLength(0);
    await s.run(s.anna);
    expect(s.asked).toHaveLength(1);

    const never = await start([step(file()), done], { rules: [{ kind: 'file', target: at('Work'), answer: 'never' }] });
    await never.run(never.anna);
    expect([never.asked.length, never.opened.length]).toEqual([0, 0]);

    const { rules, people } = never.orchestrator;
    rules.permissions.save({ kind: 'file', target: at('Work'), answer: 'read' });
    rules.permissions.guest = () => true;
    const says = (change: boolean) => rules.permissions.decide({ kind: 'file', path: at('Work', 'a.txt'), change }).says;
    expect([says(false), says(true), people.list().length]).toEqual(['once', 'never', 2]);
  });

  it.each([['safe', 'never', 'ask', 'never'], ['sensible', 'once', 'once', 'once'], ['leash', 'once', 'ask', 'ask'], ['permissive', 'once', 'ask', 'ask']] as const)('at %s: opening %s, changing %s, a tool %s', async (level, opening, change, tool) => {
    const s = await start([done], { level });
    const p = s.orchestrator.rules.permissions;
    p.guest = () => true;
    // Changing is never allowed where opening is not.
    expect(p.decide({ kind: 'file', path: at('Work'), change: false }).says).toBe(opening);
    expect(p.decide({ kind: 'file', path: at('Work'), change: true }).says).toBe(level === 'safe' ? 'never' : change);
    expect(p.decide({ kind: 'feature', id: 'tool:x' }).says).toBe(tool);
  });

  it('an app or a recipient the owner allowed is asked about, and her answers teach nothing', async () => {
    const sent: string[] = [];
    const s = await start([send], { windows: [mail(sent)], replies: [APPROVE, APPROVE, APPROVE, APPROVE] });
    s.orchestrator.rules.save({ target: 'Mail', ability: 'send', answer: 'yes', recipient: 'noor@x.nl' });
    await s.run();
    expect([s.asked.length, sent.length]).toEqual([0, 1]);
    for (let i = 0; i < 4; i++) expect((await s.run(s.anna)).suggestion).toBeUndefined();
    expect([s.asked.length, sent.length]).toEqual([4, 5]);
    expect(s.store.getSettingValue('ruleCases', {})).toEqual({});
  });

  it('a yes counts on the screen, not when it is said', async () => {
    const sent: string[] = [];
    const s = await start([send], { windows: [mail(sent)], level: 'sensible' });
    const go = async (who: string | undefined, says: Array<string | undefined>) => {
      sent.length = s.took.length = 0;
      const t = await start([send], { windows: [mail(sent)], level: 'sensible', replies: [...says.map((w) => ({ say: 'yes', who: w === 'anna' ? s.anna : w })), APPROVE] });
      await t.run(who === 'anna' ? t.anna : who);
      return [t.took, sent.length];
    };
    expect(await go('anna', [OWNER, undefined, UNKNOWN])).toEqual([[false, false, false], 1]);
    expect(await go(undefined, [UNKNOWN, 'x', OWNER])).toEqual([[false, false, true], 1]);
    // Without recognition, as before.
    expect(await go(undefined, [undefined])).toEqual([[true], 1]);
  });
});

describe('during a task', () => {
  const wait = async (s: { store: unknown }, until: () => boolean) => {
    for (let i = 0; i < 200 && !until(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(until()).toBe(true);
    return s;
  };

  it('nobody else steers or replaces what the owner started, and everybody can stop it', async () => {
    const s = await start([step({ type: 'ask_user', question: 'Which one?', kind: 'input' }), done]);
    const { orchestrator: o } = s;
    const running = s.run();
    await wait(s, () => s.asked.length === 1);
    expect([o.queueSteering('Mail it to me', false, s.anna), o.queueSteering('Mail it to me', false, UNKNOWN)]).toEqual([false, false]);
    expect((await s.run(s.anna)).summary).toContain('Chute is working on a task');
    expect(o.answerQuestion(s.asked[0].id, 'The blue one', { who: s.anna })).toBe(false);
    expect(o.queueSteering('The red one', false, OWNER)).toBe(true);
    o.interrupt();
    expect((await running).status).toBe('interrupted');
    expect((await s.run(s.anna)).status).toBe('completed');
  });

  it('she steers and answers her own, and the owner may too', async () => {
    const s = await start([step({ type: 'ask_user', question: 'Which one?', kind: 'input' }), done]);
    const running = s.run(s.anna);
    await wait(s, () => s.asked.length === 1);
    expect(s.asked[0]).toMatchObject({ by: s.anna });
    expect(s.asked[0].leave).toBeUndefined();
    expect([s.orchestrator.queueSteering('Hurry', false, s.anna), s.orchestrator.queueSteering('Hurry', false, OWNER), s.orchestrator.queueSteering('Hurry', false, UNKNOWN)]).toEqual([true, true, false]);
    expect(s.orchestrator.answerQuestion(s.asked[0].id, 'Blue', { who: UNKNOWN })).toBe(false);
    expect(s.orchestrator.answerQuestion(s.asked[0].id, 'Blue', { who: s.anna })).toBe(true);
    expect((await running).status).toBe('completed');
  });

  it('somebody who is removed becomes nobody, not the owner', async () => {
    const s = await start([step({ type: 'ask_user', question: 'Sure?', kind: 'input' }, { type: 'remember', content: 'x' }), step({ type: 'remember', content: 'Likes jazz' }, file()), done], { replies: [] });
    const running = s.run(s.anna);
    await wait(s, () => s.asked.length === 1);
    s.orchestrator.people.remove(s.anna);
    s.orchestrator.answerQuestion(s.asked[0].id, 'Go on');
    await wait(s, () => s.calls.length >= 3);
    s.orchestrator.interrupt();
    await running;
    expect(s.store.listMemories(9, 'all')).toEqual([]);
  });

  it('once it is over, the owner is as free as before', async () => {
    const s = await start([done]);
    await s.run(s.anna);
    expect(s.orchestrator.rules.permissions.level()).toBe('permissive');
    s.orchestrator.people.choose(s.anna);
    await s.run();
    expect(s.store.listSessions()[0].askedBy).toBe('Anna');
  });
});

describe('logins and automations', () => {
  it('a login that is always allowed here still takes a yes, each time', async () => {
    let answers = 0;
    const sim = await signInSim({ window: loginPage(), answers: { allow: async () => (answers++, 'always') } });
    try {
      const anna = sim.orchestrator.people.save({ name: 'Anna' }).at(-1)!.id;
      expect((await sim.run('Sign in', { who: anna })).status).toBe('completed');
      expect(sim.asked).toEqual([{ step: 'allow', place: 'example.com', as: 'ada@example.com', once: true }]);
      // Nothing was kept from that "always".
      const [login] = (await sim.page({ do: 'list' })) as Array<{ sites?: Array<{ host: string; always?: boolean }> }>;
      expect(JSON.stringify(login)).not.toContain('"always":true');
      expect(sim.desktop.typedSecrets).toHaveLength(2);
      expect(answers).toBe(1);
    } finally {
      sim.done();
    }
  });

  it('an automation waits for the owner, also one that only reminds', async () => {
    const plan = { summary: 'Later', done: true, actions: [{ type: 'automate', when: { in: 10 }, steps: [{ do: 'remind', text: 'Tea' }] }] };
    const s = await startAutomations({ plans: [plan] });
    const anna = s.orchestrator.people.save({ name: 'Anna' }).at(-1)!.id;
    await s.orchestrator.runCommand({ prompt: 'Remind me of tea in 10 minutes', dryRun: false, who: anna });
    expect(s.service.state()).toMatchObject({ automations: [], proposals: [{ askedBy: 'Anna' }] });
  });
});
