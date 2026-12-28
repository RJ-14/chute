import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { A11ySnapshot, ComputerAction } from '../../shared/types';
import {
  AnyLevel, answersFor, appFiles, atLevel, baseName, decideNeed, forGuest, GodMode, guestLevel, isLevel, Level, levelName, Need, PermissionInput, PermissionRule, permissionSentence, SavedLevel, samePath, targetName, within,
} from '../../shared/permissions';
import { LocalStore } from '../db/store';
import { evaluateGuardrail } from '../security/guardrails';
import { hostsOf, lineOf, needsOf, pastes } from './needs';
import { driveKind, ownShare, realPath } from './paths';

/** What the user has to say about one thing an action touches. What is simply allowed gives no ruling. */
export interface Ruling {
  answer: 'ask' | 'never';
  /** Why not, for the user and the model. */
  reason?: string;
  question?: string;
  detail?: string;
  /** Asked only once: "only this task", "always" and "never" are answers too. */
  remember?: Omit<PermissionInput, 'answer'> & { always: PermissionInput['answer'] };
  /** What it is about. The same thing is asked once for one action. */
  about?: string;
}

const HOUR_MS = 3_600_000;

/** The one place that knows the level and the user's rules for files, features and devices. */
export class Permissions {
  /** Whether the user's own task is running: automations and other programs never work in God mode. */
  forUser: () => boolean = () => false;
  /** Whether what is done now was asked by somebody other than the owner. */
  guest: () => boolean = () => false;
  onGod: (god: GodMode | null) => void = () => {};
  /** The devices on the network a name or address can stand for. More than one when Chute does not know which network this is. */
  deviceAt: (host: string) => Array<{ id: string; name: string }> = () => [];
  /** What the user calls a connected tool. */
  toolName: (serverId: string) => string | undefined = () => undefined;
  private godMode: GodMode | null = null;
  private timer?: NodeJS.Timeout;

  /** Where Chute saves its own documents, when that is not the usual place. */
  documentsDir?: string;

  constructor(private store: LocalStore) {}

  get documents(): string {
    return this.documentsDir ?? path.join(os.homedir(), 'Documents', 'Chute');
  }

  // -------------------------------------------------------------- the level

  get god(): GodMode | null {
    if (this.godMode?.until && Date.now() >= this.godMode.until) this.endGod();
    return this.godMode;
  }

  level(): AnyLevel {
    const { level } = this.store.getSettings();
    const own = isLevel(level) && (level as Level) !== 'god' ? level : 'sensible';
    if (this.guest()) return guestLevel(own);
    return this.god && this.forUser() ? 'god' : own;
  }

  startGod(forever = false): GodMode {
    this.endGod();
    this.godMode = { until: forever ? null : Date.now() + HOUR_MS };
    if (!forever) (this.timer = setTimeout(() => this.endGod(), HOUR_MS)).unref?.();
    this.onGod(this.godMode);
    return this.godMode;
  }

  endGod(): void {
    clearTimeout(this.timer);
    if (!this.godMode) return;
    this.godMode = null;
    this.onGod(null);
  }

  /** Nobody is watching a locked computer. */
  locked(): void {
    if (this.godMode?.until) this.endGod();
  }

  setLevel(level: SavedLevel): void {
    if (!isLevel(level) || (level as Level) === 'god') throw new Error('Unknown level');
    this.endGod();
    this.store.updateSettings({ level });
  }

  // -------------------------------------------------------------- the rules

  list(): PermissionRule[] {
    const own = this.store.getSettingValue<PermissionRule[]>('permissionRules', []);
    const mine = realPath(this.documents);
    return own.some((r) => r.kind === 'file' && samePath(r.target, mine)) ? own : [...own, { id: 'own-documents', kind: 'file', target: mine, answer: 'yes', name: 'its own folder', createdAt: 0 }];
  }

  save(input: PermissionInput): PermissionRule[] {
    const { kind } = input;
    if (!['file', 'feature', 'device'].includes(kind) || typeof input.target !== 'string' || !input.target.trim()) throw new Error('A rule needs a folder, file, feature or device');
    if (kind === 'file' && !path.isAbsolute(input.target)) throw new Error('A rule needs the whole path');
    const target = kind === 'file' ? realPath(input.target) : input.target.trim().slice(0, 200);
    if (!answersFor({ kind, target }).includes(input.answer)) throw new Error('Unknown rule');
    const same = (r: PermissionRule) => r.kind === kind && (kind === 'file' ? samePath(r.target, target) : r.target === target);
    const name = input.name?.trim().slice(0, 100) || this.list().find(same)?.name;
    const rule: PermissionRule = { id: crypto.randomUUID(), kind, target, answer: input.answer, ...(name && { name }), ...(input.asked && input.answer === 'read' && { asked: true as const }), createdAt: Date.now() };
    return this.write([rule, ...this.own().filter((r) => !same(r))]);
  }

