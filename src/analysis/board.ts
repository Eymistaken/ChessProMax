/**
 * Minimal, allocation-light board model used by the motif detector.
 *
 * chess.js is the source of truth for legality (it validates the played move,
 * produces SAN and game-end states); this module only answers the geometric
 * questions motif detection needs, fast: "who attacks this square", "what does
 * this piece attack", "is this piece pinned", and static exchange evaluation.
 *
 * Squares are indices 0..63 with a1 = 0, b1 = 1, ..., h8 = 63
 * (index = rank * 8 + file). Pieces are small integers: 1..6 = pawn, knight,
 * bishop, rook, queen, king for White, the same values negated for Black,
 * 0 for empty.
 */

import type { Color, PieceType, Square } from './types.ts';

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

/** Material value in pawns by absolute piece code (king is huge for SEE ordering). */
export const VALUE = [0, 1, 3, 3, 5, 9, 100] as const;

/** Side sign: +1 White, -1 Black. */
export type Side = 1 | -1;

export interface Board {
  sq: Int8Array;
  turn: Color;
  /** En passant target square index, or -1. */
  ep: number;
  castling: string;
  halfmove: number;
  fullmove: number;
}

const PIECE_CODE: Record<string, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const CODE_TYPE: PieceType[] = ['p', 'p', 'n', 'b', 'r', 'q', 'k'];

export function sideOf(color: Color): Side {
  return color === 'w' ? 1 : -1;
}
export function colorOf(side: Side): Color {
  return side === 1 ? 'w' : 'b';
}
export function typeOfCode(code: number): PieceType {
  return CODE_TYPE[Math.abs(code)];
}
export function codeOfType(t: PieceType): number {
  return PIECE_CODE[t];
}
export function valueOfType(t: PieceType | undefined): number {
  return t ? (t === 'k' ? 0 : VALUE[PIECE_CODE[t]]) : 0;
}

const FILES = 'abcdefgh';
export const SQUARE_NAMES: Square[] = Array.from({ length: 64 }, (_, i) => FILES[i & 7] + String((i >> 3) + 1));

export function sqName(i: number): Square {
  return SQUARE_NAMES[i];
}
export function sqIndex(name: string): number {
  const f = name.charCodeAt(0) - 97;
  const r = name.charCodeAt(1) - 49;
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return r * 8 + f;
}
export const fileOf = (i: number): number => i & 7;
export const rankOf = (i: number): number => i >> 3;

export function parseFen(fen: string): Board {
  const parts = fen.trim().split(/\s+/);
  const sq = new Int8Array(64);
  const rows = parts[0].split('/');
  for (let r = 0; r < 8; r++) {
    const row = rows[r] ?? '';
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        f += ch.charCodeAt(0) - 48;
      } else {
        const lower = ch.toLowerCase();
        const code = PIECE_CODE[lower] ?? 0;
        if (f < 8) sq[(7 - r) * 8 + f] = ch === lower ? -code : code;
        f++;
      }
    }
  }
  return {
    sq,
    turn: parts[1] === 'b' ? 'b' : 'w',
    ep: parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : -1,
    castling: parts[2] ?? '-',
    halfmove: Number(parts[4] ?? 0) || 0,
    fullmove: Number(parts[5] ?? 1) || 1,
  };
}

// ---------------------------------------------------------------------------
// Precomputed geometry
// ---------------------------------------------------------------------------

/** Direction deltas: 0..3 orthogonal, 4..7 diagonal. */
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];
const KNIGHT_D: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];

/** RAYS[sq][dir] = squares walked from sq (exclusive) in direction dir. */
export const RAYS: number[][][] = [];
export const KNIGHT_TARGETS: number[][] = [];
export const KING_TARGETS: number[][] = [];
for (let s = 0; s < 64; s++) {
  const f = s & 7;
  const r = s >> 3;
  const rays: number[][] = [];
  for (const [df, dr] of DIRS) {
    const ray: number[] = [];
    let ff = f + df;
    let rr = r + dr;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
      ray.push(rr * 8 + ff);
      ff += df;
      rr += dr;
    }
    rays.push(ray);
  }
  RAYS.push(rays);
  const kn: number[] = [];
  for (const [df, dr] of KNIGHT_D) {
    const ff = f + df;
    const rr = r + dr;
    if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) kn.push(rr * 8 + ff);
  }
  KNIGHT_TARGETS.push(kn);
  const kg: number[] = [];
  for (let d = 0; d < 8; d++) {
    const ff = f + DIRS[d][0];
    const rr = r + DIRS[d][1];
    if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) kg.push(rr * 8 + ff);
  }
  KING_TARGETS.push(kg);
}

