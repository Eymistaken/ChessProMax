/**
 * Championship positions: every position must be a legal, ongoing position
 * with the winner to move, the real continuation must replay from it, and
 * Stockfish must agree that the winner is clearly better.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { CHAMPIONSHIP_POSITIONS, championById, playedLine, positionSubtitle } from '../../src/core/championship.ts';
import { UciEngine } from '../../src/analysis/engine.ts';
import { Game } from '../../src/core/game.ts';
import { createNodeTransport } from '../analysis/support/node-transport.ts';

test('thirty positions with unique ids, in chronological order', () => {
  assert.equal(CHAMPIONSHIP_POSITIONS.length, 30);
  assert.equal(new Set(CHAMPIONSHIP_POSITIONS.map((p) => p.id)).size, 30);
  for (let i = 1; i < CHAMPIONSHIP_POSITIONS.length; i++) assert.ok(CHAMPIONSHIP_POSITIONS[i].year >= CHAMPIONSHIP_POSITIONS[i - 1].year);
  assert.equal(championById('1972-g6')?.white, 'Fischer');
  assert.equal(championById('nope'), null);
});

test('each position is legal, ongoing, and the winner is to move', () => {
  for (const p of CHAMPIONSHIP_POSITIONS) {
    const c = new Chess(p.fen);
    assert.equal(c.turn(), p.winner, p.id);
    assert.equal(c.isGameOver(), false, p.id);
    assert.ok(p.note.tr && p.note.en && p.where.tr && p.where.en, p.id);
    assert.ok((p.eval.mate ?? 0) > 0 || (p.eval.cp ?? 0) >= 300, p.id);
  }
});

test('the real continuation replays to the last move of the game', () => {
  for (const p of CHAMPIONSHIP_POSITIONS) {
    const c = new Chess(p.fen);
    let lastNo = 0;
    for (const san of p.played) {
      lastNo = Number(c.fen().split(' ')[5]);
      c.move(san);
    }
    assert.ok(p.played.length > 0, p.id);
    assert.equal(lastNo, p.lastMove, p.id);
  }
});

test('labels', () => {
  const p = championById('1985-g24')!;
  assert.match(playedLine(p, 3), /^40… Qa7\+ 41\. Kh1 Bxg2\+ …$/);
  assert.equal(positionSubtitle(p, 'tr'), '1985 · 24. oyun · Moskova');
  assert.equal(positionSubtitle(championById('1948-r10')!, 'en'), '1948 · Round 10 · The Hague / Moscow');
});

test('a championship game keeps its position through save, restore and PGN', () => {
  const p = championById('1972-g13')!;
  const g = new Game({ tc: null, names: { w: 'STOCKFISH 3', b: 'You · FISCHER' }, startFen: p.fen, opponent: { kind: 'ai', level: 3, color: 'w' }, challenge: p.id });
  assert.ok(g.move({ from: 'd3', to: 'e2' }));
  assert.ok(g.move({ from: 'd1', to: 'c1' }));
  const back = Game.restore(JSON.parse(JSON.stringify(g.serialize())));
  assert.equal(back.challenge, p.id);
  assert.equal(back.startFen, p.fen);
  assert.equal(back.fen, g.fen);
  const pgn = g.pgn();
  assert.match(pgn, /\[SetUp "1"\]/);
  assert.ok(pgn.includes(`[FEN "${p.fen}"]`));
  const c = new Chess();
  c.loadPgn(pgn);
  assert.equal(c.fen(), g.fen);
  // Ordinary games carry no challenge.
  assert.equal('challenge' in new Game({ tc: null }).serialize(), false);
});

// Depth 16: shallower searches of the lite network misjudge a few sacrificial positions (1960, 2012).
test('Stockfish agrees the champion is clearly better in every position', { timeout: 600000 }, async () => {
  const engine = new UciEngine(createNodeTransport(), { multiPv: 1, hashMb: 32 });
  try {
    await engine.ready;
    assert.equal(engine.failed, false);
    for (const p of CHAMPIONSHIP_POSITIONS) {
      const look = async (depth: number) => {
        const s = (await engine.search(p.fen, { multiPv: 1, depth, timeMs: 120000 }).done).lines[0].score;
        return 'mate' in s ? (p.winner === 'w' ? s.mate : -s.mate) * 10000 : (p.winner === 'w' ? s.cp : -s.cp);
      };
      // The same search gives a slightly different score each time. In sharp positions a deeper one decides.
      let forWinner = await look(16);
      if (forWinner < 200) forWinner = await look(24);
      assert.ok(forWinner >= 150, `${p.id}: ${forWinner}`);
    }
  } finally {
    engine.dispose();
  }
});
