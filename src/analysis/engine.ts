/**
 * UCI wrapper around Stockfish (lite NNUE, single-threaded WASM build).
 *
 * The transport is injectable: in the app it is a Web Worker running
 * public/engine/stockfish-19-lite-single.js; in tests it is the same engine
 * driven from Node (see tests/analysis/support).
 *
 * Search model
 * ------------
 * The engine runs at most one search at a time. Every `go` uses generous
 * engine-side caps (depth 64 / 60 s) and the real limits are enforced here by
 * sending `stop`, which lets callers raise or lower a running search's limits
 * at any time (e.g. a background watch adopting the verdict's search).
 * `go infinite` is never used: Stockfish busy-waits for `stop` in infinite
 * mode when the position has no legal moves, which would freeze a
 * single-threaded WASM worker.
 *
 * A new search supersedes the running one: we send `stop`, wait for that
 * search's `bestmove` (the stale one), and only then send the new
 * `position`/`go`. Because `go` is never sent while a search is in flight,
 * every info/bestmove line belongs unambiguously to the job currently in the
 * engine, so results can never be mixed between positions. A superseded job
 * resolves with the data it had (final = false).
 *
 * Failure handling: if the engine does not answer `uciok`/`readyok` in time,
 * the worker errors, or a stopped search never returns `bestmove`, the engine
 * is marked failed; pending and future searches resolve immediately with what
 * they have (possibly nothing: depth 0, no lines).
 */

import { Chess } from 'chess.js';
import type { EngineLine, PositionEval, Score } from './types.ts';
import { winPercent } from './score.ts';

export interface EngineTransport {
  /** Send one UCI command. */
  send(cmd: string): void;
  /** Register the (single) listener for engine output lines. */
  onLine(cb: (line: string) => void): void;
  /** Register the (single) listener for fatal transport errors. */
  onError(cb: (err: unknown) => void): void;
  terminate(): void;
}

export interface SearchLimits {
  /** Stop once the best line reached this depth (all MultiPV lines reported). */
  depth?: number;
  /** Stop after this many ms from the moment `go` is sent. */
  timeMs?: number;
}

export interface SearchOptions extends SearchLimits {
  multiPv?: number;
  /** UCI options to set before this search (e.g. { 'Skill Level': 5 }); kept until changed. */
  options?: Record<string, string | number>;
}

export interface SearchHandle {
  readonly fen: string;
  readonly multiPv: number;
  /** Resolves when the search ended (limits reached, stopped or superseded). */
  readonly done: Promise<PositionEval>;
  /** Latest snapshot (last complete iteration), or null before the first one. */
  readonly latest: PositionEval | null;
  readonly finished: boolean;
  /** True once `go` was sent for this job. */
  readonly started: boolean;
  /** Date.now() when `go` was sent (0 while queued); time limits count from here. */
  readonly startedAt: number;
  /** Change limits of a queued or running search. */
  setLimits(limits: SearchLimits): void;
  /** Subscribe to snapshots (one per completed iteration). Returns an unsubscribe function. */
  subscribe(cb: (ev: PositionEval) => void): () => void;
  /** End the search now; `done` resolves with what it has. */
  stop(): void;
}

export interface UciEngineOptions {
  hashMb?: number;
  multiPv?: number;
  initTimeoutMs?: number;
  /** Max wait for `bestmove` after `stop` before declaring the engine hung. */
  stopTimeoutMs?: number;
}

const ENGINE_DEPTH_CAP = 64;
const ENGINE_TIME_CAP_MS = 60000;

/** Convert a side-to-move score to White's point of view. */
function toWhitePov(score: Score, stm: 'w' | 'b'): Score {
  if (stm === 'w') return score;
  return 'cp' in score ? { cp: -score.cp } : { mate: -score.mate };
}

interface ParsedInfo {
  depth: number;
  multipv: number;
  score: Score;
  bound: boolean;
  pv: string[];
}

