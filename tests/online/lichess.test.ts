/**
 * The pure Lichess helpers: move-list sync, Lichess data mapping, fair-play
 * filtering, SHA-256 / PKCE helpers and decline texts. (gameLink.ts needs a
 * module hook to load under Node: see gameLink.test.ts.)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Chess } from 'chess.js';
import { castleForm, diffMoves, findPath, normalizeMoves, playUci, plyOf, samePosition } from '../../src/online/sync.ts';
import { completeFen, placementOf, playerLabel, resultOf, timeControlOf, tvLabel } from '../../src/online/mapping.ts';
import { FAIR_MOTIFS, fairFacts } from '../../src/online/fairplay.ts';
import { base64Url, randomToken, sha256, sha256Sync } from '../../src/online/sha256.ts';
import { declineText } from '../../src/online/strings.ts';
import { settings } from '../../src/core/settings.ts';
import type { MotifHit, MotifType, MoveFacts } from '../../src/analysis/types.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The FEN after playing `moves` (UCI) from `start`. */
const fenAfter = (moves: string[], start = START): string => {
  const c = new Chess(start);
  for (const m of moves) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  return c.fen();
};

// ------------------------------------------------------------------
// sync.ts
// ------------------------------------------------------------------

test('diffMoves: identical lists are the same, a longer server list appends', () => {
  assert.deepEqual(diffMoves(['e2e4', 'e7e5'], ['e2e4', 'e7e5']), { kind: 'same' });
  assert.deepEqual(diffMoves(['e2e4'], ['e2e4', 'e7e5', 'g1f3']), { kind: 'append', moves: ['e7e5', 'g1f3'] });
  assert.deepEqual(diffMoves([], ['e2e4']), { kind: 'append', moves: ['e2e4'] });
});

test('diffMoves: a takeback on the server rewinds the board', () => {
  assert.deepEqual(diffMoves(['e2e4', 'e7e5', 'g1f3'], ['e2e4', 'e7e5']), { kind: 'rewind', to: 2 });
  assert.deepEqual(diffMoves(['e2e4', 'e7e5', 'g1f3', 'b8c6'], ['e2e4', 'e7e5']), { kind: 'rewind', to: 2 });
  // Back to the very start.
  assert.deepEqual(diffMoves(['e2e4'], []), { kind: 'rewind', to: 0 });
});

test('diffMoves: moves still in flight keep the board ahead; more than that rewinds', () => {
  const local = ['e2e4', 'e7e5', 'g1f3'];
  assert.deepEqual(diffMoves(local, ['e2e4', 'e7e5'], 1), { kind: 'same' });
  assert.deepEqual(diffMoves(local, ['e2e4'], 2), { kind: 'same' });
  assert.deepEqual(diffMoves(local, ['e2e4'], 1), { kind: 'rewind', to: 1 });
  assert.deepEqual(diffMoves(['e2e4'], [], 1), { kind: 'same' });
  // inFlight does not matter when the lists already agree or the server is ahead.
  assert.deepEqual(diffMoves(local, local, 3), { kind: 'same' });
  assert.deepEqual(diffMoves(['e2e4'], ['e2e4', 'e7e5'], 1), { kind: 'append', moves: ['e7e5'] });
});

test('diffMoves: a divergence rewinds to the common prefix, or resets at move 1', () => {
  assert.deepEqual(diffMoves(['e2e4', 'e7e5', 'g1f3'], ['e2e4', 'c7c5', 'g1f3']), { kind: 'rewind', to: 1 });
  assert.deepEqual(diffMoves(['e2e4', 'e7e5', 'g1f3'], ['e2e4', 'e7e5', 'b1c3', 'b8c6']), { kind: 'rewind', to: 2 });
  // In-flight moves never excuse a disagreement.
  assert.deepEqual(diffMoves(['e2e4', 'e7e5', 'g1f3'], ['e2e4', 'c7c5'], 2), { kind: 'rewind', to: 1 });
  assert.deepEqual(diffMoves(['e2e4', 'e7e5'], ['d2d4', 'd7d5']), { kind: 'reset' });
  assert.deepEqual(diffMoves(['e2e4'], ['d2d4']), { kind: 'reset' });
});

test('diffMoves: empty lists', () => {
  assert.deepEqual(diffMoves([], []), { kind: 'same' });
  assert.deepEqual(diffMoves([], [], 2), { kind: 'same' });
});

