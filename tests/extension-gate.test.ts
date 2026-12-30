// @vitest-environment node
/** Every rule for a device, without windows and with a clock that is moved by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionGate, GateDeps, TaskEnd } from '../src/main/extensions/gate';
import { PointerStep } from '../src/main/os/driver';
import { ALWAYS, NEVER, THIS_TASK } from '../src/shared/approval';
import { Device, DeviceInput, ExtensionEvent, ExtensionReply, ExtensionRequest } from '../src/shared/extensions';
import { AgentQuestion, ComputerAction, SessionStreamEvent } from '../src/shared/types';

const TABLET: Device = { id: 'tablet-01', name: 'Tablet', addedAt: 1 };
const MAIN = { id: '1', name: 'Main', width: 1000, height: 500 };
const SECOND = { id: '2', name: 'Second', width: 800, height: 600 };

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

function start(more: Partial<GateDeps> = {}) {
  const w = {
    busy: false, preview: false, devices: [TABLET] as Device[], screens: [MAIN, SECOND], kept: new Map<string, string>(),
    pointer: [] as PointerStep[], did: [] as ComputerAction[], called: [] as string[], events: [] as ExtensionEvent[], bar: [] as Array<string | null>,
    /** Whether the extension says that the picture stopped. */
    confirms: false,
    unconfirmed: 0, end: undefined as ((e: TaskEnd) => void) | undefined,
  };
  const called = <T>(name: string, value: T): T => (w.called.push(name), value);
  const deps: GateDeps = {
    links: ['https://shop.example'],
    cancelAsk: () => void called('cancel', 0),
    covered: (_id, x, y) => x > 0.9 && y > 0.9,
    ownKeys: (keys) => keys.join('+') === 'ctrl+shift+m',
    busy: () => w.busy,
    run: (prompt, device) => (called(`run ${prompt} ${device}`, 0), (w.busy = true), new Promise((r) => (w.end = (e) => ((w.busy = false), r(e))))),
    note: (text) => called(`note ${text}`, true),
    stop: () => (called('stop', 0), w.end?.({ status: 'interrupted' })),
    undo: async () => called('undo', { ok: true, message: 'Back' }),
    answer: (id, answer) => called(`answer ${id} ${answer}`, true),
    perform: async (a) => void w.did.push(a),
    pointer: async (s) => void w.pointer.push(s),
    screens: () => w.screens,
    toScreen: (id, x, y) => (id === '1' ? { x: x * 1000, y: y * 500 } : { x: 1000 + x * 800, y: y * 600 }),
    previewOnly: () => w.preview,
    askDevice: async (name) => called(`ask ${name}`, true),
    devices: () => w.devices,
    saveDevices: (list) => void (w.devices = list),
    transcribe: async () => called('transcribe', 'hello'),
    scrub: async (t) => t.replaceAll('planted', '•••'),
    secrets: { keys: () => [...w.kept.keys()], get: (k) => w.kept.get(k), set: async (k, v) => void (v === null ? w.kept.delete(k) : w.kept.set(k, v)) },
    openLink: (url) => void called(`link ${url}`, 0),
    ...more,
  };
  const gate = new ExtensionGate(deps);
  gate.onEvent = (e) => {
    w.events.push(e);
    if ((e.type === 'pause' || e.type === 'closed') && w.confirms) void gate.ask({ do: 'paused' });
  };
  gate.onSession = async (d) => void w.bar.push(d?.name ?? null);
  gate.onUnconfirmed = () => void w.unconfirmed++;
  const ask = (r: ExtensionRequest) => gate.ask(r);
  return Object.assign(w, {
    gate, ask,
    input: (input: DeviceInput) => gate.ask({ do: 'input', input }),
    open: () => ask({ do: 'open', device: TABLET.id }),
    settle: () => vi.advanceTimersByTimeAsync(0),
    ofType: <T extends ExtensionEvent['type']>(type: T) => w.events.filter((e) => e.type === type) as Array<Extract<ExtensionEvent, { type: T }>>,
  });
}
type World = ReturnType<typeof start>;
const no = (r: ExtensionReply) => expect(r.ok).toBe(false);
const yes = (r: ExtensionReply) => expect(r).toMatchObject({ ok: true });
const said = (e: Partial<SessionStreamEvent>): SessionStreamEvent => ({ sessionId: 's', mode: 'hybrid', status: 'acting', timestamp: 1, ...e });
const question = (q: Partial<AgentQuestion>): AgentQuestion => ({ id: 'q', sessionId: 's', question: 'Send this?', kind: 'approval', suggestions: [], createdAt: 1, ...q });
const down: DeviceInput = { type: 'pointer', phase: 'down', x: 0.5, y: 0.5 };
const move = (x: number): DeviceInput => ({ type: 'pointer', phase: 'move', x, y: 0.5 });

