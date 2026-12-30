// Builds the macOS helpers as universal binaries. Windows and Linux helpers are scripts and need no build.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.platform !== 'darwin') process.exit(0);

const outDir = path.resolve('native/bin');
fs.mkdirSync(outDir, { recursive: true });

/** `from`: the oldest macOS it runs on. */
function build(sourceFile, name, id, from) {
  const source = path.resolve('native/macos', sourceFile);
  const out = path.join(outDir, name);
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(source).mtimeMs) return;
  const slices = ['arm64', 'x86_64'].map((arch) => {
    const slice = `${out}.${arch}`;
    execFileSync('xcrun', ['swiftc', '-O', source, '-o', slice, '-target', `${arch}-apple-macosx${from}`], { stdio: 'inherit' });
    return slice;
  });
  execFileSync('xcrun', ['lipo', '-create', ...slices, '-output', out]);
  for (const slice of slices) fs.rmSync(slice);
  execFileSync('codesign', ['--force', '--sign', '-', '--identifier', id, out], { stdio: 'inherit' });
  console.log(`[chute] Built ${path.relative(process.cwd(), out)}`);
}

build('main.swift', 'chute-mac-helper', 'dev.chute.app.helper', '12.0');
build('sound.swift', 'chute-mac-sound', 'dev.chute.app.sound', '14.2');
