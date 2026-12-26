// @vitest-environment node
process.env.TZ = 'Europe/Amsterdam';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { AutomationBook } from '../src/main/automation/book';
import { Missed, Scheduler } from '../src/main/automation/scheduler';
import { Automation, AutomationRun, Draft, MINUTE } from '../src/shared/automation';

const HOUR = 60 * MINUTE;
let dir: string;
let store: LocalStore;
let book: AutomationBook;
let now: Date;
let started: Array<{ a: Automation; run: AutomationRun }>;
let told: Missed[];
let scheduler: Scheduler;
let apps: string[];

const at = (d: number, h: number, m = 0) => new Date(2027, 0, d, h, m);
const draft = (d: Partial<Draft>): Draft => ({ trigger: { kind: 'daily', time: '20:00' }, conditions: [], steps: [{ do: 'remind', text: 'Stretch' }], oneTime: false, sendTo: [], ...d });
const task = { do: 'task' as const, prompt: 'Tidy up' };

const open = async () => {
  store = new LocalStore(path.join(dir, 'chute.sqlite'));
  await store.init();
  book = new AutomationBook(store, () => now);
  scheduler = new Scheduler(book, { now: () => now, every: () => () => {} }, async () => ({ apps, plugged: true }), (a, run) => void started.push({ a, run }), (m) => void told.push(m));
};
const tick = async (to?: Date) => {
  if (to) now = to;
  await scheduler.tick();
};
/** As after quitting and starting again. */
const reopen = async () => {
  store.close();
  await open();
  await scheduler.begin();
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-auto-'));
  now = at(4, 12);
  started = [];
  told = [];
  apps = [];
  await open();
});
afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('starting on time', () => {
  it('starts once at its moment and plans the next', async () => {
    const a = book.add(draft({}));
    await tick(at(4, 19, 59));
    expect(started).toEqual([]);
    await tick(at(4, 20));
    await tick(new Date(at(4, 20).getTime() + 1000));
    expect(started).toHaveLength(1);
    expect(started[0].run).toMatchObject({ automationId: a.id, dueAt: at(4, 20).getTime(), state: 'waiting', step: 0, trigger: 'Every day at 20:00' });
    expect(book.get(a.id)!.nextAt).toBe(at(5, 20).getTime());
  });

  it('is stored as done on disk before the run starts', async () => {
    const a = book.add(draft({ trigger: { kind: 'once', at: at(4, 13).getTime() }, oneTime: true, steps: [{ do: 'power', what: 'shutdown' }] }));
    let onDisk: string | undefined;
    let check: Promise<void> | undefined;
    scheduler = new Scheduler(book, { now: () => now, every: () => () => {} }, async () => ({ apps }), () => {
      const copy = path.join(dir, 'copy.sqlite');
      fs.copyFileSync(path.join(dir, 'chute.sqlite'), copy);
      const other = new LocalStore(copy);
      check = other.init().then(() => {
        onDisk = new AutomationBook(other, () => now).get(a.id)!.state;
        other.close();
      });
    }, () => {});
    await tick(at(4, 13));
    await check;
    expect(onDisk).toBe('done');
  });

  it('checks the conditions at that moment', async () => {
    book.add(draft({ conditions: [{ kind: 'running', app: 'Mail', is: true }] }));
    await tick(at(4, 20));
    expect(started).toHaveLength(0);
    apps = ['Mail'];
    await tick(at(5, 20));
    expect(started).toHaveLength(1);
  });

  it('a one-time moment whose condition fails is over, and says so', async () => {
    const a = book.add(draft({ trigger: { kind: 'once', at: at(4, 13).getTime() }, oneTime: true, conditions: [{ kind: 'running', app: 'Mail', is: true }] }));
    await tick(at(4, 13));
    expect(book.get(a.id)!.state).toBe('done');
    expect(book.runs(a.id)[0]).toMatchObject({ state: 'skipped', note: 'Not done: only if Mail is open.' });
  });

  it('does not start what is paused', async () => {
    const a = book.add(draft({}));
    book.update(a.id, { state: 'paused' });
    await tick(at(4, 20));
    await scheduler.fire(a.id, 'x');
    expect(started).toHaveLength(0);
  });
});