describe('requests', () => {
  it.each<[string, unknown]>([
    ['nothing', null], ['an empty one', {}], ['a word', 'stop'], ['a name from every object', { do: 'constructor' }], ['a list', [{ do: 'stop' }]],
    ['an extra field', { do: 'stop', now: true }], ['a wrong type', { do: 'task', prompt: 5 }], ['a missing field', { do: 'task' }],
    ['a task that is too long', { do: 'task', prompt: 'x'.repeat(8001) }], ['an empty task', { do: 'task', prompt: '  ' }],
    ['an unknown input', { do: 'input', input: { type: 'drag' } }], ['input with an extra field', { do: 'input', input: { type: 'text', text: 'a', pressEnter: true } }],
    ['text that is too long', { do: 'input', input: { type: 'text', text: 'x'.repeat(4001) } }], ['too many keys', { do: 'input', input: { type: 'keys', keys: Array(6).fill('a') } }],
    ['a sound that is too large', { do: 'transcribe', audioBase64: 'a'.repeat(14_000_000), mimeType: 'audio/webm' }], ['a sound that is none', { do: 'transcribe', audioBase64: 'aaaa', mimeType: 'text/html' }],
    ['a key that is a path', { do: 'keep', key: '../x', value: 'a' }], ['a value that is too large', { do: 'keep', key: 'a', value: 'x'.repeat(65_537) }],
  ])('refuses %s', async (_name, request) => {
    const s = start();
    await s.open();
    s.called.length = 0;
    no(await s.gate.ask(request));
    await s.settle();
    expect([s.called, s.did, s.pointer, s.kept.size]).toEqual([[], [], [], 0]);
  });

  it('refuses too many in one second, and goes on in the next', async () => {
    const s = start();
    await s.open();
    vi.setSystemTime(2_000_000);
    const all = await Promise.all(Array.from({ length: 125 }, (_, i) => s.input(move(i / 200))));
    expect(all.filter((r) => r.ok)).toHaveLength(120);
    vi.setSystemTime(2_001_001);
    yes(await s.input(move(0.1)));
    const others = await Promise.all(Array.from({ length: 25 }, () => s.ask({ do: 'state' })));
    expect(others.filter((r) => r.ok)).toHaveLength(20);
  });

  it('never throws, and does not tell what went wrong inside', async () => {
    const s = start({ undo: async () => { throw new Error('secret path'); } });
    await s.open();
    expect(await s.ask({ do: 'undo' })).toEqual({ ok: false, error: 'That did not work.' });
  });
});

