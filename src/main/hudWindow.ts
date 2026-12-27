import type { BrowserWindow, Input, Rectangle } from 'electron';
import { BarPosition, ChuteSize, HudDisplayLevel } from '../shared/types';

/**
 * The window hugs the orb: as an orb it is this large, and as a bar the orb and the input sit in a row this high.
 * styles.css draws at 15/13 of its written sizes (--ui-scale), so 104 there is 120 here.
 * These are for the normal size; the page is zoomed by the same scale as the window.
 */
export const ORB_WINDOW = 120;
export const BAR_WIDTH = 880;
/** The bar with a panel open. */
const PANEL_HEIGHT = 630;
const GLIDE_MS = 460;

const SCALES: Record<ChuteSize, number> = { small: 0.85, normal: 1, large: 1.2, larger: 1.45 };
const SIZES = Object.keys(SCALES) as ChuteSize[];

/** The chosen size, or less when the bar with a panel would not fit on the screen. */
export const scaleFor = (size: ChuteSize, wa: Rectangle): number =>
  Math.min(SCALES[size] ?? 1, Math.max(SCALES.small, Math.min(wa.width / BAR_WIDTH, wa.height / PANEL_HEIGHT)));

/** The size that Ctrl or Cmd with plus, minus or zero asks for; undefined for any other key. */
export function sizeKey(input: Pick<Input, 'type' | 'key' | 'control' | 'meta' | 'alt'>, size: ChuteSize): ChuteSize | undefined {
  if (input.type !== 'keyDown' || input.alt || !(input.control || input.meta)) return undefined;
  if (input.key === '0') return 'normal';
  const step = '+='.includes(input.key) ? 1 : '-_'.includes(input.key) ? -1 : 0;
  return step ? SIZES[between(0, SIZES.indexOf(size) + step, SIZES.length - 1)] : undefined;
}

export const isOrb = (level: HudDisplayLevel): boolean => level === 'edge-pill';

/** Holds for every size. Scaled displays can be a pixel off, so no exact comparison. */
const isOrbSized = (b: Rectangle): boolean => b.width < ORB_WINDOW * 2;

const barWidth = (scale: number): number => Math.round(BAR_WIDTH * scale);
const orbSize = (scale: number): number => Math.round(ORB_WINDOW * scale);

const homeRow = (wa: Rectangle, scale: number): BarPosition => ({ x: Math.round(wa.x + (wa.width - barWidth(scale)) / 2), y: wa.y, edge: 'top' });

const between = (min: number, value: number, max: number): number => Math.max(min, Math.min(value, max));

/** A display can have become smaller or have been unplugged since the position was saved. */
const fit = (row: BarPosition, wa: Rectangle, scale: number): BarPosition => ({
  ...row,
  x: between(wa.x, row.x, wa.x + wa.width - barWidth(scale)),
  y: between(wa.y, row.y, wa.y + wa.height - orbSize(scale)),
});

/**
 * Places Chute's window. What has a place is the row with the orb and the input: panels grow away from it,
 * downwards in the upper half of the screen and upwards in the lower half. So the bar can grow and shrink to
 * the orb without the orb moving a pixel, and only then does it glide to its corner.
 */
export class HudPlacement {
  /** As the page measures it, so without the scale. */
  private barHeight = ORB_WINDOW;
  private last?: Rectangle;
  private timer?: NodeJS.Timeout;
  private finishGlide?: () => void;

  constructor(
    private readonly win: BrowserWindow,
    private readonly workAreaFor: (bounds: Rectangle) => Rectangle,
    private readonly reducedMotion: () => boolean,
    /** Where the user put the row; null as long as it was never moved. */
    private row: BarPosition | null,
    private readonly onMoved: (row: BarPosition | null) => void,
    private scale = 1,
  ) {
    this.last = win.getBounds();
  }

  static initialBounds(level: HudDisplayLevel, wa: Rectangle, saved: BarPosition | null, scale = 1): Rectangle {
    if (isOrb(level)) return orbHome(wa, scale);
    const { x, y } = fit(saved ?? homeRow(wa, scale), wa, scale);
    return { x, y, width: barWidth(scale), height: orbSize(scale) };
  }

  /** Another size, in the shape and place it has now. */
  setScale(scale: number): void {
    this.stopGlide();
    this.userMoved();
    const now = this.win.getBounds();
    const wa = this.workAreaFor(now);
    this.scale = scale;
    this.place(isOrbSized(now) ? orbHome(wa, scale) : this.barBounds(wa));
  }

