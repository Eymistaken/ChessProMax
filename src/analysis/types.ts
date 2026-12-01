/**
 * Contract between the analysis layer (engine + move understanding) and the
 * rest of the game (renderer, effects director, UI).
 *
 * Everything in here is plain data so it can cross a worker boundary and be
 * persisted with the saved game.
 */

export type Color = 'w' | 'b';
/** Algebraic square, e.g. "e4". */
export type Square = string;
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

/** Chess.com-style move verdicts. */
export type Classification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss'
  | 'forced';

/**
 * Tactical and structural motifs detected synchronously from the rules alone
 * (no engine). The director turns these into effects immediately when the
 * piece lands, before the engine verdict arrives.
 */
export type MotifType =
  | 'check'
  | 'double-check'
  | 'discovered-check'
  | 'checkmate'
  | 'smothered-mate'
  | 'back-rank-mate'
  | 'stalemate'
  | 'capture'
  | 'trade'
  | 'queen-capture'
  | 'en-passant'
  | 'castle-king'
  | 'castle-queen'
  | 'promotion'
  | 'underpromotion'
  | 'fork'
  | 'royal-fork'
  | 'family-fork'
  | 'pin'
  | 'absolute-pin'
  | 'skewer'
  | 'discovered-attack'
  | 'sacrifice'
  | 'hanging'
  | 'attack-queen'
  | 'mate-threat'
  | 'passed-pawn'
  | 'king-walk'
  | 'first-blood'
  | 'desperado';

export interface MotifHit {
  type: MotifType;
  /** Squares of the piece(s) performing the motif (effects center on these). */
  focus: Square[];
  /** Squares of the victims (forked pieces, pinned piece, captured square...). */
  targets: Square[];
  /** Rays to draw, as [from, to] pairs (fork arrows, pin lines, skewer lines). */
  lines: [Square, Square][];
  /** 0..1, how remarkable this instance is. */
  weight: number;
}

export interface Material {
  w: number;
  b: number;
}

/**
 * Static material bookkeeping for a move, in pawns (P=1, N=3, B=3, R=5, Q=9),
 * computed with a legality-aware static exchange evaluation (SEE).
 * Optional extension of the contract (added by the analysis layer).
 */
export interface MaterialRisk {
  /**
   * Best material the opponent could win right after the move with one
   * immediate capture sequence (SEE). Respects check: if the move gives check,
   * only captures that are legal answers to it count. 0 when mated/stalemated.
   */
  threatAfter: number;
  /** Same measure against the mover before the move, as if the opponent were to move. */
  threatBefore: number;
  /** Material the move itself won: captured value plus promotion gain. */
  gained: number;
  /**
   * Net material newly put at risk by the move:
   * threatAfter - gained - (threatBefore against the mover's other pieces,
   * i.e. excluding the piece that moved). >= 2 means the move offered at
   * least a minor piece's worth (minus what it took) that was not already en
   * prise elsewhere.
   */
  offered: number;
  /** Square of the piece the opponent's best capture would take (if any). */
  square?: Square;
  /** Square of the opponent piece that would make that capture (if any). */
  attacker?: Square;
  /** Square of the mover's piece that was most at risk before the move (if any). */
  squareBefore?: Square;
  /** What the opponent could have won by taking the moved piece on its origin square before the move. */
  movedPieceRisk?: number;
}

/** Everything that can be known about a move instantly, without the engine. */
export interface MoveFacts {
  /** 1-based ply index of this move in the game. */
  ply: number;
  color: Color;
  san: string;
  uci: string;
  from: Square;
  to: Square;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  isCheck: boolean;
  isMate: boolean;
  isStalemate: boolean;
  /** Draw by rule right after this move (stalemate, insufficient, 3-fold, 50-move). */
  isDraw: boolean;
  isCastle: 'k' | 'q' | null;
  isEnPassant: boolean;
  /** Material in pawns (P=1, N=3, B=3, R=5, Q=9). */
  materialBefore: Material;
  materialAfter: Material;
  motifs: MotifHit[];
  fenBefore: string;
  fenAfter: string;
  /** Number of legal moves the mover had. 1 => forced. */
  legalMovesBefore: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  /** Optional extension: static exchange bookkeeping (see MaterialRisk). */
  risk?: MaterialRisk;
  /**
   * Optional extension: true when the move captures on the square where the
   * opponent captured on the previous ply (needs history or a previous facts()
   * call on the same analyzer).
   */
  isRecapture?: boolean;
  /** Optional extension: the mover was in check before the move. */
  inCheckBefore?: boolean;
}