describe('devices', () => {
  const add = (more = {}): ExtensionRequest => ({ do: 'addDevice', id: 'device-0002', name: 'New one', pictures: ['🍎', '🚲', '🌙'], ...more });

  it('are added after a yes at the computer', async () => {
    const s = start();
    yes(await s.ask(add()));
    expect(s.devices.map((d) => d.name)).toEqual(['Tablet', 'New one']);
  });
  it('are not added after a no', async () => {
    const s = start({ askDevice: async () => false });
    no(await s.ask(add()));
    expect(s.devices).toHaveLength(1);
  });
  it('are not added by a device that is connected, nor two at a time, nor a sixth one', async () => {
    const s = start();
    await s.open();
    no(await s.ask(add()));
    expect(s.called).toEqual([]);
    let answer: (yes: boolean) => void = () => {};
    const two = start({ askDevice: () => new Promise((r) => (answer = r)) });
    const first = two.ask(add());
    no(await two.ask(add({ id: 'device-0003' })));
    answer(true);
    yes(await first);
    const full = start();
    full.devices = Array.from({ length: 5 }, (_, i) => ({ ...TABLET, id: `device-${i}` }));
    no(await full.ask(add()));
  });
  it('cannot connect while the question about another one is open', async () => {
    const s = start({ askDevice: () => new Promise(() => {}) });
    void s.ask(add());
    await s.settle();
    no(await s.open());
  });
  it('are not added while a task runs, and the question goes away when one starts', async () => {
    const s = start();
    s.busy = true;
    no(await s.ask(add()));
    expect(s.called).toEqual([]);
    let answer: (yes: boolean) => void = () => {};
    const t = start({ askDevice: () => new Promise((r) => (answer = r)) });
    const asked = t.ask(add());
    await t.settle();
    t.busy = true;
    t.gate.heard(said({ status: 'thinking' }));
    answer(true);
    no(await asked);
    expect([t.called, t.devices.length]).toEqual([['cancel'], 1]);
  });
  it('get a name without characters that hide or turn text', async () => {
    const s = start();
    await s.ask(add({ name: ' My\u202E\u0000 tablet\n' }));
    expect(s.called).toEqual(['ask My tablet']);
    no(await s.ask(add({ id: 'device-0004', name: '\u200B' })));
  });
  it('that are removed lose their connection first', async () => {
    const s = start();
    s.confirms = true;
    await s.open();
    s.gate.remove(TABLET.id);
    expect([s.devices, s.gate.maySee, s.ofType('closed')]).toEqual([[], undefined, [{ type: 'closed', why: 'removed' }]]);
    no(await s.open());
  });
});

describe('a session', () => {
  it('is needed for everything that touches the computer', async () => {
    const s = start();
    for (const r of [{ do: 'task', prompt: 'a' }, { do: 'note', text: 'a' }, { do: 'stop' }, { do: 'undo' }, { do: 'input', input: down }, { do: 'answer', question: 'q', answer: 'yes' }, { do: 'transcribe', audioBase64: 'aaaa', mimeType: 'audio/webm' }, { do: 'screen', id: '2' }] as ExtensionRequest[]) no(await s.ask(r));
    expect([s.called, s.pointer, s.gate.maySee]).toEqual([[], [], undefined]);
  });
  it('is only for a device the user added, and one at a time', async () => {
    const s = start();
    no(await s.ask({ do: 'open', device: 'somebody-else' }));
    s.devices.push({ ...TABLET, id: 'laptop-01', name: 'Laptop' });
    yes(await s.open());
    no(await s.ask({ do: 'open', device: 'laptop-01' }));
    yes(await s.open());
    expect(s.bar).toEqual(['Tablet']);
    expect(s.devices[0].lastUsedAt).toBe(Date.now());
  });
  it('does not start without the bar', async () => {
    const s = start();
    s.gate.onSession = async () => { throw new Error('no bar'); };
    no(await s.open());
    expect(s.gate.maySee).toBeUndefined();
    no(await s.input(down));
  });
  it('does not start when it was ended while the bar was opening', async () => {
    const s = start();
    let shown: () => void = () => {};
    s.gate.onSession = (d) => (s.bar.push(d?.name ?? null), d ? new Promise((r) => (shown = r)) : Promise.resolve());
    const opening = s.open();
    await s.settle();
    s.gate.end('user');
    shown();
    no(await opening);
    expect([s.gate.maySee, s.bar.at(-1)]).toEqual([undefined, null]);
  });
  it('shows the first screen, or the one that is chosen', async () => {
    const s = start();
    await s.open();
    expect(s.gate.maySee).toBe('1');
    yes(await s.ask({ do: 'screen', id: '2' }));
    expect(s.gate.maySee).toBe('2');
    no(await s.ask({ do: 'screen', id: '3' }));
    await s.input({ type: 'click', button: 'left', x: 0.5, y: 0.5 });
    await s.settle();
    expect(s.did).toEqual([{ type: 'click', button: 'left', x: 1400, y: 300 }]);
  });
  it('goes on with another screen when one is unplugged', async () => {
    const s = start();
    await s.open();
    await s.ask({ do: 'screen', id: '2' });
    s.screens = [MAIN];
    no(await s.input(down));
    s.gate.screensChanged();
    expect([s.ofType('screens').at(-1), s.gate.maySee]).toEqual([{ type: 'screens', screens: [MAIN] }, '1']);
  });
});

