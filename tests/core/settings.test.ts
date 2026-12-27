import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, settings } from '../../src/core/settings.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
});

test('a new player starts in English with high graphics', async () => {
  const s = defaultSettings();
  assert.deepEqual([s.lang, s.captionLang, s.quality], ['en', 'en', 'high']);
  await settings.load();
  assert.deepEqual([settings.get().lang, settings.get().captionLang, settings.get().quality], ['en', 'en', 'high']);
});

test('a player from before keeps the language and the graphics they had', async () => {
  store.set('chesspromax:settings', JSON.stringify({ ...defaultSettings(), lang: 'tr', captionLang: 'mix', quality: 'auto' }));
  await settings.load();
  assert.deepEqual([settings.get().lang, settings.get().captionLang, settings.get().quality], ['tr', 'mix', 'auto']);
});
