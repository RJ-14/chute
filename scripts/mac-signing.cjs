// Every Mac release is signed with this one certificate ("Chute Release Signing", made by us, not by Apple).
// macOS remembers permissions by app id plus certificate, so they survive an update only while both stay the same.
// The private key lives in the keychain of the Mac that makes the releases. A new certificate means that everyone
// has to allow Chute again once.
const { execFileSync } = require('node:child_process');

const CERTIFICATE = '20E9141B154BDD737C97D988393C82B8856BC48D';
const APP_ID = 'dev.chute.app';

const requirement = (id) => `identifier "${id}" and certificate leaf = H"${CERTIFICATE.toLowerCase()}"`;

function hasCertificate() {
  return execFileSync('security', ['find-identity', '-p', 'codesigning'], { encoding: 'utf8' }).includes(CERTIFICATE);
}

/** Signs one item. Without the release certificate (someone else's Mac) the signature only fits that one build. */
function sign(target, id, withCertificate, ...args) {
  const identity = withCertificate ? ['--sign', CERTIFICATE, '--timestamp=none', `-r=designated => ${requirement(id)}`] : ['--sign', '-'];
  execFileSync('codesign', ['--force', ...identity, '--identifier', id, ...args, target], { stdio: 'inherit' });
}

/** Throws unless the app is intact and is what macOS will recognise as the same Chute after an update. */
function verifyRelease(app) {
  execFileSync('codesign', ['--verify', '--deep', '--strict', `-R=${requirement(APP_ID)}`, app], { stdio: 'inherit' });
}

module.exports = { APP_ID, hasCertificate, sign, verifyRelease };
