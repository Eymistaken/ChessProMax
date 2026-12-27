import { Container, PerspectiveMesh, type Texture } from 'pixi.js';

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
}

/** Corners (x, y) of a flat square slice of a turned piece, and how squarely it faces the viewer. */
export interface Slice {
  corners: [number, number, number, number, number, number, number, number];
  /** Depth of the slice's middle; larger is nearer. */
  depth: number;
}

/** A piece seen exactly from its side would be a line of zero width, which no mesh can draw. */
const MIN_FACING = 0.035;

/**
 * The facing angle, nudged off the exact side view. The direction is kept, so a
 * turn that passes through it only skips a sliver.
 */
export function offEdge(angle: number): number {
  const c = Math.cos(angle);
  if (Math.abs(c) >= MIN_FACING) return angle;
  const near = Math.acos(MIN_FACING * (c < 0 ? -1 : 1));
  const turn = Math.PI * 2;
  const a = ((angle % turn) + turn) % turn;
  return a <= Math.PI ? near : turn - near;
}

/** How squarely the piece faces the viewer: 1 front, 0 side, -1 back. */
export function facing(p: Pick<SolidPose, 'rx' | 'ry'>): number {
  return Math.cos(p.ry) * Math.cos(p.rx);
}

/** Projects one slice (at depth `z`, in the piece's own space) of a piece of side `size`. */
export function projectSlice(p: SolidPose, size: number, z: number): Slice {
  const s = size * p.scale;
  const eye = s * 3.4;
  const ry = offEdge(p.ry);
  const cx = Math.cos(p.rx), sx = Math.sin(p.rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(p.rz), sz = Math.sin(p.rz);
  const at = (u: number, v: number): [number, number, number] => {
    const X = u * s, Y = v * s, Z = z * s;
    // Around the upright axis, then the nod, then the roll.
    const x1 = X * cy + Z * sy;
    const z1 = -X * sy + Z * cy;
    const y2 = Y * cx - z1 * sx;
    const z2 = Y * sx + z1 * cx;
    const k = eye / (eye - z2);
    return [p.x + (x1 * cz - y2 * sz) * k, p.y + (x1 * sz + y2 * cz) * k, z2];
  };
  const a = at(-0.5, -0.5), b = at(0.5, -0.5), c = at(0.5, 0.5), d = at(-0.5, 0.5);
  return { corners: [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]], depth: at(0, 0)[2] };
}

const shade = (color: number, k: number): number => {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (ch((color >> 16) & 255) << 16) | (ch((color >> 8) & 255) << 8) | ch(color & 255);
};

/**
 * A flat piece drawing as a solid object: slices of the same picture stacked in
 * depth and drawn in perspective. Seen from the side it shows a dark edge of
 * real thickness, and its face darkens as it turns away from the light, which
 * is what makes a turning piece read as an object and not as a squeezed picture.
 */
export class SolidPiece extends Container {
  private slices: PerspectiveMesh[] = [];
  private depths: number[] = [];
  private side: number;
  /** Colored light on the edge (a lit square under it); black keeps it dark. */
  edge = 0x3a3f4a;

  constructor(texture: Texture, size: number, opts: { slices?: number; thickness?: number } = {}) {
    super();
    this.side = size;
    const n = Math.max(2, opts.slices ?? 9);
    const t = opts.thickness ?? 0.11;
    for (let i = 0; i < n; i++) {
      const m = new PerspectiveMesh({ texture, verticesX: 5, verticesY: 5 });
      this.slices.push(m);
      this.depths.push((i / (n - 1) - 0.5) * t);
      this.addChild(m);
    }
  }

  /** Puts the piece in space. `light` (0..1.5) is how brightly it is lit. */
  pose(p: SolidPose, light = 1): void {
    const n = this.slices.length;
    const front = facing({ rx: p.rx, ry: offEdge(p.ry) }) >= 0;
    const lit = Math.abs(facing(p));
    this.slices.forEach((m, i) => {
      const { corners } = projectSlice(p, this.side, this.depths[i]);
      m.setCorners(...corners);
      // The slice nearest to the viewer is the face, the rest are the edge.
      const rank = front ? n - 1 - i : i;
      m.zIndex = -rank;
      m.tint = rank === 0 ? shade(0xffffff, Math.min(1, (0.3 + 0.7 * Math.pow(lit, 0.8)) * light)) : shade(this.edge, (0.45 + 0.55 * (1 - rank / n)) * light);
    });
    this.sortableChildren = true;
  }
}
