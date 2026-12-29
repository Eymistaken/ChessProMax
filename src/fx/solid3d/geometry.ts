/**
 * Solids from outlines: a flat shape gets a front, a back and walls all the
 * way around, or breaks into pieces that are solids of their own.
 *
 * The picture lies in the x/y plane, one unit wide, its middle at the origin;
 * z is -1 at the back and 1 at the front (the shader scales it to the real
 * thickness, so one solid can be thin on the board and thick in a close-up).
 */
import { earcut } from 'pixi.js';
import { loopArea, type Loop, type Shape } from './contour.ts';

/** x, y, z, normal x, y, z, texture u, v, surface, piece. */
export const STRIDE = 10;

export const FACE = 0;
/** The outside wall. */
export const WALL = 1;
/** Where it broke. */
export const BREAK = 2;

export interface SolidGeometry {
  verts: Float32Array;
  index: Uint32Array;
}

/** One piece of a broken solid: its middle and the point it grew around (local units), and its share of the area. */
export interface Chunk {
  x: number;
  y: number;
  sx: number;
  sy: number;
  area: number;
}

/** What starts at a point of an outline, other than the number of the cut it runs along. */
const OUTSIDE = -1;
/** From the outline to a hole and back: there is nothing to see. */
const SLIT = -2;

/** A point of an outline: position (pixels), outward normal (y down), and what the edge that starts here is. */
interface Rim {
  x: number;
  y: number;
  nx: number;
  ny: number;
  cut: number;
}

const CORNER = 0.6;

/**
 * Gives every point of a loop its outward normal. Gentle turns are smooth; a
 * real corner is rounded over a short stretch, so long straight walls stay flat.
 */
export function rimOf(loop: Loop, round: number): Rim[] {
  const n = loop.length / 2;
  const out: Rim[] = [];
  const dir = (i: number) => {
    const a = ((i % n) + n) % n, b = (a + 1) % n;
    const dx = loop[b * 2] - loop[a * 2], dy = loop[b * 2 + 1] - loop[a * 2 + 1];
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l, l };
  };
  for (let i = 0; i < n; i++) {
    const p = dir(i - 1), q = dir(i);
    const x = loop[i * 2], y = loop[i * 2 + 1];
    // The solid is on the right of the way around: out is on the left.
    let nx = p.y + q.y, ny = -(p.x + q.x);
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) (nx = q.y), (ny = -q.x);
    else (nx /= l), (ny /= l);
    const turn = Math.acos(Math.max(-1, Math.min(1, p.x * q.x + p.y * q.y)));
    if (turn < CORNER) {
      out.push({ x, y, nx, ny, cut: OUTSIDE });
      continue;
    }
    const rp = Math.min(round, p.l * 0.4), rq = Math.min(round, q.l * 0.4);
    out.push({ x: x - p.x * rp, y: y - p.y * rp, nx: p.y, ny: -p.x, cut: OUTSIDE });
    out.push({ x, y, nx, ny, cut: OUTSIDE });
    out.push({ x: x + q.x * rq, y: y + q.y * rq, nx: q.y, ny: -q.x, cut: OUTSIDE });
  }
  return out;
}

class Builder {
  v: number[] = [];
  i: number[] = [];
  size: number;

  constructor(size: number) {
    this.size = size;
  }

  private put(x: number, y: number, z: number, nx: number, ny: number, nz: number, kind: number, chunk: number): number {
    const u = x / this.size, v = y / this.size;
    this.v.push(u - 0.5, 0.5 - v, z, nx, -ny, nz, u, v, kind, chunk);
    return this.v.length / STRIDE - 1;
  }

