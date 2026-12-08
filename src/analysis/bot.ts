/**
 * Stockfish opponent with eight strength levels, modeled on the lichess
 * "play against the computer" ladder.
 *
 * The bot runs its own engine worker, separate from the move judge, so a
 * verdict search never delays a reply and the bot's weakened settings never
 * leak into the analysis.
 *
 * Levels 1-4 sit below what Stockfish's own Skill Level can reach: the bot asks
 * for several candidate moves at a shallow depth and picks one with a
 * probability that falls off with how much worse it is than the best move
 * (and, on the lowest levels, sometimes plays any legal move). Levels 5-8 use
 * Stockfish's Skill Level with growing depth and time; level 8 plays at full
 * strength.
 */

import { Chess } from 'chess.js';
import { UciEngine, createWorkerTransport, type EngineTransport } from './engine.ts';
import type { EngineLine, Score } from './types.ts';

export interface BotLevel {
  level: number;
  /** Approximate rating, shown in the menu. */
  elo: number;
  depth: number;
  timeMs: number;
  skill: number;
  /** Candidate moves to sample from (1 = take the engine's choice). */
  multiPv: number;
  /** Softmax temperature in centipawns: higher picks worse moves more often. */
  temperature: number;
  /** Chance of a uniformly random legal move. */
  randomMove: number;
}

export const BOT_LEVELS: BotLevel[] = [
  { level: 1, elo: 800, depth: 1, timeMs: 80, skill: 20, multiPv: 8, temperature: 260, randomMove: 0.22 },
  { level: 2, elo: 1100, depth: 2, timeMs: 120, skill: 20, multiPv: 6, temperature: 170, randomMove: 0.1 },
  { level: 3, elo: 1350, depth: 3, timeMs: 180, skill: 20, multiPv: 5, temperature: 105, randomMove: 0.04 },
  { level: 4, elo: 1550, depth: 5, timeMs: 250, skill: 20, multiPv: 4, temperature: 60, randomMove: 0.015 },
  { level: 5, elo: 1750, depth: 7, timeMs: 350, skill: 7, multiPv: 1, temperature: 0, randomMove: 0 },
  { level: 6, elo: 1950, depth: 9, timeMs: 500, skill: 11, multiPv: 1, temperature: 0, randomMove: 0 },
  { level: 7, elo: 2250, depth: 13, timeMs: 800, skill: 16, multiPv: 1, temperature: 0, randomMove: 0 },
  { level: 8, elo: 2700, depth: 22, timeMs: 1600, skill: 20, multiPv: 1, temperature: 0, randomMove: 0 },
];

export function botLevel(n: number): BotLevel {
  return BOT_LEVELS[Math.max(0, Math.min(BOT_LEVELS.length - 1, Math.round(n) - 1))];
}

/** Side-to-move centipawns for a White-POV score (mates map far outside the cp range). */
function stmCp(score: Score, stm: 'w' | 'b'): number {
  const sign = stm === 'w' ? 1 : -1;
  if ('mate' in score) return sign * (score.mate > 0 ? 100000 - score.mate * 100 : -100000 - score.mate * 100);
  return sign * score.cp;
}

