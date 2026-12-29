/**
 * A flower for the 3D stage: whorls of thin petals that curl open around a
 * glowing heart, and that can let go of their petals one by one.
 */
import { add, axisAngle, fromAxes, lin, norm, qmul, quat, rotate, scale, slerp, type Quat, type Vec3 } from './math.ts';
import type { Body } from './model.ts';
import type { Actor, Scene } from './scene.ts';

export interface FlowerColors {
  petal: string;
  deep: string;
  rim: string;
}

export const ROSE: FlowerColors = { petal: '#ff2f86', deep: '#5a0128', rim: '#ffd9ea' };
export const PALE: FlowerColors = { petal: '#f3e6ff', deep: '#6b3a9a', rim: '#ffffff' };
export const BLOOD: FlowerColors = { petal: '#e0122c', deep: '#3a0008', rim: '#ff9a8a' };

/** One petal, its foot at the bottom of the picture: deep at the foot, pale at the rim, veins that fan out. */
export function petalArt(c: FlowerColors): HTMLCanvasElement {
  const n = 512;
  const el = document.createElement('canvas');
  el.width = el.height = n;
  const g = el.getContext('2d')!;
  const body = g.createLinearGradient(0, n, 0, 0);
  body.addColorStop(0, c.deep);
  body.addColorStop(0.3, c.deep);
  body.addColorStop(0.66, c.petal);
  body.addColorStop(0.94, c.petal);
  body.addColorStop(1, c.rim);
  g.fillStyle = body;
  g.fillRect(0, 0, n, n);
  // Veins: fine lines from the foot, spreading over the blade.
  for (let i = -22; i <= 22; i++) {
    const a = i / 22;
    g.strokeStyle = i % 3 ? 'rgba(255,255,255,.07)' : 'rgba(40,0,20,.2)';
    g.lineWidth = i % 3 ? 2 : 2.6;
    g.beginPath();
    g.moveTo(n / 2 + a * 8, n);
    g.bezierCurveTo(n / 2 + a * 60, n * 0.7, n / 2 + a * 190, n * 0.45, n / 2 + a * 175, 0);
    g.stroke();
  }
  const side = g.createLinearGradient(n * 0.14, 0, n * 0.86, 0);
  side.addColorStop(0, 'rgba(255,235,245,.5)');
  side.addColorStop(0.16, 'rgba(255,235,245,0)');
  side.addColorStop(0.5, 'rgba(30,0,20,.24)');
  side.addColorStop(0.84, 'rgba(255,235,245,0)');
  side.addColorStop(1, 'rgba(255,235,245,.5)');
  g.fillStyle = side;
  g.fillRect(0, 0, n, n);
  return el;
}

interface Petal {
  actor: Actor;
  angle: number;
  len: number;
  /** Angle to the axis in the bud and in full bloom. */
  bud: number;
  full: number;
  delay: number;
  lean: number;
  loose: { p: Vec3; v: Vec3; axis: Vec3; w: number; q: Quat; age: number } | null;
}

const WHORLS = [
  { n: 8, len: 1, bud: 0.16, full: 1.5, delay: 0 },
  { n: 7, len: 0.84, bud: 0.12, full: 1.14, delay: 0.1 },
  { n: 6, len: 0.64, bud: 0.09, full: 0.8, delay: 0.2 },
  { n: 4, len: 0.44, bud: 0.06, full: 0.46, delay: 0.3 },
];

const unit = (x: number) => Math.max(0, Math.min(1, x));

export class Flower {
  at: Vec3 = [0, 0, 0];
  /** Its axis is this turn's z. */
  turn: Quat = quat();
  /** Length of its longest petals. */
  size = 1;
  readonly petals: Petal[] = [];

  constructor(scene: Scene, leaf: Body, o: { size?: number; sparse?: boolean } = {}) {
    this.size = o.size ?? 1;
    WHORLS.forEach((w, r) => {
      const n = o.sparse ? Math.ceil(w.n * 0.65) : w.n;
      for (let i = 0; i < n; i++) {
        const actor = scene.add(leaf, { size: this.size * w.len, thick: 0.012 });
        actor.sheer = 0.75;
        actor.rough = 0.62;
        actor.bump = 0;
        actor.side = 1;
        actor.back = 0.85;
        this.petals.push({ actor, angle: ((i + (r % 2) * 0.5 + r * 0.17) / n) * Math.PI * 2, len: w.len, bud: w.bud, full: w.full, delay: w.delay + (i % 3) * 0.03, lean: 0.2 + 0.08 * Math.sin(i * 7.7 + r), loose: null });
      }
    });
    this.open(0);
  }