describe('controlling', () => {
  it('puts a point where it is on the screen', async () => {
    const s = start();
    await s.open();
    for (const i of [down, { type: 'pointer', phase: 'up', x: 1, y: 0 }, { type: 'scroll', x: 0, y: 1, deltaY: 120 }, { type: 'text', text: 'Hi' }, { type: 'keys', keys: ['ctrl', 'a'] }] as DeviceInput[]) yes(await s.input(i));
    await s.settle();
    expect(s.pointer).toEqual([{ phase: 'down', x: 500, y: 250 }, { phase: 'up', x: 1000, y: 0 }]);
    expect(s.did).toEqual([{ type: 'scroll', x: 0, y: 500, deltaY: 120 }, { type: 'type', text: 'Hi' }, { type: 'hotkey', keys: ['ctrl', 'a'] }]);
  });
  it.each([1.01, -0.1, NaN, Infinity, '0.5'])('refuses a point at %s', async (x) => {
    const s = start();
    await s.open();
    no(await s.input({ type: 'click', button: 'left', x: x as number, y: 0.5 }));
    expect(s.did).toEqual([]);
  });
  it.each<[string, (s: World) => void]>([
    ['a task runs', (s) => void (s.busy = true)], ['Chute only shows a preview', (s) => void (s.preview = true)],
    ['the vault is open on the screen', (s) => s.gate.block('vault', true)], ['the computer is locked', (s) => s.gate.block('locked', true)],
  ])('is refused while %s', async (_name, change) => {
    const s = start();
    s.confirms = true;
    await s.open();
    change(s);
    no(await s.input(down));
    await s.settle();
    expect(s.pointer).toEqual([]);
  });
  it('does not press on the bar that says it is connected', async () => {
    const s = start();
    await s.open();
    no(await s.input({ type: 'click', button: 'left', x: 0.95, y: 0.95 }));
    no(await s.input({ type: 'pointer', phase: 'down', x: 0.95, y: 0.95 }));
    yes(await s.input({ type: 'pointer', phase: 'move', x: 0.95, y: 0.95 }));
    await s.settle();
    expect([s.did, s.pointer.map((p) => p.phase)]).toEqual([[], ['move']]);
  });
  it('does not press the keys that change how Chute works', async () => {
    const s = start();
    await s.open();
    no(await s.input({ type: 'keys', keys: ['ctrl', 'shift', 'm'] }));
    expect(s.did).toEqual([]);
  });
  it('does not pile up movements', async () => {
    const waiting: Array<() => void> = [];
    const steps: PointerStep[] = [];
    const s = start({ pointer: (p) => (steps.push(p), new Promise((r) => waiting.push(r))) });
    await s.open();
    for (let i = 0; i < 50; i++) yes(await s.input(move(i / 100)));
    while (waiting.length) (waiting.shift()!(), await s.settle());
    expect(steps.length).toBeLessThanOrEqual(3);
    expect(steps.at(-1)).toEqual({ phase: 'move', x: 490, y: 250 });
  });
  it('keeps the order around a press', async () => {
    const s = start();
    await s.open();
    void [move(0.1), down, move(0.6), { type: 'pointer', phase: 'up', x: 0.7, y: 0.5 } as const, move(0.8)].map((i) => s.input(i));
    await s.settle();
    expect(s.pointer.map((p) => [p.phase, p.x])).toEqual([['move', 100], ['down', 500], ['move', 600], ['up', 700], ['move', 800]]);
  });
  it('does not do what was still waiting when it had to stop', async () => {
    const waiting: Array<() => void> = [];
    const did: string[] = [];
    const s = start({ perform: (a) => (did.push(a.type), new Promise((r) => waiting.push(r))) });
    s.confirms = true;
    await s.open();
    void s.input({ type: 'text', text: 'a' });
    void s.input({ type: 'keys', keys: ['enter'] });
    await s.settle();
    s.gate.block('vault', true);
    waiting[0]();
    await s.settle();
    expect(did).toEqual(['type']);
  });
});

