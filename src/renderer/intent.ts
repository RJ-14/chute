import { Ability, RuleInput } from '../shared/rules';
import { acts, Draft, inSentence, stepText, triggerText } from '../shared/automation';
import type { AppSettings } from '../shared/types';
import type { SavedLevel } from '../shared/permissions';
import { readWhen } from '../shared/when';
import { Command, readCommand } from '../shared/commands';
import { translationName } from '../shared/languages';

export type PanelId = 'none' | 'home' | 'did' | 'skills' | 'known' | 'tools' | 'thinking' | 'computer' | 'automations' | 'accounts' | 'network' | 'people' | 'extensions';

/** What Enter will do. `label` follows "Enter: "; `done` says what happened. */
export type Intent =
  | { kind: 'setting'; label: string; done: string; patch: Partial<AppSettings> }
  | { kind: 'rule'; label: string; rule: RuleInput }
  | { kind: 'open'; label: string; panel: PanelId; path?: string[] }
  | { kind: 'automation'; label: string; draft: Draft }
  | { kind: 'cancel'; label: string; id: string }
  | { kind: 'tour'; label: string }
  | { kind: 'lockVault'; label: string }
  | { kind: 'follow'; label: string; command: Extract<Command, { do: 'transcribe' | 'translate' }> }
  | { kind: 'task'; label: string };

const TASK: Intent = { kind: 'task', label: 'start this task' };

/** On or off by name, in either word order. */
const SWITCHES: Array<[key: keyof AppSettings, names: string, say: string, plural?: boolean]> = [
  ['liveCaptionsEnabled', 'captions|live captions|subtitles|ondertiteling|ondertitels', 'captions', true],
  ['voiceFeedback', 'spoken answers|voice answers|voice feedback|gesproken antwoorden', 'spoken answers', true],
  ['voiceChimesEnabled', 'chimes|chute sounds|geluidjes', 'chimes', true],
  ['voiceConversationMode', 'hands[- ]?free(?: conversation| mode)?|handsfree', 'hands-free conversation'],
  ['autoUpdateEnabled', 'auto(?:matic)?[- ]updates?|automatische updates', 'automatic updates', true],
  ['analyticsEnabled', 'usage statistics|gebruiksstatistieken', 'usage statistics', true],
];

