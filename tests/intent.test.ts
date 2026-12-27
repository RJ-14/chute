/** What one typed line means: a setting, a rule, something to open, or simply a task. */
import { describe, expect, it } from 'vitest';
import { readIntent } from '../src/renderer/intent';
import { AppSettings } from '../src/shared/types';

const now = { ttsRate: 1, ttsVolume: 0.5, level: 'permissive' } as AppSettings;
const read = (text: string) => readIntent(text, now);

describe('settings', () => {
  it.each([
    ['captions off', { liveCaptionsEnabled: false }],
    ['Turn captions off.', { liveCaptionsEnabled: false }],
    ['please turn on captions', { liveCaptionsEnabled: true }],
    ['ondertiteling uit', { liveCaptionsEnabled: false }],
    ['zet de ondertiteling aan', { liveCaptionsEnabled: true }],
    ['preview only', { dryRun: true }],
    ['you may click and type', { dryRun: false }],
    ['je mag klikken en typen', { dryRun: false }],
    ['ask before sending', { level: 'sensible' }],
    ['safe mode', { level: 'safe' }],
    ['wees voorzichtig', { level: 'safe' }],
    ['talk slower', { ttsRate: 0.85 }],
    ['praat sneller', { ttsRate: 1.15 }],
    ['talk louder', { ttsVolume: 0.65 }],
  ])('%s', (text, patch) => expect(read(text)).toMatchObject({ kind: 'setting', patch }));

  it('words only make Chute more careful', () => {
    expect(readIntent('ask before sending', { ...now, level: 'safe' })).toMatchObject({ patch: { level: 'safe' } });
    // “On a leash” asks before sending already, and before every change too.
    expect(readIntent('ask before sending', { ...now, level: 'leash' })).toMatchObject({ patch: { level: 'leash' } });
    expect(readIntent('ask before sending', { ...now, level: 'permissive' })).toMatchObject({ patch: { level: 'sensible' } });
    for (const t of ['god mode', 'turn on god mode', 'level permissive', 'permissive mode', 'stop asking']) expect(read(t).kind).toBe('task');
  });

  it('stays within what the voice can do', () => {
    expect(readIntent('talk faster', { ttsRate: 2, ttsVolume: 1 } as AppSettings)).toMatchObject({ patch: { ttsRate: 2 } });
  });

  it('says in words what Enter will do, and what was done', () => {
    expect(read('captions off')).toMatchObject({ label: 'turn captions off', done: 'Captions are off.' });
  });
});

describe('rules', () => {
  it.each([
    ['never look at my mail', { target: 'mail', ability: 'look', answer: 'never' }],
    ['Never click in Excel', { target: 'Excel', ability: 'act', answer: 'never' }],
    ['never send anything in Slack', { target: 'Slack', ability: 'send', answer: 'never' }],
    ['ask before sending in Slack', { target: 'Slack', ability: 'send', answer: 'ask' }],
    ['always ask me before deleting in Photos', { target: 'Photos', ability: 'change', answer: 'ask' }],
    ['kijk nooit naar mijn mail', { target: 'mail', ability: 'look', answer: 'never' }],
    ['verstuur nooit iets in Slack', { target: 'Slack', ability: 'send', answer: 'never' }],
    ['vraag het eerst voor het versturen in Slack', { target: 'Slack', ability: 'send', answer: 'ask' }],
    ['never look at mijn.ing.nl', { target: 'mijn.ing.nl', ability: 'look', answer: 'never' }],
  ])('%s', (text, rule) => expect(read(text)).toMatchObject({ kind: 'rule', rule }));

  it('never loosens anything by a typed sentence', () => {
    for (const t of ['send without asking in Mail', 'always look at my bank', 'stop asking before sending', 'never ask before sending in Mail']) expect(read(t).kind).toBe('task');
  });
});

describe('opening', () => {
  it.each([
    ['skills', 'skills'], ['open skills', 'skills'], ['open my skills', 'skills'], ['toon de vaardigheden', 'skills'], ['what do you know about me?', 'known'],
    ['wat weet je over mij', 'known'], ['what did you do', 'did'], ['connected tools', 'tools'], ['api keys', 'thinking'], ['updates', 'computer'], ['app rules', 'home'],
  ])('%s', (text, panel) => expect(read(text)).toMatchObject({ kind: 'open', panel }));

  it('replays the tour', () => expect(read('Show me around').kind).toBe('tour'));
});

describe('everything else is a task', () => {
  it.each([
    'open skills folder in Explorer', 'never look at my mail without asking', 'never send mail in Slack or Teams', 'open settings', 'turn off the sound', 'turn captions off in YouTube', 'reply to Noor', 'never look at my screen', 'write a mail about updates', '',
    'never look at my mail without telling Noor about the meeting we planned', 'turn the volume up', 'show me the updates of Windows',
  ])('%s', (text) => expect(read(text).kind).toBe('task'));
});

describe('later', () => {
  const at = new Date(2026, 11, 26, 14, 42);
  it.each([
    ['remind me to call Tom in an hour', 'remind you today at 15:42'],
    ['Ask me how I feel every day at 20:00.', 'ask “How do you feel?” every day at 20:00'],
    ['shut down my computer when nothing has happened for 30 minutes', 'shut down the computer when nothing has happened for 30 minutes, after your yes'],
  ])('%s', (text, label) => expect(readIntent(text, now, at)).toMatchObject({ kind: 'automation', label }));

  it('leaves everything with more in it to the model', () => {
    expect(readIntent('remind me to call Tom at 5 and email Anna', now, at).kind).toBe('task');
  });
});
