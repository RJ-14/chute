import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BarWindow, DISCONNECT_KEYS, SessionBar } from '../src/main/extensions/sessionBar';
import { SessionBarPage } from '../src/renderer/session-bar/SessionBarPage';
import { BarState } from '../src/shared/extensions';

const PICTURES: [string, string, string] = ['🍎', '🚲', '🌙'];

describe('the bar', () => {
  afterEach(cleanup);
  it('shows the name of the device as plain text, and disconnects', () => {
    const answer = vi.fn();
    const { container } = render(<SessionBarPage state={{ kind: 'bar', device: '<b>Tablet</b>', keys: 'Ctrl+Alt+Shift+D' }} answer={answer} />);
    expect(container.textContent).toContain('<b>Tablet</b> is connected');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(answer).toHaveBeenCalledWith(false);
  });
  it('asks about a device with its pictures, and has No ready', () => {
    const answer = vi.fn();
    const { container } = render(<SessionBarPage state={{ kind: 'ask', device: 'Tablet', pictures: PICTURES }} answer={answer} />);
    expect(container.textContent).toContain('Is this your device?');
    expect(container.textContent).toContain('it can give Chute tasks, see this screen, and use the mouse and keyboard');
    for (const p of PICTURES) expect(container.textContent).toContain(p);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'No' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, it is mine' }));
    expect(answer).toHaveBeenCalledWith(true);
  });
});

describe('the window of the bar', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function start(o: { ready?: () => Promise<void>; taken?: boolean } = {}) {
    const windows: Array<{ state: BarState; closed: () => void; answer: (yes: boolean) => void; destroyed: boolean; through: boolean }> = [];
    const keys = new Map<string, () => void>();
    const bar = new SessionBar({
      open: (state, on) => {
        const w = { state, ...on, destroyed: false, through: false };
        windows.push(w);
        return { ready: o.ready?.() ?? Promise.resolve(), destroy: () => ((w.destroyed = true), on.closed()), passThrough: (t) => void (w.through = t), bounds: () => ({ x: 1, y: 2, width: 3, height: 4 }) } satisfies BarWindow;
      },
      register: (k, fn) => !o.taken && Boolean(keys.set(k, fn)),
      unregister: (k) => void keys.delete(k),
    });
    const disconnected = vi.fn();
    bar.onDisconnect = disconnected;
    return { bar, windows, keys, disconnected };
  }

  it('resolves when it can be seen, and tells only once that the user disconnected', async () => {
    const s = start();
    await s.bar.show('Tablet');
    expect(s.windows[0].state).toMatchObject({ kind: 'bar', device: 'Tablet' });
    s.windows[0].answer(false);
    expect(s.disconnected).toHaveBeenCalledTimes(1);
    s.bar.hide();
    expect([s.windows[0].destroyed, s.disconnected.mock.calls.length, s.keys.size]).toEqual([true, 1, 0]);
  });
  it('disconnects with the keys, also after all shortcuts were registered again', async () => {
    const s = start();
    await s.bar.show('Tablet');
    s.keys.get(DISCONNECT_KEYS)!();
    s.keys.clear();
    s.bar.refreshKeys();
    s.keys.get(DISCONNECT_KEYS)!();
    expect(s.disconnected).toHaveBeenCalledTimes(2);
    s.bar.hide();
    s.bar.refreshKeys();
    expect(s.keys.size).toBe(0);
  });
  it('names no keys that another program has', async () => {
    const s = start({ taken: true });
    await s.bar.show('Tablet');
    expect(s.windows[0].state).toEqual({ kind: 'bar', device: 'Tablet' });
  });
  it('ends the connection when something else closes it', async () => {
    const s = start();
    await s.bar.show('Tablet');
    s.windows[0].closed();
    expect(s.disconnected).toHaveBeenCalledTimes(1);
  });
  it.each<[string, () => Promise<void>]>([['never appears', () => new Promise(() => {})], ['cannot be made', () => Promise.reject(new Error('no'))]])('fails when it %s', async (_name, ready) => {
    const s = start({ ready });
    const shown = expect(s.bar.show('Tablet')).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5000);
    await shown;
    expect([s.windows[0].destroyed, s.keys.size, s.disconnected.mock.calls.length]).toEqual([true, 0, 0]);
  });
  it('lets clicks through while Chute itself uses the mouse', async () => {
    const s = start();
    await s.bar.show('Tablet');
    s.bar.passThrough(true);
    expect(s.windows[0].through).toBe(true);
  });
  it('takes only a clear yes for a yes', async () => {
    const s = start();
    const ask = () => s.bar.ask('Tablet', PICTURES);
    const yes = ask();
    s.windows[0].answer(true);
    expect([await yes, s.windows[0].destroyed]).toEqual([true, true]);
    const no = ask();
    s.windows[1].answer(false);
    expect(await no).toBe(false);
    const closed = ask();
    s.windows[2].closed();
    expect(await closed).toBe(false);
    const late = ask();
    await vi.advanceTimersByTimeAsync(120_000);
    expect([await late, s.windows[3].destroyed]).toEqual([false, true]);
  });
  it('takes the question away when Chute uses the computer itself', async () => {
    const s = start();
    const asked = s.bar.ask('Tablet', PICTURES);
    s.bar.cancelAsk();
    expect([await asked, s.windows[0].destroyed]).toEqual([false, true]);
    s.bar.cancelAsk();
  });
  it('cannot ask when the window does not open', async () => {
    const s = start({ ready: () => Promise.reject(new Error('no')) });
    expect(await s.bar.ask('Tablet', PICTURES)).toBe(false);
  });
});
