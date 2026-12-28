import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { ChuteOrb, ORB_STYLES } from '../src/renderer/components/ChuteOrb';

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

  it('lists every page for search engines, except the one that says there is nothing', () => {
    const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    const canonical = pages.filter((p) => p !== '404.html').map((p) => /rel="canonical" href="([^"]+)"/.exec(read(p))![1]).sort();
    expect(listed).toEqual(canonical);
    expect(read('404.html')).toContain('content="noindex"');
    for (const url of listed) expect(read('index.html'), url).toContain(`href="${new URL(url).pathname}"`);
  });

  it('shows every orb the app has', () => {
    const orbs = JSON.parse(read('orbs.js').replace(/^window\.CHUTE_ORBS=/, '').replace(/;\s*$/, ''));
    expect(Object.keys(orbs)).toEqual(ORB_STYLES.map((o) => o.id));
  });

  it('has the same orb for a logo as the readme, drawn by the app', () => {
    const logo = read('assets/logo.svg');
    expect(fs.readFileSync('docs/assets/logo.svg', 'utf8')).toBe(logo);
    const { container } = render(createElement(ChuteOrb, { status: 'idle', style: 'chute-pilot', preview: true }));
    const shapes = [...container.querySelectorAll('svg path')].map((p) => p.getAttribute('d'));
    expect(shapes.length).toBeGreaterThan(0);
    for (const d of shapes) expect(logo).toContain(d);
  });
});

describe('readme', () => {
  const text = fs.readFileSync('README.md', 'utf8');

  it('only shows pictures and links to files and headings that exist', () => {
    const links = [...text.matchAll(/(?:src|href)="([^"]+)"|\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? m[2]).filter((l) => !/^https?:/.test(l));
    const headings = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1].toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-')}`);
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(link.startsWith('#') ? headings.includes(link) : fs.existsSync(link), link).toBe(true);
  });

  it('names only scripts that exist', () => {
    const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    for (const [, name] of text.matchAll(/`pnpm ([a-z:]+)/g)) expect(scripts, name).toHaveProperty([name]);
  });
});
