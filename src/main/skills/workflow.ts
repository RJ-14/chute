/** Multi-step skill normalization, trigger/priority matching, variable resolution, and prompt compilation. */
import crypto from 'node:crypto';
import type {
  ChuteSkill,
  SkillStep,
  SkillStepActionHint,
  SkillTriggers,
  SkillVariable,
  SkillVariableType,
} from '../../shared/types';

const MAX_STEPS = 30;
const MAX_WAIT_MS = 30_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_RETRIES = 5;
const MAX_VARIABLES = 20;
const MAX_TAGS = 12;

const VALID_HINTS = new Set<SkillStepActionHint>([
  'click', 'type', 'hotkey', 'drag', 'scroll', 'open_url', 'wait', 'verify', 'custom',
]);
const VALID_ON_ERROR = new Set<NonNullable<SkillStep['onError']>>(['stop', 'skip', 'retry', 'ask_user']);
const VALID_VAR_TYPES = new Set<SkillVariableType>(['text', 'number', 'url', 'path']);

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(n)));

export function normalizePriority(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? clamp(n, 1, 100) : 50;
}

export function normalizeTriggers(raw: unknown): SkillTriggers | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const cleanList = (v: unknown, max: number) =>
    Array.isArray(v)
      ? [...new Set(v.map((x) => String(x || '').trim().slice(0, 120)).filter(Boolean))].slice(0, max)
      : [];
  const urlPatterns = cleanList(r.urlPatterns, 10);
  const windowTitles = cleanList(r.windowTitles, 10);
  const keywords = cleanList(r.keywords, 15);
  if (!urlPatterns.length && !windowTitles.length && !keywords.length) return undefined;
  return {
    ...(urlPatterns.length ? { urlPatterns } : {}),
    ...(windowTitles.length ? { windowTitles } : {}),
    ...(keywords.length ? { keywords } : {}),
  };
}

export function normalizeVariables(raw: unknown): SkillVariable[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SkillVariable[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Record<string, unknown>;
    const name = String(v.name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const label = String(v.label || name.replace(/_/g, ' ')).trim().slice(0, 60) || name;
    const type = VALID_VAR_TYPES.has(v.type as SkillVariableType) ? (v.type as SkillVariableType) : 'text';
    const description = v.description ? String(v.description).trim().slice(0, 160) : undefined;
    const defaultValue = v.defaultValue !== undefined && v.defaultValue !== null ? String(v.defaultValue).slice(0, 200) : undefined;
    out.push({
      name,
      label,
      type,
      ...(description ? { description } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      ...(v.required ? { required: true } : {}),
    });
    if (out.length >= MAX_VARIABLES) break;
  }
  return out;
}

export function normalizeSteps(raw: unknown): SkillStep[] {
  if (!Array.isArray(raw)) return [];
  const out: SkillStep[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_STEPS; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const instruction = String(s.instruction || '').trim().slice(0, 500);
    const title = String(s.title || '').trim().slice(0, 80) || `Step ${i + 1}`;
    if (!instruction) continue;
    const orderNum = typeof s.order === 'number' && Number.isFinite(s.order) ? Math.round(s.order) : i + 1;
    const waitBeforeMs = typeof s.waitBeforeMs === 'number' && Number.isFinite(s.waitBeforeMs) && s.waitBeforeMs > 0
      ? clamp(s.waitBeforeMs, 0, MAX_WAIT_MS)
      : undefined;
    const waitAfterMs = typeof s.waitAfterMs === 'number' && Number.isFinite(s.waitAfterMs) && s.waitAfterMs > 0
      ? clamp(s.waitAfterMs, 0, MAX_WAIT_MS)
      : undefined;
    const timeoutMs = typeof s.timeoutMs === 'number' && Number.isFinite(s.timeoutMs) && s.timeoutMs > 0
      ? clamp(s.timeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS)
      : undefined;
    const retries = typeof s.retries === 'number' && Number.isFinite(s.retries) && s.retries > 0
      ? clamp(s.retries, 0, MAX_RETRIES)
      : undefined;
    const actionHint = VALID_HINTS.has(s.actionHint as SkillStepActionHint) ? (s.actionHint as SkillStepActionHint) : undefined;
    const onError = VALID_ON_ERROR.has(s.onError as NonNullable<SkillStep['onError']>)
      ? (s.onError as SkillStep['onError'])
      : undefined;
    const expect = s.expect ? String(s.expect).trim().slice(0, 200) : undefined;
    out.push({
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 48) : `step-${crypto.randomUUID().slice(0, 8)}`,
      order: orderNum,
      title,
      instruction,
      ...(actionHint ? { actionHint } : {}),
      ...(waitBeforeMs !== undefined ? { waitBeforeMs } : {}),
      ...(waitAfterMs !== undefined ? { waitAfterMs } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(retries !== undefined ? { retries } : {}),
      ...(onError ? { onError } : {}),
      ...(s.requiresConfirm ? { requiresConfirm: true } : {}),
      ...(expect ? { expect } : {}),
    });
  }
  return out
    .sort((a, b) => a.order - b.order)
    .map((step, idx) => ({ ...step, order: idx + 1 }));
}

export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((t) => String(t || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 28)).filter(Boolean))].slice(0, MAX_TAGS);
}

