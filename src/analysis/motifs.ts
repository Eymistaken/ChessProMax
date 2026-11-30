/**
 * Rules-only move understanding: MoveFacts + tactical motifs, synchronously,
 * in well under 5 ms per move (typically 0.3–1.5 ms).
 *
 * chess.js validates the move and reports SAN / game-end states; all
 * geometry (attacks, pins, x-rays, SEE) runs on the small Int8Array board in
 * board.ts.
 *
 * Motif definitions (all from the mover's point of view, judged on the
 * position right after the move, opponent to move):
 *
 * - check / double-check / discovered-check: the opponent king is attacked;
 *   by two pieces; by a piece other than the one that moved.
 * - checkmate, plus smothered-mate (lone knight checker, every king neighbor
 *   occupied by the king's own pieces) and back-rank-mate (king on its first
 *   rank, rook/queen checking along that rank, the squares in front blocked by
 *   its own pieces or covered).
 * - stalemate.
 * - capture, en-passant, queen-capture, first-blood (first capture of a game
 *   that still had all 32 pieces), trade (taking back a minor piece or more
 *   of the same value as the one just captured on this square, or an
 *   equal-value capture the opponent can answer in kind, SEE = 0).
 * - castle-king / castle-queen, promotion (any promotion), underpromotion.
 * - fork / royal-fork / family-fork: the moved piece attacks two or more enemy
 *   pieces worth at least a minor piece (or the king) that it could win
 *   (SEE > 0, i.e. more valuable than the forker or undefended), and the
 *   forker itself cannot be won by the opponent. Exactly one of the three is
 *   emitted per fork: royal = king + queen, family = king + queen + rook (or
 *   four targets including king and queen).
 *   Sacrificial fork: when the forker CAN be taken but the move is a
 *   'sacrifice' and one target is a rook or queen (Nxf7 in the Fried Liver
 *   hitting Qd8 and Rh8), a plain 'fork' with weight 0.25 is added.
 * - pin / absolute-pin / skewer: newly created line tactics of a slider
 *   (not present before the move), filtered to ones that matter: the pinned
 *   piece is a minor or more, the piece behind can really be won if the front
 *   piece moves, and the slider is not simply en prise.
 * - discovered-attack: the move unmasks a slider that now wins material on an
 *   enemy piece (not the king; that is discovered-check).
 * - attack-queen: a new attack on the enemy queen by a less valuable piece (or
 *   one that wins it), when no fork/pin/skewer/discovered attack already covers it.
 * - mate-threat: the mover would have mate in one if it were their turn again,
 *   and did not already have one before the move (no check given).
 * - passed-pawn: a passed pawn pushed to the 6th or 7th rank.
 * - king-walk: a non-castling king move up to the 4th rank or beyond while the
 *   opponent still has a queen or plenty of pieces.
 * - desperado: a doomed piece (en prise and with no safe square to move to)
 *   captures something and is still en prise afterwards. A piece that was
 *   merely attacked but could have retreated is not a desperado.
 * - sacrifice / hanging (see MaterialRisk): let A = best SEE gain for the
 *   opponent right after the move, G = material the move took, T = best SEE
 *   gain the opponent already had before against the mover's OTHER pieces
 *   (the moved piece's own earlier danger does not count: it moved, and A
 *   measures its new square). "sacrifice" when A - G - T >= 2
 *   (material newly offered) AND the move has an active point (check,
 *   capture, promotion, mate threat or a new tactical attack). "hanging" when
 *   A - G >= 2 otherwise: the mover leaves material en prise, either by a
 *   pointless move or by ignoring a threat. Neither one decides between
 *   brilliance and blunder; the engine verdict does.
 *
 * Every hit has focus (the actors), targets (the victims), lines (arrows to
 * draw, from actor to victim) and a 0..1 weight. Hits are sorted by weight,
 * strongest first.
 */

import { Chess, type Move } from 'chess.js';
import type { Color, MaterialRisk, MotifHit, MotifType, MoveFacts, PieceType, Square } from './types.ts';
import {
  BISHOP, KING, KING_TARGETS, KNIGHT, PAWN, QUEEN, RAYS, ROOK, VALUE,
  attackersOf, attacksFrom, bestCapture, epdKey, fileOf, findKing, materialOf,
  parseFen, pieceCount, pinAllows, rankOf, see, slidesAlong, sqIndex, sqName, valueOfType,
  type CaptureThreat, type Side,
} from './board.ts';

