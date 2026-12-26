// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { AutomationBook } from '../src/main/automation/book';
import { SignalSources, Signals } from '../src/main/automation/signals';
import { Draft, Trigger } from '../src/shared/automation';

let now: number;
let input: number;
let busy: boolean;
let awake: boolean | undefined;
let apps: string[];
let online: boolean;
let events: Map<string, () => void>;
let battery: (percent: number) => void;
let looked: { apps: number; awake: number };
let fired: string[];
let working: Set<string>;
let book: AutomationBook;
let signals: Signals;
let store: LocalStore;
let dir: string;

const add = (trigger: Trigger, oneTime = false) => {
  const a = book.add({ trigger, conditions: [], steps: [{ do: 'remind', text: 'x' }], oneTime, sendTo: [] } as Draft);
  signals.refresh();
  return a;
};
/** Lets the seconds go by, as the one-second clock does. */
const pass = async (seconds: number) => {
  for (let i = 0; i < seconds; i++) {
    now += 1000;
    await signals.look();
  }
};
const touch = () => {
  input = now;
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-sig-'));
  now = 1_800_000_000_000;
  input = now;
  busy = false;
  awake = false;
  apps = [];
  online = true;
  events = new Map();
  looked = { apps: 0, awake: 0 };
  fired = [];
  working = new Set();
  store = new LocalStore();
  await store.init();
  book = new AutomationBook(store, () => new Date(now));
  const sources: SignalSources = {
    now: () => now,
    idleSeconds: () => Math.floor((now - input) / 1000),
    busy: () => busy,
    awake: async () => (looked.awake++, awake),
    apps: async () => (looked.apps++, apps),
    online: () => online,
    on: (event, fn) => (events.set(event, fn), () => events.delete(event)),
    battery: (fn) => ((battery = fn), () => {}),
    working: (id) => working.has(id),
  };
  signals = new Signals(sources, book, (id, trigger) => {
    fired.push(trigger);
    if (book.get(id)?.oneTime) book.update(id, { state: 'done' });
    signals.refresh();
  });
});
afterEach(() => {
  signals.stop();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('nothing happens', () => {
  it('counts from when it was made, not from the last key before that', async () => {
    now += 20 * 60_000;
    add({ kind: 'idle', minutes: 30 }, true);
    await pass(11 * 60);
    expect(fired).toEqual([]);
    await pass(19 * 60);
    expect(fired).toEqual(['Nothing happened for 30 minutes']);
  });

  it('a key, a task, waking up and a video start the count again', async () => {
    add({ kind: 'idle', minutes: 5 });
    await pass(290);
    touch();
    await pass(290);
    busy = true;
    await pass(1);
    busy = false;
    await pass(290);
    events.get('woken')!();
    await pass(290);
    awake = true;
    await pass(400);
    awake = false;
    await pass(280);
    expect(fired).toEqual([]);
    await pass(25);
    expect(fired).toHaveLength(1);
  });

  it('happens once in each quiet period', async () => {
    add({ kind: 'idle', minutes: 1 });
    await pass(300);
    expect(fired).toHaveLength(1);
    touch();
    await pass(61);
    expect(fired).toHaveLength(2);
  });

  it('can be told not to mind a video, and goes by keyboard and mouse when the system does not tell', async () => {
    awake = true;
    add({ kind: 'idle', minutes: 1, evenIfAwake: true });
    await pass(61);
    expect(fired).toHaveLength(1);
    awake = undefined;
    touch();
    add({ kind: 'idle', minutes: 2 });
    await pass(121);
    expect(fired.at(-1)).toBe('Nothing happened for 2 minutes');
  });
});

describe('events', () => {
  it('only what is waited for', async () => {
    add({ kind: 'system', event: 'unlocked' });
    events.get('unlocked')!();
    events.get('locked')!();
    expect(fired).toEqual(['The computer is unlocked']);
  });

  it('the network counts when it comes back', async () => {
    add({ kind: 'system', event: 'online' });
    await pass(12);
    online = false;
    await pass(6);
    online = true;
    await pass(6);
    expect(fired).toEqual(['The network is back']);
  });

  it('an app counts when it is still open or closed at the next look', async () => {
    apps = ['chrome'];
    add({ kind: 'app', app: 'Google Chrome', event: 'closed' });
    add({ kind: 'app', app: 'Mail', event: 'opened' });
    await pass(12);
    apps = [];
    await pass(5);
    apps = ['chrome'];
    await pass(10);
    expect(fired).toEqual([]);
    apps = ['Mail'];
    await pass(12);
    expect(fired.sort()).toEqual(['Google Chrome is closed', 'Mail is opened']);
  });

  it('does not look at apps when nothing needs it', async () => {
    add({ kind: 'daily', time: '20:00' });
    await pass(30);
    expect(looked).toEqual({ apps: 0, awake: 0 });
  });

  it('the battery counts once when it passes the limit', () => {
    add({ kind: 'battery', below: 20 });
    [50, 21, 19, 18, 21, 19, 25, 19].forEach((p) => battery(p));
    expect(fired).toEqual(['The battery is at 19%', 'The battery is at 19%']);
  });
});

describe('files', () => {
  const files = async (ms = 350) => {
    await new Promise((r) => setTimeout(r, ms));
    await pass(4);
    await new Promise((r) => setTimeout(r, 50));
    await pass(4);
  };
  const write = (name: string, text = 'x') => fs.writeFileSync(path.join(dir, name), text);

  it('counts a new, finished file once, by its name', async () => {
    write('old.pdf');
    const a = add({ kind: 'file', folder: dir, contains: 'Invoice' });
    await files();
    write('invoice 7.pdf');
    write('photo.jpg');
    write('invoice 8.pdf.crdownload');
    write('.invoice');
    write('old.pdf', 'changed');
    await files();
    write('invoice 7.pdf', 'changed later');
    await files();
    expect(fired).toEqual([`${path.join(dir, 'invoice 7.pdf')} arrived`]);
    expect(book.get(a.id)!.state).toBe('on');
  });

  it('the same name counts again after it was removed', async () => {
    add({ kind: 'file', folder: dir });
    write('a.pdf');
    await files();
    fs.rmSync(path.join(dir, 'a.pdf'));
    await files();
    write('a.pdf');
    await files();
    expect(fired).toHaveLength(2);
  });

  it('waits until a file has stopped growing', async () => {
    add({ kind: 'file', folder: dir });
    write('big.zip', 'a');
    await new Promise((r) => setTimeout(r, 300));
    await pass(1);
    write('big.zip', 'aaaa');
    await pass(1);
    write('big.zip', 'aaaaaaaa');
    await pass(1);
    expect(fired).toEqual([]);
    await pass(3);
    expect(fired).toHaveLength(1);
  });

  it('what the automation makes itself does not start it again', async () => {
    const a = add({ kind: 'file', folder: dir });
    working.add(a.id);
    write('renamed.pdf');
    await files();
    working.delete(a.id);
    await files();
    expect(fired).toEqual([]);
  });
});
