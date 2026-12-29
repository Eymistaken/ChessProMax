import { Container, PerspectiveMesh, RenderTexture, Sprite, Texture } from 'pixi.js';
import { axisAngle, lin, qmul, quat, rotate, slerp, type Quat } from './solid3d/math.ts';
import type { Broken, Model } from './solid3d/model.ts';
import { BOARD_LIGHT, Painter } from './solid3d/painter.ts';
import { Debris } from './solid3d/scene.ts';

/** How a solid piece stands in space. Angles in radians; `scale` 1 = a piece standing on its square. */
export interface SolidPose {
  x: number;
  y: number;
  scale: number;
  /** Turn around the upright axis (a card flip). */
  ry: number;
  /** Nod toward or away from the viewer. */
  rx: number;
  /** Roll in the picture plane. */
  rz: number;
  /** Any other turn, before the three above. */
  turn?: Quat;
}

/** Corners (x, y) of a flat square slice of a turned piece, and how squarely it faces the viewer. */
export interface Slice {
  corners: [number, number, number, number, number, number, number, number];
  /** Depth of the slice's middle; larger is nearer. */
  depth: number;
}

/** The turn of a pose as one rotation (y up, the viewer on the positive z side). */
export function turnOf(p: Pick<SolidPose, 'rx' | 'ry' | 'rz' | 'turn'>): Quat {
  const q = qmul(axisAngle([0, 0, 1], -p.rz), qmul(axisAngle([1, 0, 0], -p.rx), axisAngle([0, 1, 0], p.ry)));
  return p.turn ? qmul(q, p.turn) : q;
}

/** How squarely the piece faces the viewer: 1 front, 0 side, -1 back. */
export function facing(p: Pick<SolidPose, 'rx' | 'ry' | 'rz' | 'turn'>): number {
  return rotate(turnOf(p), [0, 0, 1])[2];
}

/** Distance of the viewer, in sizes of the piece. */
const EYE = Painter.EYE;

/** Projects one slice (at depth `z`, in the piece's own space) of a piece of side `size`. */
export function projectSlice(p: SolidPose, size: number, z: number): Slice {
  const s = size * p.scale;
  const q = turnOf(p);
  const at = (u: number, v: number): [number, number, number] => {
    const [x, y, d] = rotate(q, [u, -v, z]);
    const k = EYE / (EYE - d);
    return [p.x + x * k * s, p.y - y * k * s, d * s];
  };
  const a = at(-0.5, -0.5), b = at(0.5, -0.5), c = at(0.5, 0.5), d = at(-0.5, 0.5);
  return { corners: [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]], depth: at(0, 0)[2] };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How much the solid still looks like the plain drawing on the board: all of it
 * while it stands there, so nothing jumps when it takes off or lands.
 */
export function flatness(p: SolidPose): number {
  const off = Math.acos(Math.max(-1, Math.min(1, facing(p))));
  return (1 - smooth(0.02, 0.45, off)) * (1 - smooth(1.0, 1.35, p.scale));
}

const shade = (color: number, k: number): number => {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (ch((color >> 16) & 255) << 16) | (ch((color >> 8) & 255) << 8) | ch(color & 255);
};

const shapes = new WeakMap<Texture, Texture>();

