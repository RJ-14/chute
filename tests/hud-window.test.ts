import { describe, expect, it } from 'vitest';
import type { BrowserWindow, Rectangle } from 'electron';
import { HudPlacement, ORB_WINDOW } from '../src/main/hudWindow';

const area: Rectangle = { x: 100, y: 25, width: 1440, height: 875 };

function setup(level: 'full' | 'edge-pill' = 'full', wa = area) {
  let bounds = HudPlacement.initialBounds(level, wa);
  const win = {
    getBounds: () => ({ ...bounds }),
    setBounds: (b: Rectangle) => void (bounds = { ...b }),
    setPosition: (x: number, y: number) => void (bounds = { ...bounds, x, y }),
    setResizable: () => undefined,
    isDestroyed: () => false,
  };
  const placement = new HudPlacement(win as unknown as BrowserWindow, () => wa, () => true);
  return { placement, get: () => bounds, drag: (x: number, y: number) => win.setPosition(x, y) };
}

const orbCentre = (b: Rectangle) => [b.x + ORB_WINDOW / 2, b.y + b.height - ORB_WINDOW / 2];

describe('window placement', () => {
  it('grows upwards, so the orb and the input stay where they are', () => {
    const { placement, get } = setup();
    const before = orbCentre(get());
    placement.setBarHeight(560);
    expect(get().height).toBe(560);
    expect(orbCentre(get())).toEqual(before);
    placement.setBarHeight(104);
    expect(orbCentre(get())).toEqual(before);
  });

  it('goes to its corner as an orb and returns to where the user had dragged the bar', async () => {
    const { placement, get, drag } = setup();
    placement.setBarHeight(104);
    drag(300, 400);
    const bar = get();
    await placement.setLevel('edge-pill');
    expect(get()).toEqual({ x: 1540 - ORB_WINDOW - 16, y: 43, width: ORB_WINDOW, height: ORB_WINDOW });
    await placement.setLevel('full');
    expect(get()).toEqual(bar);
  });

  it('opens at the bottom centre when it started as an orb', async () => {
    const { placement, get } = setup('edge-pill');
    await placement.setLevel('full');
    expect(get()).toMatchObject({ x: 440, y: 796, width: 760 });
  });

  it('stays on screen when a panel is taller than the display', () => {
    const small = { x: 0, y: 25, width: 1024, height: 500 };
    const { placement, get } = setup('full', small);
    placement.setBarHeight(900);
    expect(get()).toMatchObject({ y: 25, height: 500 });
  });
});
