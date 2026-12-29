/**
 * One piece as a solid: its shape from the flat drawing, its art, the relief of
 * its surface. Made once per piece of a set and kept.
 */
import { insideLoop, simplifyLoop, toShapes, traceEdges, type Loop, type Shape } from './contour.ts';
import { breakGeometry, breakSeeds, leafGeometry, rectShape, solidGeometry, type Chunk } from './geometry.ts';
import { Mesh, type Gpu } from './gpu.ts';
import { reliefOf, type Relief } from './relief.ts';

/** Position, normal, texture, surface and piece (see STRIDE in geometry.ts). */
export const SOLID_LAYOUT = [3, 3, 2, 2] as const;

const RELIEF = 256;
/** Pictures larger than this are traced at this size: finer edges would not show. */
const TRACE = 512;

function pixels(src: CanvasImageSource, size: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

const smaller = (g: { verts: Float32Array; index: Uint32Array }, stride: number) => ({
  verts: g.verts,
  index: g.verts.length / stride < 65536 ? new Uint16Array(g.index) : g.index,
  layout: SOLID_LAYOUT,
});

/** A solid in pieces: one mesh, and where each piece of it was. */
export interface Broken {
  mesh: Mesh;
  chunks: Chunk[];
}

/** What an actor can be made of. */
export interface Body {
  readonly mesh: Mesh;
  readonly box: { left: number; right: number; foot: number; top: number };
  readonly artTexture: WebGLTexture;
  readonly reliefTexture: WebGLTexture;
  /** From the solid's picture (0..1 over its square) to the texture: scale x, y, offset x, y. */
  readonly artUv: readonly [number, number, number, number];
  shattered(count: number, hit?: { x: number; y: number }): Broken;
}

const WHOLE = [1, 1, 0, 0] as const;

export class Model implements Body {
  readonly artUv = WHOLE;
  readonly mesh: Mesh;
  /** Where the drawn piece lies in its picture (local units, y up): foot, top, sides. */
  readonly box: { left: number; right: number; foot: number; top: number };
  /** The outer edges, x and y in local units. */
  readonly outline: Loop[];
  private readonly shapes: Shape[];
  private readonly relief: Relief;
  private readonly size: number;
  private artTex: WebGLTexture | null = null;
  private reliefTex: WebGLTexture | null = null;
  private era = 0;
  private broken = new Map<number, Broken>();

  private gpu: Gpu;
  private art: HTMLCanvasElement;

  constructor(gpu: Gpu, art: HTMLCanvasElement) {
    this.gpu = gpu;
    this.art = art;
    const n = (this.size = Math.min(TRACE, art.width));
    const rgba = pixels(art, n);
    const alpha = new Uint8Array(n * n);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
    const loops = traceEdges(alpha, n, n).map((l) => simplifyLoop(l, (0.32 * n) / 512));
    this.shapes = toShapes(loops, n * n * 0.00006);
    this.mesh = new Mesh(gpu, smaller(solidGeometry(this.shapes, n), 10));
    this.relief = reliefOf(n === RELIEF ? rgba : pixels(art, RELIEF), RELIEF);
    let x0 = n, y0 = n, x1 = 0, y1 = 0;
    for (const s of this.shapes) {
      for (let i = 0; i < s.outer.length; i += 2) {
        x0 = Math.min(x0, s.outer[i]);
        x1 = Math.max(x1, s.outer[i]);
        y0 = Math.min(y0, s.outer[i + 1]);
        y1 = Math.max(y1, s.outer[i + 1]);
      }
    }
    if (!this.shapes.length) (x0 = y0 = 0), (x1 = y1 = n);
    this.box = { left: x0 / n - 0.5, right: x1 / n - 0.5, foot: 0.5 - y1 / n, top: 0.5 - y0 / n };
    this.outline = this.shapes.map((s) => s.outer.map((v, i) => (i % 2 ? 0.5 - v / n : v / n - 0.5)));
  }

  private upload(): void {
    if (this.era === this.gpu.era) return;
    this.era = this.gpu.era;
    this.artTex = this.gpu.texture({ image: this.art, mips: true, premultiply: true });
    this.reliefTex = this.gpu.texture({ width: this.relief.size, height: this.relief.size, data: this.relief.map, mips: true });
  }

  get artTexture(): WebGLTexture {
    this.upload();
    return this.artTex!;
  }

  get reliefTexture(): WebGLTexture {
    this.upload();
    return this.reliefTex!;
  }

  /** Whether it has been broken into `count` pieces already. */
  has(count: number): boolean {
    return this.broken.has(count);
  }

  /** The same solid in about `count` pieces (kept, so a second break costs nothing). */
  shattered(count: number): Broken {
    let b = this.broken.get(count);
    if (!b) {
      const n = this.size;
      const at = this.box;
      const box = { x0: (at.left + 0.5) * n, x1: (at.right + 0.5) * n, y0: (0.5 - at.top) * n, y1: (0.5 - at.foot) * n };
      const { geometry, chunks } = breakGeometry(this.shapes, n, breakSeeds(box, count, Math.random));
      b = { mesh: new Mesh(this.gpu, smaller(geometry, 10)), chunks };
      this.broken.set(count, b);
    }
    return b;
  }

  /** The solid cut in two through its middle; `a`: the direction of the cut (radians, y up; one of eight is taken). */
  cleft(a: number): Broken & { along: readonly [number, number] } {
    const i = ((Math.round(a / (Math.PI / 8)) % 8) + 8) % 8;
    const dir = [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)] as const;
    let b = this.broken.get(-1 - i);
    if (!b) {
      const n = this.size, at = this.box;
      const cx = ((at.left + at.right) / 2 + 0.5) * n, cy = (0.5 - (at.top + at.foot) / 2) * n;
      const nx = -dir[1] * n * 0.2, ny = -dir[0] * n * 0.2;
      const { geometry, chunks } = breakGeometry(this.shapes, n, [[cx + nx, cy + ny], [cx - nx, cy - ny]]);
      b = { mesh: new Mesh(this.gpu, smaller(geometry, 10)), chunks };
      this.broken.set(-1 - i, b);
    }
    return { ...b, along: dir };
  }

  /** Whether a point of the picture (local units) lies on the piece. */
  covers(x: number, y: number): boolean {
    return this.outline.some((l) => insideLoop(l, x, y));
  }

  free(): void {
    this.mesh.free();
    for (const b of this.broken.values()) b.mesh.free();
    this.broken.clear();
    if (this.era === this.gpu.era) {
      this.gpu.drop(this.artTex);
      this.gpu.drop(this.reliefTex);
    }
    this.artTex = this.reliefTex = null;
    this.era = 0;
  }
}

