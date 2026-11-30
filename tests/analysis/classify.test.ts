/**
 * Classifier unit tests with synthetic engine evaluations (no engine needed).
 * Real-engine behavior is covered in engine.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyMove } from '../../src/analysis/classify.ts';
import { computeFacts } from '../../src/analysis/motifs.ts';
import { winPercent, scoreToString, moveAccuracy, MATED_CP } from '../../src/analysis/score.ts';
import { gameAccuracy, classificationLabel } from '../../src/analysis/index.ts';
import type { MoveFacts, MoveVerdict, PositionEval, Score } from '../../src/analysis/types.ts';

/** PositionEval from [uci, white-POV score] pairs, best first. */
function pe(fen: string, depth: number, lines: Array<[string, Score]>): PositionEval {
  return {
    fen,
    depth,
    lines: lines.map(([uci, score]) => ({ uci, san: uci, score, pv: [uci], depth })),
    whiteWin: lines.length ? winPercent(lines[0][1]) : 50,
    final: true,
  };
}

const ITALIAN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';

function quietFacts(uci = 'g8f6'): MoveFacts {
  return computeFacts(ITALIAN, uci);
}

test('win% and accuracy formulas match lichess', () => {
  assert.equal(winPercent({ cp: 0 }), 50);
  assert.ok(Math.abs(winPercent({ cp: 100 }) - 59.1) < 0.1);
  assert.equal(winPercent({ cp: 5000 }), winPercent({ cp: 1000 }), 'clamped at ±1000');
  assert.equal(winPercent({ mate: 3 }), 100);
  assert.equal(winPercent({ mate: -2 }), 0);
  assert.equal(winPercent({ cp: MATED_CP }), 100);
  assert.equal(moveAccuracy(0), 100);
  assert.ok(Math.abs(moveAccuracy(10) - 63.6) < 0.1);
  assert.equal(scoreToString({ cp: 130 }), '+1.3');
  assert.equal(scoreToString({ cp: -40 }), '-0.4');
  assert.equal(scoreToString({ cp: 2 }), '0.0');
  assert.equal(scoreToString({ mate: 3 }), 'M3');
  assert.equal(scoreToString({ mate: -2 }), '-M2');
  assert.equal(scoreToString({ cp: -MATED_CP }), '0-1');
  assert.equal(classificationLabel('blunder'), 'Blunder??');
});

test('engine top move is "best" with accuracy 100', () => {
  const f = quietFacts('g8f6');
  const before = pe(ITALIAN, 16, [['g8f6', { cp: -30 }], ['f8c5', { cp: -40 }], ['f8e7', { cp: -60 }]]);
  const after = pe(f.fenAfter, 14, [['d2d3', { cp: -25 }]]);
  const v = classifyMove({ facts: f, before, after });
  assert.equal(v.classification, 'best');
  assert.equal(v.isBest, true);
  assert.equal(v.accuracy, 100);
  assert.equal(v.basis, 'engine');
  assert.equal(v.color, 'b');
});

test('drop thresholds: excellent / good / inaccuracy / mistake / blunder', () => {
  const f = quietFacts('a7a6');
  const cases: Array<[number, MoveVerdict['classification']]> = [
    // Black's win before: 100 - win(-30) = 52.8.
    [-40, 'best'], // drop < 0
    [-8, 'excellent'], // drop 2.0
    [20, 'good'], // drop 4.6
    [70, 'inaccuracy'], // drop 9.2
    [170, 'mistake'], // drop 18
    [330, 'blunder'], // drop 29.9
  ];
  for (const [cpAfter, expected] of cases) {
    const before = pe(ITALIAN, 16, [['g8f6', { cp: -30 }]]);
    const after = pe(f.fenAfter, 16, [['d2d4', { cp: cpAfter }]]);
    const v = classifyMove({ facts: f, before, after });
    assert.equal(v.classification, expected, `cp after ${cpAfter}: drop ${v.winDrop.toFixed(1)}`);
  }
});

