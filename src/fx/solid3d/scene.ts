/**
 * What there is to see on the 3D stage: solids, light, a floor, a sky, air and
 * a camera. Plain data that the timelines change; the Painter draws it.
 */
import { Motes, Ribbons } from './air.ts';
import type { Gpu, Mesh } from './gpu.ts';
import { add, axisAngle, compose, cross, deg, dot, frameOf, len, lin, mat4, multiply, norm, perspective, qmul, quat, rotate, scale, slerp, sub, viewFrom, type Frame, type Mat4, type Quat, type Vec2, type Vec3 } from './math.ts';
import type { Body, Broken } from './model.ts';

/** Flames around a piece's outline. */
export interface Fire {
  /** 0 = out, 1 = burning. */
  power: number;
  /** How high it licks, in heights of the piece. */
  height: number;
  /** Share of fine threads. */
  threads: number;
  outer: Vec3;
  inner: Vec3;
  wind: Vec2;
  seed: number;
}

/** A solid in pieces: every piece flies on its own. */
export class Debris {
  readonly mesh: Mesh;
  readonly count: number;
  /** Three rows of a 3x4 matrix per piece. */
  readonly data: Float32Array;
  /** Height of the floor in the solid's own units; null: it falls forever. */
  floor: number | null = null;
  /** The axis that points up: 1 (y) for what stands, 2 (z, toward the viewer) for what lies on the board. */
  up: 1 | 2 = 1;
  gravity = 2.2;
  drag = 0.35;
  /** 0 = every piece where it flies, 1 = all of them back in their places. */
  whole = 0;
  private parts: { c: Vec3; s: Vec2; p: Vec3; v: Vec3; q: Quat; axis: Vec3; w: number; rest: boolean; area: number; k: number }[];
  private texture: WebGLTexture | null = null;
  private era = 0;

  private gpu: Gpu;

  constructor(gpu: Gpu, { mesh, chunks }: Broken) {
    this.gpu = gpu;
    this.mesh = mesh;
    this.count = chunks.length;
    this.data = new Float32Array(chunks.length * 12);
    this.parts = chunks.map((c) => ({ c: [c.x, c.y, 0], s: [c.sx, c.sy], p: [0, 0, 0], v: [0, 0, 0], q: quat(), axis: [0, 1, 0], w: 0, rest: false, area: c.area, k: 1 }));
    this.write();
  }

