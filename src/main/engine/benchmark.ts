import type { A11yNode, A11ySnapshot } from '../../shared/types';
import { decideScreenshot, estimateImageTokens, estimateJpegBytes } from '../ai/screenshotPolicy';
import { selectPromptNodes } from '../ai/promptNodes';
import { compressPreviousSteps, diffNodes } from '../ai/promptDiet';
import { literalBrowseSequence } from './deterministic';

/**
 * Browsing benchmark: fixture tasks, deterministic accounting.
 *
 * "Faster than a human" needs a number, and live-site numbers need a real
 * machine, a real model and a stopwatch. This harness covers the part that
 * can be regression-tested anywhere: for a fixed set of fixture pages and
 * tasks, it accounts exactly what each policy sends and how many model
 * round trips it takes, under two configurations:
 *
 * - baseline: the pre-optimization loop — 1600px screenshot every step,
 *   full node list, uncompressed history, a model call for every step
 *   including literal navigation.
 * - current: deterministic literal navigation, adaptive screenshots,
 *   node diffs, compressed history.
 *
 * Screenshot bytes and image tokens are estimates (see screenshotPolicy);
 * prompt characters, node counts, steps and model calls are exact for the
 * fixtures. Human times are stated assumptions per task, not measurements:
 * they exist so the ratio has a denominator, and they are printed with the
 * results so nobody mistakes them for data. Run it with
 * `node scripts/bench-browsing.mjs`; tests assert the current policy beats
 * the baseline on calls and bytes, so a regression fails CI instead of
 * quietly making browsing slower.
 */

export interface FixturePage {
  name: string;
  url: string;
  title: string;
  /** Named interactive controls on the page. */
  controls: string[];
  /** Static text rows. */
  texts: number;
}

export interface FixtureTask {
  name: string;
  prompt: string;
  /** Pages the task passes through, in order. One model step per page in the baseline. */
  pages: FixturePage[];
  /** Assumed seconds for a practiced human, stated not measured. */
  humanSeconds: number;
  /** History lines accumulated by the last step (for prompt-size accounting). */
  historyLines?: number;
}

const page = (name: string, url: string, title: string, controls: string[], texts = 12): FixturePage => ({
  name,
  url,
  title,
  controls,
  texts,
});

const SEARCH_CONTROLS = [
  'Search', 'Images', 'Videos', 'News', 'Maps', 'Shopping', 'Tools', 'Settings', 'Sign in',
  'Result one title', 'Result two title', 'Result three title', 'Result four title', 'Result five title',
  'Result six title', 'Result seven title', 'Result eight title', 'Next', 'Previous', 'About', 'Privacy', 'Terms',
  'Advanced search', 'Search history', 'Language', 'Region', 'SafeSearch', 'Dark theme',
];
const ARTICLE_CONTROLS = [
  'Home', 'Sections', 'Search', 'Subscribe', 'Sign in', 'Share', 'Bookmark', 'Comments',
  'Related story one', 'Related story two', 'Related story three', 'Next article', 'Newsletter signup',
  'About us', 'Contact', 'Advertise', 'Careers', 'Privacy policy', 'Cookie settings', 'Accessibility',
  'Print', 'Listen', 'Text size', 'Topics', 'Authors', 'Archive',
];
const DENSE_APP_CONTROLS = Array.from({ length: 64 }, (_, i) =>
  i === 0 ? 'Search orders' : i === 1 ? 'New order' : i === 2 ? 'Export' : `Order row ${i} details`,
);
const SPARSE_CONTROLS = ['Play', 'Fullscreen', 'Settings'];
const FORM_CONTROLS = [
  'First name', 'Last name', 'Email', 'Address', 'City', 'Postcode', 'Country', 'Delivery method',
  'Standard delivery', 'Express delivery', 'Gift wrap', 'Promo code', 'Apply', 'Back', 'Continue',
  'Help', 'Terms', 'Privacy', 'Sign in', 'Basket', 'Search products', 'Categories', 'Account', 'Wishlist',
];

