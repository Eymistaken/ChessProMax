/**
 * Tiny promise-based animation clock shared by the board and the effects.
 *
 * - `timeScale` gives slow motion, `hitStop()` freezes scaled time briefly.
 * - `skipping` fast-forwards everything (tap-to-skip during cinematics).
 * - Animations always end by calling their update with k = 1, so cleanup code
 *   that runs at the end of an animation is reliable even when skipped.
 * - Animations chain without a seam: the part of a frame left over when one
 *   ends goes to the one that starts next, and `lead` hands over to the next
 *   step while the end of this one still plays.
 */

export type Ease = (t: number) => number;

const c1 = 1.70158;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;

export const E = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t: number) => t * t * t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inQuart: (t: number) => t * t * t * t,
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  inOutQuart: (t: number) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  inExpo: (t: number) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
  outExpo: (t: number) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t: number) =>
    t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  outBack: (t: number) => 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2),
  inBack: (t: number) => c3 * t * t * t - c1 * t * t,
  outElastic: (t: number) =>
    t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1,
  outBounce: (t: number) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outSine: (t: number) => Math.sin((t * Math.PI) / 2),
  /**
   * Fast start, then a slow glide into place (edit-style "velocity"). It never
   * stops on the way: a burst and a glide that both run the whole time.
   */
  velocity: (t: number) => 0.8 * (1 - Math.pow(1 - t, 7)) + 0.2 * E.inOutSine(t),
  /**
   * Leaves fast, floats in the middle and arrives fast: the piece is at full
   * speed when it hits, so the hit is on the very frame it lands.
   */
  charge: (t: number) => t + (0.62 * Math.sin(2 * Math.PI * t)) / (2 * Math.PI),
  /** Slow approach then a snap (anticipation); the creep keeps gathering speed until the snap. */
  snap: (t: number) => snapAt(t, 0.7),
};

/** The snap ease with the release at `at` (0..1). */
export function snapAt(t: number, at: number): number {
  return t < at ? 0.12 * (1 - Math.cos((Math.PI / 2) * (t / at))) : 0.12 + 0.88 * E.outExpo((t - at) / (1 - at));
}

/** A slow creep until `at`, then it shoots off and hits the end at full speed. */
export function slamAt(t: number, at: number): number {
  return t < at ? 0.14 * (1 - Math.cos((Math.PI / 2) * (t / at))) : 0.14 + 0.86 * Math.pow((t - at) / (1 - at), 1.7);
}

/**
 * How a new move takes over the speed of the one it replaces: add
 * `v * momentum(t, span)` to the new path (v: the old speed, per ms). It starts
 * at that speed and has faded, with no speed left, after `span` ms.
 */
export function momentum(t: number, span: number): number {
  if (t <= 0 || t >= span || span <= 0) return 0;
  const s = 1 - t / span;
  return t * s * s;
}

export interface AnimOpts {
  /** On the effects' clock (slow motion, hit stops); otherwise in real time. */
  scaled?: boolean;
  delay?: number;
  group?: number;
  /** Resolves this many ms before the end; the animation still plays to its end. */
  lead?: number;
}

interface Anim {
  elapsed: number;
  delay: number;
  dur: number;
  ease: Ease;
  fn: (k: number, raw: number) => void;
  resolve: () => void;
  scaled: boolean;
  canceled: boolean;
  group: number;
  lead: number;
}

let groupCounter = 1;

export class FxClock {
  timeScale = 1;
  skipping = false;
  /** Multiplier applied to all fx durations (settings / quality). */
  private hitStopMs = 0;
  private anims: Anim[] = [];
  /** The animations of the update in progress (a callback may cancel one of them). */
  private running: Anim[] = [];
  private repeaters: { every: number; acc: number; left: number; fn: () => void; scaled: boolean; resolve: () => void }[] = [];
  /** Elapsed scaled time in seconds (for shaders). */
  time = 0;
  /**
   * Time left over in the frame an animation ended in. Whatever its end starts
   * (the next step of a sequence) begins that far in, so a chain of steps runs
   * on time, without a frame lost at every joint.
   */
  private carry = 0;
  /** Scaled / real delta of the last update (ms). */
  lastScaledDt = 0;
  lastRealDt = 0;

  newGroup(): number {
    return groupCounter++;
  }

