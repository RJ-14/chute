// @vitest-environment node
/** The user's rules, seen from outside: what reaches the model, what happens on the desktop, what other programs may do. */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetWireMemory } from '../../src/main/ai/wire';
import { ChuteMcpServer } from '../../src/main/mcp/mcpServer';
import { APPROVE, CANCEL, EDIT_PREFIX } from '../../src/shared/approval';
import { AppRule } from '../../src/shared/rules';
import { AgentQuestion, SessionStreamEvent } from '../../src/shared/types';
import { SimDesktop, SimWindow, startSim } from './simDesktop';

const run = (prompt: string) => ({ prompt, mode: 'hybrid' as const, dryRun: false });
const done = (answer = 'ok') => ({ summary: 'Done', answer, done: true, actions: [] });
beforeEach(() => resetWireMemory());

const bank = (): SimWindow => ({
  app: 'Bank', title: 'Account NL91 1234', url: 'https://secret.example/overview',
  controls: [{ id: 'ax-0', role: 'Button', name: 'Secret savings', x: 100, y: 100 }],
});
const notes = (): SimWindow => ({
  app: 'Notes', title: 'Shopping', controls: [{ id: 'ax-0', role: 'Edit', name: 'Note', x: 100, y: 100 }, { id: 'ax-1', role: 'Button', name: 'Next', x: 100, y: 300 }],
});
const mail = (sent: string[], to = 'noor@x.nl'): SimWindow => ({
  app: 'Mail', title: 'New message',
  controls: [
    { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
    { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: (d) => void sent.push(d.find('Message')?.value ?? '') },
    { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: to },
  ],
});
const send = { summary: 'Reply', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'Hi' }, { type: 'click', elementId: 'ax-1' }] };

async function start(windows: SimWindow[], plans: Parameters<typeof startSim>[0]['plans'], rules: Partial<AppRule>[] = [], replies: string[] = []) {
  const asked: AgentQuestion[] = [];
  const events: SessionStreamEvent[] = [];
  const desktop = new SimDesktop(windows);
  const s = await startSim({
    desktop, plans,
    hooks: {
      onSessionEvent: (e) => {
        events.push(e);
        if (!e.pendingQuestion) return;
        asked.push(e.pendingQuestion);
        const id = e.pendingQuestion.id;
        const reply = replies.shift();
        if (reply !== undefined) setTimeout(() => s.orchestrator.answerQuestion(id, reply), 5);
      },
    },
  });
  for (const r of rules) s.orchestrator.rules.save({ target: 'Bank', ability: 'look', answer: 'never', ...r });
  return { ...s, desktop, asked, events };
}

describe('an app Chute may not look at', () => {
  it('reaches the model by name only, without a picture', async () => {
    const s = await start([bank(), notes()], [done('I cannot see that')], [{}]);
    await s.orchestrator.runCommand(run('How much do I have?'));
    const seen = s.calls.map((c) => c.user).join('\n');
    expect(seen).not.toMatch(/Secret|1234|secret\.example/);
    expect(seen).toContain('Bank');
    expect(s.calls.every((c) => !c.hasImage)).toBe(true);
  });

  it('stays hidden in the mode that only sends pictures', async () => {
    const s = await start([bank()], [done()], [{ target: 'secret.example' }]);
    s.desktop.front.app = 'Safari';
    await s.orchestrator.runCommand({ ...run('Look'), mode: 'live-stream' });
    expect(s.calls.every((c) => !c.hasImage)).toBe(true);
  });

  it('is not clicked or typed in, and another app still is', async () => {
    const s = await start(
      [bank(), notes()],
      [
        { summary: 'Click', done: false, actions: [{ type: 'click', x: 110, y: 110, label: 'Continue' }, { type: 'type', text: 'x' }] },
        { summary: 'Other app', done: true, actions: [{ type: 'focus_window', appName: 'Notes' }, { type: 'click', x: 110, y: 110 }, { type: 'type', text: 'milk' }] },
      ],
      [{}],
    );
    await s.orchestrator.runCommand(run('Do it'));
    expect(s.desktop.executed.map((a) => a.type)).toEqual(['focus_window', 'click', 'type']);
    expect(s.desktop.find('Note')?.value).toBe('milk');
    expect(s.plans()[1].user).toContain('In Bank it never looks.');
  });

  it('is not clicked when it lies beside the app in front', async () => {
    const s = await start([notes(), bank()], [{ summary: 'Click', done: true, actions: [{ type: 'click', x: 2000, y: 100, label: 'Something' }] }], [{}]);
    const inspect = s.desktop.inspectA11yTree.bind(s.desktop);
    s.desktop.inspectA11yTree = async () => {
      const snap = await inspect();
      return { ...snap, openWindows: [{ title: 'Shopping', processName: 'Notes', bounds: snap.windowBounds }, { title: 'x', processName: 'Bank', bounds: { x: 1900, y: 0, width: 500, height: 500 } }] };
    };
    await s.orchestrator.runCommand(run('Click there'));
    expect(s.desktop.executed).toEqual([]);
  });
});

