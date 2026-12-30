// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findBoard, Picture } from '../src/main/play/board';
import { Board, choose, slide, Way } from '../src/main/play/game2048';
import { play2048, readBoard, Table } from '../src/main/play/player';
import { LocalStore } from '../src/main/db/store';
import { SendCommandRequest } from '../src/shared/ipc';
import { SimDesktop, startSim } from './functional/simDesktop';

const row = (...cells: number[]) => [...cells, ...Array(12).fill(0)];
/** Always the same "random" numbers. */
const dice = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A page with a board on it. Each kind of tile has its own colour and a mark in it, 2 and 4 nearly the same one. */
function draw(board: Board, { x = 90, y = 60, side = 300, over }: { x?: number; y?: number; side?: number; over?: boolean } = {}): Picture {
  const [width, height] = [600, 460];
  const pixels = new Uint8Array(width * height * 4);
  const fill = (fx: number, fy: number, w: number, h: number, [r, g, b]: number[]) => {
    for (let py = fy; py < fy + h; py++) for (let px = fx; px < fx + w; px++) pixels.set([r, g, b, 255], (py * width + px) * 4);
  };
  fill(0, 0, width, height, [250, 248, 239]);
  fill(x, y, side, side, [187, 173, 160]);
  const gap = 8;
  const cell = (side - 5 * gap) / 4;
  board.forEach((v, i) => {
    const [cx, cy] = [x + gap + (i % 4) * (cell + gap), y + gap + (i >> 2) * (cell + gap)];
    const p = Math.log2(v || 1);
    fill(cx, cy, cell, cell, v ? [238 - p * 6, 230 - p * 9, 218 - ((p * 37) % 160)] : [205, 193, 180]);
    if (v) fill(cx + 20, cy + 14 + p, 8 + p * 2, 30, [90, 80, 70]);
  });
  if (over) fill(x + 60, y + 60, 200, 200, [255, 255, 255]);
  return { pixels, width, height };
}

/** The game itself, as a page would run it. */
class Page implements Table {
  presses = 0;
  over = false;
  deaf = 0;
  halt?: string;
  moved?: (moves: number) => void;
  constructor(public board: Board, private readonly random = dice()) {}
  async look() {
    return { picture: draw(this.board, { over: this.over }) };
  }
  stop() {
    return this.halt;
  }
  async press(way: Way) {
    this.presses++;
    if (this.deaf-- > 0) return;
    const next = slide(this.board, way);
    if (!next) return;
    const free = next.flatMap((v, i) => (v ? [] : [i]));
    next[free[Math.floor(this.random() * free.length)]] = this.random() < 0.9 ? 2 : 4;
    this.board = next;
  }
}

describe('the rules of 2048', () => {
  it.each([
    ['joins a pair', row(2, 2, 0, 0), 'left', row(4, 0, 0, 0)],
    ['joins each tile once', row(2, 2, 4, 0), 'left', row(4, 4, 0, 0)],
    ['joins two pairs', row(8, 8, 8, 8), 'right', row(0, 0, 16, 16)],
    ['joins the pair at the side it goes to', row(0, 2, 2, 2), 'right', row(0, 0, 2, 4)],
  ] as const)('%s', (_name, before, way, after) => expect(slide([...before], way)).toEqual(after));

  it('moves up and down, and knows when nothing moves', () => {
    const b = [2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0];
    expect(slide(b, 'up')).toEqual([4, 0, 0, 0, 4, 0, 0, 0, ...Array(8).fill(0)]);
    expect(slide(b, 'down')).toEqual([...Array(8).fill(0), 4, 0, 0, 0, 4, 0, 0, 0]);
    expect(slide(b, 'left')).toBeUndefined();
    expect(choose([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2])).toBeUndefined();
  });

  it('reads only boards', () => {
    expect(readBoard([[0, 2, null, 0], [0, 0, 4, 0], [0, 0, 0, 0], [0, 0, 0, '1024']])).toEqual([0, 2, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 1024]);
    for (const no of [undefined, 'left', [[2, 2]], Array(16).fill(0), Array(16).fill(3)]) expect(readBoard(no)).toBeUndefined();
  });
});

describe('finding the board', () => {
  it('finds it anywhere, and says nothing when it is not in plain view', () => {
    const cells = findBoard(draw(row(2, 4, 8, 16), { x: 210, y: 130, side: 260 }))!;
    expect(cells).toHaveLength(16);
    expect(cells[0].x).toBeCloseTo(218, -1);
    expect(cells[15].y + cells[15].height).toBeCloseTo(382, -1);
    expect(findBoard(draw(row(2), { over: true }))).toBeUndefined();
    expect(findBoard({ pixels: new Uint8Array(400 * 300 * 4).fill(240), width: 400, height: 300 })).toBeUndefined();
  });
});

