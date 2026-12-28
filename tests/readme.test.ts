import fs from 'node:fs';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { ChuteOrb } from '../src/renderer/components/ChuteOrb';

describe('readme', () => {
  const text = fs.readFileSync('README.md', 'utf8');
  const guide = fs.readFileSync('docs/building.md', 'utf8');

  it('only shows pictures and links to files and headings that exist', () => {
    const links = [...text.matchAll(/(?:src|href)="([^"]+)"|\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? m[2]).filter((l) => !/^https?:/.test(l));
    const headings = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1].toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-')}`);
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(link.startsWith('#') ? headings.includes(link) : fs.existsSync(link), link).toBe(true);
  });

  it('has the orb of the app for a logo', () => {
    const logo = fs.readFileSync('docs/assets/logo.svg', 'utf8');
    const { container } = render(createElement(ChuteOrb, { status: 'idle', style: 'chute-pilot', preview: true }));
    const shapes = [...container.querySelectorAll('svg path')].map((p) => p.getAttribute('d'));
    expect(shapes.length).toBeGreaterThan(0);
    for (const d of shapes) expect(logo).toContain(d);
  });

  it('names only scripts that exist', () => {
    const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    for (const [, name] of (text + guide).matchAll(/\bpnpm (package:[a-z]+|dev\b|test\b|typecheck|build[a-z:]*|pictures)/g)) expect(scripts, name).toHaveProperty([name]);
  });
});
