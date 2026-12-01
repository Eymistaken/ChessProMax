/**
 * Keeps the edits fresh: remembers what played recently and steers every
 * random choice away from it.
 *
 * - The last `block` picks of a category are excluded outright while any
 *   alternative remains, so the same set piece, camera move or caption style
 *   never plays twice in a row.
 * - Older picks come back gradually: a pick made `age` choices ago keeps
 *   1 - exp(-age / tau) of its weight.
 * - Set pieces are also remembered across games (localStorage, best effort),
 *   so a new game does not open with the edit the last one ended on.
 */

type Weighted<T> = readonly (readonly [T, number])[];

interface Track {
  history: string[];
  block: number;
  tau: number;
}

const STORE_KEY = 'cpm-novelty-v1';
const PERSIST = new Set(['signature', 'shot', 'finale']);

class Novelty {
  private tracks = new Map<string, Track>();
  private loaded = false;

  private track(cat: string): Track {
    this.load();
    let t = this.tracks.get(cat);
    if (!t) {
      t = { history: [], block: 2, tau: 3 };
      this.tracks.set(cat, t);
    }
    return t;
  }

  /** Tune a category: how many recent picks are banned and how fast older ones recover. */
  configure(cat: string, block: number, tau: number): void {
    const t = this.track(cat);
    t.block = block;
    t.tau = tau;
  }

  /** Weight multiplier (0..1) for `id` in `cat`: 0 while banned, recovering with age. */
  factor(cat: string, id: string): number {
    const t = this.track(cat);
    const idx = t.history.lastIndexOf(id);
    if (idx < 0) return 1;
    const age = t.history.length - idx;
    if (age <= t.block) return 0;
    return 1 - Math.exp(-(age - t.block) / t.tau);
  }

  /** Record that `id` played. */
  note(cat: string, id: string): void {
    const t = this.track(cat);
    t.history.push(id);
    if (t.history.length > 64) t.history.splice(0, t.history.length - 64);
    if (PERSIST.has(cat)) this.save();
  }

  /** Weighted pick that avoids recent ids; records the result. */
  pick<T extends string>(cat: string, pool: Weighted<T>, rng: () => number = Math.random): T {
    if (pool.length === 0) throw new Error(`novelty.pick: empty pool for ${cat}`);
    let ws = pool.map(([id, w]) => Math.max(0, w) * this.factor(cat, id));
    let total = ws.reduce((a, b) => a + b, 0);
    if (total <= 1e-9) {
      // Everything is banned (tiny pool): fall back to the least recent.
      ws = pool.map(([id, w]) => {
        if (w <= 0) return 0;
        const t = this.track(cat);
        const idx = t.history.lastIndexOf(id);
        return w * (idx < 0 ? 1000 : t.history.length - idx);
      });
      total = ws.reduce((a, b) => a + b, 0);
      if (total <= 0) {
        const first = pool.find(([, w]) => w > 0)?.[0] ?? pool[0][0];
        this.note(cat, first);
        return first;
      }
    }
    let r = rng() * total;
    let out = pool[pool.length - 1][0];
    for (let i = 0; i < pool.length; i++) {
      r -= ws[i];
      if (r <= 0) {
        out = pool[i][0];
        break;
      }
    }
    this.note(cat, out);
    return out;
  }

  /** Unweighted convenience. */
  pickOf<T extends string>(cat: string, items: readonly T[], rng: () => number = Math.random): T {
    return this.pick(cat, items.map((x) => [x, 1] as const), rng);
  }

  /** Same as pickOf for non-string items, keyed by index. */
  pickItem<T>(cat: string, items: readonly T[], rng: () => number = Math.random): T {
    const idx = this.pickOf(cat, items.map((_, i) => String(i)), rng);
    return items[Number(idx)];
  }

  recent(cat: string, n = 6): string[] {
    return this.track(cat).history.slice(-n);
  }

  /** Forget within-game streaks (persisted categories keep their memory). */
  resetGame(): void {
    for (const [cat, t] of this.tracks) if (!PERSIST.has(cat)) t.history.length = 0;
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
      if (!raw) return;
      const data = JSON.parse(raw) as Record<string, string[]>;
      for (const [cat, hist] of Object.entries(data)) {
        if (Array.isArray(hist)) this.tracks.set(cat, { history: hist.slice(-24).map(String), block: 2, tau: 3 });
      }
    } catch {
      /* private mode, blocked storage: memory stays per session */
    }
  }

  private save(): void {
    try {
      const data: Record<string, string[]> = {};
      for (const cat of PERSIST) {
        const t = this.tracks.get(cat);
        if (t) data[cat] = t.history.slice(-24);
      }
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }
}

export const novelty = new Novelty();
// Set pieces must not repeat within roughly six big moments.
novelty.configure('signature', 5, 6);
novelty.configure('shot', 3, 4);
novelty.configure('finale', 2, 3);
// Small pools of everyday choices only avoid an immediate repeat.
for (const cat of ['approach', 'destroy', 'preroll', 'fork-variant', 'blunder-style']) novelty.configure(cat, 1, 2);
novelty.configure('caption-style', 2, 3);
