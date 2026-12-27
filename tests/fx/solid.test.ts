import test from 'node:test';
import assert from 'node:assert/strict';
import { facing, offEdge, projectSlice, type SolidPose } from '../../src/fx/solid.ts';

const flat: SolidPose = { x: 100, y: 50, scale: 1, ry: 0, rx: 0, rz: 0 };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

/** Width of a projected slice along its middle. */
const width = (p: SolidPose, z = 0) => {
  const c = projectSlice(p, 80, z).corners;
  return Math.hypot((c[2] + c[4] - c[0] - c[6]) / 2, (c[3] + c[5] - c[1] - c[7]) / 2);
};

test('a piece that stands still is drawn exactly like the flat one', () => {
  const { corners, depth } = projectSlice(flat, 80, 0);
  const want = [60, 10, 140, 10, 140, 90, 60, 90];
  corners.forEach((v, i) => assert.ok(near(v, want[i]), `corner ${i}: ${v}`));
  assert.ok(near(depth, 0));
});

test('a turning piece gets narrow and is never a line without width', () => {
  assert.ok(width({ ...flat, ry: Math.PI / 3 }) < width(flat));
  for (let i = 0; i <= 720; i++) {
    const a = (i / 720) * Math.PI * 4 - Math.PI * 2;
    assert.ok(Math.abs(Math.cos(offEdge(a))) >= 0.0349, `angle ${a}`);
    assert.ok(width({ ...flat, ry: a }) > 1, `angle ${a}`);
  }
});

test('the nudge off the side view keeps the direction of the turn', () => {
  const turn = Math.PI * 2;
  const angle = (a: number) => ((a % turn) + turn) % turn;
  let last = -1;
  for (let i = 0; i < 720; i++) {
    const a = angle(offEdge((i / 720) * turn));
    assert.ok(a >= last - 1e-9, `step ${i}: ${a} after ${last}`);
    last = a;
  }
  assert.equal(offEdge(0.4), 0.4);
});

test('front, side and back', () => {
  assert.ok(near(facing({ rx: 0, ry: 0 }), 1));
  assert.ok(near(facing({ rx: 0, ry: Math.PI / 2 }), 0));
  assert.ok(near(facing({ rx: 0, ry: Math.PI }), -1));
});

test('what is nearer is larger, and the slices keep their order', () => {
  assert.ok(width(flat, 0.05) > width(flat, -0.05));
  assert.ok(projectSlice(flat, 80, 0.05).depth > projectSlice(flat, 80, -0.05).depth);
  // Seen from behind the order is the other way around.
  const back = { ...flat, ry: Math.PI };
  assert.ok(projectSlice(back, 80, 0.05).depth < projectSlice(back, 80, -0.05).depth);
});