/** Parse a UCI `info` line with a score and a pv; returns null for other info lines. */
export function parseInfo(line: string): ParsedInfo | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  let depth = -1;
  let multipv = 1;
  let score: Score | null = null;
  let bound = false;
  let pv: string[] | null = null;
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = Number(t[++i]);
        break;
      case 'multipv':
        multipv = Number(t[++i]);
        break;
      case 'score': {
        const kind = t[++i];
        const v = Number(t[++i]);
        if (kind === 'cp') score = { cp: v };
        else if (kind === 'mate') score = { mate: v };
        break;
      }
      case 'lowerbound':
      case 'upperbound':
        bound = true;
        break;
      case 'string':
        return null;
      case 'pv':
        pv = t.slice(i + 1);
        i = t.length;
        break;
      default:
        break;
    }
  }
  if (depth < 0 || !score || !pv || pv.length === 0 || !Number.isFinite(multipv)) return null;
  return { depth, multipv, score, bound, pv };
}

class Job implements SearchHandle {
  readonly fen: string;
  readonly multiPv: number;
  readonly stm: 'w' | 'b';
  readonly options: Record<string, string | number> | undefined;
  readonly done: Promise<PositionEval>;
  latest: PositionEval | null = null;
  finished = false;
  started = false;
  limits: SearchLimits;
  /** Number of lines a complete iteration reports: min(multiPv, legal moves). */
  expectedLines: number;
  lines: Array<EngineLine | undefined> = [];
  startedAt = 0;
  stopRequested = false;
  reachedLimit = false;
  timer: ReturnType<typeof setTimeout> | null = null;
  private resolveFn!: (ev: PositionEval) => void;
  private subs = new Set<(ev: PositionEval) => void>();
  private sanCache = new Map<string, string>();
  private chess: Chess | null = null;
  private readonly owner: UciEngine;

  constructor(owner: UciEngine, fen: string, multiPv: number, limits: SearchLimits, options?: Record<string, string | number>) {
    this.owner = owner;
    this.fen = fen;
    this.options = options;
    this.multiPv = Math.max(1, Math.min(8, Math.round(multiPv)));
    this.limits = { ...limits };
    this.stm = fen.split(/\s+/)[1] === 'b' ? 'b' : 'w';
    let legal = this.multiPv;
    try {
      this.chess = new Chess(fen);
      legal = this.chess.moves().length;
    } catch {
      this.chess = null;
    }
    this.expectedLines = Math.max(1, Math.min(this.multiPv, legal));
    this.done = new Promise((res) => (this.resolveFn = res));
  }

  setLimits(limits: SearchLimits): void {
    this.limits = { ...this.limits, ...limits };
    this.owner.limitsChanged(this);
  }

  subscribe(cb: (ev: PositionEval) => void): () => void {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }

  stop(): void {
    this.owner.stopJob(this);
  }

  san(uci: string): string {
    let s = this.sanCache.get(uci);
    if (s !== undefined) return s;
    s = uci;
    if (this.chess) {
      try {
        const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
        if (m) {
          const mv = this.chess.move({ from: m[1], to: m[2], promotion: m[3] });
          s = mv.san;
          this.chess.undo();
        }
      } catch {
        s = uci;
      }
    }
    this.sanCache.set(uci, s);
    return s;
  }

  snapshot(final: boolean): PositionEval {
    const lines = this.lines.filter((l): l is EngineLine => !!l);
    const depth = lines.length > 0 ? lines[0].depth : 0;
    return {
      fen: this.fen,
      depth,
      lines,
      whiteWin: lines.length > 0 ? winPercent(lines[0].score) : 50,
      final,
    };
  }

  emit(ev: PositionEval): void {
    this.latest = ev;
    for (const cb of [...this.subs]) {
      try {
        cb(ev);
      } catch (err) {
        console.error('[analysis] search subscriber failed', err);
      }
    }
  }

  finish(): void {
    if (this.finished) return;
    this.finished = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    let ev: PositionEval;
    if (this.latest) {
      ev = { ...this.latest, final: this.reachedLimit };
    } else {
      ev = this.snapshot(this.reachedLimit);
    }
    this.latest = ev;
    this.resolveFn(ev);
    this.subs.clear();
  }
}

