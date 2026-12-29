import test from 'node:test';
import assert from 'node:assert/strict';
import { facing, flatness, projectSlice, turnOf, type SolidPose } from '../../src/fx/solid.ts';
import { axisAngle, rotate } from '../../src/fx/solid3d/math.ts';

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
  assert.equal(flatness(flat), 1);
});

test('in the air it is a lit solid, and the change back is smooth', () => {
  assert.equal(flatness({ ...flat, scale: 2 }), 0);
  assert.equal(flatness({ ...flat, ry: Math.PI }), 0);
  let last = 1;
  for (let i = 0; i <= 50; i++) {
    const f = flatness({ ...flat, ry: i / 50, scale: 1 + i / 100 });
    assert.ok(f <= last + 1e-9 && last - f < 0.12, `step ${i}: ${last} to ${f}`);
    last = f;
  }
});

test('front, side and back', () => {
  assert.ok(near(facing({ rx: 0, ry: 0, rz: 0 }), 1));
  assert.ok(near(facing({ rx: 0, ry: Math.PI / 2, rz: 0 }), 0));
  assert.ok(near(facing({ rx: 0, ry: Math.PI, rz: 0 }), -1));
  // Rolling in the picture plane does not turn it away.
  assert.ok(near(facing({ rx: 0, ry: 0, rz: 1.3 }), 1));
});

test('a whole turn around any axis brings a piece back upright', () => {
  for (const axis of [[0, 1, 0], [1, 0.2, 0.1], [0.4, 0.6, 0.7]] as const) {
    const p = { ...flat, turn: axisAngle([...axis], Math.PI * 2) };
    const up = rotate(turnOf(p), [0, 1, 0]);
    assert.ok(near(up[1], 1, 1e-9) && near(facing(p), 1, 1e-9), axis.join());
  }
});

test('a roll turns it clockwise, as the board pieces do', () => {
  const { corners } = projectSlice({ ...flat, rz: 0.3 }, 80, 0);
  // The upper left corner moves up and to the right.
  assert.ok(corners[0] > 60 && corners[1] < 10);
});

test('what is nearer is larger, and the slices keep their order', () => {
  assert.ok(width(flat, 0.05) > width(flat, -0.05));
  assert.ok(projectSlice(flat, 80, 0.05).depth > projectSlice(flat, 80, -0.05).depth);
  // Seen from behind the order is the other way around.
  const back = { ...flat, ry: Math.PI };
  assert.ok(projectSlice(back, 80, 0.05).depth < projectSlice(back, 80, -0.05).depth);
});
