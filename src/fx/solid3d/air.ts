/**
 * What fills the air of a 3D scene: sparks, embers, dust, smoke, petals, and
 * ribbons of light (lightning, beams, the trail of a blade).
 */
import { add, cross, lin, mix3, norm, scale, sub, type Vec3 } from './math.ts';

export const DUST = 0;
export const STREAK = 1;
export const SMOKE = 2;
export const GLINT = 3;
export const PETAL = 4;
export const SPLINTER = 5;
export const GLOW = 6;

/** at 3, velocity or turn 3, size, kind, color 3, opacity. */
export const MOTE_LAYOUT = [3, 3, 2, 4] as const;
export const MOTE_FLOATS = 12;

interface Mote {
  p: Vec3;
  v: Vec3;
  size: number;
  grow: number;
  kind: number;
  color: Vec3;
  /** Negative: it adds light instead of covering. */
  alpha: number;
  age: number;
  life: number;
  drag: number;
  gravity: number;
  turn: number;
  spin: number;
  tilt: number;
  tumble: number;
  sway: number;
  seed: number;
  fadeIn: number;
  twinkle: number;
}

export interface EmitOptions {
  at: Vec3;
  count: number;
  kind?: number;
  /** Half extents of the box they start in. */
  spread?: number | Vec3;
  speed?: [number, number];
  /** Main direction; without one they fly everywhere. */
  dir?: Vec3;
  /** 0: all along `dir`, 1: a half sphere around it. */
  cone?: number;
  life?: [number, number];
  size?: [number, number];
  /** Size at the end of life, as a share of the size at the start. */
  grow?: number;
  colors?: readonly number[];
  /** Brightness (above 1 it glows). */
  light?: number;
  /** Covers what is behind with this opacity; without it the mote adds light. */
  cover?: number;
  gravity?: number;
  drag?: number;
  spin?: number;
  tumble?: number;
  sway?: number;
  fadeIn?: number;
  twinkle?: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function randomDir(): Vec3 {
  const z = rnd(-1, 1);
  const a = rnd(0, Math.PI * 2);
  const r = Math.sqrt(1 - z * z);
  return [Math.cos(a) * r, Math.sin(a) * r, z];
}

/** A light that is there as long as somebody keeps it (an eye, a flare). */
export interface Pin {
  at: Vec3;
  size: number;
  kind: number;
  color: Vec3;
  level: number;
  turn: number;
}

export class Motes {
  readonly pins: Pin[] = [];
  private live: Mote[] = [];
  private data = new Float32Array(256 * MOTE_FLOATS);
  max = 700;
  /** Share of the asked-for number that is really made (quality, settings). */
  density = 1;

  get count(): number {
    return this.live.length;
  }

  emit(o: EmitOptions): void {
    const n = Math.max(o.count > 0 && this.density > 0 ? 1 : 0, Math.round(o.count * this.density));
    const s = o.spread ?? 0;
    const box: Vec3 = typeof s === 'number' ? [s, s, s] : s;
    const main = o.dir ? norm(o.dir) : null;
    const cone = o.cone ?? 0.35;
    for (let i = 0; i < n && this.live.length < this.max; i++) {
      const d = main ? norm(add(main, scale(randomDir(), cone))) : randomDir();
      const colors = o.colors ?? [0xffffff];
      this.live.push({
        p: [o.at[0] + rnd(-1, 1) * box[0], o.at[1] + rnd(-1, 1) * box[1], o.at[2] + rnd(-1, 1) * box[2]],
        v: scale(d, rnd(...(o.speed ?? [0.2, 1]))),
        size: rnd(...(o.size ?? [0.01, 0.03])),
        grow: o.grow ?? 1,
        kind: o.kind ?? DUST,
        color: lin(colors[Math.floor(Math.random() * colors.length)], o.light ?? 1),
        alpha: o.cover ?? -1,
        age: 0,
        life: rnd(...(o.life ?? [0.5, 1.2])),
        drag: o.drag ?? 1,
        gravity: o.gravity ?? 0,
        turn: rnd(0, Math.PI * 2),
        spin: (o.spin ?? 0) * rnd(-1, 1),
        tilt: rnd(0, Math.PI * 2),
        tumble: (o.tumble ?? 0) * rnd(0.4, 1),
        sway: o.sway ?? 0,
        seed: Math.random() * 10,
        fadeIn: o.fadeIn ?? 0,
        twinkle: o.twinkle ?? 0,
      });
    }
  }

