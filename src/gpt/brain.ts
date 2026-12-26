/**
 * The ChatGPT opponent: a parody of a language model playing chess. Nothing
 * here talks to a real language model; Stockfish does the thinking.
 *
 * The game goes the way such games tend to go:
 *  - book: it opens well (Stockfish at a decent level, with a preference for
 *    the Ruy Lopez as White).
 *  - drift: it still plays legal moves, but bad ones. It "develops" its queen,
 *    takes it back home, ignores free material, and starts doubting the
 *    player's perfectly legal moves.
 *  - hallucinate: it loses track of the board. It keeps a wrong picture of
 *    the position in its head (pieces it still believes it has, pieces it
 *    has stopped seeing, a pawn it takes for a rook) and Stockfish plays the
 *    best move on that wrong board. Played on the real board, those moves
 *    break the rules on their own: knights teleport, pawns hop over pieces,
 *    captured queens come back, rooks capture their own pawns.
 *
 * Every position it leaves behind is still a valid chess position (one king
 * each, no pawns on the edge ranks, its own king not left in check), so the
 * rest of the game (rules, Stockfish, the analysis board) keeps working.
 */

import { Chess, type Square } from 'chess.js';
import type { Color, PieceType, Score } from '../analysis/types.ts';
import {
  type BoardMap,
  type Piece,
  VALUE,
  attackersOf,
  blockersOn,
  buildFen,
  cloneBoard,
  countPieces,
  fenOk,
  fileOf,
  fixEdgePawns,
  geometryOk,
  isAttacked,
  kingAttacked,
  kingSquare,
  material,
  other,
  parseFen,
  pseudoSan,
  rankOf,
  sqAt,
} from './position.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EngineLineLite {
  uci: string;
  score?: Score;
}

/** The slice of a UCI engine the brain needs (Stockfish in the app, a fake in tests). */
export interface GptEngine {
  lines(fen: string, o: { multiPv: number; depth: number; timeMs: number; skill?: number }): Promise<EngineLineLite[] | null>;
}

/** What the brain needs to know about a ply of the game. */
export interface PlyLite {
  color: Color;
  from: string;
  to: string;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  san: string;
  fenBefore: string;
  fenAfter: string;
  gpt?: GptPlyInfo;
}

export interface GameLite {
  fen: string;
  startFen: string;
  plies: readonly PlyLite[];
  gptColor: Color;
}

export type Phase = 'book' | 'drift' | 'hallucinate';

export type ForcedKind =
  | 'teleport'
  | 'kangaroo'
  | 'shapeshift'
  | 'transform'
  | 'spawn'
  | 'resurrect'
  | 'selfCapture'
  | 'puppet'
  | 'revert'
  | 'pass';

/** Stored on a ply the ChatGPT opponent made (or broke), and on Evil Gotham's laser moves. */
export interface GptPlyInfo {
  /** The move broke the rules (the position was written over). */
  illegal?: boolean;
  kind?: ForcedKind | 'legal' | 'laser';
  /** It said check (or mate) when there was none. */
  claim?: 'check' | 'mate';
  /** How a rule-breaking move plays out on the board (history steps and the highlights reel). */
  anim?: ForcedAnim;
}

/**
 * The parts of a rule-breaking move its animation needs. 'laser' is Evil
 * Gotham's: his laser took a piece off the board, or put one of his back
 * (evil/brain.ts).
 */
export type ForcedAnim = Pick<ForcedMove, 'from' | 'to' | 'piece' | 'color' | 'realFrom' | 'was' | 'captured' | 'jumped' | 'diff'> & { kind: ForcedKind | 'laser' };

export function animOf(f: ForcedMove): ForcedAnim {
  const { kind, from, to, piece, color, realFrom, was, captured, jumped, diff } = f;
  return { kind, from, to, piece, color, realFrom, was, captured, jumped, diff };
}

export interface Delusion {
  kind: 'ghost' | 'swap' | 'blind';
  sq: string;
  /** ghost: the piece it believes is there; swap: what it takes its piece on `sq` for. */
  type?: PieceType;
  /** ghost: where that piece really is (it forgot that the piece moved). */
  origin?: string;
  why?: 'zombie' | 'stale' | 'phantom' | 'summary';
  /** blind: the color of the piece it stopped seeing (with `type`), so the delusion ends when another piece stands there. */
  color?: Color;
  /** GPT move number when it started. */
  born: number;
}

export interface GptState {
  v: 1;
  /** GPT move numbers where the phases begin. */
  driftAt: number;
  halluAt: number;
  /** Moves it has made (its turns, passes included). */
  moves: number;
  /** "Context window" in use, 0..CONTEXT_MAX (cosmetic, but drives the summary and the reset). */
  tokens: number;
  delusions: Delusion[];
  /** How often each event happened (variety: rare ones are preferred). */
  used: Record<string, number>;
  objections: number;
  lastObjection: number;
  claimedMate: boolean;
  summarized: boolean;
  contextResets: number;
  /** Square its queen left on its last move (for "undeveloping" it). */
  queenFrom: string | null;
  queenTo: string | null;
  forced: number;
  /** What kind of game this one is (different every game). */
  flavor: Flavor;
}

/**
 * Every game gets its own mix, so no two games replay the same story: an
 * opening repertoire, which kinds of nonsense it leans toward (and which it
 * hardly does), which habits it has this time, how touchy it is about the
 * player's moves and how fast it loses the plot.
 */
export interface Flavor {
  /** Index into the repertoires of its color. */
  opening: number;
  /** Weight per kind of rule-breaking move and per kind of delusion. */
  kinds: Record<string, number>;
  /** Habits on for this game (see QUIRKS). */
  quirks: string[];
  /** How often it objects to the player's moves (multiplier). */
  touchy: number;
  /** How often it breaks the rules once it does (multiplier). */
  chaos: number;
  /** How much it talks beyond the move itself (multiplier). */
  chatty: number;
}

/** Habits a game may or may not have, with the chance that it does. */
const QUIRKS: Record<string, number> = {
  queenDev: 0.55,
  undevelop: 0.5,
  ignore: 0.7,
  pass: 0.6,
  puppet: 0.55,
  revert: 0.5,
  offboard: 0.5,
  regenerate: 0.5,
  citation: 0.5,
  evalClaim: 0.6,
  summary: 0.65,
  fakeMate: 0.55,
  fakeCheck: 0.85,
  inCheck: 0.6,
  queenLost: 0.75,
};

const KIND_KEYS = ['teleport', 'kangaroo', 'shapeshift', 'transform', 'spawn', 'resurrect', 'selfCapture', 'd:stale', 'd:zombie', 'd:phantom', 'd:swap', 'd:blindEnemy', 'd:blindOwn'];

export function newFlavor(rng: Rng = Math.random): Flavor {
  const steps = [0.3, 0.6, 1, 1, 1.5, 2.2];
  const kinds: Record<string, number> = {};
  for (const k of KIND_KEYS) kinds[k] = steps[Math.floor(rng() * steps.length)];
  const quirks = Object.entries(QUIRKS).filter(([, p]) => rng() < p).map(([k]) => k);
  return {
    opening: Math.floor(rng() * 1000),
    kinds,
    quirks,
    touchy: 0.35 + rng() * 1.15,
    chaos: 0.75 + rng() * 0.5,
    chatty: 0.6 + rng() * 0.8,
  };
}

export type TalkKey =
  | 'book'
  | 'bookNamed'
  | 'solid'
  | 'castle'
  | 'capture'
  | 'drift'
  | 'queenDev'
  | 'undevelop'
  | 'ignore'
  | 'teleport'
  | 'kangaroo'
  | 'shapeshift'
  | 'transform'
  | 'spawn'
  | 'resurrect'
  | 'selfCapture'
  | 'puppet'
  | 'revert'
  | 'pass'
  | 'check'
  | 'fakeCheck'
  | 'fakeMate'
  | 'afterFakeMate'
  | 'cope'
  | 'queenLost'
  | 'summary'
  | 'contextFull'
  | 'offboard'
  | 'regenerate'
  | 'evalClaim'
  | 'citation'
  | 'objectKing'
  | 'objectQueen'
  | 'objectKnight'
  | 'objectCastle'
  | 'objectEnPassant'
  | 'objectPromotion'
  | 'objectQueenCapture'
  | 'objectGeneric'
  | 'concede'
  | 'takebackAck'
  | 'inCheck'
  | 'mated'
  | 'won'
  | 'drawYes'
  | 'drawNo'
  | 'resigned'
  | 'hello';

export interface Talk {
  key: TalkKey;
  vars?: Record<string, string | number>;
}

