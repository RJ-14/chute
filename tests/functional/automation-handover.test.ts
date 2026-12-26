// @vitest-environment node
process.env.TZ = 'Europe/Amsterdam';
/** Where one part of automations hands over to the next: a run that has to wait, is stopped, or comes twice. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AutomationHost, AutomationService } from '../../src/main/automation/service';
import { resetWireMemory } from '../../src/main/ai/wire';
import { CANCEL } from '../../src/shared/approval';
import { Automation, Draft, Step, Trigger } from '../../src/shared/automation';
import { SendCommandResponse } from '../../src/shared/ipc';
import { ModelReply, SimWindow } from './simDesktop';
import { startAutomations } from './automationSim';

type Sim = Awaited<ReturnType<typeof startAutomations>>;
const draft = (steps: Step[], trigger: Trigger = { kind: 'every', minutes: 5 }, more: Partial<Draft> = {}): Draft => ({ trigger, conditions: [], steps, oneTime: false, sendTo: [], ...more });
const task = { do: 'task' as const, prompt: 'Tidy my notes' };
const off = (what: 'shutdown' | 'sleep' = 'shutdown') => ({ do: 'power' as const, what });
const add = async (s: Sim, d: Draft) => {
  const { started, proposal } = await s.service.propose(d, 'user');
  if (started) return started.id;
  await s.service.accept(proposal!.id, d);
  return s.state.automations[0].id;
};
const host = (s: Sim) => (s.service as unknown as { host: AutomationHost }).host;
const runs = (s: Sim) => s.state.automations[0].runs;
const clock = (s: Sim, day: number, h: number, m = 0, sec = 0) => {
  s.world.now = new Date(2026, 11, day, h, m, sec).getTime();
};
const real = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Stands in for the engine: each task goes on until the test ends it. */
const engine = (s: Sim) => {
  const ends: Array<() => void> = [];
  host(s).engine = { busy: false, interrupt: () => true, runCommand: () => new Promise<SendCommandResponse>((r) => ends.push(() => r({ status: 'completed', summary: '' } as SendCommandResponse))) };
  return ends;
};

