import { apart, Box, findBoard, Look, lookOf, Picture } from './board';
import { Board, choose, slide, Way } from './game2048';

export interface Table {
  /** A new picture with the board on it, and the part of it the game's window takes. */
  look(): Promise<{ picture: Picture; window?: Box } | undefined>;
  press(way: Way): Promise<void>;
  /** Why to stop now, if there is a reason: the user stopped it, or another window came to the front. */
  stop(): string | undefined | Promise<string | undefined>;
  moved?(moves: number, best: number): void;
}

export interface Played {
  /** 'goal': the tile is there. 'over': no moves left. 'stopped': `why` says what happened. */
  end: 'goal' | 'over' | 'stopped';
  moves: number;
  best: number;
  why?: string;
}

/** Two looks at the same tile differ less than this; a 2 and a 4 differ more. */
const ALIKE = 4;
/** Longest wait for the tiles to come to rest after a key. */
const REST_MS = 1500;
const PRESSES = 3;

const isTile = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && (v === 0 || (v >= 2 && v <= 32768 && Math.log2(v) % 1 === 0));

/** The board as the model read it, or nothing when it is not one. */
export function readBoard(raw: unknown): Board | undefined {
  const cells = Array.isArray(raw) ? raw.flat().map((v) => (v === null || v === '' ? 0 : Number(v))) : [];
  return cells.length === 16 && cells.every(isTile) && cells.some(Boolean) ? cells : undefined;
}

export const readGoal = (raw: unknown): number => (isTile(Number(raw)) && Number(raw) >= 8 ? Number(raw) : 2048);

/** Knows each tile by its look. A new kind of tile only comes from joining two others, so its number is known before it is seen. */
class Tiles {
  private readonly known = new Map<number, Look>();

  /** Undefined for a tile that was never seen, or one that is still moving. */
  value(look: Look): number | undefined {
    let near: number | undefined;
    let least = ALIKE;
    for (const [value, l] of this.known) {
      const d = apart(look, l);
      if (d < least) [least, near] = [d, value];
    }
    return near;
  }
  has(value: number): boolean {
    return this.known.has(value);
  }
  learn(value: number, look: Look): void {
    this.known.set(value, look);
  }
}

/** Where the new tile appeared and what it is; undefined when the picture is not `after` with one new tile. */
function matches(after: Board, looks: Look[], tiles: Tiles): { board: Board; learned: Array<[number, Look]> } | undefined {
  const board = [...after];
  const learned: Array<[number, Look]> = [];
  let fresh = 0;
  for (let i = 0; i < 16; i++) {
    const seen = tiles.value(looks[i]);
    if (after[i]) {
      if (seen === after[i]) continue;
      if (seen !== undefined || tiles.has(after[i])) return undefined;
      learned.push([after[i], looks[i]]);
    } else if (seen !== 0) {
      if (++fresh > 1) return undefined;
      if (seen === undefined) {
        // Not seen before: if one of the two is known, it is the other.
        if (tiles.has(2) && tiles.has(4)) return undefined;
        board[i] = tiles.has(2) ? 4 : 2;
        learned.push([board[i], looks[i]]);
      } else if (seen === 2 || seen === 4) board[i] = seen;
      else return undefined;
    }
  }
  return fresh === 1 ? { board, learned } : undefined;
}

/**
 * Plays by itself, without asking a model for each move: it works out the best move, presses the key, and checks in a
 * picture that exactly that happened. Whatever it does not expect ends the game here, and the model looks again.
 */
export async function play2048(start: Board, table: Table, goal = 2048): Promise<Played> {
  let board = start;
  let moves = 0;
  const target = Math.max(goal, Math.max(...start) >= goal ? Math.max(...start) * 2 : 0);
  const ended = (end: Played['end'], why?: string): Played => ({ end, moves, best: Math.max(...board), why });

  const first = await table.look();
  if (!first) return ended('stopped', 'Chute could not take a picture of the screen.');
  let cells = findBoard(first.picture, first.window);
  if (!cells) return ended('stopped', 'There is no board of four by four in plain view. Close what lies over it, or play with the arrow keys.');
  const tiles = new Tiles();
  const looks = cells.map((c) => lookOf(first.picture, c));
  for (const [i, look] of looks.entries()) {
    const twin = looks.findIndex((l, j) => j < i && apart(l, look) < ALIKE);
    const same = board.indexOf(board[i]);
    if ((twin >= 0 && board[twin] !== board[i]) || (same < i && apart(looks[same], look) >= ALIKE)) {
      return ended('stopped', `The numbers do not fit the picture: row ${(i >> 2) + 1}, column ${(i % 4) + 1} is not ${board[i] || 'empty'}, or a tile like it is not. Read the board again.`);
    }
    if (same === i) tiles.learn(board[i], look);
  }

  for (;;) {
    if (Math.max(...board) >= target) return ended('goal');
    const way = choose(board);
    if (!way) return ended('over');
    const after = slide(board, way)!;
    let next: Board | undefined;

    for (let press = 0; press < PRESSES && !next; press++) {
      const why = await table.stop();
      if (why) return ended('stopped', why);
      await table.press(way);
      const until = performance.now() + REST_MS;
      let before: Look[] | undefined;
      let unmoved = false;
      while (!next && performance.now() < until) {
        const shot = await table.look();
        if (!shot) continue;
        const now = cells.map((c) => lookOf(shot.picture, c));
        const seen = matches(after, now, tiles);
        // A tile that is new to Chute is only learned once it lies still.
        const still = before && now.every((l, i) => apart(l, before![i]) < 1);
        if (seen && (seen.learned.length === 0 || still)) {
          for (const [value, look] of seen.learned) tiles.learn(value, look);
          next = seen.board;
        }
        unmoved = !next && now.every((l, i) => tiles.value(l) === board[i]);
        // The key had no effect, and more waiting will not change that.
        if (unmoved && performance.now() > until - REST_MS / 2) break;
        before = now;
      }
      if (next || unmoved) continue;

      // Something else happened: the user moved too, or the page scrolled.
      const shot = await table.look();
      const again = shot && findBoard(shot.picture, shot.window);
      if (!again) return ended('stopped', 'The board is no longer in plain view. Something may lie over it.');
      const read = again.map((c) => tiles.value(lookOf(shot.picture, c)));
      if (read.some((v) => v === undefined)) return ended('stopped', 'The board looks different than expected. Look at it and read it again.');
      cells = again;
      next = read as Board;
      moves--;
    }
    if (!next) return ended('stopped', 'The arrow keys do nothing. The game may need a click first, or a message lies over it.');
    board = next;
    moves++;
    table.moved?.(moves, Math.max(...board));
  }
}