/** The outline of a drawing, filled with white (tint it). */
function silhouette(tex: Texture): Texture {
  let t = shapes.get(tex);
  if (t && !t.destroyed) return t;
  const src = (tex.source as unknown as { resource?: CanvasImageSource }).resource;
  if (!src) return tex;
  const c = document.createElement('canvas');
  c.width = Math.round(tex.frame.width);
  c.height = Math.round(tex.frame.height);
  const g = c.getContext('2d');
  if (!g) return tex;
  g.drawImage(src, tex.frame.x, tex.frame.y, c.width, c.height, 0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  t = Texture.from(c);
  shapes.set(tex, t);
  return t;
}

export interface SolidOptions {
  painter: Painter | null;
  model: Model | null;
  /** Thickness as a share of its size. */
  thickness?: number;
  /** Pictures that make up the blur of a fast turn (1: none). */
  blur?: number;
  /** Largest side of its picture in pixels. */
  maxPx?: number;
  /** Pixels per unit of the board at the closest the camera comes. */
  density?: number;
}

/**
 * A flat piece drawing as a solid object in the air over the board: a body with
 * a front, a back and walls all the way around, lit from above, with its shadow
 * on the board. Without the 3D stage (no WebGL2) it is a stack of plain
 * outlines behind the drawing, close enough to each other to look like one.
 */
export class SolidPiece extends Container {
  private readonly side: number;
  private readonly thick: number;
  private readonly tex: RenderTexture | null = null;
  private readonly body: Sprite | null = null;
  private readonly castTex: RenderTexture | null = null;
  /** Its shadow; lies on the board, so it has its own place in the tree. */
  readonly shadow: Sprite;
  private slices: PerspectiveMesh[] = [];
  private readonly px: number = 0;
  /** Colored light on the edges (a lit square under it). */
  edge = 0x3a3f4a;
  /** Heat: it glows in this color by this much. */
  heat = 0xffffff;
  heatK = 0;
  /** Eaten by fire from its edges in: 0 whole, 1 gone. */
  burn = 0;
  burnColor = 0xff6a1e;
  private readonly seed = Math.random();
  private last: Quat | null = null;

  private o: SolidOptions;

  constructor(texture: Texture, size: number, o: SolidOptions) {
    super();
    this.o = o;
    this.side = size;
    this.thick = o.thickness ?? 0.17;
    if (o.painter && o.model) {
      const want = 2 * Painter.SPAN * size * 2.4 * (o.density ?? 1);
      this.px = Math.max(128, Math.min(o.maxPx ?? 1024, Math.ceil(want / 64) * 64));
      this.tex = RenderTexture.create({ width: this.px, height: this.px });
      this.body = new Sprite(this.tex);
      this.body.anchor.set(0.5);
      this.addChild(this.body);
      this.castTex = RenderTexture.create({ width: CAST_PX, height: CAST_PX });
      this.shadow = new Sprite(this.castTex);
    } else {
      this.shadow = new Sprite(silhouette(texture));
      this.shadow.tint = 0x000000;
      // Close enough together that no gap shows, even at twice the size.
      const n = Math.max(6, Math.min(28, Math.round((this.thick * size * 2) / 1.2)));
      const outline = silhouette(texture);
      for (let i = 0; i < n; i++) {
        const m = new PerspectiveMesh({ texture: outline, verticesX: 4, verticesY: 4 });
        this.slices.push(m);
        this.addChild(m);
      }
      // The two faces carry the drawing.
      for (let i = 0; i < 2; i++) {
        const m = new PerspectiveMesh({ texture, verticesX: 5, verticesY: 5 });
        this.slices.push(m);
        this.addChild(m);
      }
    }
    this.shadow.anchor.set(0.5);
    this.shadow.alpha = 0;
  }

  /** Puts the piece in space. `light` (0..1.5) is how brightly it is lit. */
  pose(p: SolidPose, light = 1): void {
    if (this.destroyed) return;
    if (this.tex && this.body) {
      const turn = turnOf(p);
      const was = this.last ?? turn;
      this.last = turn;
      // The shutter is open for half of the time between two pictures.
      const by = 2 * Math.acos(Math.min(1, Math.abs(was[0] * turn[0] + was[1] * turn[1] + was[2] * turn[2] + was[3] * turn[3])));
      const samples = by > 0.05 && by < 1.2 ? Math.min(this.o.blur ?? 1, Math.ceil(by * 26)) : 1;
      this.o.painter!.piece(this.o.model!, { turn, from: samples > 1 ? slerp(was, turn, 0.45) : undefined, samples, thick: this.thick, flat: flatness(p), light, rim: lin(this.edge, 1.6 * light), heat: lin(this.heat, 2.2), heatK: this.heatK, burn: this.burn > 0 ? { k: this.burn, color: lin(this.burnColor, 3), seed: this.seed } : undefined }, this.tex, this.px);
      this.body.position.set(p.x, p.y);
      this.body.setSize(2 * Painter.SPAN * this.side * p.scale);
      return;
    }
    const f = facing(p);
    const lit = Math.abs(f);
    const n = this.slices.length - 2;
    this.slices.forEach((m, i) => {
      const face = i >= n;
      const z = face ? (i === n ? 0.5 : -0.5) : (i + 0.5) / n - 0.5;
      const { corners, depth } = projectSlice(p, this.side, z * this.thick);
      m.setCorners(...corners);
      m.zIndex = depth;
      m.visible = lit > 0.03 || !face;
      m.tint = face ? shade(0xffffff, Math.min(1, (0.3 + 0.7 * Math.pow(lit, 0.8)) * light)) : shade(this.edge, 0.7 * light);
    });
    this.sortableChildren = true;
  }

  /** Its shadow on the board under (x, y), from `height` squares up. */
  cast(p: SolidPose, x: number, y: number, height: number, dark = 0.62): void {
    const s = this.shadow;
    if (this.destroyed || s.destroyed) return;
    const h = Math.max(0, height);
    s.alpha = 1;
    if (this.castTex) {
      s.position.set(x, y);
      s.setSize(2 * CAST_SPAN * this.side);
      this.o.painter!.shadowOf(this.o.model!, { turn: turnOf(p), thick: this.thick, height: h, soft: 0.012 + 0.055 * h, dark: dark / (1 + 0.55 * h), ray: LIGHT }, this.castTex, CAST_PX, CAST_SPAN);
      return;
    }
    s.position.set(x - (LIGHT[0] / LIGHT[2]) * h * this.side, y + (LIGHT[1] / LIGHT[2]) * h * this.side);
    s.setSize(this.side * Math.max(0.12, Math.abs(facing(p))), this.side);
    s.alpha = (0.5 * dark) / (1 + 0.8 * h);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.destroyed) return;
    super.destroy(options ?? { children: true });
    if (!this.shadow.destroyed) this.shadow.destroy();
    this.tex?.destroy(true);
    this.castTex?.destroy(true);
  }
}

