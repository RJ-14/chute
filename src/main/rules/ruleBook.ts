import crypto from 'node:crypto';
import { ABILITIES, Ability, AppRule, decide, hostOf, isBrowser, Place, RuleAnswer, RuleInput, ruleSentence, RuleSuggestion, sameTarget, withDefaults } from '../../shared/rules';
import { A11ySnapshot, ComputerAction } from '../../shared/types';
import { atLevel, levelName } from '../../shared/permissions';
import { LocalStore } from '../db/store';
import { Permissions } from '../permissions/permissions';
import { assessRisk, inChat, Risk, RiskKind } from '../engine/approvals';

export interface Verdict {
  answer: RuleAnswer;
  place: Place;
  ability?: Ability;
  /** Why not, in words for the user and the model. */
  reason?: string;
  risk?: Risk;
  recipient?: string;
  /** A rule of the user decided this, not the general setting. */
  ruled?: boolean;
  /** An app without a rule, at the strictest level: the answer can become one. */
  once?: boolean;
  /** Repeated approval of this may become a rule. */
  learnable: boolean;
}

interface Case {
  streak: number;
  needed: number;
}

const INPUT = new Set<ComputerAction['type']>(['click', 'type', 'hotkey', 'key_hold', 'play_2048', 'scroll', 'drag', 'move']);
const ABILITY_OF: Record<RiskKind, Ability> = { send: 'send', publish: 'send', pay: 'pay', delete: 'change' };
/** Publishing has no recipient; this keeps "may post here" apart from "may message anyone here". */
const EVERYONE = 'everyone';
const SIGN_IN = /^(sign ?in|log ?in|inloggen|aanmelden|anmelden|einloggen|se connecter|iniciar sesión|accedi)\b/i;
const TO_BIN = /\b(trash|bin|prullenbak|prullenmand|papierkorb|corbeille|papelera)\b/i;
const EMPTY_BIN = /\b(empty|leeg|legen|leeren|vider|vaciar)\b/i;
const TO_FIELD = /^(to|aan|an|à|para|recipients?|ontvangers?)\b/i;
const NEEDED = 3;

/** The user's rules: which ones there are, what they mean for one action, and what answers have taught. */
export class RuleBook {
  private suggested?: { id: string; key: string; rule: RuleInput; text: string };

  constructor(private store: LocalStore, readonly permissions = new Permissions(store)) {}

  list(): AppRule[] {
    return this.store.getSettingValue<AppRule[]>('appRules', []);
  }

  save(input: RuleInput, source: 'user' | 'learned' = 'user'): AppRule[] {
    const target = input.target.trim().slice(0, 100);
    if (!target) throw new Error('A rule needs an app or website');
    if (!ABILITIES.includes(input.ability) || !['yes', 'ask', 'never'].includes(input.answer)) throw new Error('Unknown rule');
    const recipient = input.recipient?.trim() || undefined;
    const others = this.list().filter((r) => !(sameTarget(r.target, target) && r.ability === input.ability && r.recipient?.toLowerCase() === recipient?.toLowerCase()));
    return this.write([{ id: crypto.randomUUID(), target, ability: input.ability, answer: input.answer, recipient, source, createdAt: Date.now() }, ...others]);
  }

  remove(id: string): AppRule[] {
    return this.write(this.list().filter((r) => r.id !== id));
  }

  private write(rules: AppRule[]): AppRule[] {
    this.store.setSettingValue('appRules', rules);
    return rules;
  }

  private decide(ability: Ability, place: Place, recipient?: string): AppRule | undefined {
    // In God mode only what the user forbade by hand still counts.
    // What the owner allows is not for somebody else.
    const own = this.permissions.guest() ? this.list().filter((r) => r.answer !== 'yes') : this.list();
    const rules = this.permissions.level() === 'god' ? own.filter((r) => r.answer === 'never') : withDefaults(own);
    return decide(rules, ability, place, recipient);
  }

  hides(place: Place): boolean {
    return this.decide('look', place)?.answer === 'never';
  }

  /** The user, or the built-in list, has already decided about looking here. */
  knowsLook(place: Place): boolean {
    return this.decide('look', place) !== undefined;
  }