/** Replaces `{{var}}` placeholders with supplied values or variable defaults. */
export function resolveTemplate(text: string, variables: SkillVariable[] = [], values: Record<string, string> = {}): string {
  if (!text.includes('{{')) return text;
  const defaults = new Map(variables.map((v) => [v.name, v.defaultValue ?? '']));
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (whole, rawName: string) => {
    const key = rawName.toLowerCase();
    if (values[key] !== undefined && values[key] !== '') return values[key];
    const def = defaults.get(key);
    return def !== undefined && def !== '' ? def : whole;
  });
}

export interface MatchContext {
  prompt: string;
  activeWindowTitle?: string;
  processName?: string;
  activeUrl?: string;
  platform?: string;
}

/** Returns a relevance score (> 0 means matched). Priority (1..100) breaks ties and boosts higher-priority skills. */
export function scoreSkillMatch(skill: ChuteSkill, ctx: MatchContext): number {
  if (ctx.platform && skill.platform !== 'all' && skill.platform !== ctx.platform) return 0;
  const promptLow = ctx.prompt.toLowerCase();
  const titleLow = (ctx.activeWindowTitle || '').toLowerCase();
  const procLow = (ctx.processName || '').toLowerCase();
  const urlLow = (ctx.activeUrl || '').toLowerCase();
  const hay = `${promptLow} ${titleLow} ${procLow} ${urlLow}`;

  let score = 0;

  // 1. Explicit triggers (strongest signal)
  if (skill.triggers?.urlPatterns?.some((p) => urlLow && urlLow.includes(p.toLowerCase()))) score += 50;
  if (skill.triggers?.windowTitles?.some((t) => titleLow && titleLow.includes(t.toLowerCase()))) score += 40;
  if (skill.triggers?.keywords?.some((k) => promptLow.includes(k.toLowerCase()))) score += 35;

  // 2. App name tokens
  const appTokens = skill.appName
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (appTokens.some((tok) => hay.includes(tok))) {
    score += skill.category === 'browser' ? 20 : 30;
  }

  // 3. Category & name heuristics
  if (
    skill.category === 'browser' &&
    /\b(browser|chrome|edge|firefox|website|dashboard|matomo|analytics|sidebar|menu|tab|url|login|cookie)\b/i.test(hay)
  ) {
    score += 10;
  }
  if (
    skill.category === 'game' &&
    skill.id !== 'builtin-geoguessr' &&
    /\b(game|play|2048|snake|tetris|wordle|jump|wasd)\b/i.test(hay)
  ) {
    score += 10;
  }
  if (
    skill.slug === 'web-summarize-save-doc' &&
    /\b(save|document|summarize|summary|export|report|markdown|file)\b/i.test(hay)
  ) {
    score += 20;
  }
  if (skill.name.toLowerCase().split(/\s+/).some((tok) => tok.length > 4 && hay.includes(tok))) {
    score += 18;
  }
  if (skill.tags?.some((tag) => tag.length > 2 && promptLow.includes(tag))) {
    score += 12;
  }

  if (score === 0) return 0;
  // Blend execution priority (1..100, default 50) so higher-priority skills win ties cleanly.
  const priority = normalizePriority(skill.priority);
  return score * 100 + priority;
}

/** Compiles a skill (including ordered multi-step workflows, timings, retries, and variables) for the planner prompt. */
export function formatSkillForPrompt(skill: ChuteSkill, values: Record<string, string> = {}): string {
  const priority = normalizePriority(skill.priority);
  const head = `[${skill.name} (${skill.appName}, priority ${priority})]: ${resolveTemplate(skill.instructions, skill.variables, values)}`;
  const lines = [head];

  if (skill.variables && skill.variables.length > 0) {
    const vars = skill.variables
      .map((v) => {
        const val = values[v.name] || v.defaultValue;
        return `${v.name}${val ? `=${val}` : ''}${v.required ? ' (required)' : ''}`;
      })
      .join(', ');
    lines.push(`  Parameters: ${vars}`);
  }

  if (skill.steps && skill.steps.length > 0) {
    const ordered = [...skill.steps].sort((a, b) => a.order - b.order);
    lines.push('  Ordered steps (follow in order):');
    for (const s of ordered) {
      const meta: string[] = [];
      if (s.actionHint && s.actionHint !== 'custom') meta.push(`hint: ${s.actionHint}`);
      if (s.waitBeforeMs) meta.push(`wait ${s.waitBeforeMs}ms before`);
      if (s.waitAfterMs) meta.push(`wait ${s.waitAfterMs}ms after`);
      if (s.retries) meta.push(`retry up to ${s.retries}x`);
      if (s.onError && s.onError !== 'stop') meta.push(`on error: ${s.onError}`);
      if (s.requiresConfirm) meta.push('ask_user to confirm first');
      if (s.expect) meta.push(`verify: ${resolveTemplate(s.expect, skill.variables, values)}`);
      const suffix = meta.length ? ` [${meta.join('; ')}]` : '';
      lines.push(`    ${s.order}. ${s.title}: ${resolveTemplate(s.instruction, skill.variables, values)}${suffix}`);
    }
  }

  if (skill.shortcuts.length > 0) {
    lines.push(`  Shortcuts: ${skill.shortcuts.map((s) => `${s.keys}=${s.action}`).join(', ')}`);
  }
  if (skill.uiHints && skill.uiHints.length > 0) {
    lines.push(`  Landmarks: ${skill.uiHints.join('; ')}`);
  }
  return lines.join('\n');
}
