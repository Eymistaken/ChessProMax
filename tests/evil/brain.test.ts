import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  EvilBrain,
  evilStats,
  freshState,
  hanging,
  MAX_LASERS,
  MAX_SCARES,
  MAX_SPARED,
  MAX_TAKEBACKS,
  planErase,
  planPlace,
  restoreEvil,
  SCARE_GAP,
  type Beat,
  type EvilState,
  type Moment,
  type Question,
} from '../../src/evil/brain.ts';
import { answerLabel, pieceLabel, speak } from '../../src/evil/lines.ts';
import { fenOk, kingAttacked, parseFen } from '../../src/gpt/position.ts';
import type { Classification, Color, PieceType } from '../../src/analysis/types.ts';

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

function moment(over: Partial<Moment> = {}): Moment {
  return {
    fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    fen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
    ply: 13,
    me: 'b',
    name: 'Neiman',
    san: 'Qh5',
    uci: 'd1h5',
    piece: 'q',
    to: 'h5',
    castled: false,
    check: false,
    cls: 'good',
    winBefore: 50,
    winAfter: 48,
    mateIn: null,
    scares: true,
    ...over,
  };
}

const scaresIn = (beats: Beat[]) => beats.flatMap((b) => (b.do === 'scare' && b.kind !== 'eye' && b.kind !== 'peek' ? [b.kind] : []));

/** Every sentence and button of a script must come out complete in both languages. */
function checkBeats(beats: Beat[]): void {
  const whole = (s: string) => assert.ok(s.length > 0 && !/[{}]|undefined|NaN/.test(s), s);
  for (const b of beats) {
    if (b.do === 'dark') assert.ok(b.level >= 0 && b.level <= 3);
    if (b.do === 'mark') assert.match(b.sq, /^[a-h][1-8]$/);
    const line = b.do === 'say' ? b.line : b.do === 'ask' ? b.q.line : null;
    for (const lang of ['tr', 'en'] as const) {
      if (line) whole(speak(line, lang).text);
      if (b.do === 'ask') for (const a of b.q.answers) whole(a.key ? answerLabel(a.key, lang) : (a.opening ?? (a.piece ? pieceLabel(a.piece, lang) : a.text) ?? ''));
    }
    if (b.do !== 'ask') continue;
    assert.ok(b.q.answers.length >= 1 && b.q.answers.length <= 4, `${b.q.id} has ${b.q.answers.length} answers`);
    assert.equal(new Set(b.q.answers.map((a) => a.id)).size, b.q.answers.length, `${b.q.id} repeats an answer`);
    if (b.q.right !== undefined) assert.ok(b.q.answers.some((a) => a.id === b.q.right), `${b.q.id} does not offer the right answer`);
  }
}

/** Plays a script to its end, answering at random (or not at all). Returns every beat that came up. */
function run(brain: EvilBrain, beats: Beat[], rng: () => number): Beat[] {
  const seen: Beat[] = [];
  const list = [...beats];
  while (list.length) {
    assert.ok(seen.length < 80, 'a script must end');
    const b = list.shift()!;
    seen.push(b);
    if (b.do !== 'ask') continue;
    const k = Math.floor(rng() * (b.q.answers.length + 1));
    list.unshift(...brain.answered(b.q, b.q.answers[k]?.id ?? null));
  }
  checkBeats(seen);
  return seen;
}

test('the first blunder is always taken back, and the same move stands the second time', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const brain = new EvilBrain(freshState(), rngOf(seed));
    const m = moment({ cls: 'blunder', winAfter: 12 });
    assert.equal(brain.react(m).move, 'takeback');
    const again = brain.react(m);
    assert.equal(again.move, 'play');
    assert.ok(again.before.some((b) => b.do === 'say' && b.line.key === 'sameMove'));
  }
});

test('he takes back only so many moves, and none in a lost position', () => {
  const brain = new EvilBrain(freshState(), () => 0);
  let undone = 0;
  for (let i = 0; i < 12; i++) if (brain.react(moment({ cls: 'blunder', winAfter: 12, uci: `d1x${i}`, ply: 13 + i * 2 })).move === 'takeback') undone++;
  assert.equal(undone, MAX_TAKEBACKS);
  const lost = new EvilBrain(freshState(), () => 0);
  assert.equal(lost.react(moment({ cls: 'blunder', winAfter: 1 })).move, 'play');
});

test('a player who is ahead loses the most valuable piece to the laser', () => {
  const fen = 'rnb1kbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2';
  const r = new EvilBrain(freshState(), () => 0.5).react(moment({ fen, winAfter: 95 }));
  assert.equal(r.move, 'laser');
  assert.equal(r.laser?.kind, 'erase');
  assert.equal(r.laser?.sq, 'h5');
  assert.equal(new Chess(r.laser!.fenAfter).turn(), 'w');
});

