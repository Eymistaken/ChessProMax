/**
 * Board helpers for the ChatGPT opponent: positions as plain square maps, so
 * moves that break the rules (teleports, pieces from nowhere, captures of
 * one's own pieces) can be built and then written back as a FEN that
 * chess.js and Stockfish still accept.
 */

import { Chess, validateFen, type Square } from 'chess.js';
import type { Color, PieceType } from '../analysis/types.ts';

export interface Piece {
  type: PieceType;
  color: Color;
}

export type BoardMap = Map<string, Piece>;

export interface Position {
  board: BoardMap;
  turn: Color;
  castling: string;
  ep: string;
  half: number;
  full: number;
}

export const FILES = 'abcdefgh';

export const SQUARES: string[] = (() => {
  const out: string[] = [];
  for (let r = 8; r >= 1; r--) for (const f of FILES) out.push(f + r);
  return out;
})();

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function fileOf(sq: string): number {
  return sq.charCodeAt(0) - 97;
}

export function rankOf(sq: string): number {
  return sq.charCodeAt(1) - 49;
}

export function sqAt(file: number, rank: number): string | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return FILES[file] + (rank + 1);
}

export function parseFen(fen: string): Position {
  const [placement = '', turn = 'w', castling = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
  const board: BoardMap = new Map();
  let rank = 7;
  let file = 0;
  for (const ch of placement) {
    if (ch === '/') {
      rank--;
      file = 0;
      continue;
    }
    if (ch >= '1' && ch <= '8') {
      file += ch.charCodeAt(0) - 48;
      continue;
    }
    const sq = sqAt(file, rank);
    if (sq) board.set(sq, { type: ch.toLowerCase() as PieceType, color: ch === ch.toUpperCase() ? 'w' : 'b' });
    file++;
  }
  return { board, turn: turn === 'b' ? 'b' : 'w', castling, ep, half: Number(half) || 0, full: Math.max(1, Number(full) || 1) };
}

export function placementOf(board: BoardMap): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = board.get(FILES[f] + (r + 1));
      if (!p) {
        empty++;
        continue;
      }
      if (empty) row += String(empty);
      empty = 0;
      row += p.color === 'w' ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return rows.join('/');
}

/** Castling rights that still have their king and rook on the home squares. */
export function normalizeCastling(board: BoardMap, castling: string): string {
  const has = (sq: string, type: PieceType, color: Color) => {
    const p = board.get(sq);
    return !!p && p.type === type && p.color === color;
  };
  let out = '';
  if (castling.includes('K') && has('e1', 'k', 'w') && has('h1', 'r', 'w')) out += 'K';
  if (castling.includes('Q') && has('e1', 'k', 'w') && has('a1', 'r', 'w')) out += 'Q';
  if (castling.includes('k') && has('e8', 'k', 'b') && has('h8', 'r', 'b')) out += 'k';
  if (castling.includes('q') && has('e8', 'k', 'b') && has('a8', 'r', 'b')) out += 'q';
  return out || '-';
}

/**
 * Writes a position back as a FEN chess.js accepts: castling rights trimmed to
 * what the board still allows and no en passant square (after a move that
 * broke the rules there is no double step to capture).
 */
export function buildFen(p: Position): string {
  return `${placementOf(p.board)} ${p.turn} ${normalizeCastling(p.board, p.castling)} ${p.ep || '-'} ${Math.max(0, p.half)} ${Math.max(1, p.full)}`;
}

export function cloneBoard(board: BoardMap): BoardMap {
  const out: BoardMap = new Map();
  for (const [sq, p] of board) out.set(sq, { ...p });
  return out;
}

export function kingSquare(board: BoardMap, color: Color): string | null {
  for (const [sq, p] of board) if (p.type === 'k' && p.color === color) return sq;
  return null;
}

/** chess.js on a board that may not be a legal game position (no validation). */
export function looseChess(board: BoardMap, turn: Color): Chess {
  const c = new Chess();
  c.load(`${placementOf(board)} ${turn} - - 0 1`, { skipValidation: true });
  return c;
}

export function isAttacked(board: BoardMap, sq: string, by: Color): boolean {
  try {
    return looseChess(board, by).isAttacked(sq as Square, by);
  } catch {
    return false;
  }
}

/** Squares of `by`'s pieces that attack `sq`. */
export function attackersOf(board: BoardMap, sq: string, by: Color): string[] {
  try {
    return looseChess(board, by).attackers(sq as Square, by);
  } catch {
    return [];
  }
}

export function kingAttacked(board: BoardMap, color: Color): boolean {
  const k = kingSquare(board, color);
  return !!k && isAttacked(board, k, other(color));
}

/** A FEN chess.js loads without complaint (one king each, no pawns on the edge ranks...). */
export function fenOk(fen: string): boolean {
  return validateFen(fen).ok;
}

/** Pawns that reached (or were dropped on) an edge rank become queens. */
export function fixEdgePawns(board: BoardMap): PieceType[] {
  const fixed: PieceType[] = [];
  for (const [sq, p] of board) {
    const r = rankOf(sq);
    if (p.type === 'p' && (r === 0 || r === 7)) {
      board.set(sq, { type: 'q', color: p.color });
      fixed.push('q');
    }
  }
  return fixed;
}

export function material(board: BoardMap): Record<Color, number> {
  const m = { w: 0, b: 0 };
  for (const p of board.values()) m[p.color] += VALUE[p.type];
  return m;
}

export function countPieces(board: BoardMap, color: Color): number {
  let n = 0;
  for (const p of board.values()) if (p.color === color) n++;
  return n;
}

/** Whether `type` could go from `from` to `to` on an empty board (pawns: either direction for `color`). */
export function geometryOk(type: PieceType, color: Color, from: string, to: string, capture: boolean): boolean {
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  if (adf === 0 && adr === 0) return false;
  switch (type) {
    case 'n':
      return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
    case 'b':
      return adf === adr;
    case 'r':
      return adf === 0 || adr === 0;
    case 'q':
      return adf === adr || adf === 0 || adr === 0;
    case 'k':
      return adf <= 1 && adr <= 1;
    case 'p': {
      const dir = color === 'w' ? 1 : -1;
      if (capture) return adf === 1 && dr === dir;
      const home = color === 'w' ? 1 : 6;
      return adf === 0 && (dr === dir || (dr === 2 * dir && rankOf(from) === home));
    }
  }
}

/** Squares strictly between two squares on a line (empty for knights and non-lines). */
export function between(from: string, to: string): string[] {
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  if (!(df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr))) return [];
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  const out: string[] = [];
  let f = fileOf(from) + sf;
  let r = rankOf(from) + sr;
  while (f !== fileOf(to) || r !== rankOf(to)) {
    const s = sqAt(f, r);
    if (!s) break;
    out.push(s);
    f += sf;
    r += sr;
  }
  return out;
}

/** Occupied squares a move from `from` to `to` passes over. */
export function blockersOn(board: BoardMap, from: string, to: string): string[] {
  return between(from, to).filter((s) => board.has(s));
}

export const LETTER: Record<PieceType, string> = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };

/** Notation the way a confident language model would write the move. */
export function pseudoSan(type: PieceType, from: string, to: string, capture: boolean): string {
  if (type === 'p') return capture ? `${from[0]}x${to}` : to;
  return `${LETTER[type]}${capture ? 'x' : ''}${to}`;
}
