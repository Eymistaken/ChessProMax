import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { tvClocks, tvPath, tvSnapshot, tvUnderway } from '../../src/online/tv.ts';

test('TV falls back to the selected game, with the correct orientation and account IDs', () => {
  const channel = { gameId: 'abcd1234', color: 'black' as const, user: { id: 'b', name: 'B' } };
  const game = { id: channel.gameId, moves: 'e4 e5', players: { black: { user: channel.user, rating: 2040 } } };
  const d = tvSnapshot(channel, game);
  assert.equal(d.orientation, 'black');
  assert.equal(d.players.find(p => p.color === 'black')?.user?.id, 'b');
  const chess = new Chess();
  chess.move('e4');
  chess.move('e5');
  assert.equal(d.fen, chess.fen());
  assert.throws(() => tvSnapshot(channel, { ...game, id: 'other' }));
  assert.throws(() => tvSnapshot(channel, { ...game, variant: 'atomic' }));
});

/** The position after each of these moves. */
function positions(sans: string[], start?: string): string[] {
  const c = new Chess(start);
  return [c.fen(), ...sans.map((san) => (c.move(san), c.fen()))];
}

test('TV fills in the moves the export of a running game leaves out', () => {
  const p = positions(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6', 'c3', 'O-O']);
  assert.deepEqual(tvPath(p[6], p[7]), ['e1g1']);
  assert.deepEqual(tvPath(p[6], p[8], 'g8f6'), ['e1g1', 'g8f6']);
  assert.deepEqual(tvPath(p[6], p[9])?.length, 3);
  assert.deepEqual(tvPath(p[8], p[12])?.length, 4);
  assert.deepEqual(tvPath(p[6], p[6]), []);
  assert.equal(tvPath(p[6], p[11]), null, 'five missing moves are not searched');
  assert.equal(tvPath(p[9], p[6]), null, 'an older position is never "ahead"');
});

test('TV finds the way to a position sent without its move number', () => {
  const p = positions(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O']);
  const bare = p[10].split(' ')[0] + ' w - - 0 1';
  assert.deepEqual(tvPath(p[8], bare), ['g1f3', 'e8g8']);
  assert.deepEqual(tvPath(p[10], bare), []);
});

test('TV: en passant, promotion and both sides castling among the missing moves', () => {
  const ep = positions(['e5', 'd5', 'exd6', 'Kd7'], '4k3/3p4/8/8/4P3/8/8/4K3 w - - 0 20');
  // d7-d6 and exd6 leads to the same position: any line that arrives is right.
  const line = tvPath(ep[0], ep[4])!;
  const c = new Chess(ep[0]);
  for (const u of line) c.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
  assert.equal(line.length, 4);
  assert.equal(c.fen().split(' ')[0], ep[4].split(' ')[0]);
  assert.deepEqual(tvPath(ep[1], ep[3], 'e5d6'), ['d7d6', 'e5d6']);
  const promo = positions(['g8=Q', 'Kd7', 'Qg7+'], '4k3/6P1/8/8/8/8/8/4K3 w - - 0 40');
  assert.deepEqual(tvPath(promo[0], promo[3]), ['g7g8q', 'e8d7', 'g8g7']);
  const both = positions(['O-O', 'O-O-O', 'a3'], 'r3k3/p7/8/8/8/8/P7/4K2R w Kq - 0 20');
  assert.deepEqual(tvPath(both[0], both[3])?.length, 3);
});

test('TV: the search for missing moves stays short, whatever the position', () => {
  const busy = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2Q1RK1 w - - 0 9';
  const p = positions(['Ne5', 'Qb6', 'Rb1', 'a5'], busy);
  const t = performance.now();
  assert.deepEqual(tvPath(p[0], p[4])?.length, 4);
  // A position that no line reaches: every branch has to be given up.
  assert.equal(tvPath(p[0], '4k3/8/8/8/8/8/8/4K3 w - - 0 11'), null);
  assert.ok(performance.now() - t < 1500, `took ${Math.round(performance.now() - t)} ms`);
});

test('TV clocks run in a game joined in the middle, and wait in a new one', () => {
  const [start] = positions([]);
  assert.equal(tvUnderway(start, 0), false);
  assert.equal(tvUnderway(start, 1), false);
  assert.equal(tvUnderway(start, 2), true);
  assert.equal(tvUnderway('8/4Qp1k/8/8/7P/1q2p1K1/6P1/8 w - - 9 45', 0), true);
});

test('TV clocks come from the export, less the time already spent on this move', () => {
  const ex = { id: 'abcd1234', clock: { initial: 600, increment: 0 }, clocks: [60000, 60000, 59000, 55000, 57000], lastMoveAt: 1_000_000 };
  const black = positions(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])[5];
  assert.deepEqual(tvClocks(ex, black, 1_020_000), { w: 570_000, b: 530_000 });
  assert.deepEqual(tvClocks(ex, black, 900_000), { w: 570_000, b: 550_000 }, 'a device clock that is behind changes nothing');
  assert.deepEqual(tvClocks(ex, black, 99_000_000), { w: 570_000, b: 550_000 }, 'nor does one far ahead');
  assert.equal(tvClocks({ id: 'x' }, black), null);
  assert.equal(tvClocks(null, black), null);
});
