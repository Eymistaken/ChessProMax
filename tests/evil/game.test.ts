import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../../src/core/game.ts';
import { planErase } from '../../src/evil/brain.ts';
import { allAnswers, allLines, speak } from '../../src/evil/lines.ts';
import { mateFor, sameAgain } from '../../src/evil/rules.ts';

function sampleGame(): Game {
  const g = new Game({ tc: null, opponent: { kind: 'ai', level: 8, color: 'b', persona: 'evil' } });
  for (const [from, to] of [['e2', 'e4'], ['e7', 'e5'], ['d1', 'h5']]) assert.ok(g.move({ from, to }));
  const plan = planErase(g.fen, 'b', ['h5'], 'ahead')!;
  const r = g.forceMove({ from: 'h5', to: 'h5', piece: plan.piece, san: plan.san, fenAfter: plan.fenAfter, gpt: { illegal: true, kind: 'laser' } });
  assert.ok(r && !r.result);
  return g;
}

test('the laser is his move: the queen is gone and it is the player again', () => {
  const g = sampleGame();
  assert.equal(g.turn, 'w');
  assert.equal(g.chess.get('h5'), undefined);
  assert.equal(g.plies.length, 4);
  assert.equal(g.plies[3].san, '✕Qh5');
  assert.ok(g.move({ from: 'g1', to: 'f3' }));
});

test('a saved game keeps the laser move and what he remembers', () => {
  const g = sampleGame();
  g.evilState = { v: 1, anger: 40 };
  const back = Game.restore(JSON.parse(JSON.stringify(g.serialize())));
  assert.equal(back.fen, g.fen);
  assert.deepEqual(back.evilState, { v: 1, anger: 40 });
  assert.equal(back.opponent.kind === 'ai' && back.opponent.persona, 'evil');
});

test('the way back through a laser move restores the piece', () => {
  const g = sampleGame();
  g.undo();
  assert.equal(g.chess.get('h5')?.type, 'q');
});

test('every line fills in, in both languages, and shouts are in capitals', () => {
  const vars = { name: 'Neiman', san: 'Nxc4', piece: 'n', opening: 'Ruy Lopez', sq: 'e4', n: 3 };
  for (const lang of ['tr', 'en'] as const) {
    for (const [key, delivery, tpls] of allLines(lang)) {
      for (let i = 0; i < tpls.length; i++) {
        const s = speak({ key, vars }, lang, () => (i + 0.5) / tpls.length);
        assert.ok(s.text.length > 0, `${lang}.${key}[${i}] is empty`);
        assert.ok(!/[{}]|undefined/.test(s.text), `${lang}.${key}[${i}]: ${s.text}`);
        assert.equal((s.text.match(/\*/g) ?? []).length % 2, 0, `${lang}.${key}[${i}]: ${s.text}`);
        if (delivery === 'shout') assert.equal(s.text, s.text.toLocaleUpperCase(lang === 'tr' ? 'tr-TR' : 'en-US'));
      }
    }
  }
  for (const [key, both] of allAnswers()) for (const s of both) assert.ok(s.trim(), key);
});

test('a player without a name is addressed without one', () => {
  for (const lang of ['tr', 'en'] as const) {
    for (const [key, , tpls] of allLines(lang)) {
      if (!tpls.some((x) => x.includes('{name}'))) continue;
      for (const vars of [{ name: '', piece: 'q' }, { piece: 'q' }] as Record<string, string>[]) {
        for (const r of [0, 0.5, 0.99]) {
          const s = speak({ key, vars }, lang, () => r).text;
          assert.ok(s && !/[{}]|undefined|,\s*[.?!~]|~\s*,/.test(s), `${lang}.${key}: ${s}`);
        }
      }
    }
  }
  const [, , mates] = allLines('tr').find(([k]) => k === 'endMate')!;
  const ends = mates.map(() => speak({ key: 'endMate' }, 'tr').text);
  assert.ok(ends.includes('Derslerini çalışmaya başla.') && ends.every((s) => !s.includes('Ayşe')));
  assert.ok(mates.map(() => speak({ key: 'endMate', vars: { name: 'Ayşe' } }, 'tr').text).some((s) => s.includes('Ayşe')));
});

