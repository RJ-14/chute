/** Fills in local pages in a real browser through the real helper. Types, so only on a machine nobody is using. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PASS, signInPages } from './pages.mjs';

const CHROME = {
  win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'],
  linux: ['/opt/google/chrome/chrome', '/usr/lib/chromium/chromium'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
}[process.platform];

/** One profile for each page, so this process is the browser itself and ending it ends that window only. */
const open = (exe, temp, name, url) =>
  spawn(exe, [
    `--user-data-dir=${path.join(temp, `browser-${name}`)}`, '--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility', '--window-size=900,700', '--disable-sync',
    ...(process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : []), url,
  ], { stdio: 'ignore' });

/** The packaged app signs in: its vault, its question, its helper. `setScript` says what the model answers. */
export async function appSignsIn({ check, expect, until, js, setScript, modelCalls, temp, driver, mailbox }) {
  const exe = CHROME.find((c) => fs.existsSync(c));
  if (!exe) return console.log('  skipped: no Chrome here');
  const pages = await signInPages();
  const host = new URL(pages.top).host;
  const vault = async (r) => {
    const reply = await js(`window.chute.vault(${JSON.stringify(r)})`);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  };
  const task = async (name, answer) => {
    const from = modelCalls.length;
    let asked = 0;
    setScript(() => (asked++ === 0 ? { summary: 'Signing in', done: false, actions: [{ type: 'sign_in' }] } : { summary: 'Signed in', answer: 'You are signed in.', done: true, actions: [] }));
    const browser = open(exe, temp, name, `${pages.top}/account`);
    try {
      await until(async () => (await driver.identify().catch(() => null))?.fields.some((f) => f.kind === 'password'), 'the page did not open', 15_000);
      await js(`window.signIn = window.chute.sendCommand({ prompt: 'Sign in on this page', mode: 'hybrid', dryRun: false }).then((r) => (window.signedIn = r)); window.signedIn = null; true`);
      if (answer) {
        await until(() => js(`Boolean(document.querySelector('[aria-label="Signing in"]'))`), () => 'no question', 15_000);
        expect(!pages.typed['/account'], 'it typed before the yes');
        await js(`[...document.querySelectorAll('[aria-label="Signing in"] button')].find((b) => b.textContent === ${JSON.stringify(answer)}).click()`);
      }
      const res = await until(() => js('window.signedIn'), 'the task did not end', 40_000);
      return { res, calls: modelCalls.slice(from) };
    } finally {
      browser.kill();
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  let id;
  await check('signs in on a page in a real browser after one yes, and the model never sees the password', async () => {
    ({ id } = await vault({ do: 'add', item: { kind: 'login', title: 'Local page', username: 'ada@example.com', password: PASS, sites: [{ host }] } }));
    const { res, calls } = await task('app-1', 'Always here');
    const typed = pages.typed['/account'];
    expect(typed?.user === 'ada@example.com' && typed.pass === PASS && typed.tries === 1, `arrived: ${JSON.stringify({ ...typed, pass: typed?.pass?.length })}; ${JSON.stringify(res).slice(0, 600)}`);
    expect(res.answerText === 'You are signed in.', JSON.stringify(res).slice(0, 600));
    const said = JSON.stringify([calls.map((c) => c.user), res]);
    expect(calls.length === 2 && said.includes('a…@example.com') && said.includes('Your password is ••••'), 'the model did not get the cleaned page');
    expect(!said.includes('planted') && !said.includes('w0rd'), 'the password was sent');
  });
  await check('a wrong password is tried once, without a question where that was agreed', async () => {
    delete pages.typed['/account'];
    await vault({ do: 'change', id, patch: { password: 'no longer right' } });
    const { res } = await task('app-2');
    expect(/not accepted/.test(res.notSignedIn ?? '') && pages.typed['/account'].tries === 1, JSON.stringify({ why: res.notSignedIn, tries: pages.typed['/account']?.tries }));
  });
  await vault({ do: 'remove', id });
  await check('makes an account: fills in the form, terms yes and news no, and keeps the login', async () => {
    await vault({ do: 'savePerson', person: { label: 'Test', given: 'Ada', family: 'Lovelacé', email: 'ada@example.com' } });
    if (mailbox) await vault({ do: 'addMailbox', ...mailbox });
    setScript((_c) => (madeCalls++ === 0 ? { summary: 'Making an account', done: false, actions: [{ type: 'sign_up' }] } : { summary: 'Made', answer: 'Your account is there.', done: true, actions: [] }));
    let madeCalls = 0;
    const from = modelCalls.length;
    const browser = open(exe, temp, 'app-3', `${pages.top}/join`);
    const card = (code) => js(`(() => { const c = document.querySelector('[aria-label="Making an account"], [aria-label="Signing in"]'); if (!c) return false; ${code} })()`);
    try {
      await until(async () => (await driver.identify().catch(() => null))?.fields.length >= 5, 'the page did not open', 15_000);
      await js(`window.made = null; window.chute.sendCommand({ prompt: 'Make an account for me here', mode: 'hybrid', dryRun: false }).then((r) => (window.made = r)); true`);
      await until(() => card(`const b = [...c.querySelectorAll('button')].find((x) => x.textContent === 'Accept and make it'); b?.click(); return Boolean(b)`), 'no card', 15_000);
      await until(() => pages.typed['/join']?.sent, () => `not sent: ${Object.keys(pages.typed['/join'] ?? {})}`, 20_000);
      if (mailbox) await mailbox.send(`${host} code`, 'Your code is 482913');
      else {
        await until(() => js(`Boolean(document.querySelector('[aria-label="Signing in"] input'))`), 'no question for the code', 15_000);
        await js(`window.chute.vault({ do: 'hold', text: '482913' })`);
        await js(`(() => { const i = document.querySelector('[aria-label="Signing in"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '482913'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        await js(`document.querySelector('[aria-label="Signing in"] form').requestSubmit(); true`);
      }
      let asking = '';
      const res = await until(async () => {
        asking = await js(`document.querySelector('[role=dialog]')?.innerText ?? document.querySelector('[role=status]')?.innerText ?? ''`);
        return js('window.made');
      }, () => `the task did not end; on the screen: ${asking.replace(/\s+/g, ' ')}; typed: ${Object.keys(pages.typed['/joincode'] ?? {})}`, 40_000);
      const { given, family, user, pass, again, terms, news, wrong } = pages.typed['/join'];
      expect(!wrong, `pressed the button at the ${wrong}`);
      expect(given === 'Ada' && family === 'Lovelacé' && user === 'ada@example.com' && pass?.length === 20 && pass === again, JSON.stringify({ given, family, user, length: pass?.length, same: pass === again }));
      expect(terms === true && news === false, `terms ${terms}, news ${news}`);
      expect(pages.typed['/joincode']?.code === '482913', JSON.stringify([pages.typed['/joincode'], res.notSignedIn]));
      expect(res.answerText === 'Your account is there.', JSON.stringify(res).slice(0, 500));
      const kept = (await vault({ do: 'list' })).find((i) => i.sites[0]?.host === host);
      expect(kept && !kept.unconfirmed && kept.username === 'ada@example.com', JSON.stringify(kept));
      const said = JSON.stringify([modelCalls.slice(from).map((c) => c.user), res]);
      for (const secret of [pass, JSON.stringify(pass).slice(1, -1), 'Lovelac', 'ada@example.com', '482913']) expect(!said.includes(secret), `a detail was sent to the model: ${said.slice(Math.max(0, said.indexOf(secret) - 260), said.indexOf(secret) + 60).replaceAll(pass, 'PASSWORD')}`);
    } finally {
      browser.kill();
    }
  });
  pages.close();
}

export async function signInChecks({ check, expect, until, require, temp }) {
  const { NativeWorkerClient } = require(path.resolve('dist-main/main/os/workerClient.js'));
  const { helperCommand } = require(path.resolve('dist-main/main/os/helperCommand.js'));
  const exe = CHROME.find((c) => fs.existsSync(c));
  if (!exe) return console.log('  skipped: no Chrome here');
  const worker = new NativeWorkerClient('Sign-in', () => helperCommand(process.platform), 25_000);
  const pages = await signInPages();
  const identify = () => worker.send({ op: 'identify' }, 6000);
  const SECRET = 'pä$S w0rd#é';
  const visit = async (name, fn, profile = name) => {
    const browser = open(exe, temp, profile, `${pages.top}/${name}`);
    try {
      let seen;
      await until(async () => (seen = await identify().catch(() => null))?.page?.top === `${pages.top}/${name}` && seen.fields.some((f) => f.kind === 'password'), () => `saw ${JSON.stringify(seen)}`, 15_000);
      await fn(seen);
    } finally {
      browser.kill();
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  const fill = (seen, text, more = {}) => {
    const kind = more.kind ?? 'password';
    const expected = { app: seen.app.id, publisher: seen.app.publisher, ...seen.page, ...more.expect };
    return worker.send({ op: 'fill_secret', ref: seen.fields.find((f) => f.kind === kind).ref, text, expect: expected, password: kind === 'password', enter: Boolean(more.enter) }, 20_000);
  };

  await check('fills in a login exactly, and only on the page that was expected', () => visit('login', async (seen) => {
    expect(seen.app.browser && seen.app.publisher && !seen.disagree, JSON.stringify(seen));
    expect((await fill(seen, SECRET, { expect: { frame: 'https://bank.example/' } })).typed === 'stopped', 'typed for another page');
    expect((await fill(seen, SECRET, { expect: { publisher: 'Somebody else' } })).typed === 'stopped', 'typed in another program');
    expect(!pages.typed['/login'], 'something arrived');
    expect((await fill(seen, 'ada@example.com', { kind: 'text' })).typed === 'all', 'no username');
    expect((await fill(seen, SECRET, { enter: true })).typed === 'all', 'no password');
    await until(() => pages.typed['/login']?.sent, 'not sent');
    expect(pages.typed['/login'].user === 'ada@example.com' && pages.typed['/login'].pass === SECRET, `other text arrived: ${JSON.stringify(pages.typed['/login'])}`);
  }));
  await check('tells a frame from the page around it', () => visit('frame', async (seen) => expect(seen.page.frame === `${pages.frame}/login`, JSON.stringify(seen.page))));
  await check('a page cannot pose as another site', async () => {
    for (const name of ['fake', 'pose']) await visit(name, async (seen) => expect(!JSON.stringify(seen.page).includes('bank') && (name === 'fake' || seen.disagree || seen.page.frame === `${pages.top}/pose`), JSON.stringify(seen)));
  });
  await check('stops typing when the cursor moves away', async () => {
    // It is a race with the browser, so one time says little.
    for (const time of [1, 2, 3]) {
      delete pages.typed['/jump'];
      await visit('jump', async (seen) => {
        expect((await fill(seen, 'abcdefghij', { enter: true })).typed === 'stopped', 'typed everything');
        await new Promise((r) => setTimeout(r, 300));
        const { pass = '', thief = '', sent } = pages.typed['/jump'];
        expect(pass.length < 10 && thief.length <= 2 && !sent, `password field ${pass.length}, other field ${thief.length}, sent ${sent}`);
        console.log(`        ${pass.length} characters in the field, ${thief.length} beside it`);
      }, `jump-${time}`);
    }
  });
  worker.dispose();
  pages.close();
}
