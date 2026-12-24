// Without a Developer ID, electron-builder leaves the app with Electron's stock signature and no sealed
// resources: macOS then calls it "damaged" and forgets its permissions. A complete ad-hoc signature with our
// own identifier fixes the first. Permissions still reset per update until the app is signed with a Developer ID.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin' || process.env.CSC_LINK || process.env.CSC_NAME) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const sign = (target, ...args) => execFileSync('codesign', ['--force', '--sign', '-', ...args, target], { stdio: 'inherit' });
  sign(path.join(app, 'Contents/Resources/native/bin/chute-mac-helper'), '--identifier', 'dev.chute.app.helper');
  sign(app, '--deep', '--identifier', 'dev.chute.app');
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