  update(dt: number): void {
    let w = 0;
    for (const m of this.live) {
      m.age += dt;
      if (m.age >= m.life) continue;
      const k = Math.exp(-m.drag * dt);
      m.v[0] *= k;
      m.v[1] = (m.v[1] + m.gravity * dt) * k;
      m.v[2] *= k;
      const sway = m.sway ? Math.sin(m.age * 2.3 + m.seed * 3) * m.sway * dt : 0;
      m.p[0] += m.v[0] * dt + sway;
      m.p[1] += m.v[1] * dt;
      m.p[2] += m.v[2] * dt + sway * 0.6;
      m.turn += m.spin * dt;
      m.tilt += m.tumble * dt;
      this.live[w++] = m;
    }
    this.live.length = w;
  }

  clear(): void {
    this.live.length = 0;
    this.pins.length = 0;
  }

  /**
   * The buffer for the graphics card: things first (petals, splinters), then
   * smoke from far to near, then everything that glows.
   */
  build(eye: Vec3): { data: Float32Array; things: number; smoke: number; lights: number } {
    const pins = this.pins.filter((p) => p.level > 0.002);
    const n = this.live.length + pins.length;
    if (this.data.length < n * MOTE_FLOATS) this.data = new Float32Array(Math.ceil(n * 1.4) * MOTE_FLOATS);
    const far = (m: Mote) => (m.p[0] - eye[0]) ** 2 + (m.p[1] - eye[1]) ** 2 + (m.p[2] - eye[2]) ** 2;
    const group = (m: Mote) => (m.alpha < 0 ? 2 : m.kind === SMOKE ? 1 : 0);
    const counts = [0, 0, 0];
    for (const m of this.live) counts[group(m)]++;
    if (counts[0] || counts[1]) this.live.sort((a, b) => group(a) - group(b) || (group(a) === 1 ? far(b) - far(a) : 0));
    const d = this.data;
    let i = 0;
    for (const m of this.live) {
      const t = m.age / m.life;
      let a = t < m.fadeIn ? t / m.fadeIn : 1 - Math.max(0, (t - Math.max(m.fadeIn, 0.35)) / (1 - Math.max(m.fadeIn, 0.35)));
      a = a * a * (3 - 2 * a);
      if (m.twinkle) a *= 1 - m.twinkle * (0.5 + 0.5 * Math.sin(m.age * 17 + m.seed * 9));
      d[i++] = m.p[0];
      d[i++] = m.p[1];
      d[i++] = m.p[2];
      if (m.kind === STREAK) {
        // A streak is as long as the way it covers in about two frames.
        d[i++] = m.v[0] * 0.035;
        d[i++] = m.v[1] * 0.035;
        d[i++] = m.v[2] * 0.035;
      } else {
        d[i++] = m.turn;
        d[i++] = m.tilt;
        d[i++] = m.seed;
      }
      d[i++] = m.size * (1 + (m.grow - 1) * t);
      d[i++] = m.kind;
      const g = m.alpha < 0 ? a : 1;
      d[i++] = m.color[0] * g;
      d[i++] = m.color[1] * g;
      d[i++] = m.color[2] * g;
      d[i++] = m.alpha < 0 ? -1 : m.alpha * a;
    }
    for (const p of pins) {
      d.set([...p.at, p.turn, 0, 0, p.size, p.kind, p.color[0] * p.level, p.color[1] * p.level, p.color[2] * p.level, -1], i);
      i += MOTE_FLOATS;
    }
    return { data: d, things: counts[0], smoke: counts[1], lights: counts[2] + pins.length };
  }
}

export const BOLT = 0;
export const BEAM = 1;
export const SHAFT = 2;
export const BLADE = 3;

/** at 3, direction 3, side, half width, along, kind, color 3, strength. */
export const RIBBON_LAYOUT = [3, 3, 4, 4] as const;
const RIBBON_FLOATS = 14;

export interface Ribbon {
  points: Vec3[];
  /** Half width; a function of the way along it (0..1) for tapered ones. */
  width: number | ((t: number) => number);
  color: Vec3;
  /** Strength (above 1 it glows); a function of the way along for fading ones. */
  light: number | ((t: number) => number);
  kind: number;
}

export class Ribbons {
  list: Ribbon[] = [];
  private data = new Float32Array(1200 * RIBBON_FLOATS);