  /** Throws the pieces away from a point (the solid's own units). */
  burst(from: Vec3, power: number, o: { up?: number; spin?: number; along?: Vec3 } = {}): void {
    for (const s of this.parts) {
      const away = sub(s.c, from);
      const d = len(away) || 1e-3;
      const k = (power * (0.55 + Math.random() * 0.75)) / (0.35 + d * 1.6);
      const r = () => Math.random() - 0.5;
      const v = add(scale(away, k / d), scale([r(), r(), r() * 1.6], power * 0.55));
      s.v = add(add(s.v, v), scale(o.along ?? [0, 0, 0], power * (0.4 + Math.random())));
      s.v[this.up] += (o.up ?? 0.4) * power * (0.5 + Math.random() * 0.7);
      s.axis = norm([r(), r(), r() * 0.6]);
      s.w = (o.spin ?? 7) * (0.35 + Math.random());
      s.rest = false;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const drag = Math.exp(-this.drag * dt);
    const up = this.up, a = (up + 1) % 3, b = (up + 2) % 3;
    for (const s of this.parts) {
      if (s.rest) continue;
      s.v[up] -= this.gravity * dt;
      s.v = scale(s.v, drag);
      s.p = add(s.p, scale(s.v, dt));
      s.q = qmul(axisAngle(s.axis, s.w * dt), s.q);
      if (this.floor !== null && s.c[up] + s.p[up] < this.floor + 0.02) {
        s.p[up] = this.floor + 0.02 - s.c[up];
        if (s.v[up] < 0) s.v[up] *= -0.28;
        s.v[a] *= 0.55;
        s.v[b] *= 0.55;
        s.w *= 0.45;
        if (Math.abs(s.v[up]) < 0.09) s.rest = true;
      }
    }
    this.write();
  }

  /**
   * Puts every piece somewhere at once (offset from its place, turn, size `k`),
   * drifting on from there. Null leaves a piece where it is.
   */
  scatter(fn: (c: { x: number; y: number; area: number; index: number }) => { p?: Vec3; q?: Quat; v?: Vec3; axis?: Vec3; w?: number; k?: number } | null): void {
    this.parts.forEach((s, index) => {
      const o = fn({ x: s.c[0], y: s.c[1], area: s.area, index });
      if (!o) {
        s.rest = true;
        return;
      }
      s.p = o.p ?? s.p;
      s.q = o.q ?? s.q;
      s.v = o.v ?? [0, 0, 0];
      s.axis = o.axis ?? s.axis;
      s.w = o.w ?? 0;
      s.k = o.k ?? 1;
      s.rest = false;
    });
    this.write();
  }

  /** The piece a point of the picture (the solid's own units) belongs to. */
  cellAt(x: number, y: number): number {
    let best = 0, near = Infinity;
    this.parts.forEach((s, i) => {
      const d = (s.s[0] - x) ** 2 + (s.s[1] - y) ** 2;
      if (d < near) (near = d), (best = i);
    });
    return best;
  }

  /** Where a point that moves with a piece is now, and how the piece is turned (the solid's own units). */
  carry(index: number, at: Vec3): { p: Vec3; q: Quat } {
    const s = this.parts[index];
    const { p, q } = this.now(s);
    return { p: add(add(rotate(q, sub(at, s.c)), s.c), p), q };
  }

  private now(s: { p: Vec3; q: Quat }): { p: Vec3; q: Quat } {
    const k = 1 - this.whole;
    if (k >= 1) return s;
    return { p: scale(s.p, k), q: slerp(quat(), s.q, k) };
  }

  /** To be called after `whole` was changed. */
  write(): void {
    const m = mat4();
    this.parts.forEach((s, i) => {
      const { p, q } = this.now(s);
      compose(m, [0, 0, 0], q, s.k);
      const c = s.c;
      const at = i * 12;
      for (let r = 0; r < 3; r++) {
        this.data[at + r * 4] = m[r];
        this.data[at + r * 4 + 1] = m[4 + r];
        this.data[at + r * 4 + 2] = m[8 + r];
        this.data[at + r * 4 + 3] = c[r] + p[r] - (m[r] * c[0] + m[4 + r] * c[1] + m[8 + r] * c[2]);
      }
    });
  }

  upload(): WebGLTexture {
    const gl = this.gpu.gl;
    if (!this.texture || this.era !== this.gpu.era) {
      this.era = this.gpu.era;
      this.texture = this.gpu.texture({ width: 3, height: this.count, data: this.data, format: 'rgba32f' });
    } else {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, this.count, gl.RGBA, gl.FLOAT, this.data);
    }
    return this.texture;
  }

  free(): void {
    if (this.era === this.gpu.era) this.gpu.drop(this.texture);
    this.texture = null;
  }
}

/** One solid on the stage. */
export class Actor {
  at: Vec3 = [0, 0, 0];
  turn: Quat = quat();
  /** Side of its picture in world units (one unit is one square of the floor). */
  size = 1;
  /** Thickness as a share of its size. */
  thick = 0.17;
  visible = true;
  casts = true;
  /** Strength of the drawing's relief. */
  bump = 1;
  rough = 0.42;
  /** Brightness of its walls and of its back, as a share of its face. */
  side = 0.55;
  back = 0.55;
  tint: Vec3 = [1, 1, 1];
  /** 1 = its plain drawing without any light (how it looks on the board). */
  flat = 0;
  glow: Vec3 = [0, 0, 0];
  /** 1 = only its edges glow. */
  glowRim = 0.85;
  heat: Vec3 = [1, 1, 1];
  heatK = 0;
  /** Eaten by fire from the edges in: 0 whole, 1 gone. */
  burn = 0;
  burnEdge = 0.07;
  burnColor: Vec3 = lin(0xff6a1e, 3);
  burnSeed = Math.random();
  /** Only the side where x * nx + y * ny <= c is there (the solid's own units). */
  cut: { nx: number; ny: number; c: number } | null = null;
  core: Vec3 = [0.03, 0.028, 0.03];
  /** Curl along its length and across it (petals). */
  bend: Vec2 = [0, 0];
  /** Share of the light from behind that shines through it. */
  sheer = 0;
  fire: Fire | null = null;
  debris: Debris | null = null;

  readonly model: Body;

  constructor(model: Body) {
    this.model = model;
  }

  /** Feet on the floor. */
  stand(x: number, z: number, y = 0): this {
    this.at = [x, y - this.model.box.foot * this.size, z];
    return this;
  }

  /** A point of its picture (local units) in the world. */
  point(x: number, y: number, z = 0): Vec3 {
    return add(this.at, rotate(this.turn, [x * this.size, y * this.size, (z * this.size * this.thick) / 2]));
  }