  /** What the rules say about signing in at all of these: the page, and the frame the fields are in. */
  signInAt(places: Place[]): { answer: RuleAnswer; reason?: string } {
    let ask = false;
    for (const place of places) {
      for (const ability of ['look', 'act', 'signin'] as const) {
        const rule = this.decide(ability, place);
        if (rule?.answer === 'never') return { answer: 'never', reason: ruleSentence(rule) };
        if (ability === 'signin' && rule?.answer === 'ask') ask = true;
      }
    }
    return { answer: ask ? 'ask' : 'yes' };
  }

  /** `latest`: the screen as it is now, when the step itself has changed it since `screen`. It says who a message goes to. */
  check(action: ComputerAction, screen?: A11ySnapshot, latest = screen): Verdict {
    const { place, hidden } = placeOf(action, screen);
    const no = (ability: Ability, rule?: AppRule): Verdict => ({ answer: 'never', place, ability, reason: rule && ruleSentence(rule), learnable: false });
    const input = INPUT.has(action.type);
    if (input || action.type === 'fetch_url') {
      const look = this.decide('look', place);
      if (hidden || look?.answer === 'never') return { ...no('look', look), reason: look ? ruleSentence(look) : `${place.app} is hidden by the user's rules.` };
    }
    const level = this.permissions.level();
    const act = input ? this.decide('act', place) : undefined;
    if (act?.answer === 'never') return no('act', act);
    const once = input && !act && atLevel(level, 'app') === 'once';

    const risk = assessRisk(action, screen);
    if (!risk) {
      const signin = signsIn(action) ? this.decide('signin', place) : undefined;
      if (signin?.answer === 'never') return no('signin', signin);
      if (signin?.answer === 'ask') return { answer: 'ask', place, ability: 'signin', learnable: false };
      return { answer: once ? 'ask' : (act?.answer ?? 'yes'), place, ability: act || once ? 'act' : undefined, learnable: false, ...(once && { once }) };
    }

    const ability = ABILITY_OF[risk.kind];
    const recipient = risk.kind === 'publish' ? EVERYONE : risk.kind === 'send' ? recipientOf(latest) : undefined;
    const rule = this.decide(ability, place, recipient);
    if (rule?.answer === 'never') return no(ability, rule);
    const forGood = risk.kind === 'delete' && !goesToBin(action, risk);
    const topic = risk.kind === 'pay' ? 'pay' : forGood ? 'forGood' : risk.kind === 'delete' ? 'bin' : 'send';
    const says = atLevel(level, topic);
    const always = risk.kind === 'pay' || forGood || (ability === 'send' && !recipient);
    const stranger = ability === 'send' && recipient !== undefined && !this.cases()[keyOf(risk.kind, place, recipient)];
    if (!rule && says === 'never') return { ...no(ability), reason: `At “${levelName(level)}” Chute never ${risk.kind === 'pay' ? 'pays' : 'deletes for good'}.` };
    let answer: RuleAnswer = rule?.answer ?? (says === 'yes' ? 'yes' : 'ask');
    if (rule?.answer === 'yes' && says !== 'yes' && (always || (stranger && !rule.recipient))) answer = 'ask';
    return { answer, place, ability, risk, recipient, learnable: !always, ruled: rule !== undefined };
  }

  /** Remembers how an approval went: what kind of action, where and to whom. Never what it said. */
  noted(verdict: Verdict, outcome: 'same' | 'changed' | 'refused'): void {
    const { risk, place, recipient, ability } = verdict;
    // What is learned becomes a rule of the owner, so only their own answers count.
    if (!verdict.learnable || !risk || !ability || this.permissions.guest()) return;
    const key = keyOf(risk.kind, place, recipient);
    const cases = this.cases();
    if (outcome !== 'same' && !cases[key]) return;
    const known = cases[key] ?? { streak: 0, needed: NEEDED };
    const next = { ...known, streak: outcome === 'same' ? known.streak + 1 : 0 };
    this.store.setSettingValue('ruleCases', { ...cases, [key]: next });
    if (next.streak < next.needed || this.decide(ability, place, recipient)) return;
    const where = targetOf(place);
    const what = { send: `messages to ${recipient}`, publish: 'posts', delete: 'deletions', pay: 'payments' }[risk.kind];
    this.suggested = {
      id: crypto.randomUUID(),
      key,
      rule: { target: where, ability, answer: 'yes', recipient },
      text: `You approved the last ${next.streak} ${what} ${where === place.app ? 'in' : 'on'} ${where}. Stop asking there?`,
    };
  }