const PHRASES: Array<[RegExp, Partial<AppSettings>, label: string, done: string]> = [
  [/^(preview only|only preview|alleen (een )?voorbeeld|laat het alleen zien)$/, { dryRun: true }, 'only show what Chute would do', 'Chute now only shows what it would do.'],
  [/^(you may|let chute|chute may) click and type$|^(je|chute) mag klikken en typen$/, { dryRun: false }, 'let Chute click and type', 'Chute may click and type.'],
  [/^(always )?ask( me)? before (sending|paying|deleting)$|^vraag (het )?(eerst|altijd) voor het (versturen|betalen|verwijderen)$/, { level: 'sensible' }, 'ask before sending, paying or deleting', 'Chute asks before sending, paying or deleting.'],
  [/^(safe mode|be (very |extra )?careful|veilige modus|wees voorzichtig)$/, { level: 'safe' }, 'work at the level Safe', 'Chute works at “Safe”.'],
  [/^(roll up|hide the bar) while working$|^verberg de balk tijdens het werk$/, { autoOrbMode: true }, 'roll up into the orb while working', 'The bar rolls up while Chute works.'],
  [/^keep the bar (visible|open)$|^houd de balk zichtbaar$/, { autoOrbMode: false }, 'keep the bar in view', 'The bar stays while Chute works.'],
  // Whom Chute listens to: words only make it stricter. More people are chosen by hand.
  [/^(only listen to me|listen (only )?to (only )?me( only)?|luister alleen (nog )?naar mij)$/, { voiceListenTo: ['owner'] }, 'listen only to you', 'Chute only listens to you.'],
  [/^(be quiet|don['’]?t talk|wees stil|praat niet)$/, { voiceFeedback: false }, 'stop speaking answers', 'Chute no longer speaks its answers.'],
];

const RELATIVE: Array<[RegExp, 'ttsRate' | 'ttsVolume', number, label: string, done: string]> = [
  [/^(talk|speak) slower$|^praat (langzamer|trager)$/, 'ttsRate', -0.15, 'talk slower', 'Chute talks slower.'],
  [/^(talk|speak) faster$|^praat sneller$/, 'ttsRate', 0.15, 'talk faster', 'Chute talks faster.'],
  [/^(talk|speak) (louder|up)$|^praat harder$/, 'ttsVolume', 0.15, 'talk louder', 'Chute talks louder.'],
  [/^(talk|speak) (softer|quieter)$|^praat zachter$/, 'ttsVolume', -0.15, 'talk softer', 'Chute talks softer.'],
];
const LIMITS = { ttsRate: [0.5, 2], ttsVolume: [0, 1] } as const;

const DOING: Array<[Ability, string]> = [
  ['act', 'click(?:ing)?|typ(?:e|ing)|click(?:ing)? and typ(?:e|ing)|(?:het )?(?:klikken|typen)|klik|typ'],
  ['send', 'send(?:ing)?|(?:het )?versturen|verstuur'],
  ['change', 'delet(?:e|ing)|(?:het )?verwijderen|verwijder'],
  ['pay', 'pay(?:ing)?|(?:het )?betalen|betaal'],
  ['signin', 'sign(?:ing)? in|log(?:ging)? in|(?:het )?inloggen|log'],
];
const LOOK = /^(?:never look (?:at|in|into|on)|kijk nooit (?:naar|in|op)) (?:my |mijn |the |de |het )?(.+)$/i;
const RULES: Array<[RegExp, Ability, 'never' | 'ask']> = DOING.flatMap(([ability, words]): Array<[RegExp, Ability, 'never' | 'ask']> => [
  [new RegExp(`^never (?:${words})(?: anything| messages| things)? (?:in|on|with|from|at) (?:my |the )?(.+)$`, 'i'), ability, 'never'],
  [new RegExp(`^(?:${words}) nooit (?:iets |berichten )?(?:in|op|via|met) (?:mijn |de |het )?(.+)$`, 'i'), ability, 'never'],
  [new RegExp(`^(?:always )?ask(?: me)? before (?:${words}) (?:in|on|with|from|at) (?:my |the )?(.+)$`, 'i'), ability, 'ask'],
  [new RegExp(`^vraag (?:het )?(?:eerst|altijd) voor (?:${words}) (?:in|op|via|met) (?:mijn |de |het )?(.+)$`, 'i'), ability, 'ask'],
]);
/** Then it says more than a rule can hold. */
const MORE = /\b(without|and|or|unless|until|when|if|zonder|en|of|tenzij|als)\b/i;
/** Words that point at something instead of naming an app. */
const NOT_AN_APP = /^(it|this|that|here|there|me|you|screen|computer|dit|dat|hier|daar|scherm|computer)\b/i;

const PLACES: Array<[names: string, panel: PanelId, say: string, path?: string[]]> = [
  ['skills|vaardigheden', 'skills', 'Skills'],
  ['memory|memories|geheugen', 'known', 'What Chute knows'],
  ['automations|timers|reminders|automatiseringen|herinneringen', 'automations', 'Automations'],
  ['connected tools|mcp servers|gekoppelde tools', 'tools', 'Connected tools'],
  ['network|devices on (?:the|my) network|netwerk|apparaten op (?:het|mijn) netwerk', 'network', 'your network'],
  ['vault|password vault|kluis|wachtwoordkluis', 'accounts', 'Accounts'],
  ['models?|model order|modellen', 'thinking', 'the order of models', ['order']],
  ['api keys?|api[- ]sleutels', 'thinking', 'the keys', ['keys']],
  ['voices?|stemmen', 'thinking', 'the voices', ['voice']],
  ['microphone|mic(?:rophone)? filters?|microfoon|microfoonfilters?', 'thinking', 'how Chute hears you', ['microphone']],
  ['people|mensen|personen', 'people', 'People'],
  ['voice (?:profiles?|recognition)|stem(?:profiel(?:en)?|herkenning)', 'people', 'recognizing voices', ['voices']],
  ['app rules|safety|appregels|veiligheid', 'home', 'the app rules'],
  ['chute settings|instellingen van chute', 'home', 'the settings'],
];
/** Only by themselves: with "open" in front these mean something on the computer. */
const BARE: typeof PLACES = [
  ['(?:my |mijn )?(?:accounts|passwords|logins|wachtwoorden|inloggegevens)', 'accounts', 'Accounts'],
  ['settings|instellingen', 'home', 'the settings'],
  ['updates?', 'computer', 'updates', ['updates']],
  ['listen to (?:everyone|everybody)|luister naar iedereen', 'people', 'whom Chute listens to', ['voices']],
  ['history|geschiedenis|what (?:did you do|have you done)(?: today)?|wat heb je (?:vandaag )?gedaan', 'did', 'What Chute did'],
  ['what do you (?:know|remember)(?: about me)?|wat (?:weet|onthoud) je(?: (?:over|van) mij)?', 'known', 'What Chute knows'],
];

/** The whole sentence has to fit; anything more, anything else, is a task. Only ever makes rules stricter. */
export function readIntent(text: string, settings: Pick<AppSettings, 'ttsRate' | 'ttsVolume' | 'level'>, now = new Date()): Intent {
  const said = text.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').replace(/^(please|could you|can you|kun je|wil je) /i, '').replace(/ (please|alsjeblieft|graag)$/i, '');
  const low = said.toLowerCase();
  if (!low) return TASK;

  const command = readCommand(said);
  if (command?.do === 'transcribe' || command?.do === 'translate') {
    const what = command.do === 'transcribe' ? 'write down what is said' : `translate what is said${command.to ? ` to ${translationName(command.to)}` : ''}`;
    return { kind: 'follow', command, label: `${what}${command.from === 'computer' ? ' on this computer' : ''}` };
  }

  const draft = readWhen(said, now);
  if (draft) {
    const when = triggerText(draft.trigger, draft.oneTime, now);
    const what = draft.steps[0].do === 'remind' ? 'remind you' : stepText(draft.steps[0]);
    return { kind: 'automation', draft, label: `${what} ${inSentence(when)}${acts(draft) ? ', after your yes' : ''}` };
  }

  for (const [key, names, say, plural] of SWITCHES) {
    const m = low.match(new RegExp(`^(?:(?:turn|switch) (on|off) (?:the )?(?:${names})|(?:(?:turn|switch) (?:the )?|zet (?:de )?)?(?:${names}) (on|off|aan|uit))$`));
    if (!m) continue;
    const on = /^(on|aan)$/.test(m[1] ?? m[2]);
    return {
      kind: 'setting', patch: { [key]: on }, label: `turn ${say} ${on ? 'on' : 'off'}`,
      done: `${say[0].toUpperCase()}${say.slice(1)} ${plural ? 'are' : 'is'} ${on ? 'on' : 'off'}.`,
    };
  }
  for (const [re, patch, label, done] of PHRASES) if (re.test(low)) {
    // Words can make Chute more careful, never less. Every level but Permissive already asks before sending, and "On a leash" also before every change.
    const level: SavedLevel | undefined = patch.level === 'sensible' && settings.level !== 'permissive' ? settings.level : patch.level;
    return { kind: 'setting', patch: level ? { level } : patch, label, done };
  }
  for (const [re, key, by, label, done] of RELATIVE) {
    if (!re.test(low)) continue;
    const [min, max] = LIMITS[key];
    return { kind: 'setting', patch: { [key]: Math.round(Math.min(max, Math.max(min, settings[key] + by)) * 100) / 100 }, label, done };
  }

  const look = said.match(LOOK);
  const [target, ability, answer] = look
    ? [look[1], 'look' as const, 'never' as const]
    : (RULES.map(([re, a, w]) => [said.match(re)?.[1], a, w] as const).find(([t]) => t) ?? []);
  if (target && ability && answer && target.length <= 40 && target.split(' ').length <= 3 && !NOT_AN_APP.test(target) && !MORE.test(target)) {
    return { kind: 'rule', rule: { target, ability, answer }, label: `make this a rule for ${target}` };
  }

  if (/^(show me around|(?:geef me een )?rondleiding|leid me rond)$/.test(low)) return { kind: 'tour', label: 'show you around' };
  if (/^(lock (?:the |my )?(?:password )?vault|(?:vergrendel|sluit) (?:de |mijn )?kluis)$/.test(low)) return { kind: 'lockVault', label: 'lock the vault' };
  const places = (list: typeof PLACES, before: string) => list.find(([names]) => new RegExp(`^${before}(?:${names})$`).test(low));
  const place = places(PLACES, '(?:(?:open|show|go to|toon|ga naar) (?:me )?(?:the |your |my |de |je |mijn )?)?') ?? places(BARE, '');
  return place ? { kind: 'open', panel: place[1], path: place[3], label: `open ${place[2]}` } : TASK;
}

const PASSWORD = '(?:password|passcode|passwort|wachtwoord|pincode|pin ?code|toegangscode)';
/** What follows "password" when it is about one, not one itself. */
const ABOUT = /^(?:is|for|on|of|from|to|and|or|in|at|a|an|the|my|your|not|wrong|incorrect|correct|right|expired|too|please|manager|field|page|reset|again|that|which|protected|safe|saved|voor|op|van|naar|en|of|niet|fout|verkeerd|juist|verlopen|een|het|de|mijn|vergeten|kwijt|uit|dat|veld|manager|I|we)$/i;
const TOLD = [
  new RegExp(`\\b${PASSWORD}\\s*(?:is\\b|=|:)\\s*["'“‘]?(\\S+)`, 'i'),
  new RegExp(`\\b(?:with|using|and|met|en|via)\\s+(?:(?:the|my|this|het|mijn|dit|als)\\s+)*${PASSWORD}\\s+["'“‘]?(\\S+)`, 'i'),
];
const LOGIN_WITH = /\b(?:log|sign|logged|signed) ?(?:me )?in\b.*\b(?:with|using)\s+(\S+)$|\b(?:log|meld)\b.*\b(?:in|aan)\b.*\bmet\s+(\S+)$|\b(?:inloggen|aanmelden)\b.*\bmet\s+(\S+)$/i;

/** Whether a task has a password in it, as far as words can tell. "Reset my password" does not. */
export function holdsPassword(text: string): boolean {
  for (const told of TOLD) {
    const word = told.exec(text)?.[1].replace(/["'”’.,!?]+$/, '');
    if (word && !ABOUT.test(word)) return true;
  }
  // "Log in with hunter2": letters with digits or signs, and not an address.
  const last = LOGIN_WITH.exec(text)?.slice(1).find(Boolean);
  return Boolean(last && last.length >= 6 && /\p{L}/u.test(last) && /[\d!#$%^&*]/.test(last) && !/@.+\.|^https?:|\.\p{L}{2,}$/u.test(last));
}
