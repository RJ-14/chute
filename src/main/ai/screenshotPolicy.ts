import type { A11yNode, A11ySnapshot } from '../../shared/types';

/**
 * Adaptive screenshot policy: send pixels only when they earn their tokens.
 *
 * Hybrid mode used to attach a 1600px screenshot to every step, next to the
 * accessibility node list. When that list is rich — plenty of named,
 * interactive controls, ideally including one the goal mentions — the model
 * can act from the nodes alone (they carry exact coordinates), and the
 * screenshot is mostly upload time and vision tokens. When the list is
 * sparse, missing, or the previous step failed, pixels are exactly what is
 * needed, so the policy escalates back to a full screenshot.
 *
 * The decision is pure and logged per step (kind + reason + bytes), so the
 * always-1600px behaviour and the adaptive one can be compared from
 * telemetry instead of argued about. `screenshotPolicy: 'always'` in
 * settings restores the old behaviour; 'never' is the a11y-only extreme.
 * Live-stream mode always sends frames (that is its point) and fast-path
 * never does, whatever the setting says.
 */

export type ScreenshotPolicySetting = 'adaptive' | 'always' | 'never';
export type ScreenshotKind = 'none' | 'small' | 'full';

export interface ScreenshotDecision {
  kind: ScreenshotKind;
  /** Capture width cap for small/full; undefined for none. */
  maxWidth?: number;
  /** JPEG quality for small/full. */
  quality?: number;
  reason: string;
}

export interface ScreenshotContext {
  mode: string;
  setting: ScreenshotPolicySetting;
  step: number;
  goal: string;
  a11y?: A11ySnapshot;
  /** The previous step failed, the verifier steered, or a close-up is pending. */
  careful?: boolean;
}

const INTERACTIVE = new Set([
  'Hyperlink', 'MenuItem', 'Button', 'TabItem', 'TreeItem', 'ListItem', 'DataItem', 'Edit', 'ComboBox', 'CheckBox',
  'RadioButton', 'HeaderItem', 'Slider', 'Spinner', 'Link', 'TextField', 'SearchField',
]);

/** Named, enabled, interactive controls: the part of the tree the model can act on directly. */
export function richNodes(nodes: A11yNode[] | undefined): A11yNode[] {
  return (nodes ?? []).filter((n) => INTERACTIVE.has(n.role) && n.name.trim().length >= 2 && n.enabled !== false);
}

function goalMatches(goal: string, nodes: A11yNode[]): boolean {
  const words = new Set(goal.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  if (words.size === 0) return false;
  return nodes.some((n) => {
    const name = n.name.toLowerCase();
    return [...words].some((w) => name.includes(w));
  });
}

const FULL: Omit<ScreenshotDecision, 'reason'> = { kind: 'full', maxWidth: 1600, quality: 70 };
const SMALL: Omit<ScreenshotDecision, 'reason'> = { kind: 'small', maxWidth: 1024, quality: 60 };

export function decideScreenshot(ctx: ScreenshotContext): ScreenshotDecision {
  if (ctx.mode === 'fast-path') return { kind: 'none', reason: 'fast-path mode sends no screenshot' };
  if (ctx.mode === 'live-stream') return { ...FULL, reason: 'live-stream mode is built on frames' };
  if (ctx.setting === 'always') return { ...FULL, reason: 'screenshot policy is set to always' };
  if (ctx.setting === 'never') return { kind: 'none', reason: 'screenshot policy is set to never' };

  // Adaptive from here.
  if (ctx.careful) return { ...FULL, reason: 'previous step needs a closer look (failure, verifier or close-up)' };
  if (!ctx.a11y || ctx.a11y.accessibilityDenied) {
    return { ...FULL, reason: 'no accessibility tree to act from, pixels are the only view' };
  }
  if (ctx.a11y.hidden) return { kind: 'none', reason: 'the front window is hidden by the user rules' };

  const rich = richNodes(ctx.a11y.nodes);
  const matched = goalMatches(ctx.goal, rich);
  if (rich.length >= 40 || (rich.length >= 20 && matched)) {
    return {
      kind: 'none',
      reason: `accessibility tree is rich (${rich.length} named controls${matched ? ', including a goal match' : ''}); nodes carry exact coordinates`,
    };
  }
  if (rich.length >= 8) {
    return { ...SMALL, reason: `accessibility tree is usable (${rich.length} named controls) but not rich; a small screenshot keeps visual grounding` };
  }
  return { ...FULL, reason: `accessibility tree is sparse (${rich.length} named controls); full screenshot needed` };
}

/**
 * Rough vision-token estimate for an image, for comparisons only. Providers
 * tokenise images differently; (width*height)/750 is a common approximation
 * and is labelled an estimate wherever it is shown.
 */
export function estimateImageTokens(width: number, height: number): number {
  return Math.round((width * height) / 750);
}

/**
 * Rough JPEG byte estimate at a given width/quality for a typical desktop
 * frame, for fixture comparisons where no real capture exists. Calibrated
 * loosely: a 1600x900 q70 desktop frame is usually 150-300 KB.
 */
export function estimateJpegBytes(width: number, height: number, quality: number): number {
  const bytesPerPixel = 0.04 + (quality / 100) * 0.14;
  return Math.round(width * height * bytesPerPixel);
}