/** Pick a candidate: weights fall off exponentially with the centipawn loss. */
export function sampleLine(lines: EngineLine[], stm: 'w' | 'b', temperature: number, rng: () => number = Math.random): EngineLine | null {
  if (lines.length === 0) return null;
  if (temperature <= 0 || lines.length === 1) return lines[0];
  const best = stmCp(lines[0].score, stm);
  // Never throw away a forced mate the bot has found, and never walk into one when a safe move exists.
  const weights = lines.map((l) => {
    const cp = stmCp(l.score, stm);
    const loss = Math.max(0, Math.min(2000, best - cp));
    return Math.exp(-loss / temperature);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < lines.length; i++) {
    r -= weights[i];
    if (r <= 0) return lines[i];
  }
  return lines[lines.length - 1];
}

export interface BotMove {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

function toMove(uci: string): BotMove {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? (uci[4] as BotMove['promotion']) : undefined,
  };
}

/**
 * Limits for a level with an explicit search depth: the level keeps its
 * skill and its way of picking moves, but searches this deep. The time cap
 * grows with the depth so the depth can actually be reached.
 */
export function withDepth(cfg: BotLevel, depth: number): BotLevel {
  if (!(depth > 0)) return cfg;
  const d = Math.max(1, Math.min(40, Math.round(depth)));
  return { ...cfg, depth: d, timeMs: Math.max(cfg.timeMs, Math.min(20000, 250 + d * d * 14)) };
}

export class Bot {
  private engine: UciEngine | null = null;
  private token = 0;
  /** Search depth override (0 = each level's own depth). */
  depth = 0;
  /** Upper bound on one think (ms), e.g. from the clock; 0 = none. */
  maxTimeMs = 0;

  private transportFactory: () => EngineTransport;
  private initTimeoutMs: number | undefined;

  constructor(transportFactory: () => EngineTransport = () => createWorkerTransport(), initTimeoutMs?: number) {
    this.transportFactory = transportFactory;
    this.initTimeoutMs = initTimeoutMs;
  }

  /** Switches to another engine build; the running one is stopped and dropped. */
  setTransport(transportFactory: () => EngineTransport, initTimeoutMs?: number): void {
    this.cancel();
    this.engine?.dispose();
    this.engine = null;
    this.transportFactory = transportFactory;
    this.initTimeoutMs = initTimeoutMs;
  }

  private ensure(): UciEngine | null {
    if (this.engine && !this.engine.failed) return this.engine;
    try {
      this.engine = new UciEngine(this.transportFactory(), { multiPv: 1, hashMb: 16, initTimeoutMs: this.initTimeoutMs });
    } catch (err) {
      console.warn('[bot] engine unavailable', err);
      this.engine = null;
    }
    return this.engine;
  }

  /** Warm the engine up (loads the worker and the network) before the first move. */
  preload(): void {
    this.ensure();
  }

  get failed(): boolean {
    return !!this.engine && this.engine.failed;
  }

  /** Cancels a running think; its promise resolves with null. */
  cancel(): void {
    this.token++;
    this.engine?.stopAll();
  }

  /**
   * Chooses a move for the side to move in `fen`. Falls back to a random legal
   * move if the engine cannot be used. Resolves null when cancelled or when
   * the position has no legal moves.
   */
  async think(fen: string, level: number, rng: () => number = Math.random): Promise<BotMove | null> {
    const token = ++this.token;
    const cfg = { ...withDepth(botLevel(level), this.depth) };
    if (this.maxTimeMs > 0) cfg.timeMs = Math.max(60, Math.min(cfg.timeMs, this.maxTimeMs));
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    if (legal.length === 0) return null;
    const randomLegal = (): BotMove => {
      const m = legal[Math.floor(rng() * legal.length)];
      return { from: m.from, to: m.to, promotion: m.promotion as BotMove['promotion'] };
    };
    if (cfg.randomMove > 0 && rng() < cfg.randomMove) {
      return randomLegal();
    }
    const engine = this.ensure();
    if (!engine) return randomLegal();
    await engine.ready;
    if (token !== this.token) return null;
    if (engine.failed) return randomLegal();
    const handle = engine.search(fen, {
      multiPv: Math.min(cfg.multiPv, legal.length),
      depth: cfg.depth,
      timeMs: cfg.timeMs,
      options: { 'Skill Level': cfg.skill },
    });
    const ev = await handle.done;
    if (token !== this.token) return null;
    const stm = fen.split(/\s+/)[1] === 'b' ? 'b' : 'w';
    const lines = ev.lines.filter((l): l is EngineLine => !!l && !!l.uci);
    const line = sampleLine(lines, stm, cfg.temperature, rng);
    if (!line) return randomLegal();
    const mv = toMove(line.uci);
    // Guard against a stale or malformed line.
    if (!legal.some((m) => m.from === mv.from && m.to === mv.to)) return randomLegal();
    return mv;
  }

  /**
   * Raw engine lines for any valid position (the ChatGPT opponent asks about
   * the board it believes in). Null when canceled or without an engine.
   */
  async lines(fen: string, o: { multiPv: number; depth: number; timeMs: number; skill?: number }): Promise<EngineLine[] | null> {
    const token = ++this.token;
    const engine = this.ensure();
    if (!engine) return null;
    await engine.ready;
    if (token !== this.token || engine.failed) return null;
    const timeMs = this.maxTimeMs > 0 ? Math.max(60, Math.min(o.timeMs, this.maxTimeMs)) : o.timeMs;
    const ev = await engine.search(fen, { multiPv: o.multiPv, depth: o.depth, timeMs, options: { 'Skill Level': o.skill ?? 20 } }).done;
    if (token !== this.token) return null;
    return ev.lines.filter((l): l is EngineLine => !!l && !!l.uci);
  }

  dispose(): void {
    this.cancel();
    this.engine?.dispose();
    this.engine = null;
  }
}