const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface PrevMoveInfo {
  from: Square;
  to: Square;
  captured?: PieceType;
}

export interface FactsOptions {
  /**
   * Game history before `fenBefore`, oldest first. Either FENs of the earlier
   * positions, or the moves (UCI like "e2e4" or SAN like "Nf3") played from
   * the standard initial position. Used for threefold repetition and
   * recapture detection. Ignored if it does not lead to `fenBefore`.
   */
  history?: string[];
  /** The previous ply, when the caller knows it (overrides history for recaptures). */
  prevMove?: PrevMoveInfo;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

interface HistoryInfo {
  /** Position keys of the positions before fenBefore (oldest first, excluding fenBefore). */
  keys: string[];
  last?: PrevMoveInfo;
}

let replayCache: { moves: string[]; chess: Chess; keys: string[]; last?: PrevMoveInfo } | null = null;

function applyMoveString(chess: Chess, m: string): PrevMoveInfo | null {
  try {
    const u = UCI_RE.exec(m);
    const mv = u ? chess.move({ from: u[1], to: u[2], promotion: u[3] }) : chess.move(m);
    return { from: mv.from, to: mv.to, captured: mv.captured };
  } catch {
    return null;
  }
}

function boardDiffMove(prevFen: string, fen: string): PrevMoveInfo | undefined {
  const a = parseFen(prevFen);
  const b = parseFen(fen);
  const side: Side = a.turn === 'w' ? 1 : -1;
  const vanished: number[] = [];
  const appeared: number[] = [];
  for (let i = 0; i < 64; i++) {
    if (a.sq[i] === b.sq[i]) continue;
    if (Math.sign(a.sq[i]) === side) vanished.push(i);
    if (Math.sign(b.sq[i]) === side) appeared.push(i);
  }
  let from = -1;
  let to = -1;
  if (vanished.length === 1 && appeared.length === 1) {
    from = vanished[0];
    to = appeared[0];
  } else if (vanished.length === 2 && appeared.length === 2) {
    // Castling: follow the king.
    from = vanished.find((i) => Math.abs(a.sq[i]) === KING) ?? -1;
    to = appeared.find((i) => Math.abs(b.sq[i]) === KING) ?? -1;
  }
  if (from < 0 || to < 0) return undefined;
  let captured: PieceType | undefined;
  if (Math.sign(a.sq[to]) === -side) {
    captured = (['p', 'p', 'n', 'b', 'r', 'q', 'k'] as PieceType[])[Math.abs(a.sq[to])];
  } else if (Math.abs(a.sq[from]) === PAWN && fileOf(from) !== fileOf(to) && a.sq[to] === 0) {
    captured = 'p'; // en passant
  }
  return { from: sqName(from), to: sqName(to), captured };
}

function resolveHistory(history: string[] | undefined, fenBefore: string): HistoryInfo | null {
  if (!history || history.length === 0) return null;
  const target = epdKey(fenBefore);
  if (history[0].includes('/')) {
    const keys = history.map(epdKey);
    return { keys, last: boardDiffMove(history[history.length - 1], fenBefore) };
  }
  // Moves from the standard initial position; replay incrementally.
  let cache = replayCache;
  let reuse = false;
  if (cache && cache.moves.length <= history.length) {
    reuse = true;
    for (let i = cache.moves.length - 1; i >= 0; i--) {
      if (cache.moves[i] !== history[i]) {
        reuse = false;
        break;
      }
    }
  }
  if (!cache || !reuse) {
    cache = { moves: [], chess: new Chess(START_FEN), keys: [] };
  }
  for (let i = cache.moves.length; i < history.length; i++) {
    const beforeKey = epdKey(cache.chess.fen());
    const last = applyMoveString(cache.chess, history[i]);
    if (!last) {
      replayCache = null;
      return null;
    }
    cache.keys.push(beforeKey);
    cache.moves.push(history[i]);
    cache.last = last;
  }
  replayCache = cache;
  if (epdKey(cache.chess.fen()) !== target) return null;
  return { keys: cache.keys.slice(), last: cache.last };
}

// ---------------------------------------------------------------------------
// Facts
// ---------------------------------------------------------------------------

function phaseOf(sq: Int8Array, fullmove: number): MoveFacts['phase'] {
  let pieces = 0;
  let queens = 0;
  for (let i = 0; i < 64; i++) {
    const a = Math.abs(sq[i]);
    if (a >= KNIGHT && a <= QUEEN) pieces++;
    if (a === QUEEN) queens++;
  }
  if (pieces <= 6 || (queens === 0 && pieces <= 8)) return 'endgame';
  if (fullmove <= 10 && pieces >= 12) return 'opening';
  return 'middlegame';
}

function nullMoveFen(fen: string): string {
  const p = fen.split(' ');
  p[1] = p[1] === 'w' ? 'b' : 'w';
  p[3] = '-';
  return p.join(' ');
}

/**
 * Compute MoveFacts for `uci` played in `fenBefore`. Throws if the move is
 * illegal or the FEN invalid.
 */
export function computeFacts(fenBefore: string, uci: string, opts: FactsOptions = {}): MoveFacts {
  const m = UCI_RE.exec(uci.trim());
  if (!m) throw new Error(`Invalid UCI move: ${uci}`);
  const chess = new Chess(fenBefore);
  const color: Color = chess.turn();
  const inCheckBefore = chess.inCheck();
  const sanBefore = chess.moves();
  const legalMovesBefore = sanBefore.length;
  const hadMateInOne = sanBefore.some((s) => s.endsWith('#'));

  let mv: Move;
  try {
    mv = chess.move({ from: m[1], to: m[2], promotion: m[3] });
  } catch {
    // Promotion letter missing for a promoting pawn: default to a queen.
    if (!m[3]) mv = chess.move({ from: m[1], to: m[2], promotion: 'q' });
    else throw new Error(`Illegal move ${uci} in ${fenBefore}`);
  }
  const fenAfter = chess.fen();
  const isCheck = chess.inCheck();
  const isMate = chess.isCheckmate();
  const isStalemate = chess.isStalemate();

  // Everything below is best-effort: once chess.js accepted the move, facts()
  // must not throw (it runs for every move, also in rules-only attract loops).
  let hist: HistoryInfo | null = null;
  try {
    hist = resolveHistory(opts.history, fenBefore);
  } catch {
    hist = null;
  }
  let isDraw = isStalemate || chess.isInsufficientMaterial() || chess.isDrawByFiftyMoves();
  if (!isDraw && hist) {
    const key = epdKey(fenAfter);
    let count = 1;
    if (epdKey(fenBefore) === key) count++;
    for (const k of hist.keys) if (k === key) count++;
    if (count >= 3) isDraw = true;
  }
  const prevMove = opts.prevMove ?? hist?.last;

  const b0 = parseFen(fenBefore);
  const b1 = parseFen(fenAfter);
  const side: Side = color === 'w' ? 1 : -1;

  // Mate threat: would the mover mate in one if it were their move again?
  let mateThreat: { from: number; to: number } | null = null;
  if (!isCheck && !isMate && !isStalemate && !hadMateInOne) {
    try {
      const nc = new Chess(nullMoveFen(fenAfter));
      const mates = nc.moves().filter((s) => s.endsWith('#'));
      if (mates.length > 0) {
        const mm = nc.move(mates[0]);
        mateThreat = { from: sqIndex(mm.from), to: sqIndex(mm.to) };
      }
    } catch {
      mateThreat = null;
    }
  }

  const promotion = mv.promotion as PieceType | undefined;
  const captured = mv.captured as PieceType | undefined;
  const isEnPassant = mv.isEnPassant();
  const isCastle: 'k' | 'q' | null = mv.isKingsideCastle() ? 'k' : mv.isQueensideCastle() ? 'q' : null;

  const ctx: MotifContext = {
    b0: b0.sq,
    b1: b1.sq,
    side,
    from: sqIndex(mv.from),
    to: sqIndex(mv.to),
    piece: mv.piece as PieceType,
    captured,
    capturedSq: isEnPassant ? rankOf(sqIndex(mv.from)) * 8 + fileOf(sqIndex(mv.to)) : sqIndex(mv.to),
    promotion,
    isEnPassant,
    isCastle,
    isCheck,
    isMate,
    isStalemate,
    mateThreat,
    prevMove,
    pieceCountBefore: pieceCount(b0.sq),
  };
  let motifs: MotifHit[] = [];
  let risk: MaterialRisk | undefined;
  try {
    ({ motifs, risk } = detectMotifs(ctx));
  } catch (err) {
    console.error('[analysis] motif detection failed', fenBefore, uci, err);
    motifs = [];
    risk = undefined;
  }

  const matBefore = materialOf(b0.sq);
  const matAfter = materialOf(b1.sq);
  const ply = (b0.fullmove - 1) * 2 + (color === 'w' ? 1 : 2);

  return {
    ply,
    color,
    san: mv.san,
    uci: mv.from + mv.to + (promotion ?? ''),
    from: mv.from,
    to: mv.to,
    piece: mv.piece as PieceType,
    captured,
    promotion,
    isCheck,
    isMate,
    isStalemate,
    isDraw,
    isCastle,
    isEnPassant,
    materialBefore: matBefore,
    materialAfter: matAfter,
    motifs,
    fenBefore,
    fenAfter,
    legalMovesBefore,
    phase: phaseOf(b1.sq, b1.fullmove),
    risk,
    isRecapture: !!(captured && prevMove && prevMove.captured && prevMove.to === mv.to),
    inCheckBefore,
  };
}

// ---------------------------------------------------------------------------
// Motif detection
// ---------------------------------------------------------------------------

interface MotifContext {
  b0: Int8Array;
  b1: Int8Array;
  side: Side;
  from: number;
  to: number;
  piece: PieceType;
  captured?: PieceType;
  capturedSq: number;
  promotion?: PieceType;
  isEnPassant: boolean;
  isCastle: 'k' | 'q' | null;
  isCheck: boolean;
  isMate: boolean;
  isStalemate: boolean;
  mateThreat: { from: number; to: number } | null;
  prevMove?: PrevMoveInfo;
  pieceCountBefore: number;
}

interface LineTactic {
  slider: number;
  front: number;
  back: number;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function mkHit(type: MotifType, focus: number[], targets: number[], lines: Array<[number, number]>, weight: number): MotifHit {
  const uniq = (a: number[]): Square[] => [...new Set(a.filter((s) => s >= 0))].map(sqName);
  return {
    type,
    focus: uniq(focus),
    targets: uniq(targets),
    lines: lines.filter(([a, b]) => a >= 0 && b >= 0 && a !== b).map(([a, b]) => [sqName(a), sqName(b)] as [Square, Square]),
    weight: Math.round(clamp01(weight) * 100) / 100,
  };
}

/** Slider line tactics of `side`: slider, first enemy piece, second enemy piece on the same ray. */
function lineTactics(sq: Int8Array, side: Side): LineTactic[] {
  const out: LineTactic[] = [];
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || Math.sign(p) !== side) continue;
    const a = Math.abs(p);
    if (a !== BISHOP && a !== ROOK && a !== QUEEN) continue;
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(a, d)) continue;
      let front = -1;
      for (const t of RAYS[s][d]) {
        const q = sq[t];
        if (q === 0) continue;
        if (Math.sign(q) === side) break;
        if (front < 0) {
          front = t;
          continue;
        }
        out.push({ slider: s, front, back: t });
        break;
      }
    }
  }
  return out;
}

