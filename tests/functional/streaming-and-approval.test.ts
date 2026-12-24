// @vitest-environment node
/** Acting while the model is still answering, asking before risky steps, undo and shortcuts. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { PlanStream } from '../../src/main/ai/planStream';
import { resetWireMemory } from '../../src/main/ai/wire';
import { assessRisk, riskOfLabel } from '../../src/main/engine/approvals';
import { APPROVE, CANCEL, EDIT_PREFIX, readApproval } from '../../src/shared/approval';
import { describeAction } from '../../src/shared/describe';
import { A11ySnapshot, AgentQuestion, SessionStreamEvent } from '../../src/shared/types';
import { SimDesktop, SimWindow, startSim, streamed } from './simDesktop';

const run = (prompt: string) => ({ prompt, mode: 'hybrid' as const, dryRun: false });
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => resetWireMemory());

const mail = (sent: string[]): SimWindow => ({
  app: 'Mail',
  title: 'New message',
  controls: [
    { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
    { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: (d) => void sent.push(d.find('Message')?.value ?? '') },
    { id: 'ax-2', role: 'Button', name: 'Clear', x: 20, y: 60, onClick: (d) => void (d.find('Message')!.value = '') },
  ],
});
const compose = (text: string) => ({
  summary: 'Replying',
  done: true,
  actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text }, { type: 'click', elementId: 'ax-1', label: 'Send' }],
});

/** Answers every question Chute asks with the next reply. */
function answering(replies: string[]) {
  const asked: AgentQuestion[] = [];
  const events: SessionStreamEvent[] = [];
  let answer: (id: string, text: string) => void = () => {};
  return {
    asked,
    events,
    bind: (fn: typeof answer) => (answer = fn),
    hooks: {
      onSessionEvent: (e: SessionStreamEvent) => {
        events.push(e);
        const q = e.pendingQuestion;
        if (!q) return;
        asked.push(q);
        const reply = replies.shift();
        if (reply !== undefined) setTimeout(() => answer(q.id, reply), 5);
      },
    },
  };
}

describe('Reading a plan while it is being written', () => {
  const plan = {
    summary: 'Say "hi" to {everyone} [now]',
    actions: [
      { type: 'click', elementId: 'ax-1', label: 'A "quoted" } name' },
      { type: 'mcp_call', serverId: 's', toolName: 't', arguments: { actions: [{ type: 'click' }], deep: { x: [1, { y: 2 }] } } },
      { type: 'type', text: 'line 1\nline 2 \\ "x" }]' },
    ],
    done: false,
  };

  it('finds every action exactly once, however the text is cut into pieces', () => {
    const text = `<think>maybe {"actions":[{"type":"wrong"}]}</think>\`\`\`json\n${JSON.stringify(plan, null, 1)}\n\`\`\``;
    for (const size of [1, 3, 7, 50, 5000]) {
      const s = new PlanStream();
      const found = [];
      for (let i = size; i < text.length + size; i += size) found.push(...s.read(text.slice(0, i)));
      expect(found).toEqual(plan.actions);
      expect(s.summary).toBe(plan.summary);
    }
  });

  it('hands over an action before the rest of the answer exists', () => {
    const s = new PlanStream();
    const text = '{"summary":"x","actions":[{"type":"hotkey","keys":["cmd","l"]},{"type":"ty';
    expect(s.read(text)).toEqual([{ type: 'hotkey', keys: ['cmd', 'l'] }]);
    expect(s.read(text)).toEqual([]);
  });
});

