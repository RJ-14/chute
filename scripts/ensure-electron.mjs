import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const electronLink = path.resolve('node_modules/electron');
if (!fs.existsSync(electronLink)) {
  process.exit(0);
}

const electronDir = fs.realpathSync(electronLink);
const pathTxt = path.join(electronDir, 'path.txt');
const platformBinary =
  process.platform === 'win32'
    ? 'electron.exe'
    : process.platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron';

const expectedExe = path.join(electronDir, 'dist', platformBinary);
if (fs.existsSync(pathTxt) && fs.existsSync(expectedExe)) {
  process.exit(0);
}

console.log('[freefall] Repairing Electron binary extraction...');
const require = createRequire(path.join(electronDir, 'install.js'));
const { version } = require('./package.json');
const { downloadArtifact } = require('@electron/get');

const zipPath = await downloadArtifact({
  version,
  artifactName: 'electron',
  platform: process.platform,
  arch: process.arch,
});

const distDir = path.join(electronDir, 'dist');
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoLogo',
      '-NoProfile',
      '-Command',
      `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${distDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit' },
  );
} else {
  execFileSync('unzip', ['-qo', zipPath, '-d', distDir], { stdio: 'inherit' });
}

fs.writeFileSync(pathTxt, platformBinary, 'utf8');
console.log('[freefall] Electron binary ready.');