describe('after sleep or a restart', () => {
  it('three days asleep: one late reminder, one skipped action, no burst', async () => {
    book.add(draft({}));
    const b = book.add(draft({ steps: [task] }));
    await tick(at(7, 22));
    expect(started.map((s) => [s.run.dueAt, s.a.steps[0].do])).toEqual([[at(7, 20).getTime(), 'remind']]);
    expect(told).toEqual([expect.objectContaining({ kind: 'skipped', dueAt: at(7, 20).getTime() })]);
    expect(book.runs(b.id)).toHaveLength(1);
    await tick(at(7, 22, 1));
    expect(started).toHaveLength(1);
    expect(told).toHaveLength(1);
  });

  it('a task that is 40 minutes late runs once', async () => {
    book.add(draft({ steps: [task] }));
    await tick(at(4, 20, 40));
    await tick(at(4, 20, 41));
    expect(started).toHaveLength(1);
  });

  it('a missed shutdown is reported, never run', async () => {
    book.add(draft({ trigger: { kind: 'daily', time: '23:00' }, steps: [{ do: 'power', what: 'shutdown' }] }));
    store.flush();
    now = at(4, 23, 5);
    await reopen();
    await tick();
    expect(started).toHaveLength(0);
    expect(told[0]).toMatchObject({ kind: 'skipped' });
  });

  it('a step that was under way is reported and not repeated', async () => {
    const a = book.add(draft({ steps: [task] }));
    await tick(at(4, 20));
    book.saveRun({ ...started[0].run, state: 'running' });
    started = [];
    now = at(4, 20, 2);
    await reopen();
    await tick();
    expect(started).toHaveLength(0);
    expect(told).toEqual([expect.objectContaining({ kind: 'interrupted' })]);
    expect(book.runs(a.id)[0]).toMatchObject({ state: 'failed', note: 'Chute stopped halfway this step, so it was not repeated.' });
  });

  it('a step that waits its turn goes on after a restart, once', async () => {
    book.add(draft({ steps: [{ do: 'remind', text: 'a' }, { do: 'remind', text: 'b', afterMinutes: 30 }] }));
    await tick(at(4, 20));
    book.saveRun({ ...started[0].run, step: 1, stepDueAt: at(4, 20, 30).getTime() });
    started = [];
    now = at(4, 20, 10);
    await reopen();
    await tick();
    expect(started).toHaveLength(0);
    await tick(at(4, 20, 30));
    await tick(at(4, 20, 31));
    expect(started.map((s) => s.run.step)).toEqual([1]);
  });

  it('later steps know the same limits', async () => {
    const a = book.add(draft({ steps: [{ do: 'remind', text: 'a' }, { ...task, afterMinutes: 30 }] }));
    await tick(at(4, 20));
    scheduler.wait({ ...started[0].run, step: 1, stepDueAt: at(4, 20, 30).getTime() });
    await tick(at(4, 23));
    expect(started).toHaveLength(1);
    expect(told[0]).toMatchObject({ kind: 'skipped', dueAt: at(4, 20, 30).getTime() });
    expect(book.runs(a.id)[0].state).toBe('skipped');
  });
});

describe('when the clock moves', () => {
  it('set back an hour does not run twice', async () => {
    book.add(draft({}));
    await tick(at(4, 20));
    await tick(at(4, 19));
    await tick(at(4, 20));
    expect(started).toHaveLength(1);
  });

  it('set back an hour does not hold up a repeat', async () => {
    book.add(draft({ trigger: { kind: 'every', minutes: 15 } }));
    await tick(at(4, 11));
    await tick(at(4, 11, 15));
    expect(started).toHaveLength(1);
  });
});

