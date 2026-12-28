// The features of one version, from docs/guide.md: `node scripts/whats-new.mjs 0.8.0`. Without a version: the newest.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Every line of the tables under "Every feature". */
export function features(guide = fs.readFileSync(new URL('../docs/guide.md', import.meta.url), 'utf8')) {
  const part = guide.split(/^## /m).find((p) => p.startsWith('Every feature')) ?? '';
  let area = '';
  return part.split('\n').flatMap((line) => {
    if (line.startsWith('### ')) area = line.slice(4);
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    return cells.length === 4 && /^\d+\.\d+\.\d+$/.test(cells[2]) ? [{ area, name: cells[0], what: cells[1], since: cells[2], code: cells[3].replaceAll('`', '') }] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = features();
  const number = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);
  const version = process.argv[2]?.replace(/^v/, '') ?? all.map((f) => f.since).sort((a, b) => number(b) - number(a))[0];
  const found = all.filter((f) => f.since === version);
  if (!found.length) {
    console.error(`Nothing in docs/guide.md is from ${version}.`);
    process.exitCode = 1;
  }
  for (const area of new Set(found.map((f) => f.area))) {
    console.log(`\n### ${area}\n`);
    for (const f of found.filter((x) => x.area === area)) console.log(`- **${f.name}.** ${f.what}${/[.?!”"]$/.test(f.what) ? '' : '.'}`);
  }
}
