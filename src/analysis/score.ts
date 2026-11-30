/**
 * Score helpers shared by the engine wrapper, the classifier and the public API.
 */

import type { Color, Score } from './types.ts';

/**
 * Centipawn sentinel used for positions where the game is already decided by
 * checkmate on the board (the side to move is mated): +MATED_CP means White
 * has delivered mate, -MATED_CP that Black has. scoreToString renders it as
 * "1-0" / "0-1".
 */
export const MATED_CP = 100000;

/** Lichess win% from centipawns (White POV in, White win% out), cp clamped to ±1000. */
export function winFromCp(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/**
 * White's win probability 0..100 for a White-POV score (lichess formula).
 * Forced mates map to 100 / 0, as does the MATED_CP sentinel.
 */
export function winPercent(score: Score): number {
  if ('mate' in score) {
    if (score.mate > 0) return 100;
    if (score.mate < 0) return 0;
    return 50; // "mate 0" never leaves the engine wrapper; neutral if it ever does
  }
  if (score.cp >= MATED_CP) return 100;
  if (score.cp <= -MATED_CP) return 0;
  return winFromCp(score.cp);
}

/** Win% for `color` from a White-POV score. */
export function winFor(score: Score, color: Color): number {
  const w = winPercent(score);
  return color === 'w' ? w : 100 - w;
}

/** Lichess per-move accuracy from a mover-POV win% drop (clamped 0..100). */
export function moveAccuracy(winDrop: number): number {
  const d = Math.max(0, winDrop);
  if (d === 0) return 100;
  const a = 103.1668 * Math.exp(-0.04354 * d) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

/** "+1.3", "-0.4", "0.0", "M3", "-M2", or "1-0"/"0-1" for a mate on the board. */
export function scoreToString(score: Score): string {
  if ('mate' in score) {
    if (score.mate === 0) return '#';
    return score.mate > 0 ? `M${score.mate}` : `-M${-score.mate}`;
  }
  if (score.cp >= MATED_CP) return '1-0';
  if (score.cp <= -MATED_CP) return '0-1';
  const v = score.cp / 100;
  if (Math.abs(v) < 0.05) return '0.0';
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

/** Mate distance for `color` (positive: `color` mates in N; negative: gets mated), or null. */
export function mateFor(score: Score, color: Color): number | null {
  if (!('mate' in score)) return null;
  return color === 'w' ? score.mate : -score.mate;
}

/** Centipawns for `color`, with mates mapped far beyond any material score. */
export function cpFor(score: Score, color: Color): number {
  const s = color === 'w' ? 1 : -1;
  if ('mate' in score) {
    if (score.mate === 0) return 0;
    return s * Math.sign(score.mate) * (MATED_CP - Math.abs(score.mate));
  }
  return s * score.cp;
}
