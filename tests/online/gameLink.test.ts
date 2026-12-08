/**
 * gameLink.ts helpers. gameLink.ts (and lichess.ts, which it imports) cannot
 * be loaded by Node's built-in TypeScript support as they are: both use
 * constructor parameter properties (not supported in strip-only mode), and
 * lichess.ts reads `import.meta.env.DEV` at load, which Vite provides but
 * Node does not. A module hook in this file (its own test process) transforms
 * those sources and gives them an `import.meta.env` before they load.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { resultOf } from '../../src/online/mapping.ts';

const { registerHooks, stripTypeScriptTypes } = nodeModule;
const canLoad = typeof registerHooks === 'function' && typeof stripTypeScriptTypes === 'function';
const skip = canLoad ? false : 'needs Node >= 22.15 (module.registerHooks, module.stripTypeScriptTypes)';

if (registerHooks && stripTypeScriptTypes) {
  const srcDir = new URL('../../src/', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      if (!url.startsWith(srcDir) || !url.endsWith('.ts')) return nextLoad(url, context);
      const ts = readFileSync(new URL(url), 'utf8');
      const js = stripTypeScriptTypes(ts, { mode: 'transform', sourceUrl: url });
      // Same line, so stack traces keep their line numbers.
      const env = ts.includes('import.meta.env') ? 'import.meta.env ??= { DEV: false, PROD: true, MODE: "test", BASE_URL: "./" };' : '';
      return { format: 'module', source: env + js, shortCircuit: true };
    },
  });
}

type GameLinkModule = typeof import('../../src/online/gameLink.ts');
const gl: GameLinkModule | null = canLoad ? await import('../../src/online/gameLink.ts') : null;
const mod = (): GameLinkModule => {
  assert.ok(gl, 'gameLink.ts loaded');
  return gl;
};

test('gameLink.ts loads under Node with the hook (and lichess.ts points at lichess.org)', { skip }, async () => {
  assert.equal(typeof mod().normalizeUci, 'function');
  const l = await import('../../src/online/lichess.ts');
  assert.equal(l.LICHESS, 'https://lichess.org');
});

test('normalizeUci turns king-takes-rook castling into the king destination', { skip }, () => {
  const { normalizeUci } = mod();
  const home = { w: 'e1', b: 'e8' };
  assert.equal(normalizeUci('e1h1', home), 'e1g1');
  assert.equal(normalizeUci('e1a1', home), 'e1c1');
  assert.equal(normalizeUci('e8h8', home), 'e8g8');
  assert.equal(normalizeUci('e8a8', home), 'e8c8');
});

test('normalizeUci leaves everything else alone', { skip }, () => {
  const { normalizeUci } = mod();
  const home = { w: 'e1', b: 'e8' };
  for (const m of ['e1g1', 'e1c1', 'e8g8', 'e8c8', 'e2e4', 'e1f1', 'e1e2', 'g1f3', 'a1h1', 'h1a1', 'e7e8q', 'a2a1n']) {
    assert.equal(normalizeUci(m, home), m);
  }
  // The king is not on its home square (or unknown): not castling.
  assert.equal(normalizeUci('e1h1', { w: 'f1', b: 'e8' }), 'e1h1');
  assert.equal(normalizeUci('e1a1', { w: null, b: 'e8' }), 'e1a1');
  assert.equal(normalizeUci('e8h8', { w: 'e1', b: 'd8' }), 'e8h8');
  assert.equal(normalizeUci('e8a8', { w: 'e1', b: null }), 'e8a8');
  // Each side only looks at its own king.
  assert.equal(normalizeUci('e8h8', { w: 'e1', b: 'e8' }), 'e8g8');
  assert.equal(normalizeUci('e1h1', { w: null, b: 'e8' }), 'e1h1');
});

test('movesOf splits the move string of a game state', { skip }, () => {
  const { movesOf } = mod();
  assert.deepEqual(movesOf(''), []);
  assert.deepEqual(movesOf('   '), []);
  assert.deepEqual(movesOf('e2e4'), ['e2e4']);
  assert.deepEqual(movesOf('e2e4 e7e5 g1f3'), ['e2e4', 'e7e5', 'g1f3']);
  assert.deepEqual(movesOf('  e2e4   e7e5\ne1h1 '), ['e2e4', 'e7e5', 'e1h1']);
});

test('isFinished knows every Lichess end status', { skip }, () => {
  const { isFinished } = mod();
  const finished = ['aborted', 'mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat', 'noStart', 'unknownFinish', 'variantEnd', 'insufficientMaterialClaim'];
  for (const s of finished) assert.ok(isFinished(s), s);
  for (const s of ['created', 'started', '', 'Mate', 'somethingNew']) assert.ok(!isFinished(s), s);
  // Agrees with the result mapping: a finished game always has a result, a running one never.
  for (const s of [...finished, 'created', 'started']) assert.equal(isFinished(s), resultOf(s, undefined) !== null, s);
});
