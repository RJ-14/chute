#!/usr/bin/env node
/**
 * Browsing benchmark runner: compiles the benchmark module (and its few
 * dependencies) to a temp folder and prints the fixture comparison.
 * See src/main/engine/benchmark.ts for what is exact, estimated, or assumed.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-bench-'));
try {
  execFileSync(
    process.execPath,
    [
      path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      path.join(root, 'src', 'main', 'engine', 'benchmark.ts'),
      '--module', 'commonjs',
      '--target', 'es2022',
      '--moduleResolution', 'bundler',
      '--skipLibCheck',
      '--ignoreConfig',
      '--outDir', outDir,
    ],
    { stdio: 'inherit' },
  );
  const require = createRequire(import.meta.url);
  const bench = require(path.join(outDir, 'main', 'engine', 'benchmark.js'));
  console.log(bench.formatBenchmark(bench.runBenchmark()));
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
