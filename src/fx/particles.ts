import { Container, Particle, ParticleContainer, Sprite, Texture, Rectangle } from 'pixi.js';
import { particleAtlas, type ParticleShape } from '../render/textures.ts';
import { rand } from './tween.ts';

interface PState {
  p: Particle;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  drag: number;
  life: number;
  age: number;
  s0: number;
  s1: number;
  a0: number;
  a1: number;
  vr: number;
  /** Align rotation with velocity (sparks/streaks). */
  align: boolean;
  /** Fraction of life used to fade in. */
  fadeIn: number;
  baseScaleX: number;
  stretch: number;
  wobble: number;
  wobblePhase: number;
}

export interface EmitOpts {
  shape: ParticleShape;
  x: number;
  y: number;
  count: number;
  /** Spawn radius. */
  spread?: number;
  speed?: [number, number];
  /** Emission direction (rad) and cone width (rad). Default: all directions. */
  angle?: number;
  cone?: number;
  life?: [number, number];
  size?: [number, number];
  endSize?: number;
  colors?: number[];
  gravity?: number;
  drag?: number;
  alpha?: number;
  endAlpha?: number;
  spin?: number;
  align?: boolean;
  fadeIn?: number;
  stretch?: number;
  wobble?: number;
  additive?: boolean;
  ax?: number;
  /** Spawn along a line to this point instead of around (x, y). */
  toX?: number;
  toY?: number;
}

/**
 * Particle system with an additive and a normal layer. Simulated on the fx
 * clock (so it slows down in slow motion).
 */
export class Particles {
  add: ParticleContainer;
  norm: ParticleContainer;
  private live: { c: ParticleContainer; s: PState }[] = [];
  max = 1600;
  /** Global multiplier on counts (intensity + quality). */
  density = 1;
  /** Size multiplier (relative to square size). */
  unit = 1;

  constructor(parent: Container) {
    const atlas = particleAtlas();
    const props = { position: true, rotation: true, vertex: true, color: true, uvs: true };
    this.norm = new ParticleContainer({ texture: atlas.source, dynamicProperties: props });
    this.add = new ParticleContainer({ texture: atlas.source, dynamicProperties: props });
    this.add.blendMode = 'add';
    parent.addChild(this.norm, this.add);
  }

  get count(): number {
    return this.live.length;
  }

  emit(o: EmitOpts): void {
    const frames = particleAtlas().frames;
    const n = Math.round(o.count * this.density);
    const c = o.additive === false ? this.norm : this.add;
    for (let i = 0; i < n; i++) {
      if (this.live.length >= this.max) break;
      const tex = frames[o.shape];
      const ang = o.angle !== undefined ? o.angle + (Math.random() - 0.5) * (o.cone ?? Math.PI * 2) : Math.random() * Math.PI * 2;
      const sp = rand(...(o.speed ?? [80, 320])) * this.unit;
      let x = o.x;
      let y = o.y;
      if (o.toX !== undefined && o.toY !== undefined) {
        const t = Math.random();
        x = o.x + (o.toX - o.x) * t;
        y = o.y + (o.toY - o.y) * t;
      }
      const spr = (o.spread ?? 0) * this.unit;
      if (spr) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * spr;
        x += Math.cos(a) * r;
        y += Math.sin(a) * r;
      }
      const size = rand(...(o.size ?? [0.25, 0.6])) * this.unit;
      const colors = o.colors ?? [0xffffff];
      const p = new Particle({
        texture: tex,
        x,
        y,
        anchorX: 0.5,
        anchorY: 0.5,
        scaleX: size,
        scaleY: size,
        rotation: o.align ? ang : Math.random() * Math.PI * 2,
        tint: colors[Math.floor(Math.random() * colors.length)],
        alpha: o.fadeIn ? 0 : o.alpha ?? 1,
      });
      c.addParticle(p);
      this.live.push({
        c,
        s: {
          p,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          ax: o.ax ?? 0,
          ay: (o.gravity ?? 0) * this.unit,
          drag: o.drag ?? 1.5,
          life: rand(...(o.life ?? [400, 900])),
          age: 0,
          s0: size,
          s1: size * (o.endSize ?? 0.2),
          a0: o.alpha ?? 1,
          a1: o.endAlpha ?? 0,
          vr: (o.spin ?? 0) * (Math.random() - 0.5) * 2,
          align: !!o.align,
          fadeIn: o.fadeIn ?? 0,
          baseScaleX: size,
          stretch: o.stretch ?? 0,
          wobble: (o.wobble ?? 0) * this.unit,
          wobblePhase: Math.random() * 10,
        },
      });
    }
  }

  update(dtMs: number): void {
    if (!this.live.length) return;
    const dt = dtMs / 1000;
    let w = 0;
    let removed = false;
    for (let i = 0; i < this.live.length; i++) {
      const e = this.live[i];
      const s = e.s;
      s.age += dtMs;
      if (s.age >= s.life) {
        e.c.removeParticle(s.p);
        removed = true;
        continue;
      }
      const k = s.age / s.life;
      const dragK = Math.exp(-s.drag * dt);
      s.vx = (s.vx + s.ax * dt) * dragK;
      s.vy = (s.vy + s.ay * dt) * dragK;
      const p = s.p;
      p.x += s.vx * dt + (s.wobble ? Math.sin(s.age / 160 + s.wobblePhase) * s.wobble * dt : 0);
      p.y += s.vy * dt;
      const sc = s.s0 + (s.s1 - s.s0) * k;
      if (s.align) {
        p.rotation = Math.atan2(s.vy, s.vx);
        const v = Math.hypot(s.vx, s.vy);
        p.scaleX = sc * (1 + s.stretch * Math.min(3, v / (400 * this.unit)));
        p.scaleY = sc * 0.6;
      } else {
        p.rotation += s.vr * dt;
        p.scaleX = p.scaleY = sc;
      }
      let a = s.a0 + (s.a1 - s.a0) * k;
      if (s.fadeIn > 0 && k < s.fadeIn) a *= k / s.fadeIn;
      p.alpha = Math.max(0, Math.min(1, a));
      this.live[w++] = e;
    }
    this.live.length = w;
    if (removed) {
      this.add.update();
      this.norm.update();
    }
  }

  clear(): void {
    for (const e of this.live) e.c.removeParticle(e.s.p);
    this.live.length = 0;
    this.add.update();
    this.norm.update();
  }
}

