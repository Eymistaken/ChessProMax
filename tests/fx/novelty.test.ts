import test from 'node:test';
import assert from 'node:assert/strict';
import { novelty } from '../../src/fx/edits/novelty.ts';

test('a set piece never plays twice in a row, nor within its blocked window', () => {
  const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => [id, 1] as const);
  const seq: string[] = [];
  for (let i = 0; i < 400; i++) seq.push(novelty.pick('signature', pool));
  for (let i = 1; i < seq.length; i++) {
    // configure('signature', 5, ...): the last five picks are banned while alternatives exist.
    for (let k = 1; k <= 5 && i - k >= 0; k++) assert.notEqual(seq[i], seq[i - k], `repeat at ${i} (gap ${k})`);
  }
});

test('small pools still avoid an immediate repeat and keep zero weights out', () => {
  const seq: string[] = [];
  for (let i = 0; i < 300; i++) seq.push(novelty.pick('approach', [['slide', 6], ['velocity', 2], ['never', 0]] as const));
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1]);
  assert.ok(!seq.includes('never'));
});

test('weights still matter once the ban expires', () => {
  const counts: Record<string, number> = { big: 0, small: 0, mid: 0, rare: 0 };
  for (let i = 0; i < 4000; i++) counts[novelty.pick('test-weights', [['big', 10], ['mid', 3], ['small', 1], ['rare', 0.2]] as const)]++;
  assert.ok(counts.big > counts.mid && counts.mid > counts.small && counts.small > counts.rare);
});
