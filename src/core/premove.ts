import type { Color, PieceType } from '../analysis/types.ts';

/** A chess.js `board()` array: rank 8 first, file a first. */
export type BoardArray = ({ square: string; type: string; color: string } | null)[][];

type Cell = { type: PieceType; color: Color } | null;

function grid(board: BoardArray): Cell[][] {
  // g[file][rank], both 0-based from a1.
  const g: Cell[][] = Array.from({ length: 8 }, () => Array<Cell>(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r]?.[f];
      if (p) g[f][7 - r] = { type: p.type as PieceType, color: p.color as Color };
    }
  }
  return g;
}

const sqName = (f: number, r: number) => String.fromCharCode(97 + f) + String(r + 1);
const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * Squares a piece could be premoved to while the opponent is still to move.
 *
 * Exactly one opponent move happens before the premove is played, and none of
 * the premover's own pieces move in between. So:
 * - a square holding one of the premover's own pieces stays occupied (by that
 *   piece, or by the enemy piece that captured it): sliders stop there, and it
 *   is a target only as a recapture;
 * - an enemy piece in the way may step aside, but only one of them can, so a
 *   slider sees through at most one enemy piece;
 * - pawns capture diagonally onto any square (something may land there) and
 *   push only into squares not held by their own side.
 *
 * Whether the premove is actually legal is checked again when it is played.
 *
 * @param castling the castling field of the FEN ("KQkq", "-", ...)
 */
export function premoveDests(board: BoardArray, from: string, castling = '-'): string[] {
  const g = grid(board);
  const f0 = from.charCodeAt(0) - 97;
  const r0 = from.charCodeAt(1) - 49;
  if (!onBoard(f0, r0)) return [];
  const piece = g[f0][r0];
  if (!piece) return [];
  const me = piece.color;
  const own = (f: number, r: number) => g[f][r]?.color === me;
  const enemy = (f: number, r: number) => !!g[f][r] && g[f][r]!.color !== me;
  const out = new Set<string>();

  const slide = (dirs: number[][]) => {
    for (const [df, dr] of dirs) {
      let enemies = 0;
      for (let f = f0 + df, r = r0 + dr; onBoard(f, r); f += df, r += dr) {
        out.add(sqName(f, r));
        if (own(f, r)) break;
        if (enemy(f, r) && ++enemies >= 2) break;
      }
    }
  };

  switch (piece.type) {
    case 'n':
      for (const [df, dr] of KNIGHT) if (onBoard(f0 + df, r0 + dr)) out.add(sqName(f0 + df, r0 + dr));
      break;
    case 'b':
      slide(BISHOP_DIRS);
      break;
    case 'r':
      slide(ROOK_DIRS);
      break;
    case 'q':
      slide(ROOK_DIRS);
      slide(BISHOP_DIRS);
      break;
    case 'k': {
      for (const [df, dr] of KING) if (onBoard(f0 + df, r0 + dr)) out.add(sqName(f0 + df, r0 + dr));
      const home = me === 'w' ? 0 : 7;
      if (f0 === 4 && r0 === home) {
        const rights = me === 'w' ? castling.replace(/[a-z]/g, '') : castling.replace(/[A-Z]/g, '').toUpperCase();
        const rookHome = (f: number) => g[f][home]?.type === 'r' && g[f][home]?.color === me;
        // The squares between king and rook must not hold own pieces; one enemy piece could still leave.
        const pathOk = (files: number[]) => files.every((f) => !own(f, home)) && files.filter((f) => enemy(f, home)).length <= 1;
        if (rights.includes('K') && rookHome(7) && pathOk([5, 6])) out.add(sqName(6, home));
        if (rights.includes('Q') && rookHome(0) && pathOk([1, 2, 3])) out.add(sqName(2, home));
      }
      break;
    }
    case 'p': {
      const dir = me === 'w' ? 1 : -1;
      const start = me === 'w' ? 1 : 6;
      const r1 = r0 + dir;
      if (onBoard(f0, r1) && !own(f0, r1)) {
        out.add(sqName(f0, r1));
        const r2 = r0 + 2 * dir;
        if (r0 === start && onBoard(f0, r2) && !own(f0, r2) && (enemy(f0, r1) ? 1 : 0) + (enemy(f0, r2) ? 1 : 0) <= 1) {
          out.add(sqName(f0, r2));
        }
      }
      for (const df of [-1, 1]) if (onBoard(f0 + df, r1)) out.add(sqName(f0 + df, r1));
      break;
    }
  }
  out.delete(from);
  return [...out];
}
