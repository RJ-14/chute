import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { A11ySnapshot, ComputerAction } from '../../shared/types';
import {
  answersFor, appFiles, atLevel, baseName, decideNeed, GodMode, isLevel, Level, LEVELS, Need, PermissionInput, PermissionRule, permissionSentence, SavedLevel, samePath, targetName,
} from '../../shared/permissions';
import { LocalStore } from '../db/store';
import { evaluateGuardrail } from '../security/guardrails';
import { hostsOf, needsOf } from './needs';
import { driveKind, realPath } from './paths';

/** What the user has to say about one thing an action touches. What is simply allowed gives no ruling. */
export interface Ruling {
  answer: 'ask' | 'never';
  /** Why not, for the user and the model. */
  reason?: string;
  question?: string;
  detail?: string;
  /** Asked only once: "only this task", "always" and "never" are answers too. */
  remember?: Omit<PermissionInput, 'answer'> & { always: PermissionInput['answer'] };
}

const HOUR_MS = 3_600_000;

/** The one place that knows the level and the user's rules for files, features and devices. */
export class Permissions {
  /** Whether the user's own task is running: automations and other programs never work in God mode. */
  forUser: () => boolean = () => false;
  onGod: (god: GodMode | null) => void = () => {};
  /** What the user calls a connected tool. */
  /** The device on the network behind a name or address, when Chute knows it. */
  deviceAt: (host: string) => { id: string; name: string } | undefined = () => undefined;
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

  level(): Level {
    const { level } = this.store.getSettings();
    return this.god && this.forUser() ? 'god' : isLevel(level) && (level as Level) !== 'god' ? level : 'sensible';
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
    const { says, rule } = decideNeed(this.level(), this.list(), need);
    return says === 'never' ? this.why(need, rule) : undefined;
  }

  /** What stands between an action and doing it. `forNow`: rules for this task only. */
  async check(action: ComputerAction, screen: A11ySnapshot | undefined, more: { typed?: string; forNow?: PermissionRule[]; resolve?: (file: string) => string } = {}): Promise<Ruling[]> {
    const level = this.level();
    const rulings: Ruling[] = [];
    const danger = evaluateGuardrail(action, true);
    const wipe = danger.allowed ? 'yes' : atLevel(level, 'wipe');
    if (wipe === 'never') return [{ answer: 'never', reason: danger.reason }];
    if (wipe === 'ask') rulings.push({ answer: 'ask', question: 'This can wipe files or close things. Go ahead?', detail: action.type === 'type' ? action.text : undefined });

    const rules = [...(more.forNow ?? []), ...this.list()];
    const drives = rules.some((r) => r.kind === 'device' && (r.target === 'usb' || r.target === 'networkDrive'));
    const needs = needsOf(action, screen, { documents: this.documents, home: os.homedir(), resolve: more.resolve ?? ((f) => f) });
    for (const host of hostsOf(action, screen)) {
      const d = this.deviceAt(host) ?? { id: `net:${host.toLowerCase()}`, name: host };
      if (!needs.some((n) => n.kind === 'device' && n.id === d.id)) needs.push({ kind: 'device', ...d });
    }
    for (const raw of needs) {
      const need = raw.kind === 'file' && raw.path ? { ...raw, path: realPath(raw.path) } : raw;
      if (need.kind === 'feature' && action.type === 'mcp_call') need.name = `the tool ${this.toolName(action.serverId) ?? action.serverId}`;
      if (need.kind === 'file' && need.path && drives) need.drive = await driveKind(need.path);
      const { says, rule } = decideNeed(level, rules, need);
      if (says === 'yes') continue;
      // Switching off counts down in view, with a button to stop it. That is the question.
      if (action.type === 'power' && says === 'ask') continue;
      if (says === 'never') return [{ answer: 'never', reason: this.why(need, rule) }];
      const about = this.about(need, action, more.typed, rule);
      rulings.push({ answer: 'ask', question: about.question, detail: about.detail, ...(says === 'once' && about.remember && { remember: about.remember }) });
    }
    return rulings;
  }

  private why(need: Need, rule?: PermissionRule): string {
    if (rule) return permissionSentence(rule);
    const level = LEVELS.find((l) => l.id === this.level())!.name;
    const what = need.kind === 'file' ? (need.path ? baseName(need.path) : (need.name ?? 'files')) : targetName({ kind: need.kind, target: need.id, name: need.name });
    return `At “${level}” Chute has no permission for ${what}. The user can give it in the settings.`;
  }

  private about(need: Need, action: ComputerAction, typed?: string, rule?: PermissionRule): { question: string; detail?: string; remember?: Ruling['remember'] } {
    if (need.kind === 'file') {
      const folder = need.path && folderFor(need.path);
      if (!folder) {
        const app = need.app?.replace(/\.exe$/i, '') ?? 'this app';
        return {
          question: `May Chute ${need.change ? 'save or change' : 'open'} files in ${app}?`,
          detail: need.name && need.name !== app ? `“${need.name}”` : undefined,
          ...(need.app && { remember: { kind: 'feature' as const, target: appFiles(need.app), always: 'yes' as const, name: `files in ${app}` } }),
        };
      }
      const known = rule?.name && samePath(rule.target, folder) ? rule.name : baseName(folder);
      return {
        question: `May Chute ${need.change ? 'change' : 'open'} files in ${known}?`,
        detail: need.path,
        remember: { kind: 'file', target: folder, always: need.change ? 'yes' : 'read', ...(!need.change && { asked: true as const }) },
      };
    }
    const name = targetName({ kind: need.kind, target: need.id, name: need.name });
    const remember = { kind: need.kind, target: need.id, always: 'yes' as const, ...(need.name && { name: need.name }) };
    if (need.id === 'terminal') return { question: 'Run this command?', detail: ((action.type === 'type' && action.text) || typed || undefined)?.slice(0, 500), remember };
    if (need.id === 'printer') return { question: 'Print this?', remember };
    if (action.type === 'mcp_call' && need.kind === 'feature') return { question: `May Chute use ${name}?`, detail: `It wants to do “${action.toolName.replace(/[_-]+/g, ' ')}”.`, remember };
    return { question: `May Chute use ${name}?`, remember };
  }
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