type EngineState = 'init' | 'idle' | 'searching' | 'failed' | 'disposed';

export class UciEngine {
  /** Resolves when the engine answered readyok; resolves (not rejects) on failure too — check `failed`. */
  readonly ready: Promise<void>;
  private state: EngineState = 'init';
  private current: Job | null = null;
  private queued: Job | null = null;
  private engineMultiPv = 1;
  private engineOptions = new Map<string, string>();
  private readonly transport: EngineTransport;
  private readonly opts: Required<UciEngineOptions>;
  private readyResolve!: () => void;
  private initTimer: ReturnType<typeof setTimeout> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private stopSent = false;
  private failListeners = new Set<() => void>();
  /** Last error that made the engine fail (for diagnostics). */
  failure: unknown = null;

  constructor(transport: EngineTransport, opts: UciEngineOptions = {}) {
    this.transport = transport;
    this.opts = {
      hashMb: opts.hashMb ?? 32,
      multiPv: opts.multiPv ?? 3,
      initTimeoutMs: opts.initTimeoutMs ?? 15000,
      stopTimeoutMs: opts.stopTimeoutMs ?? 3000,
    };
    this.ready = new Promise((res) => (this.readyResolve = res));
    transport.onLine((line) => this.handleOutput(line));
    transport.onError((err) => this.fail(err ?? new Error('engine transport error')));
    this.initTimer = setTimeout(() => this.fail(new Error('engine init timeout')), this.opts.initTimeoutMs);
    try {
      transport.send('uci');
    } catch (err) {
      this.fail(err);
    }
  }

  get failed(): boolean {
    return this.state === 'failed';
  }

  get busy(): boolean {
    return this.state === 'searching';
  }

  /** Called once if the engine fails. */
  onFail(cb: () => void): void {
    this.failListeners.add(cb);
  }

  /** The job currently in (or queued for) the engine, if any. */
  get activeJob(): SearchHandle | null {
    return this.queued ?? this.current;
  }

  search(fen: string, opts: SearchOptions = {}): SearchHandle {
    const job = new Job(this, fen, opts.multiPv ?? this.opts.multiPv, { depth: opts.depth, timeMs: opts.timeMs }, opts.options);
    if (this.state === 'failed' || this.state === 'disposed') {
      job.finish();
      return job;
    }
    if (this.queued) this.queued.finish();
    this.queued = job;
    if (this.state === 'idle') {
      this.startQueued();
    } else if (this.state === 'searching' && this.current) {
      this.requestStop(this.current);
    }
    return job;
  }

  /** Stop everything: the running search resolves with what it has, the queued one is dropped. */
  stopAll(): void {
    if (this.queued) {
      this.queued.finish();
      this.queued = null;
    }
    if (this.current) this.requestStop(this.current);
  }

  dispose(): void {
    if (this.state === 'disposed') return;
    this.stopAll();
    this.current?.finish();
    this.state = 'disposed';
    this.clearTimers();
    this.readyResolve();
    try {
      this.transport.send('quit');
    } catch {
      /* ignore */
    }
    try {
      this.transport.terminate();
    } catch {
      /* ignore */
    }
  }

  // --- Internal, called by Job --------------------------------------------

  limitsChanged(job: Job): void {
    if (job !== this.current || job.stopRequested || !job.started) return;
    this.armTimer(job);
    const last = job.latest;
    if (job.limits.depth !== undefined && last && last.depth >= job.limits.depth) {
      job.reachedLimit = true;
      this.requestStop(job);
    }
  }

  stopJob(job: Job): void {
    if (job.finished) return;
    if (job === this.queued) {
      this.queued = null;
      job.finish();
      return;
    }
    if (job === this.current) this.requestStop(job);
  }

  // --- Engine protocol ------------------------------------------------------

  private handleOutput(raw: unknown): void {
    if (typeof raw !== 'string') return; // download progress objects etc.
    for (const line of raw.split('\n')) {
      const l = line.trim();
      if (l) this.handleLine(l);
    }
  }

