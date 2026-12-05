/**
 * Public entry point of the analysis layer.
 *
 *   const analyzer = createAnalyzer();
 *   await analyzer.ready;                       // never rejects; check analyzer.failed
 *   analyzer.watch(fen, (ev) => evalBar(ev));   // background MultiPV analysis
 *   const facts = analyzer.facts(fenBefore, 'e2e4', history);   // sync, ~1 ms
 *   const now = analyzer.drama(facts, null, ctx);                // instant effects
 *   analyzer.watch(facts.fenAfter, onEval);     // keep the bar live; does not cut the verdict
 *   const verdict = await analyzer.verdict(facts);               // ~0.3–1.2 s
 *   const full = analyzer.drama(facts, verdict, ctx);
 *
 * Scheduling: one engine, one search at a time, priorities
 *   1. the pending verdict (before-position top-up if the cache is shallow,
 *      then the after-position search),
 *   2. the watched position (MultiPV, up to watchDepth / watchTimeMs).
 * A watch on the verdict's after-position shares that search. A new
 * verdict, or a watch on any other position, resolves the pending verdict
 * immediately with what it has (its `depth` tells how deep it got; `basis`
 * is 'none' if it had nothing at all). All evaluations are cached by
 * position (EPD), so the next watch() starts warm.
 */

import type {
  Analyzer, Classification, Color, DramaContext, DramaReport, MotifType, MoveFacts, MoveVerdict, PositionEval,
} from './types.ts';
import { UciEngine, createWorkerTransport, type EngineTransport, type SearchHandle } from './engine.ts';
import { computeFacts } from './motifs.ts';
import { classifyMove, placeholderVerdict } from './classify.ts';
import { computeDrama } from './drama.ts';
import { loadOpenings, lookupOpening, setOpeningBook, type OpeningBookData } from './openings.ts';
import { epdKey } from './board.ts';
import { winPercent, moveAccuracy } from './score.ts';
import { Chess } from 'chess.js';

export type * from './types.ts';
export { winPercent, winFor, scoreToString, moveAccuracy, mateFor, MATED_CP } from './score.ts';
export { classifyMove, placeholderVerdict, THRESHOLDS } from './classify.ts';
export { computeDrama, tierOf } from './drama.ts';
export { computeFacts, hasMotif } from './motifs.ts';
export { see, epdKey } from './board.ts';
export { loadOpenings, lookupOpening, setOpeningBook, openingFamily, openingsLoaded } from './openings.ts';
export type { OpeningInfo, OpeningBookData } from './openings.ts';
export { UciEngine, createWorkerTransport, resolveEngineUrl, parseInfo, DEFAULT_ENGINE_PATH } from './engine.ts';
export type { EngineTransport, SearchHandle, SearchLimits, SearchOptions } from './engine.ts';

export interface AnalyzerOptions {
  /** Engine script URL (absolute or relative to the document). Default `${BASE_URL}engine/stockfish-19-lite-single.js`. */
  engineUrl?: string;
  /** MultiPV for watch() and verdict searches. Default 3. */
  multiPv?: number;
  /** Custom engine transport (tests, other hosting). Overrides engineUrl. */
  transport?: EngineTransport | (() => EngineTransport);
  /** Run rules-only, without any engine. */
  noEngine?: boolean;
  /** Background analysis caps. Defaults 18 / 6000 ms. */
  watchDepth?: number;
  watchTimeMs?: number;
  /** A verdict resolves early once the after-search reaches this depth. Default 16. */
  verdictDepth?: number;
  /** If the after-search is shallower than this at the deadline, allow up to +40% time. Default 12. */
  minVerdictDepth?: number;
  /** Engine hash in MB. Default 32. */
  hashMb?: number;
  /** Max wait for the engine to load and answer (big networks load slowly). Default 15000. */
  initTimeoutMs?: number;
  /** Opening book: data to install, a URL to fetch, or false to skip. Default: fetch `${BASE_URL}assets/data/openings.json`. */
  openings?: OpeningBookData | string | false;
}

