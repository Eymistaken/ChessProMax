/**
 * Chess.com-style move classification from engine evaluations.
 *
 * All win% values are lichess win% (see score.ts) from the MOVER's point of
 * view. The "drop" is how much win% the move gives away compared with the
 * engine's best move in the position before.
 *
 * Measuring the drop robustly: when the played move is one of the MultiPV
 * lines of the before-search we have two estimates, the same-search one
 * (best line vs this move's line, apples to apples) and the cross-search one
 * (best line before vs best line of the after-position search). Depth noise
 * between two searches can easily be 3–5% in balanced positions, so for
 * NEGATIVE labels we use the smaller of the two (a false "Blunder??" is much
 * worse than a missed one), and for POSITIVE labels (great, brilliant) we
 * require both to agree.
 *
 * Thresholds (mover-POV win% drop):
 *   best        engine top move (or a tie), or drop < 1
 *   excellent   < 3
 *   good        < 6
 *   inaccuracy  < 12
 *   mistake     < 25
 *   blunder     >= 25, and only if the mover is not still clearly better
 *               afterwards (win >= 70, about +2.3, caps at mistake) and the search was
 *               deep enough (depth < 10 needs a drop >= 40, depth < 6 never)
 * These sit between chess.com (5/10/20) and lichess (10/20/30).
 *
 * Special labels:
 *   forced      only one legal move.
 *   book        the position after the move is a named opening position
 *               (lichess dataset) within the first 40 plies.
 *   great       the engine's top move, the second-best move is >= 15% worse
 *               (>= 10% when punishing the opponent's mistake/blunder), the
 *               second-best does not also win (< 70%), the position after is
 *               not lost (>= 35%), and the move is not trivial: not a
 *               recapture, not a plain capture of loose material, not just
 *               saving an attacked piece, not a king stepping out of check,
 *               more than 3 legal moves.
 *   brilliant   the top move (or within 1.5% on the same search and 3% cross)
 *               that is a genuine sacrifice: facts.risk.offered >= 2 (SEE says
 *               the move newly puts at least two pawns' worth en prise, net
 *               of what it captured), not a desperado, not a recapture;
 *               the mover was not already winning without it (the
 *               second-best move is < 95% and the mover was not 5+ pawns up
 *               in material); the position after is at least about equal
 *               for the mover (>= 45%, i.e. no worse than about -0.5, on both
 *               estimates); both searches reached depth 10;
 *               more than 3 legal moves.
 *   miss        the opponent's previous move was a mistake/blunder and this
 *               move is an inaccuracy/mistake/blunder from a position where
 *               the mover was better (>= 60%); a blunder that leaves the
 *               mover worse (< 40%) stays a blunder.
 * Mates: mateFound = N when the move starts or continues a forced mate,
 * counted from the position before the move (the mating move itself is
 * N = 1). missedMate = N when the mover had mate in N and the move loses it:
 * still +10 or more afterwards -> at most inaccuracy (and only flagged for
 * N <= 2, longer mates may simply be past the search horizon), +4 or more ->
 * mistake, otherwise by the win% drop.
 */

import type { Classification, Color, MoveFacts, MoveVerdict, PositionEval, Score } from './types.ts';
import { MATED_CP, cpFor, mateFor, moveAccuracy, winFor } from './score.ts';
import { openingFamily, type OpeningInfo } from './openings.ts';

export const THRESHOLDS = {
  best: 1,
  excellent: 3,
  good: 6,
  inaccuracy: 12,
  mistake: 25,
  blunderStillWinning: 70,
  greatGap: 15,
  greatGapPunish: 10,
  greatSecondMax: 70,
  brilliantMinOffered: 2,
  brilliantMinAfter: 45,
  alreadyWinning: 95,
  bookMaxPly: 40,
} as const;

export interface ClassifyInput {
  facts: MoveFacts;
  /** Engine evaluation of facts.fenBefore (MultiPV lines). */
  before: PositionEval | null;
  /** Engine evaluation of facts.fenAfter. */
  after: PositionEval | null;
  /** Verdict of the opponent's previous move, if known. */
  prev?: MoveVerdict | null;
  /** Opening of the position after the move (book lookup), if any. */
  opening?: OpeningInfo | null;
  /** Opening of the position before the move, if any. */
  openingBefore?: OpeningInfo | null;
}