describe('a button that is held', () => {
  const held = async () => {
    const s = start();
    s.confirms = true;
    await s.open();
    await s.input(down);
    await s.input(move(0.6));
    await s.settle();
    return s;
  };
  const ups = (s: World) => s.pointer.filter((p) => p.phase === 'up');

  it('is let go after a second without a sign of life, once, where it was', async () => {
    const s = await held();
    await vi.advanceTimersByTimeAsync(990);
    expect(ups(s)).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ups(s)).toEqual([{ phase: 'up', x: 600, y: 250 }]);
  });
  it('stays down while the device says it is there', async () => {
    const s = await held();
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(250);
      await s.ask({ do: 'alive' });
    }
    expect(ups(s)).toEqual([]);
  });
  it('is let go when another program uses the computer, though the device still holds on', async () => {
    const s = await held();
    s.busy = true;
    await s.ask({ do: 'alive' });
    await s.settle();
    expect(ups(s)).toHaveLength(1);
  });
  it('is let go before Chute stops', async () => {
    const s = await held();
    expect(s.gate.holding).toBe(true);
    s.gate.end('off');
    await s.gate.settled();
    expect([ups(s).length, s.gate.holding]).toEqual([1, false]);
  });
  it.each<[string, (s: World) => unknown]>([
    ['the vault opens', (s) => s.gate.block('vault', true)], ['the computer locks', (s) => s.gate.block('locked', true)],
    ['the device is removed', (s) => s.gate.remove(TABLET.id)], ['the user disconnects', (s) => s.gate.end('user')],
    ['the device closes', (s) => s.ask({ do: 'close' })], ['a task starts', (s) => ((s.busy = true), s.gate.heard(said({ status: 'thinking' })))],
    ['the screen is gone', (s) => ((s.screens = [SECOND]), s.gate.screensChanged())],
  ])('is let go at once when %s', async (_name, change) => {
    const s = await held();
    void change(s);
    await s.settle();
    expect(ups(s)).toHaveLength(1);
  });
});

describe('the picture', () => {
  it('stops for the vault and the lock, and comes back when both are over', async () => {
    const s = start();
    s.confirms = true;
    await s.open();
    s.gate.block('vault', true);
    s.gate.block('locked', true);
    expect([s.ofType('pause').length, s.gate.maySee]).toEqual([1, undefined]);
    s.gate.block('vault', false);
    expect(s.ofType('resume')).toHaveLength(0);
    s.gate.block('locked', false);
    expect([s.ofType('resume').length, s.gate.maySee]).toEqual([1, '1']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.unconfirmed).toBe(0);
  });
  it.each<[string, (s: World) => void]>([
    ['a pause', (s) => s.gate.block('vault', true)], ['the end', (s) => s.gate.end('user')],
    ['the device closes', (s) => void s.ask({ do: 'close' })], ['a pause and then a close', (s) => (s.gate.block('vault', true), void s.ask({ do: 'close' }))],
  ])('has to be confirmed as stopped after %s', async (_name, change) => {
    const s = start();
    await s.open();
    change(s);
    await vi.advanceTimersByTimeAsync(490);
    expect(s.unconfirmed).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    expect(s.unconfirmed).toBe(1);
  });
  it('does not come back on a quick end of the pause that nobody confirmed', async () => {
    const s = start();
    await s.open();
    s.gate.block('vault', true);
    s.gate.block('vault', false);
    await vi.advanceTimersByTimeAsync(600);
    expect(s.unconfirmed).toBe(1);
  });
  it('is not there at all for a device that connects while the vault is open', async () => {
    const s = start();
    s.confirms = true;
    s.gate.block('vault', true);
    await s.open();
    expect([s.gate.maySee, s.ofType('pause').length]).toEqual([undefined, 1]);
  });
});