  update(dtMs: number): void {
    let scaledDt = dtMs * this.timeScale;
    let realDt = dtMs;
    if (this.hitStopMs > 0) {
      this.hitStopMs -= dtMs;
      scaledDt = 0;
    }
    if (this.skipping) {
      scaledDt = dtMs * 14;
      realDt = dtMs * 14;
      this.hitStopMs = 0;
    }
    this.time += scaledDt / 1000;
    this.lastScaledDt = scaledDt;
    this.lastRealDt = realDt;
    this.carry = 0;
    let over = Infinity;
    if (this.anims.length) {
      const list = this.anims;
      this.running = list;
      this.anims = [];
      const keep: Anim[] = [];
      for (const a of list) {
        if (a.canceled) {
          a.resolve();
          continue;
        }
        a.elapsed += a.scaled ? scaledDt : realDt;
        const t = a.elapsed - a.delay;
        if (t < 0) {
          keep.push(a);
          continue;
        }
        const raw = a.dur <= 0 ? 1 : Math.min(1, t / a.dur);
        try {
          a.fn(a.ease(raw), raw);
        } catch (err) {
          // Objects destroyed by a reset while an animation still ran: harmless.
          if (err instanceof TypeError && /null|destroyed/.test(err.message)) console.debug('[fx] anim stopped', err.message);
          else console.error('[fx] anim error', err);
          a.resolve();
          continue;
        }
        if (raw >= 1) {
          if (!a.lead) over = Math.min(over, t - a.dur);
          a.resolve();
        } else {
          if (a.lead && t >= a.dur - a.lead) a.resolve();
          keep.push(a);
        }
      }
      // Animations created during callbacks were pushed to this.anims.
      this.anims = keep.concat(this.anims);
      this.running = [];
    }
    if (this.repeaters.length) {
      this.repeaters = this.repeaters.filter((r) => {
        const d = r.scaled ? scaledDt : realDt;
        r.acc += d;
        r.left -= d;
        while (r.acc >= r.every) {
          r.acc -= r.every;
          try {
            r.fn();
          } catch (err) {
            console.error('[fx] repeater error', err);
          }
        }
        if (r.left <= 0) {
          r.resolve();
          return false;
        }
        return true;
      });
    }
    if (over < Infinity) this.carry = Math.min(over, realDt);
  }

  /** Run fn(k) over `dur` ms. */
  anim(
    dur: number,
    fn: (k: number, raw: number) => void,
    ease: Ease = E.outCubic,
    opts: AnimOpts = {},
  ): Promise<void> {
    return new Promise((resolve) => {
      this.anims.push({
        elapsed: this.carry,
        delay: opts.delay ?? 0,
        dur,
        ease,
        fn,
        resolve,
        scaled: opts.scaled ?? true,
        canceled: false,
        group: opts.group ?? 0,
        lead: opts.lead ?? 0,
      });
    });
  }

  /** Tween numeric properties of an object (supports nested "scale.x" paths). */
  tween(
    target: object,
    to: Record<string, number>,
    dur: number,
    ease: Ease = E.outCubic,
    opts: AnimOpts = {},
  ): Promise<void> {
    const keys = Object.keys(to);
    let from: number[] | null = null;
    const get = (path: string): number => path.split('.').reduce<any>((o, k) => o?.[k], target) as number;
    const set = (path: string, v: number) => {
      const parts = path.split('.');
      const last = parts.pop()!;
      const obj = parts.reduce<any>((o, k) => o?.[k], target);
      if (obj) obj[last] = v;
    };
    return this.anim(
      dur,
      (k) => {
        if (!from) from = keys.map(get);
        keys.forEach((key, i) => set(key, from![i] + (to[key] - from![i]) * k));
      },
      ease,
      opts,
    );
  }

  wait(ms: number, scaled = true): Promise<void> {
    return this.anim(ms, () => {}, E.linear, { scaled });
  }

  /** Call fn every `every` ms for `total` ms. */
  repeat(every: number, total: number, fn: () => void, scaled = true): Promise<void> {
    return new Promise((resolve) => {
      this.repeaters.push({ every, acc: every, left: total, fn, scaled, resolve });
    });
  }

  hitStop(ms: number): void {
    if (this.skipping) return;
    this.hitStopMs = Math.max(this.hitStopMs, ms);
  }

  get frozen(): boolean {
    return this.hitStopMs > 0;
  }

  /** Cancel animations of a group (they resolve without completing). */
  cancelGroup(group: number): void {
    for (const a of this.anims) if (a.group === group) a.canceled = true;
    for (const a of this.running) if (a.group === group) a.canceled = true;
  }

  get busy(): boolean {
    return this.anims.length > 0 || this.repeaters.length > 0;
  }
}

export const clock = new FxClock();

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
export function chance(p: number): boolean {
  return Math.random() < p;
}
/** Weighted pick from [item, weight] pairs. */
export function weighted<T>(items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  let r = Math.random() * total;
  for (const [it, w] of items) {
    r -= Math.max(0, w);
    if (r <= 0) return it;
  }
  return items[items.length - 1][0];
}