const ORDER: Classification[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'miss', 'mistake', 'blunder'];
const SEVERITY: Partial<Record<Classification, number>> = { inaccuracy: 1, miss: 2, mistake: 2, blunder: 3 };

/** The worse (more severe) of two negative labels. */
function worse(a: Classification, b: Classification): Classification {
  const sa = SEVERITY[a] ?? 0;
  const sb = SEVERITY[b] ?? 0;
  return sb > sa ? b : a;
}

function byDrop(drop: number): Classification {
  if (drop < THRESHOLDS.best) return 'best';
  if (drop < THRESHOLDS.excellent) return 'excellent';
  if (drop < THRESHOLDS.good) return 'good';
  if (drop < THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (drop < THRESHOLDS.mistake) return 'mistake';
  return 'blunder';
}

function sameScore(a: Score, b: Score): boolean {
  if ('mate' in a && 'mate' in b) return a.mate === b.mate;
  if ('cp' in a && 'cp' in b) return Math.abs(a.cp - b.cp) <= 2;
  return false;
}

function hasMotif(f: MoveFacts, t: string): boolean {
  return f.motifs.some((m) => m.type === t);
}

function openingNewness(after: OpeningInfo | null | undefined, before: OpeningInfo | null | undefined): MoveVerdict['openingNew'] {
  if (!after) return undefined;
  if (!before) return 'family';
  if (before.name === after.name) return undefined;
  return openingFamily(before.name) === openingFamily(after.name) ? 'variation' : 'family';
}

/** Placeholder verdict when nothing is known (engine unavailable / superseded before any search). */
export function placeholderVerdict(facts: MoveFacts, opening?: OpeningInfo | null, openingBefore?: OpeningInfo | null): MoveVerdict {
  return {
    classification: 'good',
    bestUci: facts.uci,
    bestSan: facts.san,
    isBest: false,
    evalBefore: { cp: 0 },
    evalAfter: { cp: 0 },
    winBefore: 50,
    winAfter: 50,
    winDrop: 0,
    accuracy: 100,
    opening: opening ?? undefined,
    openingNew: openingNewness(opening, openingBefore),
    depth: 0,
    color: facts.color,
    basis: 'none',
  };
}

export function classifyMove(input: ClassifyInput): MoveVerdict {
  const { facts: f } = input;
  const color: Color = f.color;
  const B = input.before && input.before.lines.length > 0 ? input.before : null;
  const A = input.after && input.after.lines.length > 0 ? input.after : null;
  const bookHit = input.opening && f.ply <= THRESHOLDS.bookMaxPly ? input.opening : null;
  const opening = input.opening ?? undefined;
  const openingNew = openingNewness(input.opening, input.openingBefore);
  const best = B ? B.lines[0] : null;

  // --- Checkmate on the board: decided by the rules ----------------------
  if (f.isMate) {
    const mated: Score = { cp: color === 'w' ? MATED_CP : -MATED_CP };
    return {
      classification: 'best',
      bestUci: best?.uci ?? f.uci,
      bestSan: best?.san ?? f.san,
      isBest: true,
      evalBefore: best?.score ?? { mate: color === 'w' ? 1 : -1 },
      evalAfter: mated,
      winBefore: 100,
      winAfter: 100,
      winDrop: 0,
      accuracy: 100,
      mateFound: 1,
      opening,
      openingNew,
      depth: B?.depth ?? 0,
      color,
      basis: 'rules',
    };
  }

  const drawAfter = f.isDraw || f.isStalemate;
  const line = B ? B.lines.find((l) => l.uci === f.uci) ?? null : null;
  const lineIdx = B && line ? B.lines.indexOf(line) : -1;
  let isBest = lineIdx === 0 || (!!line && !!best && sameScore(line.score, best.score));

  // Evaluation after the move: draw by rule, after-search, or the MultiPV line.
  let evalAfter: Score | null = null;
  let afterFromLine = false;
  if (drawAfter) evalAfter = { cp: 0 };
  else if (A && (!line || A.depth >= line.depth - 2)) evalAfter = A.lines[0].score;
  else if (line) {
    evalAfter = line.score;
    afterFromLine = true;
  } else if (A) evalAfter = A.lines[0].score;

  // --- Rules-only labels ----------------------------------------------------
  const rulesLabel: Classification | null = f.legalMovesBefore === 1 ? 'forced' : bookHit ? 'book' : null;

  if (!best || !evalAfter) {
    if (rulesLabel) {
      const v = placeholderVerdict(f, input.opening, input.openingBefore);
      v.classification = rulesLabel;
      v.basis = 'rules';
      v.isBest = rulesLabel === 'forced';
      if (best) {
        v.bestUci = best.uci;
        v.bestSan = best.san;
        v.evalBefore = best.score;
        v.evalAfter = evalAfter ?? best.score;
        v.winBefore = winFor(best.score, color);
        v.winAfter = winFor(v.evalAfter, color);
        v.winDrop = v.winBefore - v.winAfter;
        v.depth = B!.depth;
      } else if (A) {
        v.evalAfter = A.lines[0].score;
        v.evalBefore = A.lines[0].score;
        v.winBefore = v.winAfter = winFor(A.lines[0].score, color);
        v.depth = A.depth;
      }
      return v;
    }
    return placeholderVerdict(f, input.opening, input.openingBefore);
  }

  const winBefore = winFor(best.score, color);
  const winAfter = winFor(evalAfter, color);
  const winAfterSame = line ? winFor(line.score, color) : null;
  const winAfterCross = drawAfter ? 50 : A ? winFor(A.lines[0].score, color) : null;
  const dropSame = winAfterSame !== null ? winBefore - winAfterSame : null;
  const dropCross = winAfterCross !== null ? winBefore - winAfterCross : null;

  let dropC: number;
  if (drawAfter) {
    dropC = Math.max(0, winBefore - 50);
    if (dropC >= THRESHOLDS.best) isBest = false;
  } else if (isBest) {
    dropC = 0;
  } else if (dropSame !== null && dropCross !== null) {
    dropC = Math.max(0, Math.min(dropSame, dropCross));
  } else {
    dropC = Math.max(0, dropSame ?? dropCross ?? 0);
  }

  // Depth the judgment rests on.
  let depth: number;
  if (isBest) depth = B!.depth;
  else if (afterFromLine || (line && dropSame !== null && dropC === Math.max(0, dropSame))) depth = Math.min(B!.depth, line!.depth);
  else depth = A ? Math.min(B!.depth, A.depth) : B!.depth;
  const reportDepth = A ? Math.min(B!.depth, A.depth) : B!.depth;

  const second = B!.lines.length > 1 ? B!.lines[1] : null;
  const bestGap = second ? Math.max(0, winBefore - winFor(second.score, color)) : undefined;

  // --- Base label from the drop ----------------------------------------------
  let cls: Classification = isBest ? 'best' : byDrop(dropC);

  // --- Mates -------------------------------------------------------------------
  const mBefore = mateFor(best.score, color);
  let mateFound: number | undefined;
  let missedMate: number | undefined;
  const lineMate = line ? mateFor(line.score, color) : null; // counted from before the move
  const afterMate = A && !drawAfter ? mateFor(A.lines[0].score, color) : null; // counted after the move
  if (afterMate !== null && afterMate > 0) mateFound = afterMate + 1;
  else if (lineMate !== null && lineMate > 0) mateFound = lineMate;

  if (mBefore !== null && mBefore > 0 && mateFound === undefined && !drawAfter) {
    const mAfterAny = afterMate ?? lineMate;
    if (mAfterAny !== null && mAfterAny < 0) {
      missedMate = mBefore; // walked into a mate instead: the drop already says blunder
    } else {
      const cpAfter = cpFor(evalAfter, color);
      if (cpAfter >= 1000) {
        if (mBefore <= 2) {
          missedMate = mBefore;
          cls = worse(cls, 'inaccuracy');
        }
      } else if (cpAfter >= 400) {
        missedMate = mBefore;
        cls = worse(cls, 'mistake');
        if (cls === 'blunder') cls = 'mistake';
      } else {
        missedMate = mBefore;
        cls = worse(cls, 'mistake');
      }
    }
  }
  if (mateFound !== undefined && mBefore !== null && mBefore > 0 && !isBest && mateFound > mBefore + 1 && cls === 'best') {
    cls = 'excellent'; // a mate, but a slower one
  }
  if (mBefore !== null && mBefore < 0 && !isBest) {
    // Getting mated whatever happens: only hastening it is worth a remark.
    const mAfter = afterMate ?? lineMate;
    cls = mAfter !== null && mAfter < 0 && -mAfter < -mBefore - 1 ? 'good' : 'excellent';
  }

  // --- Conservative caps for negative labels -------------------------------------
  const conservativeAfter = winBefore - dropC;
  if (cls === 'blunder' && conservativeAfter >= THRESHOLDS.blunderStillWinning) cls = 'mistake';
  if (cls === 'blunder' && depth < 10 && dropC < 40) cls = 'mistake';
  if (depth < 6 && (cls === 'blunder' || cls === 'mistake')) cls = dropC >= 50 ? 'mistake' : 'inaccuracy';

  // --- Praise ----------------------------------------------------------------------
  const risk = f.risk;
  const trivialCapture = !!f.captured && !!risk && risk.gained - risk.threatAfter >= 2;
  const savedPiece = !!risk && (risk.movedPieceRisk ?? (risk.squareBefore === f.from ? risk.threatBefore : 0)) >= 2 &&
    !f.captured && !f.isCheck;
  const kingEvasion = !!f.inCheckBefore && f.piece === 'k';
  const deepEnough = B!.depth >= 10 && (A ? A.depth >= 10 : (line?.depth ?? 0) >= 10);
  const winAfterAgree = Math.min(winAfterSame ?? 100, winAfterCross ?? 100);
  const nearBest = isBest || (dropSame !== null && dropSame <= 1.5 && (dropCross === null || dropCross <= 3));
  const secondWin = second ? winFor(second.score, color) : null;
  const matEdge = (color === 'w' ? f.materialBefore.w - f.materialBefore.b : f.materialBefore.b - f.materialBefore.w);
  const notAlreadyWinning = (secondWin !== null ? secondWin < THRESHOLDS.alreadyWinning : winBefore < THRESHOLDS.alreadyWinning) && matEdge < 5;
  const prevBad = !!input.prev && input.prev.basis !== 'none' && (input.prev.color === undefined || input.prev.color !== color) &&
    (input.prev.classification === 'mistake' || input.prev.classification === 'blunder');

  const brilliant = !drawAfter && nearBest && deepEnough && f.legalMovesBefore > 3 &&
    !!risk && risk.offered >= THRESHOLDS.brilliantMinOffered &&
    !hasMotif(f, 'desperado') && !f.isRecapture &&
    notAlreadyWinning && winAfterAgree >= THRESHOLDS.brilliantMinAfter && (isBest || cls === 'best' || cls === 'excellent');

  const gapNeeded = prevBad ? THRESHOLDS.greatGapPunish : THRESHOLDS.greatGap;
  const great = !brilliant && !drawAfter && isBest && B!.depth >= 8 && bestGap !== undefined && bestGap >= gapNeeded &&
    secondWin !== null && secondWin < THRESHOLDS.greatSecondMax && winAfterAgree >= 35 && f.legalMovesBefore > 3 &&
    !f.isRecapture && !trivialCapture && !savedPiece && !kingEvasion;

  if (brilliant) cls = 'brilliant';
  else if (great) cls = 'great';

  // --- Miss --------------------------------------------------------------------------
  if (prevBad && (cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder') && winBefore >= 60) {
    if (!(cls === 'blunder' && winAfter < 40)) cls = 'miss';
  }

  // --- Rules labels override the engine label (but keep the engine numbers) -------------
  let basis: MoveVerdict['basis'] = 'engine';
  if (rulesLabel) {
    cls = rulesLabel;
    basis = 'rules';
    if (rulesLabel === 'forced') isBest = true;
  }

  return {
    classification: cls,
    bestUci: best.uci,
    bestSan: best.san,
    isBest,
    evalBefore: best.score,
    evalAfter,
    winBefore,
    winAfter,
    winDrop: winBefore - winAfter,
    accuracy: rulesLabel === 'forced' ? 100 : moveAccuracy(dropC),
    mateFound,
    missedMate,
    opening,
    openingNew,
    depth: reportDepth,
    color,
    basis,
    bestGap,
  };
}

/** Rank of a classification from best (0) to worst; useful for sorting. */
export function classificationRank(c: Classification): number {
  return ORDER.indexOf(c);
}
