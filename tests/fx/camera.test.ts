import assert from 'node:assert/strict';
import test from 'node:test';
import { Camera } from '../../src/render/stage.ts';

const layout = { w: 400, h: 800, boardSize: 400 } as never;
const world = () => ({ pivot: { set() {} }, position: { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } }, scale: { x: 1, set(s: number) { this.x = s; } }, rotation: 0 });

test('the camera knows its speed, and a cut has none', () => {
  const cam = new Camera();
  cam.snapToRest(layout);
  const w = world() as never;
  cam.apply(w, layout, 16);
  cam.zoom += 0.16;
  cam.apply(w, layout, 16);
  assert.ok(Math.abs(cam.velocity().zoom - 0.01) < 1e-9);
  cam.zoom = 2;
  cam.cut();
  cam.apply(w, layout, 16);
  assert.equal(cam.velocity().zoom, 0);
});

test('distance from rest: nothing at rest, all of it for a punch-in', () => {
  const cam = new Camera();
  cam.snapToRest(layout);
  assert.equal(cam.offRest(layout), 0);
  cam.zoom = 1.07;
  assert.ok(cam.offRest(layout) > 0.1 && cam.offRest(layout) < 0.4);
  cam.zoom = 1.6;
  assert.equal(cam.offRest(layout), 1);
});

test('the float never shows the edge of the frame and dies down after the scene', () => {
  const cam = new Camera();
  cam.snapToRest(layout);
  const w = world();
  cam.life = 1;
  let moved = 0;
  for (let i = 0; i < 1200; i++) {
    cam.apply(w as never, layout, 16);
    const dx = Math.abs(w.position.x - 200);
    const dy = Math.abs(w.position.y - 400);
    assert.ok(w.scale.x >= 1);
    if (i > 40) {
      const spare = 200 * (w.scale.x - 1);
      assert.ok(dx <= spare + 1.4 && dy <= 2 * spare + 1.4, `${dx} ${dy} ${spare}`);
    }
    moved = Math.max(moved, dx, dy);
  }
  assert.ok(moved > 0.5);
  cam.life = 0;
  for (let i = 0; i < 25; i++) cam.apply(w as never, layout, 16);
  assert.equal(w.scale.x, 1);
  assert.equal(w.position.x, 200);
  assert.equal(w.rotation, 0);
});
