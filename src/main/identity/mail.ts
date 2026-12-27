import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { isAbout, Mail } from './confirm';
import { Say } from './say';

export interface Mailbox {
  id: string;
  address: string;
  /** With a port only on this computer itself, for tests. */
  host: string;
  password: string;
}

const HOSTS: Array<[RegExp, string]> = [
  [/^(gmail|googlemail)\.com$/, 'imap.gmail.com'], [/^(icloud|me|mac)\.com$/, 'imap.mail.me.com'], [/^fastmail\.(com|fm)$/, 'imap.fastmail.com'],
  [/^(yahoo\.|ymail\.com|rocketmail\.com)/, 'imap.mail.yahoo.com'], [/^(gmx\.net|gmx\.de)$/, 'imap.gmx.net'], [/^gmx\.com$/, 'imap.gmx.com'], [/^web\.de$/, 'imap.web.de'],
  [/^(ziggo\.nl|home\.nl|upcmail\.nl)$/, 'imap.ziggo.nl'], [/^(kpnmail|kpnplanet|planet|hetnet)\.nl$/, 'imap.kpnmail.nl'], [/^xs4all\.nl$/, 'imap.xs4all.nl'], [/^aol\.com$/, 'imap.aol.com'], [/^zoho\.(com|eu)$/, 'imap.zoho.com'],
];

export function mailHost(address: string): string | undefined {
  const domain = address.split('@')[1]?.toLowerCase() ?? '';
  if (/^(outlook|hotmail|live|msn)\./.test(domain)) throw new Say('Microsoft only lets programs in through its own sign-in, which Chute does not have yet. Use another mailbox, or type the code yourself.');
  if (/^(proton(mail)?\.(com|me|ch)|pm\.me)$/.test(domain)) throw new Say('Proton Mail needs its own Bridge program, which Chute does not support yet.');
  return HOSTS.find(([d]) => d.test(domain))?.[1];
}

const MOST = 12;
const LARGEST = 400_000;

async function open<T>(box: Pick<Mailbox, 'address' | 'host' | 'password'>, work: (c: ImapFlow) => Promise<T>): Promise<T> {
  const [host, port] = box.host.split(':');
  const local = host === 'localhost' || host === '127.0.0.1';
  if (port && !local) throw new Say('That is not the name of a mail server.');
  const client = new ImapFlow({ host, port: port ? Number(port) : 993, secure: !port, auth: { user: box.address, pass: box.password }, logger: false, connectionTimeout: 10_000, greetingTimeout: 8000, socketTimeout: 20_000 });
  // Without a listener a lost connection would end the process.
  client.on('error', () => undefined);
  try {
    await client.connect();
  } catch (err) {
    client.close();
    // Not the text of the error: it can repeat what was sent.
    if ((err as { authenticationFailed?: boolean }).authenticationFailed) throw new Say('The mailbox did not accept this password. Most providers want an app password, not your normal one.');
    throw new Say(`Chute cannot reach ${host}.`);
  }
  try {
    return await work(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** Throws a sentence when it does not work. */
export const tryMailbox = (box: Pick<Mailbox, 'address' | 'host' | 'password'>): Promise<void> => open(box, async (c) => void (await c.mailboxOpen('INBOX', { readOnly: true })));

const FOLDERS = 2;

/** The newest mail about this site since then, in the inbox and among the unwanted. Looks only: nothing is marked as read. */
export const recentMail = (box: Mailbox, since: number, site: string): Promise<Mail[]> =>
  open(box, async (client) => {
    const junk = (await client.list()).find((f) => f.specialUse === '\\Junk')?.path;
    const mails: Mail[] = [];
    for (const folder of ['INBOX', junk].slice(0, FOLDERS)) {
      if (!folder) continue;
      await client.mailboxOpen(folder, { readOnly: true });
      // The search knows days only.
      const ids = (await client.search({ since: new Date(since - 86_400_000) }, { uid: true })) || [];
      const last = ids.slice(-MOST);
      if (last.length === 0) continue;
      const wanted: number[] = [];
      for await (const m of client.fetch(last, { uid: true, internalDate: true, envelope: true }, { uid: true })) {
        const from = m.envelope?.from?.[0];
        if (new Date(m.internalDate ?? 0).getTime() >= since && isAbout({ from: from?.address?.toLowerCase() ?? '', fromName: from?.name, subject: m.envelope?.subject ?? '' }, site)) wanted.push(m.uid);
      }
      if (wanted.length === 0) continue;
      for await (const m of client.fetch(wanted, { uid: true, internalDate: true, source: { maxLength: LARGEST } }, { uid: true })) {
        if (!m.source) continue;
        const mail = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true, skipHtmlToText: true });
        const from = mail.from?.value[0];
        const html = typeof mail.html === 'string' ? mail.html : '';
        const text = (mail.text ?? wordsOf(html)).slice(0, 20_000);
        mails.push({ from: from?.address?.toLowerCase() ?? '', fromName: from?.name, subject: mail.subject ?? '', text, links: linksOf(html, text), at: new Date(m.internalDate ?? 0).getTime() });
      }
    }
    return mails;
  });

const unescape = (s: string): string => s.replace(/&amp;/g, '&').replace(/&#x3D;|&#61;/gi, '=').replace(/&quot;/g, '"');
const spaced = (s: string): string => unescape(s).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const LONGEST_TAG = 5000;
const MOST_LINKS = 200;

/** Goes through it once and never back, so no mail can keep the vault busy. */
function readHtml(html: string): { text: string; links: Mail['links'] } {
  const small = html.toLowerCase();
  const text: string[] = [];
  const links: Mail['links'] = [];
  let link: { url: string; from: number } | undefined;
  for (let at = 0; at < html.length; ) {
    const open = html.indexOf('<', at);
    text.push(html.slice(at, open < 0 ? undefined : open));
    const close = open < 0 ? -1 : html.indexOf('>', open);
    if (close < 0) break;
    text.push(' ');
    at = close + 1;
    const tag = html.slice(open, Math.min(at, open + LONGEST_TAG));
    const name = /^<\/?[a-z]+/i.exec(tag)?.[0].toLowerCase();
    if (name === '<style' || name === '<script' || name === '<head') {
      const end = small.indexOf(`</${name.slice(1)}`, at);
      if (end < 0) break;
      at = end;
    } else if (name === '<a') {
      const url = /\shref\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag);
      link = url ? { url: unescape(url[1] ?? url[2]).trim(), from: text.length } : undefined;
    } else if (name === '</a' && link && links.length < MOST_LINKS) {
      links.push({ url: link.url, words: spaced(text.slice(link.from).join('')).slice(0, 200) });
      link = undefined;
    }
  }
  return { text: spaced(text.join('')), links };
}
const wordsOf = (html: string): string => readHtml(html).text;

export function linksOf(html: string, text: string): Mail['links'] {
  const { links } = readHtml(html);
  if (links.length > 0) return links;
  return [...text.matchAll(/https:\/\/[^\s<>"')\]]+/g)].map((m) => ({ url: m[0].replace(/[.,]+$/, ''), words: text.slice(Math.max(0, m.index - 80), m.index).split('\n').pop() ?? '' }));
}