describe('rules for doing', () => {
  it('asks once per task before clicking somewhere', async () => {
    const s = await start([notes()], [{ summary: 'Click', done: true, actions: [{ type: 'click', elementId: 'ax-1' }, { type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'a' }] }], [{ target: 'Notes', ability: 'act', answer: 'ask' }], [APPROVE]);
    await s.orchestrator.runCommand(run('Go'));
    expect(s.asked.map((q) => q.question)).toEqual(['May Chute click and type in Notes?']);
    expect(s.desktop.find('Note')?.value).toBe('a');
  });

  it('learns to stop asking for one person, and still asks for another', async () => {
    const sent: string[] = [];
    const s = await start([mail(sent)], [send], [], [APPROVE, APPROVE, APPROVE, APPROVE]);
    for (let i = 0; i < 2; i++) expect((await s.orchestrator.runCommand(run('Reply'))).suggestion).toBeUndefined();
    const third = await s.orchestrator.runCommand(run('Reply'));
    expect(third.suggestion?.text).toContain('noor@x.nl in Mail');
    s.orchestrator.rules.answerSuggestion(third.suggestion!.id, true);
    await s.orchestrator.runCommand(run('Reply'));
    expect(s.asked).toHaveLength(3);
    expect(sent).toHaveLength(4);
    s.desktop.find('To')!.value = 'ted@x.nl';
    await s.orchestrator.runCommand(run('Reply'));
    expect(s.asked).toHaveLength(4);
  });

  it('looks again who gets it when the step itself changed that', async () => {
    const chat = (): SimWindow => ({
      app: 'WhatsApp', title: 'Noor',
      controls: [
        { id: 'ax-0', role: 'ListItem', name: 'Tom', x: 20, y: 20, onClick: (d) => void (d.front.title = 'Tom') },
        { id: 'ax-1', role: 'Edit', name: 'Message', x: 300, y: 100 },
      ],
    });
    const say = (...first: object[]) => ({ summary: 'Say hi', done: true, actions: [...first, { type: 'click', elementId: 'ax-1' }, { type: 'type', text: 'Hi', pressEnter: true }] });
    const rule = { target: 'WhatsApp', ability: 'send' as const, answer: 'yes' as const, recipient: 'Noor' };
    const same = await start([chat()], [say()], [rule], [CANCEL]);
    await same.orchestrator.runCommand(run('Say hi'));
    expect(same.asked).toHaveLength(0);
    const other = await start([chat()], [say({ type: 'click', elementId: 'ax-0' })], [rule], [CANCEL]);
    await other.orchestrator.runCommand(run('Say hi to Tom'));
    expect(other.asked).toHaveLength(1);
  });

  it('also holds in a hidden store app opened halfway a step, which only its title gives away', async () => {
    const s = await start(
      [notes(), { ...bank(), app: 'ApplicationFrameHost', title: 'Bank' }],
      [{ summary: 'Go', done: true, actions: [{ type: 'focus_window', appName: 'ApplicationFrameHost' }, { type: 'type', text: 'x' }] }],
      [{}],
    );
    const { sessionId } = await s.orchestrator.runCommand(run('Type in my bank'));
    expect(s.store.listActionsForSession(sessionId).find((a) => a.type === 'type')?.status).toBe('blocked');
  });

  it('never sends where the rule says never, without asking', async () => {
    const sent: string[] = [];
    const s = await start([mail(sent)], [send, done()], [{ target: 'Mail', ability: 'send' }]);
    await s.orchestrator.runCommand(run('Reply'));
    expect([sent, s.asked]).toEqual([[], []]);
  });
});