  /**
   * Front and back of a shape with holes. The triangulation leaves out points
   * that lie exactly on a line, but the walls use them all, and the two would
   * no longer meet there. So it gets a `whole` outline with every point moved
   * outward by a hair, each by another one.
   */
  faces(rings: Rim[][], chunk: number, whole = false): void {
    const flat: number[] = [];
    const seen: number[] = [];
    const holes: number[] = [];
    for (const [k, r] of rings.entries()) {
      if (k > 0) holes.push(flat.length / 2);
      for (const [n, p] of r.entries()) {
        const hair = whole ? 0.0004 * (1 + ((n * 7) % 5)) : 0;
        flat.push(p.x, p.y);
        seen.push(p.x + p.nx * hair, p.y + p.ny * hair);
      }
    }
    const tri = earcut(seen, holes.length ? holes : undefined, 2);
    for (const side of [1, -1]) {
      const base = this.v.length / STRIDE;
      for (let k = 0; k < flat.length; k += 2) this.put(flat[k], flat[k + 1], side, 0, 0, side, FACE, chunk);
      for (let k = 0; k < tri.length; k += 3) {
        const [a, b, c] = [tri[k], tri[k + 1], tri[k + 2]];
        const area = (seen[b * 2] - seen[a * 2]) * (seen[c * 2 + 1] - seen[a * 2 + 1]) - (seen[c * 2] - seen[a * 2]) * (seen[b * 2 + 1] - seen[a * 2 + 1]);
        // Counter-clockwise as seen from its own side (the picture's y points down).
        if (area * side < 0) this.i.push(base + a, base + b, base + c);
        else this.i.push(base + a, base + c, base + b);
      }
    }
  }

  private wall(p: { x: number; y: number }, q: { x: number; y: number }, a: { nx: number; ny: number }, b: { nx: number; ny: number }, kind: number, chunk: number): void {
    const p1 = this.put(p.x, p.y, 1, a.nx, a.ny, 0, kind, chunk);
    const p0 = this.put(p.x, p.y, -1, a.nx, a.ny, 0, kind, chunk);
    const q1 = this.put(q.x, q.y, 1, b.nx, b.ny, 0, kind, chunk);
    const q0 = this.put(q.x, q.y, -1, b.nx, b.ny, 0, kind, chunk);
    this.i.push(p1, q1, p0, q1, q0, p0);
  }

  /** The outside of a ring. */
  walls(ring: Rim[], chunk: number): void {
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k], q = ring[(k + 1) % ring.length];
      if (p.cut !== OUTSIDE || Math.hypot(q.x - p.x, q.y - p.y) < 1e-4) continue;
      this.wall(p, q, p, q, WALL, chunk);
    }
  }

  /**
   * Where the ring was cut. A cut through several arms of a piece leaves them
   * joined by edges that run back and forth along it; a break is only there
   * where more of them run one way than the other.
   */
  breaks(ring: Rim[], cuts: readonly (readonly [number, number, number])[], chunk: number): void {
    const along = new Map<number, [number, number][]>();
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k], q = ring[(k + 1) % ring.length];
      if (p.cut < 0) continue;
      const [nx, ny] = cuts[p.cut];
      // The solid is on the right of the way around, so it runs along (-ny, nx).
      const from = -ny * p.x + nx * p.y, to = -ny * q.x + nx * q.y;
      const list = along.get(p.cut) ?? [];
      list.push([Math.min(from, to), Math.sign(to - from)], [Math.max(from, to), -Math.sign(to - from)]);
      along.set(p.cut, list);
    }
    for (const [id, list] of along) {
      const [nx, ny, c] = cuts[id];
      const at = (s: number) => ({ x: nx * c - ny * s, y: ny * c + nx * s });
      list.sort((a, b) => a[0] - b[0]);
      let level = 0;
      for (let k = 0; k < list.length - 1; k++) {
        level += list[k][1];
        if (level < 1 || list[k + 1][0] - list[k][0] < 1e-3) continue;
        this.wall(at(list[k][0]), at(list[k + 1][0]), { nx, ny }, { nx, ny }, BREAK, chunk);
      }
    }
  }

  done(): SolidGeometry {
    return { verts: new Float32Array(this.v), index: new Uint32Array(this.i) };
  }
}

/** The whole solid. `size`: width of the picture in pixels, `round`: how far a corner is rounded (pixels). */
export function solidGeometry(shapes: Shape[], size: number, round = size * 0.008): SolidGeometry {
  const b = new Builder(size);
  for (const s of shapes) {
    const rings = [s.outer, ...s.holes].map((l) => rimOf(l, round));
    b.faces(rings, 0, true);
    for (const r of rings) b.walls(r, 0);
  }
  return b.done();
}

