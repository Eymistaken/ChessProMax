/**
 * Snow lying on the board. A height field covers the board and a strip of
 * the frame around it: a light dusting on the squares, drifts along the
 * edges and a bank on the frame. It is lit from the upper left, so plowed
 * furrows and the ridges beside them read in relief.
 *
 * Pieces sliding over the board plow the snow aside (it piles up along both
 * sides of the path), and so does a piece dragged by hand: its base skims
 * the snow, and a fast drag throws powder ahead and to the sides that comes
 * down further on. Pieces that jump land with a puff that blows a ring
 * clear, a standing piece keeps the snow under it melted, hot effects melt
 * it away (the spot looks wet for a few seconds and fills in slower than a
 * furrow), and falling flakes slowly fill everything back in. While it
 * snows the snow keeps getting deeper, most in the drifts and on the frame.
 * Each piece also carries a cap of snow on its top surface; it shakes off
 * when the piece moves and settles back while the piece stands still.
 *
 * The field lives in the board's own orientation, so the snow stays under
 * the right squares when the board turns around.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { Stage } from '../../render/stage.ts';
import { PieceView, pieceCode, type BoardView } from '../../render/board.ts';
import type { Particles } from '../particles.ts';
import { flakeAtlas, snowCapCanvas, valueNoise } from './art.ts';

/** How far the field reaches past the board's edge, in squares. */
const PAD_SQ = 0.3;
/** Snow under a standing piece and in a fresh furrow. */
const FLOOR = 0.015;
/** Height a ridge can build up to on fresh snow... */
const RIDGE_MAX = 1.25;
/** ...and how much higher once the snow has built up all the way. */
const BUILD_RIDGE = 0.35;
/** Time for the snow to build up all the way in a full snowfall (ms); a lighter one takes longer. */
const BUILD_MS = 8.5 * 60_000;
/**
 * Extra depth once the snow has built up all the way: on every square, in
 * the drifts on the squares, in the drifts against the frame, on the frame
 * bank. Open squares gain little, so the board and the pieces stay clear.
 */
const BUILD_OPEN = 0.06;
const BUILD_DRIFT = 0.14;
const BUILD_EDGE = 0.22;
const BUILD_FRAME = 0.35;
/** Furrow radius of a piece in the hand (squares). */
const DRAG_R = 0.28;
/** A piece in the hand that moves further than this in one frame (squares) jumped: no furrow. */
const DRAG_JUMP = 3;
/** Drag speeds (squares/s) where the snow starts to fly and where most of it does. */
const SCATTER_START = 5;
const SCATTER_FULL = 14;
/** Momentum (squares/s) a drag needs for a sudden stop to throw a last puff. */
const STOP_MIN = 5;
/** Plow steps per piece and frame, at most. */
const MAX_STEPS = 40;
/** An effect's melt reaches this much further than its blast. */
const MELT_REACH = 1.6;
/** Melted snow is slow to fill back in for this long (ms)... */
const THAW_MS = 45_000;
/** ...and looks wet while its thaw is above this (about the first ten seconds). */
const WET_FROM = 0.78;
/** Slots for melting spots and for snow in the air (when they run out, the oldest finishes early). */
const MAX_HEAT = 24;
const MAX_THROW = 24;
const POWDER = [0xffffff, 0xeef4ff, 0xdde8fa];

interface Track {
  x: number;
  y: number;
  lift: number;
  /** Snow left on the piece's top (0..1). */
  cap: number;
  capSprite: Sprite | null;
  capKey: string;
  /** Time since the last spray particle (ms). */
  spray: number;
  moving: boolean;
  /** In the player's hand last frame. */
  held: boolean;
  /** Drag velocity in world px/s: quick (what the plow feels) and slow (the momentum). */
  vx: number;
  vy: number;
  mx: number;
  my: number;
  /** Snow a fast drag threw up that is not on its way yet. */
  thrown: number;
  /** Time before another stop puff may come (ms). */
  puffCd: number;
}

/** A hot spot melting the snow over a moment: a disc, or a line from (u0, v0) to (u1, v1). In field cells. */
interface Heat {
  on: boolean;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Reach (cells). */
  r: number;
  /** Share of the snow gone in the middle by the end. */
  f: number;
  /** Thaw it leaves in the middle (0..1). */
  wet: number;
  t: number;
  life: number;
}

/** Snow in the air, thrown by a fast drag: comes down around (u, v) when `t` runs out. In field cells. */
interface Throw {
  on: boolean;
  u: number;
  v: number;
  r: number;
  amt: number;
  t: number;
}