  matrix(out: Mat4): Mat4 {
    return compose(out, this.at, this.turn, this.size, (this.size * this.thick) / 2);
  }

  ignite(o: Partial<Fire> = {}): Fire {
    return (this.fire = { power: 1, height: 0.62, threads: 1, outer: lin(0x4a5cff, 1), inner: lin(0xdfe6ff, 1), wind: [0, 0], seed: Math.random() * 9, ...o });
  }
}

export interface View {
  eye: Vec3;
  frame: Frame;
  view: Mat4;
  proj: Mat4;
  both: Mat4;
  tan: Vec2;
  shift: Vec2;
  focus: number;
}

export class Camera {
  eye: Vec3 = [0, 1, 6];
  at: Vec3 = [0, 0.5, 0];
  roll = 0;
  /** Half the field of view over the shorter side of the screen, in degrees. */
  fov = 16;
  /** Distance that is sharp; null: whatever it looks at. */
  focus: number | null = null;
  /** How quickly things blur away from there. 0: everything is sharp. */
  blur = 0;
  /** An unsteady hand, in radians. */
  hand = 0.0035;
  /** Hits: dies down by itself. */
  jolt = 0;
  /** Moves the picture without turning the camera, in half screens. */
  shift: Vec2 = [0, 0];

  /** Around `at`: `yaw` to the right, `pitch` up (degrees). */
  orbit(at: Vec3, yaw: number, pitch: number, dist: number): this {
    const a = deg(yaw), b = deg(pitch);
    this.at = at;
    this.eye = [at[0] + Math.sin(a) * Math.cos(b) * dist, at[1] + Math.sin(b) * dist, at[2] + Math.cos(a) * Math.cos(b) * dist];
    return this;
  }

  solve(aspect: number, time: number): View {
    const t = Math.tan(deg(this.fov));
    const tanY = aspect >= 1 ? t : t / aspect;
    const tanX = tanY * aspect;
    let fwd = norm(sub(this.at, this.eye));
    const f0 = frameOf(fwd);
    const h = this.hand, j = this.jolt;
    const nx = (Math.sin(time * 1.13) * 0.6 + Math.sin(time * 2.71 + 1.3) * 0.3 + Math.sin(time * 5.3 + 4) * 0.1) * h + (Math.sin(time * 61) + Math.sin(time * 97 + 2)) * j * 0.012;
    const ny = (Math.sin(time * 0.97 + 2.1) * 0.6 + Math.sin(time * 2.33 + 0.4) * 0.3 + Math.sin(time * 4.7) * 0.1) * h + (Math.sin(time * 71 + 1) + Math.sin(time * 89)) * j * 0.012;
    fwd = norm(add(fwd, add(scale(f0.right, nx), scale(f0.up, ny))));
    const base = frameOf(fwd);
    const r = this.roll + Math.sin(time * 0.71) * h * 0.8 + Math.sin(time * 53) * j * 0.01;
    const q = axisAngle(base.back, r);
    const frame: Frame = { right: rotate(q, base.right), up: rotate(q, base.up), back: base.back };
    const view = viewFrom(mat4(), this.eye, frame.right, frame.up, frame.back);
    const proj = perspective(mat4(), tanX, tanY, 0.08, 120);
    proj[8] = -this.shift[0];
    proj[9] = -this.shift[1];
    return { eye: this.eye, frame, view, proj, both: multiply(mat4(), proj, view), tan: [tanX, tanY], shift: this.shift, focus: this.focus ?? len(sub(this.at, this.eye)) };
  }
}

export interface Glow {
  at: Vec3;
  color: Vec3;
  /** Distance at which it has lost three quarters. */
  reach: number;
}

export interface Lamp {
  x: number;
  z: number;
  color: Vec3;
  level: number;
  spill: number;
}

export interface Ring {
  x: number;
  z: number;
  radius: number;
  color: Vec3;
  level: number;
}

export const SKY_SMOKE = 0;
export const SKY_MOON = 1;
export const SKY_SPACE = 2;
export const SKY_DAWN = 3;
export const SKY_HOLE = 4;

