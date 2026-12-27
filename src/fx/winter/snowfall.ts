/**
 * Falling snow in depth. Every flake has a depth (0 far .. 1 near): far
 * flakes fall slowly behind the board (they are drawn under it), the middle
 * band falls in front of it and can settle onto the board, and a few large
 * flakes drift right past the lens, out of focus. When the camera punches
 * in, pans or shakes, each flake moves by its own parallax (near ones more
 * than the board, far ones less), so the snow reads as a volume around the
 * board rather than a flat overlay. Impacts push the flakes away.
 */
import { Container, Particle, ParticleContainer } from 'pixi.js';
import type { Stage } from '../../render/stage.ts';
import { flakeAtlas, type FlakeShape } from './art.ts';

type Layer = 'far' | 'mid' | 'near';

interface Flake {
  p: Particle;
  layer: Layer;
  x: number;
  y: number;
  /** Nearness: 0 far .. 1 at the lens. */
  z: number;
  /** Base fall speed (px/s at unit 1) and size (atlas scale). */
  fall: number;
  size: number;
  alpha: number;
  /** Impulse velocity from blasts (decays). */
  ix: number;
  iy: number;
  phase: number;
  swayF: number;
  spin: number;
  /** Screen y where it settles on the board (mid flakes only), or -1. */
  landY: number;
  /** Time left melting into the board after it landed (ms), 0 while falling. */
  settle: number;
}

/** The board plane's depth on the flakes' scale (parallax is relative to it). */
const BOARD_Z = 0.55;

export interface SnowfallOpts {
  /** Called when a flake settles on the board (screen coordinates). */
  onLand?: (x: number, y: number) => void;
  /** Flakes may settle only while this is true (not while the board is tilted in 3D). */
  canLand?: () => boolean;
}

export class Snowfall {
  private stage: Stage;
  back: ParticleContainer;
  front: ParticleContainer;
  private flakes: Flake[] = [];
  private t = 0;
  private wind = 0;
  private windTarget = 0;
  private gustT = 0;
  private prevCam: { x: number; y: number; s: number } | null = null;
  private opts: SnowfallOpts;
  /** Counts per layer at quality 0..2. */
  private quality: 0 | 1 | 2 = 2;
  /** 0..1 overall amount (scales the counts). */
  amount = 1;
  /** Calm, slow motion for photosensitive players. */
  gentle = false;
  enabled = true;

  constructor(stage: Stage, opts: SnowfallOpts = {}) {
    this.stage = stage;
    this.opts = opts;
    const atlas = flakeAtlas();
    const props = { position: true, rotation: true, vertex: true, color: true, uvs: true };
    this.back = new ParticleContainer({ texture: atlas.source, dynamicProperties: props });
    this.front = new ParticleContainer({ texture: atlas.source, dynamicProperties: props });
    this.back.label = 'snow-back';
    this.front.label = 'snow-front';
  }

  /** Puts the two layers in place: far snow behind the board, the rest above the cinematics. */
  attach(behind: Container, inFront: Container): void {
    behind.addChild(this.back);
    inFront.addChildAt(this.front, 0);
    this.rebuild();
  }

  detach(): void {
    this.back.removeFromParent();
    this.front.removeFromParent();
    this.clear();
  }

  destroy(): void {
    this.detach();
    this.back.destroy();
    this.front.destroy();
  }

  setQuality(q: 0 | 1 | 2): void {
    if (q === this.quality && this.flakes.length) return;
    this.quality = q;
    this.rebuild();
  }

  setAmount(a: number): void {
    const v = Math.max(0, Math.min(1, a));
    if (Math.abs(v - this.amount) < 0.01 && this.flakes.length) return;
    this.amount = v;
    this.rebuild();
  }

  private clear(): void {
    for (const f of this.flakes) (f.layer === 'far' ? this.back : this.front).removeParticle(f.p);
    this.flakes = [];
    this.back.update();
    this.front.update();
  }

  /** How many flakes of each layer for the quality and the screen size. */
  private counts(): Record<Layer, number> {
    const L = this.stage.layout;
    const area = L ? Math.max(0.45, Math.min(1.35, (L.w * L.h) / (1920 * 1080))) : 1;
    const base: Record<0 | 1 | 2, Record<Layer, number>> = {
      0: { far: 40, mid: 34, near: 0 },
      1: { far: 90, mid: 70, near: 7 },
      2: { far: 170, mid: 125, near: 13 },
    };
    const b = base[this.quality];
    const k = area * this.amount;
    return { far: Math.round(b.far * k), mid: Math.round(b.mid * k), near: Math.round(b.near * Math.min(1, k)) };
  }

