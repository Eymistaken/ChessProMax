import assert from 'node:assert/strict';
import test from 'node:test';
import { collageCue, cutTiming } from '../../src/fx/edits/cues.ts';

const winning = { basis: 'engine', classification: 'best', winBefore: 68, winAfter: 74, isBest: true } as const;

test('a genuine breakthrough or great move with an edge earns the pressure scene', () => {
  assert.equal(collageCue(winning), 'pressure');
  assert.equal(collageCue({ ...winning, winBefore: 80, winAfter: 79, classification: 'great' }), 'pressure');
  assert.equal(collageCue({ ...winning, winBefore: 75 }), undefined);
  assert.equal(collageCue({ ...winning, winBefore: 20 }), undefined);
  assert.equal(collageCue({ ...winning, winAfter: 71 }), undefined);
  assert.equal(collageCue({ ...winning, isBest: false }), undefined);
  assert.equal(collageCue({ ...winning, classification: 'great', winBefore: 83 }), undefined);
  assert.equal(collageCue({ ...winning, classification: 'mistake' }), undefined);
});

test('explicit verdicts take precedence and missing evaluations cannot create a scene', () => {
  for (const classification of ['brilliant', 'blunder'] as const) {
    assert.equal(collageCue({ ...winning, classification }), classification);
    for (const basis of ['none', 'rules', undefined] as const) {
      assert.equal(collageCue({ ...winning, classification, basis }), undefined);
    }
  }
});

test('cuts follow the active track and stay short over different tempos', () => {
  assert.deepEqual(cutTiming(120, 150), { intro: 350, beat: 500 });
  assert.deepEqual(cutTiming(60, 650), { intro: 350, beat: 500 });
  for (const bpm of [30, 54, 70, 92, 118, 177, 240, 300]) {
    for (const ms of [0, 10, 380, 530, 71419]) {
      const { intro, beat } = cutTiming(bpm, ms);
      assert.ok(intro >= 300 && intro <= 750 && beat >= 340 && beat <= 680);
      const phase = 2 * (intro + ms) / beat;
      assert.ok(Math.abs(phase - Math.round(phase)) < 1e-8);
    }
  }
  for (const bpm of [undefined, NaN, Infinity, -1, 0]) {
    assert.deepEqual(cutTiming(bpm), { intro: 480, beat: 520 });
  }
});
