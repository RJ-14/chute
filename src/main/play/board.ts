/** Finding a board of four by four in a picture, and telling its tiles apart by how they look. */

/** Four bytes for each pixel, rows from the top. */
export interface Picture {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a cell looks like: the average colours of 8 by 8 blocks. */
export type Look = Float32Array;

/** Colours this close belong to one surface, also after the picture was compressed. */
const SAME_SURFACE = 9;
const SHADED_SURFACE = 15;
const SMALLEST = 110;
const BLOCKS = 8;

/** The places of the cells between the bars, or nothing when this is not a board. `share` is how much of each line has the colour of the bars. */
function cellsAlong(share: Float32Array): Array<[from: number, to: number]> | undefined {
  const n = share.length;
  const bars: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (share[i] < 0.55) continue;
    const last = bars.at(-1);
    // One stained line does not make two bars.
    if (last && i - last[1] <= 1 + n * 0.006) last[1] = i;
    else bars.push([i, i]);
  }
  const middle = [1, 2, 3].map((k) => bars.find(([a, b]) => Math.abs((a + b) / 2 / (n - 1) - k / 4) < 0.03));
  if (middle.some((b) => !b)) return undefined;
  const [a, b, c] = middle as Array<[number, number]>;
  const first = bars.find(([from]) => from < n * 0.03);
  const last = bars.find(([, to]) => to > n * 0.97);
  // No bar anywhere else: a table or a calendar has more of them.
  if (bars.length !== 3 + (first ? 1 : 0) + (last ? 1 : 0)) return undefined;
  const edges: Array<[number, number]> = [[(first?.[1] ?? -1) + 1, a[0] - 1], [a[1] + 1, b[0] - 1], [b[1] + 1, c[0] - 1], [c[1] + 1, (last?.[0] ?? n) - 1]];
  const sizes = edges.map(([from, to]) => to - from + 1);
  return Math.min(...sizes) > n * 0.12 && Math.max(...sizes) - Math.min(...sizes) <= Math.max(3, n * 0.03) ? edges : undefined;
}

/** The 16 cells of the largest board in the picture, row by row. */
export function findBoard({ pixels, width, height }: Picture, within?: Box): Box[] | undefined {
  const step = width > 1200 ? 2 : 1;
  const left = Math.max(0, Math.floor(within?.x ?? 0));
  const top = Math.max(0, Math.floor(within?.y ?? 0));
  const w = Math.floor((Math.min(width, Math.ceil(within ? within.x + within.width : width)) - left) / step);
  const h = Math.floor((Math.min(height, Math.ceil(within ? within.y + within.height : height)) - top) / step);
  if (w < 8 || h < 8) return undefined;
  const at = (i: number) => ((top + Math.floor(i / w) * step) * width + left + (i % w) * step) * 4;
  const part = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  let found: { side: number; cells: Box[] } | undefined;

  for (let seed = 0, id = 1; seed < part.length; seed++) {
    if (part[seed]) continue;
    const s = at(seed);
    const [r, g, b] = [pixels[s], pixels[s + 1], pixels[s + 2]];
    const near = (i: number, most: number) => {
      const p = at(i);
      return Math.abs(pixels[p] - r) <= most && Math.abs(pixels[p + 1] - g) <= most && Math.abs(pixels[p + 2] - b) <= most;
    };
    // The blurred edge of a surface does not have its colour: start on a flat piece.
    if (seed % w > w - 3 || seed + 2 * w >= part.length || !near(seed + 2, 3) || !near(seed + 2 * w, 3) || !near(seed + 2 * w + 2, 3)) continue;
    let [head, tail, x0, x1, y0, y1, red, green, blue] = [0, 0, w, 0, h, 0, 0, 0, 0];
    queue[tail++] = seed;
    part[seed] = id;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const p = at(i);
      red += pixels[p];
      green += pixels[p + 1];
      blue += pixels[p + 2];
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0 || part[j] || !near(j, SAME_SURFACE)) continue;
        part[j] = id;
        queue[tail++] = j;
      }
    }
    const [bw, bh] = [x1 - x0 + 1, y1 - y0 + 1];
    id++;
    if (Math.min(bw, bh) * step < SMALLEST || Math.abs(bw - bh) > bw * 0.06 || tail > bw * bh * 0.75 || (found && bw <= found.side)) continue;
    // The bars can have a slight shadow, so the surface may be only a part of them: look for its colour in the whole square.
    const side = Math.max(bw, bh);
    const mean = [red / tail, green / tail, blue / tail];
    for (const [ox, oy] of [[x0, y0], [x1 - side + 1, y1 - side + 1]]) {
      if (ox < 0 || oy < 0 || ox + side > w || oy + side > h) continue;
      for (const most of [SAME_SURFACE, SHADED_SURFACE]) {
        const across = new Float32Array(side);
        const down = new Float32Array(side);
        for (let y = 0; y < side; y++) {
          for (let x = 0; x < side; x++) {
            const p = at((oy + y) * w + ox + x);
            if (Math.abs(pixels[p] - mean[0]) > most || Math.abs(pixels[p + 1] - mean[1]) > most || Math.abs(pixels[p + 2] - mean[2]) > most) continue;
            across[x] += 1 / side;
            down[y] += 1 / side;
          }
        }
        const columns = cellsAlong(across);
        const rows = columns && cellsAlong(down);
        if (!columns || !rows || (found && side <= found.side)) continue;
        found = {
          side,
          cells: rows.flatMap(([ya, yb]) =>
            columns.map(([xa, xb]) => ({ x: left + (ox + xa) * step, y: top + (oy + ya) * step, width: (xb - xa + 1) * step, height: (yb - ya + 1) * step })),
          ),
        };
      }
    }
  }
  return found?.cells;
}

export function lookOf({ pixels, width }: Picture, cell: Box): Look {
  const look = new Float32Array(BLOCKS * BLOCKS * 3);
  // Rounded corners and the edge say nothing.
  const x0 = cell.x + cell.width * 0.12;
  const y0 = cell.y + cell.height * 0.12;
  const bw = (cell.width * 0.76) / BLOCKS;
  const bh = (cell.height * 0.76) / BLOCKS;
  for (let by = 0; by < BLOCKS; by++) {
    for (let bx = 0; bx < BLOCKS; bx++) {
      let [r, g, b, n] = [0, 0, 0, 0];
      const xa = Math.floor(x0 + bx * bw);
      const ya = Math.floor(y0 + by * bh);
      const xb = Math.max(xa + 1, Math.floor(x0 + (bx + 1) * bw));
      const yb = Math.max(ya + 1, Math.floor(y0 + (by + 1) * bh));
      for (let y = ya; y < yb; y++) {
        for (let x = xa; x < xb; x++) {
          const p = (y * width + x) * 4;
          r += pixels[p];
          g += pixels[p + 1];
          b += pixels[p + 2];
          n++;
        }
      }
      const i = (by * BLOCKS + bx) * 3;
      look[i] = r / n;
      look[i + 1] = g / n;
      look[i + 2] = b / n;
    }
  }
  return look;
}

/** How different two cells look, on average for each colour of each block. */
export function apart(a: Look, b: Look): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}
