/**
 * The surface of a piece, read off its drawing: how it bulges and where it is
 * engraved. The flat art becomes a softly domed body with a rounded edge, and
 * the lines drawn on it (or the lighter lines of a black piece) become grooves,
 * so moving light has something to play on.
 */
import { edgeDistance } from './contour.ts';

export interface Relief {
  size: number;
  /** RGBA8: normal x, normal y (both around 128), openness (less in grooves), distance to the edge. */
  map: Uint8Array;
  /** Distance to the edge as a share of the width, positive inside. */
  distance: Float32Array;
}

/** The distance stored in the map's last channel covers this much on either side of the edge. */
export const EDGE_RANGE = 0.25;

function blur(src: Float32Array, n: number, r: number): Float32Array {
  // Two box passes each way: close enough to a Gaussian.
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    for (const [step, line] of [[1, n], [n, 1]] as const) {
      const out = new Float32Array(n * n);
      const w = 1 / (2 * r + 1);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const at = (k: number) => a[i * line + Math.max(0, Math.min(n - 1, k)) * step];
        for (let k = -r; k <= r; k++) sum += at(k);
        for (let k = 0; k < n; k++) {
          out[i * line + k * step] = sum * w;
          sum += at(k + r + 1) - at(k - r);
        }
      }
      a = out;
    }
  }
  return a;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** `rgba`: the drawing at `n` x `n` pixels, straight alpha. */
export function reliefOf(rgba: ArrayLike<number>, n: number): Relief {
  const count = n * n;
  const alpha = new Uint8Array(count);
  for (let i = 0; i < count; i++) alpha[i] = rgba[i * 4 + 3];
  const distance = edgeDistance(alpha, n, n);
  const luma = new Float32Array(count);
  const bins = new Float32Array(32);
  for (let i = 0; i < count; i++) {
    luma[i] = alpha[i] > 8 ? (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255 : 0;
    if (distance[i] > 0.045) bins[Math.min(31, Math.floor(luma[i] * 32))]++;
  }
  // The body's own shade is the one it has most of; what differs from it was drawn on it.
  let main = 0;
  for (let i = 1; i < 32; i++) if (bins[i] > bins[main]) main = i;
  const body = (main + 0.5) / 32;
  const drawn = new Float32Array(count);
  for (let i = 0; i < count; i++) drawn[i] = distance[i] > 0 ? smooth(0.16, 0.5, Math.abs(luma[i] - body)) * smooth(0.01, 0.045, distance[i]) : 0;
  const groove = blur(drawn, n, Math.max(1, Math.round(n / 170)));
  // The wide dome is smoothed a lot (a distance has creases down its middle), edges and grooves only a little.
  const dome = new Float32Array(count);
  const fine = new Float32Array(count);
  const EDGE = 0.03;
  for (let i = 0; i < count; i++) {
    const d = Math.max(0, distance[i]);
    const t = Math.min(1, d / EDGE);
    dome[i] = 0.055 * (1 - Math.exp(-d / 0.075));
    fine[i] = 0.02 * Math.sqrt(1 - (1 - t) * (1 - t)) - 0.014 * groove[i];
  }
  const wide = blur(dome, n, Math.max(2, Math.round(n / 52)));
  const h = blur(fine, n, Math.max(1, Math.round(n / 128)));
  for (let i = 0; i < count; i++) h[i] += wide[i];
  const map = new Uint8Array(count * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const xl = Math.max(0, x - 1), xr = Math.min(n - 1, x + 1);
      const yu = Math.max(0, y - 1), yd = Math.min(n - 1, y + 1);
      const dx = ((h[y * n + xr] - h[y * n + xl]) * n) / Math.max(1, xr - xl);
      const dy = ((h[yd * n + x] - h[yu * n + x]) * n) / Math.max(1, yd - yu);
      const l = Math.hypot(dx, dy, 1);
      map[i * 4] = byte(128 - (dx / l) * 127);
      // The picture's y points down, the solid's up.
      map[i * 4 + 1] = byte(128 + (dy / l) * 127);
      map[i * 4 + 2] = byte(255 * (1 - 0.75 * Math.min(1, groove[i] * 1.4)) * (0.72 + 0.28 * smooth(0, 0.05, distance[i])));
      map[i * 4 + 3] = byte(127.5 + (distance[i] / EDGE_RANGE) * 127.5);
    }
  }
  return { size: n, map, distance };
}