  remove(id: string): PermissionRule[] {
    return this.write(this.own().filter((r) => r.id !== id));
  }

  /** A device turned out to be one the user already had a rule for, or not. The strictest of the two stays. */
  moved(gone: string, kept: string): void {
    const at = (target: string) => this.own().find((r) => r.kind === 'device' && r.target === target);
    const [from, to] = [at(gone), at(kept)];
    if (!from) return;
    const strict: PermissionRule['answer'][] = ['yes', 'read', 'ask', 'never'];
    const answer = to && strict.indexOf(to.answer) > strict.indexOf(from.answer) ? to.answer : from.answer;
    this.write([{ ...from, ...to, answer, target: kept }, ...this.own().filter((r) => r !== from && r.id !== from.id && r.id !== to?.id)]);
  }

  /** What the level and the rules say about this, for whoever asks now. `more`: rules for this task only. */
  decide(need: Need, more: PermissionRule[] = []): ReturnType<typeof decideNeed> {
    const all = this.list();
    const { says, rule } = decideNeed(this.level(), [...more, ...(this.guest() ? forGuest(all, need) : all)], need);
    return { says, rule: rule && (all.find((r) => r.id === rule.id) ?? rule) };
  }

  private own(): PermissionRule[] {
    return this.list().filter((r) => r.id !== 'own-documents');
  }

  private write(rules: PermissionRule[]): PermissionRule[] {
    this.store.setSettingValue('permissionRules', rules);
    return this.list();
  }

  // -------------------------------------------------------------- deciding

  /** Whether the user forbids this altogether. For what was approved long before it happens. */
  forbids(need: Need): string | undefined {
    const { says, rule } = this.decide(need);
    return says === 'never' ? this.why(need, rule) : undefined;
  }

  /** What stands between an action and doing it. `forNow`: rules for this task only. */
  async check(action: ComputerAction, screen: A11ySnapshot | undefined, more: { typed?: string; copied?: string; forNow?: PermissionRule[]; resolve?: (file: string) => string } = {}): Promise<Ruling[]> {
    const level = this.level();
    const rulings: Ruling[] = [];
    // The whole line counts: it may have been typed in pieces.
    const line = lineOf(action, more.typed);
    const danger = evaluateGuardrail(action.type === 'type' ? { ...action, text: line } : action, true);
    const wipe = danger.allowed ? 'yes' : atLevel(level, 'wipe');
    if (wipe === 'never') return [{ answer: 'never', reason: danger.reason }];
    if (wipe === 'ask') rulings.push({ answer: 'ask', question: 'This can wipe files or close things. Go ahead?', detail: action.type === 'type' ? line : undefined });

    const rules = [...(more.forNow ?? []), ...this.list()];
    const drives = rules.some((r) => r.kind === 'device' && (r.target === 'usb' || r.target === 'networkDrive'));
    const needs = needsOf(action, screen, { documents: this.documents, home: os.homedir(), resolve: more.resolve ?? ((f) => f), typed: more.typed });
    for (const host of hostsOf(action, screen, more.typed)) {
      const known = this.deviceAt(host);
      // In doubt about which one it is, the one that is forbidden.
      const d = known.find((k) => rules.some((r) => r.kind === 'device' && r.target === k.id && r.answer === 'never')) ?? known[0] ?? { id: `net:${host.toLowerCase()}`, name: host };
      if (!needs.some((n) => n.kind === 'device' && n.id === d.id)) needs.push({ kind: 'device', ...d });
    }
    for (const raw of needs) {
      if (raw.kind === 'file' && raw.path && ownShare(raw.path) && !ownShare(raw.path)!.local) return [{ answer: 'never', reason: 'This is a shared folder of this computer itself. Chute only uses its normal place on the disk.' }];
      const need = raw.kind === 'file' && raw.path ? { ...raw, path: realPath(raw.path) } : raw;
      if (need.kind === 'feature' && action.type === 'mcp_call') need.name = `the tool ${this.toolName(action.serverId) ?? action.serverId}`;
      if (need.kind === 'file' && need.path && drives) need.drive = await driveKind(need.path);
      const { says, rule } = this.decide(need, more.forNow);
      if (says === 'yes') continue;
      // Switching off counts down in view, with a button to stop it. That is the question.
      if (action.type === 'power' && says === 'ask') continue;
      if (says === 'never') return [{ answer: 'never', reason: this.why(need, rule) }];
      const what = this.about(need, action, { line, copied: more.copied }, rule);
      const about = what.about ?? `${need.kind} ${need.kind === 'file' ? '' : need.id}`;
      const lasting = says === 'once' ? what.remember : undefined;
      const same = rulings.find((r) => (r.about === about && Boolean(r.remember) === Boolean(lasting))
        // A yes for the folder around it is a yes for this too.
        || (lasting?.kind === 'file' && !rule && r.remember?.kind === 'file' && (r.remember.always === 'yes' || lasting.always === 'read') && within(lasting.target, r.remember.target)));
      // The second says more about what it is: the path that was typed, instead of the folder.
      if (same) Object.assign(same, { detail: what.detail ?? same.detail });
      else rulings.push({ answer: 'ask', question: what.question, detail: what.detail, about, ...(lasting && { remember: lasting }) });
    }
    return rulings;
  }

