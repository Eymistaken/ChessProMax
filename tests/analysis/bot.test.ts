import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_LEVELS, botLevel, sampleLine } from '../../src/analysis/bot.ts';
import type { EngineLine } from '../../src/analysis/types.ts';

const line = (uci: string, cp: number): EngineLine => ({ uci, san: uci, score: { cp }, pv: [uci], depth: 5 });

test('eight levels, getting deeper and stronger', () => {
  assert.equal(BOT_LEVELS.length, 8);
  for (let i = 1; i < 8; i++) {
    assert.ok(BOT_LEVELS[i].elo > BOT_LEVELS[i - 1].elo);
    assert.ok(BOT_LEVELS[i].depth >= BOT_LEVELS[i - 1].depth);
  }
  assert.equal(botLevel(0).level, 1);
  assert.equal(botLevel(99).level, 8);
  assert.equal(BOT_LEVELS[7].skill, 20);
});

test('sampling favors the best move and respects the side to move', () => {
  // White to move: higher cp is better.
  const white = [line('e2e4', 40), line('d2d4', 30), line('g2g4', -250)];
  // Black to move (scores are White POV): lower cp is better for Black.
  const black = [line('e7e5', -30), line('a7a6', 20), line('f7f6', 260)];
  let r = 0;
  const rng = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const tally = (lines: EngineLine[], stm: 'w' | 'b', temp: number) => {
    const c: Record<string, number> = {};
    for (let i = 0; i < 3000; i++) {
      const l = sampleLine(lines, stm, temp, rng)!;
      c[l.uci] = (c[l.uci] ?? 0) + 1;
    }
    return c;
  };
  const w = tally(white, 'w', 60);
  assert.ok(w.e2e4 > w.d2d4 && w.d2d4 > (w.g2g4 ?? 0));
  const b = tally(black, 'b', 60);
  assert.ok(b.e7e5 > b.a7a6 && b.a7a6 > (b.f7f6 ?? 0));
  // Temperature 0 = always the engine's choice.
  assert.equal(sampleLine(white, 'w', 0)!.uci, 'e2e4');
});

test('the real engine answers with legal moves on the weakest and strongest levels', async () => {
  const { Bot } = await import('../../src/analysis/bot.ts');
  const { createNodeTransport } = await import('./support/node-transport.ts');
  const { Chess } = await import('chess.js');
  const bot = new Bot(() => createNodeTransport());
  try {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    for (const level of [1, 4, 8]) {
      const mv = await bot.think(fen, level);
      assert.ok(mv, `level ${level} gave no move`);
      const legal = new Chess(fen).moves({ verbose: true }).some((m) => m.from === mv!.from && m.to === mv!.to);
      assert.ok(legal, `level ${level} gave an illegal move ${mv!.from}${mv!.to}`);
    }
    // Mate in one is found at full strength.
    const mate = await bot.think('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 8);
    assert.deepEqual([mate?.from, mate?.to], ['a1', 'a8']);
  } finally {
    bot.dispose();
  }
});
