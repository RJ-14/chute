/** How free Chute is, and what the user allows or forbids. The engine decides with this; a model never does. */
export type Level = 'safe' | 'sensible' | 'leash' | 'permissive' | 'god';
export type SavedLevel = Exclude<Level, 'god'>;
/** `guest`: somebody else asks while the owner's level is freer than Sensible. No level to choose. */
export type AnyLevel = Level | 'guest';
export const LEVELS: Array<{ id: Level; name: string; note: string }> = [
  { id: 'safe', name: 'Safe', note: 'Stays out of everything you did not allow, and never pays.' },
  { id: 'sensible', name: 'Sensible', note: 'Asks once about new folders and devices, and before it sends, pays or deletes.' },
  { id: 'leash', name: 'On a leash', note: 'Looks around freely, and asks before every change.' },
  { id: 'permissive', name: 'Permissive', note: 'Goes ahead, and only asks before paying, deleting for good and shutting down.' },
  { id: 'god', name: 'God mode', note: 'Asks nothing, for a while. Your own “never” rules still count.' },
];
export const isLevel = (v: unknown): v is Level => LEVELS.some((l) => l.id === v);
const rank = (l: Level): number => LEVELS.findIndex((x) => x.id === l);
export const levelName = (level: AnyLevel): string => LEVELS.find((l) => l.id === level)?.name ?? 'Sensible';

/** `once`: asked the first time, and the answer can become a rule. */
export type Says = 'yes' | 'once' | 'ask' | 'never';
export type Topic = 'open' | 'app' | 'change' | 'tool' | 'command' | 'print' | 'send' | 'bin' | 'forGood' | 'pay' | 'wipe';

const TABLE: Record<Topic, [safe: Says, sensible: Says, leash: Says, permissive: Says]> = {
  open: ['never', 'once', 'yes', 'yes'],
  app: ['once', 'yes', 'yes', 'yes'],
  change: ['ask', 'once', 'ask', 'yes'],
  tool: ['never', 'once', 'ask', 'yes'],
  command: ['never', 'ask', 'ask', 'yes'],
  print: ['never', 'ask', 'ask', 'yes'],
  send: ['ask', 'ask', 'ask', 'yes'],
  bin: ['ask', 'ask', 'ask', 'yes'],
  forGood: ['never', 'ask', 'ask', 'ask'],
  pay: ['never', 'ask', 'ask', 'ask'],
  wipe: ['never', 'never', 'never', 'ask'],
};
const SAYS: Says[] = ['yes', 'once', 'ask', 'never'];
/** For a guest the stricter of Sensible and On a leash: neither is the stricter one everywhere. */
export const atLevel = (level: AnyLevel, topic: Topic): Says =>
  level === 'god' ? 'yes'
    : level === 'guest' ? SAYS[Math.max(SAYS.indexOf(atLevel('sensible', topic)), SAYS.indexOf(atLevel('leash', topic)))]
      : TABLE[topic][rank(level)];
/** Never freer than Sensible, whatever the owner allows for themselves. */
export const guestLevel = (level: Level): AnyLevel => (level === 'safe' || level === 'sensible' ? level : 'guest');
/** What the owner forbade, or wants to be asked about, counts for everybody. What they allowed is only theirs, except Chute's own folder. */
export const forGuest = (rules: PermissionRule[], need: Need): PermissionRule[] =>
  rules.flatMap((r) => {
    if (r.answer === 'never' || r.answer === 'ask' || r.id === 'own-documents') return [r];
    // "May only open" lets nobody else open anything, but nobody else may change it either.
    return r.answer === 'read' && !r.asked && need.kind === 'file' && need.change ? [{ ...r, answer: 'never' as const }] : [];
  });

export type PermissionAnswer = 'never' | 'ask' | 'read' | 'yes';
export interface PermissionRule {
  id: string;
  kind: 'file' | 'feature' | 'device';
  /** A full path, or the id of a feature or device. */
  target: string;
  answer: PermissionAnswer;
  /** How the user knows it, when the target does not say so. */
  name?: string;
  /** "Only open" that came from a question about opening: about changes nothing was decided yet. */
  asked?: true;
  createdAt: number;
}
/** God mode; until: null means until it is turned off. */
export interface GodMode {
  until: number | null;
}
export interface PermissionsView {
  rules: PermissionRule[];
  god: GodMode | null;
  /** Once, after an update: the old switches became this level. */
  carried?: true;
}
export type PermissionInput = Pick<PermissionRule, 'kind' | 'target' | 'answer' | 'name' | 'asked'>;

export type Need =
  /** Without a path only the app is known, and what its window calls the file or folder. */
  | { kind: 'file'; path?: string; name?: string; app?: string; change: boolean; drive?: 'usb' | 'networkDrive' }
  | { kind: 'feature'; id: string; name?: string }
  | { kind: 'device'; id: string; name?: string };

/** `topic`: the row of the table that counts without a rule; without a topic it is allowed. `asks`: asked about anyway, so a rule can only forbid it. */
export const FEATURES: Array<{ id: string; name: string; topic?: Topic; asks?: true }> = [
  { id: 'terminal', name: 'a terminal', topic: 'command' },
  { id: 'clipboard', name: 'the clipboard' },
  { id: 'readWeb', name: 'web pages it reads by itself' },
  { id: 'openWeb', name: 'opening websites' },
  { id: 'power', name: 'shutting down the computer', topic: 'forGood', asks: true },
  { id: 'automations', name: 'making automations', asks: true },
  { id: 'signIn', name: 'signing in', asks: true },
  { id: 'signUp', name: 'making accounts', asks: true },
  { id: 'memory', name: 'remembering things' },
];
export const DEVICES: Array<{ id: string; name: string; topic: Topic }> = [
  { id: 'microphone', name: 'the microphone', topic: 'open' },
  { id: 'camera', name: 'the camera', topic: 'open' },
  { id: 'printer', name: 'printers', topic: 'print' },
  { id: 'usb', name: 'USB drives', topic: 'open' },
  { id: 'networkDrive', name: 'network drives', topic: 'open' },
  { id: 'phone', name: 'your phone', topic: 'open' },
];
const TOOL = 'tool:';
const FILES = 'files:';
export const toolFeature = (serverId: string): string => TOOL + serverId;
/** Files of an app that does not show in which folder they are. */
export const appFiles = (app: string): string => `${FILES}${app.toLowerCase().replace(/\.exe$/, '')}`;

