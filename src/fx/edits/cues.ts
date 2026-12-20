import type { MoveVerdict } from '../../analysis/types.ts';

type Evaluation = Pick<MoveVerdict, 'basis' | 'classification' | 'winBefore' | 'winAfter' | 'isBest'>;

/** The percentages are from the mover's perspective, including Black's moves. */
export function collageCue(v: Evaluation) {
  if (v.basis !== 'engine') return;
  if (v.classification === 'brilliant' || v.classification === 'blunder') return v.classification;
  // Leave reversals to the comeback scene. A routine move in a won game is
  // not an occasion for another full-screen cut.
  if (v.winBefore <= 30 || v.winAfter < 72 || v.winAfter < v.winBefore - 2) return;
  if (v.classification === 'great' || (v.classification === 'best' && v.isBest && v.winBefore < 72)) return 'pressure';
}

/** Half-time or double-time cuts, with the first impact on a nearby beat. */
export function cutTiming(bpm?: number, positionMs = 0) {
  if (!bpm || bpm < 30 || bpm > 300 || !Number.isFinite(bpm)) return { intro: 480, beat: 520 };
  let beat = 60000 / bpm;
  while (beat > 680) beat /= 2;
  while (beat < 340) beat *= 2;
  const intro = 300 + (beat - (positionMs + 300) % beat) % beat;
  return { intro: intro > 750 ? intro - beat / 2 : intro, beat };
}
