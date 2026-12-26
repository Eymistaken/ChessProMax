import { Chess, type Move, type Square as CjsSquare } from 'chess.js';
import type { Classification, Color, MoveVerdict, PieceType } from '../analysis/types.ts';
import type { GptPlyInfo } from '../gpt/brain.ts';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface TimeControl {
  id: string;
  initialMs: number;
  incrementMs: number;
  family: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'custom';
}

export function makeTimeControl(minutes: number, incSeconds: number, id?: string): TimeControl {
  const est = minutes * 60 + incSeconds * 40;
  const family: TimeControl['family'] = id === 'custom'
    ? 'custom'
    : est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
  return {
    id: id ?? `${minutes}+${incSeconds}`,
    initialMs: Math.round(minutes * 60_000),
    incrementMs: Math.round(incSeconds * 1000),
    family,
  };
}

export const TIME_CONTROLS: TimeControl[] = [
  makeTimeControl(1, 0),
  makeTimeControl(2, 1),
  makeTimeControl(3, 0),
  makeTimeControl(3, 2),
  makeTimeControl(5, 0),
  makeTimeControl(5, 3),
  makeTimeControl(10, 0),
  makeTimeControl(10, 5),
  makeTimeControl(15, 10),
  makeTimeControl(30, 0),
  makeTimeControl(30, 20),
];

export type ResultReason =
  | 'checkmate'
  /** Online: the game was called off before both players moved. */
  | 'aborted'
  /** Online: the opponent left and the victory was claimed. */
  | 'abandoned'
  /** Online: a player did not make the first move in time. */
  | 'noStart'
  /** Online: Lichess ended the game (fair play). */
  | 'cheat'
  | 'unknown'
  | 'resign'
  | 'timeout'
  | 'timeout-insufficient'
  | 'stalemate'
  | 'threefold'
  | 'fifty-move'
  | 'insufficient'
  | 'agreement';

export interface GameResult {
  winner: Color | null;
  reason: ResultReason;
}

export interface PlyRecord {
  uci: string;
  san: string;
  color: Color;
  from: string;
  to: string;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  fenBefore: string;
  fenAfter: string;
  /** Mover's clock before the move (ms), timed games only. */
  clockBeforeMs?: number;
  /** Mover's clock after the move incl. increment (ms). */
  clockAfterMs?: number;
  /** Think time spent on this move (ms). */
  spentMs?: number;
  verdict?: MoveVerdict;
  classification?: Classification;
  drama?: number;
  primary?: string;
  /** Story card shown (or prepared) for this move. */
  card?: { title: string; line?: string; sub?: string };
  /** The ChatGPT opponent's move: whether it broke the rules, and how. */
  gpt?: GptPlyInfo;
}

/**
/**
 * Who plays the other side: a second person on this device, the computer
 * (Stockfish, or one of the parodies: persona 'gpt' or 'evil', Stockfish underneath), a
 * player on Lichess (`color` is this player's side), or nobody here at all
 * (a Lichess TV game being watched).
 */
export type OpponentSpec =
  | { kind: 'human' }
  | { kind: 'ai'; level: number; color: Color; persona?: 'gpt' | 'evil' }
  | {
      kind: 'lichess';
      gameId: string;
      color: Color;
      rated: boolean;
      speed: string;
      /** The opponent's Lichess username. */
      opponent: string;
      /** Days per move for correspondence games. */
      days?: number;
    }
  | { kind: 'tv'; channel: string; gameId: string; orientation: Color };

export interface SavedGame {
  v: 1;
  opponent?: OpponentSpec;
  /** Championship position the game started from (see core/championship.ts). */
  challenge?: string;
  id: string;
  createdAt: number;
  updatedAt: number;
  tc: TimeControl | null;
  names: { w: string; b: string };
  startFen: string;
  plies: PlyRecord[];
  clocks: { w: number; b: number };
  result: GameResult | null;
  /** The ChatGPT opponent's state of mind (see gpt/brain.ts). */
  gpt?: unknown;
  /** Evil Gotham's (see evil/brain.ts). */
  evil?: unknown;
}

