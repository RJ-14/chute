// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanOutgoing, sendWireRequest, setOutgoingFilter } from '../../src/main/ai/wire';
import { failedSnapshot } from '../../src/main/os/snapshot';
import { DOTS, Scrubber } from '../../src/main/identity/scrub';
import { CODE_KEY, DONE, edit, home, password, SECRET, SIGN_IN, signInSim, text, web } from './signInSim';

let sim: Awaited<ReturnType<typeof signInSim>> | undefined;
afterEach(() => (sim?.done(), (sim = undefined), setOutgoingFilter(undefined)));

/** Every way the planted password could show up in text. */
const shapes = (s: string) => [s, encodeURIComponent(s), new URLSearchParams([['', s]]).toString().slice(1), JSON.stringify(s).slice(1, -1), s.replace(/&/g, '&amp;').replace(/"/g, '&quot;'), JSON.stringify(JSON.stringify(s)).slice(3, -3)];

describe('a filled-in password stays inside', () => {
  it('is in no model request, event, record, answer or snapshot, also when the page shows it everywhere', async () => {
    // After signing in, the page repeats the password in its address, title, a heading and a field.
    const leaky = home(`https://example.com/home?p=${encodeURIComponent(SECRET)}`, text(`Your password is ${SECRET}`), edit('Password', { value: SECRET }));
    let code = '';
    const second = edit('Verification code', { onEnter: (d, v) => ((code = v), d.navigate({ ...leaky, title: `Hi ${SECRET}`, controls: [...leaky.controls, text(`Code ${v.slice(0, 3)} ${v.slice(3)}`)] }, 5)) });
    const window = web('https://example.com/login', [edit('Email'), password((d) => d.navigate({ url: 'https://example.com/2fa', controls: [second] }, 5))]);
    const told = { summary: 'Reading', done: true, actions: [], answer: 'Done.' };
    sim = await signInSim({ window, logins: [{ kind: 'login', title: 'Example', username: 'ada', password: SECRET, code: CODE_KEY, sites: [{ host: 'example.com' }] }], plans: [SIGN_IN, told, DONE], settings: { verifierEnabled: true } });
    const log = vi.spyOn(console, 'log'), error = vi.spyOn(console, 'error');
    const res = await sim.run();
    expect(res.status).toBe('completed');
    expect(code).toMatch(/^\d{6}$/);
    const snapshot = await sim.orchestrator.driver.inspectA11yTree();
    expect(snapshot.windowTitle).toBe(`Hi ${DOTS}`);
    const bytes = Buffer.from((sim.store as unknown as { db: { export(): Uint8Array } }).db.export()).toString('utf8');
    const everything = { model: sim.fetchFn.mock.calls.map((c) => String(c[1]?.body)), events: sim.events, result: res, snapshot, log: [log.mock.calls, error.mock.calls], bytes, stats: sim.store.getNerdStats(5) };
    expect(sim.calls.length).toBeGreaterThan(1);
    for (const [where, what] of Object.entries(everything)) {
      const said = typeof what === 'string' ? what : JSON.stringify(what);
      for (const shape of [...shapes(SECRET), code, `${code.slice(0, 3)} ${code.slice(3)}`, CODE_KEY]) expect(said.includes(shape), `${where} holds ${shape}`).toBe(false);
    }
  });

  it('no picture while filling in, and afterwards black where the password can be seen', async () => {
    const field = password(() => {});
    sim = await signInSim({ window: web('https://example.com/login', [edit('Email'), field]) });
    const { desktop, client } = sim;
    const shield = (sim.orchestrator as unknown as { rules: unknown }) && (await import('../../src/main/rules/shield')).Shield;
    const own = new shield(desktop, sim.orchestrator.rules, client);
    expect(await own.areas()).toEqual([]);
    const seen: unknown[] = [];
    const type = desktop.typeInto.bind(desktop);
    desktop.typeInto = async (r) => (seen.push(await own.areas()), type(r));
    const where = (await desktop.identify())!;
    await client.fill({ id: sim.ids[0], field: 'password', ref: field.id, hides: true, where, enter: false });
    expect(seen).toEqual([null]);
    expect(await own.areas()).toEqual([{ x: field.x, y: field.y, width: 200, height: 30 }]);
    // "Show password" makes it an ordinary field.
    field.password = false;
    expect(await own.areas()).toEqual([{ x: field.x, y: field.y, width: 200, height: 30 }]);
    const { inspectA11yTree } = desktop;
    desktop.inspectA11yTree = async () => failedSnapshot('win32', new Error('timed out'), Date.now());
    expect(await own.areas()).toBeNull();
    desktop.inspectA11yTree = inspectA11yTree;
    expect(await own.areas()).toHaveLength(1);
    client.scrub = async () => Promise.reject(new Error('late'));
    expect(await own.areas()).toBeNull();
  });

  it('when the check does not answer, nothing is sent', async () => {
    setOutgoingFilter(async () => Promise.reject(new Error('not checked')));
    const fetchFn = vi.fn();
    await expect(sendWireRequest({ protocol: 'chat', baseUrl: 'https://m.example', model: 'm', name: 'm', systemPrompt: '', userPrompt: SECRET, maxTokens: 9, jsonMode: false, lowEffort: false, signal: new AbortController().signal, timeouts: { firstByteMs: 9, idleMs: 9, totalMs: 9 } } as never, fetchFn as never)).rejects.toThrow('not checked');
    await expect(cleanOutgoing('x')).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('finds every shape, a long password by its beginning, and codes only as a whole', () => {
    const s = new Scrubber();
    s.remember(SECRET);
    for (const shape of shapes(SECRET).slice(0, 5)) expect(s.clean(`a ${shape} b`)).toBe(`a ${DOTS} b`);
    const long = 'x1Y2'.repeat(30);
    s.remember(long);
    expect(s.clean(long.slice(0, 80))).not.toContain('x1Y2x1Y2x1Y2');
    s.remember('482913');
    expect(s.clean('482913, 482 913 and 14829130')).toBe(`${DOTS}, ${DOTS} and 14829130`);
    s.remember('ab');
    expect(s.clean('ab cabs')).toBe(`${DOTS} cabs`);
    s.forget();
    expect(s.clean(SECRET)).toBe(SECRET);
  });
});