export interface LegalMove {
  from: string;
  to: string;
  promotion?: PieceType;
}

export interface ForcedMove {
  kind: ForcedKind;
  /** Square the piece is said to come from (a spawn's claimed square is empty). */
  from: string;
  to: string;
  /** The piece that ends up on `to`. */
  piece: PieceType;
  color: Color;
  /** Square the piece really leaves (null: it appears out of nowhere). */
  realFrom: string | null;
  /** Its type before the move, when it changed on the way. */
  was?: PieceType;
  captured?: Piece & { sq: string };
  /** Occupied squares it jumped over. */
  jumped: string[];
  /** For revert/puppet: every square that changed, before and after. */
  diff?: { sq: string; before: Piece | null; after: Piece | null }[];
  fenBefore: string;
  fenAfter: string;
  san: string;
  givesCheck: boolean;
  mate: boolean;
}

export interface Objection {
  key: TalkKey;
  vars: Record<string, string | number>;
  /** ask: the player answers; revert: it moves the player's piece back itself. */
  mode: 'ask' | 'revert';
}

export interface GptPlan {
  legal?: LegalMove;
  forced?: ForcedMove;
  /** Lines it says with the move. */
  talk: Talk[];
  /** Lines it says after the move has been played. */
  after: Talk[];
  claim?: 'check' | 'mate';
  /** Presentation only: it first names an off-board square, then corrects itself. */
  offboard?: string;
  /** Presentation only: it shows a different move first, then regenerates. */
  regenerate?: LegalMove;
  /** For the move list and the animations. */
  kind: ForcedKind | 'legal';
  phase: Phase;
}

export const CONTEXT_MAX = 8192;

/**
 * Openings it knows. In the book phase it plays the first move of its
 * repertoire that is legal, not played yet and not losing; `key` is the move
 * at which it names the opening.
 */
interface Repertoire {
  name: string;
  key: string;
  moves: string[];
  weight: number;
  /** How much worse than Stockfish's best a move may be (centipawns). */
  slack?: number;
  /** Black: White's first moves it answers ('e4', or 'other'). */
  vs?: 'e4' | 'other';
  /** The opponent's moves that must have been played for the name to be right. */
  requires?: string[];
}

const REPERTOIRES: Record<Color, Repertoire[]> = {
  w: [
    // The Ruy Lopez, the way it went in the famous game.
    { name: 'Ruy Lopez', key: 'f1b5', moves: ['e2e4', 'g1f3', 'f1b5', 'e1g1', 'b1c3', 'h2h3', 'd2d4', 'f1e1'], weight: 1, requires: ['e7e5', 'b8c6'] },
    { name: 'Italian Game', key: 'f1c4', moves: ['e2e4', 'g1f3', 'f1c4', 'c2c3', 'd2d3', 'e1g1', 'h2h3', 'f1e1'], weight: 1, requires: ['e7e5', 'b8c6'] },
    { name: 'Scotch Game', key: 'd2d4', moves: ['e2e4', 'g1f3', 'd2d4', 'f3d4', 'b1c3', 'f1c4', 'e1g1'], weight: 0.8, requires: ['e7e5', 'b8c6'] },
    { name: 'London System', key: 'c1f4', moves: ['d2d4', 'c1f4', 'e2e3', 'g1f3', 'f1d3', 'b1d2', 'c2c3', 'e1g1'], weight: 1 },
    { name: "Queen's Gambit", key: 'c2c4', moves: ['d2d4', 'c2c4', 'b1c3', 'c1g5', 'e2e3', 'g1f3', 'f1d3', 'e1g1'], weight: 1, requires: ['d7d5'] },
    { name: 'English Opening', key: 'c2c4', moves: ['c2c4', 'b1c3', 'g2g3', 'f1g2', 'g1f3', 'e1g1', 'd2d3'], weight: 0.7 },
    { name: 'Bongcloud Attack', key: 'e1e2', moves: ['e2e4', 'e1e2', 'g1f3', 'd2d3', 'b1c3', 'c1e3'], weight: 0.12, slack: 400 },
  ],
  b: [
    { name: 'Two Knights Defense', key: 'g8f6', moves: ['e7e5', 'b8c6', 'g8f6', 'f8c5', 'e8g8', 'd7d6', 'h7h6'], weight: 1, vs: 'e4', requires: ['e2e4', 'g1f3', 'f1c4'] },
    { name: 'Sicilian Defense', key: 'c7c5', moves: ['c7c5', 'd7d6', 'g8f6', 'a7a6', 'e7e5', 'f8e7', 'e8g8'], weight: 1, vs: 'e4', requires: ['e2e4'] },
    { name: 'French Defense', key: 'e7e6', moves: ['e7e6', 'd7d5', 'g8f6', 'f8e7', 'e8g8', 'c7c5', 'b8c6'], weight: 0.8, vs: 'e4', requires: ['e2e4'] },
    { name: 'Caro-Kann Defense', key: 'c7c6', moves: ['c7c6', 'd7d5', 'c8f5', 'e7e6', 'g8f6', 'b8d7', 'f8e7'], weight: 0.8, vs: 'e4', requires: ['e2e4'] },
    { name: 'Scandinavian Defense', key: 'd8d5', moves: ['d7d5', 'd8d5', 'd5a5', 'g8f6', 'c8f5', 'c7c6', 'e7e6'], weight: 0.6, vs: 'e4', requires: ['e2e4'] },
    { name: 'Bongcloud Defense', key: 'e8e7', moves: ['e7e5', 'e8e7', 'b8c6', 'g8f6', 'd7d6'], weight: 0.1, slack: 400, vs: 'e4' },
    { name: "King's Indian Defense", key: 'g7g6', moves: ['g8f6', 'g7g6', 'f8g7', 'd7d6', 'e8g8', 'e7e5', 'b8c6'], weight: 1, vs: 'other' },
    { name: "Queen's Gambit Declined", key: 'e7e6', moves: ['d7d5', 'e7e6', 'g8f6', 'f8e7', 'e8g8', 'b8d7', 'c7c6'], weight: 1, vs: 'other', requires: ['d2d4', 'c2c4'] },
  ],
};

/** Its repertoire for this game; Black's depends on White's first move. */
function repertoireOf(color: Color, pick: number, firstMove?: string): Repertoire {
  const vs = firstMove === 'e2e4' ? 'e4' : 'other';
  const list = REPERTOIRES[color].filter((r) => color === 'w' || !r.vs || r.vs === vs);
  const total = list.reduce((a, r) => a + r.weight, 0);
  let x = ((pick % 1000) / 1000) * total;
  for (const r of list) {
    x -= r.weight;
    if (x < 0) return r;
  }
  return list[0];
}

type Rng = () => number;

export function newState(rng: Rng = Math.random): GptState {
  // When it starts playing badly, and when it starts seeing things, differ from game to game.
  const driftAt = 4 + Math.floor(rng() * 5);
  return {
    v: 1,
    driftAt,
    halluAt: driftAt + 3 + Math.floor(rng() * 5),
    moves: 0,
    tokens: 600 + Math.floor(rng() * 300),
    delusions: [],
    used: {},
    objections: 0,
    lastObjection: -99,
    claimedMate: false,
    summarized: false,
    contextResets: 0,
    queenFrom: null,
    queenTo: null,
    forced: 0,
    flavor: newFlavor(rng),
  };
}

export function restoreState(s: unknown): GptState {
  const def = newState();
  if (!s || typeof s !== 'object') return def;
  const o = s as Partial<GptState>;
  const flavor = o.flavor && typeof o.flavor === 'object' && Array.isArray(o.flavor.quirks) ? { ...def.flavor, ...o.flavor } : def.flavor;
  return { ...def, ...o, delusions: Array.isArray(o.delusions) ? o.delusions : [], used: { ...(o.used ?? {}) }, flavor, v: 1 };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const legalCache = new Map<string, ReturnType<typeof computeLegal>>();

function computeLegal(fen: string) {
  try {
    return new Chess(fen).moves({ verbose: true });
  } catch {
    return [];
  }
}

/** Legal moves of a position (memoized: the same few positions are asked about many times per turn). */
function legalMoves(fen: string) {
  let m = legalCache.get(fen);
  if (!m) {
    m = computeLegal(fen);
    if (legalCache.size > 256) legalCache.delete(legalCache.keys().next().value!);
    legalCache.set(fen, m);
  }
  return m;
}

function isLegal(fen: string, m: LegalMove): boolean {
  return legalMoves(fen).some((x) => x.from === m.from && x.to === m.to && (!m.promotion || x.promotion === m.promotion));
}

function uciMove(uci: string): LegalMove {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as PieceType | undefined) || undefined };
}

