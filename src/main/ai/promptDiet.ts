import type { A11yNode, A11ySnapshot, ChuteSkill, McpToolDefinition, MemoryItem } from '../../shared/types';

/**
 * Prompt diet: send what this step needs, not everything that exists.
 *
 * Every step used to resend up to 12 memories, every matched skill text, up
 * to 28 MCP tool lines, up to 60 previous steps and the full node list.
 * Most of that is identical or irrelevant step after step, and it is paid
 * for in input tokens and latency on every round trip. The diet:
 *
 * - Memories, skills and MCP tools are ranked by relevance to the goal and
 *   the current window, and capped. App-scoped memories for the app in
 *   front always survive; general preferences survive up to the cap.
 *   Filtering only kicks in when the list is actually long, and the prompt
 *   says how many were left out, so the model knows the list is partial.
 * - Previous steps are compressed with age: the last few stay detailed,
 *   older ones shrink to one line, and bracketed records that carry facts
 *   the model must not lose (fetched content, blocks, failures, control
 *   changes, deterministic-step records) keep more room than summaries.
 * - The node list can be sent as a diff against the previous step when the
 *   window is the same and most nodes are unchanged. Node ids are stable
 *   across snapshots (see os/snapshot.ts), so an unchanged node keeps the
 *   id and coordinates the model already saw. If the model asks for the
 *   full list, the next step sends it.
 *
 * Everything here is pure and measured in tests: prompt size before/after
 * on synthetic cases, and the guarantee that relevant items survive.
 */

const words = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !STOP.has(w)));

const STOP = new Set(
  'the and for with this that from into your you are can please open click page window app using use get make'.split(' '),
);

function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

export interface DietContext {
  goal: string;
  windowTitle?: string;
  processName?: string;
  activeUrl?: string;
  /** Recent trajectory text, so a tool/memory that just mattered stays. */
  recentText?: string;
}

const contextWords = (ctx: DietContext): Set<string> =>
  words(`${ctx.goal} ${ctx.windowTitle ?? ''} ${ctx.processName ?? ''} ${ctx.activeUrl ?? ''} ${ctx.recentText ?? ''}`);

export interface DietResult<T> {
  kept: T[];
  omitted: number;
}

const MEMORY_CAP = 6;
const SKILL_CAP = 3;
const TOOL_CAP = 12;

/**
 * Memories: app-scoped to the front app first, then relevant, then general
 * preferences, capped. Short lists pass through untouched.
 */
export function dietMemories(memories: MemoryItem[], ctx: DietContext): DietResult<MemoryItem> {
  if (memories.length <= MEMORY_CAP) return { kept: memories, omitted: 0 };
  const wanted = contextWords(ctx);
  const scored = memories.map((m, i) => {
    const scoped = m.appScope && ctx.processName && m.appScope.toLowerCase() === ctx.processName.toLowerCase();
    const score = (scoped ? 100 : 0) + overlap(wanted, words(`${m.content} ${m.appScope ?? ''} ${m.category}`)) * 10 + (m.category === 'preference' ? 1 : 0);
    return { m, i, score };
  });
  const kept = [...scored]
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, MEMORY_CAP)
    .sort((a, b) => a.i - b.i)
    .map((s) => s.m);
  return { kept, omitted: memories.length - kept.length };
}

/** Skills arrive pre-matched to the goal/window; the diet only caps the count, best first as given. */
export function dietSkills(skills: ChuteSkill[], ctx: DietContext): DietResult<ChuteSkill> {
  if (skills.length <= SKILL_CAP) return { kept: skills, omitted: 0 };
  const wanted = contextWords(ctx);
  const scored = skills.map((s, i) => ({
    s,
    i,
    score: overlap(wanted, words(`${s.name} ${s.appName} ${s.description}`)) * 10 + (s.priority ?? 50) / 100,
  }));
  const kept = [...scored]
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, SKILL_CAP)
    .map((x) => x.s);
  return { kept, omitted: skills.length - kept.length };
}

/**
 * MCP tools: relevant ones first, capped. When nothing matches the goal at
 * all, a small general set is still sent so the model knows tools exist;
 * sending zero would hide a capability it might legitimately need.
 */