  private why(need: Need, rule?: PermissionRule): string {
    if (rule) return permissionSentence(rule);
    const level = levelName(this.level());
    const what = need.kind === 'file' ? (need.path ? baseName(need.path) : (need.name ?? 'files')) : targetName({ kind: need.kind, target: need.id, name: need.name });
    return `At “${level}” Chute has no permission for ${what}. The user can give it in the settings.`;
  }

  private about(need: Need, action: ComputerAction, text: { line: string; copied?: string }, rule?: PermissionRule): { question: string; detail?: string; about?: string; remember?: Ruling['remember'] } {
    if (need.kind === 'file') {
      const folder = need.path && folderFor(need.path);
      if (!folder) {
        const app = need.app?.replace(/\.exe$/i, '') ?? 'this app';
        return {
          question: `May Chute ${need.change ? 'save or change' : 'open'} files in ${app}?`,
          detail: need.name && need.name !== app ? `“${need.name}”` : undefined,
          about: `${need.change ? 'change' : 'open'} ${need.app ?? ''}`,
          ...(need.app && { remember: { kind: 'feature' as const, target: appFiles(need.app), always: need.change ? ('yes' as const) : ('read' as const), ...(!need.change && { asked: true as const }), name: `files in ${app}` } }),
        };
      }
      const known = rule?.name && samePath(rule.target, folder) ? rule.name : baseName(folder);
      return {
        question: `May Chute ${need.change ? 'change' : 'open'} files in ${known}?`,
        detail: need.path,
        about: `${need.change ? 'change' : 'open'} ${folder.toLowerCase()}`,
        remember: { kind: 'file', target: folder, always: need.change ? 'yes' : 'read', ...(!need.change && { asked: true as const }) },
      };
    }
    const name = targetName({ kind: need.kind, target: need.id, name: need.name });
    const remember = { kind: need.kind, target: need.id, always: 'yes' as const, ...(need.name && { name: need.name }) };
    if (need.id === 'terminal') return { question: 'Run this command?', detail: commandShown(text.line, pastes(action) ? (text.copied ?? '(what is on the clipboard)') : ''), remember };
    if (need.id === 'printer') return { question: 'Print this?', remember };
    if (action.type === 'mcp_call' && need.kind === 'feature') return { question: `May Chute use ${name}?`, detail: `It wants to do “${action.toolName.replace(/[_-]+/g, ' ')}”.`, remember };
    return { question: `May Chute use ${name}?`, remember };
  }
}

/** The whole command. What does not fit is counted, so nobody says yes to a part without knowing it. */
function commandShown(line: string, pasted: string): string | undefined {
  const all = `${line}${pasted}`.trim();
  return all.length > 1500 ? `${all.slice(0, 1400)}\n… and ${all.length - 1400} more characters` : all || undefined;
}

/** A question is about the folder, not about one file in it. */
function folderFor(where: string): string {
  if (/^[\\/]{2}/.test(where)) return path.extname(where) ? path.dirname(where) : where;
  try {
    return fs.statSync(where).isDirectory() ? where : path.dirname(where);
  } catch {
    return path.dirname(where);
  }
}