function stmCp(score: Score | undefined, stm: Color): number {
  if (!score) return 0;
  const sign = stm === 'w' ? 1 : -1;
  if ('mate' in score) return sign * (score.mate > 0 ? 100000 - score.mate * 100 : -100000 - score.mate * 100);
  return sign * score.cp;
}

function pickWeighted<T>(items: T[], weight: (t: T) => number, rng: Rng): T | null {
  const ws = items.map((i) => Math.max(0, weight(i)));
  const total = ws.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return items[0] ?? null;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1] ?? null;
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The side to move's material lead in pawns. */
function lead(board: BoardMap, color: Color): number {
  const m = material(board);
  return m[color] - m[other(color)];
}

function sanOf(fen: string, m: LegalMove): string {
  try {
    return new Chess(fen).move({ from: m.from, to: m.to, promotion: m.promotion ?? 'q' }).san;
  } catch {
    return `${m.from}${m.to}`;
  }
}

function flipTurn(fen: string): string {
  const p = parseFen(fen);
  p.turn = other(p.turn);
  p.ep = '-';
  return buildFen(p);
}

// ---------------------------------------------------------------------------
// The brain
// ---------------------------------------------------------------------------

export class GptBrain {
  state: GptState;
  private rng: Rng;

  constructor(state?: GptState, rng: Rng = Math.random) {
    this.rng = rng;
    this.state = state ?? newState(rng);
  }

  /** Phase for its next move. */
  phase(): Phase {
    const n = this.state.moves + 1;
    if (n >= this.state.halluAt) return 'hallucinate';
    if (n >= this.state.driftAt) return 'drift';
    return 'book';
  }

  /** Context window use, 0..1 (shown in the chat panel). */
  get context(): number {
    return Math.max(0, Math.min(1, this.state.tokens / CONTEXT_MAX));
  }

  private bump(key: string): void {
    this.state.used[key] = (this.state.used[key] ?? 0) + 1;
  }

  private uses(key: string): number {
    return this.state.used[key] ?? 0;
  }

  /** Rare things first: weight falls with how often an event already happened (and with this game's taste for it). */
  private fresh(key: string, base = 1): number {
    return (base * (this.state.flavor.kinds[key] ?? 1)) / (1 + this.uses(key) * 1.6);
  }

  /** A habit this game has. */
  private quirk(name: string): boolean {
    return this.state.flavor.quirks.includes(name);
  }

  /** An optional line, more often in a talkative game. */
  private chatty(p: number): boolean {
    return this.chance(Math.min(1, p * this.state.flavor.chatty));
  }

  private chance(p: number): boolean {
    return this.rng() < p;
  }

  private spend(tokens: number): void {
    this.state.tokens += tokens;
  }

  // ------------------------------------------------------------------
  // Objections to the player's legal move
  // ------------------------------------------------------------------

  /**
   * Whether it refuses to accept the player's last move. Only after the
   * opening, not too often, and never twice in a row.
   */
  objection(g: GameLite): Objection | null {
    const s = this.state;
    const ph = this.phase();
    if (ph === 'book') return null;
    const last = g.plies[g.plies.length - 1];
    if (!last || last.color === g.gptColor) return null;
    if (s.objections >= 5 || s.moves - s.lastObjection < 4) return null;
    // A player in check had no choice: arguing about the only moves would be cruel.
    const before = new Chess(last.fenBefore);
    if (before.inCheck() && this.rng() < 0.7) return null;
    const human = last.color;
    const backRank = human === 'w' ? 0 : 7;
    const dr = rankOf(last.to) - rankOf(last.from);
    const towardHome = human === 'w' ? dr < 0 : dr > 0;
    const castle = last.piece === 'k' && Math.abs(fileOf(last.to) - fileOf(last.from)) === 2;
    const enPassant = last.piece === 'p' && !!last.captured && !new Chess(last.fenBefore).get(last.to as Square);
    let key: TalkKey | null = null;
    let p = 0;
    const vars: Record<string, string | number> = { san: last.san, from: last.from, to: last.to };
    if (enPassant) {
      key = 'objectEnPassant';
      p = 0.9;
    } else if (last.promotion) {
      key = 'objectPromotion';
      vars.piece = last.promotion;
      p = 0.6;
    } else if (castle) {
      key = 'objectCastle';
      p = 0.45;
    } else if (last.captured === 'q') {
      key = 'objectQueenCapture';
      p = 0.55;
    } else if (last.piece === 'k' && rankOf(last.from) === backRank && rankOf(last.to) !== backRank) {
      key = 'objectKing';
      p = this.uses('objectKing') ? 0.4 : 0.7;
    } else if (last.piece === 'q' && towardHome) {
      key = 'objectQueen';
      p = this.uses('objectQueen') ? 0.35 : 0.65;
    } else if (last.piece === 'k') {
      key = 'objectKing';
      p = 0.25;
    } else if (last.piece === 'n') {
      key = 'objectKnight';
      p = 0.12;
    } else if (last.piece === 'q') {
      key = 'objectQueen';
      vars.backwards = 0;
      p = 0.08;
    } else {
      key = 'objectGeneric';
      p = 0.04;
    }
    if (ph === 'drift') p *= 0.85;
    if (!key || !this.chance(Math.min(0.95, p * s.flavor.touchy))) return null;
    // The second time around it may just put the piece back itself.
    const revert = this.quirk('revert') && ph === 'hallucinate' && s.objections >= 1 && this.chance(0.4) && this.uses('revert') < 2;
    s.objections++;
    s.lastObjection = s.moves;
    this.bump(key);
    this.spend(380);
    return { key, vars, mode: revert ? 'revert' : 'ask' };
  }

  /** It moves the player's last move back as its own move. */
  revertMove(g: GameLite): ForcedMove | null {
    const last = g.plies[g.plies.length - 1];
    if (!last || last.color === g.gptColor) return null;
    const before = parseFen(g.fen);
    const after = parseFen(last.fenBefore);
    if (kingAttacked(after.board, g.gptColor)) return null;
    if (legalMoves(last.fenBefore).length === 0) return null;
    const diff = diffBoards(before.board, after.board);
    const fenAfter = buildFen({ ...after, half: 0, full: before.full + (g.gptColor === 'b' ? 1 : 0) });
    if (!fenOk(fenAfter)) return null;
    this.bump('revert');
    return {
      kind: 'revert',
      from: last.to,
      to: last.from,
      piece: last.piece,
      color: last.color,
      realFrom: last.to,
      jumped: [],
      diff,
      fenBefore: g.fen,
      fenAfter,
      san: `${last.piece === 'p' ? '' : last.piece.toUpperCase()}${last.from}`,
      givesCheck: false,
      mate: false,
    };
  }

  // ------------------------------------------------------------------
  // Its move
  // ------------------------------------------------------------------

  async plan(g: GameLite, engine: GptEngine | null): Promise<GptPlan | null> {
    const s = this.state;
    const ph = this.phase();
    const fen = g.fen;
    const me = g.gptColor;
    const real = parseFen(fen);
    if (real.turn !== me) return null;
    const legal = legalMoves(fen);
    if (legal.length === 0) return null;
    const inCheck = new Chess(fen).inCheck();
    this.syncDelusions(g);

    const talk: Talk[] = [];
    const after: Talk[] = [];
    // Lines about what just happened.
    const last = g.plies[g.plies.length - 1];
    if (last && last.color !== me && last.captured === 'q' && this.quirk('queenLost') && this.chatty(0.8)) talk.push({ key: 'queenLost' });
    if (s.claimedMate && this.uses('afterFakeMate') === 0) {
      talk.push({ key: 'afterFakeMate' });
      this.bump('afterFakeMate');
    }
    if (inCheck && this.quirk('inCheck') && this.chatty(0.3)) talk.push({ key: 'inCheck' });

    let plan: GptPlan | null = null;
    if (ph === 'hallucinate') plan = await this.hallucinateTurn(g, engine);
    if (!plan && ph !== 'book') plan = this.specialTurn(g, inCheck, ph);
    if (!plan && ph === 'book') plan = await this.bookMove(g, engine);
    if (!plan) plan = await this.driftMove(g, engine, ph);
    if (!plan) {
      const m = legal[Math.floor(this.rng() * legal.length)];
      plan = this.legalPlan(fen, { from: m.from, to: m.to, promotion: m.promotion as PieceType | undefined }, 'drift', ph);
    }
    plan.talk.unshift(...talk);
    plan.after.push(...after);
    this.decorate(g, plan);
    this.commit(g, plan);
    return plan;
  }