function seeWithout(sq: Int8Array, removed: number, from: number, to: number): number {
  const copy = sq.slice();
  copy[removed] = 0;
  return see(copy, from, to);
}

/**
 * True if the piece on `s` has no safe square: every pseudo-legal move of it
 * (respecting an absolute pin) loses material by SEE. Defending the piece or
 * blocking the attack is not considered; this is a cheap "trapped" proxy.
 */
function isDoomed(sq: Int8Array, s: number): boolean {
  const p = sq[s];
  const a = Math.abs(p);
  if (p === 0 || a === KING) return false;
  const side = Math.sign(p) as Side;
  const dests: number[] = [];
  if (a === PAWN) {
    const one = s + 8 * side;
    if (one >= 0 && one < 64 && sq[one] === 0) {
      dests.push(one);
      const startRank = side === 1 ? 1 : 6;
      const two = s + 16 * side;
      if (rankOf(s) === startRank && sq[two] === 0) dests.push(two);
    }
    for (const t of attacksFrom(sq, s)) if (sq[t] !== 0 && Math.sign(sq[t]) !== side) dests.push(t);
  } else {
    for (const t of attacksFrom(sq, s)) if (sq[t] === 0 || Math.sign(sq[t]) !== side) dests.push(t);
  }
  for (const t of dests) {
    if (Math.abs(sq[t]) === KING) continue;
    if (!pinAllows(sq, s, t)) continue;
    if (see(sq, s, t) >= 0) return false;
  }
  return true;
}

