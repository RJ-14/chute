// Live test on a real desktop: part 1 operates a window through the OS driver, part 2 runs the packaged app
// with a scripted model. It takes over mouse and keyboard, so it only runs with CHUTE_LIVE=1 (CI does).
// `--observe-only` never sends input and is safe on a computer someone is using.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { appSignsIn, signInChecks } from './signin/run.mjs';

const require = createRequire(import.meta.url);
const observeOnly = process.argv.includes('--observe-only');
if (!observeOnly && process.env.CHUTE_LIVE !== '1') {
  console.error('This test moves the mouse and types. Set CHUTE_LIVE=1 on a machine nobody is using.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const timings = [];
/** A step that waits for an answer nobody gives has to fail, not hold up everything until the job is stopped. */
const CHECK_LIMIT = 120_000;
async function check(name, fn) {
  const at = performance.now();
  let limit;
  try {
    await Promise.race([fn(), new Promise((_r, reject) => (limit = setTimeout(async () => reject(new Error(`not finished after ${CHECK_LIMIT / 1000} s${await onScreen()}`)), CHECK_LIMIT)))]);
    results.push(true);
    console.log(`  ok    ${name} (${Math.round(performance.now() - at)} ms)`);
  } catch (err) {
    results.push(false);
    console.log(`  FAIL  ${name}: ${err.message}`);
  } finally {
    clearTimeout(limit);
  }
}
/** What Chute shows, once it runs: usually the question it waits for. */
let onScreen = async () => '';
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
async function until(fn, msg, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(typeof msg === 'function' ? msg() : msg);
    await sleep(40);
  }
}
async function timed(label, fn, runs = 10) {
  const all = [];
  for (let i = 0; i < runs; i++) {
    const at = performance.now();
    await fn();
    all.push(performance.now() - at);
  }
  all.sort((a, b) => a - b);
  timings.push(`${label}: median ${all[runs >> 1].toFixed(0)} ms, slowest ${all.at(-1).toFixed(0)} ms`);
}

// ---------------------------------------------------------------- fixture + scripted model, one server
let state = {};
const modelCalls = [];
let script = () => ({ summary: 'nothing', done: true, actions: [] });
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  if (req.url === '/state') {
    state = JSON.parse(body);
    res.writeHead(200, { 'access-control-allow-origin': '*' }).end();
  } else if (req.url.endsWith('/chat/completions')) {
    const { messages } = JSON.parse(body);
    const parts = messages[1].content;
    const user = typeof parts === 'string' ? parts : parts.map((p) => p.text ?? '').join('');
    const call = { user, image: Array.isArray(parts) && parts.find((p) => p.image_url)?.image_url.url, at: performance.now() };
    modelCalls.push(call);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const piece of JSON.stringify(script(call, modelCalls.length)).match(/[\s\S]{1,40}/g)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
    }
    res.end('data: [DONE]\n\n');
  } else res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();

const sandbox = process.platform === 'linux' ? ['--no-sandbox'] : [];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-live-'));
const children = [];
const start = (cmd, args) => {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (child.log = (child.log + d).slice(-4000)));
  children.push(child);
  return child;
};
const fixture = start(require('electron'), [path.resolve('tests/live/fixture/main.cjs'), `--report-port=${port}`, `--user-data-dir=${path.join(temp, 'fixture')}`, ...sandbox]);
await until(() => state.box, () => `fixture did not start: ${fixture.log}`, 30_000);
await sleep(800);

// ---------------------------------------------------------------- part 1: the driver
console.log(`\nDriver on ${process.platform}`);
const { createOSDriver } = require(path.resolve('dist-main/main/os/driver.js'));
const driver = createOSDriver();
const act = (a) => driver.execute(a);
let snap;
const node = (name) => snap.nodes.find((n) => n.name === name);
const at = (name) => {
  const n = node(name);
  if (!n) throw new Error(`"${name}" is not in the tree: ${snap.nodes.map((x) => `${x.role}:${x.name}`).join(', ')}`);
  return { x: n.bounds.x + n.bounds.width / 2, y: n.bounds.y + n.bounds.height / 2 };
};
const main = process.platform === 'darwin' ? 'cmd' : 'ctrl';

