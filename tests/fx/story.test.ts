/**
 * Story layer: Chronicle (piece biographies) against chess.js, personas,
 * story cards (limits, casing, anti-repeat, mix mode) and Turkish suffixes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import type { Square } from 'chess.js';
import {
  Chronicle,
  STORY_EVENT_KINDS,
  TR_CASES,
  _storyInternals as I,
  persona,
  resetStoryMemory,
  roman,
  storyBeats,
  storyStats,
  tellStory,
  trNoun,
  trSquare,
} from '../../src/fx/story.ts';
import type { PieceBio, StoryCard, StoryContext, StoryEvent, StoryEventKind, TrCase } from '../../src/fx/story.ts';
import { CHAPTERS, LINES, SAC_LINES, SUBS, TITLES, TYPE_TITLES } from '../../src/fx/storyBank.ts';
import type { Bi } from '../../src/fx/storyBank.ts';
import type { Color, PieceType } from '../../src/analysis/types.ts';
import { KASPAROV_TOPALOV, OPERA_GAME, sanToUciList } from '../analysis/support/games.ts';

/** Castles on both sides, en passant, a capture-promotion with check, and the promoted queen being taken. */
const STORY_GAME =
  '1.e4 d5 2.e5 f5 3.exf6 Nxf6 4.Nf3 Bg4 5.Be2 Nc6 6.O-O Qd7 7.d4 O-O-O 8.a4 h5 9.a5 h4 10.a6 h3 ' +
  '11.axb7+ Kxb7 12.Re1 hxg2 13.Bf1 gxf1=Q+ 14.Kxf1';

const TYPES: readonly PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const COLORS: readonly Color[] = ['w', 'b'];
const FILES = 'abcdefgh';
const ALL_SQUARES: string[] = [];
for (const f of FILES) for (let r = 1; r <= 8; r++) ALL_SQUARES.push(f + r);

/** Deterministic PRNG (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bio(o: Partial<PieceBio> = {}): PieceBio {
  return {
    id: 'w:g1',
    color: 'w',
    type: 'n',
    origin: 'g1',
    square: 'f6',
    moves: 7,
    captures: ['p', 'b', 'r'],
    checks: 4,
    distance: 26,
    lastMovedPly: 41,
    idlePlies: 0,
    waited: 14,
    ...o,
  };
}

function deadBio(o: Partial<PieceBio> = {}): PieceBio {
  return bio({
    id: 'b:b8',
    color: 'b',
    type: 'n',
    origin: 'b8',
    square: null,
    capturedOn: 'c6',
    capturedPly: 41,
    capturedBy: 'w:g1',
    moves: 9,
    captures: ['n'],
    ...o,
  });
}

function assertBoard(chron: Chronicle, chess: Chess, label: string): void {
  for (const sq of ALL_SQUARES) {
    const p = chess.get(sq as Square);
    const b = chron.bioAt(sq);
    if (!p) {
      assert.equal(b, undefined, `${label}: ${sq} should be empty`);
      continue;
    }
    assert.ok(b, `${label}: missing bio on ${sq}`);
    assert.equal(b.type, p.type, `${label}: type on ${sq}`);
    assert.equal(b.color, p.color, `${label}: color on ${sq}`);
    assert.equal(b.square, sq, `${label}: square of ${b.id}`);
  }
  assert.equal(chron.alive().length, chess.board().flat().filter(Boolean).length, `${label}: piece count`);
}

/** Plays a game in both chess.js and the chronicle, checking the board after every move, then undoes it all. */
function replayWithUndo(movetext: string): Chronicle {
  const ucis = sanToUciList(movetext);
  const chess = new Chess();
  const chron = new Chronicle();
  const history: PieceBio[][] = [chron.all()];
  for (const [i, uci] of ucis.entries()) {
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const res = chron.apply(uci, { isCheck: chess.inCheck() });
    assert.equal(res.ply, i + 1);
    assert.equal(res.actor.square, m.to);
    assert.equal(!!res.victim, !!m.captured, `ply ${i + 1}: capture flag`);
    if (m.captured) assert.equal(res.victim?.type, m.captured);
    assert.equal(chess.inCheck(), res.checkers.length > 0, `ply ${i + 1}: check`);
    assertBoard(chron, chess, `ply ${i + 1} ${m.san}`);
    history.push(chron.all());
  }
  const final = chron.all();
  for (let i = ucis.length; i > 0; i--) {
    chron.undo();
    chess.undo();
    assertBoard(chron, chess, `undo to ply ${i - 1}`);
    assert.deepEqual(chron.all(), history[i - 1], `bios after undo to ply ${i - 1}`);
  }
  assert.equal(chron.ply, 0);
  chron.undo(); // no-op at the start
  for (const uci of ucis) chron.apply(uci);
  assert.deepEqual(chron.all(), final, 'replay after undo is identical');
  return chron;
}

