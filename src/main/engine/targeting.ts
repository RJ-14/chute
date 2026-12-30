import { A11yNode, A11ySnapshot, ComputerAction, CoordSpace, ScreenGeometry } from '../../shared/types';

const INTERACTIVE = new Set([
  'Hyperlink', 'MenuItem', 'Button', 'TabItem', 'TreeItem', 'ListItem', 'DataItem', 'Edit', 'ComboBox', 'CheckBox',
  'RadioButton', 'HeaderItem', 'Slider', 'Spinner',
]);

export function normalizeLabel(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(menu|button|link|icon|tab|item|field|input|dropdown|toggle|checkbox)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const center = (n: A11yNode) => ({
  x: Math.round(n.bounds.x + n.bounds.width / 2),
  y: Math.round(n.bounds.y + n.bounds.height / 2),
});

const distanceTo = (n: A11yNode, x: number, y: number) => {
  const dx = Math.max(n.bounds.x - x, 0, x - (n.bounds.x + n.bounds.width));
  const dy = Math.max(n.bounds.y - y, 0, y - (n.bounds.y + n.bounds.height));
  return Math.hypot(dx, dy);
};

const MAX_SNAP_WIDTH = 320;
const MAX_SNAP_HEIGHT = 120;

/**
 * Corrects a visually estimated click with the accessibility tree.
 * One control with exactly this name wins wherever it is. A partial name ("Close" in "Close sidebar")
 * only counts right next to the point, otherwise the correction is worse than the estimate.
 * Large surfaces (maps, canvases, viewports) are never snapped to their center when an explicit point was given.
 */
export function findNodeByLabel(nodes: A11yNode[], label: string, x: number, y: number, nearby = 48, scale = 1): A11yNode | undefined {
  const target = normalizeLabel(label);
  if (target.length < 2) return undefined;
  const hasPoint = Number.isFinite(x) && Number.isFinite(y);
  const maxW = MAX_SNAP_WIDTH * scale;
  const maxH = MAX_SNAP_HEIGHT * scale;
  const candidates = nodes.filter(
    (n) =>
      INTERACTIVE.has(n.role) &&
      n.enabled !== false &&
      (!hasPoint || (n.bounds.width <= maxW && n.bounds.height <= maxH)),
  );
  const closest = (list: A11yNode[]) => [...list].sort((a, b) => distanceTo(a, x, y) - distanceTo(b, x, y))[0];

  const exact = candidates.filter((n) => normalizeLabel(n.name) === target);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return closest(exact);

  const partial = candidates.filter((n) => {
    const name = normalizeLabel(n.name);
    return name.length >= 3 && n.name.length <= 60 && (name.includes(target) || target.includes(name));
  });
  const best = closest(partial);
  return best && distanceTo(best, x, y) <= nearby ? best : undefined;
}

/** Converts a model coordinate into the driver's screen space. */
export function toScreenPoint(
  x: number,
  y: number,
  space: CoordSpace | undefined,
  g: ScreenGeometry | undefined,
): { x: number; y: number } {
  if (space === 'screen' || !g || g.screenWidth <= 0 || g.screenHeight <= 0) {
    return { x: Math.round(x), y: Math.round(y) };
  }
  const ox = g.originX ?? 0;
  const oy = g.originY ?? 0;
  // The model was told everything is in screenshot pixels, so a missing coordSpace means exactly that.
  const w = space === 'norm1000' ? 1000 : g.imageWidth;
  const h = space === 'norm1000' ? 1000 : g.imageHeight;
  if (w <= 0 || h <= 0) return { x: Math.round(x), y: Math.round(y) };
  return { x: ox + Math.round((x * g.screenWidth) / w), y: oy + Math.round((y * g.screenHeight) / h) };
}

/** Everything the OS driver and the overlay receive is in screen space after this. */
export function resolveTarget(action: ComputerAction, snapshot?: A11ySnapshot, geometry?: ScreenGeometry): ComputerAction {
  switch (action.type) {
    case 'click': {
      const byId = action.elementId ? snapshot?.nodes.find((n) => n.id === action.elementId) : undefined;
      if (byId) {
        return { ...action, ...center(byId), coordSpace: 'screen', label: action.label || byId.name };
      }
      const hasPoint = Number.isFinite(action.x) && Number.isFinite(action.y);
      const p = hasPoint ? toScreenPoint(action.x, action.y, action.coordSpace, geometry) : { x: NaN, y: NaN };
      const scale = geometry?.scaleFactor ?? 1;
      const byLabel = action.label
        ? findNodeByLabel(snapshot?.nodes ?? [], action.label, p.x, p.y, 48 * scale, scale)
        : undefined;
      if (byLabel) {
        return { ...action, ...center(byLabel), coordSpace: 'screen', elementId: byLabel.id };
      }
      if (!hasPoint || (action.elementId && action.x === 0 && action.y === 0)) {
        throw new Error(`No element "${action.elementId ?? action.label ?? ''}" on screen; pick an id from the current UI Nodes`);
      }
      return { ...action, ...p, coordSpace: 'screen' };
    }
    case 'highlight_element': {
      const node = snapshot?.nodes.find((n) => n.id === action.elementId);
      return node
        ? { type: 'annotate', bounds: node.bounds, coordSpace: 'screen', label: action.label || node.name, color: '#34d399' }
        : action;
    }
    case 'move':
    case 'scroll': {
      if (!Number.isFinite(action.x) || !Number.isFinite(action.y)) {
        const b = snapshot?.windowBounds;
        if (!b) return action;
        return { ...action, x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), coordSpace: 'screen' };
      }
      return { ...action, ...toScreenPoint(action.x, action.y, action.coordSpace, geometry), coordSpace: 'screen' };
    }
    case 'drag': {
      const from = toScreenPoint(action.fromX, action.fromY, action.coordSpace, geometry);
      const to = toScreenPoint(action.toX, action.toY, action.coordSpace, geometry);
      return { ...action, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, coordSpace: 'screen' };
    }
    case 'annotate': {
      const b = action.bounds;
      const p1 = toScreenPoint(b.x, b.y, action.coordSpace, geometry);
      const p2 = toScreenPoint(b.x + b.width, b.y + b.height, action.coordSpace, geometry);
      return {
        ...action,
        bounds: { x: p1.x, y: p1.y, width: Math.max(1, p2.x - p1.x), height: Math.max(1, p2.y - p1.y) },
        coordSpace: 'screen',
      };
    }
    default:
      return action;
  }
}

/** Screen space to the overlay window, which covers the captured display and is measured in DIPs. */
export function toOverlayPoint(x: number, y: number, g?: ScreenGeometry): { x: number; y: number } {
  const scale = g?.scaleFactor || 1;
  return { x: Math.round((x - (g?.originX ?? 0)) / scale), y: Math.round((y - (g?.originY ?? 0)) / scale) };
}
