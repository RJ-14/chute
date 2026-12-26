/** Fills in local pages in a real browser through the real helper. Types, so only on a machine nobody is using. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { signInPages } from './pages.mjs';

const CHROME = {
  win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'],
  linux: ['/opt/google/chrome/chrome', '/usr/lib/chromium/chromium'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
}[process.platform];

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
    // One profile for each page, so this process is the browser itself and ending it ends that window only.
    const args = [`--user-data-dir=${path.join(temp, `browser-${name}`)}`, '--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility', '--window-size=900,700', '--disable-sync'];
    const browser = spawn(exe, [...args, ...(process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : []), `${pages.top}/${name}`], { stdio: 'ignore' });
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
    expect(pages.typed['/login'].user === 'ada@example.com' && pages.typed['/login'].pass === SECRET, 'other text arrived');
  }));
  await check('tells a frame from the page around it', () => visit('frame', async (seen) => expect(seen.page.frame === `${pages.frame}/login`, JSON.stringify(seen.page))));
  await check('a page cannot pose as another site', async () => {
    for (const name of ['fake', 'pose']) await visit(name, async (seen) => expect(!JSON.stringify(seen.page).includes('bank') && (name === 'fake' || seen.disagree), JSON.stringify(seen)));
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