/** Distance from a point to the segment a-b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ox = px - (ax + dx * t);
  const oy = py - (ay + dy * t);
  return Math.sqrt(ox * ox + oy * oy);
}

export class BoardSnow {
  private stage: Stage;
  private board: BoardView;
  private parts: Particles;
  root = new Container();
  private sprite: Sprite;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private img: ImageData | null = null;
  private tex: Texture;
  /** Cells per square and the field's side in cells. */
  private cps = 12;
  private pad = 4;
  private N = 104;
  private h = new Float32Array(0);
  private target = new Float32Array(0);
  /** Fine grain (alpha variation) per cell. */
  private grain = new Float32Array(0);
  /** 1 for cells on the squares, 0 on the frame strip. */
  private inside = new Uint8Array(0);
  private tracks = new Map<PieceView, Track>();
  private capTex = new Map<string, Texture>();
  /**
   * Every cap sprite alive, tracked apart from the pieces: a piece can leave
   * the piece layer without being destroyed (a cutaway borrows it), and its
   * cap must still go before the cap textures do.
   */
  private capSprites = new Set<Sprite>();
  private capSet = '';
  private flipped = false;
  private quality: 0 | 1 | 2 = 2;
  private renderAcc = 0;
  private dirty = true;
  private glints: { s: Sprite; t: number; life: number }[] = [];
  private glintLayer = new Container();
  /** Calm sparkle for photosensitive players. */
  gentle = false;
  /** Snow caps on the pieces. */
  caps = true;
  /** How hard it snows (0 = not at all, 1 = a full snowfall): how fast the snow builds up. */
  snowRate = 0;
  private t = 0;
  /** How far the snow has built up while it snowed (0 fresh .. 1 as deep as it gets); kept across new games. */
  private buildup = 0;
  /** Extra depth each cell gains once the snow has built up all the way. */
  private buildDepth = new Float32Array(0);
  /** Thaw left by heat (0..1): it holds the refill back and looks wet near 1. */
  private thaw = new Float32Array(0);
  /** Time until the last thaw is gone (ms); 0 when nothing thaws. */
  private thawLeft = 0;
  private heats: Heat[] = [];
  private throws: Throw[] = [];
  /** Scratch for carve: the ring cells and their weights (grown when needed, not per call). */
  private ringK = new Int32Array(256);
  private ringW = new Float32Array(256);
  /** Scratch: the cell cellOf found last, and a direction for the drag plow. */
  private cu = 0;
  private cv = 0;
  private dir = { x: 0, y: 0 };

  constructor(stage: Stage, board: BoardView, worldParticles: Particles) {
    this.stage = stage;
    this.board = board;
    this.parts = worldParticles;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = Texture.from(this.canvas);
    this.sprite = new Sprite(this.tex);
    this.sprite.label = 'board-snow';
    this.root.addChild(this.sprite, this.glintLayer);
    this.flipped = stage.flipped;
    for (let i = 0; i < MAX_HEAT; i++) this.heats.push({ on: false, u0: 0, v0: 0, u1: 0, v1: 0, r: 0, f: 0, wet: 0, t: 0, life: 1 });
    for (let i = 0; i < MAX_THROW; i++) this.throws.push({ on: false, u: 0, v: 0, r: 1, amt: 0, t: 0 });
  }

  setQuality(q: 0 | 1 | 2): void {
    if (q === this.quality && this.h.length) return;
    this.quality = q;
    this.build();
  }

  /**
   * Lays fresh snow (a new board, a new season, a quality change): fresh
   * drifts, as deep as the snow has built up by now.
   */
  build(): void {
    this.cps = this.quality === 2 ? 14 : this.quality === 1 ? 10 : 7;
    this.pad = Math.max(2, Math.round(this.cps * PAD_SQ));
    this.N = this.cps * 8 + this.pad * 2;
    const N = this.N;
    this.h = new Float32Array(N * N);
    this.target = new Float32Array(N * N);
    this.buildDepth = new Float32Array(N * N);
    this.thaw = new Float32Array(N * N);
    this.thawLeft = 0;
    for (const hs of this.heats) hs.on = false;
    for (const tw of this.throws) tw.on = false;
    this.grain = new Float32Array(N * N);
    this.inside = new Uint8Array(N * N);
    const drift = valueNoise(N, N, this.cps * 1.6, 17);
    const patch = valueNoise(N, N, this.cps * 0.45, 23);
    const edge = valueNoise(N, N, this.cps * 0.3, 31);
    const fine = valueNoise(N, N, 1.6, 43);
    const lo = this.pad;
    const hi = this.pad + this.cps * 8;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        // Signed distance to the board's edge in squares (+ inside).
        const dxIn = Math.min(i + 0.5 - lo, hi - (i + 0.5));
        const dyIn = Math.min(j + 0.5 - lo, hi - (j + 0.5));
        const ins = dxIn > 0 && dyIn > 0;
        let d: number;
        if (ins) d = Math.min(dxIn, dyIn) / this.cps;
        else {
          const ox = Math.max(0, -dxIn);
          const oy = Math.max(0, -dyIn);
          d = -Math.hypot(ox, oy) / this.cps;
        }
        let t: number;
        let deep: number;
        if (ins) {
          // Wind-blown patches: some spots almost bare, others with a soft layer; drifts against the frame.
          const m = drift[k] * 0.6 + patch[k] * 0.4;
          const sm = Math.max(0, Math.min(1, (m - 0.28) / 0.5));
          const dr = sm * sm * (3 - 2 * sm);
          const nearEdge = Math.max(0, 1 - d / 0.24);
          const ne = nearEdge * nearEdge;
          t = 0.04 + 0.3 * dr + 0.32 * ne * (0.6 + 0.8 * edge[k]);
          // As it keeps snowing the drifts and the edges deepen most, the open squares only a little.
          deep = BUILD_OPEN + BUILD_DRIFT * dr + BUILD_EDGE * ne;
        } else {
          const o = -d;
          const reach = PAD_SQ * (0.55 + 0.45 * edge[k]);
          t = o < 0.05 ? 0.95 : Math.max(0, 1 - Math.pow((o - 0.05) / Math.max(0.02, reach - 0.05), 1.4)) * 0.95;
          t *= 0.8 + 0.4 * patch[k];
          deep = BUILD_FRAME * Math.min(1, t / 0.95);
        }
        this.target[k] = t;
        this.buildDepth[k] = deep;
        this.h[k] = t + this.buildup * deep;
        this.grain[k] = fine[k];
        this.inside[k] = ins ? 1 : 0;
      }
    }
    // A canvas of the field's size (a texture keeps the size it was made with).
    const old = this.tex;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = N;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(N, N);
    this.tex = Texture.from(this.canvas);
    this.sprite.texture = this.tex;
    old.destroy(true);
    this.clearCaps();
    this.tracks.clear();
    this.placeSprite();
    this.dirty = true;
    this.render();
  }

  /** Puts the snow sprite over the board (after a relayout). */
  placeSprite(): void {
    const L = this.stage.layout;
    const pad = (this.pad / this.cps) * L.sq;
    this.sprite.position.set(L.boardX - pad, L.boardY - pad);
    this.sprite.width = this.sprite.height = L.boardSize + pad * 2;
    if (this.stage.flipped !== this.flipped) {
      // The board turned around: the snow stays with its squares.
      this.flipped = this.stage.flipped;
      this.h.reverse();
      this.target.reverse();
      this.buildDepth.reverse();
      this.thaw.reverse();
      this.grain.reverse();
      // Reversing the field maps a cell point u to N - u.
      const N = this.N;
      for (const hs of this.heats) {
        hs.u0 = N - hs.u0;
        hs.v0 = N - hs.v0;
        hs.u1 = N - hs.u1;
        hs.v1 = N - hs.v1;
      }
      for (const tw of this.throws) {
        tw.u = N - tw.u;
        tw.v = N - tw.v;
      }
      // Painted at once: a picture of the old side would lie mirrored under the pieces until the next refresh.
      this.render();
    }
    // The pieces get fresh tracks; their caps go too (a cap left on a piece
    // without a track would stay there, stale, beside the new one).
    for (const tr of this.tracks.values()) this.dropCap(tr);
    this.tracks.clear();
  }

  /** World point -> field cell coordinates (fractional), into `cu` and `cv`. */
  private cellOf(x: number, y: number): void {
    const L = this.stage.layout;
    const cell = L.sq / this.cps;
    this.cu = (x - (L.boardX - this.pad * cell)) / cell;
    this.cv = (y - (L.boardY - this.pad * cell)) / cell;
  }

  /** Whether a world point lies on the snow field (the board and the strip of frame around it). */
  private inField(x: number, y: number): boolean {
    const L = this.stage.layout;
    const m = L.sq * PAD_SQ;
    return x > L.boardX - m && x < L.boardX + L.boardSize + m && y > L.boardY - m && y < L.boardY + L.boardSize + m;
  }

  /** Highest a ridge or a mound may pile up right now. */
  private ridgeCap(): number {
    return RIDGE_MAX + BUILD_RIDGE * this.buildup;
  }

  /** Removes the snow in a disc and piles it around (a plow when `dir` is given, a blast otherwise). */
  private carve(x: number, y: number, rSq: number, dir: { x: number; y: number } | null, ridge = 1): number {
    this.cellOf(x, y);
    const u = this.cu;
    const v = this.cv;
    const N = this.N;
    const h = this.h;
    const r = rSq * this.cps;
    const outer = r * 1.75;
    const i0 = Math.max(0, Math.floor(u - outer));
    const i1 = Math.min(N - 1, Math.ceil(u + outer));
    const j0 = Math.max(0, Math.floor(v - outer));
    const j1 = Math.min(N - 1, Math.ceil(v + outer));
    if (i0 > i1 || j0 > j1) return 0;
    let removed = 0;
    const a0 = Math.max(0, Math.floor(u - r));
    const a1 = Math.min(N - 1, Math.ceil(u + r));
    const b0 = Math.max(0, Math.floor(v - r));
    const b1 = Math.min(N - 1, Math.ceil(v + r));
    for (let j = b0; j <= b1; j++) {
      for (let i = a0; i <= a1; i++) {
        const ox = i + 0.5 - u;
        const oy = j + 0.5 - v;
        const d = Math.sqrt(ox * ox + oy * oy);
        if (d >= r) continue;
        const k = j * N + i;
        // Softer toward the rim of the disc.
        const keep = FLOOR + (h[k] - FLOOR) * Math.max(0, (d / r - 0.75) / 0.25);
        if (h[k] > keep) {
          removed += h[k] - keep;
          h[k] = keep;
        }
      }
    }
    if (removed <= 0.0001 || ridge <= 0) {
      if (removed > 0) this.dirty = true;
      return removed;
    }
    // Pile it into a ring; a plow throws it to the sides and a little ahead.
    const need = (i1 - i0 + 1) * (j1 - j0 + 1);
    if (this.ringK.length < need) {
      this.ringK = new Int32Array(need);
      this.ringW = new Float32Array(need);
    }
    const ringK = this.ringK;
    const ringW = this.ringW;
    let n = 0;
    let wsum = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const ox = i + 0.5 - u;
        const oy = j + 0.5 - v;
        const d = Math.sqrt(ox * ox + oy * oy);
        if (d < r || d > outer) continue;
        let w = 1 - Math.abs(d - r * 1.3) / (r * 0.45);
        if (w <= 0) continue;
        if (dir) {
          const along = (ox * dir.x + oy * dir.y) / d;
          // Mostly sideways, some ahead, none behind (the furrow stays open).
          if (along < -0.25) continue;
          w *= 0.55 + 0.45 * (1 - Math.abs(along));
        }
        ringK[n] = j * N + i;
        ringW[n] = w;
        n++;
        wsum += w;
      }
    }
    if (wsum > 0) {
      const amt = (removed * ridge) / wsum;
      const cap = this.ridgeCap();
      for (let q = 0; q < n; q++) {
        const k = ringK[q];
        h[k] = Math.min(cap, h[k] + amt * ringW[q]);
      }
    }
    this.dirty = true;
    return removed;
  }

  /** A flake settled on the board at a screen point: it adds up to the snow's current depth. */
  deposit(screenX: number, screenY: number): void {
    const p = this.stage.screenToWorld(screenX, screenY);
    this.cellOf(p.x, p.y);
    const N = this.N;
    const i = Math.floor(this.cu);
    const j = Math.floor(this.cv);
    if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) return;
    const add = 0.05;
    const b = this.buildup;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const k = (j + dj) * N + i + di;
        const top = (this.target[k] + b * this.buildDepth[k]) * 1.1;
        // A flake landing on freshly melted, wet ground mostly melts too.
        if (this.h[k] < top) this.h[k] = Math.min(top, this.h[k] + add * (di === 0 && dj === 0 ? 1 : 0.4) * (1 - 0.8 * this.thaw[k]));
      }
    this.dirty = true;
  }

  /** Clears snow around a world point (an impact): blown out into a ring, with a burst of powder. */
  blast(x: number, y: number, rSq: number, puff = true): void {
    const removed = this.carve(x, y, rSq, null, 0.9);
    if (puff && removed > 0.02) this.powder(x, y, Math.min(1.6, 0.4 + removed / (this.cps * this.cps * 0.06)));
  }

  /**
   * An effect hit the board: the snow is blown off into a ring (as in
   * `blast`) and melts away in a wider, soft disc around the hit.
   */
  impact(x: number, y: number, strength: number, rSq: number): void {
    this.blast(x, y, rSq, strength >= 0.5);
    this.melt(x, y, strength, rSq * MELT_REACH);
  }

  /**
   * Heat on the board at a world point, or along a line to (x1, y1): within
   * rSq squares the snow melts away over a moment, fully in the middle and
   * softly toward the rim, with no ridge. It leaves a thaw behind: the spot
   * looks wet for a few seconds and fills in slower than a furrow. `power`
   * runs from about 0.3 (a light touch) to 2 (a shockwave).
   */
  melt(x: number, y: number, power: number, rSq: number, x1 = x, y1 = y): void {
    if (!this.h.length || !(rSq > 0) || !(power > 0)) return;
    let hs: Heat | null = null;
    let late = this.heats[0];
    for (let q = 0; q < MAX_HEAT; q++) {
      const c = this.heats[q];
      if (!c.on) {
        hs = c;
        break;
      }
      if (c.t / c.life > late.t / late.life) late = c;
    }
    if (!hs) {
      // Out of slots: the one furthest along finishes now.
      this.applyHeat(late, late.life);
      hs = late;
    }
    const p = Math.min(2, power);
    this.cellOf(x, y);
    hs.u0 = this.cu;
    hs.v0 = this.cv;
    this.cellOf(x1, y1);
    hs.u1 = this.cu;
    hs.v1 = this.cv;
    hs.r = rSq * this.cps;
    hs.f = Math.min(0.94, 0.18 + 0.38 * p);
    hs.wet = Math.min(1, 0.35 + 0.45 * p);
    hs.life = 300 + 200 * Math.min(1, p);
    hs.t = 0;
    hs.on = true;
    // The snow caps of the pieces within reach melt too.
    const reach = rSq * this.stage.layout.sq;
    for (const tr of this.tracks.values()) {
      const dd = segDist(tr.x, tr.y, x, y, x1, y1);
      if (dd < reach) tr.cap *= 1 - hs.f * 0.8 * (1 - dd / reach);
    }
  }

  /** Melts the next stretch of a hot spot's snow (`dtMs` of its life). */
  private applyHeat(hs: Heat, dtMs: number): void {
    const step = Math.min(dtMs, hs.life - hs.t);
    if (step <= 0) {
      if (hs.t >= hs.life) hs.on = false;
      return;
    }
    hs.t += step;
    if (hs.t >= hs.life) hs.on = false;
    // Share melted in this step at full strength, so the whole life melts `f`.
    const melt = 1 - Math.pow(1 - hs.f, step / hs.life);
    const N = this.N;
    const h = this.h;
    const thaw = this.thaw;
    const r = hs.r;
    const r2 = r * r;
    const du = hs.u1 - hs.u0;
    const dv = hs.v1 - hs.v0;
    const len2 = du * du + dv * dv;
    const uLo = Math.max(0, Math.floor(Math.min(hs.u0, hs.u1) - r));
    const uHi = Math.min(N - 1, Math.ceil(Math.max(hs.u0, hs.u1) + r));
    const vLo = Math.max(0, Math.floor(Math.min(hs.v0, hs.v1) - r));
    const vHi = Math.min(N - 1, Math.ceil(Math.max(hs.v0, hs.v1) + r));
    for (let j = vLo; j <= vHi; j++) {
      const cy = j + 0.5;
      let i0 = uLo;
      let i1 = uHi;
      if (Math.abs(dv) > 0.001) {
        // Only the stretch of a line within reach of this row can melt it.
        let ta = (cy - r - hs.v0) / dv;
        let tb = (cy + r - hs.v0) / dv;
        if (ta > tb) {
          const s = ta;
          ta = tb;
          tb = s;
        }
        if (ta < 0) ta = 0;
        if (tb > 1) tb = 1;
        if (ta > tb) continue;
        const ua = hs.u0 + du * ta;
        const ub = hs.u0 + du * tb;
        i0 = Math.max(i0, Math.floor(Math.min(ua, ub) - r));
        i1 = Math.min(i1, Math.ceil(Math.max(ua, ub) + r));
      }
      for (let i = i0; i <= i1; i++) {
        const cx = i + 0.5;
        let t = len2 > 0 ? ((cx - hs.u0) * du + (cy - hs.v0) * dv) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ox = cx - (hs.u0 + du * t);
        const oy = cy - (hs.v0 + dv * t);
        const d2 = ox * ox + oy * oy;
        if (d2 >= r2) continue;
        // Full strength in the middle, a soft rim.
        const q = Math.sqrt(d2) / r;
        let fall = 1;
        if (q > 0.35) {
          const s = (q - 0.35) / 0.65;
          fall = 1 - s * s * (3 - 2 * s);
        }
        const k = j * N + i;
        const hk = h[k];
        if (hk > FLOOR) h[k] = hk - (hk - FLOOR) * melt * fall;
        const w = fall * hs.wet;
        if (thaw[k] < w) thaw[k] = w;
      }
    }
    this.thawLeft = THAW_MS;
    this.dirty = true;
  }

  /** Snow in the air: it comes down around a world point (clamped onto the field) after `ms`. */
  private throwSnow(x: number, y: number, amt: number, ms: number, rSq: number): void {
    let tw: Throw | null = null;
    let soonest = this.throws[0];
    for (let q = 0; q < MAX_THROW; q++) {
      const c = this.throws[q];
      if (!c.on) {
        tw = c;
        break;
      }
      if (c.t < soonest.t) soonest = c;
    }
    if (!tw) {
      // Out of slots: the one closest to landing comes down now.
      this.land(soonest);
      tw = soonest;
    }
    this.cellOf(x, y);
    const N = this.N;
    tw.u = Math.max(1, Math.min(N - 1, this.cu));
    tw.v = Math.max(1, Math.min(N - 1, this.cv));
    tw.amt = amt;
    tw.t = ms;
    tw.r = Math.max(1.5, rSq * this.cps);
    tw.on = true;
  }

  /** Thrown snow comes down in a soft mound (its amount is height summed over the cells). */
  private land(tw: Throw): void {
    tw.on = false;
    const N = this.N;
    const h = this.h;
    const thaw = this.thaw;
    const u = tw.u;
    const v = tw.v;
    const r = tw.r;
    const r2 = r * r;
    const cap = this.ridgeCap();
    // The weights (1 - d²/r²) add up to about π r² / 2.
    const per = tw.amt / (Math.PI * r2 * 0.5);
    const i0 = Math.max(0, Math.floor(u - r));
    const i1 = Math.min(N - 1, Math.ceil(u + r));
    const j0 = Math.max(0, Math.floor(v - r));
    const j1 = Math.min(N - 1, Math.ceil(v + r));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const ox = i + 0.5 - u;
        const oy = j + 0.5 - v;
        const q = (ox * ox + oy * oy) / r2;
        if (q >= 1) continue;
        const k = j * N + i;
        // Wet ground melts part of what lands on it.
        const add = per * (1 - q) * (1 - 0.8 * thaw[k]);
        if (h[k] < cap) h[k] = Math.min(cap, h[k] + add);
      }
    this.dirty = true;
  }

  /** Powder snow thrown up from a point (world particles, white on any square). */
  private powder(x: number, y: number, power: number, dir?: { x: number; y: number }): void {
    if (this.quality === 0 && power < 0.6) return;
    const ang = dir ? Math.atan2(dir.y, dir.x) : -Math.PI / 2;
    this.parts.emit({
      shape: 'dot',
      x,
      y,
      count: Math.round((this.quality === 2 ? 16 : 9) * power),
      spread: 10,
      speed: [60, 240 * power],
      angle: ang,
      cone: dir ? 2.2 : Math.PI * 2,
      life: [380, 820],
      size: [0.14, 0.32],
      endSize: 0.5,
      colors: POWDER,
      gravity: 520,
      drag: 2.2,
      alpha: 0.95,
      endAlpha: 0,
      additive: false,
    });
    if (this.quality >= 1) {
      this.parts.emit({
        shape: 'smoke',
        x,
        y,
        count: Math.round(4 * power),
        spread: 6,
        speed: [20, 70],
        life: [500, 900],
        size: [0.5, 0.9],
        endSize: 1.8,
        colors: [0xffffff],
        drag: 1.6,
        alpha: 0.5,
        endAlpha: 0,
        additive: false,
      });
    }
  }

  /** Every frame: follows the pieces, plows, lands, melts, refills, renders. */
  update(dtMs: number, realDtMs: number): void {
    if (!this.h.length) return;
    this.t += realDtMs / 1000;
    // While it snows the snow builds up (most in the drifts and on the frame).
    if (this.snowRate > 0 && this.buildup < 1) this.buildup = Math.min(1, this.buildup + (realDtMs * this.snowRate) / BUILD_MS);
    const L = this.stage.layout;
    if (this.stage.flipped !== this.flipped) this.placeSprite();
    const seen = new Set<PieceView>();
    for (const child of this.stage.pieceLayer.children) {
      if (!(child instanceof PieceView) || child.destroyed) continue;
      const v = child;
      seen.add(v);
      let tr = this.tracks.get(v);
      const x = v.x;
      const y = v.y;
      const held = this.board.held === v;
      if (!tr) {
        tr = { x, y, lift: v.lift, cap: 1, capSprite: null, capKey: '', spray: 0, moving: false, held, vx: 0, vy: 0, mx: 0, my: 0, thrown: 0, puffCd: 0 };
        this.tracks.set(v, tr);
        // Standing on fresh snow: melt the spot under it right away.
        if (v.lift < 0.2 && v.visible) this.carve(x, y, 0.24, null, 0);
      }
      const dist = Math.hypot(x - tr.x, y - tr.y);
      const onBoard = x > L.boardX - L.sq * 0.2 && x < L.boardX + L.boardSize + L.sq * 0.2 && y > L.boardY - L.sq * 0.2 && y < L.boardY + L.boardSize + L.sq * 0.2;
      const grounded = v.lift < 0.28 && v.visible && v.alpha > 0.3 && Math.abs(v.scale.x - 1) < 0.35;
      if (held) {
        // In the player's hand: the base skims the snow. A fresh pickup has no speed yet
        // (the piece jumps from its square to the pointer).
        if (!tr.held) {
          tr.vx = tr.vy = tr.mx = tr.my = 0;
          tr.thrown = 0;
          tr.puffCd = 0;
          tr.spray = 0;
        }
        if (v.visible) this.drag(tr, x, y, realDtMs, !tr.held);
      } else if (tr.held) {
        // Just let go: the piece snaps onto a square (no furrow for that jump),
        // and a fast flick throws the snow it pushed along on ahead.
        if (Math.hypot(tr.mx, tr.my) > STOP_MIN * L.sq) this.stopPuff(tr.x, tr.y, tr.mx, tr.my);
        tr.vx = tr.vy = tr.mx = tr.my = 0;
      } else if (dist > 0.5 && onBoard && grounded && dist < L.sq * 3) {
        // Sliding: plow along the path, spray powder to the sides now and then.
        const dir = { x: (x - tr.x) / dist, y: (y - tr.y) / dist };
        const step = (L.sq / this.cps) * 0.6;
        const n = Math.max(1, Math.ceil(dist / step));
        for (let s = 1; s <= n; s++) this.carve(tr.x + ((x - tr.x) * s) / n, tr.y + ((y - tr.y) * s) / n, 0.3, dir, 1);
        tr.spray += dtMs;
        if (tr.spray > 45 && this.quality >= 1) {
          tr.spray = 0;
          const side = Math.random() < 0.5 ? 1 : -1;
          this.powder(x + dir.x * L.sq * 0.28, y + dir.y * L.sq * 0.28, 0.35, { x: -dir.y * side + dir.x * 0.3, y: dir.x * side + dir.y * 0.3 - 0.4 });
        }
      }
      // Landing after a jump.
      if (tr.lift >= 0.3 && v.lift < 0.12 && onBoard && v.visible) this.blast(x, y, 0.4);
      const nowMoving = dist > 0.5 || v.lift > 0.05;
      if (nowMoving && !tr.moving && tr.cap > 0.35 && this.caps) this.shakeCap(v, tr);
      tr.moving = nowMoving;
      if (!nowMoving) {
        tr.cap = Math.min(1, tr.cap + realDtMs / 26000);
        if (grounded && onBoard) this.keepBare(x, y);
      }
      tr.x = x;
      tr.y = y;
      tr.lift = v.lift;
      tr.held = held;
      this.syncCap(v, tr);
    }
    // Pieces gone from the board (captured, rebuilt, borrowed by a cutaway):
    // forget them and take their caps off.
    for (const [v, tr] of this.tracks) {
      if (seen.has(v)) continue;
      this.dropCap(tr);
      this.tracks.delete(v);
    }
    // Hot spots melt on the effects' clock; thrown snow flies in real time, like the hand that threw it.
    for (let q = 0; q < MAX_HEAT; q++) if (this.heats[q].on) this.applyHeat(this.heats[q], dtMs);
    for (let q = 0; q < MAX_THROW; q++) {
      const tw = this.throws[q];
      if (!tw.on) continue;
      tw.t -= realDtMs;
      if (tw.t <= 0) this.land(tw);
    }
    this.relax(realDtMs);
    this.updateGlints(realDtMs);
    this.renderAcc += realDtMs;
    const every = this.quality === 2 ? 33 : this.quality === 1 ? 50 : 100;
    if (this.dirty && this.renderAcc >= every) {
      this.renderAcc = 0;
      this.render();
    }
  }

  /**
   * A piece in the player's hand: its base skims the snow along the path.
   * A slow drag cuts a clean furrow and pushes a small berm ahead; a fast one
   * throws part of the snow into the air, forward and to the sides, to come
   * down further on. A sudden stop or turn after a fast drag throws a last
   * puff. `first` is the frame of the pickup.
   */
  private drag(tr: Track, x: number, y: number, realDtMs: number, first: boolean): void {
    const sq = this.stage.layout.sq;
    const dx = x - tr.x;
    const dy = y - tr.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > sq * DRAG_JUMP) {
      // A jump (a relayout, a lost pointer): no furrow and no speed for it.
      tr.vx = tr.vy = tr.mx = tr.my = 0;
      tr.thrown = 0;
      return;
    }
    const dt = Math.max(4, Math.min(100, realDtMs));
    if (!first) {
      // Pointer events and frames do not line up: smooth the speed over a few frames.
      const ivx = (dx / dt) * 1000;
      const ivy = (dy / dt) * 1000;
      const quick = 1 - Math.exp(-dt / 60);
      const slow = 1 - Math.exp(-dt / 200);
      tr.vx += (ivx - tr.vx) * quick;
      tr.vy += (ivy - tr.vy) * quick;
      tr.mx += (ivx - tr.mx) * slow;
      tr.my += (ivy - tr.my) * slow;
    }
    const speed = Math.sqrt(tr.vx * tr.vx + tr.vy * tr.vy) / sq;
    const mom = Math.sqrt(tr.mx * tr.mx + tr.my * tr.my) / sq;
    tr.puffCd = Math.max(0, tr.puffCd - dt);
    if (mom > STOP_MIN && tr.puffCd <= 0 && (speed < mom * 0.35 || tr.vx * tr.mx + tr.vy * tr.my < 0)) {
      this.stopPuff(x, y, tr.mx, tr.my);
      tr.puffCd = 320;
      // The momentum is spent.
      tr.mx = tr.vx;
      tr.my = tr.vy;
    }
    if (dist < 0.5 || !(this.inField(x, y) || this.inField(tr.x, tr.y))) return;
    // How much of the snow flies off instead of piling up beside the furrow.
    const s = Math.max(0, Math.min(1, (speed - SCATTER_START) / (SCATTER_FULL - SCATTER_START)));
    const fly = first ? 0 : s * s * (3 - 2 * s);
    const ridge = 1 - 0.72 * fly;
    const dir = this.dir;
    dir.x = dx / dist;
    dir.y = dy / dist;
    // Interpolated, so the furrow stays whole when the pointer skips across squares.
    const n = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dist / ((sq / this.cps) * 0.6))));
    let removed = 0;
    for (let i = 1; i <= n; i++) removed += this.carve(tr.x + (dx * i) / n, tr.y + (dy * i) / n, DRAG_R, dir, ridge);
    if (fly < 0.02) {
      tr.thrown = 0;
      tr.spray = 0;
      return;
    }
    tr.thrown += removed * (1 - ridge);
    tr.spray += dt;
    if (tr.spray < 50) return;
    tr.spray = 0;
    // It comes down ahead and off to either side of the path a moment later
    // (most of it; the finest powder stays in the air).
    if (tr.thrown > 0.01) {
      const reach = Math.min(2.6, 0.45 + 0.12 * speed) * sq;
      const fwd = reach * (0.6 + 0.6 * Math.random());
      const side = (Math.random() < 0.5 ? -1 : 1) * (0.35 + 0.5 * Math.random()) * sq;
      this.throwSnow(x + dir.x * fwd - dir.y * side, y + dir.y * fwd + dir.x * side, tr.thrown * 0.8, 120 + (60 * reach) / sq, 0.3 + 0.15 * fly);
    }
    tr.thrown = 0;
    this.spray(x, y, dir.x, dir.y, fly, speed);
  }

  /** Powder a fast drag throws up: mostly ahead along the motion, some out to the sides. */
  private spray(x: number, y: number, dx: number, dy: number, fly: number, speed: number): void {
    if (this.quality === 0) return;
    const sq = this.stage.layout.sq;
    const n = (this.quality === 2 ? 10 : 5) * (this.gentle ? 0.4 : 1) * (0.35 + 0.65 * fly);
    // Particle speeds count 64 units to a square; it flies about as fast as the piece moved.
    const vu = speed * 64 * (this.gentle ? 0.3 : 0.4);
    const ang = Math.atan2(dy - 0.3, dx);
    const px = x + dx * sq * 0.3;
    const py = y + dy * sq * 0.3;
    const alpha = this.gentle ? 0.55 : 0.92;
    this.parts.emit({ shape: 'dot', x: px, y: py, count: Math.round(n * 0.6), spread: 7, speed: [vu * 0.55, vu * 1.05], angle: ang, cone: 0.8, life: [300, 600], size: [0.12, 0.28], endSize: 0.5, colors: POWDER, gravity: 380, drag: 2.6, alpha, endAlpha: 0, additive: false });
    this.parts.emit({ shape: 'dot', x: px, y: py, count: Math.round(n * 0.4), spread: 7, speed: [vu * 0.3, vu * 0.7], angle: ang, cone: 3, life: [260, 520], size: [0.1, 0.24], endSize: 0.5, colors: POWDER, gravity: 420, drag: 2.8, alpha: alpha * 0.85, endAlpha: 0, additive: false });
  }

  /**
   * A fast drag stops short, turns back or lets go: the snow it pushed along
   * flies on in the old direction and comes down ahead, with a last puff.
   * (mx, my) is the drag's momentum in world px/s.
   */
  private stopPuff(x: number, y: number, mx: number, my: number): void {
    if (!this.inField(x, y)) return;
    const sq = this.stage.layout.sq;
    const m = Math.sqrt(mx * mx + my * my);
    if (m <= 0) return;
    const dx = mx / m;
    const dy = my / m;
    const p = Math.min(1.4, (m / sq / SCATTER_FULL) * 1.2);
    // The berm in front of the piece leaves the ground.
    const got = this.carve(x + dx * sq * 0.36, y + dy * sq * 0.36, 0.3, null, 0);
    const reach = (0.7 + 1.1 * p) * sq;
    if (got > 0.01) this.throwSnow(x + dx * reach, y + dy * reach, got * 0.85, 170 + 150 * p, 0.36 + 0.14 * p);
    if (this.quality === 0 && p < 0.5) return;
    const vu = (m / sq) * 64;
    this.parts.emit({
      shape: 'dot',
      x: x + dx * sq * 0.3,
      y: y + dy * sq * 0.3,
      count: Math.round((this.quality === 2 ? 16 : this.quality === 1 ? 9 : 4) * p * (this.gentle ? 0.4 : 1)),
      spread: 8,
      speed: [vu * 0.22, vu * 0.5],
      angle: Math.atan2(dy - 0.3, dx),
      cone: 1.3,
      life: [380, 760],
      size: [0.14, 0.32],
      endSize: 0.5,
      colors: POWDER,
      gravity: 420,
      drag: 3,
      alpha: this.gentle ? 0.55 : 0.95,
      endAlpha: 0,
      additive: false,
    });
    if (this.quality >= 1 && !this.gentle) {
      this.parts.emit({
        shape: 'smoke',
        x: x + dx * sq * 0.45,
        y: y + dy * sq * 0.45,
        count: Math.round(3 * p),
        spread: 6,
        speed: [vu * 0.08, vu * 0.2],
        angle: Math.atan2(dy, dx),
        cone: 1.2,
        life: [500, 900],
        size: [0.5, 0.9],
        endSize: 1.8,
        colors: [0xffffff],
        drag: 1.8,
        alpha: 0.4,
        endAlpha: 0,
        additive: false,
      });
    }
  }

  /** A standing piece keeps the snow under it thin (no ridge: it melts). */
  private keepBare(x: number, y: number): void {
    this.cellOf(x, y);
    const u = this.cu;
    const v = this.cv;
    const N = this.N;
    const r = 0.22 * this.cps;
    const b = this.buildup;
    const i0 = Math.max(0, Math.floor(u - r));
    const i1 = Math.min(N - 1, Math.ceil(u + r));
    const j0 = Math.max(0, Math.floor(v - r));
    const j1 = Math.min(N - 1, Math.ceil(v + r));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i + 0.5 - u, j + 0.5 - v) / r;
        if (d >= 1) continue;
        const k = j * N + i;
        const cap = FLOOR + (this.target[k] + b * this.buildDepth[k]) * 0.35 * d * d;
        if (this.h[k] > cap) {
          this.h[k] = cap + (this.h[k] - cap) * 0.9;
          this.dirty = true;
        }
      }
  }

  /**
   * Snow falls back in toward its depth (which rises while it snows):
   * furrows fill slowly, melted spots slower still, ridges settle.
   */
  private relax(dtMs: number): void {
    const up = dtMs / 52000;
    const down = dtMs / 70000;
    const h = this.h;
    const t = this.target;
    const deep = this.buildDepth;
    const b = this.buildup;
    const thaw = this.thaw;
    const thawing = this.thawLeft > 0;
    const dry = dtMs / THAW_MS;
    // While anything still looks wet the texture changes every frame.
    let moved = this.thawLeft > THAW_MS * WET_FROM;
    for (let k = 0; k < h.length; k++) {
      const d = t[k] + b * deep[k] - h[k];
      if (d > 0.002) {
        // Thawed ground holds the refill back.
        const slow = thawing ? 1 - 0.85 * thaw[k] : 1;
        h[k] += Math.min(d, (0.02 + d) * up * 3 * slow);
        moved = true;
      } else if (d < -0.002) {
        h[k] += d * down * 2;
        moved = true;
      }
      if (thawing && thaw[k] > 0) thaw[k] = thaw[k] > dry ? thaw[k] - dry : 0;
    }
    if (thawing) {
      this.thawLeft -= dtMs;
      if (this.thawLeft <= 0) {
        this.thawLeft = 0;
        thaw.fill(0);
      }
    }
    if (moved) this.dirty = true;
  }

  /** Paints the field into the texture: lit relief, soft alpha, powder grain, wet thaw. */
  private render(): void {
    const img = this.img;
    if (!img) return;
    const N = this.N;
    const h = this.h;
    const d = img.data;
    const inside = this.inside;
    const grain = this.grain;
    const thaw = this.thaw;
    // The thaw only shows while it is fresh (the newest thaw is the highest anywhere).
    const wet = this.thawLeft > THAW_MS * WET_FROM;
    const S = this.cps * 0.22;
    // Light from the upper left (in screen terms, whichever way the board faces).
    const lx = -0.55;
    const ly = -0.7;
    for (let j = 0; j < N; j++) {
      const jm = j > 0 ? j - 1 : j;
      const jp = j < N - 1 ? j + 1 : j;
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const hv = h[k];
        const im = i > 0 ? i - 1 : i;
        const ip = i < N - 1 ? i + 1 : i;
        const gx = (h[j * N + ip] - h[j * N + im]) * S;
        const gy = (h[jp * N + i] - h[jm * N + i]) * S;
        // Surfaces facing the light are bright, the far sides of ridges cool blue.
        const lit = Math.max(-1, Math.min(1, -(gx * lx + gy * ly)));
        // Deeper snow reads thicker: brighter, more opaque on the squares, in stronger
        // relief and less grainy, rising gradually (a dusting keeps its look).
        const thick = hv > 0.5 ? Math.min(1, (hv - 0.5) * 1.25) : 0;
        const shade = 0.86 + 0.04 * thick + (0.2 + 0.1 * thick) * lit;
        let a = 1 - Math.exp(-hv * 2.7);
        if (inside[k]) a *= 0.74 + 0.2 * thick;
        a *= 1 + (grain[k] - 0.5) * (0.4 - 0.2 * thick);
        let r = 236 * shade - (lit < 0 ? -lit * 30 : 0);
        let g = 243 * shade - (lit < 0 ? -lit * 16 : 0);
        let b = 255 * Math.min(1.04, shade + 0.06);
        if (wet) {
          const w = thaw[k] - WET_FROM;
          if (w > 0) {
            // Freshly melted: dark, wet slush that dries off in a few seconds.
            const q = (w / (1 - WET_FROM)) * 0.6;
            r += (104 - r) * q;
            g += (118 - g) * q;
            b += (140 - b) * q;
            a = Math.max(a, 0.4 * q);
          }
        }
        const o = k * 4;
        d[o] = Math.min(255, r);
        d[o + 1] = Math.min(255, g);
        d[o + 2] = Math.min(255, b);
        d[o + 3] = Math.max(0, Math.min(255, a * 255));
      }
    }
    this.ctx.putImageData(img, 0, 0);
    this.tex.source.update();
    this.dirty = false;
  }

  // ------------------------------------------------------------------
  // Sparkles on the snow
  // ------------------------------------------------------------------

  private updateGlints(dtMs: number): void {
    const want = this.quality === 2 ? 12 : this.quality === 1 ? 6 : 0;
    const L = this.stage.layout;
    while (this.glints.length < want) {
      const s = new Sprite(flakeAtlas().frames.glint);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.alpha = 0;
      this.glintLayer.addChild(s);
      this.glints.push({ s, t: Math.random() * 2000, life: 0 });
    }
    while (this.glints.length > want) this.glints.pop()!.s.destroy();
    const cell = L.sq / this.cps;
    for (const g of this.glints) {
      g.t += dtMs;
      if (g.t >= g.life) {
        // Find a snowy spot for the next sparkle.
        for (let tries = 0; tries < 12; tries++) {
          const i = Math.floor(Math.random() * this.N);
          const j = Math.floor(Math.random() * this.N);
          if (this.h[j * this.N + i] > 0.32) {
            g.s.position.set(L.boardX + (i + 0.5 - this.pad) * cell, L.boardY + (j + 0.5 - this.pad) * cell);
            break;
          }
        }
        g.t = 0;
        g.life = (this.gentle ? 2400 : 1100) + Math.random() * 1600;
        g.s.rotation = Math.random() * 0.6;
      }
      const k = g.t / g.life;
      const tw = Math.sin(Math.PI * k);
      g.s.alpha = tw * tw * (this.gentle ? 0.35 : 0.75);
      g.s.width = g.s.height = L.sq * (0.12 + 0.12 * tw);
    }
  }

  // ------------------------------------------------------------------
  // Snow caps on the pieces
  // ------------------------------------------------------------------

  private capTexture(v: PieceView): Texture | null {
    const tex = this.board.textures;
    if (!tex) return null;
    if (this.capSet !== `${tex.set}-${tex.size}`) {
      // No sprite may keep a texture that is about to go.
      this.clearCaps();
      for (const t of this.capTex.values()) t.destroy(true);
      this.capTex.clear();
      this.capSet = `${tex.set}-${tex.size}`;
    }
    const code = pieceCode(v.color, v.type);
    let t = this.capTex.get(code);
    if (!t) {
      const cv = this.board.canvasFor(v.color, v.type);
      if (!cv) return null;
      t = Texture.from(snowCapCanvas(cv));
      this.capTex.set(code, t);
    }
    return t;
  }

  private syncCap(v: PieceView, tr: Track): void {
    const want = this.caps && tr.cap > 0.02;
    if (!want) {
      if (tr.capSprite && !tr.capSprite.destroyed) tr.capSprite.visible = false;
      return;
    }
    const key = `${this.capSet}-${v.color}${v.type}`;
    if (!tr.capSprite || tr.capSprite.destroyed || tr.capKey !== key || tr.capSprite.parent !== v) {
      const t = this.capTexture(v);
      if (!t) return;
      this.dropCap(tr);
      const s = new Sprite(t);
      s.anchor.set(0.5);
      s.label = 'snow-cap';
      v.addChild(s);
      this.capSprites.add(s);
      tr.capSprite = s;
      tr.capKey = `${this.capSet}-${v.color}${v.type}`;
    }
    const s = tr.capSprite;
    const sp = v.sprite;
    s.visible = sp.visible && !sp.destroyed;
    if (!s.visible) return;
    s.position.copyFrom(sp.position);
    s.scale.copyFrom(sp.scale);
    s.rotation = sp.rotation;
    s.alpha = sp.alpha * Math.min(1, tr.cap * 1.1);
    // A silhouette (tinted dark) keeps its cap dark too.
    s.tint = sp.tint === 0xffffff ? 0xffffff : sp.tint;
  }

  /** The piece starts moving: its snow cap tumbles off. */
  private shakeCap(v: PieceView, tr: Track): void {
    const amount = tr.cap;
    tr.cap = 0.12;
    if (this.quality === 0) return;
    const sq = this.stage.layout.sq;
    const top = v.y - sq * 0.32;
    this.parts.emit({
      shape: 'dot',
      x: v.x - sq * 0.25,
      y: top,
      toX: v.x + sq * 0.25,
      toY: top,
      count: Math.round(10 * amount),
      speed: [20, 90],
      angle: -Math.PI / 2,
      cone: 2.4,
      life: [420, 760],
      size: [0.12, 0.24],
      endSize: 0.6,
      colors: [0xffffff, 0xeef4ff],
      gravity: 700,
      drag: 1.4,
      alpha: 0.95,
      endAlpha: 0,
      additive: false,
    });
  }

  private dropCap(tr: Track): void {
    const s = tr.capSprite;
    tr.capSprite = null;
    if (!s) return;
    this.capSprites.delete(s);
    if (!s.destroyed) s.destroy();
  }

  /** Removes every cap sprite (fresh snow, a new piece set, the season ended). */
  clearCaps(): void {
    for (const s of this.capSprites) if (!s.destroyed) s.destroy();
    this.capSprites.clear();
    for (const tr of this.tracks.values()) tr.capSprite = null;
  }

  destroy(): void {
    this.clearCaps();
    this.tracks.clear();
    for (const t of this.capTex.values()) t.destroy(true);
    this.capTex.clear();
    this.root.destroy({ children: true });
    this.tex.destroy(true);
  }
}
