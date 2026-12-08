/**
 * Fair play for games against people on Lichess.
 *
 * Lichess forbids any outside help during a game, so while an online game is
 * going on the effects may only tell what already happened on the board: the
 * move, the capture, the check, the mate. Nothing that points at what could
 * happen next (a fork, a pin, a hanging piece, a mate threat, an offered
 * trade) and nothing from the engine (no verdicts, no eval bar, no opening
 * book). Once the game is over, the full analysis and every effect come back.
 */

import type { MotifType, MoveFacts } from '../analysis/types.ts';

/** Motifs that only describe the move that was played. */
export const FAIR_MOTIFS: ReadonlySet<MotifType> = new Set<MotifType>([
  'check',
  'double-check',
  'discovered-check',
  'checkmate',
  'smothered-mate',
  'back-rank-mate',
  'stalemate',
  'capture',
  'queen-capture',
  'en-passant',
  'castle-king',
  'castle-queen',
  'promotion',
  'underpromotion',
  'first-blood',
  'king-walk',
]);

/** The facts of a move with everything that hints at the future taken out. */
export function fairFacts(f: MoveFacts): MoveFacts {
  return {
    ...f,
    motifs: f.motifs.filter((m) => FAIR_MOTIFS.has(m.type)),
    // Static exchange bookkeeping says which pieces hang: never during a game.
    risk: undefined,
  };
}