/** Search budget of the move judge (the engine behind verdicts, drama and captions). */
export interface JudgeStrength {
  verdictTimeMs: number;
  verdictDepth: number;
  minVerdictDepth: number;
  watchDepth: number;
  watchTimeMs: number;
}

export type JudgeLevel = 'light' | 'balanced' | 'strong' | 'deep';

/**
 * From a quick read that keeps phones cool to a deep search that catches
 * subtle brilliancies. Even "deep" stays far below a full analysis: the judge
 * only has to tell how dramatic a move is.
 */
export const JUDGE_LEVELS: Record<JudgeLevel, JudgeStrength> = {
  light: { verdictTimeMs: 450, verdictDepth: 12, minVerdictDepth: 9, watchDepth: 14, watchTimeMs: 3000 },
  balanced: { verdictTimeMs: 900, verdictDepth: 16, minVerdictDepth: 12, watchDepth: 18, watchTimeMs: 6000 },
  strong: { verdictTimeMs: 1500, verdictDepth: 19, minVerdictDepth: 14, watchDepth: 21, watchTimeMs: 9000 },
  deep: { verdictTimeMs: 2400, verdictDepth: 22, minVerdictDepth: 16, watchDepth: 24, watchTimeMs: 12000 },
};

/** Display label for a classification. */
export function classificationLabel(c: Classification): string {
  switch (c) {
    case 'brilliant': return 'Brilliant!!';
    case 'great': return 'Great!';
    case 'best': return 'Best';
    case 'excellent': return 'Excellent';
    case 'good': return 'Good';
    case 'book': return 'Book';
    case 'inaccuracy': return 'Inaccuracy?!';
    case 'mistake': return 'Mistake?';
    case 'blunder': return 'Blunder??';
    case 'miss': return 'Miss';
    case 'forced': return 'Forced';
  }
}

/** Annotation symbol for a classification ('' when it has none). */
export function classificationSymbol(c: Classification): string {
  switch (c) {
    case 'brilliant': return '!!';
    case 'great': return '!';
    case 'inaccuracy': return '?!';
    case 'mistake': return '?';
    case 'blunder': return '??';
    default: return '';
  }
}

/**
 * Game accuracy for one color, lichess style: per-move accuracies (from the
 * win% drop) combined as the average of a volatility-weighted mean and the
 * harmonic mean. Weights are the standard deviation of White's win% over a
 * sliding window (size clamp(moves/10, 2, 8)), clamped to 0.5..12, so moves
 * in sharp positions count more. `verdicts` is the whole game in order (both
 * colors); verdicts with basis 'none' are skipped. A verdict's color comes from
 * `verdict.color`, else from its index (even = White). Returns null if the
 * color has no usable moves.
 */
export function gameAccuracy(verdicts: MoveVerdict[], color: Color): number | null {
  const usable = verdicts
    .map((v, i) => ({ v, c: v.color ?? (i % 2 === 0 ? 'w' : 'b') as Color }))
    .filter((x) => x.v.basis !== 'none');
  if (usable.length === 0) return null;
  const whiteWins: number[] = [];
  const first = usable[0];
  whiteWins.push(first.c === 'w' ? first.v.winBefore : 100 - first.v.winBefore);
  for (const x of usable) whiteWins.push(x.c === 'w' ? x.v.winAfter : 100 - x.v.winAfter);
  const n = usable.length;
  const win = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const weights: number[] = [];
  for (let i = 0; i < n; i++) {
    // Window of positions ending after move i (padded at the start).
    const end = Math.max(win, i + 2);
    const slice = whiteWins.slice(Math.max(0, end - win), end);
    const mean = slice.reduce((s, x) => s + x, 0) / slice.length;
    const sd = Math.sqrt(slice.reduce((s, x) => s + (x - mean) * (x - mean), 0) / slice.length);
    weights.push(Math.max(0.5, Math.min(12, sd)));
  }
  let wSum = 0;
  let waSum = 0;
  let invSum = 0;
  let count = 0;
  usable.forEach((x, i) => {
    if (x.c !== color) return;
    const acc = x.v.classification === 'forced' || x.v.classification === 'book'
      ? Math.max(x.v.accuracy, moveAccuracy(Math.max(0, x.v.winDrop)))
      : x.v.accuracy;
    wSum += weights[i];
    waSum += weights[i] * acc;
    invSum += 1 / Math.max(acc, 1);
    count++;
  });
  if (count === 0) return null;
  const weighted = waSum / wSum;
  const harmonic = count / invSum;
  return Math.round(((weighted + harmonic) / 2) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Analyzer implementation
// ---------------------------------------------------------------------------

class LruMap<K, V> {
  private map = new Map<K, V>();
  private readonly cap: number;
  constructor(cap: number) {
    this.cap = cap;
  }
  get(k: K): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) {
      this.map.delete(k);
      this.map.set(k, v);
    }
    return v;
  }
  set(k: K, v: V): void {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.cap) this.map.delete(this.map.keys().next().value as K);
  }
  clear(): void {
    this.map.clear();
  }
}

