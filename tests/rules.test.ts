// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AppRule, decide, HIDDEN_BY_DEFAULT, hostOf, isSite, matches, ruleSentence, withDefaults } from '../src/shared/rules';

let n = 0;
const rule = (target: string, ability: AppRule['ability'], answer: AppRule['answer'], recipient?: string): AppRule => ({
  id: String(++n), target, ability, answer, recipient, source: 'user', createdAt: n,
});
const answer = (rules: AppRule[], ability: AppRule['ability'], place: Parameters<typeof decide>[2], to?: string) => decide(rules, ability, place, to)?.answer;

describe('which rule applies', () => {
  it('prefers a recipient over a site, a longer site over a shorter one, and a site over an app', () => {
    const rules = [
      rule('Chrome', 'send', 'never'), rule('google.com', 'send', 'yes'), rule('mail.google.com', 'send', 'ask'), rule('mail.google.com', 'send', 'yes', 'noor@x.nl'),
    ];
    const gmail = { app: 'chrome.exe', url: 'https://mail.google.com/mail/u/0' };
    expect(answer(rules, 'send', gmail, 'Noor@x.nl')).toBe('yes');
    expect(answer(rules, 'send', gmail, 'ted@x.nl')).toBe('ask');
    expect(answer(rules, 'send', { app: 'Google Chrome', url: 'https://docs.google.com' })).toBe('yes');
    expect(answer(rules, 'send', { app: 'chrome', url: 'https://example.com' })).toBe('never');
    expect(answer(rules, 'pay', gmail)).toBeUndefined();
  });

  it('takes the stricter one on a tie', () => {
    expect(answer([rule('Mail', 'send', 'yes'), rule('mail', 'send', 'ask')], 'send', { app: 'Mail' })).toBe('ask');
    expect(answer([rule('Mail', 'send', 'never'), rule('mail', 'send', 'ask')], 'send', { app: 'Mail' })).toBe('never');
  });

  it('lets a looser rule count only for exactly that app, a stricter one also for names that contain it', () => {
    expect(answer([rule('Mail', 'send', 'yes')], 'send', { app: 'Proton Mail' })).toBeUndefined();
    expect(answer([rule('Mail', 'send', 'never')], 'send', { app: 'Proton Mail' })).toBe('never');
    expect(answer([rule('Mail', 'send', 'never')], 'send', { app: 'Mailspring' })).toBeUndefined();
    expect(answer([rule('Word', 'act', 'yes')], 'act', { app: 'WINWORD.EXE' })).toBe('yes');
    expect(answer([rule('Edge', 'act', 'yes')], 'act', { app: 'msedge' })).toBe('yes');
  });

  it('is not fooled by an address that only looks like the site', () => {
    const r = rule('ing.nl', 'look', 'never');
    expect(matches(r, { app: 'chrome', url: 'https://mijn.ing.nl/x' })).toBe(true);
    expect(matches(r, { app: 'chrome', url: 'ing.nl/inloggen' })).toBe(true);
    expect(matches(r, { app: 'chrome', url: 'https://ing.nl.evil.com' })).toBe(false);
    expect(matches(r, { app: 'chrome', url: 'https://evil.com/?q=ing.nl' })).toBe(false);
    expect(matches(r, { app: 'chrome', url: 'https://booking.nl' })).toBe(false);
  });

  it('stays strict when a browser does not tell its address', () => {
    const at = { app: 'firefox', title: 'Rabobank - Inloggen — Mozilla Firefox' };
    expect(matches(rule('rabobank.nl', 'look', 'never'), at)).toBe(true);
    expect(matches(rule('rabobank.nl', 'send', 'yes'), at)).toBe(false);
    expect(matches(rule('rabobank.nl', 'look', 'never'), { app: 'Notepad', title: 'Rabobank' })).toBe(false);
    expect(matches(rule('ing.nl', 'look', 'never'), { app: 'firefox', title: 'Lief zijn ing' })).toBe(false);
  });

  it('recognises a store app by its window, because Windows gives them all one name', () => {
    expect(matches(rule('Bunq', 'look', 'never'), { app: 'ApplicationFrameHost', title: 'bunq' })).toBe(true);
  });
});

describe('defaults', () => {
  it('hides banks and password managers until the user decides otherwise', () => {
    for (const place of [{ app: '1Password' }, { app: 'KeePassXC' }, { app: 'chrome', url: 'https://bankieren.rabobank.nl' }, { app: 'Safari', url: 'https://www.paypal.com/myaccount' }]) {
      expect(answer(withDefaults([]), 'look', place), JSON.stringify(place)).toBe('never');
    }
    expect(answer(withDefaults([]), 'look', { app: 'Mail' })).toBeUndefined();
    const own = [rule('PayPal.com', 'look', 'yes')];
    expect(answer(withDefaults(own), 'look', { app: 'Safari', url: 'https://paypal.com' })).toBe('yes');
    expect(withDefaults(own)).toHaveLength(HIDDEN_BY_DEFAULT.length);
  });
});

it('reads as a sentence', () => {
  expect(ruleSentence(rule('Mail', 'send', 'ask'))).toBe('In Mail it asks before sending.');
  expect(ruleSentence(rule('Bank', 'look', 'never'))).toBe('In Bank it never looks.');
  expect(ruleSentence(rule('Mail', 'send', 'yes', 'noor@x.nl'))).toBe('In Mail it sends to noor@x.nl without asking.');
  expect(ruleSentence(rule('github.com', 'act', 'ask'))).toBe('On github.com it asks before clicking and typing.');
  expect(ruleSentence(rule('Finder', 'change', 'yes'))).toBe('In Finder it changes and deletes without asking.');
});

it('tells sites from apps', () => {
  expect([isSite('ing.nl'), isSite('mail.google.com'), isSite('Mail'), isSite('Node.js')]).toEqual([true, true, false, false]);
  expect(hostOf('https://www.Example.com/a')).toBe('example.com');
  expect(hostOf('not an address')).toBeUndefined();
});
