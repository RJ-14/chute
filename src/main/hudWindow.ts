import type { BrowserWindow, Rectangle } from 'electron';
import { HudDisplayLevel } from '../shared/types';

/** The window hugs the orb: its centre is this far from the left and the bottom edge, as an orb and as a bar. */
export const ORB_WINDOW = 104;
export const BAR_WIDTH = 760;
const BAR_HEIGHT = 104;
const GLIDE_MS = 460;

export const isOrb = (level: HudDisplayLevel): boolean => level === 'edge-pill';

/** Scaled displays can be a pixel off, so no exact comparison. */
const isOrbSized = (b: Rectangle): boolean => b.width < ORB_WINDOW * 2;

interface Corner {
  left: number;
  bottom: number;
}

/**
 * Places Chute's window. Everything is anchored at the bottom left, where the orb sits: the bar can grow
 * upwards and shrink to the orb without the orb moving a pixel, and only then does it glide to its corner.
 */
export class HudPlacement {
  private corner?: Corner;
  private barHeight = BAR_HEIGHT;
  private last?: Rectangle;
  private timer?: NodeJS.Timeout;
  private finishGlide?: () => void;

  constructor(
    private readonly win: BrowserWindow,
    private readonly workAreaFor: (bounds: Rectangle) => Rectangle,
    private readonly reducedMotion: () => boolean,
  ) {}

  static initialBounds(level: HudDisplayLevel, wa: Rectangle): Rectangle {
    if (isOrb(level)) return orbHome(wa);
    return { x: Math.round(wa.x + (wa.width - BAR_WIDTH) / 2), y: wa.y + wa.height - BAR_HEIGHT, width: BAR_WIDTH, height: BAR_HEIGHT };
  }

  /** Resolves when the window has arrived, so the page knows when to unroll the bar. */
  async setLevel(level: HudDisplayLevel): Promise<void> {
    this.stopGlide();
    const now = this.win.getBounds();
    const wa = this.workAreaFor(now);
    if (isOrb(level)) {
      if (isOrbSized(now)) return this.glide(orbHome(wa));
      this.corner = this.barCorner(now, wa);
      this.place({ x: now.x, y: now.y + now.height - ORB_WINDOW, width: ORB_WINDOW, height: ORB_WINDOW });
      return this.glide(orbHome(wa));
    }
    if (!isOrbSized(now)) return undefined;
    const corner = this.fit(this.corner, wa);
    await this.glide({ x: corner.left, y: corner.bottom - ORB_WINDOW, width: ORB_WINDOW, height: ORB_WINDOW });
    this.place(this.barBounds(corner, wa));
    return undefined;
  }

  /** Follows the height of the bar's content; the bottom stays where the user put it. */
  setBarHeight(height: number): void {
    this.barHeight = Math.max(BAR_HEIGHT, Math.ceil(height));
    const now = this.win.getBounds();
    if (this.timer || isOrbSized(now)) return;
    const wa = this.workAreaFor(now);
    this.corner = this.barCorner(now, wa);
    this.place(this.barBounds(this.corner, wa));
  }

  dispose(): void {
    this.stopGlide();
  }

  private barCorner(now: Rectangle, wa: Rectangle): Corner {
    const untouched = this.last && now.x === this.last.x && now.y === this.last.y && now.height === this.last.height;
    // A tall panel may have pushed the bar down; only a drag by the user changes where it belongs.
    if (untouched && this.corner) return this.corner;
    return this.fit({ left: now.x, bottom: now.y + now.height }, wa);
  }

  private fit(corner: Corner | undefined, wa: Rectangle): Corner {
    const home = { left: Math.round(wa.x + (wa.width - BAR_WIDTH) / 2), bottom: wa.y + wa.height };
    if (!corner) return home;
    return {
      left: Math.max(wa.x, Math.min(corner.left, wa.x + wa.width - BAR_WIDTH)),
      bottom: Math.max(wa.y + BAR_HEIGHT, Math.min(corner.bottom, wa.y + wa.height)),
    };
  }

  private barBounds(corner: Corner, wa: Rectangle): Rectangle {
    const height = Math.min(this.barHeight, wa.height);
    return { x: corner.left, y: Math.max(wa.y, corner.bottom - height), width: BAR_WIDTH, height };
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

function orbHome(wa: Rectangle): Rectangle {
  return { x: wa.x + wa.width - ORB_WINDOW - 16, y: wa.y + 18, width: ORB_WINDOW, height: ORB_WINDOW };
}