export const FIXTURE_TASKS: FixtureTask[] = [
  {
    name: 'open a literal address',
    prompt: 'open example.com',
    pages: [page('start', 'about:blank', 'New tab', ['Address bar', 'Search', 'Bookmarks', 'History', 'Settings', 'Extensions', 'Downloads', 'Profile'])],
    humanSeconds: 4,
  },
  {
    name: 'search a site by name',
    prompt: 'search chute browser speed on youtube',
    pages: [page('start', 'about:blank', 'New tab', ['Address bar', 'Search', 'Bookmarks', 'History', 'Settings', 'Extensions', 'Downloads', 'Profile'])],
    humanSeconds: 9,
  },
  {
    name: 'find and open a search result',
    prompt: 'find the release notes and open them',
    pages: [
      page('search results', 'https://www.google.com/search?q=release+notes', 'release notes - Search', SEARCH_CONTROLS, 30),
      page('article', 'https://example.com/release-notes', 'Release notes', ARTICLE_CONTROLS, 40),
    ],
    humanSeconds: 14,
    historyLines: 6,
  },
  {
    name: 'work a dense orders app',
    prompt: 'export the orders list',
    pages: [
      page('orders', 'https://app.example.com/orders', 'Orders', DENSE_APP_CONTROLS, 20),
      page('orders filtered', 'https://app.example.com/orders', 'Orders', [...DENSE_APP_CONTROLS.slice(0, 60), 'Download CSV', 'Close dialog'], 20),
      page('orders done', 'https://app.example.com/orders', 'Orders', DENSE_APP_CONTROLS, 20),
    ],
    humanSeconds: 22,
    historyLines: 14,
  },
  {
    name: 'a sparse video page',
    prompt: 'play the video fullscreen',
    pages: [page('video', 'https://video.example.com/watch', 'Video', SPARSE_CONTROLS, 4)],
    humanSeconds: 6,
  },
  {
    name: 'fill a checkout form',
    prompt: 'fill in the delivery form',
    pages: [
      page('checkout', 'https://shop.example.com/checkout', 'Checkout', FORM_CONTROLS, 16),
      page('checkout filled', 'https://shop.example.com/checkout', 'Checkout', FORM_CONTROLS, 16),
    ],
    humanSeconds: 45,
    historyLines: 10,
  },
];

function snapshotOf(p: FixturePage): A11ySnapshot {
  const nodes: A11yNode[] = [
    ...p.controls.map((name, i) => ({
      id: `n-${i}`,
      role: name.includes('Search') || name.includes('name') || name.includes('Email') ? 'Edit' : 'Button',
      name,
      bounds: { x: 40 + (i % 4) * 220, y: 60 + Math.floor(i / 4) * 44, width: 180, height: 32 },
      enabled: true,
    })),
    ...Array.from({ length: p.texts }, (_, i) => ({
      id: `t-${i}`,
      role: 'StaticText',
      name: `Paragraph of page text number ${i} with some words in it`,
      bounds: { x: 40, y: 700 + i * 20, width: 700, height: 16 },
    })),
  ];
  return {
    platform: 'win32',
    windowTitle: p.title,
    processName: 'chrome',
    activeUrl: p.url,
    capturedAt: 0,
    captureDurationMs: 0,
    nodes,
  };
}

const nodeRowChars = (nodes: A11yNode[]): number =>
  JSON.stringify(nodes.map((n) => [n.id, n.role, n.name.slice(0, 60), Math.round(n.bounds.x), Math.round(n.bounds.y)])).length;

const history = (lines: number): string[] =>
  Array.from({ length: lines }, (_, i) =>
    i % 4 === 3
      ? `[Fetched https://example.com/page-${i}]: ${'extracted page text '.repeat(30)}`
      : `Step summary number ${i}: clicked a control and the page updated with new content to read (click, scroll)`,
  );

export interface PolicyTotals {
  modelCalls: number;
  screenshotBytes: number;
  imageTokensEst: number;
  promptChars: number;
  steps: number;
}

export interface TaskResult {
  task: string;
  humanSecondsAssumed: number;
  baseline: PolicyTotals;
  current: PolicyTotals;
}

const SHOT_W = 1600;
const SHOT_H = 900;

