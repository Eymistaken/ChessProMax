import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { premoveDests } from '../../src/core/premove.ts';

const dests = (fen: string, from: string) => {
  const c = new Chess(fen);
  return premoveDests(c.board(), from, fen.split(' ')[2]).sort();
};

test('knight premoves reach every jump square, own pieces included (recaptures)', () => {
  // After 1.e4, White to premove while Black thinks.
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  assert.deepEqual(dests(fen, 'g1'), ['e2', 'f3', 'h3']);
  assert.deepEqual(dests(fen, 'b1'), ['a3', 'c3', 'd2']);
});

test('sliders stop on their own pieces and see through one enemy piece only', () => {
  const fen = '4k3/8/8/8/8/8/8/R2nn1K1 b - - 0 1';
  // a1 rook: up the a-file freely; right along rank 1 through d1 (enemy) to e1 (second enemy), not beyond.
  const d = dests(fen, 'a1');
  assert.ok(d.includes('a8') && d.includes('a2'));
  assert.ok(d.includes('b1') && d.includes('c1') && d.includes('d1') && d.includes('e1'));
  assert.ok(!d.includes('f1') && !d.includes('g1'));
  // Own blocker: the bishop on c1 cannot go past the pawn on d2, but may recapture there.
  const fen2 = '4k3/8/8/8/8/8/3P4/2B1K3 b - - 0 1';
  const b = dests(fen2, 'c1');
  assert.ok(b.includes('d2') && !b.includes('e3'));
  assert.ok(b.includes('b2') && b.includes('a3'));
});

test('pawns push only into squares not held by their own side and capture on both diagonals', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1';
  assert.deepEqual(dests(start, 'e2'), ['d3', 'e3', 'e4', 'f3']);
  assert.deepEqual(dests(start, 'a2'), ['a3', 'a4', 'b3']);
  // Own piece in front: no push at all, diagonals stay.
  const blocked = '4k3/8/8/8/8/4N3/4P3/4K3 b - - 0 1';
  assert.deepEqual(dests(blocked, 'e2'), ['d3', 'f3']);
  // Two enemy pieces in front: the single push may open, the double push cannot.
  const twoEnemies = '4k3/8/8/8/4n3/4n3/4P3/4K3 b - - 0 1';
  assert.deepEqual(dests(twoEnemies, 'e2'), ['d3', 'e3', 'f3']);
  // Black pawns go down the board.
  const black = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1';
  assert.deepEqual(dests(black, 'd7'), ['c6', 'd5', 'd6', 'e6']);
});

test('castling premoves need the right, the rook at home and no own piece in between', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1';
  const w = dests(fen, 'e1');
  assert.ok(w.includes('g1') && w.includes('c1'));
  const noRights = 'r3k2r/8/8/8/8/8/8/R3K2R b kq - 0 1';
  const n = dests(noRights, 'e1');
  assert.ok(!n.includes('g1') && !n.includes('c1'));
  const blocked = 'r3k2r/8/8/8/8/8/8/RN2K1NR b KQkq - 0 1';
  const bl = dests(blocked, 'e1');
  assert.ok(!bl.includes('g1') && !bl.includes('c1'));
  const black = dests('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e8');
  assert.ok(black.includes('g8') && black.includes('c8'));
});

test('every legal move is also a premove destination (so a premove is never refused for being too strict)', () => {
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  ];
  for (const fen of fens) {
    const c = new Chess(fen);
    for (const m of c.moves({ verbose: true })) {
      const d = premoveDests(c.board(), m.from, fen.split(' ')[2]);
      assert.ok(d.includes(m.to), `${fen}: ${m.san} (${m.from}${m.to}) missing from premove targets`);
    }
  }
});
