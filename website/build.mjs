// Writes the website into public/: `node website/build.mjs`, then `npx wrangler deploy` in website/.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PAGES } from './src/pages.mjs';
import { shell, SITE } from './src/shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const out = (name) => path.join(here, 'public', name);
const require = createRequire(import.meta.url);

// A page gets a new date only when it changed; a date that always changes tells a search engine nothing.
const before = (name) => (fs.existsSync(out(name)) ? fs.readFileSync(out(name), 'utf8') : '');
const dates = Object.fromEntries([...before('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)</g)].map((m) => [m[1], m[2]]));
const today = new Date().toISOString().slice(0, 10);
const listed = PAGES.filter((p) => p.index !== false).map((p) => {
  const url = SITE + p.path;
  return `  <url><loc>${url}</loc><lastmod>${(before(p.file) === shell(p) && dates[url]) || today}</lastmod></url>`;
});
for (const page of PAGES) fs.writeFileSync(out(page.file), shell(page));
for (const file of ['site.css', 'site.js', 'analytics.js']) fs.copyFileSync(path.join(here, 'src', file), out(file));
fs.writeFileSync(out('sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.join('\n')}\n</urlset>\n`);

// The orbs are drawn by the app's own component, so the site never shows one that the app does not have.
const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { ChuteOrb, ORB_STYLES } = await vite.ssrLoadModule('/src/renderer/components/ChuteOrb.tsx');
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const orbs = {};
  for (const { id, name } of ORB_STYLES) {
    orbs[id] = { name };
    for (const state of ['idle', 'listening', 'thinking', 'acting', 'question']) {
      const html = renderToStaticMarkup(createElement(ChuteOrb, { status: state, style: id, preview: true }));
      const svg = /<svg[\s\S]*<\/svg>/.exec(html)[0];
      const own = `${id}-${state}`;
      orbs[id][state] = svg
        .replace(/\bid="([^"]+)"/g, `id="$1-${own}"`)
        .replace(/url\(#([^)]+)\)/g, `url(#$1-${own})`)
        .replace(/^<svg([^>]*?) class="[^"]*?(chute-orb-\w+)"/, '<svg$1 class="$2" aria-hidden="true"');
    }
  }
  // The face of Chute is the logo of the website and the readme. Without the empty room around it, so it can be small.
  const face = renderToStaticMarkup(createElement(ChuteOrb, { status: 'idle', style: 'chute-pilot', preview: true }));
  const inner = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(face)[1].replace(/ (?:class|style)="[^"]*"/g, '');
  const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 10 80 80" fill="none">${inner}</svg>\n`;
  for (const file of [out('assets/logo.svg'), path.join(root, 'docs/assets/logo.svg')]) fs.writeFileSync(file, logo);
  fs.writeFileSync(out('orbs.js'), `window.CHUTE_ORBS=${JSON.stringify(orbs)};\n`);
} finally {
  await vite.close();
}