  private handleLine(line: string): void {
    if (this.state === 'disposed' || this.state === 'failed') return;
    if (this.state === 'init') {
      if (line === 'uciok') {
        this.transport.send(`setoption name Hash value ${this.opts.hashMb}`);
        this.transport.send(`setoption name MultiPV value ${this.opts.multiPv}`);
        this.engineMultiPv = this.opts.multiPv;
        this.transport.send('isready');
      } else if (line === 'readyok') {
        if (this.initTimer) clearTimeout(this.initTimer);
        this.initTimer = null;
        this.state = 'idle';
        this.readyResolve();
        this.startQueued();
      }
      return;
    }
    const job = this.current;
    if (line.startsWith('bestmove')) {
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = null;
      this.stopSent = false;
      this.current = null;
      this.state = 'idle';
      if (job) {
        // A search that ended on its own (engine caps) counts as complete.
        if (!job.stopRequested) job.reachedLimit = true;
        job.finish();
      }
      this.startQueued();
      return;
    }
    if (!job || job.stopRequested) return; // post-stop dump: keep the last complete iteration
    const info = parseInfo(line);
    if (!info || info.bound) return;
    const idx = info.multipv - 1;
    if (idx < 0 || idx >= job.multiPv) return;
    job.lines[idx] = {
      uci: info.pv[0],
      san: job.san(info.pv[0]),
      score: toWhitePov(info.score, job.stm),
      pv: info.pv,
      depth: info.depth,
    };
    if (info.multipv >= job.expectedLines) {
      const ev = job.snapshot(false);
      job.emit(ev);
      if (job.limits.depth !== undefined && ev.depth >= job.limits.depth) {
        job.reachedLimit = true;
        this.requestStop(job);
      }
    }
  }

  private startQueued(): void {
    if (this.state !== 'idle' || !this.queued) return;
    const job = this.queued;
    this.queued = null;
    if (job.finished) return this.startQueued();
    this.current = job;
    this.state = 'searching';
    try {
      if (job.multiPv !== this.engineMultiPv) {
        this.transport.send(`setoption name MultiPV value ${job.multiPv}`);
        this.engineMultiPv = job.multiPv;
      }
      for (const [name, value] of Object.entries(job.options ?? {})) {
        if (this.engineOptions.get(name) === String(value)) continue;
        this.transport.send(`setoption name ${name} value ${value}`);
        this.engineOptions.set(name, String(value));
      }
      this.transport.send(`position fen ${job.fen}`);
      this.transport.send(`go depth ${ENGINE_DEPTH_CAP} movetime ${ENGINE_TIME_CAP_MS}`);
    } catch (err) {
      this.fail(err);
      return;
    }
    job.started = true;
    job.startedAt = Date.now();
    this.armTimer(job);
  }

  private armTimer(job: Job): void {
    if (job.timer) clearTimeout(job.timer);
    job.timer = null;
    if (job.limits.timeMs === undefined) return;
    const remaining = job.limits.timeMs - (Date.now() - job.startedAt);
    if (remaining <= 0) {
      job.reachedLimit = true;
      this.requestStop(job);
      return;
    }
    job.timer = setTimeout(() => {
      job.timer = null;
      job.reachedLimit = true;
      this.requestStop(job);
    }, remaining);
  }

  private requestStop(job: Job): void {
    if (job !== this.current || job.finished) return;
    job.stopRequested = true;
    if (job.timer) clearTimeout(job.timer);
    job.timer = null;
    if (this.stopSent) return;
    this.stopSent = true;
    try {
      this.transport.send('stop');
    } catch (err) {
      this.fail(err);
      return;
    }
    this.stopTimer = setTimeout(() => this.fail(new Error('engine did not answer stop')), this.opts.stopTimeoutMs);
  }

  private clearTimers(): void {
    if (this.initTimer) clearTimeout(this.initTimer);
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.initTimer = null;
    this.stopTimer = null;
  }

