import assert from 'node:assert/strict';
import test from 'node:test';
import { E, FxClock, momentum, slamAt, snapAt } from '../../src/fx/tween.ts';

/** Lets the promise callbacks of the last update run, as the browser does between two frames. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test('a chain of steps runs on time, without a frame lost at every joint', async () => {
  const clock = new FxClock();
  let steps = 0;
  void (async () => {
    for (; steps < 20; steps++) await clock.wait(50);
  })();
  let ms = 0;
  while (steps < 20 && ms < 3000) {
    clock.update(16);
    ms += 16;
    await settle();
  }
  // 20 steps of 50 ms; rounding every one up to whole frames made it 1280 ms.
  assert.ok(ms >= 1000 && ms <= 1016, `${ms} ms`);
});

test('time left over is not handed to what starts in a later frame', async () => {
  const clock = new FxClock();
  void clock.wait(10);
  clock.update(16);
  clock.update(16);
  const seen: number[] = [];
  void clock.anim(100, (_k, raw) => seen.push(raw));
  clock.update(16);
  assert.ok(Math.abs(seen[0] - 0.16) < 1e-9);
});

test('an animation with a lead hands over early and still plays to its end', async () => {
  const clock = new FxClock();
  let done = false;
  let last = 0;
  void clock.anim(100, (k) => (last = k), E.linear, { lead: 30 }).then(() => (done = true));
  clock.update(60);
  await settle();
  assert.equal(done, false);
  clock.update(15);
  await settle();
  assert.equal(done, true);
  assert.equal(last, 0.75);
  clock.update(15);
  clock.update(15);
  assert.equal(last, 1);
  assert.equal(clock.busy, false);
});

test('a group canceled from inside an update stops in that same frame', async () => {
  const clock = new FxClock();
  const group = clock.newGroup();
  let writes = 0;
  void clock.anim(50, () => clock.cancelGroup(group));
  let resolved = false;
  void clock.anim(500, () => writes++, E.linear, { group }).then(() => (resolved = true));
  clock.update(16);
  clock.update(16);
  await settle();
  assert.equal(writes, 0);
  assert.equal(resolved, true);
});

test('momentum starts at the old speed and fades to nothing', () => {
  assert.equal(momentum(0, 300), 0);
  assert.ok(Math.abs(momentum(0.01, 300) / 0.01 - 1) < 1e-3);
  assert.equal(momentum(300, 300), 0);
  assert.ok(Math.abs((momentum(300, 300) - momentum(299.9, 300)) / 0.1) < 1e-3);
  assert.equal(momentum(400, 300), 0);
  assert.equal(momentum(10, 0), 0);
});

test('eases that drive the camera start at 0, end at 1 and never stop on the way', () => {
  for (const ease of [E.velocity, E.snap, E.charge, (t: number) => snapAt(t, 0.5), (t: number) => slamAt(t, 0.7)]) {
    assert.ok(Math.abs(ease(0)) < 1e-9);
    assert.ok(Math.abs(ease(1) - 1) < 1e-9);
    for (let i = 1; i <= 100; i++) assert.ok(ease(i / 100) > ease((i - 1) / 100), `still at ${i}%`);
  }
});

test('a piece that lands with a blow is at speed when it hits', () => {
  // The last twentieth of the time still covers a real part of the way.
  for (const ease of [E.charge, (t: number) => slamAt(t, 0.7)]) assert.ok(1 - ease(0.95) > 0.05, String(1 - ease(0.95)));
});