test('conservative drop: same-search line wins over a noisy cross-search', () => {
  const f = quietFacts('f8e7');
  // The MultiPV line says -60 (drop ~3); the shallow after-search says +250 (drop ~25).
  const before = pe(ITALIAN, 18, [['g8f6', { cp: -30 }], ['f8c5', { cp: -40 }], ['f8e7', { cp: 60 }]]);
  const after = pe(f.fenAfter, 18, [['d2d4', { cp: 250 }]]);
  const v = classifyMove({ facts: f, before, after });
  assert.notEqual(v.classification, 'blunder');
  assert.notEqual(v.classification, 'mistake');
});

test('no blunder from shallow searches or while still clearly winning', () => {
  const f = quietFacts('a7a6');
  const before = pe(ITALIAN, 16, [['g8f6', { cp: -30 }]]);
  const shallow = pe(f.fenAfter, 7, [['d2d4', { cp: 450 }]]);
  assert.equal(classifyMove({ facts: f, before, after: shallow }).classification, 'mistake');
  const veryShallow = pe(f.fenAfter, 4, [['d2d4', { cp: 450 }]]);
  assert.equal(classifyMove({ facts: f, before, after: veryShallow }).classification, 'inaccuracy');
  // Black at -15 before (97.5%) and -2.5 after (71.5%): a big drop, but still clearly better.
  const winning = pe(ITALIAN, 16, [['g8f6', { cp: -1500 }]]);
  const stillWinning = pe(f.fenAfter, 16, [['d2d4', { cp: -250 }]]);
  const v = classifyMove({ facts: f, before: winning, after: stillWinning });
  assert.ok(v.winDrop > 25);
  assert.equal(v.classification, 'mistake');
});

test('mates: mateFound counts from before the move; missedMate rules', () => {
  const f = quietFacts('a7a6');
  // Mover (Black) had mate in 2; after the move Black still mates in 3 (counted after) -> found, slower.
  const before = pe(ITALIAN, 16, [['d8h4', { mate: -2 }]]);
  const after = pe(f.fenAfter, 16, [['d2d4', { mate: -3 }]]);
  const v = classifyMove({ facts: f, before, after });
  assert.equal(v.mateFound, 4);
  assert.equal(v.classification, 'excellent');

  // Lost a mate in 1 but still +10: inaccuracy + missedMate.
  const a2 = pe(f.fenAfter, 16, [['d2d4', { cp: -1200 }]]);
  const m1 = pe(ITALIAN, 16, [['d8h4', { mate: -1 }]]);
  const v2 = classifyMove({ facts: f, before: m1, after: a2 });
  assert.equal(v2.missedMate, 1);
  assert.equal(v2.classification, 'inaccuracy');

  // Lost a mate in 5 but still +12: probably just past the horizon, no flag.
  const m5 = pe(ITALIAN, 16, [['d8h4', { mate: -5 }]]);
  const v3 = classifyMove({ facts: f, before: m5, after: a2 });
  assert.equal(v3.missedMate, undefined);

  // Lost a mate and the position is now only +2: mistake at least.
  const a4 = pe(f.fenAfter, 16, [['d2d4', { cp: -200 }]]);
  const v4 = classifyMove({ facts: f, before: m1, after: a4 });
  assert.equal(v4.missedMate, 1);
  assert.ok(['mistake', 'blunder'].includes(v4.classification));
});

test('checkmate on the board is best with mateFound = 1, no engine needed', () => {
  const f = computeFacts('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8');
  const v = classifyMove({ facts: f, before: null, after: null });
  assert.equal(v.classification, 'best');
  assert.equal(v.mateFound, 1);
  assert.equal(v.basis, 'rules');
  assert.equal(scoreToString(v.evalAfter), '1-0');
});

test('stalemating a won position is a blunder', () => {
  const f = computeFacts('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7');
  const before = pe(f.fenBefore, 20, [['f1f8', { mate: 1 }]]);
  const v = classifyMove({ facts: f, before, after: null });
  assert.equal(v.classification, 'blunder');
  assert.equal(v.winAfter, 50);
});

