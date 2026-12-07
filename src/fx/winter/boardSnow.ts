/**
 * Snow lying on the board. A height field covers the board and a strip of
 * the frame around it: a light dusting on the squares, drifts along the
 * edges and a bank on the frame. It is lit from the upper left, so plowed
 * furrows and the ridges beside them read in relief.
 *
 * Pieces sliding over the board plow the snow aside (it piles up along both
 * sides of the path), pieces that jump land with a puff that blows a ring
 * clear, a standing piece keeps the snow under it melted, and falling flakes
 * slowly fill everything back in. Each piece also carries a cap of snow on
 * its top surface; it shakes off when the piece moves and settles back
 * while the piece stands still.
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
/** Height a ridge can build up to. */
const RIDGE_MAX = 1.25;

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
  private t = 0;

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
  }

  setQuality(q: 0 | 1 | 2): void {
    if (q === this.quality && this.h.length) return;
    this.quality = q;
    this.build();
  }

  /** Lays fresh snow (a new board, a new season, a quality change). */
  build(): void {
    this.cps = this.quality === 2 ? 14 : this.quality === 1 ? 10 : 7;
    this.pad = Math.max(2, Math.round(this.cps * PAD_SQ));
    this.N = this.cps * 8 + this.pad * 2;
    const N = this.N;
    this.h = new Float32Array(N * N);
    this.target = new Float32Array(N * N);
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
        if (ins) {
          // Wind-blown patches: some spots almost bare, others with a soft layer; drifts against the frame.
          const m = drift[k] * 0.6 + patch[k] * 0.4;
          const sm = Math.max(0, Math.min(1, (m - 0.28) / 0.5));
          const nearEdge = Math.max(0, 1 - d / 0.24);
          t = 0.04 + 0.3 * sm * sm * (3 - 2 * sm) + 0.32 * nearEdge * nearEdge * (0.6 + 0.8 * edge[k]);
        } else {
          const o = -d;
          const reach = PAD_SQ * (0.55 + 0.45 * edge[k]);
          t = o < 0.05 ? 0.95 : Math.max(0, 1 - Math.pow((o - 0.05) / Math.max(0.02, reach - 0.05), 1.4)) * 0.95;
          t *= 0.8 + 0.4 * patch[k];
        }
        this.target[k] = t;
        this.h[k] = t;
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
      this.grain.reverse();
      this.dirty = true;
    }
    for (const tr of this.tracks.values()) tr.moving = false;
    this.tracks.clear();
  }

  /** World point -> field cell coordinates (fractional). */
  private toCell(x: number, y: number): { u: number; v: number } {
    const L = this.stage.layout;
    const cell = L.sq / this.cps;
    return { u: (x - (L.boardX - this.pad * cell)) / cell, v: (y - (L.boardY - this.pad * cell)) / cell };
  }

  /** Removes the snow in a disc and piles it around (a plow when `dir` is given, a blast otherwise). */
  private carve(x: number, y: number, rSq: number, dir: { x: number; y: number } | null, ridge = 1): number {
    const { u, v } = this.toCell(x, y);
    const N = this.N;
    const r = rSq * this.cps;
    const outer = r * 1.75;
    const i0 = Math.max(0, Math.floor(u - outer));
    const i1 = Math.min(N - 1, Math.ceil(u + outer));
    const j0 = Math.max(0, Math.floor(v - outer));
    const j1 = Math.min(N - 1, Math.ceil(v + outer));
    if (i0 > i1 || j0 > j1) return 0;
    let removed = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i + 0.5 - u, j + 0.5 - v);
        if (d >= r) continue;
        const k = j * N + i;
        // Softer toward the rim of the disc.
        const keep = FLOOR + (this.h[k] - FLOOR) * Math.max(0, (d / r - 0.75) / 0.25);
        if (this.h[k] > keep) {
          removed += this.h[k] - keep;
          this.h[k] = keep;
        }
      }
    }
    if (removed <= 0.0001 || ridge <= 0) {
      if (removed > 0) this.dirty = true;
      return removed;
    }
    // Pile it into a ring; a plow throws it to the sides and a little ahead.
    let wsum = 0;
    const ws: [number, number][] = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const ox = i + 0.5 - u;
        const oy = j + 0.5 - v;
        const d = Math.hypot(ox, oy);
        if (d < r || d > outer) continue;
        let w = 1 - Math.abs(d - r * 1.3) / (r * 0.45);
        if (w <= 0) continue;
        if (dir) {
          const along = (ox * dir.x + oy * dir.y) / d;
          // Mostly sideways, some ahead, none behind (the furrow stays open).
          if (along < -0.25) continue;
          w *= 0.55 + 0.45 * (1 - Math.abs(along));
        }
        ws.push([j * N + i, w]);
        wsum += w;
      }
    }
    if (wsum > 0) {
      const amt = removed * ridge;
      for (const [k, w] of ws) this.h[k] = Math.min(RIDGE_MAX, this.h[k] + (amt * w) / wsum);
    }
    this.dirty = true;
    return removed;
  }

  /** A flake settled on the board at a screen point. */
  deposit(screenX: number, screenY: number): void {
    const p = this.stage.screenToWorld(screenX, screenY);
    const { u, v } = this.toCell(p.x, p.y);
    const N = this.N;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) return;
    const add = 0.05;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const k = (j + dj) * N + i + di;
        if (this.h[k] < this.target[k] * 1.1) this.h[k] += add * (di === 0 && dj === 0 ? 1 : 0.4);
      }
    this.dirty = true;
  }

  /** Clears snow around a world point (an impact): blown out into a ring, with a burst of powder. */
  blast(x: number, y: number, rSq: number, puff = true): void {
    const removed = this.carve(x, y, rSq, null, 0.9);
    if (puff && removed > 0.02) this.powder(x, y, Math.min(1.6, 0.4 + removed / (this.cps * this.cps * 0.06)));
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
      colors: [0xffffff, 0xeef4ff, 0xdde8fa],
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
      if (!tr) {
        tr = { x, y, lift: v.lift, cap: 1, capSprite: null, capKey: '', spray: 0, moving: false };
        this.tracks.set(v, tr);
        // Standing on fresh snow: melt the spot under it right away.
        if (v.lift < 0.2 && v.visible) this.carve(x, y, 0.24, null, 0);
      }
      const dist = Math.hypot(x - tr.x, y - tr.y);
      const onBoard = x > L.boardX - L.sq * 0.2 && x < L.boardX + L.boardSize + L.sq * 0.2 && y > L.boardY - L.sq * 0.2 && y < L.boardY + L.boardSize + L.sq * 0.2;
      const grounded = v.lift < 0.28 && v.visible && v.alpha > 0.3 && Math.abs(v.scale.x - 1) < 0.35;
      if (dist > 0.5 && onBoard && grounded && dist < L.sq * 3) {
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
      this.syncCap(v, tr);
    }
    // Pieces gone from the board (captured, rebuilt, borrowed by a cutaway):
    // forget them and take their caps off.
    for (const [v, tr] of this.tracks) {
      if (seen.has(v)) continue;
      this.dropCap(tr);
      this.tracks.delete(v);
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

  /** A standing piece keeps the snow under it thin (no ridge: it melts). */
  private keepBare(x: number, y: number): void {
    const { u, v } = this.toCell(x, y);
    const N = this.N;
    const r = 0.22 * this.cps;
    const i0 = Math.max(0, Math.floor(u - r));
    const i1 = Math.min(N - 1, Math.ceil(u + r));
    const j0 = Math.max(0, Math.floor(v - r));
    const j1 = Math.min(N - 1, Math.ceil(v + r));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i + 0.5 - u, j + 0.5 - v) / r;
        if (d >= 1) continue;
        const k = j * N + i;
        const cap = FLOOR + this.target[k] * 0.35 * d * d;
        if (this.h[k] > cap) {
          this.h[k] = cap + (this.h[k] - cap) * 0.9;
          this.dirty = true;
        }
      }
  }

  /** Snow falls back in: furrows fill slowly, ridges settle. */
  private relax(dtMs: number): void {
    const up = dtMs / 52000;
    const down = dtMs / 70000;
    const h = this.h;
    const t = this.target;
    let moved = false;
    for (let k = 0; k < h.length; k++) {
      const d = t[k] - h[k];
      if (d > 0.002) {
        h[k] += Math.min(d, (0.02 + d) * up * 3);
        moved = true;
      } else if (d < -0.002) {
        h[k] += d * down * 2;
        moved = true;
      }
    }
    if (moved) this.dirty = true;
  }

  /** Paints the field into the texture: lit relief, soft alpha, powder grain. */
  private render(): void {
    const img = this.img;
    if (!img) return;
    const N = this.N;
    const h = this.h;
    const d = img.data;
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
        const shade = 0.86 + 0.2 * lit;
        let a = 1 - Math.exp(-hv * 2.7);
        if (this.inside[k]) a *= 0.74;
        a *= 0.8 + 0.4 * this.grain[k];
        const o = k * 4;
        d[o] = Math.min(255, 236 * shade - (lit < 0 ? -lit * 30 : 0));
        d[o + 1] = Math.min(255, 243 * shade - (lit < 0 ? -lit * 16 : 0));
        d[o + 2] = Math.min(255, 255 * Math.min(1.04, shade + 0.06));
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
