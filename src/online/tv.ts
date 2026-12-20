import { Chess } from 'chess.js';
import type { ExportedGame, TvChannelJson, TvMessage } from './lichess.ts';
import { completeFen } from './mapping.ts';
import { findPath, plyOf, samePosition } from './sync.ts';

/** Never search a whole tree on the UI thread. With the last move known
 * there is at most one missing move to try. Otherwise use the live FEN. */
export function tvPath(from: string, to: string, last?: string): string[] | null {
  if (samePosition(from, to)) return [];
  const gap = plyOf(to) - plyOf(from);
  if (gap > (last ? 2 : 1)) return null;
  return findPath(from, to, last && gap === 2 ? 2 : 1, last);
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