  /** 0 = a bud, 1 = in full bloom. `breath` moves the petals a little. */
  open(k: number, breath = 0): void {
    this.petals.forEach((p, i) => {
      if (p.loose) return;
      const t = unit((k * 1.36 - p.delay) / 1);
      const e = t * t * (3 - 2 * t);
      const tilt = p.bud + (p.full - p.bud) * e + breath * 0.03 * Math.sin(i * 2.1);
      const radial: Vec3 = [Math.cos(p.angle), Math.sin(p.angle), 0];
      const side: Vec3 = [-Math.sin(p.angle), Math.cos(p.angle), 0];
      const along = add(scale(radial, Math.sin(tilt)), [0, 0, Math.cos(tilt)]);
      const face = add(scale(radial, -Math.cos(tilt)), [0, 0, Math.sin(tilt)]);
      // x = y cross z
      const x: Vec3 = scale(side, -1);
      const q = qmul(axisAngle(along, p.lean), fromAxes(x, along, face));
      const len = this.size * p.len * (0.5 + 0.5 * Math.min(1, t * 1.6 + 0.35));
      p.actor.size = len;
      p.actor.turn = qmul(this.turn, q);
      p.actor.at = add(this.at, rotate(this.turn, add(scale(radial, 0.035 * this.size), scale(along, len * 0.5))));
      p.actor.bend = [0.34 - 0.62 * e, 0.95 - 0.35 * e];
    });
  }

  /** Lets go of petals (all of them, or the `share` that hangs loosest). */
  drop(share = 1, push: Vec3 = [0, 0, 0], power = 1): void {
    this.petals.forEach((p, i) => {
      if (p.loose || (i * 0.618) % 1 > share) return;
      const out = rotate(p.actor.turn, [0, 1, 0]);
      const r = () => Math.random() - 0.5;
      p.loose = { p: p.actor.at, v: add(add(scale(out, power * (0.5 + Math.random() * 0.9)), scale([r(), r(), r()], power * 0.5)), push), axis: norm([r(), r(), r()]), w: 1.2 + Math.random() * 3, q: p.actor.turn, age: 0 };
    });
  }

  /** Loose petals fall like leaves: slowly, swaying from side to side. */
  update(dt: number, wind: Vec3 = [0, 0, 0], gravity = 0.45): void {
    for (const p of this.petals) {
      const l = p.loose;
      if (!l) continue;
      l.age += dt;
      const drag = Math.exp(-1.5 * dt);
      l.v = scale(add(l.v, scale(add(wind, [0, -gravity, 0]), dt)), drag);
      const sway = Math.sin(l.age * 3.1 + p.angle * 3) * 0.32 * dt;
      l.p = add(l.p, add(scale(l.v, dt), [sway, 0, sway * 0.5]));
      l.q = qmul(axisAngle(l.axis, l.w * dt), l.q);
      p.actor.at = l.p;
      p.actor.turn = l.q;
      p.actor.bend = [p.actor.bend[0] + (0.24 - p.actor.bend[0]) * Math.min(1, dt * 3), p.actor.bend[1]];
    }
  }

  /** Loose petals look large on their own: brings them to a share of their size in the flower. */
  shrink(k: number): void {
    for (const p of this.petals) if (p.loose) p.actor.size = this.size * p.len * k;
  }

  /** Every petal's place, for moving them by hand. */
  steer(fn: (p: Petal, i: number) => { at: Vec3; k: number } | null): void {
    this.petals.forEach((p, i) => {
      const o = fn(p, i);
      if (!o || !p.loose) return;
      p.actor.at = [0, 1, 2].map((c) => p.actor.at[c] + (o.at[c] - p.actor.at[c]) * o.k) as Vec3;
      p.loose.p = p.actor.at;
    });
  }

  set visible(on: boolean) {
    for (const p of this.petals) p.actor.visible = on;
  }

  /** Light from inside: the petals nearest to the heart glow. */
  ember(color: number, power: number): void {
    const c = lin(color, power);
    for (const p of this.petals) p.actor.glow = scale(c, Math.pow(1 - p.len, 1.4) + 0.05);
  }
}

export { slerp };