test('normalizeMoves: castling comes out in the king-destination form whatever Lichess sent', () => {
  const kingSide = ['e2e4', 'e7e5', 'g1f3', 'g8f6', 'f1c4', 'f8c5'];
  assert.deepEqual(normalizeMoves(START, [...kingSide, 'e1g1', 'e8g8']), [...kingSide, 'e1g1', 'e8g8']);
  assert.deepEqual(normalizeMoves(START, [...kingSide, 'e1h1', 'e8h8']), [...kingSide, 'e1g1', 'e8g8']);
  const queenSide = ['d2d4', 'd7d5', 'b1c3', 'b8c6', 'c1f4', 'c8f5', 'd1d2', 'd8d7'];
  assert.deepEqual(normalizeMoves(START, [...queenSide, 'e1a1', 'e8a8']), [...queenSide, 'e1c1', 'e8c8']);
  assert.deepEqual(normalizeMoves(START, [...queenSide, 'e1c1', 'e8c8']), [...queenSide, 'e1c1', 'e8c8']);
  assert.deepEqual(normalizeMoves(START, []), []);
});

test('normalizeMoves: games from a position replay from their FEN', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  assert.deepEqual(normalizeMoves(fen, ['e1h1', 'e8a8']), ['e1g1', 'e8c8']);
  assert.deepEqual(normalizeMoves(fen, ['e1a1', 'e8h8']), ['e1c1', 'e8g8']);
  // Black to move in the FEN: a white move first is illegal.
  assert.deepEqual(normalizeMoves('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', ['e8h8', 'e1a1']), ['e8g8', 'e1c1']);
  assert.deepEqual(normalizeMoves('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', ['e1h1']), []);
  // An unreadable start position gives nothing.
  assert.deepEqual(normalizeMoves('not a fen', ['e2e4']), []);
});

test('normalizeMoves: stops at the first illegal move', () => {
  assert.deepEqual(normalizeMoves(START, ['e2e4', 'e7e5', 'e1g1', 'g1f3']), ['e2e4', 'e7e5']);
  assert.deepEqual(normalizeMoves(START, ['e2e5', 'e7e5']), []);
  assert.deepEqual(normalizeMoves(START, ['e2e4', 'xx', 'e7e5']), ['e2e4']);
  assert.deepEqual(normalizeMoves(START, ['e2e4', '']), ['e2e4']);
});

test('normalizeMoves: promotions keep their letter', () => {
  assert.deepEqual(normalizeMoves('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a7a8q']), ['a7a8q']);
  assert.deepEqual(normalizeMoves('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a7a8n', 'h7g6']), ['a7a8n', 'h7g6']);
  assert.deepEqual(normalizeMoves('1r5k/P7/8/8/8/8/8/K7 w - - 0 1', ['a7b8r']), ['a7b8r']);
  assert.deepEqual(normalizeMoves('k7/8/8/8/8/8/7p/K7 b - - 0 1', ['h2h1b']), ['h2h1b']);
});

test('castleForm: king-takes-own-rook on the same rank becomes the king destination', () => {
  const c = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(castleForm(c, 'e1h1'), 'e1g1');
  assert.equal(castleForm(c, 'e1a1'), 'e1c1');
  assert.equal(castleForm(c, 'e8h8'), 'e8g8');
  assert.equal(castleForm(c, 'e8a8'), 'e8c8');
  // Already in the board's form, or not a king move: unchanged.
  assert.equal(castleForm(c, 'e1g1'), 'e1g1');
  assert.equal(castleForm(c, 'e1c1'), 'e1c1');
  assert.equal(castleForm(c, 'a1h1'), 'a1h1');
  assert.equal(castleForm(c, 'e1f1'), 'e1f1');
  // An empty square, or a square off the board.
  assert.equal(castleForm(c, 'd4d5'), 'd4d5');
  assert.equal(castleForm(c, 'zz'), 'zz');
});

test('castleForm: enemy rooks and rooks on another rank are not castling', () => {
  // King takes an enemy rook next to it.
  assert.equal(castleForm(new Chess('4k3/8/8/8/8/8/8/4Kr2 w - - 0 1'), 'e1f1'), 'e1f1');
  // Own rook right in front of the king (different rank).
  assert.equal(castleForm(new Chess('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1'), 'e1e2'), 'e1e2');
});

