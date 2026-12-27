import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow, Rectangle } from 'electron';
import { BAR_WIDTH, HudPlacement, ORB_WINDOW, scaleFor, sizeKey } from '../src/main/hudWindow';
import type { BarPosition, HudDisplayLevel } from '../src/shared/types';

const area: Rectangle = { x: 100, y: 25, width: 1440, height: 875 };
const TALL = 560;

function setup(level: HudDisplayLevel = 'full', wa = area, saved: BarPosition | null = null) {
  let bounds = HudPlacement.initialBounds(level, wa, saved);
  const win = {
    getBounds: () => ({ ...bounds }),
    setBounds: (b: Rectangle) => void (bounds = { ...b }),
    setPosition: (x: number, y: number) => void (bounds = { ...bounds, x, y }),
    setResizable: () => undefined,
    isDestroyed: () => false,
  };
  const onMoved = vi.fn();
  const placement = new HudPlacement(win as unknown as BrowserWindow, () => wa, () => true, saved, onMoved);
  const drag = (x: number, y: number) => {
    win.setPosition(x, y);
    placement.userMoved();
  };
  return { placement, get: () => bounds, drag, onMoved };
}

const homeX = area.x + (area.width - BAR_WIDTH) / 2;

describe('window placement', () => {
  it('starts at the top centre', () => {
    expect(setup().get()).toEqual({ x: homeX, y: 25, width: BAR_WIDTH, height: ORB_WINDOW });
  });

  it('grows downwards at the top, so the orb and the input stay where they are', () => {
    const { placement, get } = setup();
    placement.setBarHeight(TALL);
    expect(get()).toMatchObject({ y: 25, height: TALL });
    placement.setBarHeight(ORB_WINDOW);
    expect(get()).toMatchObject({ y: 25, height: ORB_WINDOW });
  });

  it('grows upwards once it was dragged to the lower half', () => {
    const { placement, get, drag, onMoved } = setup();
    drag(300, 700);
    expect(onMoved).toHaveBeenLastCalledWith({ x: 300, y: 700, edge: 'bottom' });
    placement.setBarHeight(TALL);
    expect(get()).toMatchObject({ x: 300, y: 700 + ORB_WINDOW - TALL, height: TALL });
    placement.setBarHeight(ORB_WINDOW);
    expect(get()).toMatchObject({ x: 300, y: 700, height: ORB_WINDOW });
  });

  it('opens where the user left it last time', () => {
    const { get } = setup('full', area, { x: 300, y: 400, edge: 'top' });
    expect(get()).toMatchObject({ x: 300, y: 400 });
  });

  it('comes back on screen when the display it was on is gone', () => {
    const { get } = setup('full', area, { x: 5000, y: -900, edge: 'top' });
    expect(get()).toMatchObject({ x: area.x + area.width - BAR_WIDTH, y: 25 });
  });

  it('does not take its own moves for a drag', async () => {
    const { placement, onMoved } = setup();
    placement.setBarHeight(TALL);
    placement.userMoved();
    await placement.setLevel('edge-pill');
    placement.userMoved();
    expect(onMoved).not.toHaveBeenCalled();
  });

  it('keeps growing the same way when dragged with a panel open, and decides again when it is closed', () => {
    const { placement, get, drag, onMoved } = setup();
    placement.setBarHeight(400);
    drag(300, 480);
    expect(onMoved).toHaveBeenLastCalledWith({ x: 300, y: 480, edge: 'top' });
    placement.setBarHeight(ORB_WINDOW);
    expect(get()).toMatchObject({ x: 300, y: 480 });
    expect(onMoved).toHaveBeenLastCalledWith({ x: 300, y: 480, edge: 'bottom' });
  });

  it('goes to its corner as an orb and returns to where the user had dragged the bar', async () => {
    const { placement, get, drag } = setup();
    drag(300, 400);
    const bar = get();
    await placement.setLevel('edge-pill');
    expect(get()).toEqual({ x: 1540 - ORB_WINDOW - 16, y: 43, width: ORB_WINDOW, height: ORB_WINDOW });
    await placement.setLevel('full');
    expect(get()).toEqual(bar);
  });

  it('opens at the saved place when it started as an orb', async () => {
    const { placement, get } = setup('edge-pill', area, { x: 300, y: 400, edge: 'top' });
    await placement.setLevel('full');
    expect(get()).toMatchObject({ x: 300, y: 400, width: BAR_WIDTH });
  });

  it('goes back to the top centre on request', () => {
    const { placement, get, drag, onMoved } = setup();
    drag(300, 700);
    placement.reset();
    expect(get()).toMatchObject({ x: homeX, y: 25 });
    expect(onMoved).toHaveBeenLastCalledWith(null);
  });

  it('stays on screen when a panel is taller than the room below, and moves back afterwards', () => {
    const { placement, get, drag } = setup();
    drag(300, 400);
    placement.setBarHeight(700);
    expect(get()).toMatchObject({ y: 200, height: 700 });
    placement.setBarHeight(ORB_WINDOW);
    expect(get()).toMatchObject({ y: 400 });
    const small = setup('full', { x: 0, y: 25, width: 1024, height: 500 });
    small.placement.setBarHeight(900);
    expect(small.get()).toMatchObject({ y: 25, height: 500 });
  });
});