test('when his queen is taken he puts it back on a safe square', () => {
  const fen = 'rnb1kbnr/pppp1ppp/8/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 3';
  const r = new EvilBrain(freshState(), () => 0.5).react(moment({ fen, captured: 'q', winAfter: 97, piece: 'n', to: 'e5' }));
  assert.equal(r.laser?.kind, 'place');
  const board = parseFen(r.laser!.fenAfter).board;
  assert.deepEqual({ ...board.get(r.laser!.sq)! }, { type: 'q', color: 'b' });
});

test('the laser never leaves a position the rules cannot go on from', () => {
  // White is in check from the rook on e8: removing the bishop would not change that, but his own king may never stay attacked.
  const inCheck = '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1';
  const p = planErase(inCheck, 'b', ['e2'], 'check');
  assert.equal(p, null, 'bare kings are a draw: he does not shoot');
  const withPawn = '4k3/8/8/8/8/8/P3R3/4K3 b - - 0 1';
  assert.equal(planErase(withPawn, 'b', ['a2'], 'ahead'), null, 'he is still in check after that');
  assert.equal(planErase(withPawn, 'b', ['a2', 'e2'], 'check')?.sq, 'e2');
  assert.equal(planErase(withPawn, 'b', ['e1'], 'ahead'), null, 'never the king');
  assert.equal(planPlace(withPawn, 'b', 'q'), null, 'a queen beside the king would leave the check standing');
  assert.equal(planPlace('4k3/8/8/8/8/8/P7/4K3 b - - 0 1', 'b', 'q')?.sq, 'd8');
});

test('hanging pieces: free ones and bad trades, not safe ones', () => {
  const fen = 'rnb1kbnr/pppp1ppp/5q2/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
  assert.deepEqual(hanging(fen, 'w'), []);
  const free = hanging('4k3/8/8/3r4/8/8/3Q4/4K3 b - - 0 1', 'b');
  assert.equal(free[0].sq, 'd5');
});

test('right answers do not calm him past the cold, and every question can be left open', () => {
  const brain = new EvilBrain(freshState(), rngOf(7));
  for (const how of ['first', 'again', 'resume'] as const) run(brain, brain.greet('Neiman', how), rngOf(3));
  for (const e of [
    { reason: 'checkmate', playerWon: false, draw: false },
    { reason: 'checkmate', playerWon: true, draw: false },
    { reason: 'resign', playerWon: false, draw: false },
    { reason: 'timeout', playerWon: false, draw: false },
    { reason: 'stalemate', playerWon: false, draw: true },
    { reason: 'threefold', playerWon: false, draw: true },
  ]) for (let s = 0; s < 6; s++) run(brain, brain.ending({ ...e, name: 'Neiman' }), rngOf(s));
  for (const what of ['takeback', 'draw'] as const) checkBeats(brain.denied(what));
});

test('a mate he lets go is always replaced by another mate, at most twice', () => {
  const brain = new EvilBrain(freshState(), () => 0);
  assert.deepEqual(brain.chooseLine([1, null, null]), { index: 0, spared: false });
  assert.deepEqual(brain.chooseLine([1, null, 3]), { index: 2, spared: true });
  assert.deepEqual(brain.chooseLine([1, 12]), { index: 0, spared: false }, 'too far away is no mate he plays with');
  for (let i = 0; i < 9; i++) brain.chooseLine([1, 2]);
  assert.equal(brain.state.spared, MAX_SPARED);
});

test('the state survives a saved game, and a broken one starts fresh', () => {
  const brain = new EvilBrain(freshState(), rngOf(1));
  brain.react(moment({ cls: 'blunder', winAfter: 12 }));
  const back = restoreEvil(JSON.parse(JSON.stringify(brain.state)));
  assert.deepEqual(back, brain.state);
  assert.notEqual(back.undone, brain.state.undone);
  assert.deepEqual(evilStats(back), { angered: 1, undone: 1 });
  for (const junk of [null, undefined, 3, {}, { v: 2 }]) assert.deepEqual(restoreEvil(junk), freshState());
});

