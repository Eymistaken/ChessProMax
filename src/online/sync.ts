/**
 * Keeping the board in step with Lichess: the move list of a game against
 * the one on the board, and a Lichess TV position against the board's.
 * Pure functions (chess.js only), so they are easy to test.
 */

import { Chess, type Square } from 'chess.js';

/** How the server's move list relates to the board's. */
export type MoveDiff =
  /** Nothing new (the board may be ahead with moves still on their way to the server). */
  | { kind: 'same' }
  /** The server has these moves after the board's. */
  | { kind: 'append'; moves: string[] }
  /** The server has fewer moves (a takeback): go back to `to` plies. */
  | { kind: 'rewind'; to: number }
  /** The lists disagree: rebuild the game from the server's list. */
  | { kind: 'reset' };

/**
 * Compares the board's moves with the server's (both normalized UCI).
 * `inFlight` is how many of the board's last moves were just sent and may not
 * have reached the server yet.
 */
export function diffMoves(local: readonly string[], remote: readonly string[], inFlight = 0): MoveDiff {
  const n = Math.min(local.length, remote.length);
  let common = 0;
  while (common < n && local[common] === remote[common]) common++;
  if (common === local.length && common === remote.length) return { kind: 'same' };
  if (common === local.length) return { kind: 'append', moves: remote.slice(common) };
  if (common === remote.length) {
    // The board is ahead: moves sent from here that the server has not echoed yet.
    if (local.length - remote.length <= inFlight) return { kind: 'same' };
    return { kind: 'rewind', to: remote.length };
  }
  // A takeback followed by other moves: back to where both agree (the caller then appends the rest).
  return common === 0 ? { kind: 'reset' } : { kind: 'rewind', to: common };
}

/**
 * Lichess writes castling as king-takes-rook in games from a position (and
 * sometimes on TV). Turns every move of the list into the king's destination
 * form the board uses, replaying them from `startFen`. Stops at the first move
 * that is not legal.
 */
export function normalizeMoves(startFen: string, moves: readonly string[]): string[] {
  let c: Chess;
  try {
    c = new Chess(startFen);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const raw of moves) {
    const uci = playUci(c, raw);
    if (!uci) break;
    out.push(uci);
  }
  return out;
}

/** Plays one UCI move (either castling form) on `c`; returns it in the board's form, or null if illegal. */
export function playUci(c: Chess, raw: string): string | null {
  const uci = castleForm(c, raw);
  try {
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m.from + m.to + (m.promotion ?? '');
  } catch {
    return null;
  }
}

/** e1h1 → e1g1 (and the like) when that is the king castling. */
export function castleForm(c: Chess, uci: string): string {
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const p = c.get(from);
  if (!p || p.type !== 'k') return uci;
  const target = c.get(to);
  if (target && target.type === 'r' && target.color === p.color && from[1] === to[1]) {
    return from + (to.charCodeAt(0) > from.charCodeAt(0) ? 'g' : 'c') + from[1];
  }
  return uci;
}

/** Same position for the board: pieces and side to move (castling and en passant may be written differently). */
export function samePosition(a: string, b: string): boolean {
  const pa = a.trim().split(/\s+/);
  const pb = b.trim().split(/\s+/);
  return pa[0] === pb[0] && (pa[1] ?? 'w') === (pb[1] ?? 'w');
}

/** What stands on the 64 squares of a FEN placement ('' = empty), a8 first. */
function cellsOf(fen: string): string[] {
  const out: string[] = [];
  for (const ch of fen.trim().split(/\s+/)[0]) {
    if (ch === '/') continue;
    if (ch >= '1' && ch <= '8') for (let i = 0; i < Number(ch); i++) out.push('');
    else out.push(ch);
  }
  return out;
}

const cellAt = (sq: string) => (8 - Number(sq[1])) * 8 + sq.charCodeAt(0) - 97;

/**
 * The moves that take the position `from` to `to` (missed TV messages).
 * `last`, when known, is the final move (the feed's last move). Searches up
 * to `maxDepth` moves; null when there is no such line.
 *
 * Every move changes only a few squares, so a line that has drifted further
 * from the target than the moves left could repair is dropped at once. That
 * keeps even four missing moves cheap enough for the UI thread.
 */
export function findPath(from: string, to: string, maxDepth = 2, last?: string): string[] | null {
  let c: Chess;
  try {
    c = new Chess(from);
  } catch {
    return null;
  }
  if (samePosition(c.fen(), to)) return [];
  const target = to.trim().split(/\s+/);
  const goal = cellsOf(to);
  if (goal.length !== 64) return null;
  let nodes = 150;
  const reach = (depth: number): string[] | null => {
    if (last) {
      // Try the known last move here.
      const probe = new Chess(c.fen());
      const lastUci = playUci(probe, last);
      if (lastUci && samePosition(probe.fen(), to)) return [lastUci];
    } else if (samePosition(c.fen(), to)) return [];
    if (depth === 0 || nodes-- <= 0) return null;
    const now = cellsOf(c.fen());
    let off = 0;
    for (let i = 0; i < 64; i++) if (now[i] !== goal[i]) off++;
    // The moves still to come after this one, the known last move included. A move changes
    // two squares; en passant one more, castling two more (once per side).
    const after = depth - 1 + (last ? 1 : 0);
    const rights = c.fen().split(' ')[2];
    const castles = (/[KQ]/.test(rights) ? 1 : 0) + (/[kq]/.test(rights) ? 1 : 0);
    const most = after * 2 + 2 * Math.min(after, castles) + (after ? 1 : 0);
    for (const m of c.moves({ verbose: true })) {
      const a = cellAt(m.from);
      const b = cellAt(m.to);
      const put = m.promotion ? (m.color === 'w' ? m.promotion.toUpperCase() : m.promotion) : now[a];
      const change = (goal[a] === '' ? 0 : 1) - (now[a] === goal[a] ? 0 : 1) + (put === goal[b] ? 0 : 1) - (now[b] === goal[b] ? 0 : 1);
      // The rook of a castling and a pawn taken en passant are not counted here: allow for them.
      const extra = m.flags.includes('k') || m.flags.includes('q') ? 2 : m.flags.includes('e') ? 1 : 0;
      if (off + change - extra > most) continue;
      c.move(m);
      // Without a known last move, a line can only end on the target with the right side to move.
      const ok = last || depth > 1 || c.fen().split(' ')[1] === (target[1] ?? 'w');
      const rest = ok ? reach(depth - 1) : null;
      c.undo();
      if (rest) return [m.from + m.to + (m.promotion ?? ''), ...rest];
    }
    return null;
  };
  return reach(last ? Math.max(0, maxDepth - 1) : maxDepth);
}

/** Plies played from the start of the game to this position (from the FEN's move counters). */
export function plyOf(fen: string): number {
  const p = fen.trim().split(/\s+/);
  const full = Number(p[5]) || 1;
  return (full - 1) * 2 + (p[1] === 'b' ? 1 : 0);
}