/** True if a piece with this absolute code slides along direction index d. */
export function slidesAlong(absCode: number, d: number): boolean {
  if (absCode === QUEEN) return true;
  if (absCode === ROOK) return d < 4;
  if (absCode === BISHOP) return d >= 4;
  return false;
}

/** Direction index from a to b if they share a line (rank, file or diagonal), else -1. */
export function directionBetween(a: number, b: number): number {
  if (a === b) return -1;
  const df = (b & 7) - (a & 7);
  const dr = (b >> 3) - (a >> 3);
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  if (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr)) return -1;
  for (let d = 0; d < 8; d++) if (DIRS[d][0] === sf && DIRS[d][1] === sr) return d;
  return -1;
}

/** Squares strictly between a and b on a shared line (empty if not aligned). */
export function between(a: number, b: number): number[] {
  const d = directionBetween(a, b);
  if (d < 0) return [];
  const out: number[] = [];
  for (const s of RAYS[a][d]) {
    if (s === b) break;
    out.push(s);
  }
  return out;
}

export function findKing(sq: Int8Array, side: Side): number {
  const code = KING * side;
  for (let i = 0; i < 64; i++) if (sq[i] === code) return i;
  return -1;
}

// ---------------------------------------------------------------------------
// Attacks
// ---------------------------------------------------------------------------

/** Squares of pieces of `side` that attack square `s` (pseudo-legal, x-rays not included). */
export function attackersOf(sq: Int8Array, s: number, side: Side): number[] {
  const out: number[] = [];
  const f = s & 7;
  const r = s >> 3;
  // Pawns: a White pawn on (f±1, r-1) attacks (f, r); a Black pawn on (f±1, r+1).
  const pr = r - side;
  if (pr >= 0 && pr < 8) {
    if (f > 0 && sq[pr * 8 + f - 1] === PAWN * side) out.push(pr * 8 + f - 1);
    if (f < 7 && sq[pr * 8 + f + 1] === PAWN * side) out.push(pr * 8 + f + 1);
  }
  for (const t of KNIGHT_TARGETS[s]) if (sq[t] === KNIGHT * side) out.push(t);
  for (let d = 0; d < 8; d++) {
    for (const t of RAYS[s][d]) {
      const p = sq[t];
      if (p === 0) continue;
      if (Math.sign(p) === side && slidesAlong(Math.abs(p), d)) out.push(t);
      break;
    }
  }
  for (const t of KING_TARGETS[s]) if (sq[t] === KING * side) out.push(t);
  return out;
}

export function isAttacked(sq: Int8Array, s: number, side: Side): boolean {
  return attackersOf(sq, s, side).length > 0;
}

/** Squares attacked by the piece standing on `s`. */
export function attacksFrom(sq: Int8Array, s: number): number[] {
  const p = sq[s];
  if (p === 0) return [];
  const a = Math.abs(p);
  const side = Math.sign(p);
  const out: number[] = [];
  if (a === PAWN) {
    const f = s & 7;
    const r = (s >> 3) + side;
    if (r >= 0 && r < 8) {
      if (f > 0) out.push(r * 8 + f - 1);
      if (f < 7) out.push(r * 8 + f + 1);
    }
  } else if (a === KNIGHT) {
    out.push(...KNIGHT_TARGETS[s]);
  } else if (a === KING) {
    out.push(...KING_TARGETS[s]);
  } else {
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(a, d)) continue;
      for (const t of RAYS[s][d]) {
        out.push(t);
        if (sq[t] !== 0) break;
      }
    }
  }
  return out;
}

/**
 * If the piece on `s` is absolutely pinned to its own king, returns the
 * direction index of the pin line (king -> piece); otherwise -1.
 */
