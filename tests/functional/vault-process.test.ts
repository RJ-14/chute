// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecretClipboard } from '../../src/main/identity/clipboard';
import { VaultClient, VaultProcess } from '../../src/main/identity/client';
import { Envelope, FromVault, serve } from '../../src/main/identity/serve';
import { IdentityVault } from '../../src/main/identity/vault';
import { VaultRequest, VaultState } from '../../src/shared/identity';

const MASTER = 'seven purple tea kettles';
const CODE = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
let dir: string, now: number;
let children: Array<{ exit: () => void; tick: () => void }>;
let copied: string[], cleared: number;

/** The vault process without Electron: messages cross as copies, as they do between processes. */
function fork(): VaultProcess {
  const toMain: Array<(m: FromVault) => void> = [], onExit: Array<() => void> = [], ticks: Array<() => void> = [];
  let toVault: (m: Envelope) => void = () => {};
  let alive = true;
  const later = (fn: () => void) => setImmediate(() => alive && fn());
  serve(
    new IdentityVault(dir, () => now, { N: 2 ** 10, r: 8, p: 1 }),
    { on: (fn) => (toVault = fn), send: (m) => later(() => toMain.forEach((f) => f(structuredClone(m)))) },
    {
      now: () => now,
      every: (_ms, fn) => void ticks.push(fn),
      clipboard: { copy: async (t) => void copied.push(t), clear: async () => void cleared++, warmUp: () => {} },
      fetch: (async () => new Response('')) as never,
    },
  );
  children.push({ exit: () => ((alive = false), onExit.forEach((f) => f())), tick: () => ticks.forEach((f) => f()) });
  return {
    postMessage: (m) => later(() => toVault(structuredClone(m))),
    on: (event: string, fn: never) => (event === 'exit' ? onExit : toMain).push(fn),
    kill: () => ((alive = false), true),
  };
}
const client = () => {
  const c = new VaultClient(fork, () => 10);
  const states: VaultState[] = [];
  c.onState((s) => states.push(s));
  const ask = async (r: VaultRequest) => {
    const reply = await c.fromPage(r);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data as never;
  };
  return { c, ask, states };
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-identity-'));
  now = 1_800_000_000_000;
  children = [];
  copied = [];
  cleared = 0;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('the vault process', () => {
  it('gives no answer with a stored secret, except when the user shows one', async () => {
    const { c, ask, states } = client();
    await ask({ do: 'create', secret: MASTER });
    const { id } = (await ask({ do: 'add', item: { kind: 'login', title: 'Mail', username: 'noor', password: 'planted-pass', notes: 'planted-note', code: CODE } })) as { id: string };
    await ask({ do: 'change', id, patch: { password: 'planted-second' } });
    const answers: unknown[] = [];
    for (const r of [
      { do: 'state' }, { do: 'list' }, { do: 'health' }, { do: 'leaks' }, { do: 'copy', id, field: 'password' }, { do: 'copy', id, field: 'code' }, { do: 'copy', id, field: 'username' },
      { do: 'change', id, patch: { title: 'Post' } }, { do: 'generate', kind: 'words' }, { do: 'reveal', id, secret: 'planted wrong one' }, { do: 'unlock', secret: 'planted wrong one' },
      { do: 'remove', id }, { do: 'putBack', id }, { do: 'planted' }, { do: 'configure', lockMinutes: 1e9 }, { do: 'setMaster', secret: MASTER, next: 'nine quiet orange boats' }, { do: 'lock' },
    ]) answers.push(await c.fromPage(r));
    const said = JSON.stringify([answers, states]);
    for (const secret of ['planted', CODE, MASTER]) expect(said).not.toContain(secret);
    expect(copied).toEqual(['planted-second', expect.stringMatching(/^\d{6}$/), 'noor']);
    expect(answers.at(-4)).toEqual({ ok: false, error: 'The vault does not know this question.' });
    await ask({ do: 'unlock', secret: 'nine quiet orange boats' });
    expect(await ask({ do: 'reveal', id, secret: 'nine quiet orange boats' })).toMatchObject({ password: 'planted-second', history: [{ password: 'planted-pass' }] });
  });

  it('locks after ten minutes without use, and looking is not use', async () => {
    const { ask, states } = client();
    await ask({ do: 'create', secret: MASTER });
    now += 9 * 60_000;
    await ask({ do: 'add', item: { kind: 'login', title: 'Mail' } });
    now += 9 * 60_000;
    await ask({ do: 'list' });
    expect(states.at(-1)).toMatchObject({ status: 'open', count: 1 });
    now += 61_000;
    children[0].tick();
    await vi.waitFor(() => expect(states.at(-1)).toEqual({ status: 'locked' }));
    expect(cleared).toBe(1);
    await expect(ask({ do: 'list' })).rejects.toThrow('The vault is locked.');
  });

  it('leaves the disk alone while it is locked', async () => {
    const { ask } = client();
    await ask({ do: 'create', secret: MASTER });
    await ask({ do: 'lock' });
    const spy = vi.spyOn(fs, 'readFileSync');
    children[0].tick();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('locks by itself after sleep, before it answers anything', async () => {
    const { ask } = client();
    await ask({ do: 'create', secret: MASTER });
    now += 8 * 3600_000;
    await expect(ask({ do: 'list' })).rejects.toThrow('The vault is locked.');
  });

  it('is locked when its process stops, and works again after that', async () => {
    const { c, ask, states } = client();
    await ask({ do: 'create', secret: MASTER });
    const cut = c.fromPage({ do: 'list' });
    children[0].exit();
    expect(await cut).toMatchObject({ ok: false, error: expect.stringContaining('locked again') });
    expect(states.at(-1)).toEqual({ status: 'locked' });
    await ask({ do: 'unlock', secret: MASTER });
    expect(children).toHaveLength(2);
    expect(states.at(-1)).toMatchObject({ status: 'open' });
  });

  it('says what went wrong without giving away a path or data', async () => {
    const { c, ask } = client();
    await ask({ do: 'create', secret: MASTER });
    const spy = vi.spyOn(fs, 'openSync').mockImplementation(() => {
      throw Object.assign(new Error(`EPERM: ${dir}`), { code: 'EPERM' });
    });
    expect(await c.fromPage({ do: 'add', item: { kind: 'login', title: 'Mail' } })).toEqual({ ok: false, error: 'The file is in use or protected, so nothing was changed.' });
    spy.mockRestore();
    expect(await ask({ do: 'list' })).toEqual([]);
  });

  it('after stopping, everything is locked and nothing starts again', async () => {
    const { c, ask } = client();
    await ask({ do: 'create', secret: MASTER });
    await c.stop();
    expect(cleared).toBe(1);
    expect(await c.fromPage({ do: 'list' })).toMatchObject({ ok: false });
    expect(children).toHaveLength(1);
  });
});

describe('copying a secret', () => {
  it('clears it after half a minute, by the mark of that copy', async () => {
    vi.useFakeTimers();
    const send = vi.fn(async (p: { op: string }) => (p.op === 'clipboard_secret' ? 41 : null));
    const board = new SecretClipboard('win32', { send, ensure: async () => {}, dispose: () => {} } as never);
    await board.copy('planted');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(send.mock.calls.map(([p]) => p)).toEqual([{ op: 'clipboard_secret', text: 'planted' }, { op: 'clipboard_clear', mark: 41 }]);
    vi.useRealTimers();
  });

  it('on Linux leaves something else the user copied since, and never puts the secret in a command', async () => {
    let board = '';
    const lines: string[] = [];
    const run = async (cmd: string, args: string[], stdin?: string) => {
      lines.push([cmd, ...args].join(' '));
      if (stdin === undefined) return board;
      board = stdin;
      return '';
    };
    const c = new SecretClipboard('linux', undefined, run, false);
    await c.copy('planted');
    await c.clear();
    expect(board).toBe('');
    await c.copy('planted');
    board = 'mine';
    await c.clear();
    expect(board).toBe('mine');
    expect(lines.join()).not.toContain('planted');
  });
});
