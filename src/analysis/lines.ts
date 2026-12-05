/**
 * Post-game analysis: Stockfish's best lines (MultiPV) for one position at a
 * time, the way lichess shows them under the board of a finished game.
 *
 * The analyst runs its own engine worker, separate from the move judge and
 * from the computer opponent, so stepping through a finished game never cuts
 * the judge's late verdicts short and the opponent's handicaps never leak in.
 * The worker starts on first use.
 */

import { Chess } from 'chess.js';
import { UciEngine, createWorkerTransport, type EngineTransport, type SearchHandle } from './engine.ts';
import type { PositionEval, Score } from './types.ts';

export interface AnalystLimits {
  /** Candidate lines to show. Default 2. */
  multiPv?: number;
  /** Stop once every line reached this depth. Default 22. */
  depth?: number;
  /** Stop after this many ms. Default 15000. */
  timeMs?: number;
}

/** One token of a formatted line: a move number ("12." / "12…") or a move. */
export interface LineToken {
  kind: 'num' | 'move';
  text: string;
  /** UCI of the move (moves only). */
  uci?: string;
}

/** End of the game on the board (no lines to show), or null. */
export function terminalState(fen: string): 'checkmate' | 'stalemate' | 'insufficient' | null {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return null;
  }
  if (c.isCheckmate()) return 'checkmate';
  if (c.isStalemate()) return 'stalemate';
  if (c.isInsufficientMaterial()) return 'insufficient';
  return null;
}

/**
 * Turns a UCI principal variation into numbered SAN tokens starting from
 * `fen`: "24." "Nf3" "Qe7" "25." "Bf4" … (a line that starts with Black's
 * move begins with "24…"). Stops at the first move that is not legal.
 */
export function formatLine(fen: string, pv: string[], maxPlies = 12): LineToken[] {
  const out: LineToken[] = [];
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return out;
  }
  const parts = fen.trim().split(/\s+/);
  let moveNo = Math.max(1, Number(parts[5]) || 1);
  let turn = parts[1] === 'b' ? 'b' : 'w';
  for (let i = 0; i < pv.length && i < maxPlies; i++) {
    const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(pv[i]);
    if (!m) break;
    let san: string;
    try {
      san = c.move({ from: m[1], to: m[2], promotion: m[3] }).san;
    } catch {
      break;
    }
    if (turn === 'w') out.push({ kind: 'num', text: `${moveNo}.` });
    else if (i === 0) out.push({ kind: 'num', text: `${moveNo}…` });
    out.push({ kind: 'move', text: san, uci: pv[i] });
    if (turn === 'b') moveNo++;
    turn = turn === 'w' ? 'b' : 'w';
  }
  return out;
}

/** White-POV score as lichess prints it: "+1.25", "-0.40", "0.00", "#3", "#-2". */
export function formatScore(score: Score): string {
  if ('mate' in score) return score.mate > 0 ? `#${score.mate}` : `#-${Math.abs(score.mate)}`;
  const v = score.cp / 100;
  if (Math.abs(v) < 0.005) return '0.00';
  return (v > 0 ? '+' : '') + v.toFixed(2);
}

export class Analyst {
  private engine: UciEngine | null = null;
  private handle: SearchHandle | null = null;
  private token = 0;
  private transportFactory: () => EngineTransport;
  private initTimeoutMs: number | undefined;
  /** Default search depth when analyze() gets none. */
  depth = 22;

  constructor(transportFactory: () => EngineTransport = () => createWorkerTransport(), initTimeoutMs?: number) {
    this.transportFactory = transportFactory;
    this.initTimeoutMs = initTimeoutMs;
  }

  /** Switches to another engine build; the running analysis is stopped. */
  setTransport(transportFactory: () => EngineTransport, initTimeoutMs?: number): void {
    this.dispose();
    this.transportFactory = transportFactory;
    this.initTimeoutMs = initTimeoutMs;
  }

  private ensure(): UciEngine | null {
    if (this.engine && !this.engine.failed) return this.engine;
    try {
      this.engine = new UciEngine(this.transportFactory(), { multiPv: 2, hashMb: 32, initTimeoutMs: this.initTimeoutMs });
    } catch (err) {
      console.warn('[analyst] engine unavailable', err);
      this.engine = null;
    }
    return this.engine;
  }

  /** The engine could not be started or stopped answering. */
  get failed(): boolean {
    return !!this.engine && this.engine.failed;
  }

  /**
   * Analyzes `fen` (replacing any running analysis). `onUpdate` gets one
   * snapshot per completed iteration, deepest last; it is never called once
   * another position was asked for or stop() was called.
   */
  analyze(fen: string, onUpdate: (ev: PositionEval) => void, limits: AnalystLimits = {}): void {
    const token = ++this.token;
    this.handle?.stop();
    this.handle = null;
    if (terminalState(fen)) return;
    const engine = this.ensure();
    if (!engine) return;
    const legal = (() => {
      try {
        return new Chess(fen).moves().length;
      } catch {
        return 0;
      }
    })();
    if (legal === 0) return;
    const handle = engine.search(fen, {
      multiPv: Math.max(1, Math.min(legal, limits.multiPv ?? 2)),
      depth: limits.depth ?? this.depth,
      timeMs: limits.timeMs ?? Math.max(15000, this.depth * this.depth * 40),
      // The engine is ours alone, but say it anyway: full strength.
      options: { 'Skill Level': 20 },
    });
    this.handle = handle;
    const emit = (ev: PositionEval) => {
      if (token !== this.token || ev.lines.length === 0) return;
      try {
        onUpdate(ev);
      } catch (err) {
        console.error('[analyst] update failed', err);
      }
    };
    handle.subscribe(emit);
    void handle.done.then((ev) => {
      if (this.handle === handle) this.handle = null;
      emit(ev);
    });
  }

  /** Stops the running analysis; nothing more is reported for it. */
  stop(): void {
    this.token++;
    this.handle?.stop();
    this.handle = null;
  }

  dispose(): void {
    this.stop();
    this.engine?.dispose();
    this.engine = null;
  }
}