describe('a task', () => {
  it('is started for the device, and tells how it ends', async () => {
    const s = start();
    await s.open();
    yes(await s.ask({ do: 'task', prompt: 'Tidy up' }));
    expect(s.called).toContain('run Tidy up Tablet');
    s.gate.heard(said({ headline: 'Opening the planted folder' }));
    s.end!({ status: 'idle', answer: 'planted is tidy', undoable: ['moved'] });
    await s.settle();
    expect(s.ofType('task')).toEqual([{ type: 'task', status: 'acting', headline: 'Opening the ••• folder' }, { type: 'task', status: 'idle', answer: '••• is tidy', undoable: ['moved'] }]);
  });
  it('goes on when the device closes, and is told when it comes back', async () => {
    const s = start();
    await s.open();
    await s.ask({ do: 'task', prompt: 'Tidy up' });
    await s.ask({ do: 'close' });
    expect(s.called).not.toContain('stop');
    s.end!({ status: 'idle', answer: 'Ready' });
    await s.settle();
    expect(s.ofType('task')).toEqual([]);
    await s.open();
    await s.settle();
    expect(s.ofType('task')).toEqual([{ type: 'task', status: 'idle', answer: 'Ready' }]);
  });
  it.each(['user', 'removed', 'off'] as const)('of the device stops when the session is ended: %s', async (why) => {
    const s = start();
    s.confirms = true;
    await s.open();
    await s.ask({ do: 'task', prompt: 'Tidy up' });
    s.gate.end(why);
    expect(s.called).toContain('stop');
  });
  it('is told in the end without a secret, also when the vault was locked again by then', async () => {
    let open = true;
    const s = start({ scrub: async (t) => (open ? t.replaceAll('planted', '•••') : t), undo: async () => ({ ok: true, message: 'planted is back' }) });
    await s.open();
    expect(await s.ask({ do: 'undo' })).toEqual({ ok: true, data: { ok: true, message: '••• is back' } });
    await s.ask({ do: 'task', prompt: 'a' });
    await s.ask({ do: 'close' });
    s.end!({ status: 'idle', answer: 'planted' });
    await s.settle();
    open = false;
    await s.open();
    await s.settle();
    expect(s.ofType('task').at(-1)).toMatchObject({ answer: '•••' });
  });
  it('of the user at the computer goes on when the device is disconnected', async () => {
    const s = start();
    await s.open();
    s.busy = true;
    s.gate.end('user');
    expect(s.called).not.toContain('stop');
  });
  it('of before is not told to a device that connects later', async () => {
    const s = start();
    s.gate.heard(said({ status: 'idle', answerText: 'private' }));
    await s.open();
    await s.settle();
    expect(s.ofType('task')).toEqual([]);
  });
  it('is not started while the computer is locked', async () => {
    const s = start();
    s.gate.block('locked', true);
    await s.open();
    for (const r of [{ do: 'task', prompt: 'a' }, { do: 'note', text: 'a' }, { do: 'undo' }] as ExtensionRequest[]) no(await s.ask(r));
    expect(s.called).toEqual([]);
    yes(await s.ask({ do: 'stop' }));
  });
});

