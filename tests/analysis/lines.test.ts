/**
 * Post-game analysis: line formatting and the analyst's own engine (the real
 * Stockfish lite WASM in a Node worker).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Analyst, formatLine, formatScore, terminalState } from '../../src/analysis/lines.ts';
import type { PositionEval } from '../../src/analysis/types.ts';
import { createNodeTransport } from './support/node-transport.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('formatLine numbers White-first lines', () => {
  const toks = formatLine(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  assert.deepEqual(toks.map((t) => t.text), ['1.', 'e4', 'e5', '2.', 'Nf3', 'Nc6']);
  assert.equal(toks[1].uci, 'e2e4');
});

test('formatLine starts Black-first lines with an ellipsis number', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 24';
  const toks = formatLine(fen, ['e7e5', 'g1f3']);
  assert.deepEqual(toks.map((t) => t.text), ['24…', 'e5', '25.', 'Nf3']);
});

test('formatLine stops at the first illegal move and respects the length cap', () => {
  assert.deepEqual(formatLine(START, ['e2e4', 'e2e4']).map((t) => t.text), ['1.', 'e4']);
  assert.equal(formatLine(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'], 3).filter((t) => t.kind === 'move').length, 3);
  assert.deepEqual(formatLine('not a fen', ['e2e4']), []);
});

test('formatScore prints White-POV scores like lichess', () => {
  assert.equal(formatScore({ cp: 125 }), '+1.25');
  assert.equal(formatScore({ cp: -40 }), '-0.40');
  assert.equal(formatScore({ cp: 0 }), '0.00');
  assert.equal(formatScore({ mate: 3 }), '#3');
  assert.equal(formatScore({ mate: -2 }), '#-2');
});

test('terminalState recognizes finished positions', () => {
  assert.equal(terminalState('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'), 'checkmate');
  assert.equal(terminalState('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), 'stalemate');
  assert.equal(terminalState('8/8/4k3/8/8/4K3/8/8 w - - 0 1'), 'insufficient');
  assert.equal(terminalState(START), null);
});

test('Analyst reports two lines and drops updates for positions left behind', { timeout: 60000 }, async () => {
  const analyst = new Analyst(createNodeTransport);
  try {
    let stale = 0;
    analyst.analyze(START, () => stale++, { depth: 30, timeMs: 20000 });
    await new Promise((r) => setTimeout(r, 300));
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const seenBefore = stale;
    const ev = await new Promise<PositionEval>((resolve) => {
      analyst.analyze(fen, (e) => {
        if (e.depth >= 10) resolve(e);
      }, { depth: 10, timeMs: 15000 });
    });
    assert.equal(ev.fen, fen);
    assert.equal(ev.lines.length, 2);
    assert.notEqual(ev.lines[0].uci, ev.lines[1].uci);
    assert.ok(ev.lines.every((l) => l.pv.length >= 2));
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(stale <= seenBefore + 1, 'the first position stops reporting once another one is asked for');
    // A finished position never reaches the engine.
    let called = false;
    analyst.analyze('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', () => (called = true));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(called, false);
  } finally {
    analyst.dispose();
  }
});