/** A whole game with random moves on both sides and made-up verdicts. */
function simulate(seed: number, me: Color, scares: boolean) {
  const rng = rngOf(seed);
  const brain = new EvilBrain(freshState(), rng);
  const lasers = { n: 0 };
  const loud: number[] = [];
  let fen = START;
  let ply = 0;
  const classes: Classification[] = ['best', 'excellent', 'good', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder', 'great', 'brilliant'];
  const hear = (beats: Beat[]) => {
    for (const k of scaresIn(run(brain, beats, rng))) {
      assert.ok(scares, `${k} although scares are off`);
      loud.push(ply);
    }
  };
  let win = 50;
  for (let i = 0; i < 160; i++) {
    const c = new Chess(fen);
    if (c.isGameOver()) break;
    const legal = c.moves();
    const m = c.move(legal[Math.floor(rng() * legal.length)]);
    if (c.turn() === me) {
      fen = c.fen();
      ply++;
      if (c.isGameOver()) break;
      hear(brain.afterMove({ fen, ply, me, name: 'Neiman', san: m.san, piece: m.piece as PieceType, captured: m.captured as PieceType | undefined, check: c.isCheck(), mateIn: rng() < 0.04 ? 1 + Math.floor(rng() * 6) : null, spared: rng() < 0.03, scares }));
      if (rng() < 0.15) hear(brain.idle({ step: Math.floor(rng() * 3), ply, timed: rng() < 0.5, scares }));
      continue;
    }
    const fenBefore = fen;
    const before = win;
    win = Math.max(0, Math.min(100, win + (rng() - 0.55) * 30));
    if (c.isGameOver()) break;
    const r = brain.react(moment({ fenBefore, fen: c.fen(), ply: ply + 1, me, san: m.san, uci: m.lan, piece: m.piece as PieceType, to: m.to, captured: m.captured as PieceType | undefined, castled: m.san.startsWith('O-O'), check: c.isCheck(), cls: rng() < 0.05 ? null : classes[Math.floor(rng() * classes.length)], winBefore: before, winAfter: rng() < 0.05 ? null : win, opening: 'Ruy Lopez', scares }));
    assert.equal(r.move === 'laser', !!r.laser);
    hear(r.before);
    if (r.move === 'takeback') {
      hear(r.after);
      win = before;
      continue;
    }
    fen = c.fen();
    ply++;
    if (r.laser) {
      lasers.n++;
      fen = r.laser.fenAfter;
      ply++;
      assert.ok(fenOk(fen));
      assert.ok(!kingAttacked(parseFen(fen).board, me), 'his own king is never left attacked');
      assert.equal(new Chess(fen).turn(), me === 'w' ? 'b' : 'w');
      hear(r.after);
    }
  }
  return { state: brain.state, lasers: lasers.n, loud };
}

test('60 random games: every script is complete and the limits hold', () => {
  const total = { lasers: 0, loud: 0, undone: 0 };
  const asked = new Set<string>();
  for (let seed = 1; seed <= 60; seed++) {
    const g = simulate(seed, seed % 2 ? 'b' : 'w', seed % 5 !== 0);
    const s: EvilState = g.state;
    assert.ok(g.lasers <= MAX_LASERS);
    assert.ok(s.undone.length <= MAX_TAKEBACKS);
    assert.ok(s.anger >= 0 && s.anger <= 100);
    // The one he answers a question with ("closer") comes on top of the rest.
    assert.ok(g.loud.length <= MAX_SCARES + 1, `seed ${seed}: ${g.loud.length} loud scares`);
    for (let i = 1; i < g.loud.length; i++) assert.ok(g.loud[i] - g.loud[i - 1] >= SCARE_GAP - 1, `seed ${seed}: scares ${g.loud.join(', ')}`);
    total.lasers += g.lasers;
    total.loud += g.loud.length;
    total.undone += s.undone.length;
    for (const k of Object.keys(s.asked)) asked.add(k);
  }
  assert.ok(total.lasers > 15 && total.loud > 40 && total.undone > 40, JSON.stringify(total));
  for (const q of ['goodbad', 'goodbad2', 'moves', 'whybad', 'erase', 'opening', 'piece', 'square', 'threat', 'matein', 'upset', 'closer', 'continue', 'stare', 'who']) assert.ok(asked.has(q), `${q} was never asked`);
});

test('castling gets the question once, and only a remark after that', () => {
  const brain = new EvilBrain(freshState(), () => 0);
  const m = moment({ castled: true, san: 'O-O', piece: 'k', uci: 'e1g1', to: 'g1' });
  const asks = (beats: Beat[]) => beats.some((b) => b.do === 'ask' && b.q.id === 'castle');
  assert.ok(asks(brain.react(m).before));
  const later = brain.react({ ...m, ply: m.ply + 10 }).before;
  assert.ok(!asks(later) && later.some((b) => b.do === 'say' && b.line.key === 'castle'));
});

test('every answer to every question leads somewhere', () => {
  const ids = ['elo', 'goodbad', 'goodbad2', 'moves', 'whybad', 'rush', 'erase', 'who', 'castle', 'opening', 'piece', 'square', 'square2', 'threat', 'matein', 'upset', 'care', 'say1', 'say2', 'say3', 'say4', 'continue', 'closer', 'stare', 'win', 'win2'] as const;
  const answers = ['low', 'mid', 'high', 'dunno', 'good', 'bad', 'king', 'well', 'rush', 'rushing', 'dragging', 'cheat', 'moves', 'me', 'nobody', 'engine', 'yes', 'no', 'care', 'dots', 'x', 'think', 'pray', 'e4', null];
  for (const id of ids) {
    for (const a of answers) {
      const q: Question = { id, line: { key: 'askElo' }, answers: [], right: 'e4', patience: 1, data: { opening: 'Ruy Lopez', piece: 'n', sq: 'e4', n: 3 } };
      const beats = new EvilBrain(freshState(), rngOf(5)).answered(q, a);
      assert.ok(beats.length > 0, `${id} / ${a}`);
      checkBeats(beats);
    }
  }
});

test('a game saved before the scares were renamed still knows which ones were used', () => {
  const s = restoreEvil({ ...freshState(), scares: ['scream', 'shadow', 'glass', 'peek'] });
  assert.deepEqual(s.scares, ['lunge', 'dark', 'glass', 'peek']);
});