interface Fragment {
  s: Sprite;
  vx: number;
  vy: number;
  vr: number;
  life: number;
  age: number;
  g: number;
}

/** Breaks a piece texture into chunks that fly apart (regular sprites). */
export class Shards {
  private layer: Container;
  private frags: Fragment[] = [];

  constructor(parent: Container) {
    this.layer = new Container();
    parent.addChild(this.layer);
  }

  shatter(
    tex: Texture,
    x: number,
    y: number,
    size: number,
    opts: { grid?: number; power?: number; dirX?: number; dirY?: number; gravity?: number; life?: number; tint?: number } = {},
  ): void {
    const grid = opts.grid ?? 5;
    const src = tex.source;
    const fw = tex.frame.width / grid;
    const fh = tex.frame.height / grid;
    const cell = size / grid;
    const power = opts.power ?? 1;
    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        const jx = (Math.random() - 0.5) * fw * 0.3;
        const jy = (Math.random() - 0.5) * fh * 0.3;
        const fx0 = Math.max(0, tex.frame.x + gx * fw + jx);
        const fy0 = Math.max(0, tex.frame.y + gy * fh + jy);
        const frame = new Rectangle(fx0, fy0, Math.min(fw, src.width - fx0), Math.min(fh, src.height - fy0));
        const t = new Texture({ source: src, frame });
        const s = new Sprite(t);
        s.anchor.set(0.5);
        s.width = cell;
        s.height = cell;
        const lx = (gx + 0.5) * cell - size / 2;
        const ly = (gy + 0.5) * cell - size / 2;
        s.position.set(x + lx, y + ly);
        if (opts.tint !== undefined) s.tint = opts.tint;
        this.layer.addChild(s);
        const ang = Math.atan2(ly, lx) + (Math.random() - 0.5) * 0.8;
        const sp = (200 + Math.random() * 600) * power * (size / 80);
        this.frags.push({
          s,
          vx: Math.cos(ang) * sp + (opts.dirX ?? 0) * sp * 0.8,
          vy: Math.sin(ang) * sp + (opts.dirY ?? 0) * sp * 0.8 - 150 * power * (size / 80),
          vr: (Math.random() - 0.5) * 14,
          life: (opts.life ?? 900) * (0.7 + Math.random() * 0.6),
          age: 0,
          g: (opts.gravity ?? 1400) * (size / 80),
        });
      }
    }
  }

  update(dtMs: number): void {
    if (!this.frags.length) return;
    const dt = dtMs / 1000;
    this.frags = this.frags.filter((f) => {
      f.age += dtMs;
      if (f.age >= f.life) {
        f.s.texture.destroy(false);
        f.s.destroy();
        return false;
      }
      f.vy += f.g * dt;
      f.vx *= Math.exp(-0.8 * dt);
      f.s.x += f.vx * dt;
      f.s.y += f.vy * dt;
      f.s.rotation += f.vr * dt;
      const k = f.age / f.life;
      f.s.alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      return true;
    });
  }

  clear(): void {
    for (const f of this.frags) {
      f.s.texture.destroy(false);
      f.s.destroy();
    }
    this.frags = [];
  }
}