interface WatchState {
  key: string;
  fen: string;
  onUpdate?: (ev: PositionEval) => void;
  deadline: number;
  done: boolean;
}

interface VerdictTask {
  facts: MoveFacts;
  beforeKey: string;
  afterKey: string;
  start: number;
  deadline: number;
  beforeDeadline: number;
  graceUsed: boolean;
  phase: 'before' | 'after';
  timer: ReturnType<typeof setTimeout> | null;
  resolve: (v: MoveVerdict) => void;
}

interface Active {
  key: string;
  fen: string;
  handle: SearchHandle;
}

const MIN_BEFORE_DEPTH = 10;
const BEFORE_TARGET_DEPTH = 12;

/** Synthesized evaluation for positions without legal moves (or drawn by material). */
function terminalEval(fen: string): PositionEval | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  if (chess.isCheckmate()) {
    const whiteMated = chess.turn() === 'w';
    return { fen, depth: 0, lines: [], whiteWin: whiteMated ? 0 : 100, final: true };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return { fen, depth: 0, lines: [], whiteWin: 50, final: true };
  }
  return null;
}

class AnalyzerImpl implements Analyzer {
  readonly ready: Promise<void>;
  private engine: UciEngine | null = null;
  private readonly multiPv: number;
  private watchDepth: number;
  private watchTimeMs: number;
  private verdictDepth: number;
  private minVerdictDepth: number;
  private evals = new LruMap<string, PositionEval>(400);
  private factsMemo = new LruMap<string, MoveFacts>(256);
  private verdictMemo = new LruMap<string, MoveVerdict>(256);
  private watchState: WatchState | null = null;
  private pending: VerdictTask | null = null;
  private active: Active | null = null;
  private disposed = false;

  constructor(opts: AnalyzerOptions) {
    this.multiPv = Math.max(1, Math.min(5, opts.multiPv ?? 3));
    this.watchDepth = opts.watchDepth ?? 18;
    this.watchTimeMs = opts.watchTimeMs ?? 6000;
    this.verdictDepth = opts.verdictDepth ?? 16;
    this.minVerdictDepth = opts.minVerdictDepth ?? 12;

    if (opts.openings !== false) {
      if (typeof opts.openings === 'object') setOpeningBook(opts.openings);
      else void loadOpenings(opts.openings);
    }

    if (!opts.noEngine) {
      try {
        const transport = typeof opts.transport === 'function'
          ? opts.transport()
          : opts.transport ?? createWorkerTransport(opts.engineUrl);
        this.engine = new UciEngine(transport, { multiPv: this.multiPv, hashMb: opts.hashMb ?? 32, initTimeoutMs: opts.initTimeoutMs });
        this.engine.onFail(() => {
          if (this.pending) this.finalize(this.pending);
          this.active = null;
        });
      } catch (err) {
        console.warn('[analysis] could not start the engine, continuing with rules-only analysis:', err);
        this.engine = null;
      }
    }
    this.ready = this.engine ? this.engine.ready : Promise.resolve();
  }

