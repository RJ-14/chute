import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ORB_STYLES } from '../src/renderer/components/ChuteOrb';

const dir = path.resolve('website/public');
const pages = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

describe('website', () => {
  it.each(pages)('%s has one heading, its own title and only links that exist', (file) => {
    const html = read(file);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(pages.filter((p) => read(p).includes(/<title>.*<\/title>/.exec(html)![0]))).toEqual([file]);
    for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      const target = url === '/' ? 'index.html' : url.slice(1);
      expect(fs.existsSync(path.join(dir, target)) || fs.existsSync(path.join(dir, `${target}.html`)), url).toBe(true);
    }
  });

  it('shows every orb the app has', () => {
    const orbs = JSON.parse(read('orbs.js').replace(/^window\.CHUTE_ORBS=/, '').replace(/;\s*$/, ''));
    expect(Object.keys(orbs)).toEqual(ORB_STYLES.map((o) => o.id));
  });
});
