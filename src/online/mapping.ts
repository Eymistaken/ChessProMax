/**
 * Turns Lichess data into the game's own terms: results, player labels,
 * clocks and positions.
 */

import { Chess } from 'chess.js';
import type { Color } from '../analysis/types.ts';
import { makeTimeControl, type GameResult, type TimeControl } from '../core/game.ts';
import type { GamePlayerJson, GameStatus, TvPlayer } from './lichess.ts';

/** The game's result for a finished Lichess status (null while it is still going on). */
export function resultOf(status: GameStatus | string, winner: 'white' | 'black' | undefined, finalFen?: string): GameResult | null {
  const w: Color | null = winner === 'white' ? 'w' : winner === 'black' ? 'b' : null;
  switch (status) {
    case 'created':
    case 'started':
      return null;
    case 'mate':
      return { winner: w, reason: 'checkmate' };
    case 'resign':
      return { winner: w, reason: 'resign' };
    case 'stalemate':
      return { winner: null, reason: 'stalemate' };
    case 'outoftime':
      return w ? { winner: w, reason: 'timeout' } : { winner: null, reason: 'timeout-insufficient' };
    case 'timeout':
      // Lichess calls a claimed win against a player who left "timeout".
      return w ? { winner: w, reason: 'abandoned' } : { winner: null, reason: 'agreement' };
    case 'insufficientMaterialClaim':
      return { winner: null, reason: 'insufficient' };
    case 'draw':
      return { winner: null, reason: drawReason(finalFen) };
    case 'aborted':
      return { winner: null, reason: 'aborted' };
    case 'noStart':
      return { winner: w, reason: 'noStart' };
    case 'cheat':
      return { winner: w, reason: 'cheat' };
    default:
      return { winner: w, reason: 'unknown' };
  }
}

/** Which rule (if any) drew the game; otherwise the players agreed. */
function drawReason(fen?: string): GameResult['reason'] {
  if (!fen) return 'agreement';
  try {
    const c = new Chess(fen);
    if (c.isInsufficientMaterial()) return 'insufficient';
    if (c.isDrawByFiftyMoves()) return 'fifty-move';
  } catch {
    /* ignore */
  }
  return 'agreement';
}

/** "GM Name (2650)" for a player of a Lichess game. */
export function playerLabel(p: GamePlayerJson | undefined, fallback: string): string {
  if (!p) return fallback;
  if (p.aiLevel) return `Stockfish ${p.aiLevel}`;
  const name = p.name ?? p.id ?? fallback;
  const title = p.title && p.title !== 'BOT' ? `${p.title} ` : p.title === 'BOT' ? 'BOT ' : '';
  const rating = p.rating ? ` (${p.rating}${p.provisional ? '?' : ''})` : '';
  return `${title}${name}${rating}`;
}

/** "Name (2650)" for a TV player. */
export function tvLabel(p: TvPlayer | undefined, fallback: string): string {
  if (!p) return fallback;
  if (p.ai) return `Stockfish ${p.ai}`;
  const u = p.user;
  const name = u ? `${u.title ? u.title + ' ' : ''}${u.name}` : fallback;
  return p.rating ? `${name} (${p.rating})` : name;
}

/** A Lichess clock (ms) as one of the game's time controls; null for untimed games. */
export function timeControlOf(clock: { initial: number; increment: number } | null | undefined): TimeControl | null {
  if (!clock) return null;
  const tc = makeTimeControl(clock.initial / 60_000, clock.increment / 1000);
  tc.id = `${fmtMinutes(clock.initial / 60_000)}+${Math.round(clock.increment / 1000)}`;
  return tc;
}

function fmtMinutes(m: number): string {
  if (Number.isInteger(m)) return String(m);
  if (m === 0.25) return '¼';
  if (m === 0.5) return '½';
  if (m === 0.75) return '¾';
  return m.toFixed(1);
}

/**
 * A full FEN from what a feed sends: Lichess TV positions may come without
 * the move counters or even without side to move and castling rights.
 * Missing castling rights are inferred from kings and rooks on their home
 * squares.
 */
export function completeFen(fen: string, turn?: Color): string {
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0];
  const side = parts[1] === 'w' || parts[1] === 'b' ? parts[1] : (turn ?? 'w');
  let castling = parts[2];
  if (!castling || !/^(-|[KQkq]+)$/.test(castling)) castling = inferCastling(placement);
  const ep = parts[3] && /^(-|[a-h][36])$/.test(parts[3]) ? parts[3] : '-';
  const half = parts[4] && /^\d+$/.test(parts[4]) ? parts[4] : '0';
  const full = parts[5] && /^\d+$/.test(parts[5]) ? parts[5] : '1';
  return `${placement} ${side} ${castling} ${ep} ${half} ${full}`;
}

function inferCastling(placement: string): string {
  const rows = placement.split('/');
  const rank = (r: string): string[] => {
    const out: string[] = [];
    for (const ch of r) {
      if (ch >= '1' && ch <= '8') for (let i = 0; i < Number(ch); i++) out.push('');
      else out.push(ch);
    }
    return out;
  };
  const r8 = rank(rows[0] ?? '');
  const r1 = rank(rows[7] ?? '');
  let c = '';
  if (r1[4] === 'K') {
    if (r1[7] === 'R') c += 'K';
    if (r1[0] === 'R') c += 'Q';
  }
  if (r8[4] === 'k') {
    if (r8[7] === 'r') c += 'k';
    if (r8[0] === 'r') c += 'q';
  }
  return c || '-';
}

/** The piece placement of a FEN (to compare positions). */
export function placementOf(fen: string): string {
  return fen.trim().split(/\s+/)[0] ?? '';
}
