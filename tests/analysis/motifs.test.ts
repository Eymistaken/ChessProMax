/**
 * Rules-only motif detection, SEE and facts() performance.
 * Every FEN below is a legal position (chess.js validates it in computeFacts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { computeFacts } from '../../src/analysis/motifs.ts';
import { computeDrama } from '../../src/analysis/drama.ts';
import { parseFen, see, sqIndex, epdKey } from '../../src/analysis/board.ts';
import type { MotifHit, MotifType, MoveFacts } from '../../src/analysis/types.ts';
import { KASPAROV_TOPALOV, OPERA_GAME, sanToUciList } from './support/games.ts';

function motif(f: MoveFacts, type: MotifType): MotifHit | undefined {
  return f.motifs.find((m) => m.type === type);
}
function types(f: MoveFacts): MotifType[] {
  return f.motifs.map((m) => m.type);
}
function has(f: MoveFacts, type: MotifType): boolean {
  return !!motif(f, type);
}

test('knight royal fork: Nd6+ forks king and queen', () => {
  const f = computeFacts('r1q1k2r/pp3ppp/8/1N6/8/8/PPP2PPP/R4RK1 w kq - 0 1', 'b5d6');
  const m = motif(f, 'royal-fork');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.focus, ['d6']);
  assert.deepEqual([...m.targets].sort(), ['c8', 'e8']);
  assert.equal(m.lines.length, 2);
  assert.ok(has(f, 'check'));
  assert.ok(!has(f, 'fork') && !has(f, 'family-fork'), 'exactly one fork kind');
});

test('family fork: Nc7+ forks king, queen and rook', () => {
  const f = computeFacts('r3k2r/pp3ppp/4q3/1N6/8/8/PPP2PPP/R2Q1RK1 w kq - 0 1', 'b5c7');
  const m = motif(f, 'family-fork');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual([...m.targets].sort(), ['a8', 'e6', 'e8']);
  assert.equal(m.weight, 1);
});

test('no royal fork when the forker is simply lost', () => {
  // Nd6+ "forks" Ke8/Qc8 but the c7 pawn takes the knight: statically that is a
  // knight offered with check (sacrifice) plus at most a low-weight fork.
  const f = computeFacts('r1q1k2r/ppp2ppp/8/1N6/8/8/PPP2PPP/R4RK1 w kq - 0 1', 'b5d6');
  assert.ok(!has(f, 'royal-fork') && !has(f, 'family-fork'), `motifs: ${types(f)}`);
  const fork = motif(f, 'fork');
  assert.ok(!fork || fork.weight < 0.4);
  assert.ok(has(f, 'sacrifice'));
});

test('absolute pin: Bb5 pins Nc6 to the king', () => {
  const f = computeFacts('r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4', 'f1b5');
  const m = motif(f, 'absolute-pin');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.focus, ['b5']);
  assert.deepEqual(m.targets, ['c6', 'e8']);
  assert.deepEqual(m.lines, [['b5', 'e8']]);
});

test('relative pin: Bg5 pins Nf6 to the queen (QGD)', () => {
  const f = computeFacts('rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 0 4', 'c1g5');
  const m = motif(f, 'pin');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.targets, ['f6', 'd8']);
});

test('skewer: Ra7+ skewers king and queen', () => {
  const f = computeFacts('8/3k3q/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a7');
  const m = motif(f, 'skewer');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.targets, ['d7', 'h7']);
  assert.deepEqual(m.lines, [['a7', 'h7']]);
});

test('discovered check: Nc5+ unmasks the e1 rook', () => {
  const f = computeFacts('4k3/pp3ppp/8/8/4N3/8/PPP2PPP/4R1K1 w - - 0 1', 'e4c5');
  const m = motif(f, 'discovered-check');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.ok(m.focus.includes('e1'));
  assert.deepEqual(m.lines, [['e1', 'e8']]);
  assert.ok(!has(f, 'double-check'));
});

test('double check: Nf6+ checks with knight and rook', () => {
  const f = computeFacts('4k3/pp3ppp/8/8/4N3/8/PPP2PPP/4R1K1 w - - 0 1', 'e4f6');
  const m = motif(f, 'double-check');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual([...m.focus].sort(), ['e1', 'f6']);
  assert.ok(has(f, 'discovered-check'));
});

test('smothered mate: Nf7#', () => {
  const f = computeFacts('6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7');
  assert.ok(f.isMate);
  assert.ok(has(f, 'checkmate') && has(f, 'smothered-mate'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'back-rank-mate'));
});

test('back-rank mate: Rd8#', () => {
  const f = computeFacts('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8');
  assert.ok(f.isMate);
  assert.ok(has(f, 'back-rank-mate'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'smothered-mate'));
});

test('checkmate drops material-winning motifs (Opera game Rd8# also "forks" b8)', () => {
  const chess = new Chess();
  const ucis = sanToUciList(OPERA_GAME);
  for (const u of ucis.slice(0, -1)) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  const f = computeFacts(chess.fen(), ucis[ucis.length - 1]);
  assert.ok(f.isMate);
  assert.ok(!has(f, 'fork'), `motifs: ${types(f)}`);
});

test('en passant', () => {
  const f = computeFacts('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6');
  assert.ok(f.isEnPassant);
  assert.equal(f.captured, 'p');
  const m = motif(f, 'en-passant');
  assert.ok(m);
  assert.deepEqual(m.targets, ['d5']);
});

test('castling both sides', () => {
  const fen = 'r3k2r/pppqbppp/2np1n2/4p3/4P3/2NP1N2/PPPQBPPP/R3K2R w KQkq - 0 1';
  const k = computeFacts(fen, 'e1g1');
  assert.equal(k.isCastle, 'k');
  assert.ok(has(k, 'castle-king'));
  assert.deepEqual([...motif(k, 'castle-king')!.focus].sort(), ['f1', 'g1']);
  const q = computeFacts(fen, 'e1c1');
  assert.equal(q.isCastle, 'q');
  assert.ok(has(q, 'castle-queen'));
});

test('underpromotion to a knight with check', () => {
  const f = computeFacts('8/5P1k/8/8/8/8/8/K7 w - - 0 1', 'f7f8n');
  assert.equal(f.promotion, 'n');
  assert.ok(has(f, 'underpromotion') && has(f, 'promotion') && f.isCheck, `motifs: ${types(f)}`);
  const q = computeFacts('8/5P1k/8/8/8/8/8/K7 w - - 0 1', 'f7f8q');
  assert.ok(has(q, 'promotion') && !has(q, 'underpromotion'));
});

test('stalemate', () => {
  const f = computeFacts('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7');
  assert.ok(f.isStalemate && f.isDraw);
  assert.ok(has(f, 'stalemate'));
});

test('forced: single legal move', () => {
  const f = computeFacts('7k/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2');
  assert.equal(f.legalMovesBefore, 1);
  assert.ok(has(f, 'queen-capture'));
});

test('hanging queen: quiet Qg4 into Bc8 is "hanging", not "sacrifice"', () => {
  const f = computeFacts('rnbqkbnr/ppp2ppp/3p4/4p3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'd1g4');
  assert.ok(has(f, 'hanging'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'sacrifice'));
  assert.equal(f.risk?.threatAfter, 9);
  assert.equal(motif(f, 'hanging')!.lines[0][0], 'c8');
});

test('Qxe5+?? offers the queen with check: flagged sacrifice (the verdict decides it is a blunder)', () => {
  const f = computeFacts('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'h5e5');
  assert.ok(has(f, 'sacrifice') && has(f, 'first-blood'), `motifs: ${types(f)}`);
  assert.equal(f.risk?.offered, 8);
});

test("Legal's mate Nxe5: sacrifice of the queen (SEE 6 for Bxd1, defended by the king)", () => {
  const f = computeFacts('rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', 'f3e5');
  assert.ok(has(f, 'sacrifice'), `motifs: ${types(f)}`);
  assert.equal(f.risk?.threatAfter, 6);
  assert.equal(f.risk?.offered, 5);
  assert.ok(has(f, 'discovered-attack'), 'the queen now hits g4');
});

test('Fried Liver Nxf7: sacrifice + low-weight fork, not a desperado', () => {
  // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng5 d5 5.exd5 Nxd5; the g5 knight is attacked
  // by Qd8 but could retreat, so it is not doomed.
  const f = computeFacts('r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6', 'g5f7');
  assert.ok(!has(f, 'desperado'), `motifs: ${types(f)}`);
  assert.ok(has(f, 'sacrifice'));
  const fork = motif(f, 'fork');
  assert.ok(fork && fork.weight < 0.4);
  assert.deepEqual([...fork.targets].sort(), ['d8', 'h8']);
  const d = computeDrama(f, null, { recentScores: [] });
  assert.equal(d.primary, 'sacrifice');
});

test('desperado: a trapped knight takes a pawn before dying', () => {
  // Nh8 is attacked by the king and every square it can reach loses it.
  const f = computeFacts('7N/5pkp/8/8/8/8/8/1K6 w - - 0 1', 'h8f7');
  assert.ok(has(f, 'desperado'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'sacrifice'));
});

test('recapture completes a trade (with history) and is not a sacrifice', () => {
  const history = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6'];
  const f = computeFacts('r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4', 'd7c6', { history });
  assert.equal(f.isRecapture, true);
  assert.ok(has(f, 'trade'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'sacrifice') && !has(f, 'hanging'));
});

test('queen trade offer: Qxd8+ Kxd8', () => {
  const f = computeFacts('3qk3/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1d8');
  assert.ok(has(f, 'trade') && has(f, 'queen-capture'), `motifs: ${types(f)}`);
  assert.ok(!has(f, 'sacrifice'));
});

test('attack on the queen: 2...Nf6 hits Qh5', () => {
  const f = computeFacts('rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', 'g8f6');
  const m = motif(f, 'attack-queen');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.lines, [['f6', 'h5']]);
});

test('mate threat: Bc4 sets up Qxf7# (Opera game, move 6)', () => {
  const f = computeFacts('rn1qkbnr/ppp2ppp/8/4p3/4P3/5Q2/PPP2PPP/RNB1KB1R w KQkq - 0 6', 'f1c4');
  const m = motif(f, 'mate-threat');
  assert.ok(m, `motifs: ${types(f)}`);
  assert.deepEqual(m.lines, [['f3', 'f7']]);
});

test('passed pawn reaching the 7th rank', () => {
  const f = computeFacts('8/8/3P4/8/8/k7/8/K7 w - - 0 1', 'd6d7');
  const m = motif(f, 'passed-pawn');
  assert.ok(m);
  assert.deepEqual(m.targets, ['d8']);
  assert.ok(m.weight >= 0.7);
});

test('king walk with queens on the board', () => {
  const f = computeFacts('rnbqkbnr/pppppppp/8/8/8/4K3/PPPP1PPP/RNBQ1BNR w kq - 0 1', 'e3f4');
  assert.ok(has(f, 'king-walk'), `motifs: ${types(f)}`);
});

test('first blood only on the first capture of a full board', () => {
  const f = computeFacts('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2', 'e4d5');
  assert.ok(has(f, 'first-blood'));
  const g = computeFacts('rnbqkbnr/ppp2ppp/8/3pp3/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3', 'd1h5');
  assert.ok(!has(g, 'first-blood'));
});

test('threefold repetition from history marks isDraw', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const history = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1'];
  const chess = new Chess(start);
  for (const u of history) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
  const f = computeFacts(chess.fen(), 'f6g8', { history });
  assert.equal(f.isDraw, true);
  const g = computeFacts(chess.fen(), 'f6g8');
  assert.equal(g.isDraw, false, 'without history the repetition is unknown');
});

test('SEE: exact values, x-rays, pins and king captures', () => {
  // Bxd1 wins the queen but the bishop is lost to the king: +6.
  const b = parseFen('rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R b KQkq - 0 5').sq;
  assert.equal(see(b, sqIndex('g4'), sqIndex('d1')), 6);
  // Rook battery x-ray: Rxd5 with a second rook behind vs one defender.
  const x = parseFen('3r2k1/8/8/3p4/8/8/3R4/3RK3 w - - 0 1').sq;
  assert.equal(see(x, sqIndex('d2'), sqIndex('d5')), 1);
  // Without the back rook the capture loses the exchange: 1 - 5.
  const y = parseFen('3r2k1/8/8/3p4/8/8/3R4/4K3 w - - 0 1').sq;
  assert.equal(see(y, sqIndex('d2'), sqIndex('d5')), -4);
  // A pinned defender does not count: the f6 knight is pinned by Bg5... to the queen
  // only (relative), so it still recaptures; an absolutely pinned one does not.
  const p = parseFen('4k3/8/2n5/1B6/3P4/8/8/4K3 w - - 0 1').sq; // Nc6 pinned to Ke8 by Bb5
  assert.equal(see(p, sqIndex('d4'), sqIndex('d5')), 0, 'quiet push d5: the pinned knight cannot take');
  // The king may not capture a defended piece.
  const k = parseFen('8/8/8/4k3/4P3/3P4/8/4K3 b - - 0 1').sq;
  assert.ok(see(k, sqIndex('e5'), sqIndex('e4')) < 0);
});

test('epdKey normalizes en passant squares that cannot be used', () => {
  const a = epdKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  const b = epdKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  assert.equal(a, b);
  const c = epdKey('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3');
  assert.ok(c.endsWith(' f6'));
});

test('benchmark: facts() averages well under 10 ms over real games', () => {
  const games = [OPERA_GAME, KASPAROV_TOPALOV];
  // Warm up the JIT once so the measurement reflects steady state.
  computeFacts('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4');
  let n = 0;
  let total = 0;
  let max = 0;
  for (const g of games) {
    const ucis = sanToUciList(g);
    const chess = new Chess();
    const hist: string[] = [];
    for (const u of ucis) {
      const fen = chess.fen();
      const t = performance.now();
      const f = computeFacts(fen, u, { history: hist });
      const dt = performance.now() - t;
      total += dt;
      max = Math.max(max, dt);
      n++;
      chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      assert.equal(f.fenAfter, chess.fen());
      hist.push(u);
    }
  }
  const avg = total / n;
  console.log(`facts(): ${n} moves, avg ${avg.toFixed(3)} ms, max ${max.toFixed(2)} ms`);
  assert.ok(avg < 10, `average ${avg} ms`);
});

test('fuzz: facts() + drama() never throw on random legal games', () => {
  let seed = 987654321;
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let n = 0;
  let total = 0;
  for (let g = 0; g < 40; g++) {
    const chess = new Chess();
    const hist: string[] = [];
    const scores: number[] = [];
    for (let p = 0; p < 160 && !chess.isGameOver(); p++) {
      const moves = chess.moves({ verbose: true });
      const sharp = moves.filter((m) => m.captured || m.san.includes('+') || m.promotion);
      const pool = sharp.length > 0 && rnd() < 0.5 ? sharp : moves;
      const m = pool[Math.floor(rnd() * pool.length)];
      const fen = chess.fen();
      const uci = m.from + m.to + (m.promotion ?? '');
      const t = performance.now();
      const f = computeFacts(fen, uci, g % 2 === 0 ? { history: hist } : {});
      const d = computeDrama(f, null, { recentScores: scores.slice(-8) });
      total += performance.now() - t;
      n++;
      assert.ok(d.score >= 0 && d.score <= 100);
      scores.push(d.score);
      chess.move(m.san);
      assert.equal(f.fenAfter, chess.fen());
      hist.push(uci);
    }
  }
  console.log(`fuzz: ${n} random moves, facts+drama avg ${(total / n).toFixed(3)} ms`);
  assert.ok(total / n < 5);
});
