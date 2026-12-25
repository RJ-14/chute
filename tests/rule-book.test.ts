// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { RuleBook } from '../src/main/rules/ruleBook';
import { A11ySnapshot, ComputerAction } from '../src/shared/types';

let store: LocalStore;
let rules: RuleBook;
beforeEach(async () => {
  store = new LocalStore(null);
  await store.init();
  rules = new RuleBook(store);
});

const button = (name: string): A11ySnapshot['nodes'][0] => ({ id: name, role: 'Button', name, bounds: { x: 0, y: 0, width: 80, height: 20 } });
const mail = (to?: string, over: Partial<A11ySnapshot> = {}): A11ySnapshot => ({
  platform: 'darwin', windowTitle: 'New message', processName: 'Mail', capturedAt: 0, captureDurationMs: 0,
  nodes: [
    ...(to === undefined ? [] : [{ id: 'to', role: 'Edit', name: 'To:', value: to, bounds: { x: 0, y: 50, width: 300, height: 20 } }]),
    button('Send'), button('Pay €10'), button('Delete'), button('Move to Trash'), button('Post'), button('Sign in'), button('Next'),
  ],
  ...over,
});
const press = (label: string): ComputerAction => ({ type: 'click', x: 5, y: 5, elementId: label, label });
const approve = (action: ComputerAction, screen: A11ySnapshot, times: number, outcome: 'same' | 'changed' | 'refused' = 'same') => {
  for (let i = 0; i < times; i++) rules.noted(rules.check(action, screen), outcome);
};

describe('what may happen', () => {
  it('asks before risky steps, and only then', () => {
    expect(rules.check(press('Next'), mail()).answer).toBe('yes');
    expect(rules.check(press('Sign in'), mail()).answer).toBe('yes');
    for (const label of ['Send', 'Pay €10', 'Delete', 'Post']) expect(rules.check(press(label), mail()).answer, label).toBe('ask');
    store.updateSettings({ confirmRisky: false });
    expect(rules.check(press('Send'), mail()).answer).toBe('yes');
  });

  it('a rule holds even when asking is switched off', () => {
    store.updateSettings({ confirmRisky: false });
    rules.save({ target: 'Mail', ability: 'send', answer: 'never' });
    rules.save({ target: 'Mail', ability: 'signin', answer: 'ask' });
    expect(rules.check(press('Send'), mail())).toMatchObject({ answer: 'never', reason: 'In Mail it never sends.' });
    expect(rules.check(press('Sign in'), mail()).answer).toBe('ask');
  });

  it('does nothing at all where it may not look or click', () => {
    rules.save({ target: 'Bank', ability: 'look', answer: 'never' });
    rules.save({ target: 'Notes', ability: 'act', answer: 'never' });
    expect(rules.check(press('Next'), mail(undefined, { processName: 'Bank' })).answer).toBe('never');
    expect(rules.check({ type: 'type', text: 'x' }, mail(undefined, { processName: 'Notes' })).answer).toBe('never');
    expect(rules.check({ type: 'wait', durationMs: 1 } as ComputerAction, mail(undefined, { processName: 'Notes' })).answer).toBe('yes');
    expect(rules.check({ type: 'fetch_url', url: 'https://mijn.ing.nl' }, mail()).answer).toBe('never');
  });

  it('keeps asking for payments, permanent deletion and people it never wrote to, whatever the rule says', () => {
    for (const ability of ['pay', 'change', 'send'] as const) rules.save({ target: 'Mail', ability, answer: 'yes' });
    expect(rules.check(press('Pay €10'), mail()).answer).toBe('ask');
    expect(rules.check(press('Delete'), mail()).answer).toBe('ask');
    expect(rules.check(press('Move to Trash'), mail()).answer).toBe('yes');
    expect(rules.check(press('Send'), mail()).answer).toBe('ask');
    expect(rules.check(press('Send'), mail('noor@x.nl')).answer).toBe('ask');
    approve(press('Send'), mail('noor@x.nl'), 1);
    expect(rules.check(press('Send'), mail('Noor@x.nl')).answer).toBe('yes');
    expect(rules.check(press('Send'), mail('noor@x.nl; ted@x.nl')).answer).toBe('ask');
  });
});

