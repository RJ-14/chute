// The real windows of an extension, the bar and the question, with a pretend mouse. Moves and types nothing.
// `node_modules/.bin/electron tests/live/extension/main.cjs` after `pnpm build`.
const { app, BrowserWindow, globalShortcut, screen } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
const built = (name) => require(path.join(root, 'dist-main', name));
const { ExtensionHost, registerExtensionScheme } = built('main/extensions/host.js');
const { ExtensionService } = built('main/extensions/service.js');
const { SessionBar, DISCONNECT_KEYS } = built('main/extensions/sessionBar.js');
const { openBarWindow } = built('main/extensions/barWindow.js');
const { loadExtension, signedText } = built('main/extensions/loader.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-extension-'));
app.setPath('userData', path.join(temp, 'data'));
registerExtensionScheme();
app.dock?.hide();
// The question closes its window, and the test goes on.
app.on('window-all-closed', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
async function check(name, work) {
  try {
    const note = await Promise.race([work(), sleep(10_000).then(() => Promise.reject(new Error('not finished after 10 s')))]);
    console.log(`  ok    ${name}${note ? ` (${note})` : ''}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}: ${err.message}`);
  }
}
const expect = (ok, why) => {
  if (!ok) throw new Error(typeof why === 'string' ? why : JSON.stringify(why));
};
async function until(find) {
  for (let i = 0; i < 100; i++) {
    const found = await find();
    if (found) return found;
    await sleep(50);
  }
  throw new Error('it did not happen');
}

app.whenReady().then(async () => {
  const dir = path.join(temp, 'sample');
  fs.cpSync(path.join(__dirname, 'sample'), dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id: 'sample', name: 'Sample', version: '1.0.0', api: 1, connect: [], links: [], settingsPage: 'index.html' }));
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const files = new Map(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  fs.writeFileSync(path.join(dir, 'signature'), crypto.sign(null, signedText(files), privateKey).toString('base64'));
  const key = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');

  let devices = [];
  let on = true;
  const mouse = [];
  const preload = (name) => path.join(root, 'dist-main/preload', name);
  const bar = new SessionBar({
    open: (state, heard) => openBarWindow(state, heard, preload('sessionBar.js'), (win) => win.loadFile(path.join(root, 'dist-renderer/session-bar.html'))),
    register: (keys, fn) => globalShortcut.register(keys, fn),
    unregister: (keys) => globalShortcut.unregister(keys),
  });
  const service = new ExtensionService({
    load: () => loadExtension(dir, key),
    createHost: (ext, gate, died) => new ExtensionHost(ext, gate, died, preload('extension.js')),
    bar,
    settings: { on: () => on, setOn: (v) => (on = v), devices: () => devices, saveDevices: (d) => (devices = d) },
    changed: () => {},
    gate: {
      busy: () => false, run: async () => ({ status: 'idle' }), note: () => true, stop: () => {}, undo: async () => ({ ok: true, message: '' }), answer: () => true,
      perform: async (a) => void mouse.push(a), pointer: async (s) => void mouse.push(s),
      screens: () => screen.getAllDisplays().map((d) => ({ id: String(d.id), name: d.label, width: d.size.width, height: d.size.height })),
      toScreen: (_id, x, y) => ({ x, y }), previewOnly: () => false, covered: () => false, ownKeys: () => false, transcribe: async () => '', scrub: async (t) => t,
      secrets: { keys: () => [], get: () => undefined, set: async () => {} }, openLink: () => {},
    },
  });
  service.begin();
  const pages = () => BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().startsWith('chute-extension://'));
  const small = (kind) => until(async () => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('session-bar.html') && x.isVisible());
    return w && (await w.webContents.executeJavaScript('document.body.innerText')).includes(kind) && w;
  });
  const page = await until(() => pages().find((w) => !w.webContents.isLoading()));
  const js = (code) => page.webContents.executeJavaScript(code, true);
  const ask = (r) => js(`chute.ask(${JSON.stringify(r)})`);
  // A moment later: the button closes its own window, and then this call would never get its answer.
  const press = (w, name) => w.webContents.executeJavaScript(`{ const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)}); setTimeout(() => button.click(), 50); Boolean(button); }`)
    .then((found) => expect(found, `no button "${name}"`));
  const picture = async (w, name) => process.env.CHUTE_PICTURES && fs.writeFileSync(path.join(process.env.CHUTE_PICTURES, name), (await w.webContents.capturePage()).toPNG());

  await check('is locked in: no Node, camera, other addresses, windows or clipboard', async () => {
    const { camera, ...seen } = await js('limits()');
    // Without a camera, as on a server, Chromium says that before it asks for permission.
    expect(['NotAllowedError', 'NotFoundError'].includes(camera), `camera: ${camera}`);
    expect(JSON.stringify(seen) === JSON.stringify({ node: 'undefined undefined', elsewhere: 'TypeError', local: 'TypeError', opened: false, clipboard: 'NotAllowedError' }), seen);
  });
  await check('sees nothing without a session', async () => expect((await js('look()')) === 'NotAllowedError', 'it saw the screen'));
  const add = (id) => ask({ do: 'addDevice', id, name: 'Tablet', pictures: ['🍎', '🚲', '🌙'] });
  await check('a no at the question adds no device', async () => {
    const asked = add('tablet-01');
    const w = await small('Is this your device?');
    expect((await w.webContents.executeJavaScript('document.activeElement.textContent')).trim() === 'No', 'No is not ready');
    await picture(w, 'question.png');
    await press(w, 'No');
    expect(!(await asked).ok && devices.length === 0, 'it was added');
  });
  await check('a yes does', async () => {
    const asked = add('tablet-01');
    await press(await small('Is this your device?'), 'Yes, it is mine');
    expect((await asked).ok && devices.length === 1, await asked);
  });
  await check('connecting shows the bar', async () => {
    const reply = await ask({ do: 'open', device: 'tablet-01' });
    expect(reply.ok, reply);
    const w = await small('Tablet is connected');
    expect(w.isAlwaysOnTop() && !w.isFocused(), 'not on top, or it took the keyboard');
    await picture(w, 'bar.png');
    return `keys free: ${globalShortcut.isRegistered(DISCONNECT_KEYS)}`;
  });
  await check('then it sees the screen', async () => {
    const seen = await js('look()');
    expect(seen.width > 100, `${JSON.stringify(seen)}; on a Mac this needs Screen Recording for the program that runs the test`);
    return `${seen.width} x ${seen.height}`;
  });
  await check('its own page cannot see the screen, or say that the picture stopped', async () => {
    service.openSettings();
    const own = await until(() => pages().find((w) => w !== page && !w.webContents.isLoading()));
    own.hide();
    const inOwn = (code) => own.webContents.executeJavaScript(code, true);
    expect((await inOwn('look()')) === 'NotAllowedError', 'it saw the screen');
    expect(!(await inOwn("chute.ask({ do: 'paused' })")).ok, 'it could say so');
    own.destroy();
  });
  await check('input arrives through the gate', async () => {
    await ask({ do: 'input', input: { type: 'click', button: 'left', x: 0.5, y: 0.25 } });
    await until(() => mouse.length === 1);
    expect(mouse[0].x === 0.5 && mouse[0].y === 0.25, mouse);
  });
  await check('a pause stops the picture, and the end of it allows it again', async () => {
    service.block('vault', true);
    await until(async () => (await js('running()')) === 'ended');
    expect((await js('look()')) === 'NotAllowedError', 'it saw the screen');
    service.block('vault', false);
    await until(async () => (await js('told()')).includes('resume'));
    expect((await js('look()')).width > 100, 'no picture after the pause');
  });
  await check('Disconnect ends the picture and hides the bar', async () => {
    const w = await small('Tablet is connected');
    await press(w, 'Disconnect');
    await until(async () => (await js('running()')) === 'ended' && w.isDestroyed());
    expect(service.state().session === null && !globalShortcut.isRegistered(DISCONNECT_KEYS), 'still connected');
  });
  await check('one that keeps the picture is closed, and starts again', async () => {
    await ask({ do: 'open', device: 'tablet-01' });
    await js('stubborn = true');
    await js('look()');
    service.block('locked', true);
    await until(() => page.isDestroyed());
    expect(service.state().session === null, 'still connected');
    service.block('locked', false);
    await until(() => pages().some((w) => !w.webContents.isLoading()));
  });
  service.stop();
  await check('nothing is left when Chute stops', async () => expect(BrowserWindow.getAllWindows().length === 0, `${BrowserWindow.getAllWindows().length} windows`));
  try {
    fs.rmSync(temp, { recursive: true, force: true });
  } catch {
    // Windows holds on to Electron's own files until it has stopped.
  }
  console.log(failed ? `\n${failed} failed` : '\nAll fine');
  app.exit(failed ? 1 : 0);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
