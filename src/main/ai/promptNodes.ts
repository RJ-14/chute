import { A11yNode } from '../../shared/types';

/**
 * Picks which UI nodes are worth prompt tokens.
 *
 * A browser page easily yields the native cap of 90 nodes, most of them nav
 * chrome, repeated list rows and static text. Sending all of them every step
 * costs roughly a thousand prompt tokens and buries the controls that matter.
 * This keeps the focused control, goal-relevant controls and the generic
 * controls a browsing task almost always needs (accept/close/next/search/…),
 * drops exact duplicates, and preserves reading order among what survives.
 * Element-id resolution still uses the full snapshot; only the prompt shrinks.
 */

const INTERACTIVE = new Set([
  'Hyperlink', 'MenuItem', 'Button', 'TabItem', 'TreeItem', 'ListItem', 'DataItem', 'Edit', 'ComboBox', 'CheckBox',
  'RadioButton', 'HeaderItem', 'Slider', 'Spinner',
]);

/** Controls that unblock a page even when the goal never mentions them. */
const ALWAYS_KEEP =
  /\b(accept|agree|allow|close|dismiss|next|back|continue|search|sign in|log in|login|submit|save|ok|cancel|menu|home|checkout|pay|send|reply|download|upload|cookie|consent|reject|decline|skip|done|apply|filter|sort)\b/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'then', 'than', 'into', 'open', 'go', 'to', 'on', 'in', 'of',
  'a', 'an', 'please', 'can', 'you', 'me', 'my', 'it', 'is', 'are', 'what', 'how', 'many', 'much', 'find', 'show',
  'check', 'look', 'get', 'page', 'site', 'website', 'browser',
]);

export function goalWords(prompt: string): string[] {
  return [...new Set(prompt.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP_WORDS.has(w)))];
}

function score(node: A11yNode, words: string[]): number {
  let s = 0;
  if (node.focused) s += 100;
  if (INTERACTIVE.has(node.role)) s += 10;
  if (node.enabled === false) s -= 4;
  const name = node.name.toLowerCase();
  for (const w of words) if (name.includes(w)) s += 25;
  if (ALWAYS_KEEP.test(node.name)) s += 15;
  if (node.role === 'Edit' || node.role === 'ComboBox') s += 8;
  if (node.role === 'Text' || node.role === 'Image') s -= 6;
  return s;
}

export const PROMPT_NODE_LIMIT = 72;

export function selectPromptNodes(nodes: A11yNode[], prompt: string, limit = PROMPT_NODE_LIMIT): A11yNode[] {
  const seen = new Set<string>();
  const unique = nodes.filter((n) => {
    const key = `${n.role}|${n.name}|${Math.round(n.bounds.x)},${Math.round(n.bounds.y)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length <= limit) return unique;
  const words = goalWords(prompt);
  const ranked = unique
    .map((node, order) => ({ node, order, s: score(node, words) }))
    .sort((a, b) => b.s - a.s || a.order - b.order)
    .slice(0, limit)
    .sort((a, b) => a.order - b.order);
  return ranked.map((r) => r.node);
}