  /** Talk and claims that ride along with any move. */
  private decorate(g: GameLite, plan: GptPlan): void {
    const s = this.state;
    const me = g.gptColor;
    const fenAfter = plan.forced ? plan.forced.fenAfter : (() => {
      const c = new Chess(g.fen);
      c.move({ from: plan.legal!.from, to: plan.legal!.to, promotion: plan.legal!.promotion ?? 'q' });
      return c.fen();
    })();
    const c = new Chess(fenAfter);
    const realCheck = c.inCheck() && c.turn() !== me;
    const mate = c.isCheckmate();
    const ph = plan.phase;
    const theirKing = kingSquare(parseFen(fenAfter).board, other(me)) ?? '';
    if (mate) {
      plan.after.push({ key: 'won' });
      return;
    }
    if (realCheck) {
      if (ph === 'hallucinate' && this.quirk('fakeMate') && !s.claimedMate && s.moves >= s.halluAt + 2 && this.chance(0.35)) {
        plan.claim = 'mate';
        s.claimedMate = true;
        plan.after.push({ key: 'fakeMate' });
        this.bump('fakeMate');
      } else if (this.chance(0.6)) plan.after.push({ key: 'check', vars: { king: theirKing } });
    } else if (ph !== 'book' && plan.kind !== 'pass' && plan.kind !== 'revert' && plan.kind !== 'puppet') {
      const p = ph === 'hallucinate' ? 0.2 : 0.09;
      if (this.quirk('fakeCheck') && this.chatty(p * (1 / (1 + this.uses('fakeCheck') * 0.5)))) {
        plan.claim = 'check';
        plan.after.push({ key: 'fakeCheck', vars: { king: theirKing } });
        this.bump('fakeCheck');
      }
    }
    // Losing badly, it explains why this is fine.
    const behind = -lead(parseFen(fenAfter).board, me);
    if (ph !== 'book' && behind >= 5 && this.quirk('evalClaim') && this.chatty(0.25)) {
      plan.after.push({ key: this.chance(0.5) ? 'cope' : 'evalClaim', vars: { eval: (1.2 + this.rng() * 2.6).toFixed(1) } });
    }
    if (ph === 'hallucinate' && plan.forced && this.quirk('citation') && this.chatty(0.2) && this.uses('citation') < 3) {
      plan.after.push({ key: 'citation', vars: { article: `${3 + Math.floor(this.rng() * 7)}.${1 + Math.floor(this.rng() * 9)}(${'abcde'[Math.floor(this.rng() * 5)]})` } });
      this.bump('citation');
    }
    // Presentation flourishes.
    if (ph === 'hallucinate' && this.quirk('offboard') && plan.kind !== 'pass' && plan.kind !== 'revert' && plan.kind !== 'puppet' && !plan.offboard && this.chance(0.12 / (1 + this.uses('offboard')))) {
      const to = plan.forced ? plan.forced.to : plan.legal!.to;
      const off = offboardSquare(to, me, this.rng);
      if (off) {
        plan.offboard = off;
        plan.talk.unshift({ key: 'offboard', vars: { bad: off, sq: to } });
        this.bump('offboard');
      }
    } else if (ph !== 'book' && this.quirk('regenerate') && plan.kind !== 'pass' && plan.kind !== 'revert' && this.chance(0.1 / (1 + this.uses('regenerate')))) {
      const alt = legalMoves(g.fen).filter((m) => !(plan.legal && m.from === plan.legal.from && m.to === plan.legal.to));
      if (alt.length) {
        const m = alt[Math.floor(this.rng() * alt.length)];
        plan.regenerate = { from: m.from, to: m.to };
        plan.talk.unshift({ key: 'regenerate' });
        this.bump('regenerate');
      }
    }
  }

  /** Bookkeeping once the plan is final. */
  private commit(g: GameLite, plan: GptPlan): void {
    const s = this.state;
    s.moves++;
    this.spend(170 + Math.floor(this.rng() * 230) + plan.talk.length * 70 + (plan.forced ? 150 : 0));
    if (plan.forced) {
      s.forced++;
      this.bump(plan.forced.kind);
    }
    const m = plan.forced ?? plan.legal;
    const piece = plan.forced ? plan.forced.piece : new Chess(g.fen).get(plan.legal!.from as Square)?.type;
    if (m && piece === 'q' && (!plan.forced || plan.forced.realFrom)) {
      s.queenFrom = plan.forced ? plan.forced.realFrom : plan.legal!.from;
      s.queenTo = m.to;
    } else {
      s.queenFrom = s.queenTo = null;
    }
    // The context window: once it is nearly full it "summarizes" the game
    // (wrongly), and when it is full it forgets where things were.
    if (!s.summarized && this.quirk('summary') && this.context >= 0.72 && this.phase() === 'hallucinate') {
      s.summarized = true;
      plan.after.push({ key: 'summary', vars: this.summaryVars(g) });
      this.summaryDelusions(g);
      this.spend(500);
    } else if (this.context >= 1) {
      s.contextResets++;
      s.tokens = Math.round(CONTEXT_MAX * (0.15 + this.rng() * 0.12));
      if (s.contextResets <= 2) plan.after.push({ key: 'contextFull' });
      // Forgetting: everything it moved recently is remembered where it was.
      this.addDelusion(g, 'stale');
      this.addDelusion(g, 'stale');
    }
  }

  private legalPlan(fen: string, m: LegalMove, style: TalkKey, phase: Phase, vars: Record<string, string | number> = {}): GptPlan {
    const san = sanOf(fen, m);
    return { legal: m, talk: [{ key: style, vars: { san, ...vars } }], after: [], kind: 'legal', phase };
  }

  // ------------------------------------------------------------------
  // Book: a real opening, decently played
  // ------------------------------------------------------------------