  private offered = new Map<string, NonNullable<RuleBook['suggested']>>();

  takeSuggestion(): RuleSuggestion | undefined {
    const s = this.suggested;
    this.suggested = undefined;
    if (!s) return undefined;
    this.offered.set(s.id, s);
    return { id: s.id, text: s.text };
  }

  answerSuggestion(id: string, yes: boolean): AppRule[] {
    const s = this.offered.get(id);
    if (!s) return this.list();
    this.offered.delete(id);
    const cases = this.cases();
    const { needed } = cases[s.key] ?? { needed: NEEDED };
    // Struck out later, the rule must be earned again from the start.
    this.store.setSettingValue('ruleCases', { ...cases, [s.key]: { streak: 0, needed: yes ? needed : needed * 2 } });
    return yes ? this.save(s.rule, 'learned') : this.list();
  }

  private cases(): Record<string, Case> {
    return this.store.getSettingValue<Record<string, Case>>('ruleCases', {});
  }
}

/** Websites are remembered by their address, everything else by the app. */
export const targetOf = (place: Place): string => (isBrowser(place.app) && hostOf(place.url)) || place.app;
const keyOf = (kind: RiskKind, place: Place, recipient?: string): string => [kind, targetOf(place), recipient ?? ''].join('|').toLowerCase();

export const placeOfScreen = (s?: Pick<A11ySnapshot, 'processName' | 'windowTitle' | 'activeUrl'>): Place => ({ app: s?.processName ?? '', title: s?.windowTitle, url: s?.activeUrl });

type Spot = { place: Place; hidden?: boolean };

function placeOf(action: ComputerAction, screen?: A11ySnapshot): Spot {
  if (action.type === 'mcp_call') return { place: { app: action.serverId } };
  if (action.type === 'fetch_url') return { place: { app: '', url: action.url } };
  if ((action.type === 'click' || action.type === 'scroll' || action.type === 'move') && screen) return under(action.x, action.y, screen);
  if (action.type === 'drag' && screen) return under(action.fromX, action.fromY, screen);
  return { place: placeOfScreen(screen), hidden: screen?.hidden };
}

/** A click belongs to the window under it, which is not always the one in front. */
function under(x: number, y: number, screen: A11ySnapshot): Spot {
  const front = { place: placeOfScreen(screen), hidden: screen.hidden };
  const inside = (b?: { x: number; y: number; width: number; height: number }) => b && x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  if (inside(screen.windowBounds)) return front;
  const hit = screen.openWindows?.find((w) => inside(w.bounds));
  return hit && (hit.hidden || hit.processName !== screen.processName) ? { place: { app: hit.processName, title: hit.title }, hidden: hit.hidden } : front;
}

const signsIn = (a: ComputerAction): boolean => a.type === 'click' && SIGN_IN.test(a.label ?? '');

function goesToBin(action: ComputerAction, risk: Risk): boolean {
  if (action.type === 'hotkey') return !action.keys.some((k) => /^shift$/i.test(k));
  return TO_BIN.test(risk.target ?? '') && !EMPTY_BIN.test(risk.target ?? '');
}

/** Who a message goes to, when the screen says so beyond doubt. */
function recipientOf(screen?: A11ySnapshot): string | undefined {
  if (!screen) return undefined;
  const field = screen.nodes.find((n) => (n.role === 'Edit' || n.role === 'ComboBox') && TO_FIELD.test(n.name));
  const raw = field ? field.value : inChat(screen) ? chatName(screen) : undefined;
  const name = raw?.replace(/\s+/g, ' ').trim();
  // The helper cuts values at 80 characters, so a longer list of people cannot be told apart.
  return name && name.length < 80 ? name : undefined;
}

function chatName(screen: A11ySnapshot): string | undefined {
  const app = screen.processName.toLowerCase();
  const parts = screen.windowTitle.replace(/^\s*[([]\d+\+?[)\]]\s*/, '').split(/\s+[-–—|]\s+/);
  while (parts.length > 1 && (isBrowser(parts.at(-1)!) || parts.at(-1)!.toLowerCase() === app)) parts.pop();
  const name = parts.join(' - ').trim();
  return name.toLowerCase() === app ? undefined : name;
}