  get failed(): boolean {
    return !this.engine || this.engine.failed;
  }

  setStrength(o: JudgeStrength): void {
    this.watchDepth = o.watchDepth;
    this.watchTimeMs = o.watchTimeMs;
    this.verdictDepth = o.verdictDepth;
    this.minVerdictDepth = o.minVerdictDepth;
  }

  // --- Rules-only API ------------------------------------------------------

  facts(fenBefore: string, uci: string, history?: string[]): MoveFacts {
    const prev = history && history.length > 0 ? undefined : this.factsMemo.get(epdKey(fenBefore));
    const facts = computeFacts(fenBefore, uci, {
      history,
      prevMove: prev ? { from: prev.from, to: prev.to, captured: prev.captured } : undefined,
    });
    this.factsMemo.set(epdKey(facts.fenAfter), facts);
    return facts;
  }

  drama(facts: MoveFacts, verdict: MoveVerdict | null, ctx: DramaContext): DramaReport {
    let context = ctx;
    if (!ctx.recentMotifs) {
      const chain: MotifType[][] = [];
      let cur: MoveFacts | undefined = facts;
      for (let i = 0; i < 6 && cur; i++) {
        cur = this.factsMemo.get(epdKey(cur.fenBefore));
        if (cur) chain.unshift(cur.motifs.map((m) => m.type));
      }
      context = { ...ctx, recentMotifs: chain };
    }
    return computeDrama(facts, verdict, context);
  }

  opening(fen: string): { eco: string; name: string } | null {
    return lookupOpening(fen);
  }

  // --- Engine-backed API ---------------------------------------------------

  watch(fen: string, onUpdate?: (ev: PositionEval) => void): void {
    if (this.disposed) return;
    const key = epdKey(fen);
    if (this.pending && this.pending.afterKey !== key) this.finalize(this.pending);

    const terminal = terminalEval(fen);
    if (terminal) {
      this.watchState = { key, fen, onUpdate, deadline: 0, done: true };
      this.evals.set(key, terminal);
      this.emitWatch(terminal);
      this.schedule();
      return;
    }
    const sameRunning = this.watchState && this.watchState.key === key && !this.watchState.done;
    this.watchState = {
      key,
      fen,
      onUpdate,
      deadline: sameRunning ? this.watchState!.deadline : Date.now() + this.watchTimeMs,
      done: false,
    };
    const cached = this.bestKnown(key);
    if (cached) {
      this.emitWatch(cached);
      if (cached.depth >= this.watchDepth) this.watchState.done = true;
    }
    this.schedule();
  }

  verdict(facts: MoveFacts, opts?: { timeMs?: number }): Promise<MoveVerdict> {
    if (this.pending) this.finalize(this.pending);
    const timeMs = Math.max(100, opts?.timeMs ?? 900);
    const beforeKey = epdKey(facts.fenBefore);
    const afterKey = epdKey(facts.fenAfter);

    if (facts.isMate || this.failed || this.disposed) {
      return Promise.resolve(this.classifyNow(facts, beforeKey, afterKey));
    }

    return new Promise<MoveVerdict>((resolve) => {
      const now = Date.now();
      const B = this.bestKnown(beforeKey);
      const needBefore = !B || B.lines.length === 0 || B.depth < MIN_BEFORE_DEPTH;
      const afterNeeded = !(facts.isDraw || facts.isStalemate);
      const task: VerdictTask = {
        facts,
        beforeKey,
        afterKey,
        start: now,
        deadline: now + timeMs,
        beforeDeadline: now + Math.round(timeMs * 0.45),
        graceUsed: false,
        phase: needBefore ? 'before' : 'after',
        timer: null,
        resolve,
      };
      if (!needBefore && !afterNeeded) {
        resolve(this.classifyNow(facts, beforeKey, afterKey));
        return;
      }
      if (!needBefore) {
        const A = this.bestKnown(afterKey);
        if (A && A.depth >= this.verdictDepth) {
          resolve(this.classifyNow(facts, beforeKey, afterKey));
          return;
        }
      }
      this.pending = task;
      this.armVerdictTimer(task);
      this.schedule();
    });
  }

