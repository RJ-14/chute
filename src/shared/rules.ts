/** What Chute may do where. The engine decides with these; the model never sees or weighs them. */
export type Ability = 'look' | 'act' | 'send' | 'change' | 'pay' | 'signin';
export type RuleAnswer = 'yes' | 'ask' | 'never';

export interface AppRule {
  id: string;
  /** An app name ("Mail") or a website ("mail.google.com"). */
  target: string;
  ability: Ability;
  answer: RuleAnswer;
  /** Only for sending: the one person or channel it is about. */
  recipient?: string;
  source: 'user' | 'learned' | 'builtin';
  createdAt: number;
}

export type RuleInput = Pick<AppRule, 'target' | 'ability' | 'answer' | 'recipient'>;

export interface RuleSuggestion {
  id: string;
  text: string;
}

export interface Place {
  app: string;
  title?: string;
  url?: string;
}

export const ABILITIES: Ability[] = ['look', 'act', 'send', 'change', 'pay', 'signin'];

const STRICTNESS: Record<RuleAnswer, number> = { yes: 0, ask: 1, never: 2 };
const BROWSER = /chrome|chromium|msedge|microsoft edge|firefox|safari|brave|opera|vivaldi|^arc$|^zen/i;
/** Windows runs store apps in one shared host; only the window title says which app it is. */
const SHARED_HOST = /^applicationframehost$/i;
const ALIASES: Record<string, string> = {
  'google chrome': 'chrome', 'microsoft edge': 'edge', msedge: 'edge', winword: 'word', 'microsoft word': 'word', 'microsoft excel': 'excel',
  powerpnt: 'powerpoint', 'microsoft powerpoint': 'powerpoint', olk: 'outlook', 'microsoft outlook': 'outlook', code: 'vs code',
  'visual studio code': 'vs code', 'file explorer': 'explorer',
};
/** Endings that are also file types or product names, so "Node.js" stays an app. */
const NOT_A_DOMAIN = /\.(js|exe|app|py|txt|md)$/i;

export const isBrowser = (app: string): boolean => BROWSER.test(app);
export const isSite = (target: string): boolean => /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}$/u.test(target.trim()) && !NOT_A_DOMAIN.test(target.trim());

const appName = (raw: string): string => {
  const name = raw.toLowerCase().replace(/\.(exe|app)$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return ALIASES[name] ?? name;
};

/** The host without "www."; browsers often leave out "https://". */
export function hostOf(url?: string): string | undefined {
  const text = url?.trim();
  if (!text || /\s/.test(text)) return undefined;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase().replace(/\.$/, '');
    return host.includes('.') || host === 'localhost' ? host.replace(/^www\./, '') : undefined;
  } catch {
    return undefined;
  }
}

const siteName = (target: string): string => target.trim().toLowerCase().replace(/^www\./, '');
export const sameTarget = (a: string, b: string): boolean => (isSite(a) || isSite(b) ? siteName(a) === siteName(b) : appName(a) === appName(b));
const hasWord = (text: string, word: string): boolean => ` ${text} `.includes(` ${word} `);

/** A rule that allows something needs certainty; a rule that forbids something also counts in doubt. */
export function matches(rule: AppRule, place: Place, recipient?: string): boolean {
  if (rule.recipient && rule.recipient.toLowerCase() !== recipient?.toLowerCase()) return false;
  if (isSite(rule.target)) {
    const site = siteName(rule.target);
    const host = hostOf(place.url);
    if (host) return host === site || host.endsWith(`.${site}`);
    if (rule.answer === 'yes' || !isBrowser(place.app)) return false;
    const brand = site.split('.')[0];
    return brand.length >= 4 && hasWord(appName(place.title ?? ''), brand);
  }
  const wanted = appName(rule.target);
  if (!wanted) return false;
  const app = appName(SHARED_HOST.test(place.app) ? (place.title ?? '') : place.app);
  return app === wanted || (rule.answer !== 'yes' && hasWord(app, wanted));
}

const weight = (r: AppRule): number => (r.recipient ? 1000 : 0) + (isSite(r.target) ? 10 + siteName(r.target).split('.').length : 0);

/** The most specific rule wins; on a tie, the stricter one. */
export function decide(rules: AppRule[], ability: Ability, place: Place, recipient?: string): AppRule | undefined {
  return rules
    .filter((r) => r.ability === ability && matches(r, place, recipient))
    .sort((a, b) => weight(b) - weight(a) || STRICTNESS[b.answer] - STRICTNESS[a.answer])[0];
}

const HIDDEN = [
  // Password managers
  '1Password', 'Bitwarden', 'LastPass', 'Dashlane', 'KeePass', 'KeePassXC', 'Proton Pass', 'NordPass', 'Enpass', 'Keeper', 'RoboForm', 'Passwords',
  'Keychain Access', '1password.com', '1password.eu', 'vault.bitwarden.com', 'vault.bitwarden.eu', 'lastpass.com', 'app.dashlane.com', 'pass.proton.me',
  'app.nordpass.com', 'keepersecurity.com', 'passwords.google.com',
  // Banks and payment services
  'ING', 'Rabobank', 'ABN AMRO', 'Bunq', 'Revolut', 'N26', 'PayPal', 'ing.nl', 'ing.be', 'ing.de', 'rabobank.nl', 'abnamro.nl', 'snsbank.nl', 'asnbank.nl',
  'regiobank.nl', 'triodos.nl', 'knab.nl', 'bunq.com', 'vanlanschotkempen.com', 'kbc.be', 'belfius.be', 'bnpparibasfortis.be', 'revolut.com', 'n26.com',
  'wise.com', 'paypal.com', 'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'citi.com', 'capitalone.com', 'hsbc.com', 'hsbc.co.uk', 'barclays.co.uk',
  'lloydsbank.co.uk', 'natwest.com', 'santander.co.uk', 'monzo.com', 'starlingbank.com', 'deutsche-bank.de', 'commerzbank.de', 'sparkasse.de', 'dkb.de',
  'mabanque.bnpparibas', 'credit-agricole.fr', 'santander.es', 'bbva.es', 'intesasanpaolo.com',
];

export const HIDDEN_BY_DEFAULT: AppRule[] = HIDDEN.map((target) => ({
  id: `builtin-${target.toLowerCase()}`, target, ability: 'look', answer: 'never', source: 'builtin', createdAt: 0,
}));

export const withDefaults = (own: AppRule[]): AppRule[] => [
  ...own,
  ...HIDDEN_BY_DEFAULT.filter((d) => !own.some((r) => r.ability === d.ability && !r.recipient && sameTarget(r.target, d.target))),
];

const DOING: Record<Ability, [does: string, before: string]> = {
  look: ['looks', 'looking'],
  act: ['clicks and types', 'clicking and typing'],
  send: ['sends', 'sending'],
  change: ['changes and deletes', 'changing or deleting'],
  pay: ['pays', 'paying'],
  signin: ['signs in', 'signing in'],
};

export const ruleWords = (r: Pick<AppRule, 'ability' | 'answer' | 'recipient'>): string => {
  const [does, before] = DOING[r.ability];
  const to = r.recipient ? ` to ${r.recipient}` : '';
  return r.answer === 'never' ? `never ${does}${to}` : r.answer === 'ask' ? `asks before ${before}${to}` : `${does}${to} without asking`;
};

export const ruleSentence = (r: AppRule): string => `${isSite(r.target) ? 'On' : 'In'} ${r.target} it ${ruleWords(r)}.`;
