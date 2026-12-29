/**
 * Draws a Scene into a Pixi texture, and single solids for the board. One
 * painter serves the whole game; it compiles its shaders and makes its two
 * pictures (noise, a moon) while nothing else happens.
 */
import type { Renderer, Texture } from 'pixi.js';
import { MOTE_FLOATS, MOTE_LAYOUT, RIBBON_LAYOUT } from './air.ts';
import { Gpu, Mesh, Outlet, Program, Stream, Target, type Value } from './gpu.ts';
import { deg, dot, frameOf, len, mat4, multiply, norm, perspective, quat, rotate, scale, slerp, sub, viewFrom, type Mat4, type Quat, type Vec3 } from './math.ts';
import { Model } from './model.ts';
import { onScreen, Scene, SKY_MOON, type Actor, type Debris, type View } from './scene.ts';
import * as S from './shaders.ts';

/** How much work a picture may be: 0 low, 1 medium, 2 high. */
export type Detail = 0 | 1 | 2;

interface Budget {
  /** Size of the inner picture, as a share of the one that is shown. */
  scale: number;
  shadow: number;
  mirror: number;
  taps: number;
  glow: number;
}

const BUDGET: Record<Detail, Budget> = {
  0: { scale: 0.62, shadow: 512, mirror: 0, taps: 0, glow: 4 },
  1: { scale: 0.85, shadow: 1024, mirror: 0.4, taps: 18, glow: 5 },
  2: { scale: 1, shadow: 1536, mirror: 0.5, taps: 34, glow: 6 },
};

