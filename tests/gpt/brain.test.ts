import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { GptBrain, type GameLite, type GptEngine, type PlyLite } from '../../src/gpt/brain.ts';
import { kingAttacked, parseFen, fenOk } from '../../src/gpt/position.ts';
import type { Color, PieceType } from '../../src/analysis/types.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Seeded RNG (mulberry32) so a failure can be replayed. */
function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stand-in for Stockfish: the legal moves of whatever position it is given, in random order. */
function fakeEngine(rng: () => number): GptEngine {
  return {
    async lines(fen, o) {
      const moves = new Chess(fen).moves({ verbose: true });
      const sh = moves.map((m) => ({ m, k: rng() })).sort((a, b) => a.k - b.k).map((x) => x.m);
      return sh.slice(0, o.multiPv).map((m, i) => ({ uci: m.from + m.to + (m.promotion ?? ''), score: { cp: 40 - i * 30 } }));
    },
  };
}

interface Sim {
  fen: string;
  plies: PlyLite[];
}

function pushLegal(sim: Sim, from: string, to: string, promotion?: PieceType, gpt?: PlyLite['gpt']): void {
  const c = new Chess(sim.fen);
  const before = sim.fen;
  const m = c.move({ from, to, promotion: promotion ?? 'q' });
  sim.plies.push({ color: m.color as Color, from: m.from, to: m.to, piece: m.piece as PieceType, captured: m.captured as PieceType | undefined, promotion: m.promotion as PieceType | undefined, san: m.san, fenBefore: before, fenAfter: c.fen(), gpt });
  sim.fen = c.fen();
}

async function playOne(seed: number, gptColor: Color, maxPlies = 140) {
  const rng = rngOf(seed);
  const brain = new GptBrain(undefined, rng);
  const engine = fakeEngine(rng);
  const sim: Sim = { fen: START, plies: [] };
  const g = (): GameLite => ({ fen: sim.fen, startFen: START, plies: sim.plies, gptColor });
  const kinds = new Map<string, number>();
  for (let i = 0; i < maxPlies; i++) {
    const c = new Chess(sim.fen);
    if (c.isGameOver()) break;
    if (c.turn() !== gptColor) {
      const moves = c.moves({ verbose: true });
      const m = moves[Math.floor(rng() * moves.length)];
      pushLegal(sim, m.from, m.to, m.promotion as PieceType | undefined);
      continue;
    }
    const obj = brain.objection(g());
    if (obj) {
      kinds.set('obj:' + obj.mode, (kinds.get('obj:' + obj.mode) ?? 0) + 1);
      if (obj.mode === 'revert') {
        const r = brain.revertMove(g());
        if (r) {
          assert.ok(fenOk(r.fenAfter), `revert fen ${r.fenAfter}`);
          sim.plies.push({ color: gptColor, from: r.from, to: r.to, piece: r.piece, san: r.san, fenBefore: sim.fen, fenAfter: r.fenAfter, gpt: { illegal: true, kind: 'revert' } });
          sim.fen = r.fenAfter;
          continue;
        }
      } else if (rng() < 0.3) {
        // The player takes the move back and plays something else.
        const last = sim.plies.pop()!;
        sim.fen = last.fenBefore;
        continue;
      }
    }
    const plan = await brain.plan(g(), rng() < 0.15 ? null : engine);
    assert.ok(plan, `no plan at ply ${sim.plies.length} in ${sim.fen}`);
    kinds.set(plan!.kind, (kinds.get(plan!.kind) ?? 0) + 1);
    if (plan!.legal) {
      const m = plan!.legal;
      pushLegal(sim, m.from, m.to, m.promotion, { kind: 'legal', claim: plan!.claim });
    } else {
      const f = plan!.forced!;
      assert.equal(f.fenBefore, sim.fen);
      assert.ok(fenOk(f.fenAfter), `invalid fen after ${f.kind}: ${f.fenAfter}`);
      const after = new Chess(f.fenAfter);
      assert.equal(after.turn(), gptColor === 'w' ? 'b' : 'w', `turn after ${f.kind}`);
      assert.ok(!kingAttacked(parseFen(f.fenAfter).board, gptColor), `${f.kind} left its own king in check: ${f.fenAfter}`);
      assert.ok(after.moves().length > 0 || after.inCheck(), `${f.kind} stalemated the player`);
      sim.plies.push({ color: gptColor, from: f.from, to: f.to, piece: f.piece, captured: f.captured?.type, san: f.san, fenBefore: sim.fen, fenAfter: f.fenAfter, gpt: { illegal: true, kind: f.kind } });
      sim.fen = f.fenAfter;
    }
    for (const t of [...plan!.talk, ...plan!.after]) kinds.set('talk:' + t.key, (kinds.get('talk:' + t.key) ?? 0) + 1);
  }
  return { sim, kinds, brain };
}