describe('a question', () => {
  const asked = async (q: Partial<AgentQuestion>) => {
    const s = start();
    await s.open();
    s.gate.heard(said({ status: 'question', pendingQuestion: question(q) }));
    await s.settle();
    return s;
  };
  it('is told with the text that will be sent, and answered once', async () => {
    const s = await asked({ context: 'To Noor', approval: { risk: 'send', draft: 'planted text' } });
    expect(s.ofType('question')).toEqual([{ type: 'question', id: 'q', text: 'Send this?', kind: 'approval', context: 'To Noor', suggestions: [], draft: '••• text' }]);
    no(await s.ask({ do: 'answer', question: 'other', answer: 'yes' }));
    yes(await s.ask({ do: 'answer', question: 'q', answer: 'yes' }));
    expect(s.called).toEqual(['answer q yes']);
    s.gate.heard(said({ pendingQuestion: null }));
    await s.settle();
    expect(s.ofType('questionGone')).toHaveLength(1);
    no(await s.ask({ do: 'answer', question: 'q', answer: 'yes' }));
  });
  it('is told to a device that connects while it is open', async () => {
    const s = start();
    s.busy = true;
    s.gate.heard(said({ status: 'question', pendingQuestion: question({}) }));
    await s.open();
    await s.settle();
    expect(s.ofType('question')).toHaveLength(1);
  });
  it.each<[string, Partial<AgentQuestion>]>([['signing in', { kind: 'signin', suggestions: ['yes'], signIn: { step: 'allow', as: 'ada', place: 'example.com' } }], ['a login', { approval: { risk: 'signin', draft: 'x' } }]])('about %s can only be answered at the computer', async (_name, q) => {
    const s = await asked(q);
    const [told] = s.ofType('question');
    expect(told).toMatchObject({ atComputer: true, suggestions: [] });
    expect([told.draft, told.context]).toEqual([undefined, undefined]);
    no(await s.ask({ do: 'answer', question: 'q', answer: 'yes' }));
    expect(s.called).toEqual([]);
  });
  it('cannot change a rule from a device', async () => {
    const s = await asked({ kind: 'choice', suggestions: [THIS_TASK, ALWAYS, NEVER, 'Always fine here'], lasting: [ALWAYS, NEVER, 'Always fine here'] });
    expect(s.ofType('question')[0].suggestions).toEqual([THIS_TASK]);
    for (const answer of [ALWAYS, NEVER, 'Always fine here', ` ${ALWAYS} `]) no(await s.ask({ do: 'answer', question: 'q', answer }));
    yes(await s.ask({ do: 'answer', question: 'q', answer: THIS_TASK }));
    expect(s.called).toEqual([`answer q ${THIS_TASK}`]);
  });
  it('of the model itself may have any answer', async () => {
    const s = await asked({ kind: 'choice', suggestions: [ALWAYS, 'Sometimes'] });
    expect(s.ofType('question')[0].suggestions).toEqual([ALWAYS, 'Sometimes']);
    yes(await s.ask({ do: 'answer', question: 'q', answer: ALWAYS }));
  });
});

describe('the rest', () => {
  it('opens only its own sites', async () => {
    const s = start();
    yes(await s.ask({ do: 'link', url: 'https://shop.example/buy?a=1' }));
    for (const url of ['https://shop.example.evil.com/', 'http://shop.example/', 'https://a@shop.example/', 'https://other.example/', 'file:///etc/passwd', 'x']) no(await s.ask({ do: 'link', url }));
    expect(s.called).toEqual(['link https://shop.example/buy?a=1']);
  });
  it('keeps a few small secrets', async () => {
    const s = start();
    yes(await s.ask({ do: 'keep', key: 'a', value: '1' }));
    expect(await s.ask({ do: 'kept', key: 'a' })).toEqual({ ok: true, data: '1' });
    yes(await s.ask({ do: 'keep', key: 'a', value: null }));
    expect(await s.ask({ do: 'kept', key: 'a' })).toEqual({ ok: true, data: null });
    for (let i = 0; i < 50; i++) s.kept.set(`k${i}`, '');
    no(await s.ask({ do: 'keep', key: 'one-more', value: '1' }));
    yes(await s.ask({ do: 'keep', key: 'k1', value: '1' }));
  });
  it('turns a recording into text', async () => {
    const s = start();
    await s.open();
    expect(await s.ask({ do: 'transcribe', audioBase64: 'aaaa', mimeType: 'audio/webm;codecs=opus' })).toEqual({ ok: true, data: 'hello' });
  });
  it('tells the state, and the screens only to a device that is connected', async () => {
    const s = start();
    expect(await s.ask({ do: 'state' })).toEqual({ ok: true, data: { devices: [TABLET], session: null, screens: [], paused: false, previewOnly: false } });
    await s.open();
    expect(await s.ask({ do: 'state' })).toMatchObject({ data: { session: TABLET.id, screens: [MAIN, SECOND] } });
  });
});
