/**
 * The little linear algebra the 3D stage needs. Matrices are column-major
 * (as WebGL wants them), the world is right-handed: x to the right, y up,
 * z toward the viewer.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** x, y, z, w. */
export type Quat = [number, number, number, number];
export type Mat4 = Float32Array;

export const mat4 = (): Mat4 => {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
};

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const mix3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export function norm(a: Vec3): Vec3 {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
  }
  return out;
}

/** `tanY`, `tanX`: the tangents of half the field of view. */
export function perspective(out: Mat4, tanX: number, tanY: number, near: number, far: number): Mat4 {
  out.fill(0);
  out[0] = 1 / tanX;
  out[5] = 1 / tanY;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

/** A view matrix from an eye and an orthonormal frame (right, up, back). */
export function viewFrom(out: Mat4, eye: Vec3, right: Vec3, up: Vec3, back: Vec3): Mat4 {
  out[0] = right[0]; out[4] = right[1]; out[8] = right[2]; out[12] = -dot(right, eye);
  out[1] = up[0]; out[5] = up[1]; out[9] = up[2]; out[13] = -dot(up, eye);
  out[2] = back[0]; out[6] = back[1]; out[10] = back[2]; out[14] = -dot(back, eye);
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  return out;
}

export interface Frame {
  right: Vec3;
  up: Vec3;
  back: Vec3;
}

/** The frame that looks along `forward`; `hint` is roughly up. */
export function frameOf(forward: Vec3, hint: Vec3 = [0, 1, 0]): Frame {
  const back = norm(scale(forward, -1));
  let right = cross(hint, back);
  if (len(right) < 1e-5) right = cross([0, 0, -1], back);
  right = norm(right);
  return { right, up: cross(back, right), back };
}

/** Transform of a solid: rotation, one scale for the picture and one for its thickness, position. */
export function compose(out: Mat4, p: Vec3, q: Quat, s: number, sz = s): Mat4 {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  out[0] = (1 - 2 * (yy + zz)) * s; out[1] = 2 * (xy + wz) * s; out[2] = 2 * (xz - wy) * s; out[3] = 0;
  out[4] = 2 * (xy - wz) * s; out[5] = (1 - 2 * (xx + zz)) * s; out[6] = 2 * (yz + wx) * s; out[7] = 0;
  out[8] = 2 * (xz + wy) * sz; out[9] = 2 * (yz - wx) * sz; out[10] = (1 - 2 * (xx + yy)) * sz; out[11] = 0;
  out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
  return out;
}

export const quat = (): Quat => [0, 0, 0, 1];

export function axisAngle(axis: Vec3, angle: number): Quat {
  const a = norm(axis);
  const s = Math.sin(angle / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)];
}

/** First `b`, then `a`. */
export function qmul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** Roll in the picture plane, then a nod, then a turn around the upright axis. */
export function euler(yaw: number, pitch = 0, roll = 0): Quat {
  return qmul(axisAngle([0, 1, 0], yaw), qmul(axisAngle([1, 0, 0], pitch), axisAngle([0, 0, 1], roll)));
}

export function slerp(a: Quat, b: Quat, k: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = d < 0 ? -1 : 1;
  d *= sign;
  let ka = 1 - k, kb = k * sign;
  if (d < 0.9995) {
    const t = Math.acos(d);
    const s = Math.sin(t);
    ka = Math.sin((1 - k) * t) / s;
    kb = (Math.sin(k * t) / s) * sign;
  }
  const q: Quat = [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb, a[3] * ka + b[3] * kb];
  const l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
}

/** A point through a matrix, with the perspective divide. */
export function project(m: Mat4, p: Vec3): { x: number; y: number; z: number; w: number } {
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  const k = 1 / (Math.abs(w) < 1e-6 ? 1e-6 : w);
  return {
    x: (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) * k,
    y: (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) * k,
    z: (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) * k,
    w,
  };
}

/** 0xrrggbb to linear light, times `k`. */
export function lin(color: number, k = 1): Vec3 {
  const ch = (v: number) => {
    const c = v / 255;
    return (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * k;
  };
  return [ch((color >> 16) & 255), ch((color >> 8) & 255), ch(color & 255)];
}

export const deg = (d: number): number => (d * Math.PI) / 180;

/** The turn whose x, y and z axes point along these (at right angles to each other). */
export function fromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const t = x[0] + y[1] + z[2];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
