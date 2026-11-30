import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { setOpeningBook, lookupOpening, loadOpenings, openingFamily } from '../../src/analysis/openings.ts';

const bookUrl = new URL('../../public/assets/data/openings.json', import.meta.url);
const data = JSON.parse(readFileSync(bookUrl, 'utf8')) as Record<string, { eco: string; name: string }>;

// Runs before any test installs the book (tests in a file run in order).
test('loadOpenings fetches lazily through the given fetch and never rejects', async () => {
  const failing = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  assert.equal(await loadOpenings('./nowhere.json', failing), false);
  assert.equal(lookupOpening('rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'), null);
  let url = '';
  const okFetch = (async (u: string) => {
    url = u;
    return { ok: true, status: 200, json: async () => data };
  }) as unknown as typeof fetch;
  assert.equal(await loadOpenings('./assets/data/openings.json', okFetch), true);
  assert.equal(url, './assets/data/openings.json');
});

test('openings.json is keyed by EPD and has the lichess dataset', () => {
  const keys = Object.keys(data);
  assert.ok(keys.length > 3000, `${keys.length} positions`);
  for (const k of keys.slice(0, 50)) assert.equal(k.split(' ').length, 4);
});

test('lookup after 1.e4 c5 is the Sicilian Defense (B20)', () => {
  setOpeningBook(data);
  const c = new Chess();
  c.move('e4');
  assert.equal(lookupOpening(c.fen())?.name, "King's Pawn Game");
  c.move('c5');
  assert.deepEqual(lookupOpening(c.fen()), { eco: 'B20', name: 'Sicilian Defense' });
  assert.equal(lookupOpening(new Chess().fen()), null, 'the initial position is not an opening');
  // Transposition-independent and move-counter-independent.
  const fenOtherCounters = c.fen().replace(/ \d+ \d+$/, ' 7 30');
  assert.equal(lookupOpening(fenOtherCounters)?.name, 'Sicilian Defense');
  assert.equal(openingFamily('Sicilian Defense: Najdorf Variation'), 'Sicilian Defense');
});

