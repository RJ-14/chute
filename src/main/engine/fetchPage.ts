import { isOwn, plainHost } from '../network/addresses';

/**
 * fetch_url: read a public page as text without opening it.
 *
 * Speed notes: the body is read as a stream and cut off once enough has
 * arrived — extraction only ever keeps ~2,600 characters, so downloading a
 * multi-megabyte page (and regex-cleaning all of it) was pure waste. Results
 * are cached briefly, because browsing tasks routinely re-read the same page
 * a few steps apart; the permission checks for the action still run on every
 * fetch_url, cache hit or not.
 */

export const FETCH_BODY_CAP_BYTES = 512 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 32;

interface CacheEntry {
  text: string;
  at: number;
}

const cache = new Map<string, CacheEntry>();

export function clearFetchCache(): void {
  cache.clear();
}

/** Reads at most `capBytes` of a response body, then stops the download. */
export async function readBodyCapped(res: Response, capBytes = FETCH_BODY_CAP_BYTES): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, capBytes);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let read = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.byteLength;
      out += decoder.decode(value, { stream: true });
      if (read >= capBytes) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  return out + decoder.decode();
}

export function extractReadableText(raw: string, base: URL): string {
  const linkMatches: string[] = [];
  const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(raw)) !== null && linkMatches.length < 25) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (label.length >= 12 && !href.startsWith('#') && !href.startsWith('javascript:')) {
      try {
        const abs = new URL(href, base).toString();
        linkMatches.push(`- ${label.slice(0, 90)} (${abs})`);
      } catch {
        // ignore invalid href
      }
    }
  }
  const cleaned = raw
    .replace(/<(script|style|noscript|svg|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|article|section|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  const linksSection = linkMatches.length > 0 ? `\nLINKS:\n${linkMatches.slice(0, 12).join('\n')}` : '';
  return `${cleaned.slice(0, 2000)}${linksSection}`.slice(0, 2600);
}

export async function fetchReadableUrl(rawUrl: string, fetchFn: typeof fetch = fetch, useCache = true): Promise<string> {
  let parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('fetch_url only supports http:// and https:// URLs');
  }
  const cached = useCache ? cache.get(parsed.toString()) : undefined;
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.text;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const get = () =>
      fetchFn(parsed.toString(), {
        headers: {
          'User-Agent': 'Chute/0.2 (Computering Assistant)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
    let res = await get();
    for (let hops = 0; res.status >= 300 && res.status < 400 && res.headers.get('location'); hops++) {
      const next = new URL(res.headers.get('location')!, parsed);
      if (hops >= 10) throw new Error('The page keeps sending Chute on to another address');
      if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new Error('The page leads to something that is not a web page');
      // The user was asked about the first address, not about a device this page points at.
      if (isOwn(next.hostname) && plainHost(next.hostname) !== plainHost(parsed.hostname)) throw new Error(`The page leads to ${next.hostname}, on this computer or its own network. Open that address itself if the user wants it`);
      await res.body?.cancel();
      parsed = next;
      res = await get();
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${parsed.toString()}`);
    }
    const text = extractReadableText(await readBodyCapped(res), parsed);
    if (useCache) {
      if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
      cache.set(parsed.toString(), { text, at: Date.now() });
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}