export function pinDirection(sq: Int8Array, s: number): number {
  const p = sq[s];
  if (p === 0 || Math.abs(p) === KING) return -1;
  const side = Math.sign(p) as Side;
  const k = findKing(sq, side);
  if (k < 0) return -1;
  const d = directionBetween(k, s);
  if (d < 0) return -1;
  let passed = false;
  for (const t of RAYS[k][d]) {
    if (t === s) {
      passed = true;
      continue;
    }
    const q = sq[t];
    if (q === 0) continue;
    if (!passed) return -1; // something between king and piece
    if (Math.sign(q) !== side && slidesAlong(Math.abs(q), d)) return d;
    return -1;
  }
  return -1;
}

/** True if moving the piece on `from` to `to` keeps it on its pin line (or it is not pinned). */
export function pinAllows(sq: Int8Array, from: number, to: number): boolean {
  const d = pinDirection(sq, from);
  if (d < 0) return true;
  const k = findKing(sq, Math.sign(sq[from]) as Side);
  const d2 = directionBetween(k, to);
  return d2 === d;
}

// ---------------------------------------------------------------------------
// Static exchange evaluation
// ---------------------------------------------------------------------------

/**
 * Least valuable piece of `side` that can legally-ish capture on `to`:
 * absolutely pinned pieces may only capture along their pin line, and the
 * king may only capture when the square is not defended afterwards.
 */
function leastValuableAttacker(sq: Int8Array, to: number, side: Side): number {
  const atk = attackersOf(sq, to, side);
  let best = -1;
  let bestVal = 1000;
  for (const a of atk) {
    const code = Math.abs(sq[a]);
    const v = code === KING ? 99 : VALUE[code];
    if (v >= bestVal) continue;
    if (code === KING) {
      // The king may capture only if `to` is not attacked by the other side
      // once the king has left its square.
      const saved = sq[a];
      sq[a] = 0;
      const defended = attackersOf(sq, to, (-side) as Side).length > 0;
      sq[a] = saved;
      if (defended) continue;
    } else if (!pinAllows(sq, a, to)) {
      continue;
    }
    best = a;
    bestVal = v;
  }
  return best;
}

export interface SeeOptions {
  /** Promotion piece code (absolute) when the first capture is a promotion. */
  promotion?: number;
  /** Square of a pawn captured en passant (the target square is empty). */
  epCaptured?: number;
}

/**
 * Static exchange evaluation of the capture (or quiet move) from -> to by the
 * piece on `from`: the material balance, in pawns, for the side making the
 * first move after both sides recapture optimally on `to` (each side may stop).
 * X-ray attackers behind captured pieces join in automatically; pinned pieces
 * and illegal king captures are excluded. A quiet move to a square returns
 * 0 if safe and -value if the piece simply gets taken.
 *
 * The board is not modified.
 */
export function see(board: Int8Array, from: number, to: number, opts: SeeOptions = {}): number {
  const sq = board.slice();
  const mover = sq[from];
  if (mover === 0) return 0;
  let side = Math.sign(mover) as Side;
  const gain: number[] = [];
  let capturedVal = sq[to] !== 0 ? VALUE[Math.abs(sq[to])] : 0;
  if (opts.epCaptured !== undefined && opts.epCaptured >= 0) {
    capturedVal = 1;
    sq[opts.epCaptured] = 0;
  }
  let attackerVal = VALUE[Math.abs(mover)];
  let pieceCode = mover;
  if (opts.promotion) {
    capturedVal += VALUE[opts.promotion] - 1;
    attackerVal = VALUE[opts.promotion];
    pieceCode = opts.promotion * side;
  }
  gain[0] = capturedVal;
  let fromSq = from;
  let d = 0;
  for (;;) {
    d++;
    gain[d] = attackerVal - gain[d - 1];
    // No "max(-gain[d-1], gain[d]) < 0" pruning here: it keeps the sign but not
    // the value, and callers need exact material amounts.
    sq[to] = d === 1 ? pieceCode : sq[fromSq];
    sq[fromSq] = 0;
    side = (-side) as Side;
    fromSq = leastValuableAttacker(sq, to, side);
    if (fromSq < 0) break;
    const code = Math.abs(sq[fromSq]);
    attackerVal = code === KING ? 100 : VALUE[code];
  }
  while (--d) gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
  return gain[0];
}