function runTask(task: FixtureTask, policy: 'baseline' | 'current'): PolicyTotals {
  const totals: PolicyTotals = { modelCalls: 0, screenshotBytes: 0, imageTokensEst: 0, promptChars: 0, steps: 0 };
  // A literal ask completes deterministically under the current policy:
  // no model call, no screenshot, no prompt at all.
  if (policy === 'current' && literalBrowseSequence(task.prompt)) {
    totals.steps = 1;
    return totals;
  }
  let previous: A11ySnapshot | undefined;
  let previousSelected: A11yNode[] = [];
  task.pages.forEach((p, i) => {
    const snap = snapshotOf(p);
    const selected = selectPromptNodes(snap.nodes, task.prompt);
    totals.steps++;
    totals.modelCalls++;

    if (policy === 'baseline') {
      totals.screenshotBytes += estimateJpegBytes(SHOT_W, SHOT_H, 70);
      totals.imageTokensEst += estimateImageTokens(SHOT_W, SHOT_H);
      totals.promptChars += nodeRowChars(selected);
    } else {
      const decision = decideScreenshot({
        mode: 'hybrid',
        setting: 'adaptive',
        step: i + 1,
        goal: task.prompt,
        a11y: snap,
      });
      if (decision.kind !== 'none' && decision.maxWidth) {
        const h = Math.round((SHOT_H * decision.maxWidth) / SHOT_W);
        totals.screenshotBytes += estimateJpegBytes(decision.maxWidth, h, decision.quality ?? 70);
        totals.imageTokensEst += estimateImageTokens(decision.maxWidth, h);
      }
      const diff = previous ? diffNodes(previous, previousSelected, snap, selected) : undefined;
      totals.promptChars += diff?.useDiff
        ? nodeRowChars([...diff.added, ...diff.changed]) + 160
        : nodeRowChars(selected);
    }
    previous = snap;
    previousSelected = selected;
  });
  const lines = history(task.historyLines ?? 4);
  totals.promptChars +=
    policy === 'baseline'
      ? lines.map((l, i) => `${i + 1}. ${l.slice(0, i >= lines.length - 3 ? 2200 : 260)}`).join('\n').length
      : compressPreviousSteps(lines).length;
  return totals;
}

export function runBenchmark(tasks: FixtureTask[] = FIXTURE_TASKS): TaskResult[] {
  return tasks.map((task) => ({
    task: task.name,
    humanSecondsAssumed: task.humanSeconds,
    baseline: runTask(task, 'baseline'),
    current: runTask(task, 'current'),
  }));
}

export function formatBenchmark(results: TaskResult[]): string {
  const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
  const lines = [
    'Browsing benchmark (fixture tasks, deterministic accounting)',
    'Screenshot bytes / image tokens are estimates; calls, steps and prompt chars are exact for the fixtures.',
    'Human seconds are stated assumptions, not measurements. Live-site timing needs an on-device run.',
    '',
    '| Task | Human (assumed) | Model calls base→now | Screenshot base→now | Image tokens est. base→now | Prompt chars base→now |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    lines.push(
      `| ${r.task} | ${r.humanSecondsAssumed}s | ${r.baseline.modelCalls}→${r.current.modelCalls} | ${kb(r.baseline.screenshotBytes)}→${kb(r.current.screenshotBytes)} | ${r.baseline.imageTokensEst}→${r.current.imageTokensEst} | ${r.baseline.promptChars}→${r.current.promptChars} |`,
    );
  }
  const sum = (pick: (t: PolicyTotals) => number, side: 'baseline' | 'current') =>
    results.reduce((acc, r) => acc + pick(r[side]), 0);
  lines.push(
    `| **Total** | **${results.reduce((a, r) => a + r.humanSecondsAssumed, 0)}s** | **${sum((t) => t.modelCalls, 'baseline')}→${sum((t) => t.modelCalls, 'current')}** | **${kb(sum((t) => t.screenshotBytes, 'baseline'))}→${kb(sum((t) => t.screenshotBytes, 'current'))}** | **${sum((t) => t.imageTokensEst, 'baseline')}→${sum((t) => t.imageTokensEst, 'current')}** | **${sum((t) => t.promptChars, 'baseline')}→${sum((t) => t.promptChars, 'current')}** |`,
  );
  return lines.join('\n');
}
