/**
 * End-to-end tests with the real engine: Stockfish 19 lite single-threaded
 * WASM (the same build as public/engine/) running in a Node worker thread
 * behind the injectable EngineTransport.
 *
 * The flow mirrors the game: the previous position is being watched while
 * the player thinks, then facts() + verdict() for the move, then watch() on
 * the new position once the verdict resolved.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { createAnalyzer, gameAccuracy, parseInfo, scoreToString, UciEngine } from '../../src/analysis/index.ts';
import type { Analyzer, MoveFacts, MoveVerdict, PositionEval } from '../../src/analysis/types.ts';
import { acceptedRookSacrifice } from '../../src/fx/rookSacrifice.ts';
import { createDeadTransport, createNodeTransport } from './support/node-transport.ts';
import { OPERA_GAME, sanToUciList } from './support/games.ts';

const book = JSON.parse(readFileSync(new URL('../../public/assets/data/openings.json', import.meta.url), 'utf8'));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const latencies: number[] = [];
let an: Analyzer;

async function judge(fen: string, uci: string, thinkMs: number | 'full' = 1200): Promise<{ f: MoveFacts; v: MoveVerdict; ms: number }> {
  if (thinkMs === 'full') {
    // Tactical lines can change at depth 16. Wait for the completed search
    // instead of assuming a particular CPU reaches it within 1.2 seconds.
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 6200);
      an.watch(fen, ev => {
        if (ev.final || ev.depth >= 18) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  } else {
    an.watch(fen);
    await sleep(thinkMs);
  }
  const f = an.facts(fen, uci);
  const t = Date.now();
  const v = await an.verdict(f);
  const ms = Date.now() - t;
  latencies.push(ms);
  an.watch(f.fenAfter);
  console.log(`  ${f.san.padEnd(6)} -> ${v.classification.padEnd(10)} best ${v.bestSan.padEnd(6)} ` +
    `${scoreToString(v.evalBefore)} -> ${scoreToString(v.evalAfter)} drop ${v.winDrop.toFixed(1)} d${v.depth} ${ms} ms`);
  return { f, v, ms };
}

test('parseInfo reads UCI info lines', () => {
  const i = parseInfo('info depth 12 seldepth 18 multipv 2 score cp -35 nodes 9 nps 1 hashfull 0 time 5 pv e7e5 g1f3 b8c6');
  assert.deepEqual(i, { depth: 12, multipv: 2, score: { cp: -35 }, bound: false, pv: ['e7e5', 'g1f3', 'b8c6'] });
  assert.deepEqual(parseInfo('info depth 9 multipv 1 score mate -3 pv a1a2')?.score, { mate: -3 });
  assert.equal(parseInfo('info depth 9 multipv 1 score cp 20 lowerbound pv a1a2')?.bound, true);
  assert.equal(parseInfo('info depth 3 currmove e2e4 currmovenumber 1'), null);
  assert.equal(parseInfo('info string NNUE evaluation enabled'), null);
});

test('analyzer starts the engine', async () => {
  an = createAnalyzer({ transport: createNodeTransport, openings: book });
  const t = Date.now();
  await an.ready;
  console.log(`  engine ready in ${Date.now() - t} ms`);
  assert.equal(an.failed, false);
});

test('watch() streams MultiPV snapshots for the current position', async () => {
  const updates: PositionEval[] = [];
  an.watch('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', (ev) => updates.push(ev));
  const t = Date.now();
  while (Date.now() - t < 6000 && !(updates.length && updates[updates.length - 1].depth >= 12)) await sleep(50);
  const last = updates[updates.length - 1];
  assert.ok(last && last.depth >= 12, `reached depth ${last?.depth}`);
  assert.equal(last.lines.length, 3);
  assert.ok(last.whiteWin > 40 && last.whiteWin < 70);
  for (let i = 1; i < updates.length; i++) assert.ok(updates[i].depth >= updates[i - 1].depth);
  assert.ok(last.lines.every((l) => l.san && l.pv.length > 0));
});

test('hanging-queen blunders are blunders (and scores are White POV)', async () => {
  const a = await judge('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'h5e5');
  assert.equal(a.v.classification, 'blunder');
  assert.ok('cp' in a.v.evalAfter && a.v.evalAfter.cp < -500, 'Black (to move) is up a queen: negative for White');
  assert.equal(a.v.color, 'w');
  const b = await judge('rnbqkbnr/ppp2ppp/3p4/4p3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'd1g4');
  assert.equal(b.v.classification, 'blunder');
  assert.ok(b.f.motifs.some((m) => m.type === 'hanging'));
});

test('a simple recapture is not brilliant', async () => {
  const { v } = await judge('r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4', 'd7c6');
  assert.ok(['best', 'excellent', 'good'].includes(v.classification), v.classification);
});

test("famous sacrifices: Reti-Tartakower 9.Qd8+!! and Legal's 5.Nxe5!", async () => {
  // Reti vs Tartakower, Vienna 1910: 9.Qd8+!! Kxd8 10.Bg5++ Kc7 11.Bd8#.
  const reti = await judge('rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9', 'd3d8', 'full');
  assert.equal(reti.v.classification, 'brilliant');
  assert.equal(reti.v.mateFound, 3);
  // Legal's mate pattern after 4...g6?: 5.Nxe5! leaves the queen to Bxd1.
  // Expected brilliant; at the shallow depths of a slow machine it may come
  // out as great/best, but it must be the engine move and flagged a sacrifice.
  const legal = await judge('rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', 'f3e5');
  assert.ok(legal.f.motifs.some((m) => m.type === 'sacrifice'));
  assert.ok(['brilliant', 'great', 'best'].includes(legal.v.classification), legal.v.classification);
  if (legal.v.classification !== 'brilliant') console.log(`  note: Nxe5 classified ${legal.v.classification}`);
});

test('the rook edit distinguishes a mating sacrifice from throwing away the rook', async () => {
  for (const [fen, expected] of [
    ['6k1/3p1pp1/8/6N1/8/3Q4/8/6KR w - - 0 1', true],
    ['6k1/5pp1/8/6N1/8/3Q4/8/6KR w - - 0 1', false],
    ['6k1/5pp1/8/8/8/8/8/6KR w - - 0 1', false],
  ] as const) {
    const { f, v } = await judge(fen, 'h1h8', 'full');
    const reply = an.facts(f.fenAfter, 'g8h8');
    assert.equal(acceptedRookSacrifice([{ ...f, verdict: v }, reply], 1, reply), expected);
  }
});

test('mate in one found: best with mateFound = 1', async () => {
  const { v } = await judge('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8');
  assert.equal(v.classification, 'best');
  assert.equal(v.mateFound, 1);
  assert.equal(v.isBest, true);
});

test('single legal move: forced', async () => {
  const { v } = await judge('7k/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2', 300);
  assert.equal(v.classification, 'forced');
});

test('opening: 1.e4 c5 is book, Sicilian Defense', async () => {
  const { v } = await judge('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'c7c5', 600);
  assert.equal(v.classification, 'book');
  assert.equal(v.opening?.name, 'Sicilian Defense');
  assert.equal(v.opening?.eco, 'B20');
  assert.equal(v.openingNew, 'family');
});

test('a new request resolves the pending verdict right away (never blocks the next move)', async () => {
  const f1 = an.facts('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R b KQkq - 0 5', 'd7d6');
  const f2 = an.facts(f1.fenAfter, 'c1g5');
  let t1 = 0;
  const p1 = an.verdict(f1).then((v) => {
    t1 = Date.now();
    return v;
  });
  await sleep(120);
  const t2 = Date.now();
  const p2 = an.verdict(f2);
  const v1 = await p1;
  assert.ok(t1 - t2 < 100, `old verdict resolved ${t1 - t2} ms after the new request`);
  assert.ok(v1.depth >= 0);
  const v2 = await p2;
  assert.ok(v2.depth >= 8, `new verdict depth ${v2.depth}`);
});

test('stale bestmove after stop never leaks into the next search', async () => {
  const engine = new UciEngine(createNodeTransport(), { multiPv: 2 });
  await engine.ready;
  const fenA = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const fenB = '8/8/4k3/8/2K5/8/3P4/8 w - - 0 1';
  const a = engine.search(fenA, { depth: 40, timeMs: 20000 });
  await sleep(150);
  const b = engine.search(fenB, { depth: 10 });
  const ra = await a.done;
  const rb = await b.done;
  assert.equal(ra.fen, fenA);
  assert.equal(ra.final, false, 'superseded search is not final');
  assert.equal(rb.fen, fenB);
  assert.equal(rb.final, true);
  const legalA = new Chess(fenA).moves({ verbose: true }).map((m) => m.from + m.to);
  const legalB = new Chess(fenB).moves({ verbose: true }).map((m) => m.from + m.to);
  for (const l of ra.lines) assert.ok(legalA.includes(l.uci.slice(0, 4)), `A line ${l.uci}`);
  for (const l of rb.lines) assert.ok(legalB.includes(l.uci.slice(0, 4)), `B line ${l.uci}`);
  assert.ok(rb.depth >= 10);
  engine.dispose();
});

test('engine failure: analyzer keeps working rules-only', async () => {
  const dead = new UciEngine(createDeadTransport(), { initTimeoutMs: 200 });
  await dead.ready; // resolves (not rejects) on failure
  assert.equal(dead.failed, true);
  const r = await dead.search('8/8/4k3/8/2K5/8/3P4/8 w - - 0 1', { depth: 10 }).done;
  assert.equal(r.lines.length, 0);

  const broken = createAnalyzer({
    transport: () => {
      throw new Error('no Worker here');
    },
    openings: book,
  });
  await broken.ready;
  assert.equal(broken.failed, true);
  const f = broken.facts('r1q1k2r/pp3ppp/8/1N6/8/8/PPP2PPP/R4RK1 w kq - 0 1', 'b5d6');
  assert.ok(f.motifs.some((m) => m.type === 'royal-fork'));
  assert.ok(broken.drama(f, null, { recentScores: [] }).tier >= 4);
  const v = await broken.verdict(f);
  assert.equal(v.basis, 'none', 'no engine data: placeholder verdict');
  const forced = broken.facts('7k/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2');
  assert.equal((await broken.verdict(forced)).classification, 'forced');
  const sic = broken.facts('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'c7c5');
  assert.equal((await broken.verdict(sic)).classification, 'book');
  broken.dispose();
});

test('full game (Opera game) as played: no false negatives for Morphy, mate at the end', async () => {
  const chess = new Chess();
  const verdicts: MoveVerdict[] = [];
  const scores: number[] = [];
  const hist: string[] = [];
  const t0 = Date.now();
  let prevFen = chess.fen();
  an.watch(prevFen);
  for (const u of sanToUciList(OPERA_GAME)) {
    await sleep(500); // thinking time while the position is watched
    const f = an.facts(prevFen, u, hist);
    const t = Date.now();
    const v = await an.verdict(f);
    latencies.push(Date.now() - t);
    an.watch(f.fenAfter);
    verdicts.push(v);
    const d = an.drama(f, v, { recentScores: scores.slice(-8) });
    scores.push(d.score);
    console.log(`  ${String(f.ply).padStart(2)} ${f.san.padEnd(7)} ${v.classification.padEnd(10)} ` +
      `${scoreToString(v.evalAfter).padEnd(6)} d${v.depth} drama ${d.score} T${d.tier} ${d.primary}`);
    chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    hist.push(u);
    prevFen = chess.fen();
  }
  const white = verdicts.filter((v) => v.color === 'w');
  assert.ok(white.every((v) => !['mistake', 'blunder', 'miss'].includes(v.classification)),
    white.map((v) => v.classification).join(','));
  assert.equal(verdicts[verdicts.length - 1].classification, 'best');
  assert.equal(scores[scores.length - 1] >= 88, true, 'mate is tier 5');
  const accW = gameAccuracy(verdicts, 'w')!;
  const accB = gameAccuracy(verdicts, 'b')!;
  console.log(`  accuracy White ${accW}, Black ${accB}; game took ${Date.now() - t0} ms`);
  assert.ok(accW > accB);
});

test('verdict latency stays around a second', () => {
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const max = Math.max(...latencies);
  console.log(`  verdict latency over ${latencies.length} moves: avg ${avg.toFixed(0)} ms, max ${max} ms`);
  assert.ok(avg < 1000, `avg ${avg}`);
  assert.ok(max < 1500, `max ${max}`);
  an.dispose();
});
