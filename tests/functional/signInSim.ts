import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultClient, VaultProcess } from '../../src/main/identity/client';
import { Envelope, FromVault, serve } from '../../src/main/identity/serve';
import { Mail, TextMessage } from '../../src/main/identity/confirm';
import { sameOn, SignInDeps } from '../../src/main/identity/pages';
import { SignIn } from '../../src/main/identity/signIn';
import { SignUp } from '../../src/main/identity/signUp';
import { Person, PERSON_KEYS } from '../../src/shared/person';
import { IdentityVault } from '../../src/main/identity/vault';
import { setOutgoingFilter } from '../../src/main/ai/wire';
import { RuleBook } from '../../src/main/rules/ruleBook';
import { ItemInput, ItemView, VaultRequest } from '../../src/shared/identity';
import { AppSettings, SessionStreamEvent, SignInAsk } from '../../src/shared/types';
import { ModelReply, SimControl, SimDesktop, SimWindow, startSim } from './simDesktop';

export const MASTER = 'seven purple tea kettles';
export const SECRET = 'planted "pä$s" & w0rd';
export const CODE_KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

let n = 0;
export const edit = (name: string, more: Partial<SimControl> = {}): SimControl => ({ id: `f${++n}`, role: 'Edit', name, x: 100, y: 100 + 40 * n, width: 200, ...more });
export const password = (onEnter: SimControl['onEnter'], more: Partial<SimControl> = {}) => edit('Password', { password: true, onEnter, ...more });
export const text = (name: string): SimControl => ({ id: `t${++n}`, role: 'Text', name, x: 10, y: 10 });
export const web = (url: string, controls: SimControl[], more: Partial<SimWindow> = {}): SimWindow => ({ app: 'Chrome', title: 'Page', url, controls, ...more });
export const home = (url = 'https://example.com/home', ...more: SimControl[]) => ({ url, title: 'Home', controls: [text('Welcome'), ...more] });
export const loginPage = (url = 'https://example.com/login', next = home()) =>
  web(url, [edit('Email'), password((d, v) => (v === SECRET ? d.navigate(next, 5) : d.navigate({ controls: d.front.controls.map((c) => ({ ...c, value: c.password ? '' : c.value })) }, 5)))]);

export const SIGN_IN = { summary: 'Signing in', done: false, actions: [{ type: 'sign_in' }] };
export const DONE = { summary: 'Done', done: true, actions: [], answer: 'Signed in.' };

type Answer = string | ((q: SignInAsk, page: (r: VaultRequest) => Promise<unknown>) => string | Promise<string>);

