/**
 * Drama score: how hard the effects director should hit this move.
 *
 * Output: score 0..100, tier 0..5, machine-readable reasons (strongest first)
 * and the primary theme.
 *
 * Tiers: 0 quiet (< 15), 1 notable (15–34), 2 spicy (35–54), 3 big (55–71),
 * 4 huge (72–87), 5 legendary (>= 88).
 *
 * Intended distribution over a typical 60–90 ply game between club players:
 *   tier 0  ~55–65%  developing moves, quiet captures of pawns, trades, book
 *   tier 1  ~20%     checks, castling long, en passant, minor captures, first blood
 *   tier 2  ~10%     mistakes, mate threats, pins, discovered attacks, promotions
 *   tier 3  ~5%      great moves with a tactic, blunders, skewers, double checks, underpromotions
 *   tier 4  ~2–3%    royal forks, big blunders, brilliant moves, queen grabs
 *   tier 5  ~1%      checkmate (always), family forks, brilliant queen sacs
 *
 * How it is computed: every applicable ingredient (motifs, the verdict, the
 * opening name) contributes points; the score is the strongest ingredient
 * plus 30% of the second and 15% of the third (so combos add up but one huge
 * thing dominates), then context adjusts it: a low clock, a calm stretch
 * before a big moment, a sequence of checks, a late phase, a massive win%
 * swing. Checkmate is always tier 5.
 *
 * Without a verdict (the engine has not answered yet, or failed) the score
 * comes from the motifs alone. A 'sacrifice' motif is mid-sized until the
 * verdict confirms it (best/great/brilliant boosts it, a mistake or blunder
 * turns the theme into the blunder).
 */

import type { Classification, DramaContext, DramaReport, MotifHit, MotifType, MoveFacts, MoveVerdict } from './types.ts';

interface Ingredient {
  key: string;
  primary: DramaReport['primary'];
  points: number;
}

const MOTIF_POINTS: Record<MotifType, number> = {
  'checkmate': 100,
  'smothered-mate': 100,
  'back-rank-mate': 100,
  'stalemate': 88,
  'double-check': 62,
  'discovered-check': 46,
  'check': 22,
  'family-fork': 92,
  'royal-fork': 80,
  'fork': 50,
  'absolute-pin': 40,
  'pin': 30,
  'skewer': 52,
  'discovered-attack': 42,
  'sacrifice': 40,
  'hanging': 14,
  'queen-capture': 50,
  'capture': 40, // scaled by weight, which encodes the captured value
  'trade': 10,
  'en-passant': 30,
  'castle-king': 6,
  'castle-queen': 9,
  'promotion': 55,
  'underpromotion': 72,
  'passed-pawn': 40, // scaled by weight (6th vs 7th rank)
  'king-walk': 50, // scaled by weight (how far up the board)
  'first-blood': 16,
  'desperado': 30,
  'mate-threat': 42,
  'attack-queen': 20,
};

/** Motifs whose points are fully proportional to their weight. */
const WEIGHT_SCALED = new Set<MotifType>(['capture', 'passed-pawn', 'king-walk']);

const CLASS_POINTS: Record<Classification, number> = {
  brilliant: 84,
  great: 50,
  best: 5,
  excellent: 4,
  good: 2,
  book: 2,
  forced: 4,
  inaccuracy: 14,
  mistake: 38,
  miss: 44,
  blunder: 62,
};

const CHECKS = new Set<MotifType>(['check', 'double-check', 'discovered-check', 'checkmate']);
const GOOD_CLASSES = new Set<Classification>(['brilliant', 'great', 'best', 'excellent']);
const BAD_CLASSES = new Set<Classification>(['inaccuracy', 'mistake', 'blunder', 'miss']);

function motifPoints(m: MotifHit, verdict: MoveVerdict | null): number {
  const base = MOTIF_POINTS[m.type] ?? 0;
  let pts = WEIGHT_SCALED.has(m.type) ? base * m.weight : base * (0.6 + 0.4 * m.weight);
  if (m.type === 'sacrifice' && verdict) {
    if (GOOD_CLASSES.has(verdict.classification)) pts = 62 * (0.6 + 0.4 * m.weight);
    else if (BAD_CLASSES.has(verdict.classification)) pts = 12;
  }
  if (m.type === 'hanging' && verdict && GOOD_CLASSES.has(verdict.classification)) pts = 4;
  // A sacrificial fork (forker can be taken, weight 0.25) supports the
  // sacrifice instead of stealing the spotlight.
  if (m.type === 'fork' && m.weight < 0.4) pts = 24;
  return pts;
}

