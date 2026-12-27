import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  EvilBrain,
  LOUD,
  evilStats,
  freshState,
  hanging,
  MAD,
  MAX_LASERS,
  MAX_MAD,
  MAX_SCARES,
  MAX_SPARED,
  MAX_TAKEBACKS,
  planErase,
  planPlace,
  QUIZ,
  restoreEvil,
  SCARE_GAP,
  type Beat,
  type EvilState,
  type Moment,
  type Question,
  type Show,
} from '../../src/evil/brain.ts';
import { answerLabel, pieceLabel, speak } from '../../src/evil/lines.ts';
import { freshMemory, memory, newGame, nextVersion, parseMemory, resetMemory } from '../../src/evil/memory.ts';
import { TALKS, type Said, type TalkAsk } from '../../src/evil/talks.ts';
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

const KINDS: string[] = [...LOUD, 'eye', 'peek'];
const scaresIn = (beats: Beat[]) => beats.flatMap((b) => (b.do === 'scare' && b.kind !== 'eye' && b.kind !== 'peek' ? [b.kind] : []));

/** Every sentence and button of a script must come out complete in both languages. */
function checkBeats(beats: Beat[]): void {
  const whole = (s: string) => assert.ok(s.length > 0 && !/[{}]|undefined|NaN/.test(s), s);
  for (const b of beats) {
    if (b.do === 'dark') assert.ok(b.level >= 0 && b.level <= 3);
    if (b.do === 'scare') assert.ok(KINDS.includes(b.kind), String(b.kind));
    if (b.do === 'mark') assert.match(b.sq, /^[a-h][1-8]$/);
    if (b.do === 'mad') {
      assert.match(b.sq, /^[a-h][1-8]$/);
      checkBeats(b.shows.map((s) => ({ do: 'ask', q: s.q })));
    }
    const line = b.do === 'say' ? b.line : b.do === 'ask' ? b.q.line : null;
    for (const lang of ['tr', 'en'] as const) {
      if (line) whole(speak(line, lang).text);
      if (b.do === 'ask') for (const a of b.q.answers) whole(a.label ? a.label[lang === 'tr' ? 0 : 1] : a.key ? answerLabel(a.key, lang) : (a.opening ?? (a.piece ? pieceLabel(a.piece, lang) : a.text) ?? ''));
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
    if (b.do === 'mad') {
      // As evil/mode.ts plays it: silence ends it, everything else goes on.
      const next: Beat[] = [];
      for (const s of b.shows) next.push(...brain.answered(s.q, s.q.answers[Math.floor(rng() * (s.q.answers.length + 1))]?.id ?? null));
      list.unshift(...next, ...brain.lessonOver(b.shows.length, b.shows.length));
    }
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
      hear(brain.afterMove({ fen, ply, me, name: 'Neiman', san: m.san, piece: m.piece as PieceType, captured: m.captured as PieceType | undefined, check: c.isCheck(), mateIn: rng() < 0.04 ? 1 + Math.floor(rng() * 6) : null, spared: rng() < 0.03, to: m.to, scares, time: [23, 7] }));
      if (rng() < 0.15) hear(brain.idle({ step: Math.floor(rng() * 3), ply, timed: rng() < 0.5, scares, fen, me, name: 'Neiman', time: [23, 7] }));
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
  for (const q of ['goodbad', 'goodbad2', 'moves', 'whybad', 'erase', 'opening', 'piece', 'square', 'threat', 'matein', 'upset', 'closer', 'continue', 'stare', 'who', 'talk', 'whyplay', 'shade', 'left', 'favorite', 'choose', 'blink', 'tiny']) assert.ok(asked.has(q), `${q} was never asked`);
});

/** Every script he starts because of this move, over many seeds. */
function reactions(n: number, m: Moment, state: Partial<EvilState>): Beat[][] {
  return Array.from({ length: n }, (_, i) => new EvilBrain({ ...freshState(), undone: ['x|y'], asked: { goodbad: 1 }, ...state }, rngOf(i + 1)).react(m).before);
}
const share = (all: Beat[][], is: (b: Beat) => boolean) => all.filter((b) => b.some(is)).length / all.length;
const isQuiz = (b: Beat) => b.do === 'ask' && (b.q.id === 'piece' || b.q.id === 'square');
const isMad = (b: Beat) => b.do === 'mad';

test('"what piece is this?" is for terrible moves only, and rare', () => {
  for (const cls of ['mistake', 'miss', 'blunder'] as const) {
    const p = share(reactions(3000, moment({ cls, ply: 21, winAfter: 40, piece: 'n', san: 'Nh4', uci: 'f3h4', to: 'h4' }), {}), isQuiz);
    assert.ok(p > 0.02 && p < QUIZ + 0.04, `${cls}: ${p}`);
  }
  for (const cls of ['good', 'best', 'inaccuracy', 'book', null] as const) assert.equal(share(reactions(400, moment({ cls, ply: 21 }), {}), (b) => isQuiz(b) || isMad(b)), 0, String(cls));
  // Nothing of it in the quiet of his own moves either.
  const own = { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', ply: 32, me: 'b' as const, name: '', san: 'Nc6', piece: 'n' as const, to: 'c6', check: false, mateIn: null, spared: false, scares: true };
  for (let i = 1; i <= 600; i++) assert.ok(!new EvilBrain({ ...freshState(), lastTalk: 1 }, rngOf(i)).afterMove(own).some(isQuiz));
});

test('he loses his mind rarely, more easily after a run of bad moves, and once per game', () => {
  const bad = moment({ cls: 'blunder', ply: 21, winAfter: 30 });
  const near = (p: number, want: number) => assert.ok(Math.abs(p - want) < 0.03, `${p}, not ${want}`);
  near(share(reactions(3000, bad, {}), isMad), MAD.blunder);
  near(share(reactions(3000, bad, { bad: 2 }), isMad), MAD.run);
  near(share(reactions(3000, moment({ cls: 'mistake', ply: 21, winAfter: 30 }), { bad: 2 }), isMad), MAD.run);
  assert.equal(share(reactions(400, moment({ cls: 'mistake', ply: 21 }), {}), isMad), 0, 'one mistake is not enough');
  assert.equal(share(reactions(400, bad, { mad: MAX_MAD }), isMad), 0, 'once');
  assert.equal(share(reactions(400, bad, { undone: [] }), isMad), 0, 'the first blunder is taken back');
  assert.equal(share(reactions(400, moment({ ...bad, mateIn: 2 }), {}), isMad), 0, 'not when he can mate');
  assert.equal(share(reactions(400, bad, { lastScare: 19 }), isMad), 0, 'not right after a scare');
  // It is a scene of its own: no scare in it, no scare after it, and the move stands.
  for (let i = 1; i <= 400; i++) {
    const brain = new EvilBrain({ ...freshState(), undone: ['x|y'], bad: 2 }, rngOf(i));
    const r = brain.react(bad);
    if (!r.before.some(isMad)) continue;
    assert.equal(r.move, 'play');
    assert.equal(brain.state.lastScare, bad.ply);
    assert.deepEqual(scaresIn(r.before), []);
  }
});

test('the questions on the empty board are right about the board', () => {
  const seen = new Set<string>();
  for (let i = 1; i <= 300; i++) {
    const mad = new EvilBrain({ ...freshState(), undone: ['x|y'], bad: 2 }, rngOf(i)).react(moment({ cls: 'blunder', ply: 21, winAfter: 30, piece: 'b' })).before.find(isMad);
    if (mad?.do !== 'mad') continue;
    assert.equal(mad.sq, 'h5', 'it starts where he moved');
    assert.ok(mad.shows.length >= 2 && mad.shows.length <= 3);
    assert.equal(new Set(mad.shows.map((s) => s.sq)).size, mad.shows.length);
    assert.equal(mad.shows[0].piece?.type, 'b', 'the piece of that move comes first');
    for (const s of mad.shows as Show[]) {
      seen.add(s.q.id);
      assert.equal(s.q.answers.length, 3);
      assert.match(s.sq, /^[c-f][3-6]$/);
      if (s.q.id === 'madpiece' || s.q.id === 'madpiece2') assert.equal(s.q.right, s.piece!.type);
      if (s.q.id === 'madsquare') assert.ok(!s.piece && s.q.mark === s.sq && s.q.right === s.sq);
      if (s.q.id !== 'madreach') continue;
      // Kings far away in the corners, so the rules can speak.
      const c = new Chess('7k/8/8/8/8/8/8/K7 w - - 0 1');
      const at = s.sq as Parameters<Chess['put']>[1];
      c.put({ type: s.piece!.type, color: 'w' }, at);
      for (const a of s.q.answers) {
        if (a.id === 'a1' || a.id === 'h8') continue;
        c.load(`${c.fen().split(' ')[0]} w - - 0 1`, { skipValidation: true });
        assert.equal(c.attackers(a.id as Parameters<Chess['put']>[1], 'w').includes(at), a.id === s.q.right, `${s.piece!.type} ${s.sq} to ${a.id}`);
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['madcount', 'madpiece', 'madpiece2', 'madreach', 'madsquare']);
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
  const ids = ['elo', 'goodbad', 'goodbad2', 'moves', 'whybad', 'rush', 'erase', 'who', 'castle', 'opening', 'piece', 'square', 'square2', 'threat', 'matein', 'upset', 'care', 'say1', 'say2', 'say3', 'say4', 'continue', 'closer', 'stare', 'win', 'win2', 'whyplay', 'shade', 'left', 'favorite', 'choose', 'blink', 'tiny', 'scared', 'madpiece', 'madpiece2', 'madreach', 'madsquare', 'madcount'] as const;
  const answers = ['low', 'mid', 'high', 'dunno', 'good', 'bad', 'king', 'well', 'rush', 'rushing', 'dragging', 'cheat', 'moves', 'me', 'nobody', 'engine', 'yes', 'no', 'care', 'dots', 'x', 'think', 'pray', 'e4', 'unseen', 'hoping', 'purpose', 'light', 'dark', 'q', null];
  for (const id of ids) {
    for (const a of answers) {
      // Its answers are squares.
      if (id === 'choose' && a !== null && a !== 'e4') continue;
      const q: Question = { id, line: { key: 'askElo' }, answers: [], right: 'e4', patience: 1, data: { opening: 'Ruy Lopez', piece: 'n', sq: 'e4', n: 3, left: 6, less: 5 } };
      const beats = new EvilBrain(freshState(), rngOf(5)).answered(q, a);
      // On the empty board a right answer only brings the next question.
      assert.ok(beats.length > 0 || (id.startsWith('mad') && a === 'e4'), `${id} / ${a}`);
      checkBeats(beats);
    }
  }
});

test('a game saved before the scares were renamed still knows which ones were used', () => {
  const s = restoreEvil({ ...freshState(), scares: ['scream', 'shadow', 'glass', 'peek'] });
  assert.deepEqual(s.scares, ['lunge', 'steps', 'glass', 'peek']);
  assert.deepEqual(restoreEvil({ ...freshState(), scares: ['lunge', 'maw'] }).scares, ['lunge', 'maw']);
  // Saved by a version without conversations.
  const { talks: _t, said: _s, ...old } = freshState();
  assert.deepEqual(restoreEvil(old), freshState());
});

/** Everything he says and is told in one game, in order. */
function simulateKeys(seed: number): { beats: Beat[]; plies: number } {
  const rng = rngOf(seed);
  const brain = new EvilBrain(freshState(), rng);
  const beats: Beat[] = [];
  const hear = (b: Beat[]) => beats.push(...run(brain, b, rng));
  const classes: Classification[] = ['best', 'excellent', 'good', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  const c = new Chess();
  let plies = 0;
  while (!c.isGameOver() && plies < 120) {
    const fenBefore = c.fen();
    const mine = c.turn() === 'b';
    const legal = c.moves();
    const m = c.move(legal[Math.floor(rng() * legal.length)]);
    if (c.isGameOver()) break;
    plies++;
    if (mine) hear(brain.afterMove({ fen: c.fen(), ply: plies, me: 'b', name: '', san: m.san, piece: m.piece as PieceType, captured: m.captured as PieceType | undefined, to: m.to, check: c.isCheck(), mateIn: null, spared: false, scares: false }));
    else {
      const r = brain.react(moment({ fenBefore, fen: c.fen(), ply: plies, name: '', san: m.san, uci: m.lan, piece: m.piece as PieceType, to: m.to, captured: m.captured as PieceType | undefined, check: c.isCheck(), cls: classes[Math.floor(rng() * classes.length)], winAfter: 45, scares: false }));
      hear(r.before);
      hear(r.after);
      if (r.move === 'takeback') {
        c.undo();
        plies--;
      }
    }
  }
  return { beats, plies };
}

test('"so you do know the difference" is an answer, and he says it once per game at most', () => {
  let heard = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { beats } = simulateKeys(seed);
    const at = beats.flatMap((b, i) => (b.do === 'say' && b.line.key === 'knowDifference' ? [i] : []));
    assert.ok(at.length <= 1, `seed ${seed}: ${at.length} times`);
    for (const i of at) {
      heard++;
      // Nothing but a pause between the player's answer and the line.
      const before = beats.slice(0, i).filter((b) => b.do !== 'wait').pop();
      assert.ok(before?.do === 'ask' && ['goodbad', 'goodbad2', 'moves'].includes(before.q.id), `seed ${seed}: after ${JSON.stringify(before)}`);
    }
  }
  assert.ok(heard > 5, 'it still has to be heard now and then');
});

test('he does not repeat himself, and he does not talk all the time', () => {
  resetMemory();
  let talked = 0;
  let plies = 0;
  const last = new Map<string, number>();
  let n = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { beats, plies: p } = simulateKeys(seed);
    const first = beats.flatMap((b) => (b.do === 'ask' && b.q.id === 'talk' ? [b.q.line.said!.text[1]] : []));
    assert.equal(new Set(first).size, first.length, `seed ${seed}: a conversation came twice`);
    for (const b of beats) if (b.do === 'ask' || b.do === 'say') talked++;
    plies += p;
    for (const text of first) {
      if (!TALKS.some((t) => t.ask.text[1] === text)) continue;
      assert.ok(!last.has(text) || n - last.get(text)! >= 3, `"${text}" again after ${n - (last.get(text) ?? 0)} others`);
      last.set(text, n++);
    }
  }
  assert.ok(last.size >= 15, `only ${last.size} different conversations`);
  assert.ok(talked / plies < 0.75, `${(talked / plies).toFixed(2)} lines per ply`);
  resetMemory();
});

test('every conversation is complete in both languages and ends', () => {
  const ids = new Set<string>();
  const whole = (s: Said) => {
    for (const x of s.text) assert.ok(x.trim() && (x.match(/\*/g) ?? []).length % 2 === 0 && !/undefined/.test(x), x);
    if (s.d === 'shout') for (const [i, lang] of (['tr-TR', 'en-US'] as const).entries()) assert.ok(s.text[i].toLocaleUpperCase(lang));
    for (const [, k] of s.text.join(' ').matchAll(/\{(\w+)\}/g)) assert.ok(['san', 'games', 'clock', 'name'].includes(k), k);
  };
  const ask = (a: TalkAsk, depth: number) => {
    assert.ok(depth < 4);
    whole(a);
    assert.ok(a.answers.length >= 1 && a.answers.length <= 4);
    a.late?.forEach(whole);
    for (const r of a.answers) {
      assert.ok(r.label.every((x) => x.trim() && x.length <= 34), r.label.join(' / '));
      assert.ok(r.then.length || r.next, r.label[1]);
      r.then.forEach(whole);
      if (r.next) ask(r.next, depth + 1);
    }
  };
  for (const t of TALKS) {
    assert.ok(!ids.has(t.id), t.id);
    ids.add(t.id);
    ask(t.ask, 0);
  }
  assert.ok(TALKS.length >= 30);
  for (const at of ['greet', 'mine', 'took', 'mistake', 'good', 'idle'] as const) assert.ok(TALKS.filter((t) => t.at.includes(at)).length >= 3, at);
});

test('he takes the piece the player likes best, and says so', () => {
  const brain = new EvilBrain(freshState(), () => 0.9);
  brain.answered({ id: 'favorite', line: { key: 'askFavorite' }, answers: [], patience: 1, data: { n: 'g1' } }, 'n');
  const b = brain.afterMove({ fen: START, ply: 20, me: 'b', name: '', san: 'Bxf3', piece: 'b', captured: 'n', check: false, mateIn: null, spared: false, scares: true });
  assert.ok(b.some((x) => x.do === 'say' && x.line.key === 'tookFavorite'));
  assert.equal(brain.state.favorite, undefined);
});

test('a scare is never announced with a time, and the music stops before a trap', () => {
  const lulls = new Set<number>();
  for (let seed = 1; seed <= 30; seed++) {
    const b = new EvilBrain(freshState(), rngOf(seed)).answered({ id: 'blink', line: { key: 'askBlink' }, answers: [], patience: 1 }, 'yes');
    const i = b.findIndex((x) => x.do === 'scare');
    const lull = b[i - 1];
    assert.ok(b[i - 2].do === 'hush' && lull.do === 'wait' && lull.ms >= 1000);
    lulls.add(Math.round(lull.do === 'wait' ? lull.ms : 0));
  }
  assert.ok(lulls.size > 20);
});

test('the old scares and the new ones all get their turn', () => {
  resetMemory();
  const count = new Map<string, number>(LOUD.map((k) => [k, 0]));
  const firstGames = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    const kinds = simulate(seed, 'b', true).state.scares.filter((k) => k !== 'eye' && k !== 'peek');
    for (const k of kinds) count.set(k, count.get(k)! + 1);
    if (seed <= 8) kinds.forEach((k) => firstGames.add(k));
    // Another one each time, until he has used them all.
    const free = kinds.filter((k) => k !== 'maw');
    assert.equal(new Set(free).size, free.length, `seed ${seed}: ${kinds.join(', ')}`);
  }
  const all = [...count.values()].reduce((a, b) => a + b);
  for (const [k, n] of count) assert.ok(n / all > 0.08, `${k}: ${n} of ${all}`);
  assert.equal(firstGames.size, LOUD.length, `after 8 games only ${[...firstGames].join(', ')}`);
  resetMemory();
});

test('what he remembers between games survives junk', () => {
  for (const junk of [null, '', '{', '[]', '3', '{"v":2}', '{"v":1,"lines":{"a":3},"talks":[1,"x"],"scares":{"a":1},"games":-4}']) {
    const m = parseMemory(junk);
    assert.equal(m.games, 0);
    assert.deepEqual(m.lines, {});
  }
  resetMemory({ ...freshMemory(), lines: { 'tr:poor': { n: [4, 0], last: 9 } } });
  // Three versions now, two when it was saved: the new one counts as never used.
  const seen = new Set([0, 1, 2].map(() => nextVersion('tr:poor', 3, () => 0.5)));
  assert.ok(seen.has(1) && seen.has(2));
  resetMemory();
  assert.equal(newGame(), 1);
  assert.equal(memory().games, 1);
  resetMemory();
});