test('brilliant needs a real sacrifice that is best and not already winning', () => {
  const fen = 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5';
  const f = computeFacts(fen, 'f3e5'); // Legal's mate pattern
  const before = pe(fen, 16, [['f3e5', { cp: 220 }], ['h2h3', { cp: 60 }], ['d2d3', { cp: 40 }]]);
  const after = pe(f.fenAfter, 16, [['g4d1', { cp: 215 }]]);
  assert.equal(classifyMove({ facts: f, before, after }).classification, 'brilliant');

  // Same sacrifice when the alternatives also win easily: just best.
  const easy = pe(fen, 16, [['f3e5', { cp: 900 }], ['h2h3', { cp: 800 }]]);
  const afterEasy = pe(f.fenAfter, 16, [['g4d1', { cp: 900 }]]);
  assert.notEqual(classifyMove({ facts: f, before: easy, after: afterEasy }).classification, 'brilliant');

  // Shallow search: no praise.
  const shallow = pe(fen, 8, [['f3e5', { cp: 220 }], ['h2h3', { cp: 60 }]]);
  assert.notEqual(classifyMove({ facts: f, before: shallow, after }).classification, 'brilliant');

  // A best move that is not a sacrifice (simple recapture) is never brilliant.
  const rfen = 'r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4';
  const r = computeFacts(rfen, 'd7c6');
  const rb = pe(rfen, 18, [['d7c6', { cp: 20 }], ['b7c6', { cp: 35 }]]);
  const ra = pe(r.fenAfter, 18, [['e1g1', { cp: 20 }]]);
  assert.equal(classifyMove({ facts: r, before: rb, after: ra }).classification, 'best');
});

test('great: the only good move (gap >= 15%), not for trivial moves', () => {
  const f = quietFacts('g8f6');
  const before = pe(ITALIAN, 16, [['g8f6', { cp: -30 }], ['a7a6', { cp: 250 }], ['h7h6', { cp: 300 }]]);
  const after = pe(f.fenAfter, 16, [['d2d3', { cp: -30 }]]);
  const v = classifyMove({ facts: f, before, after });
  assert.equal(v.classification, 'great');
  assert.ok((v.bestGap ?? 0) >= 15);
  // Second-best still clearly winning for the mover: not great.
  const both = pe(ITALIAN, 16, [['g8f6', { cp: -900 }], ['a7a6', { cp: -400 }]]);
  const after2 = pe(f.fenAfter, 16, [['d2d3', { cp: -900 }]]);
  assert.equal(classifyMove({ facts: f, before: both, after: after2 }).classification, 'best');
});

test('miss: failing to punish the opponent\'s blunder', () => {
  const f = quietFacts('a7a6');
  const prev = { classification: 'blunder', basis: 'engine', color: 'w' } as MoveVerdict;
  const before = pe(ITALIAN, 16, [['g8f6', { cp: -500 }]]);
  const after = pe(f.fenAfter, 16, [['d2d4', { cp: -150 }]]);
  const v = classifyMove({ facts: f, before, after, prev });
  assert.equal(v.classification, 'miss');
});

test('forced, book and placeholder verdicts', () => {
  const forced = computeFacts('7k/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2');
  assert.equal(classifyMove({ facts: forced, before: null, after: null }).classification, 'forced');
  const book = computeFacts('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'c7c5');
  const vb = classifyMove({ facts: book, before: null, after: null, opening: { eco: 'B20', name: 'Sicilian Defense' } });
  assert.equal(vb.classification, 'book');
  assert.equal(vb.basis, 'rules');
  const none = classifyMove({ facts: quietFacts(), before: null, after: null });
  assert.equal(none.basis, 'none');
  assert.equal(none.depth, 0);
});

test('gameAccuracy: weighted + harmonic mean per color', () => {
  const mk = (color: 'w' | 'b', acc: number, wb: number, wa: number): MoveVerdict => ({
    classification: 'good', bestUci: '', bestSan: '', isBest: false, evalBefore: { cp: 0 }, evalAfter: { cp: 0 },
    winBefore: wb, winAfter: wa, winDrop: wb - wa, accuracy: acc, depth: 16, color, basis: 'engine',
  });
  const vs = [mk('w', 100, 55, 55), mk('b', 90, 45, 43), mk('w', 95, 57, 56), mk('b', 30, 44, 20), mk('w', 100, 80, 80)];
  const w = gameAccuracy(vs, 'w')!;
  const b = gameAccuracy(vs, 'b')!;
  assert.ok(w > 95 && w <= 100, `white ${w}`);
  assert.ok(b < 70, `black ${b}`);
  assert.equal(gameAccuracy([], 'w'), null);
});