/** A flat rectangle as a shape of one loop, clockwise on the screen. */
export function rectShape(x: number, y: number, w: number, h: number): Shape {
  return { outer: [x, y, x + w, y, x + w, y + h, x, y + h], holes: [] };
}

/**
 * One ring for a shape and its holes: from the left end of every hole a slit
 * leads to the next edge on its left. Cut into cells, a hole can then never
 * end up beside the outline it belongs in.
 */
function joinHoles(rings: Rim[][]): Rim[] {
  let out = rings[0];
  const left = (r: Rim[]) => r.reduce((m, p, i) => (p.x < r[m].x ? i : m), 0);
  const holes = rings.slice(1).map((r) => ({ r, i: left(r) })).sort((a, b) => a.r[a.i].x - b.r[b.i].x);
  for (const { r, i } of holes) {
    const h = r[i];
    let at = -1, x = -Infinity;
    for (let k = 0; k < out.length; k++) {
      const p = out[k], q = out[(k + 1) % out.length];
      if (p.cut === SLIT || p.y > h.y === q.y > h.y) continue;
      const hit = p.x + ((q.x - p.x) * (h.y - p.y)) / (q.y - p.y);
      if (hit <= h.x && hit > x) (x = hit), (at = k);
    }
    if (at < 0) continue;
    const p = out[at], q = out[(at + 1) % out.length];
    const t = (h.y - p.y) / (q.y - p.y);
    const gate = { x, y: h.y, nx: p.nx + (q.nx - p.nx) * t, ny: p.ny + (q.ny - p.ny) * t };
    const around = [...r.slice(i), ...r.slice(0, i)];
    out = [...out.slice(0, at + 1), { ...gate, cut: SLIT }, ...around, { ...h, cut: SLIT }, { ...gate, cut: p.cut }, ...out.slice(at + 1)];
  }
  return out;
}

/** Cuts a ring at line number `id`; keeps the side where `nx x + ny y <= c`. */
function clipRing(ring: Rim[], nx: number, ny: number, c: number, id: number): Rim[] {
  const out: Rim[] = [];
  const n = ring.length;
  for (let k = 0; k < n; k++) {
    const p = ring[k], q = ring[(k + 1) % n];
    const dp = nx * p.x + ny * p.y - c, dq = nx * q.x + ny * q.y - c;
    if (dp <= 0) out.push(p);
    if (dp <= 0 !== dq <= 0) {
      const t = dp / (dp - dq);
      out.push({
        x: p.x + (q.x - p.x) * t,
        y: p.y + (q.y - p.y) * t,
        nx: p.nx + (q.nx - p.nx) * t,
        ny: p.ny + (q.ny - p.ny) * t,
        cut: dp <= 0 ? id : p.cut,
      });
    }
  }
  return out;
}

const ringArea = (r: Rim[]): number => loopArea(r.flatMap((p) => [p.x, p.y]));

/**
 * Breaks a solid along the borders between `seeds` (x, y in pixels): every
 * chunk is what lies nearest to one seed. Each is a closed solid; the shader
 * moves them one by one.
 */