export class Scene {
  time = 0;
  readonly actors: Actor[] = [];
  readonly camera = new Camera();
  readonly motes = new Motes();
  readonly ribbons = new Ribbons();
  /** The main light: a spot that throws shadows. Angles in degrees. */
  key = { at: [-2.4, 5, 3.4] as Vec3, to: [0, 0.5, 0] as Vec3, color: lin(0xffffff, 2.4), inner: 10, outer: 24, soft: 2.6 };
  rims: { dir: Vec3; color: Vec3 }[] = [
    { dir: norm([-0.8, 0.45, -0.55]), color: lin(0xbcd0ff, 1.6) },
    { dir: norm([0.85, 0.25, -0.5]), color: lin(0x8fa4d8, 0.7) },
  ];
  /** Light from everywhere: from above and from the floor. */
  ambient = { sky: lin(0x5a6478, 0.16), ground: lin(0x2a2c34, 0.1) };
  /** Soft boxes that slide over polished edges. */
  studio: Vec3 = lin(0xdfe6ff, 0.9);
  points: Glow[] = [];
  sky = { mode: SKY_SMOKE, a: lin(0x6a6c78, 0.09), b: lin(0x9a9cab, 0.13), c: lin(0xffffff, 1), smoke: 1, stars: 0, light: 1, extra: 1, sun: [0.55, 0.28, -0.8] as Vec3, size: 0.45, horizon: 0 };
  floor: {
    /** The real board (eight by eight with a frame) or an endless one. */
    board: boolean;
    picture: Texture2 | null;
    mirror: number;
    rough: number;
    pale: Vec3;
    deep: Vec3;
    y: number;
    flat: number;
    cracks: number;
    /** Shine of the lights behind the scene on it. */
    glint: number;
  } | null = { board: false, picture: null, mirror: 0.3, rough: 0.32, pale: lin(0x565866, 1), deep: lin(0x0b0c10, 1), y: 0, flat: 0, cracks: 0, glint: 1 };
  lamps: Lamp[] = [];
  rings: Ring[] = [];
  /** Dark spots under what stands on the floor: x, z, strength. */
  shades: [number, number, number][] = [];
  /** Plasma running over the floor. */
  pool = { x: 0, z: 0, radius: 1.2, level: 0, color: lin(0x4a5cff, 1) };
  fog = { density: 0.06, start: 4 };
  lens = {
    bloom: 0.75,
    threshold: 0.85,
    exposure: 1,
    vignette: 0.75,
    /** Darkness toward the lower edge, where the words are. */
    foot: 0,
    fringe: 0.012,
    grain: 0.022,
    /** 1 = a photographic negative, for a frame or two. */
    negative: 0,
    /** 0 = the plain colors of the board, 1 = film. */
    film: 1,
    saturation: 1,
    contrast: 1.06,
    shadows: [1, 1, 1] as Vec3,
    lights: [1, 1, 1] as Vec3,
    veil: [1, 1, 1, 0] as [number, number, number, number],
    /** Blur toward a point of the screen (0..1), like a camera that rushes. */
    rush: [0.5, 0.5, 0] as Vec3,
    rays: 0,
    raysFrom: null as Vec3 | null,
    raysDecay: 0.955,
  };

  add(model: Body, o: Partial<Pick<Actor, 'size' | 'thick'>> = {}): Actor {
    const a = new Actor(model);
    Object.assign(a, o);
    this.actors.push(a);
    return a;
  }

  /** Seconds of fx time. */
  update(dt: number): void {
    this.time += dt;
    this.motes.update(dt);
    for (const a of this.actors) a.debris?.update(dt);
    this.camera.jolt *= Math.exp(-7 * dt);
    if (this.camera.jolt < 0.002) this.camera.jolt = 0;
  }

  free(): void {
    for (const a of this.actors) a.debris?.free();
    this.actors.length = 0;
    this.motes.clear();
    this.ribbons.list.length = 0;
  }
}

/** A picture on the graphics card (a WebGL texture). */
export type Texture2 = WebGLTexture;

/** Where a world point is on the screen: 0..1 from the top left, and whether it is in front of the camera. */
export function onScreen(v: View, p: Vec3): { x: number; y: number; front: boolean } {
  const m = v.both;
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  const k = 1 / (Math.abs(w) < 1e-6 ? 1e-6 : w);
  return {
    x: ((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) * k + 1) / 2,
    y: 1 - ((m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) * k + 1) / 2,
    front: w > 0,
  };
}

/** The turn that makes a solid's face look along `dir`, upright. */
export function faceTo(dir: Vec3): Quat {
  const f = frameOf(scale(norm(dir), -1));
  // Rotation whose columns are right, up, back.
  const [a, b, c] = [f.right, f.up, f.back];
  const t = a[0] + b[1] + c[2];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4];
  }
  return axisAngle(cross([0, 0, 1], c), Math.acos(Math.max(-1, Math.min(1, dot([0, 0, 1], c)))));
}