/** Engine score, always from WHITE's point of view. */
export type Score = { cp: number } | { mate: number };

export interface EngineLine {
  uci: string;
  san: string;
  score: Score;
  /** Principal variation in UCI. */
  pv: string[];
  depth: number;
}

export interface PositionEval {
  fen: string;
  depth: number;
  /** Ordered best first (MultiPV). */
  lines: EngineLine[];
  /** White's win probability 0..100 (lichess formula). */
  whiteWin: number;
  /** True once the search for this position reached its target. */
  final: boolean;
}

export interface MoveVerdict {
  classification: Classification;
  bestUci: string;
  bestSan: string;
  isBest: boolean;
  /** White POV. */
  evalBefore: Score;
  /** White POV. */
  evalAfter: Score;
  /** Mover POV, 0..100. */
  winBefore: number;
  /** Mover POV, 0..100. */
  winAfter: number;
  /** winBefore - winAfter (mover POV), >= 0 means the mover lost ground. */
  winDrop: number;
  /** Move accuracy 0..100 (lichess move-accuracy formula). */
  accuracy: number;
  /** Set when, after this move, the mover has a forced mate in N. */
  mateFound?: number;
  /** Set when the mover had a forced mate in N before and the move lost it. */
  missedMate?: number;
  opening?: { eco: string; name: string };
  depth: number;
  /** Optional extension: the mover's color. Always set by the analyzer. */
  color?: Color;
  /**
   * Optional extension: what the classification is based on.
   * - 'engine': engine evaluations (normal case).
   * - 'rules': decided without the engine (checkmate, forced move, book move).
   * - 'none': no usable information (engine unavailable, or the request was
   *   superseded before any search finished). The classification is then a
   *   neutral placeholder ('good') and should not be shown to the player.
   */
  basis?: 'engine' | 'rules' | 'none';
  /**
   * Optional extension: set when `opening` is a newly reached name compared
   * with the position before the move. 'family' when the part before ':'
   * changed (e.g. a new opening), 'variation' when only the variation changed.
   */
  openingNew?: 'family' | 'variation';
  /**
   * Optional extension: mover-POV win% gap between the engine's best and
   * second-best move in the position before (same search). Large values mean
   * the best move was the only good one.
   */
  bestGap?: number;
}

export interface DramaContext {
  /** Mover's remaining clock in ms after the move (undefined when untimed). */
  clockMsMover?: number;
  clockMsOpponent?: number;
  /** Drama scores of the previous plies, most recent last. */
  recentScores: number[];
  /**
   * Optional extension: motif types of the previous plies, most recent last.
   * When omitted, the analyzer fills it from the facts() it computed earlier
   * in the same game (matched by FEN), so check sequences are still detected.
   */
  recentMotifs?: MotifType[][];
}

export interface DramaReport {
  /** 0..100. */
  score: number;
  /** 0 quiet, 1 notable, 2 spicy, 3 big, 4 huge, 5 legendary. */
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  /** Machine-readable reasons, strongest first, e.g. ['royal-fork', 'brilliant']. */
  reasons: string[];
  /** Main theme to dramatize. */
  primary: MotifType | Classification | 'opening' | 'none';
}

export interface Analyzer {
  /** Resolves when the engine is loaded and answered `readyok`. */
  ready: Promise<void>;
  /** True if the engine failed to load; facts() and drama() still work. */
  readonly failed: boolean;
  /**
   * Start (or restart) background analysis of the current position. Calls
   * onUpdate with streaming results. Replaces any previous watch.
   */
  watch(fen: string, onUpdate?: (ev: PositionEval) => void): void;
  /** Synchronous, rules-only facts about a move. `uci` like "e2e4" or "e7e8q". */
  facts(fenBefore: string, uci: string, history?: string[]): MoveFacts;
  /** Engine verdict for a move; resolves within ~timeMs (default 900). */
  verdict(facts: MoveFacts, opts?: { timeMs?: number }): Promise<MoveVerdict>;
  /** Combine facts (+ optional verdict) into a drama score. Pure, fast. */
  drama(facts: MoveFacts, verdict: MoveVerdict | null, ctx: DramaContext): DramaReport;
  /** Opening name for a position (by EPD), or null. */
  opening(fen: string): { eco: string; name: string } | null;
  /** Change the search budget (see JUDGE_LEVELS); applies to the next searches. */
  setStrength(o: { verdictDepth: number; minVerdictDepth: number; watchDepth: number; watchTimeMs: number }): void;
  /** Cancel pending searches. */
  stop(): void;
  dispose(): void;
}