export function tierOf(score: number): DramaReport['tier'] {
  if (score >= 88) return 5;
  if (score >= 72) return 4;
  if (score >= 55) return 3;
  if (score >= 35) return 2;
  if (score >= 15) return 1;
  return 0;
}

export function computeDrama(facts: MoveFacts, verdict: MoveVerdict | null, ctx: DramaContext): DramaReport {
  const v = verdict && verdict.basis !== 'none' ? verdict : null;
  const ing: Ingredient[] = [];

  // --- Motifs ------------------------------------------------------------------
  const types = new Set(facts.motifs.map((m) => m.type));
  for (const m of facts.motifs) {
    if (m.type === 'check' && (types.has('double-check') || types.has('discovered-check'))) continue;
    if (m.type === 'capture' && types.has('queen-capture')) continue;
    if (m.type === 'promotion' && types.has('underpromotion')) continue;
    const pts = motifPoints(m, v);
    if (pts > 0) ing.push({ key: m.type, primary: m.type, points: pts });
  }

  // --- Verdict -----------------------------------------------------------------
  if (v) {
    let pts = CLASS_POINTS[v.classification] ?? 0;
    if (v.classification === 'blunder') pts += Math.min(20, Math.max(0, (v.winDrop - 25) * 0.5));
    if (v.classification === 'mistake') pts += Math.min(10, Math.max(0, (v.winDrop - 12) * 0.5));
    if (v.classification !== 'book' || !v.openingNew) ing.push({ key: v.classification, primary: v.classification, points: pts });
    if (v.mateFound !== undefined && v.mateFound >= 2 && !facts.isMate) {
      ing.push({ key: `mate-in-${v.mateFound}`, primary: 'mate-threat', points: 45 + (v.mateFound <= 3 ? 12 : 0) });
    }
    if (v.missedMate !== undefined) {
      ing.push({ key: 'missed-mate', primary: v.classification, points: 52 });
    }
    if (v.opening && v.openingNew) {
      ing.push({ key: 'opening', primary: 'opening', points: v.openingNew === 'family' ? 24 : 10 });
    }
  }

  ing.sort((a, b) => b.points - a.points);
  let score = 0;
  if (ing.length > 0) score = ing[0].points + 0.3 * (ing[1]?.points ?? 0) + 0.15 * (ing[2]?.points ?? 0);
  const reasons = ing.map((i) => i.key);

  // --- Context ------------------------------------------------------------------
  const ctxReasons: string[] = [];
  const recent = ctx.recentScores ?? [];
  const lastSix = recent.slice(-6);
  if (score >= 35 && lastSix.length >= 4 && lastSix.every((s) => s < 18)) {
    score += 8;
    ctxReasons.push('out-of-nowhere');
  }
  const motifsHistory = ctx.recentMotifs ?? [];
  if (types.has('check') || types.has('double-check') || types.has('discovered-check')) {
    // Count the mover's own consecutive checking moves before this one.
    let streak = 0;
    for (let i = motifsHistory.length - 2; i >= 0; i -= 2) {
      if (motifsHistory[i].some((t) => CHECKS.has(t))) streak++;
      else break;
    }
    if (streak >= 2) {
      score += Math.min(12, 4 * streak);
      ctxReasons.push('check-storm');
    }
  }
  if (facts.phase === 'endgame' && score >= 30) {
    score += 5;
    ctxReasons.push('endgame');
  }
  if (v && Math.abs(v.winDrop) >= 40 && BAD_CLASSES.has(v.classification)) {
    score += 6;
    ctxReasons.push('swing');
  }
  const clock = ctx.clockMsMover;
  if (clock !== undefined && score >= 20) {
    if (clock < 10000) {
      score *= 1.12;
      ctxReasons.push('time-scramble');
    } else if (clock < 30000) {
      score *= 1.06;
      ctxReasons.push('low-clock');
    }
  }

  if (facts.isMate) score = Math.max(score, 96);
  score = Math.max(0, Math.min(100, Math.round(score)));

  let primary: DramaReport['primary'] = ing.length > 0 && score >= 5 ? ing[0].primary : 'none';
  if (facts.isMate) {
    primary = types.has('smothered-mate') ? 'smothered-mate' : types.has('back-rank-mate') ? 'back-rank-mate' : 'checkmate';
    // Put the mate first in the reasons.
    const i = reasons.indexOf(primary);
    if (i > 0) {
      reasons.splice(i, 1);
      reasons.unshift(primary);
    }
  }

  return {
    score,
    tier: facts.isMate ? 5 : tierOf(score),
    reasons: [...reasons, ...ctxReasons],
    primary,
  };
}