const MATE_IRRELEVANT = new Set<MotifType>([
  'fork', 'royal-fork', 'family-fork', 'pin', 'absolute-pin', 'skewer', 'discovered-attack',
  'attack-queen', 'mate-threat', 'hanging', 'sacrifice', 'desperado',
]);

function detectMotifs(c: MotifContext): { motifs: MotifHit[]; risk: MaterialRisk } {
  const { b0, b1, side, from, to } = c;
  const oSide = (-side) as Side;
  const hits: MotifHit[] = [];
  const movedCode = Math.abs(b1[to]);
  const oKing = findKing(b1, oSide);
  const checkers = c.isCheck && oKing >= 0 ? attackersOf(b1, oKing, side) : [];

  // Squares of mover pieces that changed place this ply.
  const moved = new Set<number>([to]);
  let rookFrom = -1;
  if (c.isCastle) {
    const r = side === 1 ? 0 : 7;
    const rookTo = r * 8 + (c.isCastle === 'k' ? 5 : 3);
    rookFrom = r * 8 + (c.isCastle === 'k' ? 7 : 0);
    moved.add(rookTo);
  }

  // Opponent capture threats before (as if the opponent were to move) and after.
  const threatBefore: CaptureThreat = bestCapture(b0, oSide);
  const threatAfter: CaptureThreat = c.isMate || c.isStalemate
    ? { gain: 0, target: -1, attacker: -1, perSquare: new Map() }
    : bestCapture(b1, oSide);
  const oGainOn = (s: number): number => threatAfter.perSquare.get(s)?.gain ?? 0;

  // --- Check family -------------------------------------------------------
  if (c.isMate) {
    const lines = checkers.map((s) => [s, oKing] as [number, number]);
    hits.push(mkHit('checkmate', [...checkers, to], [oKing], lines, 1));
    const neighbors = KING_TARGETS[oKing];
    if (checkers.length === 1 && Math.abs(b1[checkers[0]]) === KNIGHT &&
        neighbors.every((s) => Math.sign(b1[s]) === oSide)) {
      hits.push(mkHit('smothered-mate', checkers, [oKing], lines, 1));
    }
    const backRank = oSide === 1 ? 0 : 7;
    if (rankOf(oKing) === backRank) {
      const rankChecker = checkers.find((s) => rankOf(s) === backRank && (Math.abs(b1[s]) === ROOK || Math.abs(b1[s]) === QUEEN));
      const forward = neighbors.filter((s) => rankOf(s) !== backRank);
      const ownBlocked = forward.filter((s) => Math.sign(b1[s]) === oSide).length;
      const allCovered = forward.every((s) => Math.sign(b1[s]) === oSide || attackersOf(b1, s, side).length > 0);
      if (rankChecker !== undefined && allCovered && ownBlocked >= Math.min(2, forward.length)) {
        hits.push(mkHit('back-rank-mate', [rankChecker], [oKing], [[rankChecker, oKing]], 1));
      }
    }
  } else if (c.isCheck) {
    hits.push(mkHit('check', checkers, [oKing], checkers.map((s) => [s, oKing] as [number, number]), 0.25));
  }
  if (checkers.length >= 2) {
    hits.push(mkHit('double-check', checkers, [oKing], checkers.map((s) => [s, oKing] as [number, number]), 0.85));
  }
  const discoveredCheckers = checkers.filter((s) => !moved.has(s));
  if (discoveredCheckers.length > 0) {
    hits.push(mkHit('discovered-check', [...discoveredCheckers, to], [oKing],
      discoveredCheckers.map((s) => [s, oKing] as [number, number]), 0.7));
  }
  if (c.isStalemate) {
    hits.push(mkHit('stalemate', [to], [oKing], [], 0.9));
  }

  // --- Captures -----------------------------------------------------------
  const capturedVal = valueOfType(c.captured);
  const movedVal = valueOfType(c.piece);
  if (c.captured) {
    hits.push(mkHit('capture', [to], [c.capturedSq], [[from, to]], clamp01(0.1 + capturedVal * 0.06)));
    if (c.isEnPassant) hits.push(mkHit('en-passant', [to], [c.capturedSq], [[from, to]], 0.6));
    if (c.pieceCountBefore === 32) hits.push(mkHit('first-blood', [to], [c.capturedSq], [[from, to]], 0.4));
    // A trade is either completed (we take back a piece of the same value as
    // the one just taken from us on this square, whatever recaptures) or
    // offered (an equal-value capture that the opponent can answer in kind).
    const recapture = capturedVal >= 3 && !!(c.prevMove?.captured && c.prevMove.to === sqName(to) &&
      valueOfType(c.prevMove.captured) === capturedVal);
    const evenExchange = capturedVal >= 3 && capturedVal === movedVal && !c.promotion &&
      see(b0, from, to) === 0 && attackersOf(b1, to, oSide).length > 0;
    const isTrade = recapture || evenExchange;
    if (isTrade) hits.push(mkHit('trade', [to], [to], [[from, to]], capturedVal >= 9 ? 0.5 : 0.25));
    if (c.captured === 'q') hits.push(mkHit('queen-capture', [to], [c.capturedSq], [[from, to]], isTrade ? 0.55 : 0.85));
  }

  // --- Castling / promotion -----------------------------------------------
  if (c.isCastle) {
    hits.push(mkHit(c.isCastle === 'k' ? 'castle-king' : 'castle-queen', [...moved], [], [], 0.2));
  }
  if (c.promotion) {
    hits.push(mkHit('promotion', [to], [], [[from, to]], c.promotion === 'q' ? 0.7 : 0.6));
    if (c.promotion !== 'q') hits.push(mkHit('underpromotion', [to], [], [[from, to]], 0.9));
  }

  // --- Forks ----------------------------------------------------------------
  const forkTargets: number[] = [];
  if (movedCode !== 0) {
    for (const t of attacksFrom(b1, to)) {
      const q = b1[t];
      if (q === 0 || Math.sign(q) !== oSide) continue;
      const a = Math.abs(q);
      if (a === KING) forkTargets.push(t);
      else if (a >= KNIGHT && see(b1, to, t) > 0) forkTargets.push(t);
    }
  }
  const forkNonKing = forkTargets.filter((t) => Math.abs(b1[t]) !== KING);
  const forkShape = forkTargets.length >= 2 && forkNonKing.length >= 1;
  const sacrificialFork = forkShape && oGainOn(to) > 0 && forkNonKing.some((t) => VALUE[Math.abs(b1[t])] >= 5);
  if (forkShape && oGainOn(to) <= 0) {
    const kinds = forkTargets.map((t) => Math.abs(b1[t]));
    const hasK = kinds.includes(KING);
    const hasQ = kinds.includes(QUEEN);
    const hasR = kinds.includes(ROOK);
    const lines = forkTargets.map((t) => [to, t] as [number, number]);
    const sumVal = forkNonKing.reduce((s, t) => s + VALUE[Math.abs(b1[t])], 0);
    if (hasK && hasQ && (hasR || forkTargets.length >= 4)) {
      hits.push(mkHit('family-fork', [to], forkTargets, lines, 1));
    } else if (hasK && hasQ) {
      hits.push(mkHit('royal-fork', [to], forkTargets, lines, 0.95));
    } else {
      hits.push(mkHit('fork', [to], forkTargets, lines, 0.45 + sumVal * 0.025 + (hasK ? 0.15 : 0)));
    }
  }

  // --- Pins and skewers (new ones only) -------------------------------------
  const tacticKey = (t: LineTactic): string => `${t.front}:${t.back}`;
  const before = new Set(lineTactics(b0, side).map(tacticKey));
  // Squares already covered by an emitted fork (attack-queen stays quiet for those).
  const victimSquares = new Set<number>(forkShape && oGainOn(to) <= 0 ? forkTargets : []);
  for (const t of lineTactics(b1, side)) {
    if (before.has(tacticKey(t))) continue;
    if (oGainOn(t.slider) > 0) continue; // the slider can simply be taken
    const fa = Math.abs(b1[t.front]);
    const ba = Math.abs(b1[t.back]);
    const line: [number, number] = [t.slider, t.back];
    if (ba === KING) {
      if (fa < KNIGHT) continue;
      hits.push(mkHit('absolute-pin', [t.slider], [t.front, t.back], [line],
        0.5 + (fa === QUEEN ? 0.35 : fa === ROOK ? 0.15 : 0.05)));
      victimSquares.add(t.front);
    } else if (fa === KING) {
      if (ba < KNIGHT || seeWithout(b1, t.front, t.slider, t.back) <= 0) continue;
      hits.push(mkHit('skewer', [t.slider], [t.front, t.back], [line],
        0.65 + (ba === QUEEN ? 0.3 : ba === ROOK ? 0.15 : 0)));
      victimSquares.add(t.front);
      victimSquares.add(t.back);
    } else if (VALUE[ba] > VALUE[fa]) {
      if (fa < KNIGHT || seeWithout(b1, t.front, t.slider, t.back) <= 0) continue;
      hits.push(mkHit('pin', [t.slider], [t.front, t.back], [line],
        0.35 + (ba === QUEEN ? 0.15 : 0.05) + (VALUE[fa] >= VALUE[Math.abs(b1[t.slider])] ? 0.1 : 0)));
      victimSquares.add(t.front);
      victimSquares.add(t.back);
    } else if (VALUE[fa] > VALUE[ba]) {
      if (ba < KNIGHT) continue;
      if (see(b1, t.slider, t.front) <= 0) continue; // front piece is not really forced to move
      if (seeWithout(b1, t.front, t.slider, t.back) <= 0) continue;
      hits.push(mkHit('skewer', [t.slider], [t.front, t.back], [line], 0.55 + (fa === QUEEN ? 0.2 : 0.1)));
      victimSquares.add(t.front);
      victimSquares.add(t.back);
    }
  }

  // --- Discovered attacks ---------------------------------------------------
  const vacated = new Set<number>([from]);
  if (c.isEnPassant) vacated.add(c.capturedSq);
  if (rookFrom >= 0) vacated.add(rookFrom);
  const movedThreat = checkers.includes(to) || forkNonKing.length > 0 ||
    attacksFrom(b1, to).some((t) => Math.sign(b1[t]) === oSide && Math.abs(b1[t]) >= KNIGHT && Math.abs(b1[t]) !== KING && see(b1, to, t) > 0);
  for (let s = 0; s < 64; s++) {
    const p = b1[s];
    if (p === 0 || Math.sign(p) !== side || moved.has(s)) continue;
    const a = Math.abs(p);
    if (a !== BISHOP && a !== ROOK && a !== QUEEN) continue;
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(a, d)) continue;
      let passed = false;
      for (const t of RAYS[s][d]) {
        if (vacated.has(t)) passed = true;
        const q = b1[t];
        if (q === 0) continue;
        if (passed && Math.sign(q) === oSide) {
          const qa = Math.abs(q);
          if (qa !== KING && qa >= KNIGHT && see(b1, s, t) > 0) {
            hits.push(mkHit('discovered-attack', [s, to], [t], [[s, t]], movedThreat ? 0.8 : 0.55));
            victimSquares.add(t);
          }
        }
        break;
      }
    }
  }

  // --- Attack on the queen --------------------------------------------------
  for (let qs = 0; qs < 64; qs++) {
    if (b1[qs] !== QUEEN * oSide || victimSquares.has(qs)) continue;
    const beforeAtk = b0[qs] === QUEEN * oSide ? attackersOf(b0, qs, side) : [];
    const newAtk = attackersOf(b1, qs, side).filter((s) =>
      !beforeAtk.includes(s) && !(s === to && beforeAtk.includes(from)) &&
      (Math.abs(b1[s]) !== QUEEN || see(b1, s, qs) > 0));
    if (newAtk.length > 0) {
      hits.push(mkHit('attack-queen', newAtk, [qs], newAtk.map((s) => [s, qs] as [number, number]),
        Math.abs(b1[newAtk[0]]) <= BISHOP ? 0.55 : 0.45));
    }
  }

  // --- Mate threat ----------------------------------------------------------
  if (c.mateThreat && oKing >= 0) {
    hits.push(mkHit('mate-threat', [c.mateThreat.from], [oKing], [[c.mateThreat.from, c.mateThreat.to]], 0.7));
  }

  // --- Passed pawn push -----------------------------------------------------
  if (c.piece === 'p' && !c.promotion) {
    const relRank = side === 1 ? rankOf(to) : 7 - rankOf(to);
    if (relRank >= 5) {
      const f = fileOf(to);
      let passed = true;
      for (let i = 0; i < 64 && passed; i++) {
        if (b1[i] !== PAWN * oSide) continue;
        if (Math.abs(fileOf(i) - f) > 1) continue;
        if (side === 1 ? rankOf(i) > rankOf(to) : rankOf(i) < rankOf(to)) passed = false;
      }
      if (passed) {
        const promoSq = (side === 1 ? 7 : 0) * 8 + f;
        hits.push(mkHit('passed-pawn', [to], [promoSq], [[to, promoSq]], relRank === 6 ? 0.7 : 0.45));
      }
    }
  }

  // --- King walk ------------------------------------------------------------
  if (c.piece === 'k' && !c.isCastle) {
    const relRank = side === 1 ? rankOf(to) : 7 - rankOf(to);
    if (relRank >= 3) {
      const mat = materialOf(b1);
      const oMat = oSide === 1 ? mat.w : mat.b;
      let oQueen = false;
      let oPawns = 0;
      for (let i = 0; i < 64; i++) {
        if (b1[i] === QUEEN * oSide) oQueen = true;
        if (b1[i] === PAWN * oSide) oPawns++;
      }
      if (oQueen || oMat - oPawns >= 13) {
        hits.push(mkHit('king-walk', [to], [], [[from, to]], relRank >= 5 ? 0.8 : relRank === 4 ? 0.55 : 0.35));
      }
    }
  }

  // --- Material risk: desperado, sacrifice, hanging -------------------------
  const gained = capturedVal + (c.promotion ? valueOfType(c.promotion) - 1 : 0);
  const A = threatAfter.gain;
  const T = threatBefore.gain;
  // Threats that existed before against the mover's OTHER pieces. The moved
  // piece's own earlier danger is not subtracted: it left its square, and its
  // new safety is already measured by A.
  let tOthers = 0;
  for (const [sqr, info] of threatBefore.perSquare) if (sqr !== from && info.gain > tOthers) tOthers = info.gain;
  const movedRisk = threatBefore.perSquare.get(from)?.gain ?? 0;
  const offered = A - gained - tOthers;
  const risk: MaterialRisk = {
    threatAfter: A,
    threatBefore: T,
    gained,
    offered,
    square: threatAfter.target >= 0 ? sqName(threatAfter.target) : undefined,
    attacker: threatAfter.attacker >= 0 ? sqName(threatAfter.attacker) : undefined,
    squareBefore: threatBefore.target >= 0 ? sqName(threatBefore.target) : undefined,
    movedPieceRisk: movedRisk,
  };
  // Desperado: the piece was doomed (en prise with no safe square to go to)
  // and sells itself by capturing something, staying en prise.
  const isDesperado = !!c.captured && movedRisk >= 2 && oGainOn(to) > 0 && isDoomed(b0, from);
  if (isDesperado) {
    hits.push(mkHit('desperado', [to], [c.capturedSq], [[from, to]], 0.5));
  }
  const activeTypes: MotifType[] = ['fork', 'royal-fork', 'family-fork', 'pin', 'absolute-pin', 'skewer',
    'discovered-attack', 'attack-queen', 'discovered-check', 'double-check'];
  const active = c.isCheck || !!c.captured || !!c.promotion || !!c.mateThreat ||
    hits.some((h) => activeTypes.includes(h.type));
  let sacrificed = false;
  if (A > 0 && threatAfter.target >= 0 && !isDesperado) {
    const line: Array<[number, number]> = [[threatAfter.attacker, threatAfter.target]];
    if (offered >= 2 && active) {
      sacrificed = true;
      hits.push(mkHit('sacrifice', [threatAfter.target], [threatAfter.target], line, 0.5 + offered * 0.05));
    } else if (A - gained >= 2) {
      hits.push(mkHit('hanging', [threatAfter.target], [threatAfter.target], line, 0.3 + (A - gained) * 0.05));
    }
  }
  // Sacrificial fork: the forker can be taken, but it is offered on purpose
  // (the move is a sacrifice) and attacks two valuable pieces, e.g. Nxf7 in
  // the Fried Liver hitting Qd8 and Rh8. Always plain 'fork', low weight.
  if (sacrificialFork && sacrificed) {
    hits.push(mkHit('fork', [to], forkTargets, forkTargets.map((t) => [to, t] as [number, number]), 0.25));
  }

  // On checkmate, material-winning tactics are beside the point.
  const final = c.isMate ? hits.filter((h) => !MATE_IRRELEVANT.has(h.type)) : hits;
  final.sort((x, y) => y.weight - x.weight);
  return { motifs: final, risk };
}

/** True if the facts contain a motif of the given type. */
export function hasMotif(facts: MoveFacts, type: MotifType): boolean {
  return facts.motifs.some((m) => m.type === type);
}