  private fail(err: unknown): void {
    if (this.state === 'failed' || this.state === 'disposed') return;
    this.failure = err;
    this.state = 'failed';
    this.clearTimers();
    console.warn('[analysis] engine unavailable, continuing with rules-only analysis:', err);
    this.current?.finish();
    this.queued?.finish();
    this.current = null;
    this.queued = null;
    this.readyResolve();
    for (const cb of this.failListeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
    try {
      this.transport.terminate();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------
// Browser transport
// ---------------------------------------------------------------------------

/** Default engine script URL, relative to the app's base URL. */
export const DEFAULT_ENGINE_PATH = 'engine/stockfish-19-lite-single.js';

function baseUrl(): string {
  let base = './';
  try {
    base = import.meta.env?.BASE_URL ?? './';
  } catch {
    base = './';
  }
  return base;
}

/**
 * Absolute URL of the engine script. `engineUrl` may be absolute or relative
 * to the document; by default it is `${BASE_URL}engine/stockfish-19-lite-single.js`.
 */
export function resolveEngineUrl(engineUrl?: string): string {
  const rel = engineUrl ?? `${baseUrl()}${DEFAULT_ENGINE_PATH}`;
  const docBase = typeof document !== 'undefined' && document.baseURI ? document.baseURI : globalThis.location?.href;
  try {
    return new URL(rel, docBase).href;
  } catch {
    return rel;
  }
}

/**
 * Web Worker transport. The Stockfish script reads the WASM location from its
 * own URL hash (`stockfish.js#<url-encoded wasm url>`), falling back to
 * `location.origin + location.pathname` with .js replaced by .wasm. We always
 * pass the absolute WASM URL in the hash because custom schemes such as
 * Tauri's `tauri://localhost` have an opaque ("null") origin, which would
 * break the fallback. If the worker cannot be constructed from the URL
 * directly, a blob: URL copy of the script is tried once.
 */
export function createWorkerTransport(engineUrl?: string): EngineTransport {
  const scriptUrl = resolveEngineUrl(engineUrl).split('#')[0];
  const wasmUrl = scriptUrl.replace(/\.js(\?.*)?$/i, '.wasm');
  const hash = '#' + encodeURIComponent(wasmUrl);
  let lineCb: (line: string) => void = () => {};
  let errorCb: (err: unknown) => void = () => {};
  let worker: Worker | null = null;
  let gotOutput = false;
  let triedBlob = false;
  let terminated = false;
  const pending: string[] = [];

  const attach = (w: Worker): void => {
    worker = w;
    w.onmessage = (ev: MessageEvent) => {
      gotOutput = true;
      if (typeof ev.data === 'string') lineCb(ev.data);
    };
    w.onerror = (ev: ErrorEvent) => {
      ev.preventDefault?.();
      if (!gotOutput && !triedBlob) {
        void tryBlob();
        return;
      }
      errorCb(new Error(`engine worker error: ${ev.message || 'unknown'}`));
    };
    for (const cmd of pending.splice(0)) w.postMessage(cmd);
  };

  const tryBlob = async (): Promise<void> => {
    triedBlob = true;
    const replayed = [...sent];
    try {
      worker?.terminate();
    } catch {
      /* ignore */
    }
    worker = null;
    try {
      const res = await fetch(scriptUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${scriptUrl}`);
      const code = await res.text();
      if (terminated) return;
      const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      pending.push(...replayed);
      attach(new Worker(blobUrl + hash));
    } catch (err) {
      errorCb(err);
    }
  };

  // Commands sent before any output, replayed if we have to switch to the blob worker.
  const sent: string[] = [];
  try {
    attach(new Worker(scriptUrl + hash));
  } catch {
    void tryBlob();
  }

  return {
    send(cmd: string): void {
      if (!gotOutput) sent.push(cmd);
      if (worker) worker.postMessage(cmd);
      else pending.push(cmd);
    },
    onLine(cb) {
      lineCb = cb;
    },
    onError(cb) {
      errorCb = cb;
    },
    terminate(): void {
      terminated = true;
      try {
        worker?.terminate();
      } catch {
        /* ignore */
      }
      worker = null;
    },
  };
}
