import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/main/db/store';
import { BUILT_IN } from '../src/shared/micFilters';
import { atLevel, LEVELS, Topic } from '../src/shared/permissions';
// @ts-expect-error a plain script, without types
import { features as lines } from '../scripts/whats-new.mjs';

const read = (file: string) => fs.readFileSync(file, 'utf8');
const guide = read('docs/guide.md');
const features = lines as (guide: string) => Array<{ name: string; what: string; since: string; code: string }>;
const number = (v: string) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);

describe('the guide', () => {
  it('explains every setting', () => {
    for (const key of Object.keys(DEFAULT_SETTINGS)) expect(guide, key).toContain(`\`${key}\``);
  });

  it('names every page of the menu, action, tool and filter', () => {
    const pages = [...read('src/renderer/panels/HomePanel.tsx').matchAll(/^ {4}\['[a-z]+', '([^']+)',/gm)].map((m) => m[1]);
    const actions = read('src/shared/types.ts').split('export type ComputerAction =')[1].split('export type McpTransportType')[0].matchAll(/^ {2}(?:\| \{|    )? *(?:\| \{ )?type: '(\w+)'/gm);
    const tools = [...read('src/main/mcp/mcpServer.ts').matchAll(/name: '(chute_\w+)'|uri: '(chute:[^']+)'/g)].map((m) => m[1] ?? m[2]);
    expect(pages.length).toBeGreaterThanOrEqual(10);
    expect(tools.length).toBeGreaterThanOrEqual(14);
    for (const name of [...pages, ...tools, ...BUILT_IN.map((f) => f.name), ...LEVELS.map((l) => l.name)]) expect(guide, name).toContain(name);
    const named = [...actions].map((m) => m[1]);
    expect(named.length).toBeGreaterThanOrEqual(24);
    for (const name of named) expect(guide, name).toContain(`\`${name}\``);
  });

  it('says what each level does, as the code does it', () => {
    const rows: Array<[string, Topic[]]> = [
      ['Open a file in a new folder', ['open']], ['Work in an app', ['app']], ['Change a file', ['change']], ['Use a connected tool', ['tool']],
      ['Run a command in a terminal, print', ['command', 'print']], ['Send or publish', ['send', 'bin']], ['Delete for good', ['forGood', 'pay']], ['Commands that wipe files', ['wipe']],
    ];
    const words = { yes: 'yes', once: 'asks once', ask: 'asks', never: 'never' };
    for (const [start, topics] of rows) {
      const cells = guide.split('\n').find((l) => l.startsWith(`| ${start}`))!.split('|').slice(2, -1).map((c) => c.trim());
      for (const topic of topics) expect(cells, topic).toEqual(LEVELS.map((l) => words[atLevel(l.id, topic)]));
    }
  });

  it('gives every feature a version that exists and a file to start reading', () => {
    const { version } = JSON.parse(read('package.json'));
    const all = features(guide);
    expect(all.length).toBeGreaterThan(70);
    expect(new Set(all.map((f) => f.name)).size).toBe(all.length);
    for (const f of all) {
      expect(fs.existsSync(f.code), `${f.name}: ${f.code}`).toBe(true);
      expect(number(f.since), f.name).toBeLessThanOrEqual(number(version));
      expect(f.what.length, f.name).toBeGreaterThan(8);
    }
  });

  it('links to headings and files that exist', () => {
    const headings = [...guide.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1].toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-')}`);
    for (const [, link] of guide.matchAll(/\]\(([^)\s]+)\)/g)) expect(link.startsWith('#') ? headings.includes(link) : fs.existsSync(`docs/${link}`), link).toBe(true);
  });
});
