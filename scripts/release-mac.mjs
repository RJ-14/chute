// The Mac half of a release, run on a Mac: `pnpm release:mac v0.7.0`, after GitHub has made the draft release.
// Tests, builds, tests the built app with real clicks (hands off the mouse), uploads, and makes the release public.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import signing from './mac-signing.cjs';

const REPO = 'RJ-14/chute';
const tag = process.argv[2];
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const stop = (why) => {
  console.error(`\nNot released: ${why}`);
  process.exit(1);
};

if (process.platform !== 'darwin') stop('this needs a Mac.');
if (!signing.hasCertificate()) stop('the "Chute Release Signing" certificate is not in the keychain, so everyone would lose their permissions.');
if (tag !== `v${version}`) stop(`give the tag of this version: pnpm release:mac v${version}`);
if (read('git', ['rev-parse', 'HEAD']) !== read('git', ['rev-parse', `${tag}^{commit}`])) stop(`the checked out code is not ${tag}.`);
if (read('git', ['status', '--porcelain', '--untracked-files=no'])) stop('there are changes that are not in the tag.');

const release = JSON.parse(read('gh', ['release', 'view', tag, '--repo', REPO, '--json', 'isDraft,assets']));
if (!release.isDraft) stop(`${tag} is already public.`);
const present = release.assets.map((a) => a.name);
for (const needed of [/-setup\.exe$/, /-portable\.exe$/, /\.AppImage$/, /\.deb$/, /^latest\.yml$/, /^latest-linux\.yml$/]) {
  if (!present.some((name) => needed.test(name))) stop(`the draft has no file like ${needed}.`);
}

fs.rmSync('release', { recursive: true, force: true });
run('pnpm', ['typecheck']);
run('pnpm', ['test']);
run('pnpm', ['package:mac']);
for (const dir of ['mac-arm64', 'mac']) signing.verifyRelease(`release/${dir}/Chute.app`);
run('node', ['tests/live/run.mjs'], { CHUTE_LIVE: '1', CHUTE_NEEDS_SCREEN: '1' });

const files = fs.readdirSync('release').filter((f) => /\.(dmg|zip|blockmap)$/.test(f) || f === 'latest-mac.yml');
if (files.filter((f) => f.endsWith('.dmg')).length !== 2) stop('expected one .dmg for Apple silicon and one for Intel.');
run('gh', ['release', 'upload', tag, '--repo', REPO, '--clobber', ...files.map((f) => `release/${f}`)]);
run('gh', ['release', 'edit', tag, '--repo', REPO, '--draft=false', '--prerelease']);
console.log(`\n${tag} is public, with Windows, macOS and Linux.`);