  /** Resolves when the window has arrived, so the page knows when to unroll the bar. */
  async setLevel(level: HudDisplayLevel): Promise<void> {
    this.stopGlide();
    const now = this.win.getBounds();
    const wa = this.workAreaFor(now);
    const orb = orbSize(this.scale);
    if (isOrb(level)) {
      if (!isOrbSized(now)) {
        this.userMoved();
        const { x, y } = this.rowIn(wa);
        this.place({ x, y, width: orb, height: orb });
      }
      return this.glide(orbHome(wa, this.scale));
    }
    if (!isOrbSized(now)) return undefined;
    // The bar may live on another display than the corner the orb is in.
    const target = this.row ? this.workAreaFor({ ...this.row, width: barWidth(this.scale), height: orb }) : wa;
    const { x, y } = this.rowIn(target);
    await this.glide({ x, y, width: orb, height: orb });
    this.place(this.barBounds(target));
    return undefined;
  }

  /** Follows the height of the bar's content; the row stays where the user put it. */
  setBarHeight(height: number): void {
    const now = this.win.getBounds();
    if (!this.timer && !isOrbSized(now)) this.userMoved();
    this.barHeight = Math.max(ORB_WINDOW, Math.ceil(height));
    if (this.timer || isOrbSized(now)) return;
    this.place(this.barBounds(this.workAreaFor(now)));
    this.chooseEdge();
  }

  /** Call when the window has moved: remembers the place if it was the user who moved it. */
  userMoved(): void {
    const now = this.win.getBounds();
    if (this.timer || isOrbSized(now)) return;
    if (this.last && now.x === this.last.x && now.y === this.last.y) return;
    const wa = this.workAreaFor(now);
    const edge = this.row?.edge ?? 'top';
    this.last = now;
    this.row = fit({ x: now.x, y: edge === 'top' ? now.y : now.y + now.height - orbSize(this.scale), edge }, wa, this.scale);
    if (!this.chooseEdge()) this.onMoved(this.row);
  }

  /** Back to the top centre of the display it is on. */
  reset(): void {
    this.row = null;
    const now = this.win.getBounds();
    if (!isOrbSized(now)) this.place(this.barBounds(this.workAreaFor(now)));
    this.onMoved(null);
  }

  dispose(): void {
    this.stopGlide();
  }

  /** Only while nothing is unfolded: then both ways look the same and nothing jumps. */
  private chooseEdge(): boolean {
    if (!this.row || this.barHeight > ORB_WINDOW) return false;
    const wa = this.workAreaFor(this.win.getBounds());
    const edge = this.row.y + orbSize(this.scale) / 2 < wa.y + wa.height / 2 ? 'top' : 'bottom';
    if (edge === this.row.edge) return false;
    this.row = { ...this.row, edge };
    this.onMoved(this.row);
    return true;
  }

  private rowIn(wa: Rectangle): BarPosition {
    return fit(this.row ?? homeRow(wa, this.scale), wa, this.scale);
  }

  private barBounds(wa: Rectangle): Rectangle {
    const { x, y, edge } = this.rowIn(wa);
    const height = Math.min(Math.round(this.barHeight * this.scale), wa.height);
    const top = edge === 'top' ? y : y + orbSize(this.scale) - height;
    return { x, y: between(wa.y, top, wa.y + wa.height - height), width: barWidth(this.scale), height };
  }

  private place(bounds: Rectangle): void {
    if (this.win.isDestroyed()) return;
    const now = this.win.getBounds();
    if (now.x !== bounds.x || now.y !== bounds.y || now.width !== bounds.width || now.height !== bounds.height) {
      this.win.setResizable(true);
      this.win.setBounds(bounds);
      this.win.setResizable(false);
    }
    // What the system made of it, which can differ by a pixel on scaled displays.
    this.last = this.win.getBounds();
  }

  private stopGlide(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.finishGlide?.();
    this.finishGlide = undefined;
  }

  private glide(target: Rectangle): Promise<void> {
    const start = this.win.getBounds();
    const dx = target.x - start.x;
    const dy = target.y - start.y;
    if (this.reducedMotion() || Math.hypot(dx, dy) < 4) {
      this.place(target);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.finishGlide = resolve;
      const began = Date.now();
      this.timer = setInterval(() => {
        if (this.win.isDestroyed()) return this.stopGlide();
        const t = Math.min(1, (Date.now() - began) / GLIDE_MS);
        if (t >= 1) {
          this.place(target);
          return this.stopGlide();
        }
        // Sideways first, then up or down: the path of something hanging under a canopy.
        const x = 1 - (1 - t) ** 3;
        const y = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        this.win.setPosition(Math.round(start.x + dx * x), Math.round(start.y + dy * y));
        return undefined;
      }, 12);
    });
  }
}

function orbHome(wa: Rectangle, scale: number): Rectangle {
  const size = orbSize(scale);
  return { x: wa.x + wa.width - size - 16, y: wa.y + 18, width: size, height: size };
}
