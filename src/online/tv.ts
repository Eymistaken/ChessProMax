import { Chess } from 'chess.js';
import type { Color } from '../analysis/types.ts';
import type { ExportedGame, TvChannelJson, TvMessage } from './lichess.ts';
import { completeFen } from './mapping.ts';
import { findPath, plyOf, samePosition } from './sync.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Lichess leaves the last moves (up to three) out of the export of a game in progress; one more may be played meanwhile. */
const MAX_GAP = 4;

/**
 * The moves from a game's export (or the board) to the live position, so the
 * whole game is there and not just the position. Null when there is no short
 * line: then only the live position is shown.
 */
export function tvPath(from: string, to: string, last?: string): string[] | null {
  if (samePosition(from, to)) return [];
  const gap = plyOf(to) - plyOf(from);
  if (gap > MAX_GAP) return null;
  // When TV moves on to another game it sends the position without its move number ("0 1").
  const numbered = plyOf(to) > 1;
  if (gap <= 0 && numbered) return null;
  if (gap > 0) return findPath(from, to, gap, last);
  for (let n = 1; n < MAX_GAP; n++) {
    const path = findPath(from, to, n, last);
    if (path) return path;
  }
  return null;
}

/**
 * Do the clocks run? On Lichess they start once both sides have moved. A game
 * joined in the middle may have no moves on the board yet: it is long under way.
 */
export function tvUnderway(startFen: string, plies: number): boolean {
  return plies >= 2 || !samePosition(startFen, START);
}

/**
 * Both clocks (ms) at the live position, from an export with clocks. (The feed
 * names only one time for both players until the next move.) The side to move
 * has been thinking since the last move.
 */
export function tvClocks(ex: ExportedGame | null, live: string, now = Date.now()): Record<Color, number> | null {
  if (!ex?.clock || !ex.clocks?.length) return null;
  const first: Color = ex.initialFen?.split(/\s+/)[1] === 'b' ? 'b' : 'w';
  const out: Record<Color, number> = { w: ex.clock.initial * 1000, b: ex.clock.initial * 1000 };
  ex.clocks.forEach((cs, i) => {
    const mover: Color = (i % 2 === 0) === (first === 'w') ? 'w' : 'b';
    out[mover] = cs * 10;
  });
  const turn: Color = live.split(/\s+/)[1] === 'b' ? 'b' : 'w';
  // A device whose own clock is wrong must not eat the player's time.
  const since = ex.lastMoveAt ? now - ex.lastMoveAt : 0;
  if (since > 0 && since < out[turn]) out[turn] -= since;
  return out;
}

/** A finite response for devices or networks that buffer streaming bodies. */
export function tvSnapshot(channel: TvChannelJson, game: ExportedGame): Extract<TvMessage, { t: 'featured' }>['d'] {
  if (channel.gameId !== game.id || (game.variant && !['standard', 'fromPosition'].includes(game.variant))
      || typeof game.moves !== 'string') throw new Error('Invalid TV game');
  const chess = new Chess(game.initialFen ? completeFen(game.initialFen) : undefined);
  for (const san of game.moves.trim().split(/\s+/)) if (san) chess.move(san);
  return {
    id: game.id,
    orientation: channel.color ?? 'white',
    fen: chess.fen(),
    players: (['white', 'black'] as const).map(color => {
      const p = game.players?.[color];
      return { color, user: p?.user, rating: p?.rating, ai: p?.aiLevel };
    }),
  };
}
