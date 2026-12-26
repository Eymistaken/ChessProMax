/** Small facts about a game that Evil Gotham looks at. */

import type { Color, Score } from '../analysis/types.ts';
import type { PlyRecord } from '../core/game.ts';

/** Moves until mate for `color` in a White-POV score, or null. */
export function mateFor(score: Score | undefined, color: Color): number | null {
  if (!score || !('mate' in score)) return null;
  const n = color === 'w' ? score.mate : -score.mate;
  return n > 0 ? n : null;
}

/** The same piece moved for the third time or more, and the game is young. */
export function sameAgain(plies: readonly PlyRecord[]): boolean {
  const last = plies[plies.length - 1];
  if (!last || plies.length > 18) return false;
  let sq = last.from;
  let n = 1;
  for (let i = plies.length - 3; i >= 0; i -= 2) {
    if (plies[i].to !== sq) continue;
    n++;
    sq = plies[i].from;
  }
  return n >= 3;
}
