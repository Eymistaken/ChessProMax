/**
 * From a flat piece drawing to the outline of a solid: the edge of the picture
 * as closed loops with sub-pixel precision, and the distance of every pixel to
 * that edge. Plain arithmetic without a browser, so it can be tested.
 */

/** Closed loop of points, x0, y0, x1, y1, ... in pixels; the solid side is on the right (y down). */
export type Loop = number[];

/**
 * The edge of the picture where `alpha` crosses one half. Outer edges run
 * clockwise as seen on the screen, holes the other way around.
 */
export function traceEdges(alpha: ArrayLike<number>, w: number, h: number, half = 127.5): Loop[] {
  // One empty pixel all around closes every loop.
  const W = w + 2, H = h + 2;
  const a = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[(y + 1) * W + x + 1] = alpha[y * w + x] - half;
  for (let i = 0; i < W; i++) a[i] = a[(H - 1) * W + i] = -half;
  for (let i = 0; i < H; i++) a[i * W] = a[i * W + W - 1] = -half;
  // Crossings: 2 i on the way right from pixel i, 2 i + 1 on the way down.
  const next = new Int32Array(W * H * 2).fill(-1);
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const i = y * W + x;
      const tl = a[i], tr = a[i + 1], bl = a[i + W], br = a[i + W + 1];
      const code = (tl > 0 ? 1 : 0) | (tr > 0 ? 2 : 0) | (br > 0 ? 4 : 0) | (bl > 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const T = 2 * i, L = 2 * i + 1, B = 2 * (i + W), R = 2 * (i + 1) + 1;
      switch (code) {
        case 1: next[T] = L; break;
        case 2: next[R] = T; break;
        case 3: next[R] = L; break;
        case 4: next[B] = R; break;
        case 6: next[B] = T; break;
        case 7: next[B] = L; break;
        case 8: next[L] = B; break;
        case 9: next[T] = B; break;
        case 11: next[R] = B; break;
        case 12: next[L] = R; break;
        case 13: next[T] = R; break;
        case 14: next[L] = T; break;
        case 5:
          if (tl + tr + bl + br > 0) (next[T] = R), (next[B] = L);
          else (next[T] = L), (next[B] = R);
          break;
        case 10:
          if (tl + tr + bl + br > 0) (next[L] = T), (next[R] = B);
          else (next[R] = T), (next[L] = B);
          break;
      }
    }
  }
  const loops: Loop[] = [];
  for (let s = 0; s < next.length; s++) {
    if (next[s] < 0) continue;
    const loop: Loop = [];
    let e = s;
    while (next[e] >= 0) {
      const i = e >> 1;
      const x = i % W, y = (i - x) / W;
      const down = e & 1;
      const v0 = a[i], v1 = a[i + (down ? W : 1)];
      const t = v0 / (v0 - v1);
      // Pixel centers sit at half; the added border is one pixel.
      loop.push(x - 0.5 + (down ? 0 : t), y - 0.5 + (down ? t : 0));
      const n = next[e];
      next[e] = -1;
      e = n;
    }
    if (loop.length >= 6) loops.push(loop);
  }
  return loops;
}

/** Twice the signed area is positive for an outer edge, negative for a hole. */
export function loopArea(l: Loop): number {
  let s = 0;
  for (let i = 0, n = l.length; i < n; i += 2) {
    const j = (i + 2) % n;
    s += l[i] * l[j + 1] - l[j] * l[i + 1];
  }
  return s / 2;
}

/** Drops the points that lie within `tol` of the line through the others (Douglas-Peucker on a closed loop). */
export function simplifyLoop(l: Loop, tol: number): Loop {
  const n = l.length / 2;
  if (n < 8) return l.slice();
  // Two anchors far apart: the first point and the one farthest from it.
  let far = 0, best = -1;
  for (let i = 1; i < n; i++) {
    const d = (l[i * 2] - l[0]) ** 2 + (l[i * 2 + 1] - l[1]) ** 2;
    if (d > best) (best = d), (far = i);
  }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, n]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = l[a * 2], ay = l[a * 2 + 1];
    const bx = l[(b % n) * 2], by = l[(b % n) * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const dd = dx * dx + dy * dy;
    let worst = t2, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = l[i * 2] - ax, py = l[i * 2 + 1] - ay;
      const k = dd > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / dd)) : 0;
      const d = (px - k * dx) ** 2 + (py - k * dy) ** 2;
      if (d > worst) (worst = d), (at = i);
    }
    if (at >= 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: Loop = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(l[i * 2], l[i * 2 + 1]);
  return out;
}

export function insideLoop(l: Loop, x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, n = l.length, j = n - 2; i < n; j = i, i += 2) {
    const yi = l[i + 1], yj = l[j + 1];
    if (yi > y !== yj > y && x < ((l[j] - l[i]) * (y - yi)) / (yj - yi) + l[i]) hit = !hit;
  }
  return hit;
}

export interface Shape {
  outer: Loop;
  holes: Loop[];
}

/** Groups loops into solid parts with their holes; specks smaller than `min` square pixels are left out. */
export function toShapes(loops: Loop[], min = 12): Shape[] {
  const shapes: (Shape & { area: number })[] = [];
  const holes: Loop[] = [];
  for (const l of loops) {
    const area = loopArea(l);
    if (Math.abs(area) < min) continue;
    if (area > 0) shapes.push({ outer: l, holes: [], area });
    else holes.push(l);
  }
  // The smallest part around a hole owns it.
  shapes.sort((a, b) => a.area - b.area);
  for (const h of holes) shapes.find((s) => insideLoop(s.outer, h[0], h[1]))?.holes.push(h);
  return shapes.reverse().map(({ outer, holes: hs }) => ({ outer, holes: hs }));
}

const FAR = 1e10;

/** Squared distance to the nearest zero along one line (Felzenszwalb and Huttenlocher). */
function line(f: Float64Array, offset: number, step: number, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  for (let q = 0; q < n; q++) d[q] = f[offset + q * step];
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  let k = 0;
  for (let q = 1; q < n; q++) {
    let s: number;
    do {
      const r = v[k];
      s = (d[q] - d[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    f[offset + q * step] = d[r] + (q - r) * (q - r);
  }
}

/**
 * Distance of every pixel to the edge, as a share of the picture's width:
 * positive inside, negative outside. Half-covered pixels on the edge give it
 * sub-pixel precision.
 */
export function edgeDistance(alpha: ArrayLike<number>, w: number, h: number): Float32Array {
  const n = w * h;
  const out = new Float64Array(n);
  const inn = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = alpha[i] / 255;
    out[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
    inn[i] = a >= 1 ? FAR : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  const m = Math.max(w, h);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  for (const f of [out, inn]) {
    for (let x = 0; x < w; x++) line(f, x, w, h, d, v, z);
    for (let y = 0; y < h; y++) line(f, y * w, 1, w, d, v, z);
  }
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = (Math.sqrt(inn[i]) - Math.sqrt(out[i])) / w;
  return dist;
}