/** A pane with a picture on it that is no drawing (the screen as it was a moment ago). It can break. */
export class Pane implements Body {
  readonly mesh: Mesh;
  readonly box: { left: number; right: number; foot: number; top: number };
  readonly artUv: readonly [number, number, number, number];
  readonly reliefTexture: WebGLTexture;
  readonly artTexture: WebGLTexture;
  private gpu: Gpu;
  private shape: Shape;
  private made: Mesh[] = [];
  private own: boolean;

  /** `w` by `h`: its sides; the longer one is one unit. `picture`: a texture of somebody else, or a canvas to make one from. */
  constructor(gpu: Gpu, picture: WebGLTexture | HTMLCanvasElement, w: number, h: number) {
    this.gpu = gpu;
    this.own = picture instanceof HTMLCanvasElement;
    this.artTexture = picture instanceof HTMLCanvasElement ? gpu.texture({ image: picture, mips: true, premultiply: true }) : picture;
    const m = Math.max(w, h);
    const x = (1 - w / m) / 2, y = (1 - h / m) / 2;
    this.shape = rectShape(x * PANE, y * PANE, (w / m) * PANE, (h / m) * PANE);
    this.box = { left: x - 0.5, right: 0.5 - x, foot: y - 0.5, top: 0.5 - y };
    this.artUv = [m / w, m / h, -x * (m / w), -y * (m / h)];
    this.mesh = new Mesh(gpu, smaller(solidGeometry([this.shape], PANE, 0), 10));
    this.made.push(this.mesh);
    // Even all over: no relief, and far from any edge.
    this.reliefTexture = gpu.texture({ width: 1, height: 1, data: new Uint8Array([128, 128, 255, 255]) });
  }

  shattered(count: number, hit?: { x: number; y: number }): Broken {
    const o = this.shape.outer;
    const at = hit ? { x: (hit.x + 0.5) * PANE, y: (0.5 - hit.y) * PANE } : undefined;
    return this.along(breakSeeds({ x0: o[0], y0: o[1], x1: o[4], y1: o[5] }, count, Math.random, at));
  }

  /** Broken so that every one of these points (local units, y up) gets a piece of its own. */
  split(seeds: readonly (readonly [number, number])[]): Broken {
    return this.along(seeds.map(([x, y]) => [(x + 0.5) * PANE, (0.5 - y) * PANE] as const));
  }

  private along(seeds: readonly (readonly [number, number])[]): Broken {
    const { geometry, chunks } = breakGeometry([this.shape], PANE, seeds, 0);
    const mesh = new Mesh(this.gpu, smaller(geometry, 10));
    this.made.push(mesh);
    return { mesh, chunks };
  }

  free(): void {
    for (const m of this.made) m.free();
    this.gpu.drop(this.reliefTexture);
    if (this.own) this.gpu.drop(this.artTexture);
  }
}

const PANE = 1000;

/** A petal: a thin, curved leaf with a picture on both sides. Its foot is at the bottom of its picture. */
export class Leaf implements Body {
  readonly artUv = WHOLE;
  readonly mesh: Mesh;
  readonly box = { left: -0.36, right: 0.36, foot: -0.5, top: 0.5 };
  readonly artTexture: WebGLTexture;
  readonly reliefTexture: WebGLTexture;
  private gpu: Gpu;

  constructor(gpu: Gpu, art: HTMLCanvasElement) {
    this.gpu = gpu;
    this.mesh = new Mesh(gpu, smaller(leafGeometry(), 10));
    this.artTexture = gpu.texture({ image: art, mips: true, premultiply: true });
    this.reliefTexture = gpu.texture({ width: 1, height: 1, data: new Uint8Array([128, 128, 255, 255]) });
  }

  shattered(): Broken {
    return { mesh: this.mesh, chunks: [{ x: 0, y: 0, sx: 0, sy: 0, area: 1 }] };
  }

  free(): void {
    this.mesh.free();
    this.gpu.drop(this.artTexture);
    this.gpu.drop(this.reliefTexture);
  }
}