describe('the size of Chute', () => {
  const big: Rectangle = { x: 0, y: 0, width: 2560, height: 1400 };

  it('is as chosen, but never more than the screen has room for', () => {
    expect((['small', 'normal', 'large', 'larger'] as const).map((s) => scaleFor(s, big))).toEqual([0.85, 1, 1.2, 1.45]);
    expect(scaleFor('larger', { ...big, width: 968 })).toBeCloseTo(1.1);
    // An open panel fits too.
    expect(scaleFor('larger', { ...big, height: 672 }) * 630).toBeLessThanOrEqual(672);
    expect(scaleFor('huge' as never, big)).toBe(1);
  });

  it('sizes the window with it, and keeps the height of an open panel', () => {
    const { placement, get } = setup('full', big);
    placement.setBarHeight(TALL);
    placement.setScale(1.2);
    expect(get()).toEqual({ x: (2560 - 1056) / 2, y: 0, width: 1056, height: 672 });
    placement.setBarHeight(ORB_WINDOW);
    expect(get()).toMatchObject({ width: 1056, height: 144 });
    placement.setScale(1);
    expect(get()).toEqual({ x: (2560 - BAR_WIDTH) / 2, y: 0, width: BAR_WIDTH, height: ORB_WINDOW });
  });

  it('is no drag: a bar the user moved stays there and comes back to it', () => {
    const { placement, get, drag, onMoved } = setup('full', big);
    drag(1600, 1200);
    onMoved.mockClear();
    placement.setScale(1.45);
    expect(get()).toEqual({ x: 2560 - 1276, y: 1200, width: 1276, height: 174 });
    placement.userMoved();
    placement.setScale(1);
    placement.userMoved();
    expect(get()).toMatchObject({ x: 1600, y: 1200 });
    expect(onMoved).not.toHaveBeenCalled();
  });

  it('holds for the orb, and for the bar it opens into', async () => {
    const { placement, get } = setup('edge-pill', big);
    placement.setScale(1.45);
    expect(get()).toEqual({ x: 2560 - 174 - 16, y: 18, width: 174, height: 174 });
    await placement.setLevel('full');
    expect(get()).toMatchObject({ width: 1276, height: 174 });
    await placement.setLevel('edge-pill');
    expect(get()).toMatchObject({ width: 174, height: 174 });
  });

  it('follows the zoom keys, step by step', () => {
    const key = (k: string, more = {}) => ({ type: 'keyDown', key: k, control: true, meta: false, alt: false, ...more });
    expect([sizeKey(key('+'), 'normal'), sizeKey(key('='), 'large'), sizeKey(key('-'), 'normal'), sizeKey(key('0'), 'larger')]).toEqual(['large', 'larger', 'small', 'normal']);
    expect([sizeKey(key('+'), 'larger'), sizeKey(key('-'), 'small')]).toEqual(['larger', 'small']);
    expect(sizeKey(key('-', { control: false, meta: true }), 'large')).toBe('normal');
    for (const other of [key('+', { control: false }), key('a'), key('0', { alt: true }), key('0', { type: 'keyUp' })]) expect(sizeKey(other, 'normal')).toBeUndefined();
  });
});