/** A unit square on the floor with walls hanging from it. */
function floorMesh(): { verts: Float32Array; index: Uint16Array; layout: readonly number[] } {
  const v: number[] = [];
  const i: number[] = [];
  const quad = (p: Vec3[], n: Vec3) => {
    const b = v.length / 6;
    for (const q of p) v.push(...q, ...n);
    i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const d = -0.34;
  quad([[-1, 0, 1], [1, 0, 1], [1, 0, -1], [-1, 0, -1]], [0, 1, 0]);
  quad([[-1, d, 1], [1, d, 1], [1, 0, 1], [-1, 0, 1]], [0, 0, 1]);
  quad([[1, d, -1], [-1, d, -1], [-1, 0, -1], [1, 0, -1]], [0, 0, -1]);
  quad([[1, d, 1], [1, d, -1], [1, 0, -1], [1, 0, 1]], [1, 0, 0]);
  quad([[-1, d, -1], [-1, d, 1], [-1, 0, 1], [-1, 0, -1]], [-1, 0, 0]);
  return { verts: new Float32Array(v), index: new Uint16Array(i), layout: [3, 3] };
}

/** A small square drawing, for trying things out. */
function blankArt(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(16, 8, 32, 48);
  return c;
}

const flat3 = (list: readonly Vec3[]): number[] => list.flatMap((v) => v);

/** Rotation part of a quaternion as a 3x3 matrix. */
function turnOf(q: Quat): Float32Array {
  const a = rotate(q, [1, 0, 0]), b = rotate(q, [0, 1, 0]), c = rotate(q, [0, 0, 1]);
  return new Float32Array([...a, ...b, ...c]);
}

export interface PieceLook {
  turn: Quat;
  /** Where it was when the shutter opened: it is blurred along the way from there. */
  from?: Quat;
  /** Pictures that make up the blur. */
  samples?: number;
  thick: number;
  /** 1 = the plain drawing, 0 = lit as a solid. */
  flat: number;
  /** Strength of the light on it. */
  light: number;
  /** Colored light on its edges. */
  rim: Vec3;
  heat?: Vec3;
  heatK?: number;
  /** Eaten by fire: how much of it, the color of the brink, which pattern. */
  burn?: { k: number; color: Vec3; seed: number };
  /** What it is made of inside (it shows where it broke). */
  core?: Vec3;
}

/** The light over the flat board: x right, y up, z toward the viewer. */
export const BOARD_LIGHT: Vec3 = [-0.42, 0.5, 1];

export class Painter {
  private solid: Program;
  private depth: Program;
  private floor: Program;
  private flame: Program;
  private mote: Program;
  private ribbon: Program;
  private sky: Program;
  private copy: Program;
  private raw: Program;
  private down: Program;
  private up: Program;
  private focus: Program;
  private rays: Program;
  private final: Program;
  private cast: Program;
  private shade: Program;
  private noiseGen: Program;
  private moonGen: Program;
  private all: Program[];
  private ground: Mesh;
  private sparks: Stream;
  private strips: Stream;
  private outlet: Outlet;
  private empty: WebGLVertexArrayObject | null = null;
  private emptyEra = 0;
  private noise: Target;
  private moon: Target;
  private made = 0;
  private rehearsed = 0;
  private scrap: Target;
  private madeMoon = 0;
  private back: Target;
  private scene: Target;
  private mirror: Target;
  private shadow: Target;
  private soft: Target;
  private streaks: Target;
  private glow: Target[] = [];
  private single: Target;
  private crumb: Target;
  private models = new Map<HTMLCanvasElement, Model>();
  /** Lowered while a scene runs too slowly on this device; kept for the next ones. */
  private pace = 1;
  private slowFrames = 0;
  private lastDraw = 0;

  static create(renderer: Renderer): Painter | null {
    try {
      const gpu = Gpu.create(renderer);
      return gpu && gpu.usable ? new Painter(gpu) : null;
    } catch (err) {
      console.warn('[solid3d] not available', err);
      return null;
    }
  }

  readonly gpu: Gpu;

  private constructor(gpu: Gpu) {
    this.gpu = gpu;
    const make = (name: string, v: string, f: string) => new Program(gpu, name, v, f);
    this.solid = make('solid', S.SOLID_VERT, S.SOLID_FRAG);
    this.depth = make('depth', S.SOLID_VERT, S.DEPTH_FRAG);
    this.floor = make('floor', S.FLOOR_VERT, S.FLOOR_FRAG);
    this.flame = make('flame', S.FLAME_VERT, S.FLAME_FRAG);
    this.mote = make('mote', S.MOTE_VERT, S.MOTE_FRAG);
    this.ribbon = make('ribbon', S.RIBBON_VERT, S.RIBBON_FRAG);
    this.sky = make('sky', S.SCREEN_VERT, S.SKY_FRAG);
    this.copy = make('copy', S.SCREEN_VERT, S.COPY_FRAG);
    this.raw = make('raw', S.SCREEN_VERT, S.RAW_FRAG);
    this.down = make('down', S.SCREEN_VERT, S.DOWN_FRAG);
    this.up = make('up', S.SCREEN_VERT, S.UP_FRAG);
    this.focus = make('focus', S.SCREEN_VERT, S.FOCUS_FRAG);
    this.rays = make('rays', S.SCREEN_VERT, S.RAYS_FRAG);
    this.final = make('final', S.SCREEN_VERT, S.FINAL_FRAG);
    this.cast = make('cast', S.SCREEN_VERT, S.CAST_FRAG);
    this.shade = make('shade', S.SOLID_VERT, S.SHADE_FRAG);
    this.noiseGen = make('noise', S.SCREEN_VERT, S.NOISE_FRAG);
    this.moonGen = make('moon', S.SCREEN_VERT, S.MOON_FRAG);
    // What a single solid on the board needs comes first.
    this.all = [this.solid, this.raw, this.noiseGen, this.cast, this.shade, this.depth, this.floor, this.sky, this.flame, this.mote, this.ribbon, this.copy, this.down, this.up, this.focus, this.rays, this.final, this.moonGen];
    this.ground = new Mesh(gpu, floorMesh());
    this.sparks = new Stream(gpu, MOTE_LAYOUT, true);
    this.strips = new Stream(gpu, RIBBON_LAYOUT, false);
    this.outlet = new Outlet(gpu);
    this.noise = new Target(gpu);
    this.moon = new Target(gpu);
    this.back = new Target(gpu, { hdr: true });
    this.scene = new Target(gpu, { hdr: true, depth: true, samples: true });
    this.mirror = new Target(gpu, { hdr: true, depth: true });
    this.shadow = new Target(gpu, { shadow: true });
    this.soft = new Target(gpu, { hdr: true });
    this.streaks = new Target(gpu, { hdr: true });
    this.single = new Target(gpu, { depth: true, samples: true });
    this.crumb = new Target(gpu, { depth: true, samples: true });
    this.scrap = new Target(gpu);
  }

  /** One small step of getting ready; false once there is nothing left to do. */
  warm(): boolean {
    if (this.broken || !this.gpu.usable) return false;
    try {
      return this.prepare();
    } catch (err) {
      // This driver does not take the shaders: the flat effects play here.
      console.warn('[solid3d] not available', err);
      this.broken = true;
      return false;
    }
  }

  private prepare(): boolean {
    const next = this.all.find((p) => !p.started);
    if (next) {
      next.start();
      return true;
    }
    if (this.all.some((p) => !p.ready)) return true;
    if (this.made !== this.gpu.era || this.madeMoon !== this.gpu.era) {
      this.guard(() => this.pictures(true));
      return true;
    }
    if (this.rehearsed !== this.gpu.era) {
      // Every shader once for real, on a few pixels: the driver finishes its work now and not in a scene.
      this.rehearsed = this.gpu.era;
      this.rehearse();
      return true;
    }
    return false;
  }

  /** Something failed that will fail again: this device stays with the flat effects. */
  broken = false;

  /** A single solid over the board can be drawn without a stop. */
  get handy(): boolean {
    return this.prepared || (!this.broken && this.gpu.usable && this.solid.ready && this.raw.ready && this.noiseGen.ready && this.cast.ready);
  }

  /** A whole scene can be drawn without a stop. */
  get prepared(): boolean {
    return !this.broken && this.gpu.usable && this.rehearsed === this.gpu.era;
  }

  private rehearse(): void {
    const s = new Scene();
    s.camera.blur = 0.3;
    s.lens.rays = 0.1;
    s.lens.raysFrom = [0, 1, 0];
    s.motes.emit({ at: [0, 0, 0], count: 3 });
    s.ribbons.list.push({ points: [[0, 0, 0], [0, 1, 0]], width: 0.1, color: [1, 1, 1], light: 1, kind: 0 });
    const m = new Model(this.gpu, blankArt());
    const a = s.add(m).stand(0, 0);
    a.ignite();
    this.guard(() => {
      this.scrap.resize(32, 32);
      this.paint(s, this.scrap.texture!, 32, 32, BUDGET[2]);
    });
    m.free();
  }

  /** The solid of a piece drawing (made once, kept). */
  model(art: HTMLCanvasElement): Model {
    let m = this.models.get(art);
    if (!m) {
      m = new Model(this.gpu, art);
      this.models.set(art, m);
    }
    return m;
  }

  has(art: HTMLCanvasElement): boolean {
    return this.models.has(art);
  }

  /** Forgets every solid that is not made from one of these drawings (another piece set was chosen). */
  keep(arts: ReadonlySet<HTMLCanvasElement>): void {
    for (const [art, m] of this.models) {
      if (arts.has(art)) continue;
      m.free();
      this.models.delete(art);
    }
  }

  /** Runs something that touches the graphics card outside of a drawing. */
  apart<T>(fn: () => T): T {
    return this.guard(fn);
  }

  private guard<T>(fn: () => T): T {
    const gl = this.gpu.gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.blendEquation(gl.FUNC_ADD);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.frontFace(gl.CCW);
    try {
      return fn();
    } finally {
      this.gpu.release();
    }
  }

  /** One triangle over the current target. */
  private fill(): void {
    const gl = this.gpu.gl;
    if (!this.empty || this.emptyEra !== this.gpu.era) {
      this.empty = gl.createVertexArray();
      this.emptyEra = this.gpu.era;
    }
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private quad(): void {
    const gl = this.gpu.gl;
    if (!this.empty || this.emptyEra !== this.gpu.era) {
      this.empty = gl.createVertexArray();
      this.emptyEra = this.gpu.era;
    }
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private pictures(moon: boolean): void {
    const gl = this.gpu.gl;
    if (this.made !== this.gpu.era) {
      this.noise.resize(512, 512).begin();
      this.noiseGen.use();
      this.fill();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.noise.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      this.made = this.gpu.era;
      if (moon) return;
    }
    if (moon && this.madeMoon !== this.gpu.era) {
      this.moon.resize(768, 768).begin();
      this.moonGen.use().bind('uNoise', this.noise.texture!);
      this.fill();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.moon.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.madeMoon = this.gpu.era;
    }
  }

  // ------------------------------------------------------------------
  // A whole scene
  // ------------------------------------------------------------------

  /** Draws the scene into a Pixi texture of `w` by `h` pixels. Returns what the camera sees, for things that follow the picture. */
  draw(s: Scene, out: Texture, w: number, h: number, detail: Detail): View | null {
    if (!this.gpu.usable) return null;
    const now = performance.now();
    const b = BUDGET[detail];
    // Frames that come too slowly lower the inner resolution, once and for all.
    const gap = now - this.lastDraw;
    this.lastDraw = now;
    if (gap > 24 && gap < 200) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 9 && this.pace > 0.5) {
      this.pace *= 0.8;
      this.slowFrames = 0;
    }
    return this.guard(() => this.paint(s, this.gpu.textureOf(out), w, h, b));
  }

  private paint(s: Scene, outTex: WebGLTexture, W: number, H: number, b: Budget): View {
    const gl = this.gpu.gl;
    this.pictures(false);
    if (s.sky.mode === SKY_MOON && this.madeMoon !== this.gpu.era) this.pictures(true);
    const w = Math.max(16, Math.round(W * b.scale * this.pace));
    const h = Math.max(16, Math.round(H * b.scale * this.pace));
    const v = s.camera.solve(w / h, s.time);

    // The main light's view: shadows.
    const key = s.key;
    const toKey = norm(sub(key.to, key.at));
    const reach = len(sub(key.to, key.at));
    const lf = frameOf(toKey, Math.abs(toKey[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0]);
    const lt = Math.tan(deg(key.outer)) * 1.05;
    const lightM = multiply(mat4(), perspective(mat4(), lt, lt, Math.max(0.3, reach - 5), reach + 7), viewFrom(mat4(), key.at, lf.right, lf.up, lf.back));
    const shadows = b.shadow > 0 && dot(key.color, [1, 1, 1]) > 0.01 && s.actors.some((a) => a.visible && a.casts);
    if (shadows) {
      this.shadow.resize(b.shadow, b.shadow).begin();
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      this.depth.use().set({ uViewProj: lightM }).bind('uNoise', this.noise.texture!);
      for (const a of s.actors) if (a.visible && a.casts) this.shape(this.depth, a);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.DEPTH_TEST);
    }

    // The sky, on its own: it is the backdrop, and what distance fades into.
    this.back.resize(w * 0.5, h * 0.5).begin();
    this.drawSky(s, v, false);
    this.fill();

    const pts = s.points.slice(0, 8);
    const light = (eye: Vec3, tw: number, th: number): Record<string, Value> => ({
      uEye: eye,
      uKeyPos: key.at,
      uKeyDir: toKey,
      uKeyCol: key.color,
      uKeyCone: [Math.cos(deg(key.inner)), Math.cos(deg(key.outer))],
      uShadowM: lightM,
      uShadowK: [1 / b.shadow, key.soft, shadows ? 1 : 0],
      uRimDir: flat3(s.rims.map((r) => r.dir)),
      uRimCol: flat3(s.rims.map((r) => r.color)),
      uSky: s.ambient.sky,
      uGround: s.ambient.ground,
      uPt: pts.length ? pts.flatMap((p) => [...p.at, p.reach]) : [0, 0, 0, 1],
      uPtCol: pts.length ? flat3(pts.map((p) => p.color)) : [0, 0, 0],
      uPtN: pts.length,
      uEnv: s.studio,
      uInvRes: [1 / tw, 1 / th],
      uFog: [s.fog.density, s.fog.start],
      uFocus: [v.focus, s.camera.blur],
      uTime: s.time,
    });
    const shadowTex = shadows ? this.shadow.depth! : this.gpu.noShadow();

    // What the polished floor shows: the same scene from below.
    const floor = s.floor;
    const mirrored = !!floor && floor.mirror > 0.01 && b.mirror > 0;
    if (mirrored) {
      const mw = Math.round(w * b.mirror), mh = Math.round(h * b.mirror);
      const m = mat4();
      m[5] = -1;
      m[13] = 2 * floor.y;
      const mv: View = { ...v, eye: [v.eye[0], 2 * floor.y - v.eye[1], v.eye[2]], view: multiply(mat4(), v.view, m), both: multiply(mat4(), v.both, m) };
      this.mirror.resize(mw, mh).begin();
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.drawSky(s, v, true);
      this.fill();
      gl.enable(gl.DEPTH_TEST);
      gl.frontFace(gl.CW);
      this.drawActors(s, mv, light(mv.eye, mw, mh), shadowTex);
      gl.frontFace(gl.CCW);
      this.drawAir(s, mv);
      gl.disable(gl.DEPTH_TEST);
    }

    // The scene itself.
    this.scene.resize(w, h).begin();
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.copy.use().set({ uGain: [1, 0.5 + 0.5 * Math.min(1, s.camera.blur)], uTurned: 0 }).bind('uTex', this.back.texture!);
    this.fill();
    gl.enable(gl.DEPTH_TEST);
    const lit = light(v.eye, w, h);
    if (floor) this.drawFloor(s, v, lit, shadowTex, mirrored);
    this.drawActors(s, v, lit, shadowTex);
    this.drawAir(s, v);
    gl.disable(gl.DEPTH_TEST);
    this.scene.end();
    const shot = this.scene.texture!;

    // The lens: out of focus, glow, streaks.
    const blurred = s.camera.blur > 0.02 && b.taps > 0;
    if (blurred) {
      this.soft.resize(w * 0.5, h * 0.5).begin();
      this.focus.use().set({ uTexel: [1 / w, 1 / h], uRadius: Math.min(w, h) * 0.028, uTaps: b.taps, uTurned: 0 }).bind('uTex', shot);
      this.fill();
    }
    let tw = w, th = h;
    let from = shot;
    let levels = 0;
    for (let i = 0; i < b.glow; i++) {
      const t = (this.glow[i] ??= new Target(this.gpu, { hdr: true }));
      const nw = Math.max(2, Math.round(tw / 2)), nh = Math.max(2, Math.round(th / 2));
      t.resize(nw, nh).begin();
      this.down.use().set({ uTexel: [1 / tw, 1 / th], uKnee: [s.lens.threshold, i === 0 ? 1 : 0], uTurned: 0 }).bind('uTex', from);
      this.fill();
      from = t.texture!;
      tw = nw;
      th = nh;
      levels++;
    }
    const rayed = s.lens.rays > 0.001 && !!s.lens.raysFrom && levels > 1;
    if (rayed) {
      const p = onScreen(v, s.lens.raysFrom!);
      const t = this.glow[1];
      this.streaks.resize(t.width, t.height).begin();
      this.rays.use().set({ uFrom: [p.x, 1 - p.y], uDecay: s.lens.raysDecay, uTurned: 0 }).bind('uTex', t.texture!);
      this.fill();
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = levels - 2; i >= 0; i--) {
      const small = this.glow[i + 1];
      this.glow[i].begin();
      this.up.use().set({ uTexel: [1 / small.width, 1 / small.height], uGain: 0.82, uTurned: 0 }).bind('uTex', small.texture!);
      this.fill();
    }
    gl.disable(gl.BLEND);

    const L = s.lens;
    this.outlet.begin(outTex, W, H);
    this.final.use().set({
      uTurned: 1,
      uLens: [L.bloom / Math.max(1, levels - 1.5), blurred ? 1 : 0, rayed ? L.rays : 0, L.exposure],
      uLook: [L.vignette, L.fringe, L.grain, L.negative],
      uGrade: [L.film, L.saturation, L.contrast, L.foot],
      uShadowTint: L.shadows,
      uLightTint: L.lights,
      uVeil: L.veil,
      uRush: [L.rush[0], 1 - L.rush[1], L.rush[2]],
      uTime: s.time,
      uAspect: W / H,
      uAlpha: 1,
    });
    this.final.bind('uScene', shot).bind('uSoft', blurred ? this.soft.texture! : this.gpu.white()).bind('uBloom', this.glow[0].texture!).bind('uRays', rayed ? this.streaks.texture! : this.gpu.white()).bind('uNoise', this.noise.texture!);
    this.fill();
    return v;
  }

  private drawSky(s: Scene, v: View, mirrored: boolean): void {
    const k = s.sky;
    const { right, up, back } = v.frame;
    const m = mirrored ? -1 : 1;
    this.sky.use().set({
      uTurned: 0,
      uTime: s.time,
      uCamera: [right[0], right[1] * m, right[2], up[0], up[1] * m, up[2], back[0], back[1] * m, back[2]],
      uTan: v.tan,
      uShift: v.shift,
      uMode: k.mode,
      uA: k.a,
      uB: k.b,
      uC: k.c,
      uSkyK: [k.smoke, k.stars, k.light, k.extra],
      uSun: [...k.sun, k.size],
      uHorizon: k.horizon,
    });
    this.sky.bind('uNoise', this.noise.texture!).bind('uMoon', this.madeMoon === this.gpu.era ? this.moon.texture! : this.gpu.white());
  }

  private drawFloor(s: Scene, v: View, light: Record<string, Value>, shadow: WebGLTexture, mirrored: boolean): void {
    const f = s.floor!;
    const lamps = s.lamps.filter((l) => l.level > 0.002).slice(0, 10);
    const pad = <T>(list: T[], n: number, none: T): T[] => [...list, ...Array<T>(Math.max(0, n - list.length)).fill(none)].slice(0, n);
    const rings = pad(s.rings.filter((r) => r.level > 0.002), 4, { x: 0, z: 0, radius: 0, color: [0, 0, 0] as Vec3, level: 0 });
    this.floor.use().set(light).set({
      uViewProj: v.both,
      uReach: f.board ? 4.2 : 60,
      uBase: [0, f.y, 0],
      uKind: [f.board ? 1 : 0, f.picture ? 1 : 0, mirrored ? f.mirror : 0, f.rough],
      uPale: f.pale,
      uDeep: f.deep,
      uFlat: f.flat,
      uLamp: lamps.length ? lamps.flatMap((l) => [l.x, l.z, l.level, l.spill]) : [0, 0, 0, 0],
      uLampCol: lamps.length ? flat3(lamps.map((l) => l.color)) : [0, 0, 0],
      uLampN: lamps.length,
      uPool: [s.pool.x, s.pool.z, s.pool.radius, s.pool.level],
      uPoolCol: s.pool.color,
      uRing: rings.flatMap((r) => [r.x, r.z, r.radius, r.level]),
      uRingCol: flat3(rings.map((r) => r.color)),
      uShade: pad(s.shades, 4, [0, 0, 0]).flat(),
      uCracks: f.cracks,
      uGlint: f.glint,
    });
    this.floor.bind('uShadow', shadow).bind('uBg', this.back.texture!).bind('uNoise', this.noise.texture!);
    this.floor.bind('uBoard', f.picture ?? this.gpu.white()).bind('uMirror', mirrored ? this.mirror.texture! : this.gpu.white());
    this.ground.draw();
  }

  /** Model, turn and pieces of one solid. */
  private shape(p: Program, a: Actor): void {
    const m = a.matrix(mat4());
    p.set({
      uModel: m,
      uTurn: turnOf(a.turn),
      uChunked: a.debris ? 1 : 0,
      uBurn: [a.burn * 1.12 - 0.02, a.burnEdge, a.burnSeed, a.burn > 0 ? 1 : 0],
      uCut: a.cut ? [a.cut.nx, a.cut.ny, a.cut.c, 1] : [0, 0, 0, 0],
      uBend: a.bend,
    });
    if (a.debris) p.bind('uChunks', a.debris.upload());
    else p.bind('uChunks', this.gpu.white());
    (a.debris ? a.debris.mesh : a.model.mesh).draw();
  }

  private drawActors(s: Scene, v: View, light: Record<string, Value>, shadow: WebGLTexture): void {
    if (!s.actors.some((a) => a.visible)) return;
    this.solid.use().set(light).set({ uViewProj: v.both, uDirect: 0, uFade: 1, uGlass: 0 });
    for (const a of s.actors) {
      if (!a.visible || a.burn >= 1) continue;
      this.solid.set({
        uMat: [a.bump, a.rough, a.side, a.back],
        uFlat: a.flat,
        uTint: a.tint,
        uGlow: [...a.glow, a.glowRim],
        uHeat: [...a.heat, a.heatK],
        uBurnCol: a.burnColor,
        uCore: a.core,
        uArtUv: a.model.artUv,
        uSheer: a.sheer,
      });
      this.solid.bind('uArt', a.model.artTexture).bind('uRelief', a.model.reliefTexture).bind('uNoise', this.noise.texture!);
      this.solid.bind('uShadow', shadow).bind('uBg', this.back.texture!);
      this.shape(this.solid, a);
    }
  }

  /** Fire, ribbons and motes: things that hide, smoke that covers, light that adds. */
  private drawAir(s: Scene, v: View): void {
    const gl = this.gpu.gl;
    const motes = s.motes.build(v.eye);
    const some = (from: number, n: number) => {
      if (!n) return;
      this.mote.use().set({ uView: v.view, uProj: v.proj, uFocus: [v.focus, s.camera.blur], uBokeh: 1, uTime: s.time }).bind('uNoise', this.noise.texture!);
      this.sparks.draw(motes.data.subarray(from * MOTE_FLOATS, (from + n) * MOTE_FLOATS), n);
    };
    some(0, motes.things);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if (motes.smoke) {
      // Smoke is as blurred as whatever it hangs in front of: the last channel stays.
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      some(motes.things, motes.smoke);
    }
    // Light adds up, and is sharp in front of a blurred background.
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquationSeparate(gl.FUNC_ADD, gl.MIN);
    for (const a of s.actors) {
      const f = a.fire;
      if (!f || f.power < 0.01 || !a.visible) continue;
      const box = a.model.box;
      this.flame.use().set({
        uModel: a.matrix(mat4()),
        uViewProj: v.both,
        uBox: [-1.15, box.foot - 0.13, 1.15, box.top + f.height * 1.25 + 0.2],
        uTime: s.time,
        uOuter: f.outer,
        uInner: f.inner,
        uFoot: box.foot,
        uSeed: f.seed,
        uWind: f.wind,
      });
      this.flame.bind('uRelief', a.model.reliefTexture).bind('uNoise', this.noise.texture!);
      for (const front of [0, 1]) {
        this.flame.set({ uDepth: front ? 1.25 : -1.25, uFire: [f.power, f.height, f.threads, front] });
        this.quad();
      }
    }
    const strips = s.ribbons.build();
    if (strips.count) {
      this.ribbon.use().set({ uView: v.view, uProj: v.proj, uTime: s.time }).bind('uNoise', this.noise.texture!);
      this.strips.draw(strips.data, strips.count);
    }
    some(motes.things + motes.smoke, motes.lights);
    gl.blendEquation(gl.FUNC_ADD);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // ------------------------------------------------------------------
  // One solid over the flat board
  // ------------------------------------------------------------------

  /** Half the side of the picture `piece` draws, in sizes of the piece. */
  static readonly SPAN = 0.86;
  /** Distance of the eye, in sizes of the piece. */
  static readonly EYE = 3.4;

  /** Draws one solid, seen as on the board, into a square texture of `px` pixels. */
  piece(model: Model, look: PieceLook, out: Texture, px: number): void {
    if (!this.gpu.usable) return;
    this.guard(() => {
      const gl = this.gpu.gl;
      this.pictures(false);
      const n = look.from ? Math.max(1, Math.round(look.samples ?? 1)) : 1;
      this.lightPiece(model, look);
      this.single.resize(px, px);
      if (n === 1) {
        this.single.begin();
        this.poseSolid(model, look.turn, look.thick);
        this.single.endInto(this.outlet, this.gpu.textureOf(out));
        return;
      }
      // Several moments of the turn on top of each other, each with its share of the light.
      const target = this.gpu.textureOf(out);
      this.outlet.begin(target, px, px);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (let i = 0; i < n; i++) {
        this.solid.use();
        this.bindPiece(model);
        this.single.begin();
        this.poseSolid(model, slerp(look.from!, look.turn, (i + 0.5) / n), look.thick);
        this.single.end();
        this.outlet.begin(target, px, px);
        gl.enable(gl.BLEND);
        gl.blendColor(0, 0, 0, 1 / n);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE);
        this.raw.use().set({ uTurned: 0 }).bind('uTex', this.single.texture!);
        this.fill();
        gl.disable(gl.BLEND);
      }
    });
  }

  private bindPiece(model: Model): void {
    this.solid.bind('uArt', model.artTexture).bind('uRelief', model.reliefTexture).bind('uNoise', this.noise.texture!);
    this.solid.bind('uShadow', this.gpu.noShadow()).bind('uBg', this.gpu.white()).bind('uChunks', this.gpu.white());
  }

  /** The light over the board, for a solid in the air. */
  private lightPiece(model: Model, look: PieceLook): void {
    const tan = Painter.SPAN / Painter.EYE;
    const proj = perspective(mat4(), tan, tan, 1, 8);
    // Upside down, the way Pixi keeps its pictures.
    proj[5] = -proj[5];
    const eye: Vec3 = [0, 0, Painter.EYE];
    const both = multiply(mat4(), proj, viewFrom(mat4(), eye, [1, 0, 0], [0, 1, 0], [0, 0, 1]));
    const L = look.light;
    this.solid.use().set({
      uViewProj: both,
      uChunked: 0,
      uBurn: look.burn ? [look.burn.k, 0.09, look.burn.seed, 1] : [0, 0, 0, 0],
      uCut: [0, 0, 0, 0],
      uDirect: 1,
      uFade: 1,
      uGlass: 0,
      uFlat: look.flat,
      uMat: [0.9, 0.4, 0.6, 0.62],
      uTint: [1, 1, 1],
      uGlow: [look.rim[0] * 0.05, look.rim[1] * 0.05, look.rim[2] * 0.05, 1],
      uHeat: [...(look.heat ?? [1, 1, 1]), look.heatK ?? 0],
      uBurnCol: look.burn?.color ?? [0, 0, 0],
      uCore: look.core ?? [0.03, 0.03, 0.03],
      uArtUv: model.artUv,
      uBend: [0, 0],
      uSheer: 0,
      uEye: eye,
      uKeyPos: [-2.6, 3.6, 5.4],
      uKeyDir: norm([2.6, -3.6, -5.4]),
      uKeyCol: scale([1.02, 1, 0.97], 1.15 * L),
      uKeyCone: [0.2, 0.1],
      uShadowM: both,
      uShadowK: [1, 1, 0],
      uRimDir: flat3([norm([-0.75, 0.5, -0.45]), norm([0.8, -0.35, -0.4])]),
      uRimCol: flat3([scale([0.75, 0.85, 1.05], 0.8 * L), scale(look.rim, 0.75)]),
      uSky: scale([0.5, 0.52, 0.58], 0.62 * L),
      uGround: scale([0.34, 0.33, 0.34], 0.5 * L),
      uPt: [0, 0, 0, 1],
      uPtCol: [0, 0, 0],
      uPtN: 0,
      uEnv: scale([0.85, 0.92, 1.1], 0.85 * L),
      uInvRes: [1, 1],
      uFog: [0, 99],
      uFocus: [Painter.EYE, 0],
    });
    this.bindPiece(model);
  }

  /** How far the viewer is from the board while something breaks on it, in sizes of the piece. */
  static readonly HIGH = 5;

  /**
   * A piece in fragments over the flat board, with their shadows on it, into a
   * square texture that covers `span` sizes of the piece each way.
   */
  crumbs(model: Model, debris: Debris, look: PieceLook, out: Texture, px: number, span: number, soft: number): void {
    if (!this.gpu.usable) return;
    this.guard(() => {
      const gl = this.gpu.gl;
      this.pictures(false);
      const eye: Vec3 = [0, 0, Painter.HIGH];
      const tan = span / Painter.HIGH;
      const proj = perspective(mat4(), tan, tan, 0.5, 12);
      proj[5] = -proj[5];
      const both = multiply(mat4(), proj, viewFrom(mat4(), eye, [1, 0, 0], [0, 1, 0], [0, 0, 1]));
      const m = mat4();
      m[10] = look.thick / 2;
      // Its face lies where the drawing was; the board is one thickness under it.
      m[14] = -look.thick / 2;
      const ground = -look.thick;
      const turn = turnOf(quat());
      const chunks = debris.upload();
      this.crumb.resize(px, px).begin();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.frontFace(gl.CW);
      // The light is not a point: a few shadows from around its middle make one soft one.
      gl.depthFunc(gl.LESS);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = 0; i < soft; i++) {
        const a = i * 2.39996, r = soft > 1 ? 0.16 * Math.sqrt((i + 0.5) / soft) : 0;
        const x = BOARD_LIGHT[0] + Math.cos(a) * r, y = BOARD_LIGHT[1] + Math.sin(a) * r;
        // Everything falls onto the board along the light; each shadow lies a hair over the one before.
        const at = ground + i * 0.0016;
        const flat = mat4();
        flat[8] = -x;
        flat[9] = -y;
        flat[10] = 0;
        flat[12] = x * ground;
        flat[13] = y * ground;
        flat[14] = at;
        this.shade.use().set({ uViewProj: multiply(mat4(), both, flat), uModel: m, uTurn: turn, uChunked: 1, uBend: [0, 0], uShade: [look.light * 0.5 / soft, ground, 1.5, 1] }).bind('uChunks', chunks);
        debris.mesh.draw();
      }
      gl.disable(gl.BLEND);
      gl.depthFunc(gl.LEQUAL);
      this.lightPiece(model, look);
      this.solid.set({ uViewProj: both, uShadowM: both, uEye: eye, uChunked: 1, uModel: m, uTurn: turn }).bind('uChunks', chunks);
      debris.mesh.draw();
      gl.frontFace(gl.CCW);
      gl.disable(gl.DEPTH_TEST);
      this.crumb.endInto(this.outlet, this.gpu.textureOf(out));
    });
  }

  private poseSolid(model: Model, q: Quat, thick: number): void {
    const gl = this.gpu.gl;
    const m = mat4();
    const cols = turnOf(q);
    for (let i = 0; i < 3; i++) {
      m[i] = cols[i];
      m[4 + i] = cols[3 + i];
      m[8 + i] = (cols[6 + i] * thick) / 2;
    }
    // The face lies in the plane of the board while it looks at the viewer: the size does not jump at take-off.
    m[14] = (-thick / 2) * Math.abs(cols[8]);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.frontFace(gl.CW);
    this.solid.set({ uModel: m, uTurn: cols });
    model.mesh.draw();
    gl.frontFace(gl.CCW);
    gl.disable(gl.DEPTH_TEST);
  }

  /**
   * The shadow of a solid at `height` (sizes of the piece) over the flat board,
   * into a square texture of `px` pixels that covers `span` sizes each way.
   */
  shadowOf(model: Model, look: { turn: Quat; thick: number; height: number; soft: number; dark: number; ray: Vec3 }, out: Texture, px: number, span: number): void {
    if (!this.gpu.usable) return;
    this.guard(() => {
      const t = turnOf(look.turn);
      this.outlet.begin(this.gpu.textureOf(out), px, px);
      // Rows of the turn: from the board back into the solid.
      this.cast.use().set({
        uTurned: 1,
        uBack: [t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]],
        uRay: look.ray,
        uAt: [0, 0, look.height],
        uSpan: [span, span],
        uSoft: [look.soft, look.dark],
        uThick: look.thick / 2,
      });
      this.cast.bind('uRelief', model.reliefTexture);
      this.fill();
    });
  }
}

export type { Mat4 };
