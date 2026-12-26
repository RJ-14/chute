import { isBrowser } from '../../shared/rules';
import { A11ySnapshot, BoundingBox, ScreenGeometry } from '../../shared/types';
import { OSDriver, ScreenWindow } from '../os/driver';
import { placeOfScreen, RuleBook } from './ruleBook';

const REMEMBERED = 200;
/** What the vault filled in, and whether it is doing that now. */
export interface UsedSecrets {
  filling(): boolean;
  hasFilled: boolean;
  scrub(texts: string[]): Promise<string[]>;
}

/** Rounding and scaling may not leave a readable edge. */
const MARGIN = 1;

/**
 * Keeps hidden apps out of everything Chute reads. All readers use `driver` from here, so none of them can forget it;
 * screenshots ask `areas` what to paint over.
 */
export class Shield {
  readonly driver: OSDriver;
  /** A window list has no addresses. This is what inspecting a browser window with this title showed. */
  private seen = new Map<string, boolean>();

  constructor(private inner: OSDriver, readonly rules: RuleBook, private secrets?: UsedSecrets) {
    this.driver = new Proxy(inner, {
      get: (target, key) => {
        if (key === 'inspectA11yTree') return async () => (await this.clean(this.redact(await target.inspectA11yTree()))).screen;
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
  }

  private redact(s: A11ySnapshot): A11ySnapshot {
    const hidden = this.rules.hides(placeOfScreen(s));
    this.remember(s.processName, s.windowTitle, hidden);
    const openWindows = s.openWindows?.map((w) => (this.hides(w.processName, w.title) ? { ...w, title: '', hidden: true } : w));
    if (!hidden) return { ...s, openWindows };
    return hiddenView({ ...s, openWindows });
  }

  /** Takes what the vault filled in out of a snapshot, and says which controls showed it. */
  private async clean(s: A11ySnapshot): Promise<{ screen: A11ySnapshot; showed: BoundingBox[] }> {
    if (!this.secrets?.hasFilled) return { screen: s, showed: [] };
    const windows = s.openWindows ?? [];
    const texts = [s.windowTitle, s.activeUrl ?? '', ...windows.map((w) => w.title), ...s.nodes.flatMap((n) => [n.name, n.value ?? ''])];
    const [windowTitle, activeUrl, ...rest] = await this.secrets.scrub(texts);
    const names = rest.slice(windows.length);
    const nodes = s.nodes.map((n, i) => ({ ...n, name: names[2 * i], ...(n.value !== undefined && { value: names[2 * i + 1] }) }));
    return {
      screen: { ...s, windowTitle, activeUrl: activeUrl || undefined, openWindows: s.openWindows && windows.map((w, i) => ({ ...w, title: rest[i] })), nodes },
      showed: s.nodes.filter((n, i) => n.name !== nodes[i].name || n.value !== nodes[i].value).map((n) => n.bounds),
    };
  }

  /** Password fields and whatever shows a password that was filled in. */
  private async secretSpots(): Promise<BoundingBox[]> {
    if (!this.secrets?.hasFilled) return [];
    const [{ showed }, where] = await Promise.all([this.inner.inspectA11yTree().then((s) => {
      // A failed look gives an empty screen, and that says nothing about what is in view.
      if (s.error) throw new Error(s.error);
      return this.clean(s);
    }), this.inner.identify?.()]);
    return [...showed, ...(where?.fields.filter((f) => f.kind === 'password').map((f) => f.bounds) ?? [])];
  }

  private remember(app: string, title: string, hidden: boolean): void {
    const key = `${app}|${title}`;
    this.seen.delete(key);
    this.seen.set(key, hidden);
    if (this.seen.size > REMEMBERED) this.seen.delete(this.seen.keys().next().value!);
  }

  private hides(app: string, title: string): boolean {
    return (isBrowser(app) ? this.seen.get(`${app}|${title}`) : undefined) ?? this.rules.hides({ app, title });
  }

  /** What to paint black in a screenshot of this moment; null when that cannot be known, so there must be no screenshot. */
  async areas(): Promise<BoundingBox[] | null> {
    if (this.secrets?.filling()) return null;
    try {
      const spots = await this.secretSpots();
      if (!this.inner.listWindows) return spots;
      const windows = await this.inner.listWindows();
      const front = windows.find((w) => w.title);
      // Only the title sounds like a hidden site: the address decides, and only the front window can tell it.
      if (front && isBrowser(front.app) && !this.seen.has(`${front.app}|${front.title}`) && this.rules.hides(front)) await this.driver.inspectA11yTree();
      const hidden = this.visible(windows);
      return hidden && [...hidden, ...spots];
    } catch {
      return null;
    }
  }

  private visible(windows: ScreenWindow[]): BoundingBox[] | null {
    const hiddenApps = new Set(windows.filter((w) => w.title && this.hides(w.app, w.title)).map((w) => w.app));
    const covers: BoundingBox[] = [];
    const areas: BoundingBox[] = [];
    for (const w of windows) {
      // Menus and pop-ups have no title; they belong to the app that is hidden.
      const hidden = w.title ? this.hides(w.app, w.title) : hiddenApps.has(w.app) || this.rules.hides({ app: w.app });
      if (!hidden) {
        if (w.solid && w.bounds) covers.push(w.bounds);
        continue;
      }
      if (!w.bounds) return null;
      areas.push(...covers.reduce((rest, c) => rest.flatMap((r) => without(r, c)), [w.bounds]));
    }
    return areas;
  }
}

/** What is left of a window the user hides: which app it is and where. */
export const hiddenView = (s: A11ySnapshot): A11ySnapshot => ({
  platform: s.platform, hidden: true, processName: s.processName, windowTitle: `${s.processName} (hidden by the user's rules)`, nodes: [],
  openWindows: s.openWindows?.map((w) => (w.processName === s.processName ? { ...w, title: '', hidden: true } : w)),
  windowBounds: s.windowBounds, isForeground: s.isForeground, capturedAt: s.capturedAt, captureDurationMs: s.captureDurationMs,
});

/** The up to four parts of `a` that `b` does not cover. */
function without(a: BoundingBox, b: BoundingBox): BoundingBox[] {
  const left = Math.max(a.x, b.x), top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width), bottom = Math.min(a.y + a.height, b.y + b.height);
  if (left >= right || top >= bottom) return [a];
  return [
    { x: a.x, y: a.y, width: a.width, height: top - a.y },
    { x: a.x, y: bottom, width: a.width, height: a.y + a.height - bottom },
    { x: a.x, y: top, width: left - a.x, height: bottom - top },
    { x: right, y: top, width: a.x + a.width - right, height: bottom - top },
  ].filter((r) => r.width > 0 && r.height > 0);
}

export function toImageAreas(areas: BoundingBox[], g: ScreenGeometry): BoundingBox[] {
  const sx = g.imageWidth / g.screenWidth, sy = g.imageHeight / g.screenHeight;
  return areas.flatMap((a) => {
    const x = a.x - (g.originX ?? 0), y = a.y - (g.originY ?? 0);
    if (x >= g.screenWidth || y >= g.screenHeight || x + a.width <= 0 || y + a.height <= 0) return [];
    const left = Math.max(0, Math.floor(x * sx) - MARGIN), top = Math.max(0, Math.floor(y * sy) - MARGIN);
    const right = Math.min(g.imageWidth, Math.ceil((x + a.width) * sx) + MARGIN), bottom = Math.min(g.imageHeight, Math.ceil((y + a.height) * sy) + MARGIN);
    return [{ x: left, y: top, width: right - left, height: bottom - top }];
  });
}

/** Four bytes per pixel, the last one opacity. */
export function blackOut(bitmap: Buffer, width: number, height: number, areas: BoundingBox[]): void {
  const pixels = new Uint32Array(bitmap.buffer, bitmap.byteOffset, Math.floor(bitmap.byteLength / 4));
  const black = new Uint32Array(new Uint8Array([0, 0, 0, 255]).buffer)[0];
  for (const a of areas) {
    for (let y = a.y; y < Math.min(height, a.y + a.height); y++) pixels.fill(black, y * width + a.x, y * width + Math.min(width, a.x + a.width));
  }
}