  stop(): void {
    if (this.pending) this.finalize(this.pending);
    this.watchState = null;
    this.engine?.stopAll();
    this.active = null;
  }

  dispose(): void {
    this.stop();
    this.disposed = true;
    this.engine?.dispose();
    this.evals.clear();
    this.factsMemo.clear();
    this.verdictMemo.clear();
  }

  // --- Internals -------------------------------------------------------------

  /** Deepest known evaluation for a position (cache or running search). */
  private bestKnown(key: string): PositionEval | null {
    const cached = this.evals.get(key) ?? null;
    const live = this.active && this.active.key === key ? this.active.handle.latest : null;
    if (live && live.lines.length > 0 && (!cached || live.depth >= cached.depth)) return live;
    return cached;
  }

  private store(key: string, ev: PositionEval): void {
    if (ev.lines.length === 0) return;
    const old = this.evals.get(key);
    if (!old || ev.depth > old.depth || (ev.depth === old.depth && ev.lines.length >= old.lines.length)) {
      this.evals.set(key, ev);
    }
  }

  private emitWatch(ev: PositionEval): void {
    const cb = this.watchState?.onUpdate;
    if (!cb) return;
    try {
      cb(ev);
    } catch (err) {
      console.error('[analysis] watch callback failed', err);
    }
  }

  private armVerdictTimer(task: VerdictTask): void {
    if (task.timer) clearTimeout(task.timer);
    const at = task.phase === 'before' ? Math.min(task.beforeDeadline, task.deadline) : task.deadline;
    task.timer = setTimeout(() => this.onVerdictTimer(task), Math.max(0, at - Date.now()));
  }

  private onVerdictTimer(task: VerdictTask): void {
    if (this.pending !== task) return;
    task.timer = null;
    if (task.phase === 'before') {
      this.toAfterPhase(task);
      return;
    }
    const A = this.bestKnown(task.afterKey);
    const depth = A?.depth ?? 0;
    if (!task.graceUsed && depth < this.minVerdictDepth) {
      task.graceUsed = true;
      task.deadline = task.start + Math.round((task.deadline - task.start) * 1.4);
      this.armVerdictTimer(task);
      this.schedule();
      return;
    }
    this.finalize(task);
  }

  private toAfterPhase(task: VerdictTask): void {
    task.phase = 'after';
    if (task.facts.isDraw || task.facts.isStalemate) {
      this.finalize(task);
      return;
    }
    this.armVerdictTimer(task);
    this.schedule();
  }

  private classifyNow(facts: MoveFacts, beforeKey: string, afterKey: string): MoveVerdict {
    const before = this.bestKnown(beforeKey);
    const after = this.bestKnown(afterKey);
    const opening = lookupOpening(facts.fenAfter);
    const openingBefore = lookupOpening(facts.fenBefore);
    let v: MoveVerdict;
    try {
      v = classifyMove({ facts, before, after, prev: this.verdictMemo.get(beforeKey) ?? null, opening, openingBefore });
    } catch (err) {
      console.error('[analysis] classification failed', err);
      v = placeholderVerdict(facts, opening, openingBefore);
    }
    this.verdictMemo.set(afterKey, v);
    return v;
  }

  private finalize(task: VerdictTask): void {
    if (this.pending === task) this.pending = null;
    if (task.timer) clearTimeout(task.timer);
    task.timer = null;
    task.resolve(this.classifyNow(task.facts, task.beforeKey, task.afterKey));
    // Re-plan on the next tick (finalize can run inside engine callbacks).
    queueMicrotask(() => this.schedule());
  }

