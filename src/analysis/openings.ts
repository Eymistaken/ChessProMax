/**
 * Opening names from the lichess chess-openings dataset (CC0), converted by
 * scripts/analysis/build-openings.ts into public/assets/data/openings.json:
 * `{ "<epd>": { "eco": "B20", "name": "Sicilian Defense" }, ... }` where the
 * key is epdKey(fen) (first four FEN fields, normalized en passant).
 *
 * The book is fetched lazily; lookupOpening() is synchronous and returns null
 * until the book has loaded (or if it failed to load).
 */

import { epdKey } from './board.ts';

export interface OpeningInfo {
  eco: string;
  name: string;
}

export type OpeningBookData = Record<string, OpeningInfo>;

let book: Map<string, OpeningInfo> | null = null;
let loading: Promise<boolean> | null = null;

export function openingsUrl(): string {
  let base = './';
  try {
    base = import.meta.env?.BASE_URL ?? './';
  } catch {
    base = './';
  }
  return `${base}assets/data/openings.json`;
}

/** Install book data directly (tests, or callers that load it themselves). */
export function setOpeningBook(data: OpeningBookData): void {
  const m = new Map<string, OpeningInfo>();
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v.name === 'string') m.set(epdKey(k), { eco: String(v.eco ?? ''), name: v.name });
  }
  book = m;
}

/**
 * Load the book once (subsequent calls share the same promise). Resolves to
 * true when loaded, false when it could not be fetched; never rejects.
 */
export function loadOpenings(url: string = openingsUrl(), fetchImpl?: typeof fetch): Promise<boolean> {
  if (book) return Promise.resolve(true);
  if (loading) return loading;
  const f = fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!f) return Promise.resolve(false);
  loading = (async () => {
    try {
      const res = await f(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setOpeningBook((await res.json()) as OpeningBookData);
      return true;
    } catch (err) {
      console.warn('[analysis] opening book unavailable:', err);
      loading = null; // allow a retry later
      return false;
    }
  })();
  return loading;
}

export function openingsLoaded(): boolean {
  return book !== null;
}

/** Opening for a position (any FEN or EPD), or null if unknown or not loaded yet. */
export function lookupOpening(fen: string): OpeningInfo | null {
  if (!book) return null;
  return book.get(epdKey(fen)) ?? null;
}

/** "Sicilian Defense: Najdorf Variation" -> "Sicilian Defense". */
export function openingFamily(name: string): string {
  const i = name.indexOf(':');
  return (i >= 0 ? name.slice(0, i) : name).trim();
}
