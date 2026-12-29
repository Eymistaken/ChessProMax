import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeDistance, insideLoop, loopArea, simplifyLoop, toShapes, traceEdges } from '../../src/fx/solid3d/contour.ts';
import { breakGeometry, breakSeeds, solidGeometry, STRIDE, type SolidGeometry } from '../../src/fx/solid3d/geometry.ts';
import { axisAngle, fromAxes, qmul, rotate, slerp, type Vec3 } from '../../src/fx/solid3d/math.ts';
import { reliefOf } from '../../src/fx/solid3d/relief.ts';
import { Camera, Debris, onScreen } from '../../src/fx/solid3d/scene.ts';

const N = 64;
const near = (a: number, b: number, e: number, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} is not ${b} (± ${e})`);

/** A picture made of filled boxes; the ones after the first cut holes. */
function picture(...boxes: [number, number, number, number][]): Uint8Array {
  const a = new Uint8Array(N * N);
  boxes.forEach(([x0, y0, x1, y1], i) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * N + x] = i ? 0 : 255;
  });
  return a;
}
const SQUARE = picture([12, 12, 52, 52]);
const FRAME = picture([12, 12, 52, 52], [24, 24, 40, 40]);
const shapesOf = (a: Uint8Array) => toShapes(traceEdges(a, N, N).map((l) => simplifyLoop(l, 0.1)));

/**
 * Volume by the divergence theorem, the edges that do not have exactly one
 * neighbor, and what is left of all areas added up as arrows: nothing, if the
 * surface has no hole.
 */
function measure(g: SolidGeometry, only?: number): { volume: number; open: number; gap: number; triangles: number } {
  const p = (i: number): Vec3 => [g.verts[i * STRIDE], g.verts[i * STRIDE + 1], g.verts[i * STRIDE + 2]];
  const key = (v: Vec3) => v.map((x) => Math.round(x * 4096)).join();
  const edges = new Map<string, number>();
  let volume = 0, triangles = 0;
  const sum: Vec3 = [0, 0, 0];
  for (let t = 0; t < g.index.length; t += 3) {
    if (only !== undefined && g.verts[g.index[t] * STRIDE + 9] !== only) continue;
    const [a, b, c] = [p(g.index[t]), p(g.index[t + 1]), p(g.index[t + 2])];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    for (let i = 0; i < 3; i++) sum[i] += (u[(i + 1) % 3] * w[(i + 2) % 3] - u[(i + 2) % 3] * w[(i + 1) % 3]) / 2;
    triangles++;
    const k = [key(a), key(b), key(c)];
    for (let i = 0; i < 3; i++) {
      const from = k[i], to = k[(i + 1) % 3];
      if (from === to) continue;
      edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const [e, n] of edges) {
    const [from, to] = e.split('>');
    if ((edges.get(`${to}>${from}`) ?? 0) !== n) open++;
  }
  return { volume, open, gap: Math.hypot(...sum), triangles };
}

test('the outline of a drawing has the drawing’s size, holes included', () => {
  const [square] = shapesOf(SQUARE);
  assert.equal(shapesOf(SQUARE).length, 1);
  assert.equal(square.holes.length, 0);
  near(loopArea(square.outer), 1600, 8, 'square');
  const shapes = shapesOf(FRAME);
  assert.equal(shapes.length, 1);
  assert.equal(shapes[0].holes.length, 1);
  near(loopArea(shapes[0].outer) + loopArea(shapes[0].holes[0]), 1600 - 256, 10, 'frame');
  assert.ok(insideLoop(shapes[0].outer, 14, 14) && insideLoop(shapes[0].holes[0], 32, 32) && !insideLoop(shapes[0].outer, 5, 5));
});

test('every pixel knows how far it is from the edge', () => {
  const d = edgeDistance(SQUARE, N, N);
  const at = (x: number, y: number) => d[y * N + x] * N;
  near(at(32, 32), 20, 1.2, 'middle');
  near(at(14, 32), 2.5, 1, 'near the edge');
  assert.ok(at(4, 32) < 0, 'outside is negative');
});

test('the relief is flat in the middle and slopes toward the edge', () => {
  const rgba = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) rgba.set([230, 230, 230, SQUARE[i]], i * 4);
  const { map } = reliefOf(rgba, N);
  const n = (x: number, y: number) => [map[(y * N + x) * 4] - 128, map[(y * N + x) * 4 + 1] - 128];
  assert.ok(Math.hypot(...(n(32, 32) as [number, number])) < 6, 'middle');
  assert.ok(n(13, 32)[0] < -20 && n(50, 32)[0] > 20, `sides ${n(13, 32)} ${n(50, 32)}`);
});

test('a solid is closed and as large as its drawing', () => {
  for (const [name, art, area] of [['square', SQUARE, 1600], ['frame', FRAME, 1344]] as const) {
    const m = measure(solidGeometry(shapesOf(art), N));
    assert.equal(m.open, 0, `${name}: ${m.open} open edges`);
    // It reaches from -1 to 1 in depth, and its corners are rounded a little.
    near(m.volume, (area / (N * N)) * 2, 0.02, name);
  }
});

test('its fragments are closed solids that fill it without gaps', () => {
  const shapes = shapesOf(FRAME);
  let seed = 7;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seeds = breakSeeds({ x0: 12, y0: 12, x1: 52, y1: 52 }, 14, rng);
  const { geometry, chunks } = breakGeometry(shapes, N, seeds);
  assert.ok(chunks.length >= 8, `${chunks.length} fragments`);
  const whole = measure(solidGeometry(shapes, N)).volume;
  let sum = 0;
  chunks.forEach((c, i) => {
    const m = measure(geometry, i);
    assert.ok(m.triangles > 0, `fragment ${i} is empty`);
    near(m.gap, 0, 1e-5, `fragment ${i} is open:`);
    sum += m.volume;
    assert.ok(Math.abs(c.x) <= 0.5 && Math.abs(c.y) <= 0.5);
  });
  near(sum, whole, 0.03, 'all fragments together');
});

const broken = { mesh: null as never, chunks: [{ x: -0.2, y: 0, sx: -0.2, sy: 0, area: 0.5 }, { x: 0.2, y: 0.1, sx: 0.2, sy: 0.1, area: 0.5 }] };

test('fragments fall the way that is down for them and come to rest', () => {
  for (const up of [1, 2] as const) {
    const d = new Debris(null as never, broken);
    d.up = up;
    d.floor = up === 2 ? 0 : -0.4;
    d.gravity = 8;
    d.burst([0, 0, 0], 1.5, { up: 3, spin: 6 });
    let top = -Infinity;
    for (let i = 0; i < 400; i++) {
      d.update(1 / 60);
      for (let c = 0; c < d.count; c++) top = Math.max(top, d.carry(c, [broken.chunks[c].x, broken.chunks[c].y, 0]).p[up]);
    }
    assert.ok(top > 0.05, 'it flies up first');
    for (let c = 0; c < d.count; c++) near(d.carry(c, [broken.chunks[c].x, broken.chunks[c].y, 0]).p[up], d.floor + 0.02, 0.02, `fragment ${c}, up ${up}`);
  }
});

test('a broken solid can be put together again', () => {
  const d = new Debris(null as never, broken);
  d.burst([0, 0, 0], 2);
  for (let i = 0; i < 30; i++) d.update(1 / 60);
  d.whole = 1;
  d.write();
  for (let c = 0; c < d.count; c++) {
    // Three rows of a matrix that changes nothing.
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0].forEach((v, i) => near(d.data[c * 12 + i], v, 1e-5, `row value ${i}`));
  }
});

test('the camera sees what it looks at in the middle of the picture', () => {
  const cam = new Camera();
  cam.hand = 0;
  cam.eye = [3, 2, 6];
  cam.at = [0.5, 1, -0.5];
  for (const aspect of [16 / 9, 9 / 20]) {
    const v = cam.solve(aspect, 0);
    const p = onScreen(v, cam.at);
    near(p.x, 0.5, 1e-4, 'x');
    near(p.y, 0.5, 1e-4, 'y');
    assert.ok(p.front && !onScreen(v, [6, 4, 13]).front);
    assert.ok(onScreen(v, [0.5, 1.5, -0.5]).y < 0.5, 'up is up');
  }
});

test('turns: one after the other, half way, and from three axes', () => {
  const a = axisAngle([0, 1, 0], 0.7), b = axisAngle([1, 0, 0], 0.4);
  const v: Vec3 = [0.3, -0.2, 0.9];
  const one = rotate(qmul(a, b), v), two = rotate(a, rotate(b, v));
  one.forEach((x, i) => near(x, two[i], 1e-9));
  const half = rotate(slerp(axisAngle([0, 0, 1], 0), axisAngle([0, 0, 1], 1), 0.5), [1, 0, 0]);
  near(Math.atan2(half[1], half[0]), 0.5, 1e-9);
  const q = fromAxes(rotate(a, [1, 0, 0]), rotate(a, [0, 1, 0]), rotate(a, [0, 0, 1]));
  rotate(q, v).forEach((x, i) => near(x, rotate(a, v)[i], 1e-9));
});
