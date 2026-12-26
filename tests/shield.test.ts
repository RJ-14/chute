// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { OSDriver, ScreenWindow } from '../src/main/os/driver';
import { RuleBook } from '../src/main/rules/ruleBook';
import { blackOut, Shield, toImageAreas } from '../src/main/rules/shield';
import { A11ySnapshot, BoundingBox } from '../src/shared/types';

const box = (x: number, y: number, width: number, height: number): BoundingBox => ({ x, y, width, height });
const win = (app: string, title: string, bounds?: BoundingBox, solid = true): ScreenWindow => ({ app, title, bounds, solid });
const snap = (over: Partial<A11ySnapshot>): A11ySnapshot => ({
  platform: 'win32', windowTitle: 'Account 123', processName: 'Bank', capturedAt: 0, captureDurationMs: 0,
  nodes: [{ id: 'a', role: 'Text', name: 'Balance € 1.234', bounds: box(0, 0, 10, 10) }],
  openWindows: [{ title: 'Account 123', processName: 'Bank' }, { title: 'Notes', processName: 'Notes' }],
  ...over,
});

let rules: RuleBook;
let next: A11ySnapshot;
let windows: ScreenWindow[] | Error;
let shield: Shield;
beforeEach(async () => {
  const store = new LocalStore(null);
  await store.init();
  rules = new RuleBook(store);
  rules.save({ target: 'Bank', ability: 'look', answer: 'never' });
  const driver = {
    platform: 'win32',
    inspectA11yTree: async () => next,
    listWindows: async () => {
      if (windows instanceof Error) throw windows;
      return windows;
    },
  } as unknown as OSDriver;
  shield = new Shield(driver, rules);
});

describe('what Chute reads', () => {
  it('leaves nothing of a hidden app but its name', async () => {
    next = snap({ activeUrl: 'https://bank.example/123' });
    const seen = await shield.driver.inspectA11yTree();
    expect(seen).toMatchObject({ hidden: true, processName: 'Bank', nodes: [] });
    expect(JSON.stringify(seen)).not.toMatch(/123|1\.234|bank\.example/);
    expect(seen.openWindows?.[1].title).toBe('Notes');
  });

  it('leaves other apps alone, except for the titles of hidden windows behind them', async () => {
    next = snap({ processName: 'Notes', windowTitle: 'Notes' });
    const seen = await shield.driver.inspectA11yTree();
    expect(seen.hidden).toBeUndefined();
    expect(seen.nodes).toHaveLength(1);
    expect(seen.openWindows).toEqual([{ title: '', processName: 'Bank', hidden: true }, { title: 'Notes', processName: 'Notes' }]);
  });
});

describe('what a screenshot shows', () => {
  const areas = async (...list: ScreenWindow[]) => {
    windows = list;
    return shield.areas();
  };

  it('blacks out only the visible part of a hidden window', async () => {
    expect(await areas(win('Notes', 'n', box(0, 0, 500, 500)))).toEqual([]);
    expect(await areas(win('Bank', 'b', box(100, 100, 200, 200)))).toEqual([box(100, 100, 200, 200)]);
    expect(await areas(win('Notes', 'n', box(0, 0, 500, 500)), win('Bank', 'b', box(100, 100, 200, 200)))).toEqual([]);
    const visible = await areas(win('Notes', 'n', box(0, 0, 200, 500)), win('Bank', 'b', box(100, 100, 200, 200)));
    expect(visible).toEqual([box(200, 100, 100, 200)]);
  });

  it('does not trust a see-through window to cover it', async () => {
    expect(await areas(win('Overlay', '', box(0, 0, 999, 999), false), win('Bank', 'b', box(1, 1, 9, 9)))).toEqual([box(1, 1, 9, 9)]);
  });

  it('takes none when it cannot tell where the hidden window is', async () => {
    expect(await areas(win('Notes', 'n', box(0, 0, 9, 9)), win('Bank', 'b'))).toBeNull();
    windows = new Error('helper stopped');
    expect(await shield.areas()).toBeNull();
  });

  it('remembers which browser window showed a hidden site, and its menus', async () => {
    next = snap({ processName: 'chrome', windowTitle: 'My overview - Chrome', activeUrl: 'https://mijn.ing.nl' });
    await shield.driver.inspectA11yTree();
    expect(await areas(
      win('Notes', 'n', box(0, 0, 10, 10)), win('chrome', '', box(20, 20, 5, 5)), win('chrome', 'My overview - Chrome', box(50, 0, 10, 10)), win('chrome', 'News - Chrome', box(80, 0, 10, 10)),
    )).toEqual([box(20, 20, 5, 5), box(50, 0, 10, 10)]);
  });

  it('looks first when only the title sounds like a hidden site', async () => {
    next = snap({ processName: 'chrome', windowTitle: 'Rabobank raises rates - News', activeUrl: 'https://news.example' });
    expect(await areas(win('chrome', 'Rabobank raises rates - News', box(0, 0, 10, 10)))).toEqual([]);
    next = snap({ processName: 'chrome', windowTitle: 'Rabobank - Inloggen', activeUrl: undefined });
    expect(await areas(win('chrome', 'Rabobank - Inloggen', box(0, 0, 10, 10)))).toEqual([box(0, 0, 10, 10)]);
  });
});

it('finds the area in the picture, also on a second, scaled screen', () => {
  const g = { screenWidth: 2000, screenHeight: 1000, imageWidth: 1000, imageHeight: 500, scaleFactor: 2, originX: 3000, originY: 100 };
  expect(toImageAreas([box(3100, 200, 201, 100)], g)).toEqual([box(49, 49, 103, 52)]);
  expect(toImageAreas([box(0, 0, 100, 100)], g)).toEqual([]);
  expect(toImageAreas([box(2900, 0, 200, 200)], g)).toEqual([box(0, 0, 51, 51)]);
});

it('paints exactly that area black', () => {
  const pixels = Buffer.alloc(4 * 4 * 4, 200);
  blackOut(pixels, 4, 4, [box(1, 1, 2, 2)]);
  const at = (x: number, y: number) => [...pixels.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4)];
  expect(at(1, 1)).toEqual([0, 0, 0, 255]);
  expect(at(2, 2)).toEqual([0, 0, 0, 255]);
  for (const [x, y] of [[0, 1], [3, 1], [1, 0], [1, 3]]) expect(at(x, y)).toEqual([200, 200, 200, 200]);
});