  private async bookMove(g: GameLite, engine: GptEngine | null): Promise<GptPlan | null> {
    const me = g.gptColor;
    const fen = g.fen;
    const standard = g.startFen.split(' ')[0] === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
    const first = g.plies.find((p) => p.color === 'w');
    const rep = repertoireOf(me, this.state.flavor.opening, first ? first.from + first.to : undefined);
    const lines = engine ? await engine.lines(fen, { multiPv: 8, depth: 9, timeMs: 500, skill: 14 }) : null;
    const good = (lines ?? []).filter((l) => l.uci && isLegal(fen, uciMove(l.uci)));
    const best = good[0];
    // A move the engine did not list is fine when its whole list is close together (quiet positions),
    // or when the repertoire does not care (the Bongcloud).
    const worst = good.length ? stmCp(best.score, me) - stmCp(good[good.length - 1].score, me) : 0;
    const unlistedOk = (rep.slack ?? 70) >= 300 || (good.length >= 8 && worst <= 25);
    if (standard) {
      // The first move of its repertoire that is still to be played, legal, and not a blunder.
      const played = new Set(g.plies.filter((p) => p.color === me).map((p) => p.from + p.to));
      for (const wanted of rep.moves) {
        if (played.has(wanted) || !isLegal(fen, uciMove(wanted))) continue;
        const mine = good.find((l) => l.uci === wanted);
        const loss = best && mine ? stmCp(best.score, me) - stmCp(mine.score, me) : best && !unlistedOk ? Infinity : 0;
        if (good.length && loss > (rep.slack ?? 70)) continue;
        const castle = wanted === 'e1g1' || wanted === 'e8g8';
        // It names the opening only when the moves on the board really are that opening.
        const theirs = new Set(g.plies.filter((p) => p.color !== me).map((p) => p.from + p.to));
        const named = (rep.requires ?? []).every((m) => theirs.has(m));
        if (wanted === rep.key && named && this.uses('bookNamed') === 0) {
          this.bump('bookNamed');
          return this.legalPlan(fen, uciMove(wanted), 'bookNamed', 'book', { opening: rep.name });
        }
        return this.legalPlan(fen, uciMove(wanted), castle ? 'castle' : 'book', 'book');
      }
    }
    if (good.length) {
      // Out of its book: one of the engine's good moves (not always the same one).
      const bestCp = stmCp(best.score, me);
      const close = good.filter((l) => bestCp - stmCp(l.score, me) <= 35);
      const m = uciMove(close[Math.floor(this.rng() * close.length)].uci);
      const cap = !!new Chess(fen).get(m.to as Square);
      return this.legalPlan(fen, m, cap ? 'capture' : 'solid', 'book');
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Drift: legal moves, chosen badly
  // ------------------------------------------------------------------

  private async driftMove(g: GameLite, engine: GptEngine | null, ph: Phase): Promise<GptPlan | null> {
    const s = this.state;
    const fen = g.fen;
    const me = g.gptColor;
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    if (!legal.length) return null;
    const lines = engine ? await engine.lines(fen, { multiPv: 8, depth: 6, timeMs: 380, skill: 20 }) : null;
    const cands = (lines ?? []).filter((l) => l.uci && isLegal(fen, uciMove(l.uci)));
    const bestCp = cands.length ? stmCp(cands[0].score, me) : 0;
    const lossOf = (uci: string) => {
      const l = cands.find((x) => x.uci === uci);
      return l ? bestCp - stmCp(l.score, me) : 400;
    };
    // Take the queen back home ("undeveloping").
    if (this.quirk('undevelop') && s.queenFrom && s.queenTo && this.chance(ph === 'drift' ? 0.45 : 0.3)) {
      const back = legal.find((m) => m.from === s.queenTo && m.to === s.queenFrom && !m.captured);
      if (back) return this.legalPlan(fen, { from: back.from, to: back.to }, 'undevelop', ph);
    }
    // "I'm developing my queen."
    const queenMoves = legal.filter((m) => m.piece === 'q' && !m.captured && lossOf(m.from + m.to) < 450);
    if (this.quirk('queenDev') && queenMoves.length && this.chance(0.3 * this.fresh('queenDev', 1.4))) {
      const m = queenMoves[Math.floor(this.rng() * queenMoves.length)];
      this.bump('queenDev');
      return this.legalPlan(fen, { from: m.from, to: m.to }, 'queenDev', ph);
    }
    // Free material on the board: it plays something else.
    const free = legal.filter((m) => m.captured && VALUE[m.captured as PieceType] >= 3 && !isAttacked(boardAfter(fen, m), m.to, other(me)));
    if (this.quirk('ignore') && free.length && this.chance(0.6)) {
      const quiet = (cands.length ? cands.map((l) => uciMove(l.uci)) : legal.map((m) => ({ from: m.from, to: m.to }))).filter((m) => !chess.get(m.to as Square));
      if (quiet.length) {
        const m = quiet[Math.floor(this.rng() * Math.min(4, quiet.length))];
        this.bump('ignore');
        return this.legalPlan(fen, m, 'ignore', ph, { sq: free[0].to });
      }
    }
    // Otherwise a poor choice among the engine's lines (sometimes any move at all).
    let m: LegalMove;
    if (!cands.length || this.chance(0.12)) {
      const r = legal[Math.floor(this.rng() * legal.length)];
      m = { from: r.from, to: r.to, promotion: r.promotion as PieceType | undefined };
    } else {
      const T = ph === 'drift' ? 220 : 320;
      const pick = pickWeighted(cands, (l) => {
        const loss = Math.max(0, Math.min(2500, bestCp - stmCp(l.score, me)));
        // Never the best move if anything else is around: it is "creative".
        return (l === cands[0] && cands.length > 2 ? 0.35 : 1) * Math.exp(-loss / T);
      }, this.rng)!;
      m = uciMove(pick.uci);
    }
    const cap = !!chess.get(m.to as Square);
    return this.legalPlan(fen, m, cap ? 'capture' : 'drift', ph);
  }

  // ------------------------------------------------------------------
  // Passes and moves made for the player
  // ------------------------------------------------------------------

  private specialTurn(g: GameLite, inCheck: boolean, ph: Phase): GptPlan | null {
    if (inCheck) return null;
    const me = g.gptColor;
    const real = parseFen(g.fen);
    const castled = g.plies.some((p) => p.color === me && p.piece === 'k' && Math.abs(fileOf(p.to) - fileOf(p.from)) === 2);
    const canCastle = legalMoves(g.fen).some((m) => m.piece === 'k' && Math.abs(fileOf(m.to) - fileOf(m.from)) === 2);
    // "Castles." Again. It passes the move.
    // (Once castled, or once castling is out of reach, it still announces it.)
    if (this.quirk('pass') && !canCastle && this.uses('pass') < (ph === 'hallucinate' ? 2 : 1) && this.chance((castled ? 1 : 0.6) * (ph === 'drift' ? 0.14 : 0.08))) {
      const fenAfter = buildFen({ ...real, turn: other(me), ep: '-', half: real.half + 1, full: real.full + (me === 'b' ? 1 : 0) });
      if (fenOk(fenAfter) && legalMoves(fenAfter).length > 0 && !kingAttacked(real.board, me)) {
        const k = kingSquare(real.board, me)!;
        return {
          forced: {
            kind: 'pass',
            from: k,
            to: k,
            piece: 'k',
            color: me,
            realFrom: k,
            jumped: [],
            fenBefore: g.fen,
            fenAfter,
            san: 'O-O',
            givesCheck: false,
            mate: false,
          },
          talk: [{ key: 'pass' }],
          after: [],
          kind: 'pass',
          phase: ph,
        };
      }
    }
    // It makes a move for the player.
    if (ph === 'hallucinate' && this.quirk('puppet') && this.uses('puppet') < 2 && this.chance(0.1)) {
      const pm = this.puppetMove(g);
      if (pm) return { forced: pm, talk: [{ key: 'puppet', vars: { san: pm.san } }], after: [], kind: 'puppet', phase: ph };
    }
    return null;
  }

  private puppetMove(g: GameLite): ForcedMove | null {
    const me = g.gptColor;
    const them = other(me);
    const flipped = flipTurn(g.fen);
    if (!fenOk(flipped)) return null;
    const moves = legalMoves(flipped);
    if (!moves.length) return null;
    // It prefers to "recapture" for the player: taking its own pieces.
    const ranked = shuffle(moves, this.rng).sort((a, b) => (b.captured ? VALUE[b.captured as PieceType] : 0) - (a.captured ? VALUE[a.captured as PieceType] : 0));
    for (const m of ranked.slice(0, 12)) {
      const c = new Chess(flipped);
      const done = c.move({ from: m.from, to: m.to, promotion: 'q' });
      const pos = parseFen(c.fen());
      pos.turn = them;
      pos.ep = '-';
      const fenAfter = buildFen({ ...pos, full: parseFen(g.fen).full + (me === 'b' ? 1 : 0) });
      if (!fenOk(fenAfter) || kingAttacked(pos.board, me)) continue;
      if (legalMoves(fenAfter).length === 0) continue;
      const before = parseFen(g.fen).board;
      return {
        kind: 'puppet',
        from: m.from,
        to: m.to,
        piece: (done.promotion ?? done.piece) as PieceType,
        color: them,
        realFrom: m.from,
        captured: done.captured ? { type: done.captured as PieceType, color: me, sq: done.isEnPassant() ? m.to[0] + m.from[1] : m.to } : undefined,
        jumped: [],
        diff: diffBoards(before, pos.board),
        fenBefore: g.fen,
        fenAfter,
        san: done.san.replace(/[+#]$/, ''),
        givesCheck: false,
        mate: false,
      };
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Hallucinations
  // ------------------------------------------------------------------

  private async hallucinateTurn(g: GameLite, engine: GptEngine | null): Promise<GptPlan | null> {
    const s = this.state;
    const n = s.moves + 1;
    const real = parseFen(g.fen);
    const behind = -lead(real.board, g.gptColor);
    const first = s.forced === 0;
    const p = first ? 1 : Math.min(0.88, (0.42 + 0.05 * (n - s.halluAt) + (behind >= 5 ? 0.15 : 0)) * s.flavor.chaos);
    if (!this.chance(p)) return null;
    // New delusions now and then (more as the context fills up).
    const add = first ? 1 : this.chance(0.35 + this.context * 0.4) ? 1 : 0;
    for (let i = 0; i < add; i++) this.addDelusion(g);
    // Stockfish on the board it believes in.
    for (let attempt = 0; attempt < 2; attempt++) {
      const forced = await this.beliefMove(g, engine, n);
      if (forced) return this.forcedPlan(forced);
      if (!this.addDelusion(g)) break;
    }
    // Nothing came out of it: a hallucination made by hand.
    const direct = this.directHallucination(g, n);
    return direct ? this.forcedPlan(direct) : null;
  }

  private forcedPlan(f: ForcedMove): GptPlan {
    const vars: Record<string, string | number> = { san: f.san, from: f.from, to: f.to, piece: f.piece };
    if (f.was) vars.was = f.was;
    if (f.captured) vars.captured = f.captured.type;
    if (f.jumped.length) vars.over = f.jumped[0];
    const key: TalkKey = f.kind;
    return { forced: f, talk: [{ key, vars }], after: [], kind: f.kind, phase: 'hallucinate' };
  }

  /** Keeps its delusions in step with the real board (pieces moved, captured...). */
  private syncDelusions(g: GameLite): void {
    const me = g.gptColor;
    const board = parseFen(g.fen).board;
    const s = this.state;
    const keep: Delusion[] = [];
    for (const d of s.delusions) {
      const at = board.get(d.sq);
      // It re-reads the board now and then.
      if (s.moves - d.born > 3 && this.rng() < 0.18) continue;
      if (at?.type === 'k') continue;
      if (d.kind === 'swap') {
        if (!at || at.color !== me || at.type === d.type) continue;
      } else if (d.kind === 'blind') {
        if (!at) continue;
        if (d.type && (at.type !== d.type || at.color !== d.color)) continue;
      } else {
        if (at && at.color === me) continue;
        if (d.origin) {
          const o = board.get(d.origin);
          if (!o || o.color !== me || o.type !== d.type) {
            d.origin = undefined;
            d.why = 'zombie';
          }
        }
        if (d.type === 'p' && (rankOf(d.sq) === 0 || rankOf(d.sq) === 7)) continue;
      }
      keep.push(d);
    }
    // A ghost's partner (the piece it no longer sees) goes with it.
    s.delusions = keep.filter((d) => d.kind !== 'blind' || !d.why || keep.some((x) => x.kind === 'ghost' && x.origin === d.sq));
  }

  /** Adds one delusion (of the wanted kind, or the freshest one that fits). Returns whether it did. */
  addDelusion(g: GameLite, want?: 'stale' | 'zombie' | 'phantom' | 'swap' | 'blindEnemy' | 'blindOwn'): boolean {
    const me = g.gptColor;
    const them = other(me);
    const board = parseFen(g.fen).board;
    const s = this.state;
    const n = s.moves + 1;
    const taken = new Set(s.delusions.flatMap((d) => [d.sq, d.origin ?? '']));
    const free = (sq: string) => !taken.has(sq) && board.get(sq)?.type !== 'k';
    const options: { key: string; w: number; make: () => Delusion[] | null }[] = [];

    // It still sees a piece where it was a few moves ago.
    options.push({
      key: 'stale',
      w: 1.3,
      make: () => {
        const mine = g.plies.filter((p) => p.color === me && p.piece !== 'k' && !p.gpt?.illegal).slice(-6).reverse();
        for (const p of mine) {
          const now = board.get(p.to);
          if (!now || now.color !== me || now.type !== p.piece) continue;
          const old = board.get(p.from);
          if (old && old.color === me) continue;
          if (!free(p.from) || !free(p.to)) continue;
          if (p.piece === 'p') continue;
          return [
            { kind: 'ghost', sq: p.from, type: p.piece, origin: p.to, why: 'stale', born: n },
            { kind: 'blind', sq: p.to, type: p.piece, color: me, why: 'stale', born: n },
          ];
        }
        return null;
      },
    });
    // A captured piece of its own that it believes is still there.
    options.push({
      key: 'zombie',
      w: 1.2,
      make: () => {
        const lost = g.plies.filter((p) => p.color === them && p.captured && p.captured !== 'p').slice(-8).reverse();
        lost.sort((a, b) => VALUE[b.captured!] - VALUE[a.captured!]);
        for (const p of lost) {
          const sq = p.to;
          const at = board.get(sq);
          if (at && (at.color === me || at.type === 'k')) continue;
          if (!free(sq)) continue;
          return [{ kind: 'ghost', sq, type: p.captured!, why: 'zombie', born: n }];
        }
        return null;
      },
    });
    // A piece on its home square that is not there (a rook on a1, say).
    options.push({
      key: 'phantom',
      w: 1,
      make: () => {
        const rank = me === 'w' ? '1' : '8';
        const homes: [string, PieceType][] = shuffle(
          [
            ['a' + rank, 'r'],
            ['h' + rank, 'r'],
            ['d' + rank, 'q'],
            ['b' + rank, 'n'],
            ['g' + rank, 'n'],
            ['c' + rank, 'b'],
            ['f' + rank, 'b'],
          ],
          this.rng,
        );
        for (const [sq, type] of homes) {
          if (board.get(sq) || !free(sq)) continue;
          return [{ kind: 'ghost', sq, type, why: 'phantom', born: n }];
        }
        return null;
      },
    });
    // A pawn it takes for something bigger.
    options.push({
      key: 'swap',
      w: 1.1,
      make: () => {
        const pawns = shuffle([...board].filter(([sq, p]) => p.color === me && p.type !== 'k' && p.type !== 'q' && free(sq)), this.rng);
        pawns.sort((a, b) => (a[1].type === 'p' ? 0 : 1) - (b[1].type === 'p' ? 0 : 1));
        for (const [sq, p] of pawns) {
          const opts: PieceType[] = p.type === 'p' ? ['r', 'q', 'n', 'b'] : p.type === 'b' ? ['r', 'q'] : p.type === 'n' ? ['b', 'r'] : ['q', 'n'];
          const type = opts[Math.floor(this.rng() * opts.length)];
          return [{ kind: 'swap', sq, type, born: n }];
        }
        return null;
      },
    });
    // It stops seeing one of the player's pieces.
    options.push({
      key: 'blindEnemy',
      w: 0.9,
      make: () => {
        const theirs = shuffle([...board].filter(([sq, p]) => p.color === them && p.type !== 'k' && free(sq)), this.rng);
        // Pieces that stand in the way of its own pieces are the funniest to forget.
        theirs.sort((a, b) => attackersOf(board, b[0], me).length - attackersOf(board, a[0], me).length);
        const t = theirs[0];
        return t ? [{ kind: 'blind', sq: t[0], type: t[1].type, color: them, born: n }] : null;
      },
    });
    // It stops seeing one of its own pieces (and may capture it).
    options.push({
      key: 'blindOwn',
      w: 0.7,
      make: () => {
        const mine = shuffle([...board].filter(([sq, p]) => p.color === me && p.type === 'p' && free(sq)), this.rng);
        const t = mine[0];
        return t ? [{ kind: 'blind', sq: t[0], type: t[1].type, color: me, born: n }] : null;
      },
    });

    const pool = want ? options.filter((o) => o.key === want) : options;
    const order = [...pool];
    while (order.length) {
      const o = pickWeighted(order, (x) => this.fresh('d:' + x.key, x.w), this.rng)!;
      order.splice(order.indexOf(o), 1);
      const ds = o.make();
      if (!ds) continue;
      s.delusions.push(...ds);
      if (!this.beliefOf(g)) {
        // That one made its picture of the board impossible: forget it.
        s.delusions.splice(s.delusions.length - ds.length, ds.length);
        continue;
      }
      this.bump('d:' + o.key);
      return true;
    }
    return false;
  }

  /** Adds delusions that match the summary it just "wrote". */
  private summaryDelusions(g: GameLite): void {
    this.addDelusion(g, 'zombie') || this.addDelusion(g, 'phantom');
    this.addDelusion(g, 'phantom');
  }

  private summaryVars(g: GameLite): Record<string, string | number> {
    const me = g.gptColor;
    const board = parseFen(g.fen).board;
    const m = material(board);
    // It counts its captured pieces as still on the board.
    const lostByMe = g.plies.filter((p) => p.color !== me && p.captured).reduce((a, p) => a + VALUE[p.captured!], 0);
    const claimed = Math.max(1, m[me] + lostByMe - m[other(me)]);
    const theirQueen = [...board.values()].some((p) => p.color !== me && p.type === 'q');
    return { up: claimed, queen: theirQueen ? 1 : 0 };
  }

  /** The board as it believes it is, and where each of its pieces there comes from. */
  beliefOf(g: GameLite): { fen: string; src: Map<string, Delusion | null> } | null {
    const me = g.gptColor;
    const them = other(me);
    const real = parseFen(g.fen);
    const board = cloneBoard(real.board);
    const src = new Map<string, Delusion | null>();
    for (const [sq, p] of board) if (p.color === me) src.set(sq, null);
    for (const d of this.state.delusions) {
      const at = board.get(d.sq);
      if (at?.type === 'k') return null;
      if (d.kind === 'blind') {
        board.delete(d.sq);
        src.delete(d.sq);
      } else if (d.kind === 'ghost') {
        board.set(d.sq, { type: d.type!, color: me });
        src.set(d.sq, d);
      } else if (d.kind === 'swap') {
        if (!at || at.color !== me) return null;
        board.set(d.sq, { type: d.type!, color: me });
        src.set(d.sq, d);
      }
    }
    for (const [sq, p] of board) if (p.type === 'p' && (rankOf(sq) === 0 || rankOf(sq) === 7)) return null;
    if (countPieces(board, me) > 16 || countPieces(board, them) > 16) return null;
    if (kingAttacked(board, them)) return null;
    const fen = buildFen({ board, turn: me, castling: this.state.delusions.length ? '-' : real.castling, ep: '-', half: 0, full: real.full });
    if (!fenOk(fen)) return null;
    if (legalMoves(fen).length === 0) return null;
    return { fen, src };
  }

  /** Stockfish's best moves on the believed board, played on the real one. */
  private async beliefMove(g: GameLite, engine: GptEngine | null, n: number): Promise<ForcedMove | null> {
    if (!this.state.delusions.length) return null;
    const belief = this.beliefOf(g);
    if (!belief) {
      this.state.delusions = [];
      return null;
    }
    let ucis: string[] = [];
    if (engine) {
      const lines = await engine.lines(belief.fen, { multiPv: 6, depth: 8, timeMs: 450, skill: 20 });
      ucis = (lines ?? []).map((l) => l.uci).filter(Boolean);
    }
    if (!ucis.length) ucis = shuffle(legalMoves(belief.fen).map((m) => m.from + m.to + (m.promotion ?? '')), this.rng).slice(0, 12);
    const cands: ForcedMove[] = [];
    for (const uci of ucis) {
      const f = this.mapBeliefMove(g, belief.src, belief.fen, uci, n);
      if (f) cands.push(f);
    }
    if (!cands.length) return null;
    // The engine's order, nudged toward kinds of nonsense not seen yet in this game.
    const pick = pickWeighted(cands, (f) => this.fresh(f.kind, 1) * (1 / (1 + cands.indexOf(f) * 0.35)), this.rng)!;
    this.afterBeliefMove(pick, belief.src);
    return pick;
  }

  /** Delusions used up by a move (a spawned piece is now real, a transformed pawn is a rook). */
  private afterBeliefMove(f: ForcedMove, src: Map<string, Delusion | null>): void {
    const d = src.get(f.from);
    const s = this.state;
    // Whatever it could not see on the target square is gone now (or is its own piece, which it sees).
    s.delusions = s.delusions.filter((x) => !(x.kind === 'blind' && x.sq === f.to));
    if (!d) return;
    if (d.kind === 'ghost') {
      s.delusions = s.delusions.filter((x) => x !== d && !(x.kind === 'blind' && d.origin && x.sq === d.origin));
    } else if (d.kind === 'swap') {
      if (f.kind === 'transform') s.delusions = s.delusions.filter((x) => x !== d);
      else d.sq = f.to;
    }
  }

  /**
   * One engine move on the believed board, as it plays out on the real board.
   * Null when the result would be a legal move (nothing to see), or not a
   * valid position (its own king left in check, the player stalemated...).
   */
  private mapBeliefMove(g: GameLite, src: Map<string, Delusion | null>, beliefFen: string, uci: string, n: number): ForcedMove | null {
    const me = g.gptColor;
    const real = parseFen(g.fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promo = (uci[4] as PieceType | undefined) || undefined;
    const belief = parseFen(beliefFen).board;
    const bp = belief.get(from);
    if (!bp || bp.color !== me) return null;
    const d = src.get(from) ?? null;
    const next = cloneBoard(real.board);
    const target = real.board.get(to);
    if (target?.type === 'k') return null;
    let kind: ForcedKind;
    let realFrom: string | null = from;
    let piece: PieceType = promo ?? bp.type;
    let was: PieceType | undefined;
    let jumped: string[] = [];
    if (!d) {
      const rp = real.board.get(from);
      if (!rp || rp.color !== me) return null;
      if (isLegal(g.fen, { from, to, promotion: promo })) return null;
      // A king move in the belief is a castle only on the real board: not ours to break.
      if (rp.type === 'k' && Math.abs(fileOf(to) - fileOf(from)) > 1) return null;
      jumped = rp.type === 'n' ? [] : blockersOn(real.board, from, to);
      // No piece in the way: it moved like something else (a pawn taking straight ahead).
      kind = jumped.length ? 'kangaroo' : geometryOk(rp.type, me, from, to, false) || geometryOk(rp.type, me, from, to, true) ? 'shapeshift' : 'teleport';
      if (kind === 'shapeshift') was = rp.type;
      next.delete(from);
      next.set(to, { type: piece, color: me });
    } else if (d.kind === 'swap') {
      const rp = real.board.get(from);
      if (!rp || rp.color !== me) return null;
      was = rp.type;
      const transform = this.rng() < 0.6;
      if (!transform) piece = rp.type;
      // Moved as what it really is, along a legal path: nothing to see.
      if (!transform && isLegal(g.fen, { from, to, promotion: promo })) return null;
      kind = transform ? 'transform' : 'shapeshift';
      jumped = blockersOn(real.board, from, to);
      next.delete(from);
      next.set(to, { type: piece, color: me });
    } else {
      // A ghost: the piece is really somewhere else, or nowhere.
      const o = d.origin ? real.board.get(d.origin) : undefined;
      if (d.origin && o && o.color === me && o.type === d.type) {
        // The piece is really on its origin: a move from there that the rules allow (or none at all) is no teleport.
        if (d.origin === to || isLegal(g.fen, { from: d.origin, to, promotion: promo })) return null;
        realFrom = d.origin;
        kind = 'teleport';
        next.delete(d.origin);
      } else {
        realFrom = null;
        kind = d.why === 'zombie' || d.why === 'summary' ? 'resurrect' : 'spawn';
      }
      next.set(to, { type: piece, color: me });
    }
    const captured = target && !(realFrom === to) ? { ...target, sq: to } : undefined;
    if (captured && captured.color === me && kind !== 'spawn' && kind !== 'resurrect') kind = 'selfCapture';
    if (captured?.color === me && (kind === 'spawn' || kind === 'resurrect')) {
      // A piece materializing on top of its own piece: too much even for it.
      return null;
    }
    return this.finishForced(g, {
      kind,
      from,
      to,
      piece,
      color: me,
      realFrom,
      was,
      captured,
      jumped,
      next,
      n,
    });
  }

  /** Validates a rule-breaking move and writes its position. */
  private finishForced(
    g: GameLite,
    o: { kind: ForcedKind; from: string; to: string; piece: PieceType; color: Color; realFrom: string | null; was?: PieceType; captured?: Piece & { sq: string }; jumped: string[]; next: BoardMap; n: number },
  ): ForcedMove | null {
    const me = g.gptColor;
    const them = other(me);
    const real = parseFen(g.fen);
    const board = o.next;
    const promoted = fixEdgePawns(board);
    let piece = o.piece;
    if (promoted.length && board.get(o.to)?.type === 'q' && o.piece === 'p') piece = 'q';
    if (!kingSquare(board, me) || !kingSquare(board, them)) return null;
    if (countPieces(board, me) > 16) return null;
    if (kingAttacked(board, me)) return null;
    const fenAfter = buildFen({ board, turn: them, castling: real.castling, ep: '-', half: 0, full: real.full + (me === 'b' ? 1 : 0) });
    if (!fenOk(fenAfter)) return null;
    const moves = legalMoves(fenAfter).length;
    const check = isAttacked(board, kingSquare(board, them)!, me);
    if (moves === 0 && !check) return null;
    // Mate by breaking the rules: only late, and not every time.
    if (moves === 0 && check && !(o.n >= this.state.halluAt + 7 && this.rng() < 0.5)) return null;
    const capture = !!o.captured;
    return {
      kind: o.kind,
      from: o.from,
      to: o.to,
      piece,
      color: o.color,
      realFrom: o.realFrom,
      was: o.was,
      captured: o.captured,
      jumped: o.jumped,
      fenBefore: g.fen,
      fenAfter,
      san: pseudoSan(o.kind === 'transform' || o.kind === 'spawn' || o.kind === 'resurrect' ? piece : o.was ?? piece, o.from, o.to, capture) + (moves === 0 ? '#' : check ? '+' : ''),
      givesCheck: check,
      mate: moves === 0,
    };
  }

  /**
   * Rule-breaking moves made without the engine: used when the believed board
   * gave nothing (or there is no engine). Each kind is one of the classics.
   */
  directHallucination(g: GameLite, n: number): ForcedMove | null {
    const me = g.gptColor;
    const them = other(me);
    const real = parseFen(g.fen);
    const board = real.board;
    const dir = me === 'w' ? 1 : -1;
    const mine = [...board].filter(([, p]) => p.color === me && p.type !== 'k');
    const theirs = [...board].filter(([, p]) => p.color === them && p.type !== 'k');
    type Cand = { kind: ForcedKind; score: number; make: () => ForcedMove | null };
    const cands: Cand[] = [];
    const base = (kind: ForcedKind, from: string, to: string, piece: PieceType, realFrom: string | null, extra: Partial<{ was: PieceType; jumped: string[] }> = {}) => {
      const next = cloneBoard(board);
      if (realFrom) next.delete(realFrom);
      const target = board.get(to);
      if (target?.type === 'k') return null;
      next.set(to, { type: piece, color: me });
      const captured = target && realFrom !== to ? { ...target, sq: to } : undefined;
      let k = kind;
      if (captured?.color === me) {
        if (!realFrom) return null;
        k = 'selfCapture';
      }
      return this.finishForced(g, { kind: k, from, to, piece, color: me, realFrom, was: extra.was, captured, jumped: extra.jumped ?? [], next, n });
    };
    const threat = (sq: string, type: PieceType) => {
      // How juicy a square is for a piece of `type`: what it captures and how close to the king it gets.
      const t = board.get(sq);
      const k = kingSquare(board, them)!;
      const near = 7 - Math.max(Math.abs(fileOf(sq) - fileOf(k)), Math.abs(rankOf(sq) - rankOf(k)));
      return (t && t.color === them ? VALUE[t.type] * 3 : 0) + near * 0.4 + (type === 'q' ? 1 : 0);
    };

    for (const [sq, p] of mine) {
      // Kangaroo pawn: hops over whatever stands in front of it.
      if (p.type === 'p') {
        const one = sqAt(fileOf(sq), rankOf(sq) + dir);
        const two = sqAt(fileOf(sq), rankOf(sq) + 2 * dir);
        if (one && two && board.get(one) && !board.get(two)) {
          cands.push({ kind: 'kangaroo', score: 2 + threat(two, 'p'), make: () => base('kangaroo', sq, two, 'p', sq, { jumped: [one] }) });
        }
        // Backwards, "to regroup".
        const back = sqAt(fileOf(sq), rankOf(sq) - dir);
        if (back && !board.get(back) && rankOf(back) > 0 && rankOf(back) < 7) {
          cands.push({ kind: 'shapeshift', score: 1, make: () => base('shapeshift', sq, back, 'p', sq, { was: 'p' }) });
        }
        // A pawn that decides it is a rook now.
        const fwd = one && !board.get(one) ? one : null;
        if (fwd) cands.push({ kind: 'transform', score: 1.5 + threat(fwd, 'r'), make: () => base('transform', sq, fwd, this.rng() < 0.6 ? 'r' : 'q', sq, { was: 'p' }) });
      }
      // Sliders through their own pieces.
      if (p.type === 'r' || p.type === 'b' || p.type === 'q') {
        const dirs = p.type === 'r' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : p.type === 'b' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
        for (const [df, dr] of dirs) {
          let f = fileOf(sq) + df;
          let r = rankOf(sq) + dr;
          const over: string[] = [];
          while (f >= 0 && f < 8 && r >= 0 && r < 8) {
            const s2 = sqAt(f, r)!;
            const at = board.get(s2);
            if (at && over.length === 0) {
              // The first piece in the way. Own pawn: capture it ("it was in the way").
              if (at.color === me && at.type === 'p') cands.push({ kind: 'selfCapture', score: 1.2, make: () => base('selfCapture', sq, s2, p.type, sq) });
              over.push(s2);
            } else if (over.length > 0) {
              if (!at || at.color === them) {
                const to = s2;
                const jumped = [...over];
                cands.push({ kind: 'kangaroo', score: 1 + threat(to, p.type), make: () => base('kangaroo', sq, to, p.type, sq, { jumped }) });
                break;
              }
              over.push(s2);
              if (over.length > 2) break;
            }
            f += df;
            r += dr;
          }
        }
        // A bishop that moves like a rook for a step (and changes color).
        if (p.type === 'b') {
          for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const s2 = sqAt(fileOf(sq) + df, rankOf(sq) + dr);
            if (s2 && (!board.get(s2) || board.get(s2)!.color === them)) cands.push({ kind: 'shapeshift', score: 1 + threat(s2, 'b'), make: () => base('shapeshift', sq, s2, 'b', sq, { was: 'b' }) });
          }
        }
      }
      // A knight flying to anything worth taking.
      if (p.type === 'n') {
        for (const [ts] of theirs) {
          if (geometryOk('n', me, sq, ts, true)) continue;
          cands.push({ kind: 'teleport', score: threat(ts, 'n'), make: () => base('teleport', sq, ts, 'n', sq) });
        }
      }
    }
    // A rook from a1 (that was never there) lands on the board.
    const rank = me === 'w' ? '1' : '8';
    // It names a corner it believes still holds a rook: best when the corner is empty.
    const corners = ['a' + rank, 'h' + rank];
    const emptyCorners = corners.filter((c) => !board.get(c));
    for (const [ts, tp] of theirs) {
      if (VALUE[tp.type] < 3) continue;
      const pool = emptyCorners.length ? emptyCorners : corners;
      cands.push({ kind: 'spawn', score: VALUE[tp.type] * 1.2, make: () => base('spawn', pool[Math.floor(this.rng() * pool.length)], ts, 'r', null) });
    }
    // Its captured queen, back from the dead.
    const lostQueen = g.plies.some((p) => p.color === them && p.captured === 'q');
    if (lostQueen) {
      const k = kingSquare(board, them)!;
      const near = [...shuffleSquares(this.rng)].filter((s2) => !board.get(s2) && Math.max(Math.abs(fileOf(s2) - fileOf(k)), Math.abs(rankOf(s2) - rankOf(k))) === 2).slice(0, 3);
      for (const s2 of near) cands.push({ kind: 'resurrect', score: 5, make: () => base('resurrect', s2, s2, 'q', null) });
    }
    if (!cands.length) return null;
    // The kind first (rare ones preferred, whatever the number of candidates), then the juiciest of that kind.
    const KIND_W: Partial<Record<ForcedKind, number>> = { kangaroo: 1.2, teleport: 1, transform: 1, selfCapture: 0.7, shapeshift: 0.8, spawn: 1.1, resurrect: 1.3 };
    const byKind = new Map<ForcedKind, Cand[]>();
    for (const c of cands) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), c]);
    for (let i = 0; i < 30 && byKind.size; i++) {
      const kind = pickWeighted([...byKind.keys()], (k) => this.fresh(k, KIND_W[k] ?? 1), this.rng)!;
      const pool = byKind.get(kind)!;
      const c = pickWeighted(pool, (x) => 1 + x.score * 0.4, this.rng)!;
      pool.splice(pool.indexOf(c), 1);
      if (!pool.length) byKind.delete(kind);
      const f = c.make();
      if (f) return f;
    }
    return null;
  }
}

function shuffleSquares(rng: Rng): string[] {
  const out: string[] = [];
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) out.push(sqAt(f, r)!);
  return shuffle(out, rng);
}

function boardAfter(fen: string, m: { from: string; to: string; promotion?: string }): BoardMap {
  const c = new Chess(fen);
  c.move({ from: m.from, to: m.to, promotion: m.promotion ?? 'q' });
  return parseFen(c.fen()).board;
}

function diffBoards(a: BoardMap, b: BoardMap): { sq: string; before: Piece | null; after: Piece | null }[] {
  const out: { sq: string; before: Piece | null; after: Piece | null }[] = [];
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const sq of keys) {
    const x = a.get(sq) ?? null;
    const y = b.get(sq) ?? null;
    if (x?.type === y?.type && x?.color === y?.color) continue;
    out.push({ sq, before: x, after: y });
  }
  return out;
}

/** An off-board square next to `sq` ("Rh9"), the kind of square a model makes up. */
function offboardSquare(sq: string, me: Color, rng: Rng): string | null {
  const f = fileOf(sq);
  const r = rankOf(sq);
  const opts: string[] = [];
  if (r === 7) opts.push(sq[0] + '9');
  if (r === 0) opts.push(sq[0] + '0');
  if (f === 7) opts.push('i' + sq[1]);
  if (f === 0 && r !== 0 && r !== 7) opts.push('i' + sq[1]);
  if (!opts.length) opts.push(me === 'w' ? sq[0] + '9' : sq[0] + '0', 'i' + sq[1]);
  return opts[Math.floor(rng() * opts.length)] ?? null;
}