// ---------------------------------------------------------------------------
// Chronicle
// ---------------------------------------------------------------------------

test('chronicle follows chess.js through castling, en passant, promotion, captures and undo', () => {
  replayWithUndo(STORY_GAME);
  replayWithUndo(OPERA_GAME);
  replayWithUndo(KASPAROV_TOPALOV);
});

test('biographies: moves, captures, distance, idle time, castling, en passant, promotion', () => {
  const chron = Chronicle.fromMoves(sanToUciList(STORY_GAME));
  assert.equal(chron.ply, 27);
  assert.equal(chron.turn, 'b');

  const e2 = chron.byId('w:e2')!;
  assert.deepEqual(
    { moves: e2.moves, captures: e2.captures, distance: e2.distance, square: e2.square },
    { moves: 3, captures: ['p'], distance: 4, square: null },
  );
  assert.deepEqual([e2.capturedPly, e2.capturedBy, e2.capturedOn], [6, 'b:g8', 'f6']);

  // En passant: the f7 pawn died on f5, not on the target square.
  const f7 = chron.byId('b:f7')!;
  assert.deepEqual([f7.capturedPly, f7.capturedBy, f7.capturedOn, f7.moves], [5, 'w:e2', 'f5', 1]);

  // Castling moved both rooks and both kings.
  const wk = chron.byId('w:e1')!;
  assert.deepEqual(
    { sq: wk.square, moves: wk.moves, dist: wk.distance, caps: wk.captures, waited: wk.waited },
    { sq: 'f1', moves: 2, dist: 3, caps: ['q'], waited: 7 },
  );
  const h1 = chron.byId('w:h1')!;
  assert.deepEqual([h1.square, h1.moves, h1.distance, h1.lastMovedPly], ['e1', 2, 3, 23]);
  const a8 = chron.byId('b:a8')!;
  assert.deepEqual([a8.square, a8.moves, a8.distance, a8.lastMovedPly], ['d8', 1, 3, 14]);
  const bk = chron.byId('b:e8')!;
  assert.deepEqual([bk.square, bk.captures, bk.distance], ['b7', ['p'], 3]);

  // The h7 pawn walked, captured twice, became a queen with check, then died.
  const h7 = chron.byId('b:h7')!;
  assert.deepEqual(
    {
      type: h7.type,
      promotedFrom: h7.promotedFrom,
      bornPly: h7.bornPly,
      moves: h7.moves,
      captures: h7.captures,
      checks: h7.checks,
      distance: h7.distance,
      capturedPly: h7.capturedPly,
      capturedBy: h7.capturedBy,
      capturedOn: h7.capturedOn,
    },
    {
      type: 'q',
      promotedFrom: 'p',
      bornPly: 26,
      moves: 5,
      captures: ['p', 'b'],
      checks: 1,
      distance: 6,
      capturedPly: 27,
      capturedBy: 'w:e1',
      capturedOn: 'f1',
    },
  );
  assert.deepEqual(chron.killsOf('b:h7').map((b) => b.id).sort(), ['w:f1', 'w:g2']);

  // Idle time: never-moved pieces count from the start, dead ones freeze at death.
  const b1 = chron.byId('w:b1')!;
  assert.deepEqual([b1.lastMovedPly, b1.idlePlies, b1.moves], [0, 27, 0]);
  const g2 = chron.byId('w:g2')!;
  assert.deepEqual([g2.moves, g2.idlePlies, g2.capturedPly], [0, 24, 24]);
  assert.deepEqual([chron.byId('w:g1')!.lastMovedPly, chron.byId('w:g1')!.idlePlies], [7, 20]);
  assert.equal(chron.byId('w:a2')!.checks, 1);

  assert.equal(chron.alive().length + chron.dead().length, 32);
  assert.equal(chron.dead('w').length, 4);
  assert.equal(chron.bioAt('e4'), undefined);
  assert.equal(chron.bioAt('f6')?.id, 'b:g8');
});

