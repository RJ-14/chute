import path from 'node:path';
import { ExtensionManifest } from '../../shared/extensions';

export const SCHEME = 'chute-extension';
export const ORIGIN = `${SCHEME}://app`;

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', wasm: 'application/wasm',
};

export function pageHeaders(manifest: ExtensionManifest, file: string): Record<string, string> {
  const rules = [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "media-src 'self' blob:",
    `connect-src ${manifest.connect.join(' ') || "'none'"}`, "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ];
  return {
    'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'content-security-policy': rules.join('; '),
  };
}

/** A second lock next to the page's own rules. */
export function mayReach(manifest: ExtensionManifest, url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, host } = new URL(url);
  if (protocol === 'data:') return true;
  if (protocol === 'blob:') return url.startsWith(`blob:${ORIGIN}/`);
  return url.startsWith(`${ORIGIN}/`) || manifest.connect.includes(`${protocol}//${host}`);
}

/** Exactly the screen it may see. Some Linux desktops do not name theirs; then only a computer with one screen leaves no doubt. */
export function pickSource<T extends { display_id: string }>(sources: T[], maySee: string | undefined, screens: number): T | undefined {
  if (!maySee) return undefined;
  const only = sources.length === 1 && screens === 1 && sources[0].display_id === '' ? sources[0] : undefined;
  return sources.find((s) => s.display_id === maySee) ?? only;
}
