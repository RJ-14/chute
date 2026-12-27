// Takes the pictures of the README and the icons of the website: `pnpm pictures`, after `pnpm build:website`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const docs = (name) => path.join(root, 'docs/assets', `${name}.png`);
const site = (name) => path.join(root, 'website/public', name);

/** An .ico file may hold a PNG as it is. */
const ico = (png, size) => {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(size, 6);
  head.writeUInt8(size, 7);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
};

// scene, width, height, scale, where to
const PICTURES = [
  ['hero', 960, 500, 2, (png) => fs.writeFileSync(docs('hero'), png)],
  ['result', 960, 340, 2, (png) => fs.writeFileSync(docs('result'), png)],
  ['caption', 960, 340, 2, (png) => fs.writeFileSync(docs('caption'), png)],
  ['asks', 960, 392, 2, (png) => fs.writeFileSync(docs('asks'), png)],
  ['settings', 960, 640, 2, (png) => fs.writeFileSync(docs('settings'), png)],
  ['later', 960, 390, 2, (png) => fs.writeFileSync(docs('later'), png)],
  ['icon', 48, 48, 1, (png) => fs.writeFileSync(site('favicon.ico'), ico(png, 48))],
  ['home', 180, 180, 1, (png) => fs.writeFileSync(site('apple-touch-icon.png'), png)],
];

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
// Not `await`: Electron only gets ready after this file has run to its end.
app.whenReady().then(async () => {
  const vite = await createServer({ root, configFile: path.join(root, 'vite.config.mts'), server: { port: 5199 }, logLevel: 'error' });
  const take = async ([scene, width, height, scale, save]) => {
    const win = new BrowserWindow({ width, height, show: false, frame: false, transparent: true, webPreferences: { offscreen: { deviceScaleFactor: scale } } });
    win.webContents.on('console-message', (e) => e.level === 'error' && console.error(scene, e.message));
    await win.loadURL(`http://localhost:5199/website/pictures/index.html#${scene}`);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 800)))');
    const picture = await win.webContents.capturePage();
    save(picture.toPNG({ scaleFactor: scale }));
    console.log(scene, picture.getSize(scale));
    win.destroy();
  };
  const late = setTimeout(() => {
    console.error('Took longer than a minute');
    app.exit(1);
  }, 60_000);
  try {
    await vite.listen();
    // The first one alone, so Vite has prepared everything before the others ask for it.
    await take(PICTURES[0]);
    await Promise.all(PICTURES.slice(1).map(take));
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
  clearTimeout(late);
  await vite.close();
  app.exit(process.exitCode ?? 0);
});