export function breakGeometry(shapes: Shape[], size: number, seeds: readonly (readonly [number, number])[], round = size * 0.008): { geometry: SolidGeometry; chunks: Chunk[] } {
  const b = new Builder(size);
  const chunks: Chunk[] = [];
  const rims = shapes.map((s) => joinHoles([s.outer, ...s.holes].map((l) => rimOf(l, round))));
  for (const [i, s] of seeds.entries()) {
    const cuts: [number, number, number][] = [];
    for (const [j, t] of seeds.entries()) {
      if (i === j) continue;
      const nx = t[0] - s[0], ny = t[1] - s[1];
      const l = Math.hypot(nx, ny);
      if (l < 1e-6) continue;
      cuts.push([nx / l, ny / l, (nx * (s[0] + t[0]) + ny * (s[1] + t[1])) / 2 / l]);
    }
    for (const whole of rims) {
      const ring = cuts.reduce((acc, [nx, ny, c], id) => (acc.length ? clipRing(acc, nx, ny, c, id) : acc), whole);
      if (ring.length < 3) continue;
      const area = ringArea(ring);
      // Slivers would only flicker.
      if (area < size * size * 0.00012) continue;
      let cx = 0, cy = 0;
      for (const p of ring) (cx += p.x), (cy += p.y);
      cx /= ring.length;
      cy /= ring.length;
      const id = chunks.length;
      chunks.push({ x: cx / size - 0.5, y: 0.5 - cy / size, sx: s[0] / size - 0.5, sy: 0.5 - s[1] / size, area: area / (size * size) });
      b.faces([ring], id);
      b.walls(ring, id);
      b.breaks(ring, cuts, id);
    }
  }
  return { geometry: b.done(), chunks };
}

/** Seeds for a break: spread evenly over the box, a little out of line, denser around a point when one is given. */
export function breakSeeds(box: { x0: number; y0: number; x1: number; y1: number }, count: number, rng: () => number, hit?: { x: number; y: number }): [number, number][] {
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  if (hit) {
    // Rings around the hit, finer near it, like a pane struck by a stone.
    const out: [number, number][] = [[hit.x, hit.y]];
    const R = Math.hypot(Math.max(hit.x - box.x0, box.x1 - hit.x), Math.max(hit.y - box.y0, box.y1 - hit.y));
    const rings = Math.max(3, Math.round(Math.sqrt(count) * 0.8));
    for (let r = 1; r <= rings; r++) {
      const n = Math.round((count / rings) * (0.7 + (0.6 * r) / rings));
      const rad = R * Math.pow(r / rings, 1.55);
      const turn = rng() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = turn + ((k + (rng() - 0.5) * 0.7) / n) * Math.PI * 2;
        const q = rad * (0.82 + 0.36 * rng());
        const x = hit.x + Math.cos(a) * q, y = hit.y + Math.sin(a) * q;
        if (x > box.x0 - w * 0.06 && x < box.x1 + w * 0.06 && y > box.y0 - h * 0.06 && y < box.y1 + h * 0.06) out.push([x, y]);
      }
    }
    return out;
  }
  const cols = Math.max(1, Math.round(Math.sqrt((count * w) / h)));
  const rows = Math.max(1, Math.round(count / cols));
  const out: [number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const odd = r % 2 ? 0.25 : -0.25;
      out.push([box.x0 + ((c + 0.5 + odd + (rng() - 0.5) * 0.7) / cols) * w, box.y0 + ((r + 0.5 + (rng() - 0.5) * 0.7) / rows) * h]);
    }
  }
  return out;
}

/** Half the width of a petal at `v` (0 at its foot, 1 at its tip), as a share of its length. */
export const leafWidth = (v: number): number => 0.36 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(v, 0.7))), 0.62) * (1 - 0.12 * Math.max(0, v - 0.86) * 7);

/** A petal: thin at its rim, with enough points inside to be curled (see uBend). */
export function leafGeometry(nu = 8, nv = 14): SolidGeometry {
  const v: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    const base = v.length / STRIDE;
    for (let j = 0; j <= nv; j++) {
      const t = 0.012 + (0.988 * j) / nv;
      const w = leafWidth(t);
      for (let i = 0; i <= nu; i++) {
        const u = (i / nu) * 2 - 1;
        // The tip has a shallow notch.
        const y = t - 0.045 * Math.pow(t, 8) * (1 - u * u) - 0.5;
        const x = u * w;
        const l = Math.hypot(u * 0.35, 1);
        v.push(x, y, side * (1 - u * u) * 0.9 + side * 0.1, (u * 0.35) / l, 0, side / l, x + 0.5, 0.5 - y, FACE, 0);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        if (side > 0) index.push(a, b, d, a, d, c);
        else index.push(a, d, b, a, c, d);
      }
    }
  }
  return { verts: new Float32Array(v), index: new Uint32Array(index) };
}
