const SHORTEST = 15;
const KNOWN = [
  'correcthorsebatterystaple', 'thequickbrownfox', 'iloveyousomuch', 'letmeinletmein', 'opensesame', 'passwordpassword', 'wachtwoordwachtwoord',
  'mijnwachtwoord', 'mypassword', 'masterpassword', 'hoofdwachtwoord', 'onceuponatime', 'administrator', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop',
  '1q2w3e4r5t6y', 'qazwsxedc', '1qaz2wsx', 'tobeornottobe', 'maytheforcebewithyou', 'supercalifragilisticexpialidocious', 'welkomwelkom', 'chutechutechute',
];
const RUNS = 'abcdefghijklmnopqrstuvwxyz abcdefghijklmnopqrstuvwxyz 01234567890123456789012345678901234567890123456789 zyxwvutsrqponmlkjihgfedcba 98765432109876543210987654321098765432109876543210';

/** Why this cannot be the master password, or nothing. No rules about symbols: length is what counts (NIST SP 800-63B-4). */
export function passwordProblem(master: string): string | undefined {
  const text = master.normalize('NFKC');
  if ([...text].length < SHORTEST) return `Use at least ${SHORTEST} characters. A few words that only you would put together work well.`;
  const low = text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  if (new Set(low).size < 5 || /^(.{1,8}?)\1+$/.test(low)) return 'This repeats itself too much.';
  if (RUNS.includes(low)) return 'This is a row of letters or digits.';
  // What is left when the well-known part is taken out has to stand by itself.
  if (KNOWN.some((k) => low.includes(k) && low.replace(k, '').length < 8)) return 'Many people use this one. Choose something of your own.';
  return undefined;
}
