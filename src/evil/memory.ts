/**
 * What Evil Gotham remembers between games: how often he has said each of his
 * lines, which conversations he has had and how he has scared the player, so
 * that they get the ones they do not know yet. Nothing of it leaves the device.
 */

const KEY = 'cpm-evil-memory';

export interface EvilMemory {
  v: 1;
  /** Games against him. */
  games: number;
  /** Per line: how often each of its versions was used, and the last one ("tr:poor" -> [2, 1, 1], 0). */
  lines: Record<string, { n: number[]; last: number }>;
  /** Conversations, the longest ago first. */
  talks: string[];
  /** Loud scares, the longest ago first. */
  scares: string[];
}

export const freshMemory = (): EvilMemory => ({ v: 1, games: 0, lines: {}, talks: [], scares: [] });

const store = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Reads what was saved; anything odd is dropped. */
export function parseMemory(raw: string | null): EvilMemory {
  const m = freshMemory();
  try {
    const s = JSON.parse(raw ?? '') as Partial<EvilMemory> | null;
    if (!s || s.v !== 1) return m;
    if (Number.isInteger(s.games) && s.games! > 0) m.games = s.games!;
    for (const [k, x] of Object.entries(s.lines ?? {})) {
      if (Array.isArray(x?.n) && x.n.every((c) => Number.isInteger(c) && c >= 0) && Number.isInteger(x.last)) m.lines[k] = { n: [...x.n], last: x.last };
    }
    if (Array.isArray(s.talks)) m.talks = s.talks.filter((t) => typeof t === 'string');
    if (Array.isArray(s.scares)) m.scares = s.scares.filter((t) => typeof t === 'string');
  } catch {
    /* nothing saved yet */
  }
  return m;
}

let mem: EvilMemory | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function memory(): EvilMemory {
  return (mem ??= parseMemory(store()?.getItem(KEY) ?? null));
}

/** Written a moment later, and once for everything that happens until then. */
function save(): void {
  if (!store() || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    try {
      store()?.setItem(KEY, JSON.stringify(memory()));
    } catch {
      /* storage is full or blocked: he forgets */
    }
  }, 400);
}

/**
 * Which of `count` versions of a line comes next: one of those used least, and
 * never the one used last. `rng` breaks the ties.
 */
export function nextVersion(id: string, count: number, rng: () => number): number {
  const lines = memory().lines;
  const was = lines[id];
  const n = Array.from({ length: count }, (_, i) => was?.n[i] ?? 0);
  const open = n.map((_, i) => i).filter((i) => count === 1 || i !== was?.last);
  const least = Math.min(...open.map((i) => n[i]));
  const pool = open.filter((i) => n[i] === least);
  const i = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  n[i]++;
  // Only the differences matter.
  const floor = Math.min(...n);
  lines[id] = { n: n.map((c) => c - floor), last: i };
  save();
  return i;
}

/** The conversation is now the one heard last. */
export function heardTalk(id: string): void {
  const m = memory();
  m.talks = [...m.talks.filter((t) => t !== id), id];
  save();
}

/** The scare is now the one seen last. */
export function sawScare(kind: string): void {
  const m = memory();
  m.scares = [...m.scares.filter((k) => k !== kind), kind];
  save();
}

/** Counts a new game; returns its number. */
export function newGame(): number {
  memory().games++;
  save();
  return memory().games;
}

/** For tests. */
export function resetMemory(m: EvilMemory = freshMemory()): void {
  mem = m;
}
