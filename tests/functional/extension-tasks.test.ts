// @vitest-environment node
/** A task from a device that an extension connected: it is the owner, but not at the computer. */
import { describe, expect, it } from 'vitest';
import { CommandOrigin } from '../../src/shared/ipc';
import { startAutomations } from './automationSim';
import { DONE, loginPage, SIGN_IN, signInSim } from './signInSim';
import { SimDesktop, SimWindow } from './simDesktop';

const TABLET: CommandOrigin = { kind: 'extension', id: 'sample', device: 'Tablet' };
const done = { summary: 'Done', answer: 'ok', done: true, actions: [] };
const step = (...actions: object[]) => ({ summary: 'Busy', done: false, actions });
const send = { summary: 'Reply', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'Hi' }, { type: 'click', elementId: 'ax-1' }] };
const mail = (sent: string[]): SimWindow => ({
  app: 'Mail', title: 'New message',
  controls: [
    { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
    { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: (d: SimDesktop) => void sent.push(d.find('Message')?.value ?? '') },
    { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: 'noor@x.nl' },
  ],
});
const run = (s: Awaited<ReturnType<typeof startAutomations>>, more = {}) => s.orchestrator.runCommand({ prompt: 'Do it', mode: 'hybrid', dryRun: false, origin: TABLET, ...more });

describe('a task from an extension', () => {
  it('asks before sending, at the level the user chose, and also in God mode', async () => {
    const sent: string[] = [];
    const s = await startAutomations({ windows: [mail(sent)], plans: [send], settings: { level: 'sensible' }, replies: ['no'] });
    s.orchestrator.rules.permissions.startGod(true);
    await run(s);
    expect(s.asked.map((q) => q.kind)).toEqual(['approval']);
    expect(sent).toEqual([]);
  });

  it('knows what the owner told Chute, also when somebody else was chosen at the computer', async () => {
    const s = await startAutomations();
    s.store.addMemory('The owner likes tea');
    const anna = s.orchestrator.people.save({ name: 'Anna' }).at(-1)!.id;
    s.orchestrator.people.choose(anna);
    await run(s);
    expect(s.calls.map((c) => c.user).join('\n')).toContain('The owner likes tea');
  });

  it('remembers for the owner', async () => {
    const s = await startAutomations({ plans: [step({ type: 'remember', content: 'Tea at four' }), done] });
    await run(s);
    expect(s.store.listMemories(10, 'owner').map((m) => m.content)).toContain('Tea at four');
  });

  it('stands in the history with the name of the device', async () => {
    const s = await startAutomations();
    await run(s);
    expect(s.store.listSessions(5)[0].askedBy).toBe('Tablet');
  });

  it('does not stop an automation', async () => {
    let more: (() => void) | undefined;
    const s = await startAutomations({ plans: [() => (new Promise<void>((r) => (more = r)).then(() => new Response('{}')))] });
    const automation = s.orchestrator.runCommand({ prompt: 'Tidy', mode: 'hybrid', dryRun: false, origin: { kind: 'automation', automationId: 'a', name: 'Tidy', trigger: 'time', sendTo: () => [] } });
    const res = await run(s);
    expect(res.status).toBe('error');
    expect(s.orchestrator.automating).toBe(true);
    s.orchestrator.interrupt();
    more?.();
    await automation;
  });

  it('shows an automation to the user, as the user asking and not another program', async () => {
    const s = await startAutomations({ plans: [step({ type: 'automate', when: { in: 5 }, steps: [{ do: 'remind', text: 'Tea' }] }), done] });
    await run(s);
    const all = [...s.state.proposals.map((p) => p.fromProgram), ...s.state.automations.map(() => undefined)];
    expect(all).toEqual([undefined]);
  });

  it('may switch the computer off, with the usual time to stop it', async () => {
    const s = await startAutomations({ plans: [step({ type: 'power', what: 'shutdown' }), done] });
    const going = run(s);
    await expect.poll(() => s.state.cards.length).toBe(1);
    s.orchestrator.interrupt();
    await going;
    expect(s.world.system).toEqual([]);
  });

  it.each(['sign_in', 'sign_up'])('never does %s: that is for whoever sits at the computer', async (type) => {
    const s = await signInSim({ window: loginPage(), plans: [{ ...SIGN_IN, actions: [{ type }] }, DONE], logins: [] });
    await s.orchestrator.runCommand({ prompt: 'Sign in', mode: 'hybrid', dryRun: false, origin: TABLET });
    expect(s.calls.map((c) => c.user).join('\n')).toContain('Answer this at the computer. Chute does not sign in for another device.');
    expect(s.asked).toEqual([]);
  });
});