/** The engine, the vault process and a desktop with login pages, all real but the screen and the model. */
export async function signInSim(o: { window: SimWindow; logins?: ItemInput[]; answers?: Partial<Record<SignInAsk['step'], Answer>>; locked?: boolean; noVault?: boolean; plans?: ModelReply[]; settings?: Partial<AppSettings>; prepare?: (rules: RuleBook) => void; mail?: () => Mail[] | Promise<Mail[]>; texts?: () => TextMessage[] | undefined; onOpen?: (url: string, d: SimDesktop) => void }) {
  let clock = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-signin-'));
  const desktop = new SimDesktop([o.window], 'win32', 5);
  const fork = (): VaultProcess => {
    let toVault: (m: Envelope) => void = () => {};
    const toMain: Array<(m: FromVault) => void> = [];
    serve(
      new IdentityVault(dir, Date.now, { N: 2 ** 10, r: 8, p: 1 }),
      { on: (fn) => (toVault = fn), send: (m) => setImmediate(() => toMain.forEach((f) => f(structuredClone(m)))) },
      { now: Date.now, every: () => {}, clipboard: { copy: async () => {}, clear: async () => {}, warmUp: () => {} }, fetch: (async () => new Response('')) as never, typeInto: (r) => desktop.typeInto(r), sleep: async () => {}, mail: { recent: async (_box, _since) => o.mail?.() ?? [], check: async () => {} }, texts: async () => o.texts?.() },
    );
    return { postMessage: (m) => setImmediate(() => toVault(structuredClone(m))), on: (event: string, fn: never) => event === 'message' && toMain.push(fn), kill: () => true };
  };
  const client = new VaultClient(fork, () => 10);
  const page = async (r: VaultRequest) => {
    const reply = await client.fromPage(r);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data as never;
  };
  const ids: string[] = [];
  if (!o.noVault) {
    await page({ do: 'create', secret: MASTER });
    for (const item of o.logins ?? [{ kind: 'login', title: 'Example', username: 'ada@example.com', password: SECRET, sites: [{ host: 'example.com' }] }]) ids.push(((await page({ do: 'add', item })) as ItemView).id);
    if (o.locked) await page({ do: 'lock' });
  }
  const events: SessionStreamEvent[] = [];
  const asked: SignInAsk[] = [];
  const ask = async <T>(r: Parameters<VaultClient['ask']>[0]): Promise<T> => {
    const reply = await client.ask(r);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data as T;
  };
  const names = async () => (await sim.orchestrator.driver.inspectA11yTree()).nodes;
  const deps: SignInDeps = {
    identify: () => desktop.identify(),
    names,
    press: async (what) => {
      const c = sameOn(await names(), what);
      if (c) await desktop.execute({ type: 'click', x: c.bounds.x + 2, y: c.bounds.y + 2 });
    },
    rule: (places) => sim.orchestrator.rules.signInAt(places),
    vault: { state: () => ask({ do: 'state' }), logins: () => ask({ do: 'list' }), fill: (r) => client.fill(r), allow: async (id, where) => void (await ask({ do: 'allow', id, where })), confirmed: async (id) => void (await ask({ do: 'confirmed', id })) },
    sleep: async () => (await new Promise((r) => setTimeout(r, 2)), desktop.waited()),
  };
  const signIn = new SignIn(deps);
  const opened: string[] = [];
  const signUp = new SignUp({
    ...deps, now: () => (clock += 3000),
    open: async (url) => (opened.push(url), o.onOpen?.(url, desktop)),
    enter: () => desktop.execute({ type: 'hotkey', keys: ['return'] }),
    vault: {
      ...deps.vault,
      people: async () => (await ask<Person[]>({ do: 'people' })).map((p) => ({ id: p.id, label: p.label, has: PERSON_KEYS.filter((k) => p[k]) })),
      begin: (r) => ask({ do: 'begin', ...r }), confirmation: (r) => ask({ do: 'confirmation', ...r }),
    },
  });
  const sim = await startSim({
    desktop, plans: o.plans ?? [SIGN_IN, DONE], settings: o.settings, secrets: client,
    hooks: {
      signIn: (r) => signIn.run(r),
      signUp: (r) => signUp.run(r),
      scrub: async (t) => (await client.scrub([t]))[0],
      onSessionEvent: (e) => {
        events.push(structuredClone(e));
        const q = e.pendingQuestion;
        if (q?.kind !== 'signin' || !q.signIn) return;
        asked.push(q.signIn);
        desktop.chuteInFront = true;
        const answer = o.answers?.[q.signIn.step] ?? 'yes';
        if (answer === 'wait') return;
        void Promise.resolve(typeof answer === 'function' ? answer(q.signIn, page) : answer).then((a) => sim.orchestrator.answerQuestion(q.id, a));
      },
    },
  });
  o.prepare?.(sim.orchestrator.rules);
  setOutgoingFilter(async (t) => (await client.scrub([t]))[0]);
  const run = (prompt = 'Sign in', more = {}) => sim.orchestrator.runCommand({ prompt, dryRun: false, ...more });
  return { ...sim, desktop, client, page, ids, asked, opened, events, run, signIn, done: () => (setOutgoingFilter(undefined), fs.rmSync(dir, { recursive: true, force: true })) };
}