test('checks are credited to the real checkers', () => {
  for (const movetext of [OPERA_GAME, KASPAROV_TOPALOV]) {
    const ucis = sanToUciList(movetext);
    const checking = movetext.split(/\s+/).filter((t) => /[+#]$/.test(t)).length;
    const chron = Chronicle.fromMoves(ucis);
    const delivered = chron.all().reduce((n, b) => n + b.checks, 0);
    assert.equal(delivered, checking);
  }
  // Discovered double check: Nd4-e6 checks and uncovers the d1 rook.
  const chron = new Chronicle('3k4/8/8/8/3N4/8/8/3RK3 w - - 0 1');
  const res = chron.apply('d4e6');
  assert.deepEqual(res.checkers.map((b) => b.id).sort(), ['w:d1', 'w:d4']);
  assert.deepEqual(storyBeats(chron, res), ['double-check']);
});

test('underpromotion keeps the identity; snapshots are frozen copies', () => {
  const chron = new Chronicle('8/P7/8/8/8/8/7k/K7 w - - 0 1');
  const res = chron.apply('a7a8n');
  assert.equal(res.promotion, 'n');
  assert.deepEqual([res.actor.id, res.actor.type, res.actor.promotedFrom, res.actor.bornPly], ['w:a7', 'n', 'p', 1]);
  assert.deepEqual(storyBeats(chron, res), ['underpromotion']);
  const b = chron.byId('w:a7')!;
  assert.throws(() => {
    (b as { moves: number }).moves = 99;
  });
  assert.throws(() => {
    b.captures.push('q');
  });
  assert.equal(chron.byId('w:a7')!.moves, 1);
  chron.undo();
  assert.deepEqual([chron.bioAt('a7')?.type, chron.bioAt('a7')?.promotedFrom], ['p', undefined]);
  assert.throws(() => chron.apply('e4e5'));
});

test('story beats from the chronicle', () => {
  const ucis = sanToUciList(STORY_GAME);
  const chron = new Chronicle();
  const beats: StoryEventKind[][] = [];
  for (const u of ucis) beats.push(storyBeats(chron, chron.apply(u)));
  assert.deepEqual(beats[4], ['first-blood', 'en-passant', 'capture', 'death']); // 3.exf6 e.p.
  assert.deepEqual(beats[10], ['castle']); // 6.O-O
  assert.deepEqual(beats[13], ['castle']); // 7...O-O-O
  assert.deepEqual(beats[25], ['promotion', 'capture', 'death', 'check']); // 13...gxf1=Q+
  assert.deepEqual(beats[26], ['revenge', 'big-capture', 'death']); // 14.Kxf1 takes the double killer
  assert.deepEqual(beats[0], []);
});

test('apply() micro-benchmark: well under 0.2 ms per move', () => {
  const ucis = sanToUciList(KASPAROV_TOPALOV);
  for (let i = 0; i < 20; i++) Chronicle.fromMoves(ucis); // warm-up
  const rounds = 300;
  const t0 = performance.now();
  for (let i = 0; i < rounds; i++) Chronicle.fromMoves(ucis);
  const perApply = (performance.now() - t0) / (rounds * ucis.length);
  console.log(`  apply(): ${(perApply * 1000).toFixed(2)} µs per move`);
  assert.ok(perApply < 0.2, `apply() took ${perApply} ms`);
});

// ---------------------------------------------------------------------------
// Personas
// ---------------------------------------------------------------------------

test('personas: every type and color, different epithets per color, upper case', () => {
  for (const lang of ['en', 'tr'] as const) {
    for (const t of TYPES) {
      const w = persona(t, 'w', lang);
      const b = persona(t, 'b', lang);
      assert.notEqual(w.epithet, b.epithet);
      for (const p of [w, b]) {
        assert.equal(p.type, t);
        assert.equal(p.epithet, I.up(p.epithet, lang));
        assert.equal(p.title, I.up(p.title, lang));
        assert.ok(p.motto.length > 0 && p.epithet.length <= 18);
      }
    }
  }
  assert.equal(persona('n', 'b', 'tr').epithet, 'KARA SÜVARİ');
  assert.equal(persona('n', 'b').epithet, 'THE DARK RIDER');
  assert.equal(persona('n', 'w').title, 'THE TRICKSTER');
  assert.equal(persona('q', 'w', 'tr').epithet, 'FİLDİŞİ KRALİÇE');
});

// ---------------------------------------------------------------------------
// Story cards
// ---------------------------------------------------------------------------

function assertCard(card: StoryCard, label: string): void {
  const { lang } = card;
  assert.ok(card.title.length > 0, `${label}: empty title`);
  assert.ok(card.title.length <= 30, `${label}: title too long: ${card.title}`);
  assert.equal(card.title, I.up(card.title, lang), `${label}: title casing`);
  for (const s of [card.title, card.line ?? '', card.sub ?? '', card.chapter ?? '']) assert.ok(!/[{}]/.test(s), `${label}: placeholder left in "${s}"`);
  if (card.line !== undefined) {
    assert.ok(card.line.length > 0 && card.line.length <= 40, `${label}: line length: ${card.line}`);
    assert.equal(card.line, I.up(card.line, lang), `${label}: line casing`);
  }
  if (card.sub !== undefined) assert.ok(card.sub.length > 0 && card.sub.length <= 80, `${label}: sub length`);
}

test('tellStory: every event kind x piece type x color x language stays within limits', () => {
  const rng = seeded(7);
  let n = 0;
  for (const mode of ['en', 'tr'] as const) {
    resetStoryMemory();
    for (const kind of STORY_EVENT_KINDS) {
      for (const type of TYPES) {
        for (const color of COLORS) {
          const actor = bio({ type, color, id: `${color}:g1` });
          for (const victim of [undefined, deadBio({ color: color === 'w' ? 'b' : 'w', type: 'q' })]) {
            for (const chapter of [undefined, 3]) {
              const ev: StoryEvent = { kind, actor, victim, ply: 42, chapter, mateIn: kind === 'mate' ? 3 : undefined, streak: 4 };
              const card = tellStory(ev, mode, rng);
              const label = `${mode} ${kind} ${color}${type} v=${!!victim} ch=${chapter}`;
              assertCard(card, label);
              assert.equal(card.lang, mode);
              assert.equal(card.persona.type, kind === 'death' && victim ? victim.type : type, label);
              if (chapter) assert.equal(card.chapter, mode === 'en' ? 'CHAPTER III' : 'BÖLÜM III');
              else assert.equal(card.chapter, undefined);
              n++;
            }
          }
        }
      }
    }
  }
  assert.equal(n, STORY_EVENT_KINDS.length * 6 * 2 * 2 * 2 * 2);
});

test('every template fits its limit and resolves with realistic biographies', () => {
  const failures: string[] = [];
  for (const lang of ['en', 'tr'] as const) {
    for (const type of TYPES) {
      for (const color of COLORS) {
        const s = bio({ type, color, moves: 117, distance: 148, checks: 12, waited: 44, bornPly: 151, promotedFrom: 'p', captures: ['q', 'r', 'n'] });
        const o = deadBio({ moves: 103, captures: ['q', 'r'] });
        const ctx: StoryContext = { ev: { kind: 'capture', actor: s, victim: o, ply: 199, mateIn: 12, streak: 11 }, s, o, p: persona(type, color, lang), lang };
        const check = (tpls: readonly string[], max: number, where: string): void => {
          for (const tpl of tpls) {
            const r = I.fill(tpl, ctx);
            // Templates with a condition prefix ([q], [k2]...) may legitimately not apply here.
            if (r === null) {
              if (!tpl.startsWith('[')) failures.push(`${lang} ${where}: unresolved: ${tpl}`);
            }
            else if (I.up(r, lang).length > max) failures.push(`${lang} ${where} ${color}${type}: ${I.up(r, lang)}`);
          }
        };
        for (const [k, b] of Object.entries(TITLES)) check(b[lang], 30, k);
        for (const [k, b] of Object.entries(TYPE_TITLES[type])) check(b[lang], 30, `${type}.${k}`);
        for (const [k, b] of Object.entries(CHAPTERS)) check(b[lang], 30, `chapter.${k}`);
        for (const [k, b] of Object.entries(LINES)) check(b[lang], 40, `line.${k}`);
        check(SAC_LINES[type][lang], 40, `sac.${type}`);
        for (const [k, b] of Object.entries(SUBS)) check(b[lang], 80, `sub.${k}`);
      }
    }
  }
  assert.deepEqual([...new Set(failures)], []);
});

test('bank volume, uniqueness and no low-effort meme words', () => {
  const stats = storyStats();
  console.log(`  bank: ${JSON.stringify(stats)}`);
  assert.ok(stats.total.en >= 1000, 'English bank over 1,000 templates');
  assert.ok(stats.chapters.en >= 40 && stats.lines.en >= 60);
  for (const k of STORY_EVENT_KINDS) assert.ok(TITLES[k].en.length >= 10, `${k}: at least 10 titles`);
  const banned = /\b(bruh|lol|oof|lmao|rofl)\b/i;
  const all: Bi[] = [...Object.values(TITLES), ...Object.values(CHAPTERS), ...Object.values(LINES), ...Object.values(SAC_LINES), ...Object.values(SUBS)];
  for (const g of Object.values(TYPE_TITLES)) all.push(...Object.values(g));
  for (const b of all) for (const s of [...b.en, ...b.tr]) assert.ok(!banned.test(s), `banned word in "${s}"`);
  // No duplicate titles anywhere in the title banks (each one counts toward variety).
  for (const lang of ['en', 'tr'] as const) {
    const seen = new Set<string>();
    const titleBanks: Bi[] = [...Object.values(TITLES)];
    for (const g of Object.values(TYPE_TITLES)) titleBanks.push(...Object.values(g));
    for (const b of titleBanks) {
      for (const s of b[lang]) {
        assert.ok(!seen.has(s), `duplicate ${lang} title "${s}"`);
        seen.add(s);
      }
    }
  }
});

test('generic moments only use fact-free text, in the voice of the piece', () => {
  // A fresh piece making its first move: no kills, no wait, not promoted, nothing captured.
  const factWords = /\b(LAST|REVENGE|AVENGE|BORN|REBORN|VICTIMS?|KILLS?|FIRST BLOOD|CROWNED|PROMOT\w*|IS BORN|SACRIFIC\w*)\b/;
  for (const type of TYPES) {
    for (const color of COLORS) {
      const s = bio({ type, color, origin: 'e2', square: 'e4', moves: 1, captures: [], checks: 0, distance: 2, waited: 0 });
      const ctx: StoryContext = { ev: { kind: 'big-move', actor: s, ply: 1 }, s, p: persona(type, color), lang: 'en' };
      const texts = [...I.titleTemplates('big-move', type, 'en'), ...I.chapterTemplates('big-move', type, 'en')]
        .map((t) => I.fill(t, ctx))
        .filter((x): x is string => x !== null)
        .map((x) => I.up(x, 'en'));
      for (const x of texts) assert.ok(!factWords.test(x), `big-move ${color}${type}: "${x}"`);
      assert.deepEqual(I.lineTags(ctx).map(([tag]) => tag), ['origin']);
      // A veteran's quiet move talks about its record, never about "this kill".
      const vet = { ...ctx, s: bio({ type, color, captures: ['n'] }) };
      assert.ok(!I.lineTags(vet).some(([tag]) => tag === 'killnow'));
      // Piece-specific titles are in the pool and favored.
      assert.ok(I.titleTemplates('big-move', type, 'en').some((t) => TYPE_TITLES[type].hero.en.includes(t)));
    }
  }
  // Sampling the opening of a game, the knight's big moves read like a knight's.
  resetStoryMemory();
  const rng = seeded(21);
  let knightish = 0;
  for (let i = 0; i < 40; i++) {
    const card = tellStory({ kind: 'big-move', actor: bio({ type: 'n', moves: 1, captures: [], waited: 0 }), ply: 3 }, 'en', rng);
    if (/KNIGHT|RIDER|HORSE|JUMP|SADDLE|TRICKSTER|CHAOS|HERO|WILD CARD|CATCH/.test(card.title)) knightish++;
    assert.ok(!factWords.test(card.title) && !factWords.test(card.sub ?? ''), card.title);
  }
  assert.ok(knightish >= 12, `only ${knightish}/40 knight-flavored titles`);
  // Fact-gated templates only render when the fact holds.
  const pawn = bio({ type: 'p', captures: ['p'] });
  const pctx: StoryContext = { ev: { kind: 'capture', actor: pawn, ply: 9 }, s: pawn, p: persona('p', 'w'), lang: 'en' };
  assert.equal(I.fill('[k2]one more for the pile', pctx), null);
  assert.equal(I.fill('[k2]one more for the pile', { ...pctx, s: bio({ type: 'p', captures: ['p', 'n'] }) }), 'one more for the pile');
  assert.equal(I.fill('[q]welcome, your majesty', pctx), null);
  assert.equal(I.fill('[m1]{from}', { ...pctx, s: bio({ moves: 1 }) }), 'g1');
});

test('English title pools: at least 25 per piece type for the big generic events', () => {
  const s = bio();
  for (const kind of ['capture', 'fork', 'check', 'sacrifice', 'death', 'awaken'] as const) {
    for (const type of TYPES) {
      const ctx: StoryContext = { ev: { kind, actor: s, ply: 20 }, s: bio({ type }), p: persona(type, 'w'), lang: 'en' };
      const set = new Set(I.titleTemplates(kind, type, 'en').map((t) => I.fill(t, ctx)).filter((x) => x !== null));
      assert.ok(set.size >= 25, `${kind}/${type}: ${set.size}`);
    }
  }
});

test('no title repeats over 30 consecutive cards of the same event', () => {
  for (const mode of ['en', 'tr'] as const) {
    for (const kind of STORY_EVENT_KINDS) {
      for (const type of TYPES) {
        for (const victim of [undefined, deadBio()]) {
          resetStoryMemory();
          const rng = seeded(kind.length * 31 + type.charCodeAt(0));
          const titles = new Set<string>();
          for (let i = 0; i < 30; i++) titles.add(tellStory({ kind, actor: bio({ type }), victim, ply: 30 + i }, mode, rng).title);
          assert.equal(titles.size, 30, `${mode} ${kind} ${type} v=${!!victim}`);
        }
      }
    }
  }
});

test('a whole game of mixed events never repeats a title within 30 cards', () => {
  for (const mode of ['en', 'tr', 'mix'] as const) {
    resetStoryMemory();
    const rng = seeded(99);
    const titles: string[] = [];
    for (let i = 0; i < 400; i++) {
      const kind = STORY_EVENT_KINDS[Math.floor(rng() * STORY_EVENT_KINDS.length)];
      const type = TYPES[Math.floor(rng() * 6)];
      const ev: StoryEvent = { kind, actor: bio({ type }), victim: rng() < 0.5 ? deadBio() : undefined, ply: i + 1, chapter: rng() < 0.2 ? i : undefined };
      titles.push(tellStory(ev, mode, rng).title);
    }
    for (let i = 0; i < titles.length; i++) {
      const window = titles.slice(Math.max(0, i - 29), i);
      assert.ok(!window.includes(titles[i]), `${mode}: "${titles[i]}" repeated within 30 cards`);
    }
  }
});

test('mix mode picks the language per card, about half and half', () => {
  resetStoryMemory();
  const rng = seeded(3);
  let tr = 0;
  const total = 1000;
  for (let i = 0; i < total; i++) {
    const card = tellStory({ kind: 'capture', actor: bio(), victim: deadBio(), ply: i }, 'mix', rng);
    if (card.lang === 'tr') {
      tr++;
      assert.equal(card.persona.epithet, 'AK SÜVARİ');
    } else assert.equal(card.persona.epithet, 'THE WHITE RIDER');
  }
  assert.ok(tr > total * 0.4 && tr < total * 0.6, `tr share ${tr / total}`);
});

test('chapter cards and bio-aware lines', () => {
  resetStoryMemory();
  const rng = seeded(11);
  const killer = bio({ type: 'n', origin: 'g1', moves: 7, captures: ['p', 'n', 'b'] });
  const revenge = tellStory({ kind: 'revenge', actor: killer, victim: deadBio(), ply: 44, chapter: 3 }, 'en', rng);
  assert.equal(revenge.chapter, 'CHAPTER III');
  assert.equal(tellStory({ kind: 'capture', actor: killer, ply: 3, chapter: 14 }, 'tr', rng).chapter, 'BÖLÜM XIV');
  assert.deepEqual([roman(1), roman(4), roman(9), roman(14), roman(40), roman(1999)], ['I', 'IV', 'IX', 'XIV', 'XL', 'MCMXCIX']);

  // The brief's own examples.
  const ctx = (lang: 'en' | 'tr'): StoryContext => ({ ev: { kind: 'capture', actor: killer, ply: 30 }, s: killer, p: persona('n', 'w', lang), lang });
  assert.equal(I.up(I.fill(LINES.killer.tr[0], ctx('tr'))!, 'tr'), "G1'DEN GELDİ. 7 HAMLE. 3 KURBAN.");
  assert.equal(I.up(I.fill(LINES.killer.en[0], ctx('en'))!, 'en'), 'FROM G1. 7 MOVES. 3 VICTIMS.');
  assert.equal(I.up(I.fill('{a:gen} intikamı', ctx('tr'))!, 'tr'), 'ATIN İNTİKAMI');
  assert.equal(I.up(I.fill("the {a}'s revenge", ctx('en'))!, 'en'), "THE KNIGHT'S REVENGE");
  assert.equal(I.fill('{#kills}', { ...ctx('en'), s: bio({ captures: ['q'] }) }), '1 victim');

  // An awakening after a long wait talks about the wait.
  resetStoryMemory();
  const sleeper = bio({ type: 'r', origin: 'a1', moves: 1, waited: 14, captures: [] });
  const lines = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const card = tellStory({ kind: 'awaken', actor: sleeper, ply: 29 }, 'en', rng);
    if (card.line) lines.add(card.line);
  }
  assert.ok([...lines].some((l) => /14|MOVE 15|FIRST|SILENT|NEVER/.test(l)), [...lines].join(' | '));

  // A death card is about the fallen piece.
  const fallen = deadBio({ type: 'q', origin: 'd8', moves: 0, captures: [] });
  const elegy = tellStory({ kind: 'death', actor: killer, victim: fallen, ply: 41 }, 'en', rng);
  assert.equal(elegy.persona.type, 'q');
  assert.equal(elegy.persona.color, 'b');

  // A piece that died on its own origin square never reads "F1 TO F1".
  const homebody = deadBio({ origin: 'f1', capturedOn: 'f1', moves: 2 });
  assert.equal(I.fill('{from} to {sq}. the end.', { ev: { kind: 'death', actor: homebody, ply: 26 }, s: homebody, p: persona('n', 'b'), lang: 'en' }), null);

  // Every piece type gets sacrifice lines of its own.
  for (const t of TYPES) assert.ok(I.lineTemplates('offering', t, 'en').length >= 8);
});

// ---------------------------------------------------------------------------
// Turkish suffixes
// ---------------------------------------------------------------------------

/** Expected suffix after each rank digit: 1 bir, 2 iki, 3 üç, 4 dört, 5 beş, 6 altı, 7 yedi, 8 sekiz. */
const TR_EXPECTED: Record<string, Record<Exclude<TrCase, 'poss'>, string>> = {
  '1': { abl: 'den', loc: 'de', dat: 'e', acc: 'i', gen: 'in', ins: 'le' },
  '2': { abl: 'den', loc: 'de', dat: 'ye', acc: 'yi', gen: 'nin', ins: 'yle' },
  '3': { abl: 'ten', loc: 'te', dat: 'e', acc: 'ü', gen: 'ün', ins: 'le' },
  '4': { abl: 'ten', loc: 'te', dat: 'e', acc: 'ü', gen: 'ün', ins: 'le' },
  '5': { abl: 'ten', loc: 'te', dat: 'e', acc: 'i', gen: 'in', ins: 'le' },
  '6': { abl: 'dan', loc: 'da', dat: 'ya', acc: 'yı', gen: 'nın', ins: 'yla' },
  '7': { abl: 'den', loc: 'de', dat: 'ye', acc: 'yi', gen: 'nin', ins: 'yle' },
  '8': { abl: 'den', loc: 'de', dat: 'e', acc: 'i', gen: 'in', ins: 'le' },
};

test('Turkish square suffixes for all 64 squares', () => {
  for (const sq of ALL_SQUARES) {
    for (const [c, suffix] of Object.entries(TR_EXPECTED[sq[1]])) {
      assert.equal(trSquare(sq, c as TrCase), `${sq}'${suffix}`);
    }
  }
  assert.equal(I.up(trSquare('g1', 'abl'), 'tr'), "G1'DEN");
  assert.equal(I.up(trSquare('e4', 'abl'), 'tr'), "E4'TEN");
  assert.equal(I.up(trSquare('h8', 'dat'), 'tr'), "H8'E");
  assert.equal(I.up(trSquare('c6', 'acc'), 'tr'), "C6'YI");
  assert.equal(I.up(trSquare('a1', 'acc'), 'tr'), "A1'İ");
});

test('Turkish piece-name cases', () => {
  const expected: Record<string, string[]> = {
    // gen, acc, dat, abl, loc, ins, poss
    at: ['atın', 'atı', 'ata', 'attan', 'atta', 'atla', 'atı'],
    fil: ['filin', 'fili', 'file', 'filden', 'filde', 'fille', 'fili'],
    kale: ['kalenin', 'kaleyi', 'kaleye', 'kaleden', 'kalede', 'kaleyle', 'kalesi'],
    vezir: ['vezirin', 'veziri', 'vezire', 'vezirden', 'vezirde', 'vezirle', 'veziri'],
    piyon: ['piyonun', 'piyonu', 'piyona', 'piyondan', 'piyonda', 'piyonla', 'piyonu'],
    kral: ['kralın', 'kralı', 'krala', 'kraldan', 'kralda', 'kralla', 'kralı'],
  };
  const cases: TrCase[] = ['gen', 'acc', 'dat', 'abl', 'loc', 'ins', 'poss'];
  for (const [word, forms] of Object.entries(expected)) {
    assert.deepEqual(cases.map((c) => trNoun(word, c)), forms, word);
  }
});

test('Turkish templates put the right suffix after every square they use', () => {
  const tpls: string[] = [];
  const banks: Bi[] = [...Object.values(TITLES), ...Object.values(CHAPTERS), ...Object.values(LINES), ...Object.values(SAC_LINES)];
  for (const b of banks) tpls.push(...b.tr);
  const squareRe = /\{(from|sq|vfrom|vsq)(?::([a-z]+))?\}/g;
  let checked = 0;
  for (const tpl of tpls) {
    const uses = [...tpl.matchAll(squareRe)];
    if (!uses.length) continue;
    for (const [, , c] of uses) if (c) assert.ok((TR_CASES as readonly string[]).includes(c) && c !== 'poss', `case ${c} in ${tpl}`);
    for (const sq of ALL_SQUARES) {
      // Origins on `sq`, current/death squares on the mirrored file (different rank digits test both).
      const there = FILES[7 - FILES.indexOf(sq[0])] + String(9 - Number(sq[1]));
      const s = bio({ origin: sq, square: there, bornPly: 51, promotedFrom: 'p' });
      const o = deadBio({ origin: sq, capturedOn: there });
      const ctx: StoryContext = { ev: { kind: 'capture', actor: s, victim: o, ply: 40, mateIn: 2, streak: 3 }, s, o, p: persona('n', 'w', 'tr'), lang: 'tr' };
      const out = I.fill(tpl, ctx);
      assert.ok(out !== null, tpl);
      const upper = I.up(out, 'tr');
      for (const [, key, c] of uses) {
        const at = key === 'from' || key === 'vfrom' ? sq : there;
        const want = c ? `${at}'${TR_EXPECTED[at[1]][c as Exclude<TrCase, 'poss'>]}` : at;
        assert.ok(upper.includes(I.up(want, 'tr')), `${tpl} with ${at}: ${upper}`);
      }
      checked++;
    }
  }
  assert.ok(checked >= 64 * 10, `checked ${checked} renderings`);
});
