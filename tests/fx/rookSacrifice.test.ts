import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFacts } from '../../src/analysis/motifs.ts';
import { placeholderVerdict } from '../../src/analysis/classify.ts';
import type { MoveVerdict } from '../../src/analysis/types.ts';
import { acceptedRookSacrifice, cinematicFacts } from '../../src/fx/rookSacrifice.ts';

const mate = '6k1/3p1pp1/8/6N1/8/3Q4/8/6KR w - - 0 1';

function pair(fen: string, first: string, second: string, overrides: Partial<MoveVerdict> = {}) {
  const offer = computeFacts(fen, first);
  const reply = computeFacts(offer.fenAfter, second, { prevMove: offer });
  const verdict: MoveVerdict = {
    ...placeholderVerdict(offer), basis: 'engine', depth: 14, isBest: true, classification: 'best', ...overrides,
  };
  const plies = [{ ...offer, verdict }, reply];
  return { offer, reply, plies, plays: acceptedRookSacrifice(plies, 1, reply) };
}

test('Rh8+ Kxh8 Qh7# plays on acceptance, leaving the engine facts intact', () => {
  const { offer, reply, plays } = pair(mate, 'h1h8', 'g8h8', { mateFound: 2 });
  assert.ok(computeFacts(reply.fenAfter, 'd3h7').isMate);
  assert.ok(!cinematicFacts(offer).motifs.some(m => m.type === 'sacrifice'));
  assert.ok(cinematicFacts(offer).motifs.some(m => m.type === 'check'));
  assert.ok(offer.motifs.some(m => m.type === 'sacrifice'));
  assert.ok(plays);
});

test('skip the detour when Qd8 is already mate', () => {
  const direct = mate.replace('3p1pp1', '5pp1');
  assert.ok(computeFacts(direct, 'd3d8').isMate);
  assert.ok(!pair(direct, 'h1h8', 'g8h8', { evalBefore: { mate: 1 }, mateFound: 2 }).plays);
});

test('Kasparov–Topalov 24.Rxd4 cxd4 qualifies even though static gain is below five', () => {
  const { offer, plays } = pair('b2r3r/k4p1p/p2q1np1/NppP4/3p1Q2/P4PPB/1PP4P/1K1RR3 w - - 1 24', 'd1d4', 'c5d4', { classification: 'brilliant' });
  assert.equal(offer.risk?.threatAfter, 4);
  assert.ok(plays);
});

test('no edit for declining the offer, losing a different piece, a hanging rook or a trade', () => {
  assert.ok(!pair(mate.replace('3p1pp1', '3p1p2'), 'h1h8', 'g8g7').plays);
  assert.ok(!pair('1r4k1/8/8/8/8/8/1Q6/6KR w - - 0 1', 'h1h3', 'b8b2').plays);
  assert.ok(!pair('7k/8/8/8/3p4/8/4R3/K7 w - - 0 1', 'e2e3', 'd4e3').plays);
  assert.ok(!pair('r5k1/8/8/8/r7/8/8/R5K1 w - - 0 1', 'a1a4', 'a8a4').plays);
});

test('a rook check without compensation, incomplete searches and stale verdicts stay quiet', () => {
  const bad = pair('6k1/5pp1/8/8/8/8/8/6KR w - - 0 1', 'h1h8', 'g8h8', { classification: 'blunder' });
  assert.ok(bad.offer.motifs.some(m => m.type === 'sacrifice'));
  assert.ok(!bad.plays);
  for (const v of [{ basis: 'none' }, { depth: 4 }, { winAfter: 12 }, { winDrop: 20 }, { missedMate: 2 }] as const) {
    assert.ok(!pair(mate, 'h1h8', 'g8h8', v).plays);
  }
  const { reply, plies } = pair(mate, 'h1h8', 'g8h8');
  assert.ok(!acceptedRookSacrifice([], 0, reply));
  assert.ok(!acceptedRookSacrifice([{ ...plies[0], verdict: undefined }], 1, reply));
  assert.ok(!acceptedRookSacrifice([{ ...plies[0], fenAfter: mate }], 1, reply));
});

test('the black rook works too, and the actual reply must win material', () => {
  assert.ok(pair('6kr/8/3q4/8/6n1/8/3P1PP1/6K1 b - - 0 1', 'h8h1', 'g1h1').plays);
  const fen = '4r1k1/8/3p4/4n3/5P2/8/8/4R1K1 w - - 0 1';
  assert.ok(pair(fen, 'e1e5', 'd6e5').plays);
  assert.ok(!pair(fen, 'e1e5', 'e8e5').plays);
});

test('a recapture is not a new offer, even if the king takes the rook', () => {
  const { plies, reply } = pair('6kn/5pp1/8/6N1/8/3Q4/8/6KR w - - 0 2', 'h1h8', 'g8h8');
  const previous = computeFacts('6kB/5pp1/6n1/6N1/8/3Q4/8/6KR b - - 0 1', 'g6h8');
  assert.equal(previous.fenAfter, plies[0].fenBefore);
  assert.ok(!acceptedRookSacrifice([previous, ...plies], 2, reply));
});