/** A move that broke the rules (ChatGPT, or Evil Gotham's laser): the position after it is written over the board. */
export interface ForcedInput {
  from: string;
  to: string;
  piece: PieceType;
  san: string;
  fenAfter: string;
  /** A piece of the other side it removed (its own pieces it removes do not count as captures). */
  captured?: PieceType;
  promotion?: PieceType;
  gpt: GptPlyInfo;
}

export interface MoveInput {
  from: string;
  to: string;
  promotion?: PieceType;
}

export interface AppliedMove {
  move: Move;
  ply: PlyRecord;
  /** Rook hop for castling. */
  rookMove?: { from: string; to: string };
  /** Square of the pawn removed by en passant. */
  epCaptureSquare?: string;
  result: GameResult | null;
}

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/**
 * Whether `color` could still possibly deliver checkmate by any legal sequence
 * (used to decide timeout vs insufficient material => draw).
 * Conservative simplification of the FIDE rule.
 */
export function canEverMate(chess: Chess, color: Color): boolean {
  const own: { type: PieceType; sqColor: number }[] = [];
  const opp: { type: PieceType; sqColor: number }[] = [];
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.type === 'k') continue;
      const entry = { type: p.type as PieceType, sqColor: (r + f) % 2 };
      (p.color === color ? own : opp).push(entry);
    }
  }
  if (own.length === 0) return false;
  if (own.some((p) => p.type === 'p' || p.type === 'r' || p.type === 'q')) return true;
  // Only minor pieces left for `color`.
  const knights = own.filter((p) => p.type === 'n').length;
  const bishops = own.filter((p) => p.type === 'b');
  if (knights === 0) {
    const sameColor = bishops.every((b) => b.sqColor === bishops[0].sqColor);
    if (sameColor) {
      // Bishops on one color can only mate if the opponent has something that
      // can block on the other color (a knight, a pawn, or an opposite bishop).
      return opp.some((p) => p.type === 'n' || p.type === 'p' || (p.type === 'b' && p.sqColor !== bishops[0].sqColor) || p.type === 'r' || p.type === 'q');
    }
    return true;
  }
  if (knights === 1 && bishops.length === 0) {
    // A lone knight needs an opposing piece to self-block.
    return opp.length > 0;
  }
  return true;
}

type GameEvent = 'move' | 'undo' | 'end' | 'clock';

/**
 * Game session: rules (chess.js), history, clocks and results. No rendering.
 */
export class Game {
  readonly chess: Chess;
  id: string;
  createdAt: number;
  tc: TimeControl | null;
  names: { w: string; b: string };
  startFen: string;
  plies: PlyRecord[] = [];
  clocks = { w: 0, b: 0 };
  result: GameResult | null = null;
  opponent: OpponentSpec = { kind: 'human' };
  /** Championship position this game started from, if any. */
  challenge: string | null = null;
  /** The ChatGPT opponent's state, saved with the game. */
  gptState: unknown = null;
  /** Set while (and after) Evil Gotham is the opponent. */
  evilState: unknown = null;

  /** performance.now() when the running clock last started counting. */
  private runningSince: number | null = null;
  private holdDepth = 0;
  private holdStartedAt = 0;
  private paused = true;
  private listeners = new Map<GameEvent, Set<() => void>>();

  constructor(opts: { tc: TimeControl | null; names?: { w: string; b: string }; startFen?: string; id?: string; opponent?: OpponentSpec; challenge?: string | null }) {
    this.startFen = opts.startFen ?? START_FEN;
    if (opts.opponent) this.opponent = opts.opponent;
    this.challenge = opts.challenge ?? null;
    this.chess = new Chess(this.startFen);
    this.tc = opts.tc;
    this.names = opts.names ?? { w: '', b: '' };
    this.id = opts.id ?? newId();
    this.createdAt = Date.now();
    if (this.tc) this.clocks = { w: this.tc.initialMs, b: this.tc.initialMs };
  }