const WINDOWS_PATH = /^([a-z]:|\\\\|\/\/)/i;
/** Windows and Mac do not tell capitals apart; a rule about "taxes" is one about "Taxes" everywhere. */
const plain = (path: string): string => (WINDOWS_PATH.test(path) ? path.replace(/\//g, '\\') : path).replace(/(?<=.)[\\/]+$/, '').normalize('NFC').toLowerCase();
export const within = (path: string, folder: string): boolean => {
  const [p, f] = [plain(path), plain(folder)];
  return p === f || p.startsWith(/[\\/]$/.test(f) ? f : `${f}${f.includes('\\') || /^[a-z]:$/.test(f) ? '\\' : '/'}`);
};
export const samePath = (a: string, b: string): boolean => plain(a) === plain(b);
export const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

const STRICT: Record<PermissionAnswer, number> = { never: 3, ask: 2, read: 1, yes: 0 };
const strictest = (rules: PermissionRule[]): PermissionRule | undefined => [...rules].sort((a, b) => STRICT[b.answer] - STRICT[a.answer])[0];

/** The rule that counts: the most precise one, and of equals the strictest. */
function ruleFor(rules: PermissionRule[], need: Need): PermissionRule | undefined {
  const own = rules.filter((r) => r.kind === need.kind);
  if (need.kind !== 'file') return strictest(own.filter((r) => r.target === need.id));
  if (need.path) {
    const hits = own.filter((r) => within(need.path!, r.target));
    const longest = Math.max(...hits.map((r) => plain(r.target).length));
    const best = strictest(hits.filter((r) => plain(r.target).length === longest));
    if (best) return best;
  } else {
    // Only a name is known. That is not enough to allow something, but it is to forbid it.
    const named = own.find((r) => r.answer === 'never' && baseName(r.target).toLowerCase() === need.name?.toLowerCase());
    return named ?? strictest(rules.filter((r) => need.app && r.kind === 'feature' && r.target === appFiles(need.app)));
  }
  return need.drive && strictest(rules.filter((r) => r.kind === 'device' && r.target === need.drive));
}

export function decideNeed(level: AnyLevel, rules: PermissionRule[], need: Need): { says: Says; rule?: PermissionRule } {
  const rule = ruleFor(rules, need);
  if (level === 'god') return rule?.answer === 'never' || (rule?.answer === 'read' && !rule.asked && need.kind === 'file' && need.change) ? { says: 'never', rule } : { says: 'yes' };
  if (rule) {
    if (rule.answer === 'never' || rule.answer === 'ask') return { says: rule.answer, rule };
    if (need.kind !== 'file' || !need.change) return { says: 'yes', rule };
    if (rule.answer === 'read') return rule.asked ? { says: atLevel(level, 'change') } : { says: 'never', rule };
    // The strictest level asks about every change, also where it may make them.
    return level === 'safe' ? { says: 'ask', rule } : { says: 'yes', rule };
  }
  if (need.kind === 'file') {
    const open = atLevel(level, 'open');
    return { says: need.change && open !== 'never' ? atLevel(level, 'change') : open };
  }
  const topic = need.kind === 'device' ? (DEVICES.find((d) => d.id === need.id)?.topic ?? 'open') : need.id.startsWith(TOOL) ? 'tool' : FEATURES.find((f) => f.id === need.id)?.topic;
  return { says: topic ? atLevel(level, topic) : 'yes' };
}

export const targetName = (r: Pick<PermissionRule, 'kind' | 'target' | 'name'>): string =>
  r.name ?? (r.kind === 'file' ? baseName(r.target) : ([...FEATURES, ...DEVICES].find((x) => x.id === r.target)?.name ?? r.target.replace(TOOL, '')));

export const answersFor = (r: Pick<PermissionRule, 'kind' | 'target'>): PermissionAnswer[] =>
  r.kind === 'file' || r.target.startsWith(FILES) ? ['never', 'read', 'ask', 'yes']
    : r.target === 'microphone' || r.target === 'memory' ? ['never', 'yes']
      : FEATURES.find((f) => f.id === r.target)?.asks ? ['never', 'ask'] : ['never', 'ask', 'yes'];

/** Things Chute does, not things it uses. */
const DOING = new Set(['openWeb', 'power', 'automations', 'signIn', 'signUp', 'memory']);
/** The part of the sentence that can be changed; the name of what it is about follows it. */
export const answerWords = (r: Pick<PermissionRule, 'kind' | 'target'>, answer: PermissionAnswer): string => {
  if (r.kind === 'file' || r.target.startsWith(FILES)) return { never: 'never touches', read: 'may only open', ask: 'asks before using', yes: 'may open and change' }[answer];
  if (DOING.has(r.target)) return { never: 'has no permission for', read: 'has permission for', ask: 'asks before', yes: 'has permission for' }[answer];
  return { never: 'never uses', read: 'may use', ask: 'asks before using', yes: 'may use' }[answer];
};

export const permissionSentence = (r: PermissionRule): string => `It ${answerWords(r, r.answer)} ${targetName(r)}.`;