await check('helper starts', () => driver.warmUp());
await check('permissions', async () => console.log(`        ${JSON.stringify(await driver.permissions())}`));
await check('sees the window, its fields and its button', async () => {
  await until(async () => {
    snap = await driver.inspectA11yTree();
    return node('Save form') && node('Full name');
  }, () => `error=${snap.error} denied=${snap.accessibilityDenied} title=${snap.windowTitle} nodes=${snap.nodes.map((n) => `${n.role}:${n.name}`).join(', ')}`, 15_000);
  expect(snap.windowTitle.includes('Chute Fixture'), `title is ${snap.windowTitle}`);
  expect(node('Save form').role === 'Button' && node('Full name').role === 'Edit', 'roles differ from the shared names');
  expect(snap.isForeground && snap.windowBounds, 'no foreground window bounds');
});
await timed('inspect', () => driver.inspectA11yTree());
await timed('fingerprint', () => driver.fingerprint(), 20);

await check('lists the apps, and knows whether something keeps the screen on', async () => {
  const [apps, awake] = [await driver.listApps(), await driver.keepsAwake()];
  console.log(`        ${apps.length} apps, screen kept on: ${awake}`);
  expect(apps.some((a) => /electron/i.test(a)), `apps: ${apps.join(', ')}`);
});