describe('elsewhere, or in trouble', () => {
  it('after a journey, also with Chute off, 20:00 is 20:00 there', async () => {
    const a = book.add(draft({}));
    await tick(at(4, 12, 1));
    const here = book.get(a.id)!.nextAt!;
    const spy = vi.spyOn(Date.prototype, 'getTimezoneOffset');
    store.flush();
    // Only the offset can be changed in a test; the plan has to be made again when it differs.
    book.update(a.id, { nextAt: here + 5 * HOUR });
    spy.mockReturnValue(300);
    await reopen();
    await tick();
    spy.mockRestore();
    expect(book.get(a.id)!.nextAt).toBe(here);
  });

  it('when the apps cannot be listed, a condition about them does not hold, and it goes on', async () => {
    const a = book.add(draft({ conditions: [{ kind: 'running', app: 'Mail', is: false }] }));
    const broken = new Scheduler(book, { now: () => now, every: () => () => {} }, async () => Promise.reject(new Error('helper')), (x, run) => void started.push({ a: x, run }), () => {});
    now = at(4, 20);
    await broken.tick();
    expect(started).toEqual([]);
    expect(book.get(a.id)!.nextAt).toBe(at(5, 20).getTime());
  });
});

describe('limits', () => {
  it('the 21st run in an hour is skipped, with one line about it', async () => {
    const a = book.add(draft({ trigger: { kind: 'app', app: 'Mail', event: 'opened' } }));
    for (let i = 0; i < 25; i++) await scheduler.fire(a.id, 'Mail was opened');
    expect(started).toHaveLength(20);
    expect(book.runs(a.id).filter((r) => r.state === 'skipped')).toEqual([expect.objectContaining({ note: 'More than 20 times in an hour.' })]);
    now = new Date(now.getTime() + HOUR + 1000);
    await scheduler.fire(a.id, 'Mail was opened');
    expect(started).toHaveLength(21);
  });

  it('pauses after three failures in a row; a success starts the count again', () => {
    const a = book.add(draft({}));
    const run: AutomationRun = { id: 'r', automationId: a.id, trigger: '', dueAt: 0, startedAt: now.getTime(), state: 'failed', step: 0, results: [], note: 'No model answered' };
    const end = (state: AutomationRun['state']) => scheduler.finished({ ...run, state });
    end('failed'); end('failed'); end('done'); end('failed'); end('needs-you'); end('failed');
    expect(book.get(a.id)!.state).toBe('on');
    expect(end('failed')).toBe('paused');
    expect(book.get(a.id)).toMatchObject({ state: 'paused', reason: 'It failed three times in a row. Last: No model answered' });
  });

  it('switching it on again plans from now', async () => {
    const a = book.add(draft({}));
    book.update(a.id, { state: 'paused' });
    now = at(6, 21);
    book.update(a.id, { state: 'on' });
    expect(book.get(a.id)).toMatchObject({ failures: 0, nextAt: at(7, 20).getTime(), reason: undefined });
  });

  it('keeps 90 days and 200 runs', () => {
    const a = book.add(draft({}));
    const run = (i: number, startedAt: number): AutomationRun => ({ id: `r${i}`, automationId: a.id, trigger: '', dueAt: 0, startedAt, state: 'done', step: 0, results: [] });
    book.saveRun(run(0, now.getTime() - 91 * 24 * HOUR));
    for (let i = 1; i <= 205; i++) book.saveRun(run(i, now.getTime() + i));
    expect(book.runs(a.id)).toHaveLength(200);
    expect(book.runs(a.id)[0].id).toBe('r205');
  });
});

it('answers stay until the user removes them, also when the automation is gone', async () => {
  const a = book.add(draft({ steps: [{ do: 'ask', question: 'How do you feel?' }] }));
  book.addEntry({ automationId: a.id, question: 'How do you feel?', answer: 'Fine', at: now.getTime() });
  book.remove(a.id);
  store.close();
  await open();
  expect(book.list()).toEqual([]);
  const [entry] = book.journal();
  expect(entry).toMatchObject({ question: 'How do you feel?', answer: 'Fine' });
  book.removeEntry(entry.id);
  expect(book.journal()).toEqual([]);
});