describe('learning from answers', () => {
  it('suggests a rule after three equal answers, once', () => {
    approve(press('Send'), mail('noor@x.nl'), 2);
    expect(rules.takeSuggestion()).toBeUndefined();
    approve(press('Send'), mail('noor@x.nl'), 1);
    const s = rules.takeSuggestion()!;
    expect(s.text).toBe('You approved the last 3 messages to noor@x.nl in Mail. Stop asking there?');
    expect(rules.takeSuggestion()).toBeUndefined();
    const own = rules.answerSuggestion(s.id, true);
    expect(own[0]).toMatchObject({ target: 'Mail', ability: 'send', answer: 'yes', recipient: 'noor@x.nl', source: 'learned' });
    expect(rules.check(press('Send'), mail('noor@x.nl')).answer).toBe('yes');
    expect(rules.check(press('Send'), mail('ted@x.nl')).answer).toBe('ask');
    rules.remove(own[0].id);
    expect(rules.check(press('Send'), mail('noor@x.nl')).answer).toBe('ask');
    approve(press('Send'), mail('noor@x.nl'), 1);
    expect(rules.takeSuggestion()).toBeUndefined();
  });

  it('needs twice as many after a no', () => {
    approve(press('Send'), mail('noor@x.nl'), 3);
    rules.answerSuggestion(rules.takeSuggestion()!.id, false);
    approve(press('Send'), mail('noor@x.nl'), 5);
    expect(rules.takeSuggestion()).toBeUndefined();
    approve(press('Send'), mail('noor@x.nl'), 1);
    expect(rules.takeSuggestion()?.text).toContain('last 6 messages');
  });

  it.each(['changed', 'refused'] as const)('starts over when one was %s', (outcome) => {
    approve(press('Send'), mail('noor@x.nl'), 2);
    approve(press('Send'), mail('noor@x.nl'), 1, outcome);
    approve(press('Send'), mail('noor@x.nl'), 2);
    expect(rules.takeSuggestion()).toBeUndefined();
  });

  it('never learns to pay, to delete for good, or to write to someone it cannot name', () => {
    approve(press('Pay €10'), mail(), 9);
    approve(press('Delete'), mail(), 9);
    approve(press('Send'), mail(), 9);
    approve(press('Send'), mail('x'.repeat(80)), 9);
    expect(rules.takeSuggestion()).toBeUndefined();
    approve(press('Move to Trash'), mail(), 3);
    expect(rules.takeSuggestion()?.text).toBe('You approved the last 3 deletions in Mail. Stop asking there?');
  });

  it('knows who a chat is with, whatever the number of unread messages', () => {
    const chat = (title: string) => mail(undefined, { processName: 'WhatsApp', windowTitle: title });
    const say: ComputerAction = { type: 'type', text: 'the secret plan', pressEnter: true };
    approve(say, chat('(2) Noor'), 1);
    approve(say, chat('Noor'), 1);
    approve(say, chat('(1) Noor - WhatsApp'), 1);
    expect(rules.takeSuggestion()?.text).toBe('You approved the last 3 messages to Noor in WhatsApp. Stop asking there?');
    expect(JSON.stringify([store.getSettingValue('ruleCases', {}), rules.list()])).not.toContain('secret');
  });

  it('uses the site instead of the browser', () => {
    approve(press('Post'), mail(undefined, { processName: 'chrome', activeUrl: 'https://forum.example.com/t/1' }), 3);
    const s = rules.takeSuggestion()!;
    expect(s.text).toBe('You approved the last 3 posts on forum.example.com. Stop asking there?');
    rules.answerSuggestion(s.id, true);
    expect(rules.check(press('Post'), mail(undefined, { processName: 'msedge', activeUrl: 'https://forum.example.com/t/2' })).answer).toBe('yes');
    expect(rules.check(press('Send'), mail(undefined, { processName: 'msedge', activeUrl: 'https://forum.example.com/t/2' })).answer).toBe('ask');
  });
});

it('replaces a rule about the same thing and refuses an empty one', () => {
  rules.save({ target: 'Mail', ability: 'send', answer: 'never' });
  expect(rules.save({ target: 'mail', ability: 'send', answer: 'ask' })).toHaveLength(1);
  expect(() => rules.save({ target: '  ', ability: 'send', answer: 'ask' })).toThrow();
  expect(() => rules.save({ target: 'Mail', ability: 'fly' as 'send', answer: 'ask' })).toThrow();
});
