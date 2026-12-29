/**
 * Where a recording actually hits. Most effect recordings do not start with
 * their loudest moment: a slam swings for half a second first, a reverse swell
 * takes two seconds to peak. Played from the start they are heard long after
 * the picture they belong to, so every recording is measured once and lined up
 * by its hit instead of by its first sample.
 */

/** Sounds that grow toward their hit; everything else is a blow with (maybe) a rumble after it. */
const SWELLS = new Set(['riser', 'reverse', 'whoosh', 'stage-void']);

/**
 * The share of the loudest moment that already counts as the hit. A blow hits
 * with its first crack, even when the rumble behind it gets louder; a swell
 * only when it is nearly at its top.
 */
export function hitLevel(cat: string): number {
  return SWELLS.has(cat) ? 0.8 : 0.35;
}
/** Length of one measuring step (ms). */
const STEP_MS = 5;

/** When the recording first reaches `share` of the loudest moment it ever has, in ms. */
export function hitTime(channel: ArrayLike<number>, sampleRate: number, share = 0.6): number {
  const step = Math.max(1, Math.round((sampleRate * STEP_MS) / 1000));
  const steps = Math.floor(channel.length / step);
  if (steps < 1) return 0;
  const level = new Float32Array(steps);
  let top = 0;
  for (let i = 0; i < steps; i++) {
    let sum = 0;
    // Every other sample is plenty for a loudness curve.
    for (let j = i * step, end = j + step; j < end; j += 2) sum += channel[j] * channel[j];
    level[i] = sum;
    if (sum > top) top = sum;
  }
  if (top <= 0) return 0;
  const wanted = top * share * share;
  for (let i = 0; i < steps; i++) if (level[i] >= wanted) return i * STEP_MS;
  return 0;
}

/**
 * How much of its run-up a sound keeps when nothing says when it must hit (ms).
 * A blow is the picture's blow: it hits at once. Moving air may arrive a little
 * later, a swell longer still. Anything not listed plays as it was recorded.
 */
export const RUN_UP: Record<string, number> = {
  impact: 15,
  slam: 15,
  punch: 15,
  boom: 15,
  explosion: 20,
  capture: 10,
  glass: 15,
  zap: 20,
  'stage-bolt': 10,
  'stage-rubble': 15,
  'stage-blast': 20,
  'stage-column': 25,
  'stage-ignite': 70,
  metal: 40,
  swoosh: 60,
  braam: 160,
  whoosh: 220,
  reverse: 420,
};

export interface StartPlan {
  /** Wait this long before the recording starts (ms of real time). */
  delay: number;
  /** Start this far into the recording (ms of the recording). */
  offset: number;
}

/**
 * When and from where to play a recording whose hit is at `hit` ms.
 * `hitIn`: the hit must be heard this long from now (at `rate` speed); a
 * run-up longer than that is cut from its quiet start. Without it, at most
 * `runUp` ms of the run-up play.
 */
export function startPlan(hit: number, rate: number, hitIn?: number, runUp?: number): StartPlan {
  const lead = hit / Math.max(0.05, rate);
  const wanted = hitIn ?? (runUp === undefined ? lead : Math.min(lead, runUp));
  if (lead <= wanted) return { delay: hitIn === undefined ? 0 : wanted - lead, offset: 0 };
  return { delay: 0, offset: (lead - wanted) * rate };
}
