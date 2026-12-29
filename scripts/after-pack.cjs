// Without a Developer ID, electron-builder leaves the app with Electron's stock signature and no sealed
// resources: macOS then calls it "damaged" and forgets its permissions. So we sign it completely ourselves.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { APP_ID, hasCertificate, sign, verifyRelease } = require('./mac-signing.cjs');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin' || process.env.CSC_LINK || process.env.CSC_NAME) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const release = hasCertificate();
  if (!release) console.warn('No release certificate on this Mac: permissions will not carry over from or to this build.');
  // The parts inside first. They get no requirement of their own: --deep would give them all the app's.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  sign(path.join(app, 'Contents/Resources/native/bin/chute-mac-helper'), `${APP_ID}.helper`, release);
  sign(path.join(app, 'Contents/Resources/native/bin/chute-mac-sound'), `${APP_ID}.sound`, release);
  sign(app, APP_ID, release);
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  if (release) verifyRelease(app);
};