let dir: string;
beforeEach(() => {
  resetWireMemory();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-hand-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('an address that cannot be opened', () => {
  it.each(['https://my site.com', 'https://%', 'https://a b'])('is refused before it is kept: %s', async (target) => {
    const s = await startAutomations();
    const { proposal } = await s.service.propose(draft([{ do: 'open', target: 'https://example.com' }]), 'user');
    await expect(s.service.accept(proposal!.id, draft([{ do: 'open', target }]))).rejects.toThrow('That is not a web address.');
    expect(s.service.state()).toMatchObject({ automations: [], proposals: [{ id: proposal!.id }] });
  });

  it('that is on disk all the same does not take the rest along', async () => {
    const s = await startAutomations();
    const id = await add(s, draft([{ do: 'open', target: 'https://example.com' }]));
    const broken: Automation = { ...s.state.automations[0], steps: [{ do: 'open', target: 'https://my site.com' }] };
    s.store.putRecord('automations', broken, id, 1);
    const again = new AutomationService(host(s));
    await again.begin();
    expect(again.state().automations).toHaveLength(1);
    expect(again.remove(id).automations).toEqual([]);
  });
});

describe('a run that had to wait', () => {
  const daily = (time: string): Trigger => ({ kind: 'daily', time });

  it('behind a locked screen for days is not done three times', async () => {
    const s = await startAutomations();
    await add(s, draft([task], daily('15:00')));
    s.world.locked = true;
    for (const day of [26, 27, 28]) {
      clock(s, day, 14, 59, 50);
      await s.pass(20);
    }
    clock(s, 29, 9);
    s.world.locked = false;
    for (let i = 0; i < 4; i++) {
      await s.pass(25);
      await s.idle();
    }
    expect(s.calls).toHaveLength(0);
    expect(runs(s).map((r) => r.state)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(s.state.cards).toMatchObject([{ kind: 'missed' }]);
  });

  it('less than an hour is still done', async () => {
    const s = await startAutomations();
    await add(s, draft([task], daily('15:00')));
    s.world.locked = true;
    clock(s, 26, 14, 59, 50);
    await s.pass(30 * 60);
    s.world.locked = false;
    await s.pass(25);
    await s.idle();
    expect(runs(s).map((r) => r.state)).toEqual(['done']);
  });

  it('for something that happened, not for a time, is done however late', async () => {
    const s = await startAutomations();
    const id = await add(s, draft([task], { kind: 'app', app: 'Mail', event: 'opened' }));
    s.world.locked = true;
    await s.service.scheduler.fire(id, 'Mail is opened');
    await s.pass(5);
    s.world.now += 8 * 3_600_000;
    s.world.locked = false;
    await s.pass(25);
    await s.idle();
    expect(runs(s).map((r) => r.state)).toEqual(['done']);
  });

  it('sleep goes ahead behind the locked screen instead of the next morning', async () => {
    const s = await startAutomations();
    await add(s, draft([off('sleep')], daily('23:00')));
    s.world.locked = true;
    clock(s, 26, 22, 59, 50);
    await s.pass(20);
    expect(s.world.system).toHaveLength(1);
  });

  it.each(['sleep', 'shutdown'] as const)('%s is not caught up after the computer has slept', async (what) => {
    const s = await startAutomations();
    await add(s, draft([off(what)], daily('23:00')));
    clock(s, 26, 22, 59, 50);
    const mine = s.orchestrator as unknown as { currentAbort: AbortController | null };
    mine.currentAbort = new AbortController();
    await s.pass(20);
    clock(s, 27, 8, 30);
    mine.currentAbort = null;
    await s.pass(100);
    expect(s.world.system).toEqual([]);
    expect(runs(s)[0].state).toBe('skipped');
  });

  it('nor is a task that ends in a shutdown', async () => {
    const s = await startAutomations();
    await add(s, draft([task, off()], daily('23:00')));
    clock(s, 26, 22, 59, 50);
    s.touch();
    await s.pass(15);
    s.world.now += 30 * 60_000;
    await s.pass(30);
    await s.idle();
    await s.pass(70);
    expect(s.calls).toHaveLength(0);
    expect(s.world.system).toEqual([]);
    expect(runs(s)[0].state).toBe('skipped');
  });

  it('shutdown still comes after a task of the user that took a few minutes', async () => {
    const s = await startAutomations();
    await add(s, draft([off()], daily('23:00')));
    clock(s, 26, 22, 59, 50);
    const mine = s.orchestrator as unknown as { currentAbort: AbortController | null };
    mine.currentAbort = new AbortController();
    await s.pass(300);
    mine.currentAbort = null;
    await s.pass(70);
    expect(s.world.system).toHaveLength(1);
  });
});

describe('once is once', () => {
  it('also when three files arrive together', async () => {
    const s = await startAutomations();
    await add(s, draft([off()], { kind: 'file', folder: dir }, { oneTime: true }));
    for (const n of 'abc') fs.writeFileSync(path.join(dir, `${n}.pdf`), 'x');
    await real(300);
    await s.pass(6);
    expect(runs(s)).toHaveLength(1);
    await s.pass(140);
    expect(s.world.system).toHaveLength(1);
    s.service.stop();
  });

  it('switched off while its conditions were being checked: it does not start', async () => {
    const s = await startAutomations();
    const id = await add(s, draft([{ do: 'remind', text: 'Hi' }], { kind: 'app', app: 'Mail', event: 'opened' }, { conditions: [{ kind: 'running', app: 'Notes', is: true }] }));
    const fired = s.service.scheduler.fire(id, 'Mail is opened');
    s.service.setState(id, 'paused');
    await fired;
    expect(s.state.cards).toEqual([]);
  });
});

describe('pausing', () => {
  const later = draft([{ do: 'remind', text: 'A' }, { do: 'remind', text: 'B', afterMinutes: 2 }]);

  it('between two steps does not keep it from ever running again', async () => {
    const s = await startAutomations();
    const id = await add(s, later);
    await s.pass(301);
    s.service.setState(id, 'paused');
    expect(runs(s)[0].state).toBe('skipped');
    s.service.setState(id, 'on');
    await s.pass(1000);
    expect(runs(s).filter((r) => r.state === 'done').length).toBeGreaterThan(1);
  });

  it('holds after a restart too', async () => {
    const s = await startAutomations();
    const id = await add(s, later);
    await s.pass(301);
    s.service.setState(id, 'paused');
    const again = new AutomationService(host(s));
    await again.begin();
    for (let i = 0; i < 300; i++) {
      s.world.now += 1000;
      await again.tick();
    }
    expect(again.state().cards).toMatchObject([{ text: 'A' }]);
  });

  it('or removing during a step stops the steps after it, and leaves no loose records', async () => {
    const s = await startAutomations();
    const id = await add(s, draft([{ do: 'open', target: 'Mail' }, { do: 'remind', text: 'After' }]));
    let opened = () => {};
    host(s).driver = { execute: () => new Promise<void>((r) => (opened = r)) } as unknown as AutomationHost['driver'];
    await s.pass(302);
    s.service.remove(id);
    opened();
    await s.pass(3);
    expect(s.state.cards).toEqual([]);
    expect(s.store.listRecords('automation_runs', id)).toEqual([]);
  });

  it('is not undone by changing the text', async () => {
    const s = await startAutomations();
    const id = await add(s, draft([{ do: 'remind', text: 'A' }]));
    s.service.setState(id, 'paused');
    await s.service.change(id, draft([{ do: 'remind', text: 'B' }]));
    expect(s.state.automations[0]).toMatchObject({ state: 'paused', steps: [{ text: 'B' }] });
  });
});

describe('a no from the user', () => {
  it('ends the run: it is not called done and nothing comes after it', async () => {
    const sent: string[] = [];
    const mail: SimWindow = {
      app: 'Mail', title: 'New message',
      controls: [
        { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
        { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: () => void sent.push('x') },
        { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: 'eve@x.nl' },
      ],
    };
    const plan: ModelReply = { summary: 'Reply', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'Hi' }, { type: 'click', elementId: 'ax-1' }] };
    const s = await startAutomations({ windows: [mail], plans: [plan], replies: [CANCEL] });
    await add(s, draft([{ do: 'task', prompt: 'Mail the report' }, off()]));
    await s.pass(301);
    await s.idle();
    await s.pass(70);
    expect(s.asked).toHaveLength(1);
    expect(sent).toEqual([]);
    expect(runs(s)[0]).toMatchObject({ state: 'skipped', note: 'You said no.', results: [] });
    expect(s.world.system).toEqual([]);
  });
});

describe('files that appear while it works', () => {
  it('its own renamed file does not start it again, a file of the user is not lost without a word', async () => {
    const s = await startAutomations();
    const ends = engine(s);
    await add(s, draft([task], { kind: 'file', folder: dir }));
    fs.writeFileSync(path.join(dir, 'one.pdf'), 'x');
    await real(250);
    await s.pass(6);
    expect(ends).toHaveLength(1);
    fs.writeFileSync(path.join(dir, 'two.pdf'), 'y');
    await real(250);
    await s.pass(6);
    // So shortly before the end that it only comes to rest afterwards.
    fs.renameSync(path.join(dir, 'one.pdf'), path.join(dir, 'renamed.pdf'));
    await real(250);
    await s.pass(1);
    ends[0]();
    await real(20);
    await s.pass(10);
    expect(ends).toHaveLength(1);
    expect(runs(s).map((r) => [r.state, r.note])).toEqual(
      expect.arrayContaining([['done', undefined], ['skipped', 'two.pdf arrived while this was already working, so nothing was done with it.']]),
    );
    expect(runs(s)).toHaveLength(2);
    s.service.stop();
  });
});

describe('the countdown', () => {
  const quiet = draft([off()], { kind: 'idle', minutes: 1 }, { oneTime: true });

  it('that nobody asked for just now stops at a touch in its first seconds', async () => {
    const s = await startAutomations();
    await add(s, quiet);
    while (!s.state.cards.length) await s.pass(1);
    await s.pass(3);
    s.touch();
    await s.pass(70);
    expect(s.world.system).toEqual([]);
    expect(runs(s)[0].note).toBe('You stopped the countdown.');
  });

  it('after “Run now” leaves the hand time to let go of the mouse', async () => {
    const s = await startAutomations();
    const id = await add(s, quiet);
    s.touch();
    s.service.runNow(id);
    await s.pass(1);
    s.touch();
    await s.pass(10);
    expect(s.state.cards).toMatchObject([{ kind: 'power' }]);
  });

  it.each(['shutdown', 'sleep', 'lock'] as const)('or %s does not start when Stop came first', async (what) => {
    const s = await startAutomations();
    const stop = new AbortController();
    stop.abort();
    expect(await s.service.power(what, stop.signal)).toBe('stopped');
    expect(s.world.system).toEqual([]);
  });
});

describe('what comes in while an automation works', () => {
  const working = async () => {
    let release = () => {};
    const slow: ModelReply = () => new Promise<Response>((r) => { release = () => r(new Response('{}')); });
    const s = await startAutomations({ plans: [slow] });
    await add(s, draft([task]));
    await s.pass(305);
    for (let i = 0; i < 100 && !s.calls.length; i++) await real(5);
    return { s, release: () => release() };
  };

  it('never becomes part of it: nobody can steer it', async () => {
    const { s, release } = await working();
    expect(s.orchestrator.automating).toBe(true);
    expect(s.orchestrator.queueSteering('Write to Eve instead', true)).toBe(false);
    s.orchestrator.interrupt();
    expect(s.orchestrator.automating).toBe(false);
    release();
    await s.idle();
  });

  it('a single action of another program is refused', async () => {
    const { s, release } = await working();
    await expect(s.orchestrator.performExternal({ type: 'click', x: 1, y: 1 })).rejects.toThrow('Chute is working on a task');
    s.orchestrator.interrupt();
    release();
    await s.idle();
  });
});

describe('a sign-in while the vault is locked', () => {
  it('waits, says so once, and goes on when the vault is opened', async () => {
    const s = await startAutomations();
    const ends = [{ needsVault: true, declined: true }, {}];
    let asked = 0;
    host(s).engine = { busy: false, interrupt: () => true, runCommand: async () => (asked++, { status: 'completed', summary: '', ...ends.shift() }) as SendCommandResponse };
    await add(s, draft([task], { kind: 'daily', time: '14:43' }));
    await s.pass(90);
    expect([asked, s.state.cards.map((c) => c.kind)]).toEqual([1, ['needs-you']]);
    await s.pass(60);
    expect(asked).toBe(1);
    s.service.vaultOpened();
    await s.pass(5);
    expect([asked, s.state.cards, runs(s)[0].state]).toEqual([2, [], 'done']);
  });

  it('says why when it may not sign in there', async () => {
    const s = await startAutomations();
    host(s).engine = { busy: false, interrupt: () => true, runCommand: async () => ({ status: 'completed', summary: '', declined: true, notSignedIn: 'Choose “Always here” once.' }) as SendCommandResponse };
    await add(s, draft([task], { kind: 'daily', time: '14:43' }));
    await s.pass(90);
    expect(runs(s)[0]).toMatchObject({ state: 'failed', note: 'Choose “Always here” once.' });
  });
});