describe('a page with money that is on no list', () => {
  const money = (): SimWindow => ({
    app: 'Safari', title: 'Overview', url: 'https://my.smallbank.example',
    controls: [['Available balance', 0], ['€ 1.234,56', 40], ['€ 20,00', 80]].map(([name, y], i) => ({ id: `ax-${i}`, role: 'Text', name: String(name), x: 0, y: Number(y) })),
  });

  it('is shown to the model only after a yes, and a no becomes a rule', async () => {
    const s = await start([money()], [done()], [], ['Don’t look here']);
    await s.orchestrator.runCommand(run('What is here?'));
    expect(s.asked[0]).toMatchObject({ kind: 'choice', suggestions: ['Don’t look here', 'Look this time', 'Always fine here'] });
    expect(s.asked[0].question).toContain('my.smallbank.example');
    expect(s.calls[0].user).not.toContain('1.234');
    expect(s.orchestrator.rules.list()[0]).toMatchObject({ target: 'my.smallbank.example', ability: 'look', answer: 'never' });
    await s.orchestrator.runCommand(run('Again'));
    expect(s.asked).toHaveLength(1);
  });

  it('is looked at once, or always', async () => {
    const s = await start([money()], [done()], [], ['Look this time', 'Always fine here']);
    for (let i = 0; i < 3; i++) await s.orchestrator.runCommand(run('What is here?'));
    expect(s.asked).toHaveLength(2);
    expect(s.calls.every((c) => c.user.includes('1.234'))).toBe(true);
  });

  it('dismissing it stops the task', async () => {
    const s = await start([money()], [done()], [], [CANCEL]);
    expect((await s.orchestrator.runCommand(run('What is here?'))).status).toBe('interrupted');
    expect(s.calls).toEqual([]);
  });
});

describe('other programs, through MCP', () => {
  const call = async (s: Awaited<ReturnType<typeof start>>, name: string, args: Record<string, unknown> = {}) => {
    const server = new ChuteMcpServer(s.store, s.orchestrator.driver, s.orchestrator) as unknown as { executeTool(n: string, a: unknown): Promise<{ content: Array<{ text: string }>; isError?: boolean }> };
    return server.executeTool(name, args);
  };

  it('see nothing of a hidden app', async () => {
    const s = await start([bank()], [done()], [{}]);
    expect((await call(s, 'chute_inspect_ui')).content[0].text).not.toMatch(/Secret|1234|secret\.example/);
  });

  it('need the same yes, and a no is a no', async () => {
    const sent: string[] = [];
    const s = await start([mail(sent)], [done()], [], [APPROVE, CANCEL, `${EDIT_PREFIX}Bye`]);
    const press = { action: { type: 'click', x: 25, y: 25, label: 'Harmless' } };
    await call(s, 'chute_execute_action', press);
    expect(sent).toHaveLength(1);
    await expect(call(s, 'chute_execute_action', press)).rejects.toThrow(/did not approve/);
    await expect(call(s, 'chute_execute_action', press)).rejects.toThrow(/did not approve/);
    expect(sent).toHaveLength(1);
    expect(s.asked).toHaveLength(3);
  });

  it('cannot switch off the preview the user wants', async () => {
    const s = await start([notes()], [{ summary: 'x', done: true, actions: [{ type: 'click', elementId: 'ax-0' }] }]);
    s.store.updateSettings({ dryRun: true });
    await call(s, 'chute_run_command', { prompt: 'Click', dryRun: false });
    expect(s.desktop.executed).toEqual([]);
  });
});