  on(ev: GameEvent, fn: () => void): () => void {
    let set = this.listeners.get(ev);
    if (!set) this.listeners.set(ev, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(ev: GameEvent): void {
    this.listeners.get(ev)?.forEach((fn) => fn());
  }

  get turn(): Color {
    return this.chess.turn() as Color;
  }

  get fen(): string {
    return this.chess.fen();
  }

  get isOver(): boolean {
    return this.result !== null;
  }

  /** The computer's color, or null in a two-player game. */
  get aiColor(): Color | null {
    return this.opponent.kind === 'ai' ? this.opponent.color : null;
  }

  /** Whether `color` is played on this device. */
  isLocal(color: Color): boolean {
    const o = this.opponent;
    if (o.kind === 'ai') return color !== o.color;
    if (o.kind === 'lichess') return color === o.color;
    if (o.kind === 'tv') return false;
    return true;
  }

  /** Against Stockfish or on Lichess: the side played here (null for two players on one device, or TV). */
  get localColor(): Color | null {
    const o = this.opponent;
    if (o.kind === 'ai') return o.color === 'w' ? 'b' : 'w';
    if (o.kind === 'lichess') return o.color;
    return null;
  }

  /** A game on Lichess against a person. */
  get isOnline(): boolean {
    return this.opponent.kind === 'lichess';
  }

  /** A Lichess TV game: this device only watches. */
  get isSpectating(): boolean {
    return this.opponent.kind === 'tv';
  }

  /** The clocks come from a server (Lichess): they never pause and only the server ends the game on time. */
  get externalClock(): boolean {
    return this.opponent.kind === 'lichess' || this.opponent.kind === 'tv';
  }

  get isTimed(): boolean {
    return this.tc !== null;
  }

  /** Clocks run only after both sides made their first move. */
  private clockShouldRun(): boolean {
    if (this.externalClock) return this.isTimed && !this.result && this.serverRunning;
    return this.isTimed && !this.result && !this.paused && this.plies.length >= 2;
  }

  /** The server says the side to move's clock is running. */
  private serverRunning = false;

  /**
   * Sets both clocks from the server (ms left) and whether the side to move's
   * clock runs; between two updates the running clock counts down locally.
   */
  setServerClocks(w: number, b: number, running: boolean, now = performance.now()): void {
    this.clocks = { w: Math.max(0, w), b: Math.max(0, b) };
    this.serverRunning = running;
    this.runningSince = running && this.isTimed && !this.result ? now : null;
    this.emit('clock');
  }

  /** Ends the game with a result decided elsewhere (the server). */
  finishWith(result: GameResult): void {
    if (this.result) return;
    this.finish(result);
  }

  private syncRunning(now = performance.now()): void {
    const shouldRun = this.clockShouldRun() && this.holdDepth === 0;
    if (shouldRun && this.runningSince === null) this.runningSince = now;
    if (!shouldRun && this.runningSince !== null) {
      this.clocks[this.turn] -= now - this.runningSince;
      this.runningSince = null;
    }
  }

  /** Remaining time for a side in ms (live). */
  timeLeft(color: Color, now = performance.now()): number {
    if (!this.tc) return Infinity;
    let t = this.clocks[color];
    if (color === this.turn && this.runningSince !== null) t -= now - this.runningSince;
    return Math.max(0, t);
  }

  isClockRunning(): boolean {
    return this.runningSince !== null;
  }

  setPaused(p: boolean): void {
    if (this.paused === p) return;
    const now = performance.now();
    if (p) {
      this.syncRunning(now);
      this.paused = true;
      this.syncRunning(now);
    } else {
      this.paused = false;
      this.syncRunning(now);
    }
    this.emit('clock');
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Temporarily stop charging time (cinematics). Nestable. */
  holdClock(): void {
    if (this.externalClock) return;
    if (this.holdDepth === 0) {
      this.syncRunning();
      this.holdStartedAt = performance.now();
    }
    this.holdDepth++;
    this.syncRunning();
  }

  releaseClock(): void {
    if (this.externalClock || this.holdDepth === 0) return;
    this.holdDepth--;
    this.syncRunning();
  }

  /** Called every frame; detects flag falls. Returns true if the game just ended. */
  tick(now = performance.now()): boolean {
    if (!this.tc || this.result || this.runningSince === null || this.externalClock) return false;
    const color = this.turn;
    if (this.timeLeft(color, now) <= 0) {
      this.clocks[color] = 0;
      this.runningSince = null;
      const opp: Color = color === 'w' ? 'b' : 'w';
      this.finish(canEverMate(this.chess, opp) ? { winner: opp, reason: 'timeout' } : { winner: null, reason: 'timeout-insufficient' });
      return true;
    }
    return false;
  }

  pieceAt(sq: string): { type: PieceType; color: Color } | null {
    const p = this.chess.get(sq as CjsSquare);
    return p ? { type: p.type as PieceType, color: p.color as Color } : null;
  }

  legalMovesFrom(sq: string): Move[] {
    if (this.result) return [];
    return this.chess.moves({ square: sq as CjsSquare, verbose: true });
  }

  needsPromotion(from: string, to: string): boolean {
    return this.legalMovesFrom(from).some((m) => m.to === to && !!m.promotion);
  }

  isLegal(from: string, to: string): boolean {
    return this.legalMovesFrom(from).some((m) => m.to === to);
  }

  kingSquare(color: Color): string | null {
    const board = this.chess.board();
    for (const row of board) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
    return null;
  }

  material(): { w: number; b: number } {
    const m = { w: 0, b: 0 };
    for (const row of this.chess.board()) for (const p of row) if (p) m[p.color as Color] += PIECE_VALUE[p.type as PieceType];
    return m;
  }

  /** Captured pieces by each side (pieces the side has taken). */
  captures(): { w: PieceType[]; b: PieceType[] } {
    const out: { w: PieceType[]; b: PieceType[] } = { w: [], b: [] };
    for (const p of this.plies) if (p.captured) out[p.color].push(p.captured);
    return out;
  }

  move(input: MoveInput, now = performance.now()): AppliedMove | null {
    if (this.result) return null;
    const fenBefore = this.chess.fen();
    const mover = this.turn;
    let mv: Move;
    try {
      mv = this.chess.move({ from: input.from, to: input.to, promotion: input.promotion ?? 'q' });
    } catch {
      return null;
    }
    // Clocks.
    let clockBeforeMs: number | undefined;
    let clockAfterMs: number | undefined;
    let spentMs: number | undefined;
    if (this.tc) {
      const running = this.runningSince !== null;
      clockBeforeMs = this.clocks[mover];
      if (running) {
        spentMs = now - (this.runningSince as number);
        this.clocks[mover] -= spentMs;
        this.runningSince = null;
      }
      // Fischer increment once the clocks are actually running.
      if (running) this.clocks[mover] += this.tc.incrementMs;
      clockAfterMs = this.clocks[mover];
    }
    const ply: PlyRecord = {
      uci: mv.from + mv.to + (mv.promotion ?? ''),
      san: mv.san,
      color: mover,
      from: mv.from,
      to: mv.to,
      piece: mv.piece as PieceType,
      captured: mv.captured as PieceType | undefined,
      promotion: mv.promotion as PieceType | undefined,
      fenBefore,
      fenAfter: this.chess.fen(),
      clockBeforeMs,
      clockAfterMs,
      spentMs,
    };
    this.plies.push(ply);

    let rookMove: AppliedMove['rookMove'];
    if (mv.isKingsideCastle()) {
      const r = mover === 'w' ? '1' : '8';
      rookMove = { from: 'h' + r, to: 'f' + r };
    } else if (mv.isQueensideCastle()) {
      const r = mover === 'w' ? '1' : '8';
      rookMove = { from: 'a' + r, to: 'd' + r };
    }
    const epCaptureSquare = mv.isEnPassant() ? mv.to[0] + mv.from[1] : undefined;

    const result = this.detectRuleEnd(mover);
    if (result) this.finish(result, false);
    else this.syncRunning(now);
    this.emit('move');
    if (result) this.emit('end');
    return { move: mv, ply, rookMove, epCaptureSquare, result };
  }

  /**
   * A move that breaks the rules (the ChatGPT opponent): the new position is
   * loaded as it is. Clocks run as for any move; the result is checked by the
   * rules on the new position.
   */
  forceMove(input: ForcedInput, now = performance.now()): { ply: PlyRecord; result: GameResult | null } | null {
    if (this.result) return null;
    const fenBefore = this.chess.fen();
    const mover = this.turn;
    try {
      this.chess.load(input.fenAfter);
    } catch {
      return null;
    }
    let clockBeforeMs: number | undefined;
    let clockAfterMs: number | undefined;
    let spentMs: number | undefined;
    if (this.tc) {
      const running = this.runningSince !== null;
      clockBeforeMs = this.clocks[mover];
      if (running) {
        spentMs = now - (this.runningSince as number);
        this.clocks[mover] -= spentMs;
        this.runningSince = null;
        this.clocks[mover] += this.tc.incrementMs;
      }
      clockAfterMs = this.clocks[mover];
    }
    const ply: PlyRecord = {
      uci: input.from + input.to + (input.promotion ?? ''),
      san: input.san,
      color: mover,
      from: input.from,
      to: input.to,
      piece: input.piece,
      captured: input.captured,
      promotion: input.promotion,
      fenBefore,
      fenAfter: this.chess.fen(),
      clockBeforeMs,
      clockAfterMs,
      spentMs,
      gpt: input.gpt,
    };
    this.plies.push(ply);
    const result = this.detectRuleEnd(mover);
    if (result) this.finish(result, false);
    else this.syncRunning(now);
    this.emit('move');
    if (result) this.emit('end');
    return { ply, result };
  }

  /** Some move of this game broke the rules (chess.js no longer has the whole history). */
  get hasForced(): boolean {
    return this.plies.some((p) => p.gpt?.illegal);
  }

  private detectRuleEnd(mover: Color): GameResult | null {
    const c = this.chess;
    if (c.isCheckmate()) return { winner: mover, reason: 'checkmate' };
    if (c.isStalemate()) return { winner: null, reason: 'stalemate' };
    // On Lichess the server decides (and announces) the other draws.
    if (this.externalClock) return null;
    if (c.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
    if (c.isThreefoldRepetition()) return { winner: null, reason: 'threefold' };
    if (c.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty-move' };
    return null;
  }

  private stopRunning(now = performance.now()): void {
    if (this.runningSince !== null) {
      this.clocks[this.turn] -= now - this.runningSince;
      this.runningSince = null;
    }
  }

  private finish(result: GameResult, emit = true): void {
    this.stopRunning();
    this.result = result;
    if (emit) this.emit('end');
  }

  resign(color: Color): void {
    if (this.result) return;
    this.finish({ winner: color === 'w' ? 'b' : 'w', reason: 'resign' });
  }

  agreeDraw(): void {
    if (this.result) return;
    this.finish({ winner: null, reason: 'agreement' });
  }

  canUndo(): boolean {
    return this.plies.length > 0;
  }

  /** Take back the last ply (both players agreed). Restores the mover's clock. */
  undo(): PlyRecord | null {
    if (!this.plies.length) return null;
    this.stopRunning();
    const ply = this.plies.pop()!;
    // After a rule-breaking move chess.js only knows the moves since then:
    // the game is replayed from the start, so its history (PGN, repetitions) stays whole.
    if (ply.gpt?.illegal || this.hasForced || !this.chess.undo()) this.replay();
    if (this.tc && ply.clockBeforeMs !== undefined) this.clocks[ply.color] = ply.clockBeforeMs;
    this.result = null;
    this.syncRunning();
    this.emit('undo');
    return ply;
  }

  /** Rebuilds the chess.js state from the start position and the plies (rule-breaking ones are loaded as positions). */
  private replay(): void {
    this.chess.load(this.startFen);
    for (const p of this.plies) {
      try {
        if (p.gpt?.illegal) this.chess.load(p.fenAfter);
        else this.chess.move({ from: p.from, to: p.to, promotion: p.promotion ?? 'q' });
      } catch {
        this.chess.load(p.fenAfter);
      }
    }
  }

  serialize(): SavedGame {
    // Snapshot live clocks without disturbing the run state.
    const now = performance.now();
    return {
      v: 1,
      id: this.id,
      createdAt: this.createdAt,
      updatedAt: Date.now(),
      tc: this.tc,
      names: this.names,
      startFen: this.startFen,
      plies: this.plies,
      clocks: this.tc ? { w: this.timeLeft('w', now), b: this.timeLeft('b', now) } : { w: 0, b: 0 },
      result: this.result,
      opponent: this.opponent,
      ...(this.challenge ? { challenge: this.challenge } : {}),
      ...(this.gptState ? { gpt: this.gptState } : {}),
      ...(this.evilState ? { evil: this.evilState } : {}),
    };
  }

  static restore(saved: SavedGame): Game {
    const g = new Game({ tc: saved.tc, names: saved.names, startFen: saved.startFen, id: saved.id, opponent: saved.opponent, challenge: saved.challenge ?? null });
    g.createdAt = saved.createdAt;
    g.gptState = saved.gpt ?? null;
    g.evilState = saved.evil ?? null;
    for (const p of saved.plies) {
      try {
        if (p.gpt?.illegal) g.chess.load(p.fenAfter);
        else g.chess.move({ from: p.from, to: p.to, promotion: p.promotion ?? 'q' });
        g.plies.push(p);
      } catch {
        // A move that no longer replays: its saved position still stands, if it is one.
        try {
          g.chess.load(p.fenAfter);
          g.plies.push(p);
        } catch {
          break;
        }
      }
    }
    if (saved.tc) g.clocks = { ...saved.clocks };
    g.result = saved.result;
    g.paused = true;
    return g;
  }

  pgn(): string {
    const date = new Date(this.createdAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    this.chess.setHeader('Event', 'ChessProMax');
    this.chess.setHeader('Date', `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`);
    this.chess.setHeader('White', this.names.w || 'White');
    this.chess.setHeader('Black', this.names.b || 'Black');
    if (this.tc) this.chess.setHeader('TimeControl', `${this.tc.initialMs / 1000}+${this.tc.incrementMs / 1000}`);
    const r = this.result;
    const res = !r ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2';
    this.chess.setHeader('Result', res);
    if (!this.hasForced && this.chess.history().length === this.plies.length) return this.chess.pgn();
    // Moves that broke the rules cannot be replayed by a PGN reader: the
    // movetext is written out by hand, each such move marked in a comment.
    // (chess.js marks every loaded position as a set-up start: those headers are not this game's.)
    const head = Object.entries(this.chess.getHeaders())
      .filter(([k]) => k !== 'SetUp' && k !== 'FEN')
      .map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`);
    if (this.startFen !== START_FEN) head.push(`[SetUp "1"]`, `[FEN "${this.startFen}"]`);
    const parts: string[] = [];
    this.plies.forEach((p, i) => {
      const no = Number(p.fenBefore.split(' ')[5]) || Math.floor(i / 2) + 1;
      if (p.color === 'w') parts.push(`${no}.`);
      else if (i === 0 || this.plies[i - 1].color === 'b') parts.push(`${no}...`);
      parts.push(p.san + (p.gpt?.illegal ? ' {illegal}' : ''));
    });
    parts.push(res);
    return `${head.join('\n')}\n\n${parts.join(' ')}\n`;
  }
}