test('the opponent never leaves an invalid position, whatever happens on the board', async () => {
  const total = new Map<string, number>();
  for (let seed = 1; seed <= 32; seed++) {
    const { kinds } = await playOne(seed, seed % 2 ? 'w' : 'b');
    for (const [k, v] of kinds) total.set(k, (total.get(k) ?? 0) + v);
  }
  // Every kind of nonsense shows up over enough games.
  for (const k of ['legal', 'teleport', 'kangaroo', 'transform', 'spawn', 'resurrect', 'selfCapture', 'puppet', 'pass', 'obj:ask', 'obj:revert', 'talk:fakeCheck', 'talk:queenDev', 'talk:summary']) {
    assert.ok((total.get(k) ?? 0) > 0, `never saw ${k}: ${JSON.stringify([...total])}`);
  }
});

test('it opens normally and only starts breaking rules later', async () => {
  for (let seed = 200; seed < 212; seed++) {
    const { sim, brain } = await playOne(seed, 'w', 60);
    const gptPlies = sim.plies.filter((p) => p.color === 'w' || p.gpt?.illegal);
    const firstIllegal = gptPlies.findIndex((p) => p.gpt?.illegal);
    if (firstIllegal >= 0) assert.ok(firstIllegal + 1 >= brain.state.driftAt, `illegal move at GPT move ${firstIllegal + 1}`);
  }
});

test('with the Ruy Lopez repertoire it plays the Ruy Lopez while the moves are available', async () => {
  const rng = rngOf(7);
  const brain = new GptBrain(undefined, rng);
  brain.state.flavor.opening = 0;
  const sim: Sim = { fen: START, plies: [] };
  const g = (): GameLite => ({ fen: sim.fen, startFen: START, plies: sim.plies, gptColor: 'w' });
  const book: [string, string][] = [['e7', 'e5'], ['b8', 'c6'], ['d7', 'd6']];
  for (const [from, to] of book) {
    const plan = await brain.plan(g(), null);
    pushLegal(sim, plan!.legal!.from, plan!.legal!.to);
    pushLegal(sim, from, to);
  }
  assert.deepEqual(sim.plies.filter((p) => p.color === 'w').map((p) => p.san), ['e4', 'Nf3', 'Bb5']);
});

test('a kangaroo pawn hops over the knight in front of it', () => {
  // Like f2-f4 over the knight on f3.
  const fen = 'r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  for (let seed = 1; seed < 400; seed++) {
    const brain = new GptBrain(undefined, rngOf(seed));
    const f = brain.directHallucination({ fen, startFen: START, plies: [], gptColor: 'w' }, 20);
    if (f && f.kind === 'kangaroo' && f.realFrom === 'f2') {
      assert.equal(f.to, 'f4');
      assert.deepEqual(f.jumped, ['f3']);
      return;
    }
  }
  assert.ok(false, 'no kangaroo pawn in 400 tries');
});

test('no two games are the same story: openings, habits and timing vary', () => {
  const games = Array.from({ length: 40 }, (_, i) => new GptBrain(undefined, rngOf(1000 + i)).state);
  const quirkSets = new Set(games.map((s) => [...s.flavor.quirks].sort().join(',')));
  const phases = new Set(games.map((s) => `${s.driftAt}/${s.halluAt}`));
  assert.ok(quirkSets.size >= 30, `habit mixes: ${quirkSets.size}`);
  assert.ok(phases.size >= 10, `phase timings: ${phases.size}`);
  // Not every game develops its queen early or passes with "Castles."
  assert.ok(games.some((s) => !s.flavor.quirks.includes('queenDev')) && games.some((s) => s.flavor.quirks.includes('queenDev')));
});

test('its first moves come from different openings across games', async () => {
  const START_W = START;
  const seen = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const brain = new GptBrain(undefined, rngOf(500 + i));
    const plan = await brain.plan({ fen: START_W, startFen: START_W, plies: [], gptColor: 'w' }, null);
    seen.add(plan!.legal!.from + plan!.legal!.to);
  }
  assert.ok(seen.size >= 3, `first moves: ${[...seen].join(' ')}`);
});
