// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { atLevel, decideNeed, Level, Need, PermissionAnswer, PermissionRule, permissionSentence, Says, stricter, Topic } from '../src/shared/permissions';

const levels: Level[] = ['safe', 'sensible', 'leash', 'permissive', 'god'];
const rule = (kind: PermissionRule['kind'], target: string, answer: PermissionAnswer): PermissionRule => ({ id: `${target}|${answer}`, kind, target, answer, createdAt: 0 });
const file = (path: string, change = false, drive?: 'usb'): Need => ({ kind: 'file', path, change, drive });
const says = (need: Need, rules: PermissionRule[] = []) => levels.map((l) => decideNeed(l, rules, need).says);

it.each<[Topic, Says[]]>([
  ['open', ['never', 'once', 'yes', 'yes', 'yes']],
  ['app', ['once', 'yes', 'yes', 'yes', 'yes']],
  ['change', ['ask', 'once', 'ask', 'yes', 'yes']],
  ['tool', ['never', 'once', 'ask', 'yes', 'yes']],
  ['command', ['never', 'ask', 'ask', 'yes', 'yes']],
  ['print', ['never', 'ask', 'ask', 'yes', 'yes']],
  ['send', ['ask', 'ask', 'ask', 'yes', 'yes']],
  ['bin', ['ask', 'ask', 'ask', 'yes', 'yes']],
  ['forGood', ['never', 'ask', 'ask', 'ask', 'yes']],
  ['pay', ['never', 'ask', 'ask', 'ask', 'yes']],
  ['wipe', ['never', 'never', 'never', 'ask', 'yes']],
])('the levels, for "%s"', (topic, row) => expect(levels.map((l) => atLevel(l, topic))).toEqual(row));

describe('without a rule', () => {
  it('the level decides', () => {
    expect(says(file('C:\\Photos\\a.jpg'))).toEqual(['never', 'once', 'yes', 'yes', 'yes']);
    expect(says(file('C:\\Photos\\a.jpg', true))).toEqual(['never', 'once', 'ask', 'yes', 'yes']);
    expect(says({ kind: 'feature', id: 'terminal' })).toEqual(['never', 'ask', 'ask', 'yes', 'yes']);
    expect(says({ kind: 'feature', id: 'tool:files' })).toEqual(['never', 'once', 'ask', 'yes', 'yes']);
    expect(says({ kind: 'feature', id: 'clipboard' })).toEqual(['yes', 'yes', 'yes', 'yes', 'yes']);
    expect(says({ kind: 'device', id: 'camera' })).toEqual(['never', 'once', 'yes', 'yes', 'yes']);
    expect(says({ kind: 'device', id: 'printer' })).toEqual(['never', 'ask', 'ask', 'yes', 'yes']);
    // Something found on the network later.
    expect(says({ kind: 'device', id: 'net:nas' })).toEqual(['never', 'once', 'yes', 'yes', 'yes']);
  });
});

describe('with rules', () => {
  const rules = [rule('file', 'C:\\Docs', 'yes'), rule('file', 'C:\\Docs\\Tax', 'never'), rule('file', 'C:\\Docs\\Tax\\2026', 'read'), rule('file', 'C:\\Docs\\Tax\\2026\\plan.txt', 'yes')];
  const at = (path: string, change = false) => decideNeed('sensible', rules, file(path, change)).says;
  it('the most precise one wins', () => {
    expect([at('C:\\Docs\\a.txt', true), at('C:\\Docs\\Tax\\a.txt'), at('C:\\Docs\\Tax\\2026\\a.txt'), at('C:\\Docs\\Tax\\2026\\a.txt', true), at('C:\\Docs\\Tax\\2026\\plan.txt', true)]).toEqual(['yes', 'never', 'yes', 'never', 'yes']);
  });
  it('a name that only starts the same is another folder, and spelling makes no difference', () => {
    expect(at('C:\\Docs\\Taxes\\a.txt')).toBe('yes');
    expect([at('c:/docs/TAX/a.txt'), at('C:\\Docs\\Tax'), at('C:\\Docs\\Tax\\')]).toEqual(['never', 'never', 'never']);
    expect(decideNeed('permissive', [rule('file', '/home/me/Tax/', 'never')], file('/home/me/Tax/x')).says).toBe('never');
    expect(decideNeed('permissive', [rule('file', 'D:\\', 'never')], file('D:\\x')).says).toBe('never');
    expect(decideNeed('permissive', [rule('file', '/', 'never')], file('/x')).says).toBe('never');
  });
  it('of two equals the strictest one counts', () => {
    for (const both of [[rule('file', 'C:\\A', 'yes'), rule('file', 'C:\\a\\', 'never')], [rule('file', 'C:\\A', 'never'), rule('file', 'C:\\A', 'yes')]]) expect(decideNeed('leash', both, file('C:\\A\\x')).says).toBe('never');
  });
  it('a drive counts when there is no rule for the folder', () => {
    const usb = [rule('device', 'usb', 'never'), rule('file', 'E:\\Music', 'read')];
    expect(decideNeed('permissive', usb, file('E:\\x', false, 'usb')).says).toBe('never');
    expect(decideNeed('permissive', usb, file('E:\\Music\\x', false, 'usb')).says).toBe('yes');
  });
  it('when only a name is known, it can forbid but not allow', () => {
    const need: Need = { kind: 'file', name: 'Tax', change: false };
    expect(decideNeed('leash', rules, need).says).toBe('never');
    expect(decideNeed('sensible', [rule('file', 'C:\\Tax', 'yes')], need).says).toBe('once');
    const inWord: Need = { ...need, name: 'a.docx', app: 'WINWORD.EXE' };
    expect([decideNeed('sensible', [rule('feature', 'files:winword', 'yes')], inWord).says, decideNeed('sensible', [rule('feature', 'files:winword', 'yes'), ...rules], { ...inWord, name: 'tax' }).says]).toEqual(['yes', 'never']);
  });
  it('Safe asks about every change, also in a folder that is allowed', () => {
    expect(says(file('C:\\Docs\\a.txt', true), rules)).toEqual(['ask', 'yes', 'yes', 'yes', 'yes']);
    expect(says(file('C:\\Docs\\a.txt'), rules)).toEqual(['yes', 'yes', 'yes', 'yes', 'yes']);
  });
  it('"never" and "only open" hold in God mode, "asks" does not', () => {
    const god = (answer: PermissionAnswer, change = true) => decideNeed('god', [rule('file', 'C:\\A', answer)], file('C:\\A\\x', change)).says;
    expect([god('never'), god('read'), god('read', false), god('ask'), god('yes')]).toEqual(['never', 'never', 'yes', 'yes', 'yes']);
  });
});

it('reads as a sentence, and knows which level is stricter', () => {
  expect([rule('file', 'C:\\Users\\me\\Tax', 'never'), rule('device', 'usb', 'never'), rule('feature', 'terminal', 'ask'), rule('file', '/x/Downloads', 'read')].map(permissionSentence)).toEqual([
    'It never touches Tax.', 'It never uses USB drives.', 'It asks before using a terminal.', 'It may only open Downloads.',
  ]);
  expect([stricter('god', 'safe'), stricter('sensible', 'permissive')]).toEqual(['safe', 'sensible']);
});