describe('Acting while the model is still answering', () => {
  it('clicks long before the answer is complete, and does nothing twice', async () => {
    const desktop = new SimDesktop([mail([])]);
    const at: number[] = [];
    desktop.beforeAction = () => at.push(performance.now());
    let answered = 0;
    const text = 'A long reply that takes the model a while to write. '.repeat(12);
    const s = await startSim({
      desktop,
      plans: [
        () => {
          const body = { summary: 'Typing', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text }] };
          setTimeout(() => (answered = performance.now()), (JSON.stringify(body).length / 24) * 10);
          return streamed(body, 10);
        },
      ],
    });
    const res = await s.orchestrator.runCommand(run('Write the reply'));
    expect(res.status).toBe('completed');
    expect(desktop.executed.map((a) => a.type)).toEqual(['click', 'type']);
    expect(answered - at[0]).toBeGreaterThan(120);
    expect(desktop.find('Message')?.value).toBe(text);
  });

  it('keeps what was done when the connection breaks, instead of starting over with another model', async () => {
    const desktop = new SimDesktop([mail([])]);
    const broken = () => {
      const enc = new TextEncoder();
      const part = '{"summary":"Typing","actions":[{"type":"click","elementId":"ax-0"},{"type":"type","text":"once"},{"type":"cl';
      return new Response(
        new ReadableStream<Uint8Array>({
          async start(c) {
            c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`));
            await later(30);
            c.error(new Error('socket hang up'));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    };
    const s = await startSim({ desktop, plans: [broken, { summary: 'Done', answer: 'Typed it', done: true, actions: [] }] });
    const res = await s.orchestrator.runCommand(run('Type once'));
    expect(res).toMatchObject({ status: 'completed', answerText: 'Typed it' });
    expect(desktop.find('Message')?.value).toBe('once');
    expect(s.plans()[1].user).toContain('Typing (click, type)');
  });

  it('stops at the first failure and does not carry out what was written after it', async () => {
    const desktop = new SimDesktop([mail([])]);
    const s = await startSim({
      desktop,
      plans: [
        () => streamed({ summary: 'Try', done: true, actions: [{ type: 'click', elementId: 'ax-99' }, { type: 'type', text: 'must not appear' }] }, 5),
        { summary: 'Done', answer: 'ok', done: true, actions: [] },
      ],
    });
    await s.orchestrator.runCommand(run('Type something'));
    expect(desktop.executed).toEqual([]);
    expect(s.plans()[1].user).toContain('FAILED');
  });

  it('stops at once when the user interrupts, and ends as interrupted', async () => {
    const desktop = new SimDesktop([mail([])]);
    const events: SessionStreamEvent[] = [];
    const s = await startSim({
      desktop,
      hooks: { onSessionEvent: (e) => events.push(e) },
      plans: [() => streamed({ summary: 'Go', done: true, actions: Array.from({ length: 30 }, () => ({ type: 'click', elementId: 'ax-0' })) }, 15)],
    });
    desktop.beforeAction = () => {
      if (desktop.executed.length === 1) s.orchestrator.interrupt();
    };
    const res = await s.orchestrator.runCommand(run('Click a lot'));
    const count = desktop.executed.length;
    await later(120);
    expect(res.status).toBe('interrupted');
    expect(desktop.executed.length).toBe(count);
    expect(count).toBeLessThanOrEqual(2);
    expect(events.at(-1)?.status).toBe('interrupted');
  });
});

describe('Asking before something is sent, paid or deleted', () => {
  const screen = (over: Partial<A11ySnapshot> = {}): A11ySnapshot => ({
    platform: 'darwin', windowTitle: '', processName: 'Safari', capturedAt: 0, captureDurationMs: 0,
    nodes: [
      { id: 'a', role: 'Button', name: 'Delete account', bounds: { x: 0, y: 0, width: 100, height: 20 } },
      { id: 'b', role: 'ListItem', name: 'Delete this later', bounds: { x: 0, y: 100, width: 100, height: 20 } },
    ],
    ...over,
  });

  it('recognises the buttons and keys that matter, and leaves the rest alone', () => {
    for (const [label, kind] of [['Send', 'send'], ['Verzenden', 'send'], ['Pay €39,95', 'pay'], ['Nu kopen', 'pay'], ['🗑 Delete', 'delete'], ['Place your order', 'pay'], ['Post', 'publish']]) {
      expect(riskOfLabel(label), label).toBe(kind);
    }
    for (const label of ['Sender', 'Payments', 'Postcode', 'Save', 'Sent', 'Add to basket', 'Delivery options']) expect(riskOfLabel(label), label).toBeUndefined();
    expect(assessRisk({ type: 'click', x: 10, y: 10, elementId: 'a', label: 'Continue' }, screen())?.kind).toBe('delete');
    expect(assessRisk({ type: 'click', x: 10, y: 10, label: 'Continue' }, screen())?.kind).toBe('delete');
    expect(assessRisk({ type: 'click', x: 10, y: 110, elementId: 'b' }, screen())).toBeUndefined();
    expect(assessRisk({ type: 'type', text: 'hi', pressEnter: true }, screen({ processName: 'Slack' }))?.kind).toBe('send');
    expect(assessRisk({ type: 'type', text: 'hi', pressEnter: true }, screen())).toBeUndefined();
    expect(assessRisk({ type: 'hotkey', keys: ['cmd', 'enter'] }, screen())?.kind).toBe('send');
    expect(assessRisk({ type: 'hotkey', keys: ['cmd', 'backspace'] }, screen({ processName: 'Finder' }))?.kind).toBe('delete');
    expect(assessRisk({ type: 'mcp_call', serverId: 's', toolName: 'mail_sendMessage' }, screen())?.kind).toBe('send');
  });

  it('understands a spoken yes or no in English and Dutch', () => {
    expect(readApproval('Yes please.').kind).toBe('approve');
    expect(readApproval('Ja, doe maar').kind).not.toBe('cancel');
    expect(readApproval('Doe maar').kind).toBe('approve');
    expect(readApproval('nee').kind).toBe('cancel');
    expect(readApproval('No, make it friendlier')).toEqual({ kind: 'other', text: 'No, make it friendlier' });
  });

  it('shows the text and sends it only after a yes', async () => {
    const sent: string[] = [];
    const desktop = new SimDesktop([mail(sent)]);
    const a = answering([APPROVE]);
    const s = await startSim({ desktop, plans: [compose('See you Tuesday')], hooks: a.hooks });
    a.bind((id, text) => {
      expect(sent).toEqual([]);
      s.orchestrator.answerQuestion(id, text);
    });
    await s.orchestrator.runCommand(run('Reply'));
    expect(a.asked[0]).toMatchObject({ kind: 'approval', approval: { risk: 'send', draft: 'See you Tuesday', app: 'Mail' } });
    expect(sent).toEqual(['See you Tuesday']);
  });

  it('sends nothing after a no', async () => {
    const sent: string[] = [];
    const desktop = new SimDesktop([mail(sent)]);
    const a = answering([CANCEL]);
    const s = await startSim({ desktop, plans: [compose('Hello')], hooks: a.hooks });
    a.bind((id, text) => s.orchestrator.answerQuestion(id, text));
    const res = await s.orchestrator.runCommand(run('Reply'));
    expect(sent).toEqual([]);
    expect(res.answerText).toMatch(/Cancelled/);
    expect(s.plans()).toHaveLength(1);
  });

  it('sends the edited text, asking once', async () => {
    const sent: string[] = [];
    const desktop = new SimDesktop([mail(sent)]);
    const a = answering([`${EDIT_PREFIX}See you Friday`]);
    const s = await startSim({
      desktop,
      plans: [
        compose('See you Tuesday'),
        (call) => {
          expect(call.user).toContain('See you Friday');
          const next = compose('See you Friday');
          return { ...next, actions: [{ type: 'click', elementId: 'ax-2' }, ...next.actions] };
        },
      ],
      hooks: a.hooks,
    });
    a.bind((id, text) => s.orchestrator.answerQuestion(id, text));
    await s.orchestrator.runCommand(run('Reply'));
    expect(sent).toEqual(['See you Friday']);
    expect(a.asked).toHaveLength(1);
  });

  it('changes a chat message in place, without another model call', async () => {
    const sent: string[] = [];
    const chat: SimWindow = { app: 'Slack', title: 'general', controls: [{ id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, onEnter: (_d, v) => void sent.push(v) }] };
    const a = answering([`${EDIT_PREFIX}Morning all`]);
    const s = await startSim({
      desktop: new SimDesktop([chat]),
      plans: [{ summary: 'Say hi', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'hi', pressEnter: true }] }],
      hooks: a.hooks,
    });
    a.bind((id, text) => s.orchestrator.answerQuestion(id, text));
    await s.orchestrator.runCommand(run('Say hi in Slack'));
    expect(sent).toEqual(['Morning all']);
    expect(s.plans()).toHaveLength(1);
  });

  it('presses the button where it is after the wait, and gives up when it is gone', async () => {
    const sent: string[] = [];
    const desktop = new SimDesktop([mail(sent)]);
    const a = answering([APPROVE]);
    const s = await startSim({ desktop, plans: [compose('Hi')], hooks: a.hooks });
    a.bind((id, text) => {
      desktop.find('Send')!.x = 700;
      desktop.find('Send')!.y = 700;
      s.orchestrator.answerQuestion(id, text);
    });
    await s.orchestrator.runCommand(run('Reply'));
    expect(sent).toEqual(['Hi']);

    const gone = new SimDesktop([mail(sent)]);
    const b = answering([APPROVE]);
    const t = await startSim({ desktop: gone, plans: [compose('Again'), { summary: 'x', answer: 'The button is gone', done: true, actions: [] }], hooks: b.hooks });
    b.bind((id, text) => {
      gone.front.controls = gone.front.controls.filter((c) => c.name !== 'Send');
      t.orchestrator.answerQuestion(id, text);
    });
    expect((await t.orchestrator.runCommand(run('Reply'))).answerText).toBe('The button is gone');
    expect(sent).toEqual(['Hi']);
  });

  it('can be switched off', async () => {
    const sent: string[] = [];
    const a = answering([]);
    const s = await startSim({ desktop: new SimDesktop([mail(sent)]), plans: [compose('Hi')], hooks: a.hooks, settings: { confirmRisky: false } });
    await s.orchestrator.runCommand(run('Reply'));
    expect(a.asked).toEqual([]);
    expect(sent).toEqual(['Hi']);
    expect(s.calls[0].system).toContain('use ask_user');
  });
});

describe('Undo and shortcuts', () => {
  it('puts back an overwritten document, removes a new one and forgets a memory', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-undo-'));
    fs.writeFileSync(path.join(dir, 'plan.md'), 'my own notes');
    const events: SessionStreamEvent[] = [];
    const s = await startSim({
      desktop: new SimDesktop([mail([])]),
      hooks: { documentsDir: dir, onSessionEvent: (e) => events.push(e) },
      plans: [{ summary: 'Save', done: true, actions: [
        { type: 'save_document', filename: 'plan.md', content: 'replaced by Chute' },
        { type: 'save_document', filename: 'new.md', content: 'brand new file' },
        { type: 'remember', content: 'Likes tea' },
      ] }],
    });
    await s.orchestrator.runCommand(run('Save it'));
    expect(events.at(-1)?.undoable).toHaveLength(3);
    expect(await s.orchestrator.undoLastRun()).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(dir, 'plan.md'), 'utf8')).toBe('my own notes');
    expect(fs.existsSync(path.join(dir, 'new.md'))).toBe(false);
    expect(s.store.listMemories()).toEqual([]);
    expect(await s.orchestrator.undoLastRun()).toMatchObject({ ok: false });
    fs.rmSync(dir, { recursive: true });
  });

  it('leaves a document alone when it was edited after Chute saved it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-undo-'));
    const s = await startSim({
      desktop: new SimDesktop([mail([])]),
      hooks: { documentsDir: dir },
      plans: [{ summary: 'Save', done: true, actions: [{ type: 'save_document', filename: 'a.md', content: 'from Chute' }] }],
    });
    await s.orchestrator.runCommand(run('Save it'));
    fs.writeFileSync(path.join(dir, 'a.md'), 'edited by me');
    expect((await s.orchestrator.undoLastRun()).ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, 'a.md'), 'utf8')).toBe('edited by me');
    fs.rmSync(dir, { recursive: true });
  });

  it('offers to undo typing only while nothing followed it', async () => {
    const events: SessionStreamEvent[] = [];
    const type = { type: 'type', text: 'hello' };
    const s = await startSim({
      desktop: new SimDesktop([mail([])]),
      hooks: { onSessionEvent: (e) => events.push(e) },
      plans: [
        { summary: 'a', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, type] },
        { summary: 'b', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, type, { type: 'click', elementId: 'ax-2' }] },
      ],
    });
    await s.orchestrator.runCommand(run('Type hello'));
    expect(events.at(-1)?.undoable).toEqual(['Undo typing in Mail']);
    await s.orchestrator.runCommand(run('Type hello and clear'));
    expect(events.at(-1)?.undoable).toEqual([]);
  });

  it('repeats a shortcut with the steps that worked before', async () => {
    const s = await startSim({ desktop: new SimDesktop([mail([])]), plans: [{ summary: 'ok', answer: 'ok', done: true, actions: [] }] });
    const [saved] = s.store.saveShortcut({ name: 'Weekly report', prompt: 'Make the weekly report', steps: ['Open matomo.org', 'Click “Export”'] });
    s.store.saveShortcut({ name: 'weekly REPORT', prompt: 'Make the weekly report', steps: saved.steps });
    expect(s.store.listShortcuts()).toHaveLength(1);
    const id = s.store.listShortcuts()[0].id;
    await s.orchestrator.runCommand({ ...run('Make the weekly report'), shortcutId: id });
    expect(s.calls[0].user).toContain('2. Click “Export”');
    expect(s.store.listShortcuts()[0].runs).toBe(1);
  });

  it('describes steps the way a person would', () => {
    expect(describeAction({ type: 'click', x: 1, y: 1, label: 'Save' })).toBe('Click “Save”');
    expect(describeAction({ type: 'open_url', url: 'https://www.example.com/a?b=c' })).toBe('Open example.com');
    expect(describeAction({ type: 'mcp_call', serverId: 'x', toolName: 'create_issue' })).toBe('Use create issue');
  });
});
