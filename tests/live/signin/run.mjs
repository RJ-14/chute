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
export async function appSignsIn({ check, expect, until, js, setScript, modelCalls, temp, driver }) {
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
  const visit = async (name, fn) => {
    const browser = open(exe, temp, name, `${pages.top}/${name}`);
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
  await check('stops typing when the cursor moves away', () => visit('jump', async (seen) => {
    expect((await fill(seen, 'abcdefghij', { enter: true })).typed === 'stopped', 'typed everything');
    await new Promise((r) => setTimeout(r, 300));
    const { pass = '', thief = '', sent } = pages.typed['/jump'];
    expect(pass.length < 10 && thief.length <= 2 && !sent, `password field ${pass.length}, other field ${thief.length}, sent ${sent}`);
    console.log(`        ${pass.length} characters in the field, ${thief.length} beside it`);
  }));
  worker.dispose();
  pages.close();
}
