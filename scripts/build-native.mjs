// Builds the macOS helper as a universal binary. Windows and Linux helpers are scripts and need no build.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.platform !== 'darwin') process.exit(0);

const source = path.resolve('native/macos/main.swift');
const outDir = path.resolve('native/bin');
const out = path.join(outDir, 'chute-mac-helper');

if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(source).mtimeMs) process.exit(0);

fs.mkdirSync(outDir, { recursive: true });
const slices = ['arm64', 'x86_64'].map((arch) => {
  const slice = `${out}.${arch}`;
  execFileSync('xcrun', ['swiftc', '-O', source, '-o', slice, '-target', `${arch}-apple-macosx12.0`], { stdio: 'inherit' });
  return slice;
});
execFileSync('xcrun', ['lipo', '-create', ...slices, '-output', out]);
for (const slice of slices) fs.rmSync(slice);
execFileSync('codesign', ['--force', '--sign', '-', '--identifier', 'dev.chute.app.helper', out], { stdio: 'inherit' });
console.log(`[chute] Built ${path.relative(process.cwd(), out)}`);