describe('playing', () => {
  it('reaches 2048 by itself, and never needs a second look at the numbers', async () => {
    const page = new Page([1024, 512, 256, 128, 8, 16, 32, 64, 4, 2, 0, 0, 2, 0, 0, 0]);
    const played = await play2048([...page.board], page);
    expect(played).toMatchObject({ end: 'goal', best: 2048 });
    expect(page.presses).toBe(played.moves);
  });

  it('learns a 4 that it has not seen before', async () => {
    const page = new Page(row(2, 0, 0, 2), dice(3));
    expect(await play2048([...page.board], page, 64)).toMatchObject({ end: 'goal', best: 64 });
  });

  it('does not start with numbers that do not fit the picture', async () => {
    const page = new Page(row(2, 4, 0, 2));
    const played = await play2048(row(2, 2, 0, 2), page);
    expect(played).toMatchObject({ end: 'stopped', moves: 0, why: expect.stringContaining('Read the board again') });
    expect(page.presses).toBe(0);
  });

  it('presses again when a key is missed, and gives up when none works', async () => {
    const once = new Page(row(2, 2, 0, 0));
    once.deaf = 1;
    expect(await play2048([...once.board], once, 8)).toMatchObject({ end: 'goal' });
    const never = new Page(row(2, 2, 0, 0));
    never.deaf = 99;
    expect(await play2048([...never.board], never)).toMatchObject({ end: 'stopped', why: expect.stringContaining('do nothing') });
    expect(never.presses).toBe(3);
  });

  it('stops for the user, and when something lies over the board', async () => {
    const page = new Page(row(2, 2, 0, 0));
    page.moved = (moves) => void (moves === 5 && (page.halt = 'The user said something.'));
    expect(await play2048([...page.board], page)).toMatchObject({ end: 'stopped', moves: 5, why: 'The user said something.' });
    const covered = new Page(row(2, 2, 0, 0));
    covered.moved = (moves) => void (moves === 5 && (covered.over = true));
    expect(await play2048([...covered.board], covered)).toMatchObject({ end: 'stopped', moves: 5, why: expect.stringContaining('plain view') });
  });
});

describe('as a task', () => {
  const setUp = async (board: unknown, settings = {}) => {
    const page = new Page([512, 512, 256, 128, 8, 16, 32, 64, 4, 2, 0, 0, 2, 0, 0, 0]);
    const desktop = new SimDesktop([{ app: 'Google Chrome', title: '2048', url: 'https://play2048.co/', controls: [] }]);
    desktop.beforeAction = (a) => void (a.type === 'hotkey' && page.press(a.keys[0] as Way));
    const sim = await startSim({
      desktop,
      settings,
      plans: [{ summary: 'Play', done: false, actions: [{ type: 'play_2048', board, goal: 1024 }] }, { summary: 'Done', answer: 'There is 1024.', done: true, actions: [] }],
      hooks: {
        captureScreenshotWithMeta: async () => ({ base64: 'eA==', geometry: { screenWidth: 1470, screenHeight: 956, imageWidth: 1470, imageHeight: 956, scaleFactor: 1, originX: 0, originY: 0 } }),
        pixelsOf: () => draw(page.board),
      },
    });
    return { ...sim, page, desktop };
  };

  it('plays many moves with one question to the model, and tells it how it ended', async () => {
    const s = await setUp([[512, 512, 256, 128], [8, 16, 32, 64], [4, 2, 0, 0], [2, 0, 0, 0]]);
    const res = await s.orchestrator.runCommand({ prompt: 'Play 2048 for me until 1024' });
    expect(Math.max(...s.page.board)).toBeGreaterThanOrEqual(1024);
    expect(s.plans()).toHaveLength(2);
    expect(s.plans()[1].user).toContain('[Played 2048]: the 1024 tile is there');
    expect(res.summary ?? '').not.toContain('Stopped after');
    expect(s.desktop.executed.every((a) => a.type === 'hotkey')).toBe(true);
  });

  it('presses nothing in a preview, or without a board', async () => {
    const preview = await setUp([[512, 512, 256, 128], [8, 16, 32, 64], [4, 2, 0, 0], [2, 0, 0, 0]], { dryRun: true });
    await preview.orchestrator.runCommand({ prompt: 'Play 2048' });
    const blind = await setUp('left');
    await blind.orchestrator.runCommand({ prompt: 'Play 2048' });
    expect([preview.page.presses, blind.page.presses]).toEqual([0, 0]);
    expect(blind.plans()[1].user).toContain('four rows of four numbers');
  });
});

describe('the most steps', () => {
  const run = async (maxAgentSteps: number, until: number, origin?: 'program') => {
    let n = 0;
    const sim = await startSim({
      desktop: new SimDesktop([{ app: 'Google Chrome', title: 'Long', url: 'https://example.com/', controls: [] }]),
      settings: { maxAgentSteps },
      plans: [() => ({ summary: `Part ${++n}`, done: n >= until, ...(n >= until && { answer: 'All done.' }), actions: n >= until ? [] : [{ type: 'annotate', bounds: { x: 1, y: 1, width: 9, height: 9 }, label: `${n}` }] })],
    });
    await sim.orchestrator.runCommand({ prompt: 'A long task', ...(origin && { origin: { kind: origin, name: 'A script' } }) } as SendCommandRequest);
    return sim.plans();
  };

  it('is 20 unless the user took the limit away', async () => {
    expect(await run(50, 80)).toHaveLength(20);
    const calls = await run(0, 80);
    expect(calls).toHaveLength(80);
    expect(calls[79].user).toContain('are left out');
    expect(calls[79].user).not.toContain('Part 2 (');
    expect(calls[79].user).toContain('Part 79 (');
  });

  it('stays for other programs', async () => expect(await run(0, 80, 'program')).toHaveLength(20));
});

it('a newer Chute brings newer skills, and leaves a skill off that was off', async () => {
  const store = new LocalStore(null);
  await store.init();
  const db = (store as unknown as { db: { run(sql: string): void } }).db;
  db.run(`UPDATE skills SET instructions = 'old', version = '1.0.0', enabled = 0 WHERE id = 'builtin-browser-games'`);
  (store as unknown as { seedBuiltinSkills(): void }).seedBuiltinSkills();
  expect(store.listSkills().find((s) => s.id === 'builtin-browser-games')).toMatchObject({ enabled: false, version: '1.1.0', instructions: expect.stringContaining('play_2048') });
});