export interface CaptureThreat {
  /** Best SEE gain available to `side` with one capture (>= 0). */
  gain: number;
  target: number;
  attacker: number;
  /** Best SEE gain per target square (only squares with a positive gain). */
  perSquare: Map<number, { gain: number; attacker: number }>;
}

/**
 * Best immediate material win for `side` (as if it were to move) by a single
 * capture sequence, measured with SEE. Kings are never targets. When `side`
 * is in check only legal answers count: capturing the lone checker, or king
 * captures onto undefended squares.
 */
export function bestCapture(sq: Int8Array, side: Side): CaptureThreat {
  const result: CaptureThreat = { gain: 0, target: -1, attacker: -1, perSquare: new Map() };
  const king = findKing(sq, side);
  const checkers = king >= 0 ? attackersOf(sq, king, (-side) as Side) : [];
  for (let t = 0; t < 64; t++) {
    const p = sq[t];
    if (p === 0 || Math.sign(p) === side || Math.abs(p) === KING) continue;
    const atk = attackersOf(sq, t, side);
    if (atk.length === 0) continue;
    let bestHere = 0;
    let bestAtk = -1;
    for (const a of atk) {
      const isKing = Math.abs(sq[a]) === KING;
      if (checkers.length >= 2 && !isKing) continue;
      if (checkers.length === 1 && !isKing && t !== checkers[0]) continue;
      if (isKing) {
        const saved = sq[a];
        sq[a] = 0;
        const defended = attackersOf(sq, t, (-side) as Side).length > 0;
        sq[a] = saved;
        if (defended) continue;
      } else if (!pinAllows(sq, a, t)) {
        continue;
      }
      const g = see(sq, a, t);
      if (g > bestHere) {
        bestHere = g;
        bestAtk = a;
      }
    }
    if (bestHere > 0) {
      result.perSquare.set(t, { gain: bestHere, attacker: bestAtk });
      if (bestHere > result.gain || (bestHere === result.gain && VALUE[Math.abs(p)] > VALUE[Math.abs(sq[result.target] || 0)])) {
        result.gain = bestHere;
        result.target = t;
        result.attacker = bestAtk;
      }
    }
  }
  return result;
}

export function materialOf(sq: Int8Array): { w: number; b: number } {
  let w = 0;
  let b = 0;
  for (let i = 0; i < 64; i++) {
    const p = sq[i];
    if (p > 0 && p !== KING) w += VALUE[p];
    else if (p < 0 && p !== -KING) b += VALUE[-p];
  }
  return { w, b };
}

export function pieceCount(sq: Int8Array): number {
  let n = 0;
  for (let i = 0; i < 64; i++) if (sq[i] !== 0) n++;
  return n;
}

/**
 * Position key: the first four FEN fields (placement, side, castling, en
 * passant). The en passant field is kept only when a pawn of the side to move
 * stands next to the double-pushed pawn (pseudo-legal capture possible), so
 * FENs from different writers (chess.js omits impossible en passant squares,
 * other tools always write them) map to the same key.
 */
export function epdKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0] ?? '';
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const castling = parts[2] && parts[2] !== '' ? parts[2] : '-';
  let ep = parts[3] ?? '-';
  if (ep !== '-') {
    const epIdx = sqIndex(ep);
    let keep = false;
    if (epIdx >= 0) {
      const b = parseFen(fen).sq;
      const side: Side = turn === 'w' ? 1 : -1;
      // The capturing pawn stands on the rank the double-pushed pawn landed on.
      const r = rankOf(epIdx) - side;
      const f = fileOf(epIdx);
      if (r >= 0 && r < 8) {
        if (f > 0 && b[r * 8 + f - 1] === PAWN * side) keep = true;
        if (f < 7 && b[r * 8 + f + 1] === PAWN * side) keep = true;
      }
    }
    if (!keep) ep = '-';
  }
  return `${placement} ${turn} ${castling} ${ep}`;
}
