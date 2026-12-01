/**
 * "Every piece has a story".
 *
 * - Chronicle: follows every piece as an individual through the game (origin
 *   square, moves, kills, checks, idle time, promotion, death).
 * - persona(): each piece type is a character, with different White (light,
 *   order) and Black (shadow, chaos) flavors.
 * - tellStory(): turns a story event plus the pieces' biographies into a
 *   cinematic card (chapter, huge title, bio-aware second line, whisper).
 *
 * All text lives in storyBank.ts. English is the main bank; Turkish is
 * smaller and falls back to English when a Turkish pool runs dry.
 */
import type { Color, PieceType } from '../analysis/types.ts';
import {
  CHAPTERS,
  COUNT_NOUN,
  LINES,
  PERSONAS,
  PIECE_WORD,
  SAC_LINES,
  SUBS,
  TITLES,
  TR_DIGIT_WORD,
  TYPE_CHAPTERS,
  TYPE_TITLES,
} from './storyBank.ts';
import type { Bi, ChapterGroup, Lang, LineTag, SubGroup, TitlePoolKey, TypeGroup } from './storyBank.ts';

export type { Lang } from './storyBank.ts';

// ===========================================================================
// Chronicle: piece biographies
// ===========================================================================

/**
 * Biography of one piece. Snapshots handed out by Chronicle are frozen copies
 * (the `captures` array is frozen too): mutating them throws in strict mode
 * and can never corrupt the chronicle.
 */
export interface PieceBio {
  /** Color + origin square, e.g. 'w:g1'. A promoted pawn keeps the pawn's id. */
  id: string;
  color: Color;
  /** Current type (changes on promotion). */
  type: PieceType;
  /** Square the piece stood on when the chronicle started, e.g. 'g1'. */
  origin: string;
  /** Current square, null once captured. */
  square: string | null;
  /** Moves made by this piece (castling counts one for the king and one for the rook). */
  moves: number;
  /** Types it captured, in order. */
  captures: PieceType[];
  /** Checks it delivered (each checker of a double check gets one). */
  checks: number;
  /** Squares traveled: Chebyshev distance per move, 3 per knight jump. */
  distance: number;
  /** Ply of its latest move, 0 if it never moved. */
  lastMovedPly: number;
  /** Plies since it last moved (or since the start), as of the latest apply(). Frozen at capture time for dead pieces. */
  idlePlies: number;
  /** Turns its own side played without it before its latest move (0 before it ever moved). */
  waited?: number;
  /** Ply of promotion. */
  bornPly?: number;
  promotedFrom?: PieceType;
  capturedPly?: number;
  /** Id of the captor. */
  capturedBy?: string;
  /** Square where it was captured (the pawn's own square for en passant). */
  capturedOn?: string;
  /** Not tracked (kept for API compatibility; always undefined). */
  attacksSurvived?: number;
}

/** What one apply() did. Every bio in here is a frozen snapshot taken after the move. */
export interface ApplyResult {
  /** The moving piece (the king when castling). */
  actor: PieceBio;
  /** The captured piece, if any (the pawn beside the target square for en passant). */
  victim?: PieceBio;
  /** The rook that moved when castling. */
  rook?: PieceBio;
  /** 1-based ply of this move, counted from the chronicle's start position. */
  ply: number;
  /** Pieces giving check after the move: empty for no check, 2 for a double check, and not the actor for a discovered check. */
  checkers: PieceBio[];
  castle?: 'k' | 'q';
  enPassant?: boolean;
  /** Promotion piece type, when the move promoted. */
  promotion?: PieceType;
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SQ: readonly string[] = Array.from({ length: 64 }, (_, i) => 'abcdefgh'[i & 7] + String((i >> 3) + 1));
const PIECE_TYPES = 'pnbrqk';

function sqIndex(s: string, at = 0): number {
  const f = s.charCodeAt(at) - 97;
  const r = s.charCodeAt(at + 1) - 49;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}

/** Internal mutable record. Every key is always present so a spread copy restores it exactly. */
interface Rec {
  id: string;
  color: Color;
  type: PieceType;
  origin: string;
  /** Board index, -1 once captured. */
  sq: number;
  moves: number;
  captures: PieceType[];
  checks: number;
  distance: number;
  lastMovedPly: number;
  waited: number;
  /** Own-side turn count right after its latest move (0 if it never moved). */
  turnAtLast: number;
  bornPly: number | undefined;
  promotedFrom: PieceType | undefined;
  capturedPly: number | undefined;
  capturedBy: string | undefined;
  capturedOn: string | undefined;
}

type PerColor = { w: number; b: number };

interface Frame {
  squares: Array<[number, Rec | null]>;
  recs: Array<[Rec, Rec]>;
  kings: PerColor;
  streak: PerColor;
  turns: PerColor;
  turn: Color;
}

const KNIGHT_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];
/** [file step, rank step, diagonal?] */
const RAYS: ReadonlyArray<readonly [number, number, boolean]> = [
  [1, 0, false], [-1, 0, false], [0, 1, false], [0, -1, false],
  [1, 1, true], [1, -1, true], [-1, 1, true], [-1, -1, true],
];

/**
 * Follows every piece through a game. It trusts its input: moves must be
 * legal (it does not validate them), and apply() throws only when the
 * from-square is empty or the target holds a piece of the mover's color.
 * Standard chess only (castling is detected as a two-file king move).
 */
export class Chronicle {
  #board: (Rec | null)[] = new Array<Rec | null>(64).fill(null);
  #recs: Rec[] = [];
  #byId = new Map<string, Rec>();
  #frames: Frame[] = [];
  #ply = 0;
  #turn: Color = 'w';
  #kings: PerColor = { w: -1, b: -1 };
  #streak: PerColor = { w: 0, b: 0 };
  #turns: PerColor = { w: 0, b: 0 };

