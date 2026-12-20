import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { tvSnapshot, tvPath } from '../../src/online/tv.ts';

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

test('TV skips a delayed export without searching the game tree', () => {
  const c = new Chess();
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']) c.move(san);
  const start = c.fen();
  c.move('O-O');
  assert.deepEqual(tvPath(start, c.fen()), ['e1g1']);
  c.move('Nf6');
  assert.deepEqual(tvPath(start, c.fen(), 'g8f6'), ['e1g1', 'g8f6']);
  for (const san of ['d3', 'd6']) c.move(san);
  assert.equal(tvPath(start, c.fen()), null);
  assert.equal(tvPath(start, c.fen(), 'd7d6'), null);
});