  build(): { data: Float32Array; count: number } {
    let need = 0;
    for (const r of this.list) need += Math.max(0, r.points.length - 1) * 6;
    if (this.data.length < need * RIBBON_FLOATS) this.data = new Float32Array(Math.ceil(need * 1.4) * RIBBON_FLOATS);
    const d = this.data;
    let i = 0;
    let count = 0;
    for (const r of this.list) {
      const n = r.points.length;
      if (n < 2) continue;
      const dirs = r.points.map((p, k) => norm(sub(r.points[Math.min(n - 1, k + 1)], r.points[Math.max(0, k - 1)])));
      let run = 0;
      const put = (k: number, side: number, along: number) => {
        const p = r.points[k], q = dirs[k], t = k / (n - 1);
        const w = typeof r.width === 'number' ? r.width : r.width(t);
        const s = typeof r.light === 'number' ? r.light : r.light(t);
        d[i++] = p[0]; d[i++] = p[1]; d[i++] = p[2];
        d[i++] = q[0]; d[i++] = q[1]; d[i++] = q[2];
        d[i++] = side; d[i++] = w; d[i++] = along; d[i++] = r.kind;
        d[i++] = r.color[0]; d[i++] = r.color[1]; d[i++] = r.color[2]; d[i++] = s;
        count++;
      };
      for (let k = 0; k < n - 1; k++) {
        const a = r.points[k], b = r.points[k + 1];
        const next = run + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        put(k, -1, run); put(k, 1, run); put(k + 1, -1, next);
        put(k + 1, -1, next); put(k, 1, run); put(k + 1, 1, next);
        run = next;
      }
    }
    return { data: d, count };
  }
}

/** The jagged way of a spark between two points: halved again and again, each middle knocked aside. */
export function jagged(a: Vec3, b: Vec3, rough = 0.22, depth = 5): Vec3[] {
  let pts: Vec3[] = [a, b];
  let amp = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * rough;
  for (let d = 0; d < depth; d++) {
    const out: Vec3[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      const along = norm(sub(q, p));
      const s = norm(cross(along, randomDir()));
      out.push(add(mix3(p, q, rnd(0.4, 0.6)), scale(s, rnd(-1, 1) * amp)), q);
    }
    pts = out;
    amp *= 0.52;
  }
  return pts;
}

/**
 * Lightning that keeps changing: a main channel with a few branches. `update`
 * gives it a new shape every so often and lets the old one die away under it,
 * so it crackles without flickering on and off.
 */
export class Bolt {
  private shapes: { main: Vec3[]; twigs: Vec3[][]; age: number }[] = [];
  private wait = 0;
  power = 1;

  from: Vec3;
  to: Vec3;
  private o: { color: Vec3; width: number; light?: number; rough?: number; branches?: number; every?: number };

  constructor(from: Vec3, to: Vec3, o: { color: Vec3; width: number; light?: number; rough?: number; branches?: number; every?: number }) {
    this.from = from;
    this.to = to;
    this.o = o;
  }

  update(dt: number, out: Ribbon[]): void {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = (this.o.every ?? 0.06) * rnd(0.7, 1.4);
      const main = jagged(this.from, this.to, this.o.rough ?? 0.2);
      const twigs: Vec3[][] = [];
      const span = sub(this.to, this.from);
      const l = Math.hypot(...span);
      for (let i = 0; i < (this.o.branches ?? 2); i++) {
        const at = main[Math.floor(rnd(0.15, 0.8) * main.length)];
        const way = norm(add(norm(span), scale(randomDir(), 0.9)));
        twigs.push(jagged(at, add(at, scale(way, l * rnd(0.12, 0.34))), 0.26, 3));
      }
      this.shapes.unshift({ main, twigs, age: 0 });
      this.shapes.length = Math.min(3, this.shapes.length);
    }
    for (const s of this.shapes) {
      s.age += dt;
      const k = Math.exp(-s.age * 13) * this.power * (this.o.light ?? 6);
      if (k < 0.02) continue;
      const w = this.o.width;
      out.push({ points: s.main, width: (t) => w * (1 - 0.35 * t), color: this.o.color, light: k, kind: BOLT });
      for (const t of s.twigs) out.push({ points: t, width: (q) => w * 0.55 * (1 - q), color: this.o.color, light: (q) => k * 0.7 * (1 - q), kind: BOLT });
    }
  }
}