  /** Engine snapshot for the active search. */
  private onSearchUpdate(key: string, ev: PositionEval): void {
    this.store(key, ev);
    const w = this.watchState;
    if (w && w.key === key) {
      this.emitWatch(ev);
      if (ev.depth >= this.watchDepth) w.done = true;
    }
    const t = this.pending;
    if (!t) return;
    if (t.phase === 'before' && key === t.beforeKey && ev.depth >= BEFORE_TARGET_DEPTH) {
      this.toAfterPhase(t);
    } else if (t.phase === 'after' && key === t.afterKey && ev.depth >= this.verdictDepth) {
      this.finalize(t);
    }
  }

  private onSearchDone(active: Active, ev: PositionEval): void {
    this.store(active.key, ev);
    if (this.active === active) this.active = null;
    const w = this.watchState;
    if (w && w.key === active.key && !w.done) {
      if (ev.lines.length > 0) this.emitWatch(ev);
      if (ev.final || Date.now() >= w.deadline) w.done = true;
    }
    const t = this.pending;
    if (t) {
      if (t.phase === 'before' && active.key === t.beforeKey) this.toAfterPhase(t);
      else if (t.phase === 'after' && active.key === t.afterKey && ev.final) this.finalize(t);
    }
    this.schedule();
  }

  /** Decide what the engine should be searching right now. */
  private schedule(): void {
    if (this.disposed || !this.engine || this.engine.failed) return;
    const now = Date.now();
    let fen: string | null = null;
    let key: string | null = null;
    let depth = 0;
    let deadline = 0;
    const t = this.pending;
    const w = this.watchState && !this.watchState.done ? this.watchState : null;
    if (t) {
      if (t.phase === 'before') {
        fen = t.facts.fenBefore;
        key = t.beforeKey;
        depth = BEFORE_TARGET_DEPTH;
        deadline = Math.min(t.beforeDeadline, t.deadline);
      } else {
        fen = t.facts.fenAfter;
        key = t.afterKey;
        depth = this.verdictDepth;
        deadline = t.deadline + 50;
        if (!t.graceUsed) deadline = t.start + Math.round((t.deadline - t.start) * 1.4) + 50;
      }
      if (w && w.key === key) {
        depth = Math.max(depth, this.watchDepth);
        deadline = Math.max(deadline, w.deadline);
      }
    } else if (w) {
      if (now >= w.deadline) {
        w.done = true;
      } else {
        fen = w.fen;
        key = w.key;
        depth = this.watchDepth;
        deadline = w.deadline;
      }
    }

    const act = this.active;
    if (!fen || !key) {
      if (act && !act.handle.finished) act.handle.stop();
      return;
    }
    if (act && act.key === key && !act.handle.finished) {
      const base = act.handle.started ? act.handle.startedAt : now;
      act.handle.setLimits({ depth, timeMs: Math.max(1, deadline - base) });
      return;
    }
    const known = this.evals.get(key);
    if (known && known.depth >= depth && known.lines.length >= Math.min(this.multiPv, 1)) {
      // Already as deep as needed: no search, just settle the consumers.
      if (w && w.key === key) {
        w.done = true;
        this.emitWatch(known);
      }
      if (t && t.phase === 'before' && t.beforeKey === key) this.toAfterPhase(t);
      else if (t && t.phase === 'after' && t.afterKey === key) this.finalize(t);
      return;
    }
    const handle = this.engine.search(fen, { multiPv: this.multiPv, depth, timeMs: Math.max(1, deadline - now) });
    const active: Active = { key, fen, handle };
    this.active = active;
    handle.subscribe((ev) => this.onSearchUpdate(key, ev));
    void handle.done.then((ev) => this.onSearchDone(active, ev));
  }
}

export function createAnalyzer(opts: AnalyzerOptions = {}): Analyzer {
  return new AnalyzerImpl(opts);
}

/** Convenience: White win% of a position evaluation's best line (50 when unknown). */
export function evalWinPercent(ev: PositionEval | null | undefined): number {
  if (!ev || ev.lines.length === 0) return ev?.whiteWin ?? 50;
  return winPercent(ev.lines[0].score);
}