export function dietTools(tools: McpToolDefinition[], ctx: DietContext): DietResult<McpToolDefinition> {
  if (tools.length <= TOOL_CAP) return { kept: tools, omitted: 0 };
  const wanted = contextWords(ctx);
  const scored = tools.map((t, i) => ({
    t,
    i,
    score: overlap(wanted, words(`${t.name.replace(/[_-]/g, ' ')} ${t.description ?? ''} ${t.serverName}`)),
  }));
  const relevant = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const rest = scored.filter((s) => s.score === 0);
  const picked = relevant.length > 0 ? relevant.slice(0, TOOL_CAP) : rest.slice(0, 8);
  const kept = picked.sort((a, b) => a.i - b.i).map((s) => s.t);
  return { kept, omitted: tools.length - kept.length };
}

/** Bracketed records whose content the model may still need verbatim. */
const KEEP_DETAIL = /^\[(Fetched|Deterministic|Control|.*BLOCKED|.*FAILED|Saved document|Asked user|HIDDEN|Page updated|Verifier)/;

const MOST_PREVIOUS_STEPS = 60;

/**
 * Previous steps, compressed with age. The last three keep the old generous
 * limit; older summaries shrink hard; factual bracketed records keep a
 * middle amount. Numbering is preserved so references still line up.
 */
export function compressPreviousSteps(steps: string[]): string {
  const total = steps.length;
  const skipped = Math.max(0, total - MOST_PREVIOUS_STEPS);
  const lines = steps.flatMap((s, i) => {
    if (i < skipped) return [];
    const age = total - 1 - i;
    const limit = age < 3 ? 2200 : KEEP_DETAIL.test(s) ? 600 : age < 10 ? 200 : 110;
    const trimmed = s.length > limit ? `${s.slice(0, limit)}…` : s;
    return `${i + 1}. ${trimmed}`;
  });
  return `${skipped ? `(the first ${skipped} are left out)\n` : ''}${lines.join('\n')}`;
}

export interface NodeDiff {
  added: A11yNode[];
  changed: A11yNode[];
  removedIds: string[];
  unchangedCount: number;
  /** True when sending the diff is clearly smaller and safe. */
  useDiff: boolean;
}

const nodeKey = (n: A11yNode): string =>
  `${n.role}|${n.name}|${n.value ?? ''}|${n.checked ?? ''}|${n.focused ?? ''}|${n.enabled ?? ''}|${Math.round(n.bounds.x / 8)},${Math.round(n.bounds.y / 8)},${Math.round(n.bounds.width / 8)}x${Math.round(n.bounds.height / 8)}`;

/**
 * Diff of the prompt-selected nodes between two snapshots of the same
 * window. Ids are stable (content-derived), so unchanged nodes can be
 * referred to by the id the model already has. A different window, a
 * different page, or a mostly-changed list falls back to the full list.
 */
export function diffNodes(
  previous: A11ySnapshot | undefined,
  previousSelected: A11yNode[],
  current: A11ySnapshot,
  currentSelected: A11yNode[],
): NodeDiff {
  const none: NodeDiff = { added: [], changed: [], removedIds: [], unchangedCount: 0, useDiff: false };
  if (!previous || previousSelected.length === 0 || currentSelected.length < 12) return none;
  if (previous.processName !== current.processName || previous.windowTitle !== current.windowTitle) return none;
  if ((previous.activeUrl ?? '') !== (current.activeUrl ?? '')) return none;

  const before = new Map(previousSelected.map((n) => [n.id, nodeKey(n)]));
  const nowIds = new Set(currentSelected.map((n) => n.id));
  const added: A11yNode[] = [];
  const changed: A11yNode[] = [];
  let unchangedCount = 0;
  for (const node of currentSelected) {
    const was = before.get(node.id);
    if (was === undefined) added.push(node);
    else if (was !== nodeKey(node)) changed.push(node);
    else unchangedCount++;
  }
  const removedIds = previousSelected.filter((n) => !nowIds.has(n.id)).map((n) => n.id);
  const touched = added.length + changed.length;
  const useDiff = unchangedCount >= 8 && touched <= Math.max(4, Math.floor(currentSelected.length * 0.4));
  return { added, changed, removedIds, unchangedCount, useDiff };
}

/** True when the model asked for the full node list instead of a diff. */
export function wantsFullNodes(summary: string | undefined): boolean {
  return Boolean(summary && /\bfull (ui )?(node|element|control) list\b/i.test(summary));
}
