import test from 'node:test';
import assert from 'node:assert/strict';
import { hitLevel, hitTime, startPlan } from '../../src/audio/hit.ts';

const RATE = 16000;

/** A quiet run-up of `ms`, then a loud blow. */
function recording(ms: number, tail = 400): Float32Array {
  const a = new Float32Array(((ms + tail) * RATE) / 1000);
  const at = (ms * RATE) / 1000;
  for (let i = 0; i < a.length; i++) a[i] = Math.sin(i * 0.6) * (i < at ? 0.08 : Math.exp(-(i - at) / 1600));
  return a;
}

test('the hit is found where the recording gets loud, not at its start', () => {
  for (const ms of [0, 120, 770]) assert.ok(Math.abs(hitTime(recording(ms), RATE) - ms) <= 10, `${ms} ms`);
  assert.equal(hitTime(new Float32Array(800), RATE), 0, 'silence');
  assert.equal(hitTime(new Float32Array(0), RATE), 0, 'nothing');
});

test('a blow with a long swing hits at once', () => {
  assert.deepEqual(startPlan(770, 1, undefined, 15), { delay: 0, offset: 755 });
  assert.deepEqual(startPlan(5, 1, undefined, 15), { delay: 0, offset: 0 });
});

test('a swell peaks exactly when the piece lands', () => {
  // Longer than the wait: its quiet start is cut.
  assert.deepEqual(startPlan(2000, 1, 420), { delay: 0, offset: 1580 });
  // Shorter: it waits.
  assert.deepEqual(startPlan(300, 1, 420), { delay: 120, offset: 0 });
  // Played slower it takes longer to get there.
  const p = startPlan(1000, 0.5, 800);
  assert.equal(p.delay, 0);
  assert.equal(p.offset / 0.5 + 800, 1000 / 0.5);
});

test('a sound that is not listed plays as it was recorded', () => {
  assert.deepEqual(startPlan(2000, 1), { delay: 0, offset: 0 });
});

test('a blow hits with its first crack, a swell at its top', () => {
  // A crack at half level, then a louder rumble 400 ms later.
  const a = recording(400);
  for (let i = 0; i < 400; i++) a[i] = Math.sin(i * 0.6) * 0.5;
  assert.ok(hitTime(a, RATE, hitLevel('impact')) <= 10);
  assert.ok(Math.abs(hitTime(a, RATE, hitLevel('reverse')) - 400) <= 10);
});
