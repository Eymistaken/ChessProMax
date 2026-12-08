import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { Game } from '../../src/core/game.ts';
import { say, allTemplates } from '../../src/gpt/lines.ts';

// Kangaroo pawn: after 1.e4 e5 2.Nf3 Nc6, White's f-pawn hops over the knight to f4.
const HOP = 'r1bqkbnr/pppp1ppp/2n5/4p3/4PP2/5N2/PPPP2PP/RNBQKB1R b KQkq - 0 3';

function sampleGame(): Game {
  const g = new Game({ tc: null, opponent: { kind: 'ai', level: 3, color: 'w', persona: 'gpt' } });
  for (const [from, to] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6']]) assert.ok(g.move({ from, to }));
  const r = g.forceMove({ from: 'f2', to: 'f4', piece: 'p', san: 'f4', fenAfter: HOP, gpt: { illegal: true, kind: 'kangaroo' } });
  assert.ok(r && !r.result);
  return g;
}

test('a rule-breaking move writes its position and the game goes on by the rules', () => {
  const g = sampleGame();
  assert.equal(g.fen, HOP);
  assert.equal(g.turn, 'b');
  assert.ok(g.hasForced);
  assert.ok(g.move({ from: 'e5', to: 'f4' }), 'exf4 is legal after the hop');
  assert.equal(g.plies.length, 6);
});

test('takebacks go through rule-breaking moves', () => {
  const g = sampleGame();
  g.move({ from: 'e5', to: 'f4' });
  g.undo();
  assert.equal(g.fen, HOP);
  g.undo();
  assert.equal(g.fen, 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  g.undo();
  assert.equal(g.plies.length, 3);
  assert.equal(new Chess(g.fen).turn(), 'b');
});

test('a saved game with rule-breaking moves restores to the same position', () => {
  const g = sampleGame();
  g.move({ from: 'e5', to: 'f4' });
  g.gptState = { v: 1, moves: 3 };
  const back = Game.restore(JSON.parse(JSON.stringify(g.serialize())));
  assert.equal(back.fen, g.fen);
  assert.equal(back.plies.length, 6);
  assert.deepEqual(back.gptState, { v: 1, moves: 3 });
  assert.ok(back.move({ from: 'f3', to: 'e5' }) || back.move({ from: 'e4', to: 'e5' }) || back.chess.moves().length > 0);
});

test('the PGN marks rule-breaking moves and keeps the real start', () => {
  const g = sampleGame();
  const pgn = g.pgn();
  assert.match(pgn, /3\. f4 \{illegal\}/);
  assert.ok(!/\[FEN /.test(pgn), 'no set-up header for a game from the initial position');
  assert.match(pgn, /\[Black "Black"\]/);
});

test('every line of both languages fills in (no leftover placeholders)', () => {
  const vars = { san: 'Nxc4', from: 'f3', to: 'c4', sq: 'e5', king: 'g8', over: 'f3', bad: 'h9', piece: 'n', was: 'p', captured: 'p', opening: 'Ruy Lopez', eval: '2.4', article: '3.7(e)', up: 7, color: 'white' };
  for (const lang of ['tr', 'en'] as const) {
    for (const [key, tpls] of allTemplates(lang)) {
      for (let i = 0; i < tpls.length; i++) {
        const s = say({ key, vars }, lang, () => (i + 0.5) / tpls.length);
        assert.ok(s.length > 0, `${lang}.${key}[${i}] is empty`);
        assert.ok(!/[{}]|undefined/.test(s), `${lang}.${key}[${i}]: ${s}`);
      }
    }
  }
});

test('Turkish square endings follow how the square is read', () => {
  const tr = (key: 'objectKing' | 'teleport', vars: Record<string, string>) => say({ key, vars }, 'tr', () => 0.9);
  assert.match(tr('objectKing', { to: 'e7' }), /e7'ye/);
  assert.match(tr('objectKing', { to: 'e6' }), /e6'ya/);
  assert.match(tr('objectKing', { to: 'e3' }), /e3'e/);
  assert.match(tr('teleport', { san: 'Nxc4', from: 'f3', to: 'c4', piece: 'n' }), /f3'ten/);
});