  rebuild(): void {
    this.clear();
    if (!this.stage.layout || this.amount <= 0) return;
    const c = this.counts();
    for (const layer of ['far', 'mid', 'near'] as Layer[]) for (let i = 0; i < c[layer]; i++) this.spawn(layer, true);
    this.back.update();
    this.front.update();
  }

  /**
   * The view turned around on the physical screen: every flake stays where the
   * player saw it, and its fall bends over to the new "down" instead of
   * starting again somewhere else.
   */
  turn(): void {
    const L = this.stage.layout;
    const unit = Math.min(L.w, L.h) / 900;
    for (const f of this.flakes) {
      f.x = L.w - f.x;
      f.y = L.h - f.y;
      // Twice the regular speed the other way: it still moves as it did, and this push fades.
      f.ix = -f.ix - 2 * this.wind * (0.35 + 0.65 * f.z) * unit;
      f.iy = -f.iy - 2 * f.fall * unit * (this.gentle ? 0.75 : 1);
      f.p.x = f.x;
      f.p.y = f.y;
      f.p.rotation += Math.PI;
      this.assignLanding(f);
      if (f.y >= f.landY) f.landY = -1;
    }
    this.prevCam = null;
  }

  private spawn(layer: Layer, anywhere: boolean): void {
    const L = this.stage.layout;
    const frames = flakeAtlas().frames;
    const z = layer === 'far' ? 0.12 + Math.random() * 0.3 : layer === 'mid' ? 0.46 + Math.random() * 0.36 : 0.9 + Math.random() * 0.1;
    let shape: FlakeShape = 'dot';
    if (layer === 'near') shape = 'bokeh';
    else if (layer === 'mid' && this.quality >= 1 && z > 0.6 && Math.random() < 0.55) shape = 'crystal';
    const unit = Math.min(L.w, L.h) / 900;
    const size =
      layer === 'far' ? (0.05 + Math.random() * 0.06) * unit : layer === 'mid' ? (shape === 'crystal' ? 0.13 + Math.random() * 0.12 : 0.13 + Math.random() * 0.13) * unit * (0.6 + z) : (0.55 + Math.random() * 0.7) * unit;
    const alpha = layer === 'far' ? 0.32 + Math.random() * 0.3 : layer === 'mid' ? 0.6 + Math.random() * 0.35 : 0.1 + Math.random() * 0.12;
    const p = new Particle({
      texture: frames[shape],
      x: 0,
      y: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: size,
      scaleY: size,
      rotation: Math.random() * Math.PI * 2,
      tint: layer === 'far' ? 0xb9cbe9 : layer === 'mid' ? 0xf2f7ff : 0xe8f0ff,
      alpha: 0,
    });
    const f: Flake = {
      p,
      layer,
      x: Math.random() * L.w,
      y: anywhere ? Math.random() * L.h : -Math.random() * L.h * 0.15 - 20,
      z,
      fall: 14 + 78 * z * z + Math.random() * 10,
      size,
      alpha,
      ix: 0,
      iy: 0,
      phase: Math.random() * Math.PI * 2,
      swayF: 0.4 + Math.random() * 0.9,
      spin: (Math.random() - 0.5) * (shape === 'crystal' ? 1.6 : 0.4),
      landY: -1,
      settle: 0,
    };
    this.assignLanding(f);
    (layer === 'far' ? this.back : this.front).addParticle(p);
    this.flakes.push(f);
  }

  /** Some flakes of the board's depth band are bound for the board. */
  private assignLanding(f: Flake): void {
    f.landY = -1;
    if (f.layer !== 'mid' || f.z > 0.68 || Math.random() > 0.5) return;
    const L = this.stage.layout;
    f.landY = L.boardY + Math.random() * L.boardSize;
  }

  private recycle(f: Flake, top: boolean): void {
    const L = this.stage.layout;
    f.settle = 0;
    f.ix = f.iy = 0;
    f.x = Math.random() * (L.w + 80) - 40;
    f.y = top ? -10 - Math.random() * 40 : L.h + 10;
    f.p.scaleX = f.p.scaleY = f.size;
    this.assignLanding(f);
  }

  /** Pushes flakes away from a screen point (an impact, a shockwave). */
  impulse(x: number, y: number, radius: number, strength: number): void {
    if (!this.enabled) return;
    for (const f of this.flakes) {
      if (f.settle > 0) continue;
      const dx = f.x - x;
      const dy = f.y - y;
      const d = Math.hypot(dx, dy);
      if (d > radius || d < 0.001) continue;
      const k = (1 - d / radius) * strength * (0.4 + f.z);
      f.ix += (dx / d) * k;
      f.iy += (dy / d) * k - k * 0.15;
    }
    this.gust(strength / 900);
  }

  /** A sudden sideways gust (camera whips, big moments). */
  gust(amount: number): void {
    this.windTarget += (Math.random() < 0.5 ? -1 : 1) * Math.min(1.5, amount) * 60;
  }