test('the same sentence never comes twice in a row', () => {
  for (const [key, , tpls] of allLines('tr')) {
    if (tpls.length < 2) continue;
    const vars = { name: 'Neiman', san: 'Nxc4', piece: 'n', opening: 'Ruy Lopez', sq: 'e4', n: 3 };
    assert.notEqual(speak({ key, vars }, 'tr', () => 0.4).text, speak({ key, vars }, 'tr', () => 0.4).text, key);
  }
});

test('mates are read from his side, and a piece on its third trip is noticed', () => {
  assert.equal(mateFor({ mate: -3 }, 'b'), 3);
  assert.equal(mateFor({ mate: 3 }, 'b'), null);
  assert.equal(mateFor({ cp: 900 }, 'w'), null);
  const g = new Game({ tc: null, opponent: { kind: 'ai', level: 8, color: 'b', persona: 'evil' } });
  for (const [from, to] of [['g1', 'f3'], ['b8', 'c6'], ['f3', 'g5'], ['e7', 'e5']]) g.move({ from, to });
  assert.equal(sameAgain(g.plies), false);
  g.move({ from: 'g5', to: 'f3' });
  assert.equal(sameAgain(g.plies), true);
});

const ASSETS = new URL('../../public/assets/', import.meta.url);
const there = (file: string) => readFileSync(new URL(file, ASSETS), 'utf8').length > 0;

test('every face he makes has its picture', () => {
  const source = readFileSync(new URL('../../src/evil/lines.ts', import.meta.url), 'utf8');
  const faces = new Set([...source.matchAll(/L\('\w+', '(\w+)'/g)].map((m) => m[1]));
  assert.ok(faces.size >= 6);
  for (const f of [...faces, 'maw', 'maw2', 'throat', 'lunge', 'other', 'dark', 'glass', 'king', 'eye']) assert.ok(there(`evil/${f}.webp`), f);
});

test('no screen asks for a picture of his that is gone', () => {
  // By name only inside evil/ (checked against the files), through portrait() everywhere else.
  for (const f of ['ui/menu', 'ui/hud', 'ui/gameover', 'ui/settingsPanel', 'app', 'evil/panel', 'evil/scene', 'evil/mode']) {
    const source = readFileSync(new URL(`../../src/${f}.ts`, import.meta.url), 'utf8');
    for (const [, name] of source.matchAll(/(?:ART\}|assets\/evil\/)([\w-]+)\.webp/g)) assert.ok(there(`evil/${name}.webp`), `${f}.ts: ${name}.webp`);
    for (const [, name] of source.matchAll(/\bportrait\('(\w+)'\)/g)) assert.ok(there(`evil/${name}.webp`), `${f}.ts: ${name}`);
  }
});

test('his music and sounds are there, credited, and only his', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.json', ASSETS), 'utf8'));
  const his = m.music.filter((x: { world?: string }) => x.world === 'evil');
  for (const mood of ['calm', 'tense', 'intense', 'epic']) assert.ok(his.some((x: { mood: string }) => x.mood === mood), mood);
  assert.ok(m.music.every((x: { id: string; world?: string }) => x.id.startsWith('evil-') === (x.world === 'evil')));
  const used = new Set([...['scene', 'mode'].map((f) => readFileSync(new URL(`../../src/evil/${f}.ts`, import.meta.url), 'utf8')).join('').matchAll(/'(evil-(?!scene)\w+)'/g)].map((x) => x[1]));
  const credits = m.credits.map((c: { what: string }) => c.what).join('\n');
  const synthesized = ['evil-blast', 'evil-hit', 'evil-lights', 'evil-hum'];
  for (const cat of used) {
    assert.ok(m.sfx[cat]?.length, cat);
    for (const e of m.sfx[cat]) {
      assert.ok(there(e.file), e.file);
      if (!synthesized.includes(cat)) assert.ok(credits.includes(e.file.split('/').pop().replace('.ogg', '')), `no credit for ${e.file}`);
    }
  }
  for (const x of his) assert.ok(there(x.file) && credits.includes(x.file), x.file);
});