test('playUci plays a move in either castling form and returns the board form', () => {
  const c = new Chess();
  assert.equal(playUci(c, 'e2e4'), 'e2e4');
  assert.equal(c.turn(), 'b');

  const k = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(playUci(k, 'e1h1'), 'e1g1');
  assert.equal(k.get('g1')?.type, 'k');
  assert.equal(k.get('f1')?.type, 'r');
  assert.equal(playUci(k, 'e8a8'), 'e8c8');
  assert.equal(k.get('c8')?.type, 'k');
  assert.equal(k.get('d8')?.type, 'r');

  const p = new Chess('8/P6k/8/8/8/8/8/K7 w - - 0 1');
  assert.equal(playUci(p, 'a7a8n'), 'a7a8n');
  assert.equal(p.get('a8')?.type, 'n');
});

test('playUci returns null for illegal or garbled moves and leaves the position alone', () => {
  const c = new Chess();
  const before = c.fen();
  assert.equal(playUci(c, 'e2e5'), null);
  assert.equal(playUci(c, 'e7e5'), null);
  assert.equal(playUci(c, 'zz'), null);
  assert.equal(playUci(c, ''), null);
  assert.equal(c.fen(), before);
});

test('samePosition compares pieces and side to move only', () => {
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
  assert.ok(samePosition(e4, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'));
  assert.ok(samePosition(e4, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 7 42'));
  assert.ok(samePosition(`  ${e4}  `, e4));
  assert.ok(!samePosition(e4, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1'));
  assert.ok(!samePosition(e4, START));
  // A bare placement counts as White to move.
  assert.ok(samePosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', START));
  assert.ok(!samePosition('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', e4));
});

test('findPath: same position needs no move; one or two missed moves are found', () => {
  assert.deepEqual(findPath(START, START), []);
  assert.deepEqual(findPath(START, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 5 9'), []);
  assert.deepEqual(findPath(START, fenAfter(['e2e4'])), ['e2e4']);
  assert.deepEqual(findPath(START, fenAfter(['e2e4', 'e7e5'])), ['e2e4', 'e7e5']);
  assert.deepEqual(findPath(fenAfter(['e2e4']), fenAfter(['e2e4', 'e7e5', 'g1f3'])), ['e7e5', 'g1f3']);
  // Deeper with a larger budget.
  assert.deepEqual(findPath(START, fenAfter(['e2e4', 'e7e5', 'g1f3']), 3), ['e2e4', 'e7e5', 'g1f3']);
});

test('findPath: the known last move narrows the search', () => {
  assert.deepEqual(findPath(START, fenAfter(['e2e4']), 2, 'e2e4'), ['e2e4']);
  assert.deepEqual(findPath(START, fenAfter(['e2e4', 'e7e5']), 2, 'e7e5'), ['e2e4', 'e7e5']);
  assert.deepEqual(findPath(START, fenAfter(['e2e4']), 1, 'e2e4'), ['e2e4']);
  // A last move that is not the one played: no line ends with it.
  assert.equal(findPath(START, fenAfter(['e2e4']), 1, 'd2d4'), null);
  // Budget too small for two moves.
  assert.equal(findPath(START, fenAfter(['e2e4', 'e7e5']), 1, 'e7e5'), null);
});

test('findPath: a last move in king-takes-rook form still matches the castled position', () => {
  const w = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
  const castled = fenAfter(['e1g1'], w);
  assert.deepEqual(findPath(w, castled, 2, 'e1h1'), ['e1g1']);
  assert.deepEqual(findPath(w, castled), ['e1g1']);
  const b = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1';
  assert.deepEqual(findPath(b, fenAfter(['a7a6', 'e1c1'], b), 2, 'e1a1'), ['a7a6', 'e1c1']);
  assert.deepEqual(findPath(w, fenAfter(['a2a3', 'e8g8'], w), 2, 'e8h8'), ['a2a3', 'e8g8']);
});

test('findPath: impossible targets give null', () => {
  // Three plies away with the default budget of two.
  assert.equal(findPath(START, fenAfter(['e2e4', 'e7e5', 'g1f3'])), null);
  // The start position with Black to move cannot be reached in two plies.
  assert.equal(findPath(START, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'), null);
  // Unrelated position.
  assert.equal(findPath(START, '4k3/8/8/8/8/8/8/4K3 w - - 0 1'), null);
  assert.equal(findPath('not a fen', START), null);
});

test(
  'findPath: a bare placement target is treated like samePosition does (White to move)',
  () => {
    const placement = placementOf(fenAfter(['e2e4', 'e7e5']));
    assert.ok(samePosition(fenAfter(['e2e4', 'e7e5']), placement));
    assert.deepEqual(findPath(START, placement), ['e2e4', 'e7e5']);
  },
);

test('plyOf counts plies from the move counters and side to move', () => {
  assert.equal(plyOf(START), 0);
  assert.equal(plyOf(fenAfter(['e2e4'])), 1);
  assert.equal(plyOf(fenAfter(['e2e4', 'e7e5'])), 2);
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3 b - - 12 10'), 19);
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3 w - - 0 31'), 60);
  // Missing or broken counters count from move 1.
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3 w'), 0);
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3 b'), 1);
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3 b - - 0 x'), 1);
  assert.equal(plyOf('4k3/8/8/8/8/8/8/4K3'), 0);
});

// ------------------------------------------------------------------
// mapping.ts
// ------------------------------------------------------------------

test('resultOf: games still going on have no result', () => {
  assert.equal(resultOf('created', undefined), null);
  assert.equal(resultOf('started', undefined), null);
  assert.equal(resultOf('started', 'white'), null);
});

test('resultOf: decisive endings carry the winner', () => {
  assert.deepEqual(resultOf('mate', 'white'), { winner: 'w', reason: 'checkmate' });
  assert.deepEqual(resultOf('mate', 'black'), { winner: 'b', reason: 'checkmate' });
  assert.deepEqual(resultOf('resign', 'black'), { winner: 'b', reason: 'resign' });
  assert.deepEqual(resultOf('outoftime', 'white'), { winner: 'w', reason: 'timeout' });
  assert.deepEqual(resultOf('timeout', 'black'), { winner: 'b', reason: 'abandoned' });
  assert.deepEqual(resultOf('noStart', 'white'), { winner: 'w', reason: 'noStart' });
  assert.deepEqual(resultOf('cheat', 'black'), { winner: 'b', reason: 'cheat' });
});

test('resultOf: drawn and called-off endings', () => {
  assert.deepEqual(resultOf('stalemate', undefined), { winner: null, reason: 'stalemate' });
  // Flag fell but the opponent could not have mated.
  assert.deepEqual(resultOf('outoftime', undefined), { winner: null, reason: 'timeout-insufficient' });
  // The opponent left and the draw was claimed.
  assert.deepEqual(resultOf('timeout', undefined), { winner: null, reason: 'agreement' });
  assert.deepEqual(resultOf('aborted', undefined), { winner: null, reason: 'aborted' });
  assert.deepEqual(resultOf('aborted', 'white'), { winner: null, reason: 'aborted' });
  assert.deepEqual(resultOf('noStart', undefined), { winner: null, reason: 'noStart' });
});

test('resultOf: a draw is judged from the final position', () => {
  // Bare kings / king and bishop vs king.
  assert.deepEqual(resultOf('draw', undefined, '8/8/4k3/8/8/4K3/8/8 b - - 0 70'), { winner: null, reason: 'insufficient' });
  assert.deepEqual(resultOf('draw', undefined, '8/8/4k3/8/8/4K3/8/5B2 w - - 3 60'), { winner: null, reason: 'insufficient' });
  // Insufficient wins over the fifty-move counter.
  assert.deepEqual(resultOf('draw', undefined, '8/8/4k3/8/8/4K3/8/8 w - - 100 90'), { winner: null, reason: 'insufficient' });
  // Rook on the board, 100 quiet plies.
  assert.deepEqual(resultOf('draw', undefined, '8/8/4k3/8/8/4K3/8/R7 w - - 100 80'), { winner: null, reason: 'fifty-move' });
  // Anything else: the players agreed.
  assert.deepEqual(resultOf('draw', undefined, '8/8/4k3/8/8/4K3/8/R7 w - - 99 80'), { winner: null, reason: 'agreement' });
  assert.deepEqual(resultOf('draw', undefined, START), { winner: null, reason: 'agreement' });
  assert.deepEqual(resultOf('draw', undefined), { winner: null, reason: 'agreement' });
  assert.deepEqual(resultOf('draw', undefined, 'not a fen'), { winner: null, reason: 'agreement' });
});

test('resultOf: an insufficient-material claim with the final position', () => {
  assert.deepEqual(resultOf('insufficientMaterialClaim', undefined, '8/8/4k3/8/8/4K3/8/8 w - - 0 70'), { winner: null, reason: 'insufficient' });
  assert.deepEqual(resultOf('insufficientMaterialClaim', undefined, '8/8/4k3/8/8/4K3/8/2N5 w - - 0 70'), { winner: null, reason: 'insufficient' });
});

test(
  'resultOf: an insufficient-material claim is an insufficient-material draw even without a telling FEN',
  () => {
    assert.deepEqual(resultOf('insufficientMaterialClaim', undefined), { winner: null, reason: 'insufficient' });
    // Lichess accepted the claim; chess.js does not flag K+N vs K+N by itself.
    assert.deepEqual(resultOf('insufficientMaterialClaim', undefined, '8/8/4k3/3n4/8/4K3/8/2N5 w - - 0 70'), { winner: null, reason: 'insufficient' });
  },
);

test('resultOf: unknown endings keep the winner with an unknown reason', () => {
  assert.deepEqual(resultOf('unknownFinish', undefined), { winner: null, reason: 'unknown' });
  assert.deepEqual(resultOf('unknownFinish', 'white'), { winner: 'w', reason: 'unknown' });
  assert.deepEqual(resultOf('variantEnd', 'black'), { winner: 'b', reason: 'unknown' });
  assert.deepEqual(resultOf('somethingNew', undefined), { winner: null, reason: 'unknown' });
});

test('playerLabel: title, name, rating and provisional mark', () => {
  assert.equal(playerLabel({ id: 'magnus', name: 'Magnus', title: 'GM', rating: 2850 }, 'White'), 'GM Magnus (2850)');
  assert.equal(playerLabel({ id: 'bob', name: 'Bob', rating: 1500, provisional: true }, 'White'), 'Bob (1500?)');
  assert.equal(playerLabel({ id: 'bob', name: 'Bob', title: null, rating: 1500 }, 'White'), 'Bob (1500)');
  assert.equal(playerLabel({ id: 'bob', name: 'Bob' }, 'White'), 'Bob');
  assert.equal(playerLabel({ id: 'maia1', name: 'maia1', title: 'BOT', rating: 1580 }, 'Black'), 'BOT maia1 (1580)');
});

test('playerLabel: Stockfish, id-only players and the fallback', () => {
  assert.equal(playerLabel({ aiLevel: 5 }, 'Black'), 'Stockfish 5');
  assert.equal(playerLabel({ aiLevel: 8, name: 'ignored', rating: 3000 }, 'Black'), 'Stockfish 8');
  assert.equal(playerLabel({ id: 'anon42' }, 'White'), 'anon42');
  assert.equal(playerLabel({}, 'White'), 'White');
  assert.equal(playerLabel({ rating: 1500 }, 'White'), 'White (1500)');
  assert.equal(playerLabel(undefined, 'Black'), 'Black');
});

test('tvLabel: title, name and rating of a TV player', () => {
  assert.equal(tvLabel({ color: 'white', user: { id: 'drnykterstein', name: 'DrNykterstein', title: 'GM' }, rating: 3100 }, 'White'), 'GM DrNykterstein (3100)');
  assert.equal(tvLabel({ color: 'black', user: { id: 'someone', name: 'Someone' }, rating: 2400 }, 'Black'), 'Someone (2400)');
  assert.equal(tvLabel({ color: 'black', user: { id: 'someone', name: 'Someone' } }, 'Black'), 'Someone');
  assert.equal(tvLabel({ color: 'white', ai: 8 }, 'White'), 'Stockfish 8');
  assert.equal(tvLabel({ color: 'white' }, 'White'), 'White');
  assert.equal(tvLabel({ color: 'white', rating: 2000 }, 'White'), 'White (2000)');
  assert.equal(tvLabel(undefined, 'Black'), 'Black');
});

test('timeControlOf: Lichess clocks in ms become the game time controls', () => {
  assert.equal(timeControlOf(null), null);
  assert.equal(timeControlOf(undefined), null);
  assert.deepEqual(timeControlOf({ initial: 300_000, increment: 3_000 }), { id: '5+3', initialMs: 300_000, incrementMs: 3_000, family: 'blitz' });
  assert.deepEqual(timeControlOf({ initial: 600_000, increment: 5_000 }), { id: '10+5', initialMs: 600_000, incrementMs: 5_000, family: 'rapid' });
  assert.deepEqual(timeControlOf({ initial: 60_000, increment: 0 }), { id: '1+0', initialMs: 60_000, incrementMs: 0, family: 'bullet' });
  assert.deepEqual(timeControlOf({ initial: 1_800_000, increment: 20_000 }), { id: '30+20', initialMs: 1_800_000, incrementMs: 20_000, family: 'classical' });
});

test('timeControlOf: fractions of a minute get their own ids', () => {
  assert.deepEqual(timeControlOf({ initial: 15_000, increment: 0 }), { id: '¼+0', initialMs: 15_000, incrementMs: 0, family: 'bullet' });
  assert.deepEqual(timeControlOf({ initial: 30_000, increment: 0 }), { id: '½+0', initialMs: 30_000, incrementMs: 0, family: 'bullet' });
  assert.equal(timeControlOf({ initial: 45_000, increment: 1_000 })?.id, '¾+1');
  assert.equal(timeControlOf({ initial: 90_000, increment: 1_000 })?.id, '1.5+1');
  assert.equal(timeControlOf({ initial: 0, increment: 1_000 })?.id, '0+1');
});

test('completeFen keeps a full FEN as it is', () => {
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
  assert.equal(completeFen(e4), e4);
  assert.equal(completeFen(`  ${e4} `), e4);
  assert.equal(completeFen(START, 'b'), START);
  // Explicit "no castling" is kept even with kings and rooks at home.
  assert.equal(completeFen('r3k2r/8/8/8/8/8/8/R3K2R w - - 3 20'), 'r3k2r/8/8/8/8/8/8/R3K2R w - - 3 20');
});

test('completeFen fills a bare placement: side, castling from home squares, counters', () => {
  assert.equal(completeFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'), START);
  assert.equal(
    completeFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'b'),
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  );
  assert.equal(completeFen('r3k2r/8/8/8/8/8/8/R3K2R'), 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(completeFen('r3k3/8/8/8/8/8/8/4K2R'), 'r3k3/8/8/8/8/8/8/4K2R w Kq - 0 1');
  assert.equal(completeFen('4k2r/8/8/8/8/8/8/R3K3'), '4k2r/8/8/8/8/8/8/R3K3 w Qk - 0 1');
  // A rook gone from one corner.
  assert.equal(completeFen('rnbqkbn1/pppppppr/8/8/8/8/PPPPPPPP/1NBQKBNR'), 'rnbqkbn1/pppppppr/8/8/8/8/PPPPPPPP/1NBQKBNR w Kq - 0 1');
  // Kings off their home squares, or no rooks: no castling.
  assert.equal(completeFen('8/8/4k3/8/8/4K3/8/8'), '8/8/4k3/8/8/4K3/8/8 w - - 0 1');
  assert.equal(completeFen('4k3/8/8/8/8/8/8/4K3', 'b'), '4k3/8/8/8/8/8/8/4K3 b - - 0 1');
  assert.equal(completeFen('r6r/4k3/8/8/8/8/4K3/R6R'), 'r6r/4k3/8/8/8/8/4K3/R6R w - - 0 1');
  // Every completed FEN loads.
  for (const p of ['r3k3/8/8/8/8/8/8/4K2R', '8/8/4k3/8/8/4K3/8/8', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR']) {
    assert.ok(new Chess(completeFen(p)).fen());
  }
});

test('completeFen: side given in the FEN wins over the hint; bad fields are replaced', () => {
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
  assert.equal(completeFen(`${e4} b`, 'w'), `${e4} b KQkq - 0 1`);
  assert.equal(completeFen(`${e4} x`, 'b'), `${e4} b KQkq - 0 1`);
  // Castling field that is not castling rights: inferred instead.
  assert.equal(completeFen(`${e4} b XYZ`), `${e4} b KQkq - 0 1`);
  // En passant on a wrong rank, non-numeric counters.
  assert.equal(completeFen(`${e4} b KQkq e4 x -1`), `${e4} b KQkq - 0 1`);
  assert.equal(completeFen(`${e4} b KQkq e3 2 7`), `${e4} b KQkq e3 2 7`);
  assert.equal(completeFen(`${e4} b Kk zz 5 y`), `${e4} b Kk - 5 1`);
});

test('placementOf returns the first field of a FEN', () => {
  assert.equal(placementOf(START), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
  assert.equal(placementOf('  8/8/4k3/8/8/4K3/8/8 w - - 0 1'), '8/8/4k3/8/8/4K3/8/8');
  assert.equal(placementOf('8/8/4k3/8/8/4K3/8/8'), '8/8/4k3/8/8/4K3/8/8');
  assert.equal(placementOf(''), '');
});

// ------------------------------------------------------------------
// fairplay.ts
// ------------------------------------------------------------------

const hit = (type: MotifType): MotifHit => ({ type, focus: ['e5'], targets: ['f7'], lines: [['e5', 'f7']], weight: 0.5 });

/** Nxe5+ forking king and rook, as the analyzer could describe it. */
const facts = (): MoveFacts => ({
  ply: 21,
  color: 'w',
  san: 'Nxe5+',
  uci: 'f3e5',
  from: 'f3',
  to: 'e5',
  piece: 'n',
  captured: 'p',
  isCheck: true,
  isMate: false,
  isStalemate: false,
  isDraw: false,
  isCastle: null,
  isEnPassant: false,
  materialBefore: { w: 30, b: 31 },
  materialAfter: { w: 30, b: 30 },
  motifs: [hit('capture'), hit('check'), hit('fork'), hit('royal-fork'), hit('first-blood'), hit('hanging'), hit('mate-threat'), hit('pin'), hit('trade')],
  fenBefore: 'r3k2r/ppp2ppp/8/4p3/8/5N2/PPP2PPP/R3K2R w KQkq - 0 11',
  fenAfter: 'r3k2r/ppp2ppp/8/4N3/8/8/PPP2PPP/R3K2R b KQkq - 0 11',
  legalMovesBefore: 37,
  phase: 'middlegame',
  risk: { threatAfter: 3, threatBefore: 0, gained: 1, offered: 2, square: 'e5', attacker: 'd6' },
  isRecapture: false,
  inCheckBefore: false,
});

test('fairFacts keeps only motifs about the move played and drops the risk bookkeeping', () => {
  const out = fairFacts(facts());
  assert.deepEqual(out.motifs.map((m) => m.type), ['capture', 'check', 'first-blood']);
  assert.equal(out.risk, undefined);
  // Everything else is untouched.
  const { motifs: _m, risk: _r, ...rest } = out;
  const { motifs: _m2, risk: _r2, ...want } = facts();
  assert.deepEqual(rest, want);
  // The motifs kept are the same hits, in order.
  assert.deepEqual(out.motifs[0], hit('capture'));
});

test('fairFacts lets every fair motif through and no other', () => {
  const all: MotifType[] = [
    'check', 'double-check', 'discovered-check', 'checkmate', 'smothered-mate', 'back-rank-mate', 'stalemate',
    'capture', 'trade', 'queen-capture', 'en-passant', 'castle-king', 'castle-queen', 'promotion', 'underpromotion',
    'fork', 'royal-fork', 'family-fork', 'pin', 'absolute-pin', 'skewer', 'discovered-attack', 'sacrifice', 'hanging',
    'attack-queen', 'mate-threat', 'passed-pawn', 'king-walk', 'first-blood', 'desperado',
  ];
  const out = fairFacts({ ...facts(), motifs: all.map(hit) });
  assert.deepEqual(
    out.motifs.map((m) => m.type),
    all.filter((t) => FAIR_MOTIFS.has(t)),
  );
  for (const t of ['fork', 'royal-fork', 'family-fork', 'pin', 'absolute-pin', 'skewer', 'discovered-attack', 'sacrifice', 'hanging', 'attack-queen', 'mate-threat', 'trade', 'passed-pawn', 'desperado'] as MotifType[]) {
    assert.ok(!FAIR_MOTIFS.has(t), `${t} must not be shown during a game`);
  }
  assert.deepEqual(fairFacts({ ...facts(), motifs: [] }).motifs, []);
});

test('fairFacts does not change the facts it is given', () => {
  const f = facts();
  const snapshot = structuredClone(f);
  const out = fairFacts(f);
  assert.deepEqual(f, snapshot);
  assert.notEqual(out, f);
  assert.notEqual(out.motifs, f.motifs);
  assert.equal(f.motifs.length, 9);
  assert.ok(f.risk);
});

// ------------------------------------------------------------------
// sha256.ts
// ------------------------------------------------------------------

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const nodeSha = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

test('sha256Sync matches the standard test vectors', () => {
  assert.equal(hex(sha256Sync(new Uint8Array(0))), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(hex(sha256Sync(utf8('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    hex(sha256Sync(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  assert.equal(sha256Sync(utf8('abc')).length, 32);
});

test('sha256Sync agrees with node:crypto on long input and on every padding boundary', () => {
  const thousand = 'a'.repeat(1000);
  assert.equal(hex(sha256Sync(utf8(thousand))), nodeSha(thousand));
  const unicode = 'şahmat ♞ 王手 '.repeat(37);
  assert.equal(hex(sha256Sync(utf8(unicode))), nodeSha(unicode));
  for (let n = 0; n <= 200; n++) {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 131 + n) & 0xff;
    assert.equal(hex(sha256Sync(bytes)), nodeSha(bytes), `length ${n}`);
  }
});

test('sha256 (async) equals node:crypto, through WebCrypto and through the fallback', async () => {
  const texts = ['', 'abc', 'a'.repeat(1000), 'şahmat ♞ 王手'];
  for (const t of texts) assert.equal(hex(await sha256(t)), nodeSha(t));

  // Without a secure context: no crypto.subtle, or a digest that throws.
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    for (const subtle of [undefined, { digest: async () => { throw new Error('insecure context'); } }]) {
      Object.defineProperty(globalThis, 'crypto', { value: { subtle }, configurable: true, writable: true });
      for (const t of texts) assert.equal(hex(await sha256(t)), nodeSha(t));
    }
  } finally {
    if (desc) Object.defineProperty(globalThis, 'crypto', desc);
  }
  assert.ok(globalThis.crypto.subtle);
});

test('base64Url: URL-safe alphabet, no padding', () => {
  assert.equal(base64Url(new Uint8Array(0)), '');
  assert.equal(base64Url(new Uint8Array([0])), 'AA');
  assert.equal(base64Url(new Uint8Array([0, 0])), 'AAA');
  assert.equal(base64Url(new Uint8Array([0, 0, 0])), 'AAAA');
  // 0xfb 0xff is "+/8=" in plain base64.
  assert.equal(base64Url(new Uint8Array([0xfb, 0xff])), '-_8');
  assert.equal(base64Url(new Uint8Array([0xff, 0xff, 0xfe])), '___-');
  for (let n = 0; n <= 40; n++) {
    const s = 'x'.repeat(n);
    assert.equal(base64Url(sha256Sync(utf8(s))), createHash('sha256').update(s).digest('base64url'));
  }
});

test('PKCE: the RFC 7636 example verifier and challenge', async () => {
  const octets = new Uint8Array([116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121]);
  const verifier = base64Url(octets);
  assert.equal(verifier, 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
  assert.equal(base64Url(await sha256(verifier)), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.equal(base64Url(sha256Sync(utf8(verifier))), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('randomToken: requested length, unreserved characters only, different each time', () => {
  for (const n of [0, 1, 43, 64, 128]) {
    const t = randomToken(n);
    assert.equal(t.length, n);
    assert.match(t, /^[A-Za-z0-9\-._~]*$/);
  }
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) seen.add(randomToken(43));
  assert.equal(seen.size, 20);
  // Over many tokens the whole alphabet shows up.
  const chars = new Set(Array.from({ length: 50 }, () => randomToken(128)).join(''));
  assert.equal(chars.size, 66);
});

// ------------------------------------------------------------------
// strings.ts
// ------------------------------------------------------------------

test('declineText reads Lichess decline keys in any case (English)', () => {
  const lang = settings.value.lang;
  settings.value.lang = 'en';
  try {
    assert.equal(declineText('toofast'), 'That clock is too fast for them.');
    assert.equal(declineText('tooFast'), 'That clock is too fast for them.');
    assert.equal(declineText('TOOSLOW'), 'That clock is too slow for them.');
    assert.equal(declineText('timecontrol'), 'They want another clock.');
    assert.equal(declineText('nobot'), 'They do not play bots.');
    assert.equal(declineText('onlybot'), 'They only play bots.');
    assert.equal(declineText('later'), 'They cannot play right now.');
    assert.equal(declineText('generic'), 'The invite was declined.');
    assert.equal(declineText('somethingNew'), 'The invite was declined.');
    assert.equal(declineText(''), 'The invite was declined.');
    assert.equal(declineText(undefined), 'The invite was declined.');
  } finally {
    settings.value.lang = lang;
  }
});

test('declineText follows the interface language (Turkish)', () => {
  const lang = settings.value.lang;
  settings.value.lang = 'tr';
  try {
    assert.equal(declineText('toofast'), 'Bu süre ona fazla hızlı.');
    assert.equal(declineText('nobot'), 'Botlarla oynamıyor.');
    assert.equal(declineText(undefined), 'Davet reddedildi.');
    assert.equal(declineText('unknown'), 'Davet reddedildi.');
  } finally {
    settings.value.lang = lang;
  }
});

test('declineText has its own text for every Lichess decline reason', () => {
  const keys = ['generic', 'later', 'tooFast', 'tooSlow', 'timeControl', 'rated', 'casual', 'standard', 'variant', 'noBot', 'onlyBot'];
  for (const lang of ['en', 'tr'] as const) {
    const prev = settings.value.lang;
    settings.value.lang = lang;
    try {
      const texts = keys.map((k) => declineText(k.toLowerCase()));
      assert.equal(new Set(texts).size, keys.length, `${lang}: every reason has its own text`);
      for (const t of texts) assert.ok(t && !t.startsWith('declineReason_'), t);
    } finally {
      settings.value.lang = prev;
    }
  }
});
