import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { computeFacts } from '../../src/analysis/motifs.ts';
import { computeDrama } from '../../src/analysis/drama.ts';
import type { Classification, MoveFacts, MoveVerdict } from '../../src/analysis/types.ts';
import { KASPAROV_TOPALOV, OPERA_GAME, sanToUciList } from './support/games.ts';

function verdict(classification: Classification, extra: Partial<MoveVerdict> = {}): MoveVerdict {
  return {
    classification, bestUci: '', bestSan: '', isBest: classification === 'best', evalBefore: { cp: 0 },
    evalAfter: { cp: 0 }, winBefore: 50, winAfter: 50, winDrop: 0, accuracy: 100, depth: 16, basis: 'engine', ...extra,
  };
}
const ctx = { recentScores: [] as number[] };

test('quiet developing moves are tier 0-1', () => {
  const f = computeFacts('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3');
  assert.ok(computeDrama(f, null, ctx).tier <= 1);
  assert.ok(computeDrama(f, verdict('book'), ctx).tier <= 1);
  const c = computeFacts('r3k2r/pppqbppp/2np1n2/4p3/4P3/2NP1N2/PPPQBPPP/R3K2R w KQkq - 0 1', 'e1g1');
  assert.ok(computeDrama(c, verdict('best'), ctx).tier <= 1);
});

test('royal fork is tier 4-5, family fork tier 5', () => {
  const rf = computeFacts('r1q1k2r/pp3ppp/8/1N6/8/8/PPP2PPP/R4RK1 w kq - 0 1', 'b5d6');
  const d = computeDrama(rf, null, ctx);
  assert.ok(d.tier >= 4, `royal fork tier ${d.tier} (${d.score})`);
  assert.equal(d.primary, 'royal-fork');
  const ff = computeFacts('r3k2r/pp3ppp/4q3/1N6/8/8/PPP2PPP/R2Q1RK1 w kq - 0 1', 'b5c7');
  assert.equal(computeDrama(ff, verdict('best'), ctx).tier, 5);
});

test('checkmate is always tier 5', () => {
  const f = computeFacts('6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7');
  const d = computeDrama(f, null, ctx);
  assert.equal(d.tier, 5);
  assert.equal(d.primary, 'smothered-mate');
  assert.equal(d.reasons[0], 'smothered-mate');
});

test('brilliant queen sacrifice is tier 4-5; the same move judged a blunder becomes the blunder', () => {
  const f = computeFacts('rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9', 'd3d8');
  const brilliant = computeDrama(f, verdict('brilliant', { mateFound: 3 }), ctx);
  assert.ok(brilliant.tier >= 4);
  assert.equal(brilliant.primary, 'brilliant');
  const q = computeFacts('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'h5e5');
  const blunder = computeDrama(q, verdict('blunder', { winDrop: 45 }), ctx);
  assert.equal(blunder.primary, 'blunder');
  assert.ok(blunder.tier >= 3);
});

test('context: a calm stretch, a check storm and a low clock raise the score', () => {
  const f = computeFacts('rnbqkbnr/ppp2ppp/3p4/4p3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'd1g4');
  const v = verdict('blunder', { winDrop: 40 });
  const busy = computeDrama(f, v, { recentScores: [60, 70, 65, 80, 55, 60] });
  const calm = computeDrama(f, v, { recentScores: [3, 5, 2, 8, 4, 6] });
  assert.ok(calm.score > busy.score);
  assert.ok(calm.reasons.includes('out-of-nowhere'));
  const clock = computeDrama(f, v, { recentScores: [60, 70, 65, 80, 55, 60], clockMsMover: 5000 });
  assert.ok(clock.score > busy.score && clock.reasons.includes('time-scramble'));

  const chk = computeFacts('4k3/pp3ppp/8/8/4N3/8/PPP2PPP/4R1K1 w - - 0 1', 'e4c5');
  const plain = computeDrama(chk, null, { recentScores: [] });
  const storm = computeDrama(chk, null, { recentScores: [], recentMotifs: [['check'], [], ['check'], []] });
  assert.ok(storm.score > plain.score && storm.reasons.includes('check-storm'));
});

test('rules-only drama over real games keeps most moves quiet', () => {
  const tiers = [0, 0, 0, 0, 0, 0];
  for (const g of [OPERA_GAME, KASPAROV_TOPALOV]) {
    const chess = new Chess();
    const scores: number[] = [];
    for (const u of sanToUciList(g)) {
      const f: MoveFacts = computeFacts(chess.fen(), u);
      const d = computeDrama(f, null, { recentScores: scores.slice(-8) });
      tiers[d.tier]++;
      scores.push(d.score);
      chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    }
  }
  const total = tiers.reduce((a, b) => a + b, 0);
  console.log(`rules-only tier distribution over ${total} plies: ${tiers.join(' / ')}`);
  assert.ok((tiers[0] + tiers[1]) / total >= 0.6);
  assert.ok(tiers[5] >= 1, 'the Opera game ends in mate');
  assert.ok((tiers[4] + tiers[5]) / total <= 0.15);
});
