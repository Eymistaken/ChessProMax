/**
 * Seasonal themes. The only one so far is the New Year / Christmas theme: it
 * switches itself on at the start of December and off again in the first
 * week of January (local time), and nothing of it shows outside that window.
 *
 * While it is on: snow falls over the board and over the cinematics, the
 * board holds a little snow that moving pieces plow away, the frame is hung
 * with lights, the interface turns wintry, a few New Year set pieces join
 * the edit library and the holiday piece set is picked automatically. When
 * the season ends, the piece set the player used before goes back on.
 */

export type SeasonId = 'xmas';

/** First day of the season: 1 December (month index 11). */
export const XMAS_FROM = { month: 11, day: 1 } as const;
/** First day after the season: 7 January (month index 0). */
export const XMAS_UNTIL = { month: 0, day: 7 } as const;

/** Is `d` (local time) inside the New Year season? */
export function inXmasWindow(d: Date): boolean {
  const m = d.getMonth();
  const day = d.getDate();
  if (m === XMAS_FROM.month) return day >= XMAS_FROM.day;
  if (m === XMAS_UNTIL.month) return day < XMAS_UNTIL.day;
  return false;
}

/**
 * Stable name of one season, so a switch made in December 2026 is still
 * recognized on 3 January 2027 (the year of its December).
 */
export function seasonKey(d: Date): string {
  return String(d.getMonth() === XMAS_FROM.month ? d.getFullYear() : d.getFullYear() - 1);
}

/**
 * Test override: `?season=xmas` forces the theme on, `?season=off` off
 * (also kept in sessionStorage so a reload keeps it). Debug builds and the
 * capture harness only need it; players never see it.
 */
function override(): SeasonId | 'off' | null {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search).get('season');
    if (q === 'xmas' || q === 'off') {
      sessionStorage.setItem('cpm-season', q);
      return q;
    }
    const s = sessionStorage.getItem('cpm-season');
    if (s === 'xmas' || s === 'off') return s;
  } catch {
    /* storage may be unavailable */
  }
  return null;
}

/** The season the calendar says it is (the player's on/off choice aside). */
export function calendarSeason(now = new Date()): SeasonId | null {
  const o = override();
  if (o === 'off') return null;
  if (o) return o;
  return inXmasWindow(now) ? 'xmas' : null;
}

type Listener = (season: SeasonId | null) => void;

/**
 * The season in effect. `enabled` is the player's choice (Settings: the
 * holiday theme can be turned off while it runs); the app calls `refresh`
 * at launch, on the title screen and every few minutes.
 */
class SeasonState {
  current: SeasonId | null = null;
  /** The game on the board does not celebrate (Evil Gotham): the theme steps aside for it. */
  muted = false;
  private listeners = new Set<Listener>();

  /** Recomputes the season; returns true when it changed. */
  refresh(enabled: boolean, now = new Date()): boolean {
    const next = enabled ? calendarSeason(now) : null;
    if (next === this.current) return false;
    this.current = next;
    document.documentElement.classList.toggle('xmas', next === 'xmas');
    for (const l of this.listeners) l(next);
    return true;
  }

  get xmas(): boolean {
    return this.current === 'xmas';
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const season = new SeasonState();

/** The piece set picked automatically while the New Year season runs. */
export const XMAS_PIECE_SET = 'xmas';

/** The piece set to show: the player's, or in a game that does not celebrate the one from before the holidays. */
export function shownPieceSet(s: { pieceSet: string; holidayPieces: { prev: string } | null }): string {
  if (!season.muted || s.pieceSet !== XMAS_PIECE_SET) return s.pieceSet;
  const prev = s.holidayPieces?.prev;
  return prev && prev !== XMAS_PIECE_SET ? prev : 'cburnett';
}