  constructor(startFen: string = START_FEN) {
    const [placement = '', turn] = startFen.trim().split(/\s+/);
    let rank = 7;
    let file = 0;
    for (const ch of placement) {
      if (ch === '/') {
        rank--;
        file = 0;
        continue;
      }
      if (ch >= '1' && ch <= '8') {
        file += ch.charCodeAt(0) - 48;
        continue;
      }
      const type = ch.toLowerCase() as PieceType;
      if (!PIECE_TYPES.includes(type) || rank < 0 || file > 7) {
        file++;
        continue;
      }
      const color: Color = ch === type ? 'b' : 'w';
      const idx = rank * 8 + file;
      const rec: Rec = {
        id: `${color}:${SQ[idx]}`,
        color,
        type,
        origin: SQ[idx],
        sq: idx,
        moves: 0,
        captures: [],
        checks: 0,
        distance: 0,
        lastMovedPly: 0,
        waited: 0,
        turnAtLast: 0,
        bornPly: undefined,
        promotedFrom: undefined,
        capturedPly: undefined,
        capturedBy: undefined,
        capturedOn: undefined,
      };
      this.#board[idx] = rec;
      this.#recs.push(rec);
      this.#byId.set(rec.id, rec);
      if (type === 'k') this.#kings[color] = idx;
      file++;
    }
    this.#turn = turn === 'b' ? 'b' : 'w';
  }

  /** Builds a chronicle and applies every move (UCI, e.g. 'e2e4', 'e7e8q'). */
  static fromMoves(ucis: readonly string[], startFen?: string): Chronicle {
    const c = new Chronicle(startFen);
    for (const u of ucis) c.apply(u);
    return c;
  }

  /** Number of moves applied since the start position. */
  get ply(): number {
    return this.#ply;
  }

  /** Side to move. */
  get turn(): Color {
    return this.#turn;
  }

