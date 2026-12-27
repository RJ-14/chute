import { getDomain } from 'tldts';

export interface Mail {
  /** Address only. */
  from: string;
  fromName?: string;
  subject: string;
  text: string;
  /** Addresses of links, with the words they are under. */
  links: Array<{ url: string; words: string }>;
  at: number;
}
export type Found = { code: string } | { link: string };

const NEAR = /code|pin\b|otp|passcode|verif|bevestig|einmal|contraseña de un solo uso/i;
const CONFIRM = /verif|confirm|activat|validat|bevestig|activeer|bestätig|complete.{0,40}(sign|regist)|token=/i;
const NOT_CONFIRM = /unsubscribe|afmelden|uitschrijven|privacy|terms|preferences|not (you|me)|didn.t (sign|request|create)|niet (jij|u)|delete|cancel/i;

const siteOf = (host: string): string => getDomain(host, { allowPrivateDomains: true }) ?? host.replace(/:\d+$/, '');
/** "example" of shop.example.co.uk */
const brandOf = (host: string): string => siteOf(host).split('.')[0].toLowerCase();

/** The code in a message, only when there is no doubt about which number it is. */
export function codeIn(text: string): string | undefined {
  const found = new Set<string>();
  const near = new Set<string>();
  for (const m of text.matchAll(/(?<![\p{L}\d.,/:+#€$-])(\d{3}[ -]\d{3}|\d{4,8}|[A-Z]-?\d{5,6}|(?=[A-Z0-9]{0,7}\d)(?=[A-Z0-9]{0,7}[A-Z])[A-Z0-9]{6,8})(?![\p{L}\d/€%-]|[.,]\d)/gu)) {
    const raw = m[1];
    const code = /^\d{3}[ -]\d{3}$/.test(raw) ? raw.replace(/[ -]/, '') : raw.replace(/^[A-Z]-(?=\d)/, '');
    if (/^(19|20)\d\d$/.test(code)) continue;
    found.add(code);
    if (NEAR.test(text.slice(Math.max(0, m.index - 80), m.index + raw.length + 60))) near.add(code);
  }
  const best = near.size > 0 ? near : NEAR.test(text) ? found : new Set<string>();
  return best.size === 1 ? [...best][0] : undefined;
}

const domainOf = (address: string): string => address.split('@').pop() ?? '';

/** From the site, or by somebody who names it. */
export function isAbout(mail: Pick<Mail, 'from' | 'fromName' | 'subject'>, host: string): boolean {
  const brand = brandOf(host);
  return siteOf(domainOf(mail.from)) === siteOf(host) || (brand.length >= 3 && `${mail.fromName ?? ''} ${mail.subject}`.toLowerCase().includes(brand));
}

/**
 * What confirms an account at `host`, from mail that came after `since`. A mail is somebody else's text: it can only
 * give a code, or a link to the very same site. Everything else is for the user.
 */
export function fromMail(mails: Mail[], host: string, since: number, want: 'code' | 'link' | 'any' = 'any'): Found | undefined {
  const site = siteOf(host);
  for (const mail of [...mails].sort((a, b) => b.at - a.at)) {
    if (mail.at < since) continue;
    if (!isAbout(mail, host)) continue;
    if (want !== 'link') {
      const code = codeIn(mail.subject) ?? codeIn(mail.text);
      if (code) return { code };
    }
    // Anybody can name the site. A code does nothing by itself; a link would be opened.
    if (want !== 'code' && siteOf(domainOf(mail.from)) === site) {
      const links = mail.links.filter(({ url, words }) => {
        if (url.length > 2000) return false;
        try {
          const u = new URL(url);
          return u.protocol === 'https:' && siteOf(u.hostname) === site && CONFIRM.test(`${words} ${u.pathname}${u.search}`) && !NOT_CONFIRM.test(`${words} ${u.pathname}`);
        } catch {
          return false;
        }
      });
      if (new Set(links.map((l) => l.url)).size === 1) return { link: links[0].url };
    }
  }
  return undefined;
}

export interface TextMessage {
  text: string;
  at: number;
}

/** From a text message on the user's own phone. Two different codes at once, and neither names the site: then the user says. */
export function fromTexts(texts: TextMessage[], host: string, since: number): string | undefined {
  const fresh = texts.filter((t) => t.at >= since).flatMap((t) => {
    const code = codeIn(t.text);
    return code ? [{ ...t, code }] : [];
  }).sort((a, b) => b.at - a.at);
  const named = fresh.filter((t) => t.text.toLowerCase().includes(brandOf(host)));
  if (named.length > 0) return named[0].code;
  return new Set(fresh.map((t) => t.code)).size === 1 ? fresh[0].code : undefined;
}
