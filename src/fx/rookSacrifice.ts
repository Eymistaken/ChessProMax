import { parseFen, see, sqIndex } from '../analysis/board.ts';
import { THRESHOLDS } from '../analysis/classify.ts';
import { computeFacts } from '../analysis/motifs.ts';
import { mateFor } from '../analysis/score.ts';
import type { MoveFacts } from '../analysis/types.ts';
import type { PlyRecord } from '../core/game.ts';

/** Keep the analyzer's offer for scoring. On screen, wait for the reply. */
export function cinematicFacts(f: MoveFacts): MoveFacts {
  if (f.piece !== 'r' || !f.motifs.some(m => m.type === 'sacrifice')) return f;
  return { ...f, motifs: f.motifs.filter(m => m.type !== 'sacrifice') };
}

/** Read the actual adjacent plies so undo, history and TV cannot leave a stale offer. */
export function acceptedRookSacrifice(plies: readonly PlyRecord[], index: number, reply: MoveFacts): boolean {
  if (reply.captured !== 'r' || reply.isMate || reply.isDraw || reply.promotion) return false;
  const rook = plies[index - 1];
  if (!rook || rook.piece !== 'r' || rook.to !== reply.to || rook.color === reply.color ||
      rook.fenAfter !== reply.fenBefore || rook.gpt?.illegal) return false;

  // A hanging rook and a sound sacrifice look identical to a material counter.
  const v = rook.verdict;
  if (!v || v.basis !== 'engine' || v.depth < 10 || v.missedMate || mateFor(v.evalBefore, rook.color) === 1 ||
      v.winAfter < THRESHOLDS.brilliantMinAfter || v.winDrop > THRESHOLDS.excellent ||
      !['brilliant', 'great', 'best'].includes(v.classification)) return false;

  const offer = computeFacts(rook.fenBefore, rook.uci, { prevMove: plies[index - 2] });
  const risk = offer.risk;
  if (!risk || risk.square !== rook.to || risk.offered < THRESHOLDS.brilliantMinOffered ||
      offer.isRecapture || offer.legalMovesBefore <= 1 || !offer.motifs.some(m => m.type === 'sacrifice')) return false;

  // The opponent might have chosen a different attacker than the best one.
  // An equal exchange on the very same square still isn't a sacrifice.
  const gain = see(parseFen(reply.fenBefore).sq, sqIndex(reply.from), sqIndex(reply.to));
  return gain - risk.gained >= THRESHOLDS.brilliantMinOffered;
}