  update(dtMs: number): void {
    if (!this.enabled || !this.flakes.length) return;
    const L = this.stage.layout;
    const dt = Math.min(0.05, dtMs / 1000);
    this.t += dt;
    const unit = Math.min(L.w, L.h) / 900;
    // Wind: a slow wander with occasional gusts that relax back.
    this.gustT -= dt;
    if (this.gustT <= 0) {
      this.gustT = 4 + Math.random() * 7;
      this.windTarget = (Math.random() - 0.4) * (this.gentle ? 18 : 34);
    }
    this.wind += (this.windTarget - this.wind) * Math.min(1, dt * 0.6);
    // Camera parallax: how the board moved on screen since the last frame.
    const w = this.stage.world;
    const bc = this.stage.boardCenter();
    const cam = w.toGlobal(bc);
    const s = w.scale.x;
    let dx = 0;
    let dy = 0;
    let ratio = 1;
    if (this.prevCam) {
      dx = cam.x - this.prevCam.x;
      dy = cam.y - this.prevCam.y;
      ratio = s / this.prevCam.s;
      // A relayout or a cut snaps the camera: no parallax for that jump.
      if (Math.abs(dx) > L.w * 0.25 || Math.abs(dy) > L.h * 0.25 || Math.abs(ratio - 1) > 0.25) {
        dx = dy = 0;
        ratio = 1;
      }
    }
    this.prevCam = { x: cam.x, y: cam.y, s };
    const cx = L.w / 2;
    const cy = L.h / 2;
    // Board rectangle on screen right now (flakes over it are dimmed a little).
    const b0 = w.toGlobal({ x: L.boardX, y: L.boardY });
    const b1 = w.toGlobal({ x: L.boardX + L.boardSize, y: L.boardY + L.boardSize });
    const bx0 = Math.min(b0.x, b1.x);
    const bx1 = Math.max(b0.x, b1.x);
    const by0 = Math.min(b0.y, b1.y);
    const by1 = Math.max(b0.y, b1.y);
    const canLand = this.opts.canLand?.() ?? true;
    const decay = Math.exp(-2.4 * dt);
    for (const f of this.flakes) {
      const p = f.p;
      if (f.settle > 0) {
        // Melting into the board: flatten and fade.
        f.settle -= dtMs;
        const k = Math.max(0, f.settle / 1100);
        p.alpha = f.alpha * k * 0.9;
        p.scaleY = f.size * (0.45 + 0.55 * k);
        p.scaleX = f.size * (1.15 - 0.15 * k);
        if (f.settle <= 0) this.recycle(f, true);
        continue;
      }
      const par = f.z / BOARD_Z;
      if (dx || dy) {
        f.x += dx * par;
        f.y += dy * par;
      }
      if (ratio !== 1) {
        const r = Math.pow(ratio, par);
        f.x = cx + (f.x - cx) * r;
        f.y = cy + (f.y - cy) * r;
      }
      f.ix *= decay;
      f.iy *= decay;
      const sway = Math.sin(this.t * f.swayF + f.phase) * (8 + 22 * f.z) * unit;
      const vx = this.wind * (0.35 + 0.65 * f.z) * unit + sway + f.ix;
      const vy = f.fall * unit * (this.gentle ? 0.75 : 1) + f.iy;
      f.x += vx * dt;
      f.y += vy * dt;
      p.rotation += f.spin * dt;
      // Landing on the board (mid flakes bound for it).
      if (f.landY >= 0 && f.y >= f.landY) {
        if (canLand && f.x >= bx0 && f.x <= bx1 && f.y >= by0 && f.y <= by1) {
          f.settle = 1100;
          this.opts.onLand?.(f.x, f.y);
        } else f.landY = -1;
      }
      // Off screen: around again.
      if (f.y > L.h + 40) this.recycle(f, true);
      else if (f.y < -L.h * 0.3) this.recycle(f, false);
      if (f.x < -60) f.x += L.w + 120;
      else if (f.x > L.w + 60) f.x -= L.w + 120;
      p.x = f.x;
      p.y = f.y;
      // Fade in from the top edge; dim the near layers a little over the board.
      let a = f.alpha * Math.min(1, (f.y + 40) / 120);
      if (f.layer !== 'far' && f.x > bx0 && f.x < bx1 && f.y > by0 && f.y < by1) a *= f.layer === 'near' ? 0.55 : 0.85;
      // Near flakes twinkle softly as they turn.
      if (f.layer === 'mid' && !this.gentle) a *= 0.85 + 0.15 * Math.sin(this.t * 3 + f.phase * 3);
      p.alpha = Math.max(0, Math.min(1, a));
    }
  }
}