if (!observeOnly) {
  await check('click lands on the button', async () => {
    await act({ type: 'click', ...at('Save form') });
    await until(() => state.clicks === 1, () => `clicks=${state.clicks}`);
  });
  await check('double click is one double click', async () => {
    await act({ type: 'click', ...at('Save form'), button: 'double' });
    await until(() => state.doubles === 1, () => `doubles=${state.doubles}`);
  });
  await check('types short text and presses keys by name', async () => {
    await act({ type: 'click', ...at('Full name') });
    await act({ type: 'type', text: 'Ada Lovelace-7', pressEnter: true });
    await until(() => state.name === 'Ada Lovelace-7', () => `name=${state.name}`);
    for (const k of ['ArrowLeft', 'Home', 'Escape', 'Tab']) await act({ type: 'hotkey', keys: [k] });
    await until(() => ['Enter', 'ArrowLeft', 'Home', 'Escape', 'Tab'].every((k) => state.keys.includes(k)), () => `keys=${state.keys}`);
  });
  const long = 'Regel één: brood, ei & thee ☕\nLine two is long enough to be pasted';
  await check('types long, multi-line and accented text exactly', async () => {
    await act({ type: 'click', ...at('Message') });
    await act({ type: 'type', text: long });
    await until(() => state.message === long, () => `message=${JSON.stringify(state.message)}`);
  });
  await check('shortcut replaces the text; clipboard round trip', async () => {
    await act({ type: 'hotkey', keys: [main, 'a'] });
    await act({ type: 'clipboard_write', text: 'from clipboard' });
    await act({ type: 'hotkey', keys: [`${main}+v`] });
    await until(() => state.message === 'from clipboard', () => `message=${JSON.stringify(state.message)}`);
  });
  await check('scrolls down under the pointer', async () => {
    const [bx, by] = state.box.list;
    const [sx, sy] = state.box.save;
    const save = at('Save form');
    const scale = node('Save form').bounds.width / 320;
    await act({ type: 'scroll', x: save.x + (bx - sx) * scale, y: save.y + (by - sy) * scale, deltaY: 360 });
    await until(() => state.scroll > 60, () => `scrollTop=${state.scroll}`);
  });
  await check('drags in separate steps, and lets go', async () => {
    const from = at('Full name');
    const seen = state.drag.length;
    await driver.pointer({ phase: 'down', ...from });
    for (const i of [1, 2, 3]) {
      await driver.pointer({ phase: 'move', x: from.x + i * 12, y: from.y });
      await sleep(60);
    }
    await until(() => state.drag.slice(seen).includes('move'), () => `drag=${state.drag.slice(seen)}`);
    expect(!state.drag.slice(seen).includes('up'), 'let go too early');
    await driver.pointer({ phase: 'up', x: from.x + 40, y: from.y });
    await until(() => state.drag.at(-1) === 'up', () => `drag=${state.drag.slice(seen)}`);
    expect(state.drag[seen] === 'down', `drag=${state.drag.slice(seen)}`);
  });
  await check('the fingerprint changes when the page does', async () => {
    const before = (await driver.fingerprint()).value;
    await act({ type: 'click', ...at('Save form') });
    await until(async () => (await driver.fingerprint()).value !== before, 'fingerprint stayed the same');
  });
  await check('a copied secret is marked for clipboard histories, and cleared only by its own mark', async () => {
    const { SecretClipboard } = require(path.resolve('dist-main/main/identity/clipboard.js'));
    const board = new SecretClipboard();
    const pasted = async () => {
      await act({ type: 'click', ...at('Message') });
      await act({ type: 'hotkey', keys: [main, 'a'] });
      await act({ type: 'hotkey', keys: ['delete'] });
      await until(() => state.message === '', () => `message=${state.message}`);
      await act({ type: 'hotkey', keys: [main, 'v'] });
      await sleep(400);
      return state.message;
    };
    await board.copy('planted-secret');
    expect((await pasted()) === 'planted-secret', `pasted ${state.message}`);
    if (process.platform === 'win32') {
      const formats = execFileSync('powershell', ['-NoProfile', '-STA', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Clipboard]::GetDataObject().GetFormats() -join ","'], { encoding: 'utf8' });
      expect(/ExcludeClipboardContentFromMonitorProcessing/.test(formats) && /CanIncludeInClipboardHistory/.test(formats), `formats: ${formats}`);
    }
    await board.clear();
    expect((await pasted()) === '', `still there: ${state.message}`);
    await board.copy('planted-secret');
    // The next program that copies something must not have to wait for the one before.
    const began = performance.now();
    await act({ type: 'clipboard_write', text: 'mine' });
    expect(performance.now() - began < 1500, `the next copy waited ${Math.round(performance.now() - began)} ms`);
    await board.clear();
    expect((await pasted()) === 'mine', `pasted ${state.message}`);
    board.dispose();
  });
  await timed('click round trip', () => act({ type: 'click', ...at('Save form') }));
  await check('refuses to click outside the screen', async () => {
    const error = await act({ type: 'click', x: 99_999, y: 99_999 }).then(() => null, (e) => e);
    expect(process.platform === 'linux' || error, 'no error');
  });
  await check('an unknown app gives a clear error', async () => {
    const error = await act({ type: 'focus_window', appName: 'no-such-app-xyz' }).then(() => null, (e) => e);
    expect(/matches|find application/.test(error?.message ?? ''), `error=${error?.message}`);
  });
}
driver.dispose();
if (!observeOnly) await signInChecks({ check, expect, until, require, temp });

// ---------------------------------------------------------------- part 2: the packaged app
const candidates = {
  darwin: ['release/mac-arm64/Chute.app/Contents/MacOS/Chute', 'release/mac/Chute.app/Contents/MacOS/Chute', 'release/mac-universal/Chute.app/Contents/MacOS/Chute'],
  win32: ['release/win-unpacked/Chute.exe'],
  linux: ['release/linux-unpacked/chute', 'release/linux-unpacked/Chute'],
}[process.platform];
const exe = candidates.map((c) => path.resolve(c)).find((c) => fs.existsSync(c));

if (exe) {
  console.log('\nPackaged app');
  const debugPort = 9333;
  const chute = start(exe, [`--user-data-dir=${path.join(temp, 'chute')}`, `--remote-debugging-port=${debugPort}`, ...sandbox]);
  let socket;
  let id = 0;
  const waiting = new Map();
  const js = (expression) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
  onScreen = () => Promise.race([js('document.body.innerText').then((t) => `; on the screen: ${t.replace(/\s+/g, ' ').slice(0, 600)}`), sleep(5000).then(() => '; the window does not answer')]).catch(() => '');
  await check('starts and shows its window', async () => {
    const target = await until(async () => {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json`).then((r) => r.json(), () => []);
      return list.find((t) => t.type === 'page' && t.url.endsWith('index.html'));
    }, () => `no window: ${chute.log}`, 40_000);
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => socket.on('open', r).on('error', j));
    socket.on('message', (raw) => {
      const m = JSON.parse(raw);
      const w = waiting.get(m.id);
      if (!w) return;
      const failure = m.result?.exceptionDetails;
      if (failure) w.reject(new Error(failure.exception?.description ?? failure.text));
      else w.resolve(m.result?.result?.value);
    });
    await until(() => js('Boolean(window.chute && document.querySelector("input"))'), 'HUD did not render', 15_000);
  });
  await check('is configured through its own settings', async () => {
    await js(`(async () => {
      await window.chute.configureProvider({ id: 'custom-openai', model: 'scripted-vision', baseUrl: 'http://127.0.0.1:${port}/v1' });
      await window.chute.setFailoverChain([{ providerId: 'custom-openai', model: 'scripted-vision', enabled: true }]);
      await window.chute.updateSettings({ activeProvider: 'custom-openai', dryRun: ${observeOnly}, voiceFeedback: false, autoUpdateEnabled: false, analyticsEnabled: false, mcpServerEnabled: false, verifierEnabled: false, setupDone: true, tour: 'done', level: 'permissive', autoOrbMode: false });
    })()`);
    // As after a restart: the page reads its settings afresh.
    await js('window.before = true; setTimeout(() => location.reload(), 30)');
    await until(() => js('!window.before && Boolean(window.chute && document.querySelector("[data-morph=bar] input"))'), 'HUD did not come back', 15_000);
    await sleep(500);
  });
  await check('rolls up into the orb and comes back to the same place', async () => {
    const box = () => js('[screenX, screenY, outerWidth, outerHeight].join()');
    const orb = 'document.querySelector("[aria-label^=\'Chute Orb\']")';
    const settled = async () => {
      let last;
      return until(async () => {
        const now = await box();
        const same = now === last;
        last = now;
        await sleep(150);
        return same && now;
      }, 'the window keeps moving');
    };
    const bar = await settled();
    await js(`${orb}.click()`);
    await until(() => js('document.querySelector("[data-morph=orb]") && outerWidth < 200'), 'no orb');
    const small = await settled();
    expect(small !== bar, 'the window did not move');
    await js(`${orb}.click()`);
    await until(() => js('document.querySelector("[data-morph=bar] input") && outerWidth > 700'), 'no bar');
    const back = (await settled()).split(',').map(Number);
    const off = bar.split(',').map((v, i) => Math.abs(v - back[i]));
    expect(Math.max(...off) <= 2, `was ${bar}, is ${back}`);
  });
  const idOf = (user, name) => {
    // UI Nodes [id,role,name,...]: all on one line of the prompt.
    const nodes = JSON.parse(/^UI Nodes \[[^\]]*\]: (.*)$/m.exec(user)?.[1] ?? '[]');
    const node = nodes.find((n) => n[2] === name);
    if (!node) throw new Error(`"${name}" was not sent to the model: ${user.slice(-1500)}`);
    return node[0];
  };
  let scriptError;
  script = ({ user }, n) => {
    try {
      if (n === 1) return { summary: 'Filling in the name', done: false, actions: [{ type: 'click', elementId: idOf(user, 'Full name') }, { type: 'hotkey', keys: [main, 'a'] }, { type: 'type', text: 'Grace Hopper' }] };
      if (n === 2) return { summary: 'Saving', done: false, actions: [{ type: 'click', elementId: idOf(user, 'Save form') }] };
      return { summary: 'Saved', answer: `Seen: ${/Active Window: "([^"]*)"/.exec(user)?.[1]}`, done: true, actions: [] };
    } catch (err) {
      scriptError ??= err;
      return { summary: 'failed', done: true, actions: [], answer: err.message };
    }
  };
  await check('carries out a three-step task in another window', async () => {
    const began = performance.now();
    const res = await js(`window.chute.sendCommand({ prompt: 'Fill in Grace Hopper and save the form', mode: 'hybrid', dryRun: ${observeOnly} })`);
    const total = performance.now() - began;
    if (scriptError) throw scriptError;
    expect(res.status === 'completed', JSON.stringify(res));
    timings.push(`whole task with an instant model: ${total.toFixed(0)} ms in ${modelCalls.length} model calls`);
    const trace = await js('window.chute.getNerdStats(1).then((s) => s.recentRuns[0].reasoningTrace.map((t) => t.timing))');
    for (const [i, t] of trace.entries()) timings.push(`  step ${i + 1}: ${JSON.stringify(t)}`);
    if (observeOnly) return;
    if (state.name !== 'Grace Hopper') {
      const actions = await js(`window.chute.listActionsForSession(${JSON.stringify(res.sessionId)})`);
      const did = actions.map((a) => `${JSON.stringify(a.payload)} ${a.status} ${a.error ?? ''}`).join('\n        ');
      const typedHere = await js('document.activeElement?.value');
      throw new Error(`name=${state.name} clicks=${state.clicks} keys=${state.keys.slice(-12)} in Chute's own field: ${typedHere}\n        ${did}\n        answer=${res.answerText}`);
    }
    expect(/Saved Grace Hopper/.test(res.answerText), `answer=${res.answerText}`);
  });
  await check('a reminder comes on time and can be answered', async () => {
    const made = await js(`window.chute.proposeAutomation({ trigger: { kind: 'once', at: Date.now() + 2000 }, conditions: [], steps: [{ do: 'remind', text: 'Water the plants' }], oneTime: true, sendTo: [] })`);
    expect(made.startedId, JSON.stringify(made));
    await until(() => js('document.querySelector("[aria-label=Reminder]")?.textContent.includes("Water the plants")'), 'no reminder');
    await js('[...document.querySelectorAll("[aria-label=Reminder] button")].find((b) => b.textContent === "Done").click()');
    await until(() => js('window.chute.getAutomations().then((s) => s.cards.length === 0 && s.automations[0].runs[0].state === "done")'), 'not finished');
  });
  await check('keeps logins in a vault that runs in its own process', async () => {
    const vault = (r) => js(`window.chute.vault(${JSON.stringify(r)})`);
    const made = await vault({ do: 'create', secret: 'seven purple tea kettles' });
    expect(made.ok && /^([A-Z2-7]{4}-){7}/.test(made.data), JSON.stringify(made));
    await vault({ do: 'add', item: { kind: 'login', title: 'Live', username: 'ada-was-here', password: 'planted-live-pass' } });
    await vault({ do: 'lock' });
    expect(!(await vault({ do: 'list' })).ok, 'it answers while it is locked');
    expect((await vault({ do: 'unlock', secret: made.data })).ok, 'the recovery code does not open it');
    const list = await vault({ do: 'list' });
    expect(list.data?.[0].title === 'Live' && !JSON.stringify(list).includes('planted'), JSON.stringify(list));
    const dir = path.join(temp, 'chute', 'identities');
    expect(!fs.readdirSync(dir).some((f) => /planted|Live|ada-was/.test(fs.readFileSync(path.join(dir, f), 'latin1').replace(/[A-Za-z0-9+/=]{40,}/g, ''))), 'readable text in the vault file');
  });
  if (!observeOnly) {
    const eyes = createOSDriver();
    await appSignsIn({ check, expect, until, js, modelCalls, temp, driver: eyes, setScript: (fn) => (script = fn) });
    eyes.dispose();
  }
  await check('the model got a real screenshot', async () => {
    const access = await js('window.chute.getPermissions()');
    if (!process.env.CI && !process.env.CHUTE_NEEDS_SCREEN && !access.screen) return console.log('        skipped: no Screen Recording permission here');
    const image = modelCalls[0]?.image;
    expect(image?.startsWith('data:image/jpeg;base64,'), `image=${String(image).slice(0, 40)}`);
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync(`test-results/model-view-${process.platform}.jpg`, Buffer.from(image.split(',')[1], 'base64'));
    // The test window is white. A picture of only Chute's own overlay, or a black one, is not a view of the screen.
    const white = await js(`(async () => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(image.split(',')[1])}), (c) => c.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
      canvas.drawImage(picture, 0, 0);
      const { data } = canvas.getImageData(0, 0, picture.width, picture.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) count++;
      return count / (data.length / 4);
    })()`);
    expect(white > 0.02, `the test window is not in the picture: ${(white * 100).toFixed(2)}% is white`);
  });
  socket?.close();
} else if (process.env.CI) {
  results.push(false);
  console.log('  FAIL  no packaged app in release/');
}

for (const c of children) c.kill();
server.close();
server.closeAllConnections();
await sleep(500);
fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`\nTimings\n  ${timings.join('\n  ')}`);
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
