/** The rules of 2048, and working out the best move. A board is 16 numbers, row by row: 0 for empty, else 2, 4, 8... */
export type Way = 'up' | 'right' | 'down' | 'left';
export type Board = number[];

// Inside, a tile is its power of two and a row is four of those in 16 bits, so a whole row is one lookup.
const ROWS = 65536;
const toLeft = new Uint16Array(ROWS);
const toRight = new Uint16Array(ROWS);
const worth = new Float64Array(ROWS);
const mirror = (row: number) => ((row & 15) << 12) | ((row & 0xf0) << 4) | ((row >> 4) & 0xf0) | (row >> 12);

let ready = false;
function prepare(): void {
  if (ready) return;
  for (let row = 0; row < ROWS; row++) {
    const cells = [row >> 12, (row >> 8) & 15, (row >> 4) & 15, row & 15];
    const kept = cells.filter(Boolean);
    const out: number[] = [];
    for (let i = 0; i < kept.length; i++) {
      if (kept[i] === kept[i + 1] && kept[i] < 15) out.push(kept[i++] + 1);
      else out.push(kept[i]);
    }
    toLeft[row] = ((out[0] ?? 0) << 12) | ((out[1] ?? 0) << 8) | ((out[2] ?? 0) << 4) | (out[3] ?? 0);

    // Room and pairs are good; large tiles between small ones are bad.
    let sum = 0;
    let pairs = 0;
    let falls = 0;
    let rises = 0;
    for (let i = 0; i < 4; i++) {
      sum += cells[i] ** 3.5;
      if (i === 3) break;
      if (cells[i] && cells[i] === cells[i + 1]) pairs++;
      const step = cells[i] ** 4 - cells[i + 1] ** 4;
      if (step > 0) falls += step;
      else rises -= step;
    }
    worth[row] = 200_000 + 270 * (4 - kept.length) + 700 * pairs - 47 * Math.min(falls, rises) - 11 * sum;
  }
  for (let row = 0; row < ROWS; row++) toRight[row] = mirror(toLeft[mirror(row)]);
  ready = true;
}

type Rows = [number, number, number, number];
const pack = (b: Board): Rows =>
  [0, 4, 8, 12].map((r) => [0, 1, 2, 3].reduce((row, c) => (row << 4) | (b[r + c] ? Math.round(Math.log2(b[r + c])) : 0), 0)) as Rows;
const unpack = (rows: Rows): Board => rows.flatMap((row) => [row >> 12, (row >> 8) & 15, (row >> 4) & 15, row & 15]).map((p) => (p ? 2 ** p : 0));
const turn = ([a, b, c, d]: Rows): Rows => [
  (a & 0xf000) | ((b & 0xf000) >> 4) | ((c & 0xf000) >> 8) | (d >> 12),
  ((a & 0xf00) << 4) | (b & 0xf00) | ((c & 0xf00) >> 4) | ((d & 0xf00) >> 8),
  ((a & 0xf0) << 8) | ((b & 0xf0) << 4) | (c & 0xf0) | ((d & 0xf0) >> 4),
  ((a & 15) << 12) | ((b & 15) << 8) | ((c & 15) << 4) | (d & 15),
];
const same = (p: Rows, q: Rows) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2] && p[3] === q[3];

function move(rows: Rows, way: Way): Rows | undefined {
  const upright = way === 'up' || way === 'down';
  const from = upright ? turn(rows) : rows;
  const table = way === 'left' || way === 'up' ? toLeft : toRight;
  const to: Rows = [table[from[0]], table[from[1]], table[from[2]], table[from[3]]];
  return same(from, to) ? undefined : upright ? turn(to) : to;
}

/** The board after a move, before the new tile appears. Nothing when that move is not possible. */
export function slide(board: Board, way: Way): Board | undefined {
  prepare();
  const moved = move(pack(board), way);
  return moved && unpack(moved);
}

const WAYS: Way[] = ['down', 'left', 'right', 'up'];

function judge(rows: Rows): number {
  const t = turn(rows);
  let s = 0;
  for (let i = 0; i < 4; i++) s += worth[rows[i]] + worth[t[i]];
  return s;
}

function best(rows: Rows, depth: number, chance: number, seen: Map<string, number>): number {
  let top = 0;
  for (const way of WAYS) {
    const next = move(rows, way);
    if (next) top = Math.max(top, average(next, depth, chance, seen));
  }
  return top;
}

/** The new tile is the game's move: a 2 nine times out of ten, on any empty place. */
function average(rows: Rows, depth: number, chance: number, seen: Map<string, number>): number {
  if (depth === 0 || chance < 0.0005) return judge(rows);
  const key = `${depth}:${rows[0]},${rows[1]},${rows[2]},${rows[3]}`;
  const known = seen.get(key);
  if (known !== undefined) return known;
  let empty = 0;
  for (const row of rows) for (let s = 0; s < 16; s += 4) if (!((row >> s) & 15)) empty++;
  let sum = 0;
  for (let r = 0; r < 4; r++) {
    for (let s = 0; s < 16; s += 4) {
      if ((rows[r] >> s) & 15) continue;
      const next = [...rows] as Rows;
      next[r] = rows[r] | (1 << s);
      sum += 0.9 * best(next, depth - 1, (chance * 0.9) / empty, seen);
      next[r] = rows[r] | (2 << s);
      sum += 0.1 * best(next, depth - 1, (chance * 0.1) / empty, seen);
    }
  }
  const mean = sum / empty;
  seen.set(key, mean);
  return mean;
}

/** The best move, or nothing when the game is over. */
export function choose(board: Board): Way | undefined {
  prepare();
  const rows = pack(board);
  // A full board needs more care, and has fewer places to look at.
  const depth = board.filter((v) => v === 0).length <= 4 ? 3 : 2;
  const seen = new Map<string, number>();
  let top = -Infinity;
  let pick: Way | undefined;
  for (const way of WAYS) {
    const next = move(rows, way);
    if (!next) continue;
    const s = average(next, depth, 1, seen);
    if (s > top) [top, pick] = [s, way];
  }
  return pick;
}