/** Light, heat and glow of a broken piece in one picture. */
export interface FragmentLook {
  /** 1 = still the plain drawing it was. */
  flat: number;
  light: number;
  /** What glows where it broke. */
  core: number;
  coreLight: number;
  heat?: number;
  heatK?: number;
}

/**
 * A piece that broke, over the flat board: pieces of its solid fly toward the
 * viewer, fall back, and lie there with their shadows. Needs the 3D stage.
 */
export class Fragments extends Container {
  readonly debris: Debris;
  private readonly tex: RenderTexture;
  private readonly px: number;
  private readonly soft: number;
  private readonly thick = 0.17;
  /** How far the picture reaches from the middle of the piece, in sizes of it. */
  private readonly span: number;
  private painter: Painter;
  private model: Model;

  constructor(painter: Painter, model: Model, broken: Broken, size: number, o: { span: number; density: number; maxPx: number; soft: number }) {
    super();
    this.painter = painter;
    this.model = model;
    this.span = o.span;
    this.soft = o.soft;
    this.debris = new Debris(painter.gpu, broken);
    this.debris.up = 2;
    this.debris.floor = 0;
    this.px = Math.max(128, Math.min(o.maxPx, Math.ceil((2 * o.span * size * o.density) / 64) * 64));
    this.tex = RenderTexture.create({ width: this.px, height: this.px });
    const body = new Sprite(this.tex);
    body.anchor.set(0.5);
    body.setSize(2 * o.span * size);
    this.addChild(body);
  }

  /** Moves everything on by `dt` seconds and draws it. */
  step(dt: number, look: FragmentLook): void {
    if (this.destroyed) return;
    this.debris.update(dt);
    this.painter.crumbs(this.model, this.debris, { turn: quat(), thick: this.thick, flat: look.flat, light: look.light, rim: lin(look.core, 0.5 * look.light + look.coreLight * 0.4), core: lin(look.core, look.coreLight), heat: lin(look.heat ?? 0xffffff, 2.2), heatK: look.heatK ?? 0 }, this.tex, this.px, this.span, this.soft);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.destroyed) return;
    super.destroy(options ?? { children: true });
    this.debris.free();
    this.tex.destroy(true);
  }
}

const CAST_PX = 224;
/** How far the shadow's picture reaches from the point under the piece, in squares. */
const CAST_SPAN = 1.9;
const LIGHT = BOARD_LIGHT;
