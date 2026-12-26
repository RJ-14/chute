import { getDomain } from 'tldts';
import { hostFrom, ItemView } from '../../shared/identity';
import { isBrowser } from '../../shared/rules';
import type { FocusIdentity } from '../os/driver';

export interface Match {
  login: ItemView;
  /** The user said "always here" about exactly this site or app. */
  sure: boolean;
  /** What is different from where this login was kept for, for the question. */
  note?: string;
}

/** Different sites of one owner that share their accounts. */
const OWNERS = [
  ['apple.com', 'icloud.com'],
  ['microsoft.com', 'live.com', 'microsoftonline.com', 'office.com'],
  ['google.com', 'youtube.com'],
];
const APPLE = OWNERS[0];

/** The part somebody registers; people on one hosting site each have their own. */
const siteOf = (host: string): string => getDomain(host, { allowPrivateDomains: true }) ?? host;

interface Spot {
  host: string;
  /** Without an unusual port, so it is the place the login was kept for. */
  plain: boolean;
}

function spotOf(address: string): Spot | undefined {
  try {
    const url = new URL(address);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return undefined;
    const host = hostFrom(address);
    return host ? { host, plain: !url.port || host.endsWith(`:${url.port}`) } : undefined;
  } catch {
    return undefined;
  }
}

const usable = (i: ItemView): boolean => i.kind === 'login' && (i.hasPassword || Boolean(i.via));

/**
 * Which logins may be used where the cursor is now. Decided from what the system says about the program and the
 * address, never from text on the page or from a model. No match means nothing is filled in.
 */
export function matching(items: ItemView[], where: FocusIdentity): { matches: Match[]; no?: string } {
  const none = (no?: string) => ({ matches: [], no });
  if (where.disagree) return none('Chute cannot tell for certain which site this is, so it fills in nothing here.');
  return where.app.browser ? onSite(items, where, none) : inApp(items, where, none);
}

function onSite(items: ItemView[], where: FocusIdentity, none: (no?: string) => { matches: Match[]; no?: string }) {
  if (!where.page) return none('Chute cannot tell for certain which site this is, so it fills in nothing here.');
  const top = spotOf(where.page.top);
  const here = spotOf(where.page.frame);
  if (!top || !here) return none('This page is not secure, so Chute does not fill in a password here.');
  const framed = siteOf(top.host) !== siteOf(here.host);
  const site = siteOf(here.host);
  const owner = OWNERS.find((o) => o.includes(site)) ?? [];
  const found = items.filter(usable).flatMap((login) => {
    const exact = login.sites.find((s) => s.host === here.host);
    const near = exact ?? login.sites.find((s) => siteOf(s.host) === site || owner.includes(siteOf(s.host)));
    if (!near) return [];
    const note = framed
      ? `The login form is from ${here.host}, inside a page of ${top.host}.`
      : exact ? undefined : `You kept this login for ${near.host}. This is ${here.host}.`;
    return [{ login, sure: Boolean(exact?.always) && here.plain && !framed, note, exact: Boolean(exact) }];
  });
  return { matches: found.sort((a, b) => Number(b.exact) - Number(a.exact)).map(({ exact: _exact, ...m }) => m) };
}

function inApp(items: ItemView[], { app }: FocusIdentity, none: (no?: string) => { matches: Match[]; no?: string }) {
  if (isBrowser(app.name) || isBrowser(app.id)) return none('This says it is a browser, but it is not signed by the maker of one.');
  if (!app.publisher) return none(`Chute cannot tell who made ${app.name}, so it fills in nothing here.`);
  const matches = items.filter(usable).flatMap((login): Match[] => {
    const known = login.apps.find((a) => a.publisher === app.publisher && a.id === app.id);
    if (known) return [{ login, sure: Boolean(known.always) }];
    const apple = app.publisher === 'Apple' && login.sites.some((s) => APPLE.includes(siteOf(s.host)));
    return apple ? [{ login, sure: false }] : [];
  });
  return { matches };
}