  /**
   * Applies one legal move in UCI notation. Checks are detected from the board
   * (crediting the real checker, so discovered and double checks are right);
   * pass `info.isCheck` = false to skip that work, or true to force at least
   * the mover to be credited. Returns frozen snapshots taken after the move.
   */
  apply(uci: string, info?: { isCheck?: boolean }): ApplyResult {
    const from = sqIndex(uci, 0);
    const to = sqIndex(uci, 2);
    const mover = from >= 0 ? this.#board[from] : null;
    if (!mover || to < 0 || to === from) {
      throw new Error(`Chronicle.apply: cannot play "${uci}": no piece on its from-square`);
    }
    const c = mover.color;
    const enemy: Color = c === 'w' ? 'b' : 'w';
    let victim = this.#board[to];
    if (victim && victim.color === c) {
      throw new Error(`Chronicle.apply: cannot play "${uci}": the target holds a piece of the same color`);
    }
    const ply = this.#ply + 1;
    const fr: Frame = {
      squares: [],
      recs: [],
      kings: { ...this.#kings },
      streak: { ...this.#streak },
      turns: { ...this.#turns },
      turn: this.#turn,
    };
    const save = (r: Rec): void => {
      for (const [s] of fr.recs) if (s === r) return;
      fr.recs.push([r, { ...r, captures: r.captures.slice() }]);
    };
    const put = (i: number, r: Rec | null): void => {
      fr.squares.push([i, this.#board[i]]);
      this.#board[i] = r;
    };
    save(mover);

    const df = (to & 7) - (from & 7);
    const dr = (to >> 3) - (from >> 3);

    // Capture (en passant: a pawn moving diagonally onto an empty square).
    let victimSq = to;
    let enPassant = false;
    if (!victim && mover.type === 'p' && df !== 0) {
      victimSq = (from & ~7) | (to & 7);
      const ep = this.#board[victimSq];
      if (ep && ep.color === enemy) {
        victim = ep;
        enPassant = true;
      }
    }
    if (victim) {
      save(victim);
      victim.capturedPly = ply;
      victim.capturedBy = mover.id;
      victim.capturedOn = SQ[victimSq];
      victim.sq = -1;
      mover.captures.push(victim.type);
      if (victimSq !== to) put(victimSq, null);
    }

    // The move itself.
    put(from, null);
    put(to, mover);
    mover.sq = to;
    const turnBefore = this.#turns[c];
    mover.moves++;
    mover.distance += mover.type === 'n' ? 3 : Math.max(Math.abs(df), Math.abs(dr));
    mover.waited = turnBefore - mover.turnAtLast;
    mover.turnAtLast = turnBefore + 1;
    mover.lastMovedPly = ply;

    // Castling: the rook moves too.
    let rook: Rec | null = null;
    let castle: 'k' | 'q' | undefined;
    if (mover.type === 'k') {
      this.#kings[c] = to;
      if (Math.abs(df) === 2 && dr === 0) {
        castle = df > 0 ? 'k' : 'q';
        const base = from & ~7;
        const rf = castle === 'k' ? base + 7 : base;
        const rt = castle === 'k' ? to - 1 : to + 1;
        const r = this.#board[rf];
        if (r && r.type === 'r' && r.color === c) {
          rook = r;
          save(r);
          put(rf, null);
          put(rt, r);
          r.sq = rt;
          r.moves++;
          r.distance += Math.abs(rt - rf);
          r.waited = turnBefore - r.turnAtLast;
          r.turnAtLast = turnBefore + 1;
          r.lastMovedPly = ply;
        }
      }
    }

    // Promotion: same individual, new type.
    let promotion: PieceType | undefined;
    if (mover.type === 'p' && uci.length > 4) {
      const p = uci[4].toLowerCase();
      if (p === 'q' || p === 'r' || p === 'b' || p === 'n') {
        promotion = p;
        mover.promotedFrom = 'p';
        mover.bornPly = ply;
        mover.type = p;
      }
    }

    // Checks, credited to the actual checkers.
    let checkers: Rec[] = [];
    if (info?.isCheck !== false) {
      const ks = this.#kings[enemy];
      if (ks >= 0) checkers = this.#attackers(ks, c);
      if (!checkers.length && info?.isCheck) checkers = [mover];
    }
    for (const r of checkers) {
      save(r);
      r.checks++;
    }
    this.#streak[c] = checkers.length ? this.#streak[c] + 1 : 0;
    this.#turns[c] = turnBefore + 1;
    this.#turn = enemy;
    this.#ply = ply;
    this.#frames.push(fr);

    const res: ApplyResult = { actor: this.#snap(mover), ply, checkers: checkers.map((r) => this.#snap(r)) };
    if (victim) res.victim = this.#snap(victim);
    if (rook) res.rook = this.#snap(rook);
    if (castle) res.castle = castle;
    if (enPassant) res.enPassant = true;
    if (promotion) res.promotion = promotion;
    return Object.freeze(res);
  }

  /** Reverses the last apply() exactly (no-op at the start position). */
  undo(): void {
    const fr = this.#frames.pop();
    if (!fr) return;
    for (let i = fr.squares.length - 1; i >= 0; i--) {
      const [idx, r] = fr.squares[i];
      this.#board[idx] = r;
    }
    for (let i = fr.recs.length - 1; i >= 0; i--) Object.assign(fr.recs[i][0], fr.recs[i][1]);
    this.#kings = fr.kings;
    this.#streak = fr.streak;
    this.#turns = fr.turns;
    this.#turn = fr.turn;
    this.#ply--;
  }

  /** Snapshot of the piece standing on `square`, if any. */
  bioAt(square: string): PieceBio | undefined {
    const i = sqIndex(square);
    const r = i >= 0 ? this.#board[i] : null;
    return r ? this.#snap(r) : undefined;
  }

  /** Snapshot of a piece by id (alive or captured). */
  byId(id: string): PieceBio | undefined {
    const r = this.#byId.get(id);
    return r ? this.#snap(r) : undefined;
  }

  /** Every piece of the game, alive and captured, in start-position order. */
  all(): PieceBio[] {
    return this.#recs.map((r) => this.#snap(r));
  }

  /** Pieces still on the board. */
  alive(color?: Color): PieceBio[] {
    return this.#recs.filter((r) => r.sq >= 0 && (!color || r.color === color)).map((r) => this.#snap(r));
  }

  /** Captured pieces, in start-position order. */
  dead(color?: Color): PieceBio[] {
    return this.#recs.filter((r) => r.sq < 0 && (!color || r.color === color)).map((r) => this.#snap(r));
  }

  /** Pieces captured by the piece `id`. */
  killsOf(id: string): PieceBio[] {
    return this.#recs.filter((r) => r.capturedBy === id).map((r) => this.#snap(r));
  }

  /** Consecutive moves of `color` that gave check, up to now. */
  streak(color: Color): number {
    return this.#streak[color];
  }

  #snap(r: Rec): PieceBio {
    const alive = r.sq >= 0;
    const b: PieceBio = {
      id: r.id,
      color: r.color,
      type: r.type,
      origin: r.origin,
      square: alive ? SQ[r.sq] : null,
      moves: r.moves,
      captures: Object.freeze(r.captures.slice()) as PieceType[],
      checks: r.checks,
      distance: r.distance,
      lastMovedPly: r.lastMovedPly,
      idlePlies: (alive || r.capturedPly === undefined ? this.#ply : r.capturedPly) - r.lastMovedPly,
      waited: r.waited,
    };
    if (r.bornPly !== undefined) b.bornPly = r.bornPly;
    if (r.promotedFrom !== undefined) b.promotedFrom = r.promotedFrom;
    if (r.capturedPly !== undefined) b.capturedPly = r.capturedPly;
    if (r.capturedBy !== undefined) b.capturedBy = r.capturedBy;
    if (r.capturedOn !== undefined) b.capturedOn = r.capturedOn;
    return Object.freeze(b);
  }

  /** Pieces of color `by` attacking board index `target`. */
  #attackers(target: number, by: Color): Rec[] {
    const out: Rec[] = [];
    const B = this.#board;
    const tf = target & 7;
    const tr = target >> 3;
    for (const [df, dr] of KNIGHT_STEPS) {
      const f = tf + df;
      const r = tr + dr;
      if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      const p = B[r * 8 + f];
      if (p && p.color === by && p.type === 'n') out.push(p);
    }
    const pr = by === 'w' ? tr - 1 : tr + 1;
    if (pr >= 0 && pr < 8) {
      for (const df of [-1, 1]) {
        const f = tf + df;
        if (f < 0 || f > 7) continue;
        const p = B[pr * 8 + f];
        if (p && p.color === by && p.type === 'p') out.push(p);
      }
    }
    for (const [df, dr, diag] of RAYS) {
      let f = tf + df;
      let r = tr + dr;
      let step = 1;
      while (f >= 0 && f < 8 && r >= 0 && r < 8) {
        const p = B[r * 8 + f];
        if (p) {
          if (p.color === by && (p.type === 'q' || p.type === (diag ? 'b' : 'r') || (step === 1 && p.type === 'k'))) out.push(p);
          break;
        }
        f += df;
        r += dr;
        step++;
      }
    }
    return out;
  }
}

// ===========================================================================
// Story events
// ===========================================================================

export type StoryEventKind =
  | 'capture' | 'big-capture' | 'fork' | 'royal-fork' | 'pin' | 'skewer' | 'check' | 'double-check' | 'discovered'
  | 'mate' | 'sacrifice' | 'queen-sac' | 'promotion' | 'underpromotion' | 'brilliant' | 'great' | 'blunder' | 'miss'
  | 'castle' | 'en-passant' | 'death' | 'awaken' | 'last-stand' | 'comeback' | 'king-hunt' | 'first-blood' | 'revenge' | 'big-move';

export const STORY_EVENT_KINDS: readonly StoryEventKind[] = [
  'capture', 'big-capture', 'fork', 'royal-fork', 'pin', 'skewer', 'check', 'double-check', 'discovered',
  'mate', 'sacrifice', 'queen-sac', 'promotion', 'underpromotion', 'brilliant', 'great', 'blunder', 'miss',
  'castle', 'en-passant', 'death', 'awaken', 'last-stand', 'comeback', 'king-hunt', 'first-blood', 'revenge', 'big-move',
];

/**
 * A story moment. `actor` is the piece the card is about and `victim` the
 * piece it acted on (captured, forked, pinned...). For 'death' the card is an
 * elegy for the fallen piece: pass `{ actor: killer, victim: fallen }` (as
 * returned by Chronicle.apply), or `{ actor: fallen }` alone.
 */
export interface StoryEvent {
  kind: StoryEventKind;
  actor: PieceBio;
  victim?: PieceBio;
  ply: number;
  /** Chapter number: when set the card gets a roman-numeral chapter and a chapter-style title. */
  chapter?: number;
  /** Forced mate length for 'mate' cards announcing a mate (0 or absent = the mate itself). */
  mateIn?: number;
  /** Consecutive checks by the actor's side (e.g. Chronicle.streak()), used by 'king-hunt' lines. */
  streak?: number;
}

const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * Story beats the chronicle alone can detect for a move just applied, most
 * specific first. Tactics and verdicts (fork, pin, sacrifice, brilliant,
 * blunder, mate...) come from the analysis layer, not from here.
 */
export function storyBeats(chron: Chronicle, res: ApplyResult): StoryEventKind[] {
  const out: StoryEventKind[] = [];
  const { actor, victim } = res;
  if (res.castle) out.push('castle');
  if (res.promotion) out.push(res.promotion === 'q' ? 'promotion' : 'underpromotion');
  if (victim) {
    if (chron.dead().length === 1) out.push('first-blood');
    if (res.enPassant) out.push('en-passant');
    const kills = chron.killsOf(victim.id);
    if (kills.length >= 2 || kills.some((k) => res.ply - (k.capturedPly ?? 0) <= 8)) out.push('revenge');
    out.push(VALUE[victim.type] >= 5 ? 'big-capture' : 'capture');
    out.push('death');
  }
  const n = res.checkers.length;
  if (n >= 2) out.push('double-check');
  else if (n === 1) {
    if (res.checkers[0].id !== actor.id) out.push('discovered');
    out.push('check');
  }
  if (n && chron.streak(actor.color) >= 3) out.push('king-hunt');
  if ((actor.waited ?? 0) >= 10 || (actor.moves === 1 && res.ply >= 30)) out.push('awaken');
  if ((victim || n) && actor.type !== 'p' && actor.type !== 'k') {
    const officers = chron.alive(actor.color).filter((b) => b.type !== 'p' && b.type !== 'k');
    if (officers.length === 1) out.push('last-stand');
  }
  return out;
}

// ===========================================================================
// Turkish suffixes
// ===========================================================================

export type TrCase = 'abl' | 'loc' | 'dat' | 'acc' | 'gen' | 'ins' | 'poss';
export const TR_CASES: readonly TrCase[] = ['abl', 'loc', 'dat', 'acc', 'gen', 'ins', 'poss'];

const TR_VOWELS = 'aeıioöuü';
const TR_BACK = 'aıou';
const TR_VOICELESS = 'fstkçşhp';

/**
 * Turkish case suffix for a spoken word, by vowel harmony, consonant
 * assimilation and buffer consonants: trSuffix('dört', 'abl') === 'ten',
 * trSuffix('altı', 'dat') === 'ya', trSuffix('kale', 'gen') === 'nin'.
 */
export function trSuffix(word: string, c: TrCase): string {
  const w = word.toLocaleLowerCase('tr');
  let last = 'e';
  for (let i = w.length - 1; i >= 0; i--) {
    if (TR_VOWELS.includes(w[i])) {
      last = w[i];
      break;
    }
  }
  const two = TR_BACK.includes(last) ? 'a' : 'e';
  const four = last === 'a' || last === 'ı' ? 'ı' : last === 'e' || last === 'i' ? 'i' : last === 'o' || last === 'u' ? 'u' : 'ü';
  const end = w[w.length - 1] ?? '';
  const vowelEnd = TR_VOWELS.includes(end);
  const d = TR_VOICELESS.includes(end) ? 't' : 'd';
  switch (c) {
    case 'abl':
      return d + two + 'n';
    case 'loc':
      return d + two;
    case 'dat':
      return (vowelEnd ? 'y' : '') + two;
    case 'acc':
      return (vowelEnd ? 'y' : '') + four;
    case 'gen':
      return (vowelEnd ? 'n' : '') + four + 'n';
    case 'ins':
      return (vowelEnd ? 'y' : '') + 'l' + two;
    case 'poss':
      return (vowelEnd ? 's' : '') + four;
  }
}

/** A square with its Turkish case suffix, harmonized with the spoken rank digit: g1'den, e4'ten, h8'e, c6'ya. */
export function trSquare(square: string, c: TrCase): string {
  const word = TR_DIGIT_WORD[square[1]];
  return word ? `${square}'${trSuffix(word, c)}` : square;
}

/** A Turkish noun with its case suffix (no apostrophe): at -> atın, kale -> kaleyi. */
export function trNoun(word: string, c: TrCase): string {
  return word + trSuffix(word, c);
}

// ===========================================================================
// Personas
// ===========================================================================

export type PersonaScheme = 'fire' | 'gold' | 'teal' | 'violet' | 'ice' | 'blood' | 'mono' | 'toxic';
export type PersonaMood = 'heroic' | 'menacing' | 'tragic' | 'regal' | 'cunning' | 'relentless';

export interface Persona {
  type: PieceType;
  color: Color;
  /** e.g. 'THE DARK RIDER' / 'KARA SÜVARİ' (differs by color). */
  epithet: string;
  /** Short role, e.g. 'THE TRICKSTER'. */
  title: string;
  /** One-line creed, sentence case. */
  motto: string;
  scheme: PersonaScheme;
  sigil: 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
  mood: PersonaMood;
}

const SIGIL: Record<PieceType, Persona['sigil']> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const personaCache = new Map<string, Persona>();

function up(s: string, lang: Lang): string {
  return lang === 'tr' ? s.toLocaleUpperCase('tr') : s.toUpperCase();
}

/** The character a piece plays (frozen, cached). English when `lang` is omitted. */
export function persona(type: PieceType, color: Color, lang: Lang = 'en'): Persona {
  const key = type + color + lang;
  let p = personaCache.get(key);
  if (!p) {
    const d = PERSONAS[type];
    const side = d[color];
    p = Object.freeze({
      type,
      color,
      epithet: up(side.epithet[lang], lang),
      title: up(d.title[lang], lang),
      motto: side.motto[lang],
      scheme: side.scheme,
      sigil: SIGIL[type],
      mood: side.mood,
    });
    personaCache.set(key, p);
  }
  return p;
}

// ===========================================================================
// Story cards
// ===========================================================================

export interface StoryCard {
  /** 'CHAPTER III' / 'BÖLÜM III': only when the event has a chapter number. */
  chapter?: string;
  /** The huge line, all caps, at most 30 characters. */
  title: string;
  /** Optional bio-aware second line, all caps, at most 40 characters. */
  line?: string;
  /** Optional small whisper, sentence case. */
  sub?: string;
  /** Persona of the piece the card is about (the fallen piece for 'death'). */
  persona: Persona;
  lang: Lang;
}

/** Rendering context: s = subject (card is about it), o = counterpart. */
export interface StoryContext {
  ev: StoryEvent;
  s: PieceBio;
  o?: PieceBio;
  p: Persona;
  lang: Lang;
}

interface KindPlan {
  pools: readonly TitlePoolKey[];
  type: TypeGroup | null;
  chapters: readonly ChapterGroup[];
  sub: SubGroup;
}

/**
 * Which pools each event kind draws from. Shared pools and piece-type pools
 * are only attached where every line in them is true for that kind: the
 * 'hero' groups are fact-free, so they serve generic moments (big-move,
 * brilliant, pins...) in the actor's own voice.
 */
const PLAN: Record<StoryEventKind, KindPlan> = {
  capture: { pools: ['capture', 'strike'], type: 'capture', chapters: ['hunt'], sub: 'strike' },
  'big-capture': { pools: ['big-capture', 'capture', 'strike'], type: 'capture', chapters: ['hunt'], sub: 'strike' },
  fork: { pools: ['fork', 'tactic'], type: 'fork', chapters: ['trap'], sub: 'tactic' },
  'royal-fork': { pools: ['royal-fork', 'fork', 'tactic'], type: 'fork', chapters: ['trap', 'royal'], sub: 'tactic' },
  pin: { pools: ['pin', 'tactic'], type: 'hero', chapters: ['trap'], sub: 'tactic' },
  skewer: { pools: ['skewer', 'tactic'], type: 'hero', chapters: ['trap'], sub: 'tactic' },
  check: { pools: ['check', 'royal'], type: 'check', chapters: ['royal'], sub: 'royal' },
  'double-check': { pools: ['double-check', 'check', 'royal'], type: 'check', chapters: ['royal'], sub: 'royal' },
  discovered: { pools: ['discovered', 'tactic'], type: 'hero', chapters: ['trap'], sub: 'tactic' },
  mate: { pools: ['mate', 'royal'], type: 'check', chapters: ['royal', 'regicide'], sub: 'mate' },
  sacrifice: { pools: ['sacrifice', 'hero'], type: 'sacrifice', chapters: ['sacrifice'], sub: 'sacrifice' },
  'queen-sac': { pools: ['queen-sac', 'sacrifice', 'hero'], type: 'sacrifice', chapters: ['sacrifice'], sub: 'sacrifice' },
  promotion: { pools: ['promotion', 'rise'], type: 'hero', chapters: ['promotion'], sub: 'rise' },
  underpromotion: { pools: ['underpromotion', 'promotion', 'rise'], type: 'hero', chapters: ['promotion'], sub: 'rise' },
  brilliant: { pools: ['brilliant', 'hero'], type: 'hero', chapters: ['genius'], sub: 'hero' },
  great: { pools: ['great', 'hero'], type: 'hero', chapters: ['genius'], sub: 'hero' },
  blunder: { pools: ['blunder', 'doom'], type: null, chapters: ['folly'], sub: 'doom' },
  miss: { pools: ['miss', 'doom'], type: null, chapters: ['folly'], sub: 'doom' },
  castle: { pools: ['castle'], type: 'hero', chapters: ['castle'], sub: 'castle' },
  'en-passant': { pools: ['en-passant', 'strike'], type: 'capture', chapters: ['hunt'], sub: 'enpassant' },
  death: { pools: ['death', 'fall'], type: 'death', chapters: ['death'], sub: 'fall' },
  awaken: { pools: ['awaken'], type: 'awaken', chapters: ['awaken'], sub: 'awaken' },
  'last-stand': { pools: ['last-stand', 'hero'], type: 'hero', chapters: ['last-stand'], sub: 'laststand' },
  comeback: { pools: ['comeback', 'rise', 'hero'], type: 'hero', chapters: ['awaken'], sub: 'comeback' },
  'king-hunt': { pools: ['king-hunt', 'check', 'royal'], type: 'check', chapters: ['royal', 'kinghunt'], sub: 'royal' },
  'first-blood': { pools: ['first-blood', 'capture', 'strike'], type: 'capture', chapters: ['hunt'], sub: 'firstblood' },
  revenge: { pools: ['revenge', 'strike'], type: 'capture', chapters: ['revenge'], sub: 'revenge' },
  'big-move': { pools: ['big-move', 'hero'], type: 'hero', chapters: ['genius'], sub: 'hero' },
};

const TITLE_MAX = 30;
const TITLE_AIM = 22;
const LINE_MAX = 40;
const SUB_MAX = 80;
const TITLE_MEMORY = 30;
const LINE_MEMORY = 16;
const SUB_MEMORY = 12;

const recentTitles: string[] = [];
const recentLines: string[] = [];
const recentSubs: string[] = [];

/** Clears the anti-repeat memory (call on a new game). */
export function resetStoryMemory(): void {
  recentTitles.length = 0;
  recentLines.length = 0;
  recentSubs.length = 0;
}

function remember(list: string[], s: string, cap: number): void {
  const i = list.indexOf(s);
  if (i >= 0) list.splice(i, 1);
  list.push(s);
  if (list.length > cap) list.shift();
}

// ---- template rendering ----

const PLACEHOLDER = /\{(#?)([A-Za-z-]+)(?::([a-z]+))?\}/g;

function isCase(c: string | undefined): c is TrCase {
  return c !== undefined && (TR_CASES as readonly string[]).includes(c);
}

function pieceWord(t: PieceType | undefined, lang: Lang, cas: string | undefined): string | undefined {
  if (!t) return undefined;
  const w = PIECE_WORD[lang][t];
  if (cas === undefined || lang === 'en') return w;
  return isCase(cas) ? trNoun(w, cas) : undefined;
}

function squareWord(sq: string | null | undefined, lang: Lang, cas: string | undefined): string | undefined {
  if (!sq) return undefined;
  if (cas === undefined || lang === 'en') return sq;
  return isCase(cas) ? trSquare(sq, cas) : undefined;
}

function numberFor(key: string, ctx: StoryContext): number | undefined {
  const { s, o, ev } = ctx;
  switch (key) {
    case 'moves':
      return s.moves;
    case 'kills':
      return s.captures.length;
    case 'waited':
      return s.waited ?? 0;
    case 'dist':
      return s.distance;
    case 'checks':
      return s.checks;
    case 'vmoves':
      return o?.moves;
    case 'vkills':
      return o?.captures.length;
    case 'mate':
      return ev.mateIn !== undefined && ev.mateIn > 0 ? ev.mateIn : undefined;
    case 'streak':
      return ev.streak !== undefined && ev.streak > 0 ? ev.streak : undefined;
    case 'turn':
      return Math.max(1, Math.ceil(ev.ply / 2));
    case 'born':
      return s.bornPly ? Math.ceil(s.bornPly / 2) : undefined;
    default:
      return undefined;
  }
}

function resolve(key: string, cas: string | undefined, counted: boolean, ctx: StoryContext): string | undefined {
  const { s, o, lang } = ctx;
  if (counted) {
    const n = numberFor(key, ctx);
    const noun = COUNT_NOUN[key];
    if (n === undefined || n <= 0 || !noun) return undefined;
    return lang === 'tr' ? `${n} ${noun.tr}` : `${n} ${noun.en[n === 1 ? 0 : 1]}`;
  }
  switch (key) {
    case 'a':
      return pieceWord(s.type, lang, cas);
    case 'v':
      return pieceWord(o?.type, lang, cas);
    case 'last':
      return pieceWord(s.captures.at(-1), lang, cas);
    case 'vlast':
      return pieceWord(o?.captures.at(-1), lang, cas);
    case 'kill-list':
      return s.captures.length ? s.captures.map((t) => PIECE_WORD[lang][t]).join(', ') : undefined;
    case 'E':
      return ctx.p.epithet;
    case 'T':
      return ctx.p.title;
    case 'from':
      return squareWord(s.origin, lang, cas);
    case 'sq':
      return squareWord(s.square ?? s.capturedOn, lang, cas);
    case 'vfrom':
      return squareWord(o?.origin, lang, cas);
    case 'vsq':
      return squareWord(o?.square ?? o?.capturedOn, lang, cas);
  }
  const n = numberFor(key, ctx);
  return n === undefined ? undefined : String(n);
}

const CONDITION = /^\[([a-z0-9,]+)\]\s*/;

/** Template condition prefix (see storyBank.ts): [q] / [nb] piece types, [k2] kills, [w8] turns waited, [m1] moves made. */
function conditionHolds(spec: string, s: PieceBio): boolean {
  for (const c of spec.split(',')) {
    if (/^[pnbrqk]+$/.test(c)) {
      if (!c.includes(s.type)) return false;
      continue;
    }
    const m = /^([kwm])(\d+)$/.exec(c);
    if (!m) return false;
    const n = Number(m[2]);
    if (m[1] === 'k' && s.captures.length < n) return false;
    if (m[1] === 'w' && (s.waited ?? 0) < n) return false;
    if (m[1] === 'm' && s.moves !== n) return false;
  }
  return true;
}

/**
 * Fills a template; null when its condition prefix fails, when a placeholder
 * cannot be resolved for this context, or when it would print the same square
 * as both origin and current square ("F1 TO F1"). Does not change case.
 */
function fill(template: string, ctx: StoryContext): string | null {
  const { s, o } = ctx;
  let tpl = template;
  const cond = CONDITION.exec(tpl);
  if (cond) {
    if (!conditionHolds(cond[1], s)) return null;
    tpl = tpl.slice(cond[0].length);
  }
  if (tpl.includes('{from') && tpl.includes('{sq') && s.origin === (s.square ?? s.capturedOn)) return null;
  if (o && tpl.includes('{vfrom') && tpl.includes('{vsq') && o.origin === (o.square ?? o.capturedOn)) return null;
  let ok = true;
  const out = tpl.replace(PLACEHOLDER, (_m, hash: string, key: string, cas: string | undefined) => {
    const v = resolve(key, cas, hash === '#', ctx);
    if (v === undefined) ok = false;
    return v ?? '';
  });
  return ok ? out : null;
}

function renderInto(tpls: readonly string[], ctx: StoryContext, upper: boolean, max: number, out: Set<string>): void {
  for (const t of tpls) {
    const r = fill(t, ctx);
    if (r === null) continue;
    const s = upper ? up(r, ctx.lang) : r;
    if (s.length > 0 && s.length <= max) out.add(s);
  }
}

/** A template with a selection weight (piece-specific text is favored). */
type Weighted = readonly [template: string, weight: number];

/** Renders weighted templates (upper-cased, within `max`) into rendered text -> weight. */
function renderWeighted(cands: readonly Weighted[], ctx: StoryContext, max: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const [t, w] of cands) {
    const r = fill(t, ctx);
    if (r === null) continue;
    const s = up(r, ctx.lang);
    if (s.length === 0 || s.length > max) continue;
    const weight = w * (s.length <= TITLE_AIM ? 1 : 0.35);
    out.set(s, Math.max(out.get(s) ?? 0, weight));
  }
  return out;
}

function weightedPick(items: readonly string[], rng: () => number, weight: (s: string) => number): string {
  let total = 0;
  for (const s of items) total += weight(s);
  let x = rng() * total;
  for (const s of items) {
    x -= weight(s);
    if (x <= 0) return s;
  }
  return items[items.length - 1];
}

const flatWeight = (): number => 1;

function pickFresh(
  cands: Iterable<string>,
  recent: readonly string[],
  rng: () => number,
  weight: (s: string) => number = flatWeight,
): string | undefined {
  const fresh: string[] = [];
  for (const c of cands) if (!recent.includes(c)) fresh.push(c);
  return fresh.length ? weightedPick(fresh, rng, weight) : undefined;
}

function pickOldest(cands: Iterable<string>, recent: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestIdx = Infinity;
  for (const c of cands) {
    const i = recent.indexOf(c);
    if (i < bestIdx) {
      best = c;
      bestIdx = i;
    }
  }
  return best;
}

/** Weight of piece-specific titles and of titles naming the piece or its persona, against generic ones (1). */
const TYPE_WEIGHT = 2.4;
const PERSONAL_WEIGHT = 1.6;
const PERSONAL = /\{(?:E|T|a)[}:]/;

function titleCandidates(kind: StoryEventKind, type: PieceType, lang: Lang): Weighted[] {
  const plan = PLAN[kind];
  const out: Weighted[] = [];
  for (const k of plan.pools) for (const t of TITLES[k][lang]) out.push([t, PERSONAL.test(t) ? PERSONAL_WEIGHT : 1]);
  if (plan.type) for (const t of TYPE_TITLES[type][plan.type][lang]) out.push([t, TYPE_WEIGHT]);
  return out;
}

function chapterCandidates(kind: StoryEventKind, type: PieceType, lang: Lang): Weighted[] {
  const out: Weighted[] = [];
  for (const g of PLAN[kind].chapters) for (const t of CHAPTERS[g][lang]) out.push([t, PERSONAL_WEIGHT]);
  for (const t of TYPE_CHAPTERS[type][lang]) out.push([t, PERSONAL_WEIGHT]);
  for (const t of CHAPTERS.generic[lang]) out.push([t, PERSONAL.test(t) ? PERSONAL_WEIGHT : 1]);
  return out;
}

function titleTemplates(kind: StoryEventKind, type: PieceType, lang: Lang): string[] {
  return titleCandidates(kind, type, lang).map(([t]) => t);
}

function chapterTemplates(kind: StoryEventKind, type: PieceType, lang: Lang): string[] {
  return chapterCandidates(kind, type, lang).map(([t]) => t);
}

function lineTemplates(tag: LineTag, type: PieceType, lang: Lang): readonly string[] {
  if (tag === 'offering') return [...SAC_LINES[type][lang], ...LINES.offering[lang]];
  return LINES[tag][lang];
}

/** Line tags this event's biographies support, with a base priority. */
function lineTags(ctx: StoryContext): Array<[LineTag, number]> {
  const { ev, s, o } = ctx;
  const k = ev.kind;
  const t: Array<[LineTag, number]> = [];
  const kills = s.captures.length;
  const waited = s.waited ?? 0;
  if (k === 'death') {
    if (s.moves === 0) t.push(['elegy-virgin', 95]);
    if (kills > 0) t.push(['elegy-killer', 90]);
    t.push(['elegy', 80]);
    if (s.promotedFrom) t.push(['promoted', 70]);
    if (s.distance >= 24) t.push(['traveler', 40]);
    return t;
  }
  const promo = k === 'promotion' || k === 'underpromotion';
  if (promo) t.push(['ascend', 100]);
  if (k === 'sacrifice' || k === 'queen-sac') t.push(['offering', 92]);
  if (k === 'mate' && (ev.mateIn ?? 0) > 0) t.push(['mate-in', 100]);
  if (k === 'king-hunt' && (ev.streak ?? 0) >= 2) t.push(['streak', 95]);
  if (k === 'revenge' && o && o.captures.length) t.push(['revenge', 95]);
  if (k === 'first-blood' && o) t.push(['firstblood', 90]);
  if (k === 'last-stand') t.push(['laststand', 90]);
  if (k === 'castle') t.push(['castle', 60]);
  if (k === 'awaken') {
    if (waited >= 4) t.push(['idle', 95]);
    if (s.moves === 1) t.push(['firstmove', 92]);
  } else {
    if (waited >= 8) t.push(['idle', 65]);
    if (s.moves === 1 && ev.ply >= 16) t.push(['firstmove', 60]);
  }
  if (s.promotedFrom && !promo) t.push(['promoted', 75]);
  if (kills >= 3) t.push(['serial', 70]);
  else if (kills >= 1) t.push(['killer', 45]);
  // "Kill number 3" only when this very move is the kill.
  const killsNow = !!o && o.capturedPly !== undefined && (o.capturedBy ?? s.id) === s.id;
  if (killsNow && kills >= 1) t.push(['killnow', 50]);
  if (s.checks >= 3) t.push(['checker', 50]);
  if (s.distance >= 24) t.push(['traveler', 40]);
  if (o && o.capturedPly !== undefined) {
    if (o.moves === 0 && ev.ply >= 12) t.push(['vvirgin', 55]);
    if (o.captures.length && k !== 'revenge') t.push(['vkiller', 55]);
    if (o.moves >= 8) t.push(['vveteran', 45]);
    t.push(['vdead', 25]);
  }
  if (o) t.push(['vorigin', 15]);
  t.push(['origin', 10]);
  return t;
}

function chooseTitle(cands: readonly Weighted[], ctx: StoryContext, rng: () => number): string | undefined {
  const rendered = renderWeighted(cands, ctx, TITLE_MAX);
  return pickFresh(rendered.keys(), recentTitles, rng, (s) => rendered.get(s) ?? 1);
}

function chooseLine(ctx: StoryContext, rng: () => number, title: string): string | undefined {
  const tags = lineTags(ctx);
  let top = 0;
  for (const [, score] of tags) top = Math.max(top, score);
  if (top < 25 && rng() > 0.65) return undefined;
  const ranked = tags.map(([tag, score]) => [tag, score + rng() * 20] as const).sort((a, b) => b[1] - a[1]);
  for (const [tag] of ranked) {
    const set = new Set<string>();
    renderInto(lineTemplates(tag, ctx.s.type, ctx.lang), ctx, true, LINE_MAX, set);
    set.delete(title);
    const pick = pickFresh(set, recentLines, rng);
    if (pick) return pick;
  }
  return undefined;
}

function chooseSub(ctx: StoryContext, plan: KindPlan, rng: () => number): string | undefined {
  const r = rng();
  if (r < 0.15) return undefined;
  // The persona's creed fits any moment of its own, but not a blunder or a miss.
  const creedFits = ctx.ev.kind !== 'blunder' && ctx.ev.kind !== 'miss';
  if (creedFits && r < 0.4 && !recentSubs.includes(ctx.p.motto)) return ctx.p.motto;
  const set = new Set<string>();
  renderInto(SUBS[plan.sub][ctx.lang], ctx, false, SUB_MAX, set);
  return pickFresh(set, recentSubs, rng);
}

/** Roman numerals for chapter cards (1..3999). */
export function roman(n: number): string {
  const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  const syms = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
  let v = Math.max(1, Math.min(3999, Math.floor(n)));
  let out = '';
  for (let i = 0; i < vals.length; i++) {
    while (v >= vals[i]) {
      out += syms[i];
      v -= vals[i];
    }
  }
  return out;
}

/**
 * Builds a cinematic card for a story moment. `mode` 'mix' picks the language
 * per card (about 50/50). Titles never repeat within the last 30 cards of a
 * game (call resetStoryMemory() on a new game); lines and whispers avoid
 * recent repeats too. Pass a seeded `rng` for deterministic output.
 */
export function tellStory(ev: StoryEvent, mode: 'tr' | 'en' | 'mix' = 'en', rng: () => number = Math.random): StoryCard {
  const lang: Lang = mode === 'mix' ? (rng() < 0.5 ? 'tr' : 'en') : mode === 'tr' ? 'tr' : 'en';
  const kind: StoryEventKind = PLAN[ev.kind] ? ev.kind : 'big-move';
  const isDeath = kind === 'death';
  const s = isDeath ? (ev.victim ?? ev.actor) : ev.actor;
  const o = isDeath ? (ev.victim ? ev.actor : undefined) : ev.victim;
  const p = persona(s.type, s.color, lang);
  const ctx: StoryContext = { ev, s, o, p, lang };
  const enCtx: StoryContext = lang === 'en' ? ctx : { ev, s, o, p: persona(s.type, s.color, 'en'), lang: 'en' };
  const plan = PLAN[kind];

  let chapter: string | undefined;
  let title: string | undefined;
  if (ev.chapter !== undefined && Number.isFinite(ev.chapter) && ev.chapter >= 1) {
    chapter = (lang === 'tr' ? 'BÖLÜM ' : 'CHAPTER ') + roman(ev.chapter);
    title = chooseTitle(chapterCandidates(kind, s.type, lang), ctx, rng);
  }
  title ??= chooseTitle(titleCandidates(kind, s.type, lang), ctx, rng);
  // The Turkish bank is smaller: fall back to English before repeating a title.
  if (title === undefined && lang === 'tr') title = chooseTitle(titleCandidates(kind, s.type, 'en'), enCtx, rng);
  if (title === undefined) {
    const rendered = renderWeighted(titleCandidates(kind, s.type, lang), ctx, TITLE_MAX);
    title = pickOldest(rendered.keys(), recentTitles) ?? p.epithet;
  }
  remember(recentTitles, title, TITLE_MEMORY);

  const card: StoryCard = { title, persona: p, lang };
  if (chapter) card.chapter = chapter;
  const line = chooseLine(ctx, rng, title);
  if (line) {
    card.line = line;
    remember(recentLines, line, LINE_MEMORY);
  }
  const sub = chooseSub(ctx, plan, rng);
  if (sub) {
    card.sub = sub;
    remember(recentSubs, sub, SUB_MEMORY);
  }
  return card;
}

// ===========================================================================
// Introspection (stats for tooling, internals for tests)
// ===========================================================================

function countBi(list: Iterable<Bi>): { en: number; tr: number } {
  let en = 0;
  let tr = 0;
  for (const b of list) {
    en += b.en.length;
    tr += b.tr.length;
  }
  return { en, tr };
}

/** Number of templates per category and language. */
export function storyStats(): Record<'titles' | 'typeTitles' | 'chapters' | 'lines' | 'subs' | 'total', { en: number; tr: number }> {
  const titles = countBi(Object.values(TITLES));
  const typeTitles = countBi(Object.values(TYPE_TITLES).flatMap((g) => Object.values(g)));
  const chapters = countBi([...Object.values(CHAPTERS), ...Object.values(TYPE_CHAPTERS)]);
  const lines = countBi([...Object.values(LINES), ...Object.values(SAC_LINES)]);
  const subs = countBi(Object.values(SUBS));
  const all = [titles, typeTitles, chapters, lines, subs];
  const total = { en: all.reduce((a, b) => a + b.en, 0), tr: all.reduce((a, b) => a + b.tr, 0) };
  return { titles, typeTitles, chapters, lines, subs, total };
}

/** Internals exposed for the unit tests only. */
export const _storyInternals = { fill, up, titleTemplates, chapterTemplates, lineTemplates, lineTags, PLAN };
