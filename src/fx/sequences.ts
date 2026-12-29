/**
 * Cinematic sequences. A move is played as: approach -> impact -> motif
 * reveal -> outro. Every stage has many randomized variants (camera move,
 * grade, typography, particles, sound), so the same motif rarely looks the
 * same twice: the combinations number in the thousands.
 */
import type { Color, MotifHit, MotifType, MoveFacts, MoveVerdict, DramaReport, Classification } from '../analysis/types.ts';
import { novelty } from './edits/novelty.ts';
import type { AppliedMove } from '../core/game.ts';
import type { BoardView, PieceView } from '../render/board.ts';
import type { Lamp, Fx, Pt, CaptionStyle, GradeName } from './kit.ts';
import { caption as captionLine, type CaptionKey, PIECE_NAMES } from './captions.ts';
import { clock, clamp, E, chance, lerp, pick, rand, slamAt, type Ease } from './tween.ts';
import { C, CLASS_COLOR, SCHEMES, type SchemeName } from './palette.ts';
import { blackCut, reticle, ribbons } from './shots.ts';
import { axisAngle, type Vec3 } from './solid3d/math.ts';
import type { SolidPose } from './solid.ts';

/** Novelty-aware choices: the same variant never plays twice in a row. */
function fresh<T extends string>(cat: string, pool: [T, number][]): T {
  return novelty.pick(cat, pool);
}

function freshStyle(list: readonly CaptionStyle[]): CaptionStyle {
  return novelty.pickOf('caption-style', list);
}

export interface MoveScene {
  fx: Fx;
  board: BoardView;
  facts: MoveFacts;
  drama: DramaReport;
  applied: AppliedMove;
  view: PieceView;
  captured?: PieceView;
  rook?: PieceView;
  from: Pt;
  to: Pt;
  /** Effective level 0..5 after frequency/fatigue adjustments. */
  level: number;
  scheme: SchemeName;
  mover: Color;
  /** True while replaying highlights (no clocks, always cinematic). */
  replay: boolean;
  /** Set by preRoll(): the pre-roll variant that played. */
  pre?: PreRollKind;
  /** Set by preRoll(): the cinematic bars are in for this move. */
  bars?: boolean;
  /** Set by approach(): the tracking camera, handed over at the end of impact(). */
  cam?: CamTrack;
  /** Set by approach(): the light waiting on the landing square; the hit takes it over. */
  lamp?: Lamp;
  /**
   * Set by the director when a character intro card played right before this
   * move. The card was the build-up: preRoll() skips and the approach is a
   * quick one, so the move (and any set piece after it) follows the card at once.
   */
  introPlayed?: boolean;
}

export type Approach = 'slide' | 'glide' | 'velocity' | 'hop' | 'snap' | 'dash' | 'blink' | 'float' | 'tumble';
export type PreRollKind = 'letterbox' | 'spot' | 'zoom' | 'tension' | 'none' | 'black' | 'predrop' | 'crash3';
export type Destroy = 'fade' | 'shatter' | 'disintegrate' | 'knockout' | 'crush' | 'burn' | 'explode' | 'vaporize' | 'slice';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function cap(s: { fx: Fx }, key: CaptionKey, vars: { n?: number; piece?: string } = {}): string {
  return captionLine(key, s.fx.captionLang, vars);
}

function pieceName(fx: Fx, t: string): string {
  const lang = fx.captionLang === 'en' ? 'en' : fx.captionLang === 'tr' ? 'tr' : chance(0.5) ? 'tr' : 'en';
  return PIECE_NAMES[lang][t] ?? '';
}

function colors(s: MoveScene): readonly number[] {
  return SCHEMES[s.scheme];
}

/** The light a move throws on the board. A check keeps red for the king it hits. */
function lightOf(s: MoveScene): number {
  if (s.facts.isCheck) return LIME;
  if (s.facts.motifs.some((m) => m.type === 'sacrifice')) return TEAL;
  return colors(s)[0];
}

const LIME = 0xb2ff45;
const TEAL = 0x38ffe8;
/** Danger: a king in check, a piece under attack. */
const ALERT = 0xff3226;

const GRADES_BY_SCHEME: Record<SchemeName, GradeName[]> = {
  fire: ['redkeep', 'blood', 'warm', 'tealorange'],
  gold: ['goldkeep', 'warm', 'kodachrome', 'technicolor'],
  teal: ['tealkeep', 'cold', 'dream', 'tealorange'],
  violet: ['dream', 'lsd', 'night', 'noir'],
  ice: ['cold', 'tealkeep', 'bleach', 'mono'],
  blood: ['redkeep', 'blood', 'noir', 'bleach'],
  mono: ['mono', 'noir', 'bleach', 'sepia', 'vintage'],
  toxic: ['toxic', 'technicolor', 'lsd'],
};

function gradeFor(s: MoveScene): GradeName {
  return pick(GRADES_BY_SCHEME[s.scheme]);
}

const AGGRESSIVE: CaptionStyle[] = ['slam', 'impact', 'split', 'stack', 'glitch', 'words'];
const ELEGANT: CaptionStyle[] = ['trailer', 'whisper', 'subtitle'];
const ALARM: CaptionStyle[] = ['stamp', 'glitch', 'slam', 'impact'];
const PLAYFUL: CaptionStyle[] = ['pop', 'type', 'stamp', 'split'];

function captionColor(s: MoveScene): { color: number; accent: number } {
  const c = colors(s);
  return { color: chance(0.6) ? C.bone : c[0], accent: c[0] === C.bone ? C.red : c[0] };
}

/**
 * Caption height for a world point: the half of the screen away from it, so
 * the words never sit on the hero. With `shot`, the point is placed where
 * that camera move will put it (the camera may still be on its way).
 */
function captionY(fx: Fx, p: Pt, shot?: Shot): number {
  const L = fx.stage.layout;
  const sy = shot ? (p.y - shot.cy) * shot.zoom + L.h / 2 : fx.toScreen(p).y;
  return sy > L.h * 0.5 ? L.h * 0.28 : L.h * 0.72;
}

function captionPos(s: MoveScene, p: Pt, shot?: Shot): { x: number; y: number } {
  return { x: s.fx.stage.layout.w / 2, y: captionY(s.fx, p, shot) };
}

/** A height for words that keeps away from all of these points in a shot. */
function freeY(fx: Fx, pts: readonly Pt[], shot: Shot): number {
  const L = fx.stage.layout;
  const ys = pts.map((p) => (p.y - shot.cy) * shot.zoom + L.h / 2);
  let best = 0.72, most = -Infinity;
  for (const k of [0.72, 0.28, 0.8, 0.2, 0.5]) {
    const room = Math.min(...ys.map((y) => Math.abs(y - L.h * k)));
    // The first ones are the usual places: another one has to be clearly better.
    if (room > most + L.sq * 0.3) (most = room), (best = k);
  }
  return best * L.h;
}

/** World points of the board's corners (a frame of the whole board). */
function boardCorners(fx: Fx): Pt[] {
  const L = fx.stage.layout;
  const h = L.sq * 0.5;
  return [
    { x: L.boardX + h, y: L.boardY + h },
    { x: L.boardX + L.boardSize - h, y: L.boardY + L.boardSize - h },
  ];
}

// ---------------------------------------------------------------------
// Framing: the camera finds the action at once and keeps all of it in view
// ---------------------------------------------------------------------

/** A camera pose (world center, zoom, roll). */
export interface Shot {
  cx: number;
  cy: number;
  zoom: number;
  rot: number;
}

function restShot(fx: Fx): Shot {
  const r = fx.stage.camera.rest(fx.stage.layout);
  return { cx: r.cx, cy: r.cy, zoom: 1, rot: 0 };
}

/**
 * Camera center for a zoom that shows `box` (world): kept on the board (no
 * empty margins) with room for an edge rank inside the band between the bars.
 * Close to zoom 1 it leans toward the resting frame (a full-size board that
 * slides sideways reads as a glitch, not as a camera move), but never so far
 * that part of the box leaves the screen or slips under a bar.
 */
function placeView(fx: Fx, box: { x0: number; x1: number; y0: number; y1: number }, z: number, bar: number): { cx: number; cy: number } {
  const L = fx.stage.layout;
  const rest = fx.stage.camera.rest(L);
  const m = L.sq * 0.45;
  const vw = L.w / z;
  const vh = L.h / z;
  const axis = (c: number, view: number, a0: number, a1: number) =>
    a1 - a0 <= view ? (a0 + a1) / 2 : clamp(c, a0 + view / 2, a1 - view / 2);
  const keep = (c: number, b0: number, b1: number, half: number) =>
    b1 - b0 <= 2 * half ? clamp(c, b1 - half, b0 + half) : (b0 + b1) / 2;
  const t = clamp((z - 1) / 0.2, 0, 1);
  const cx = lerp(rest.cx, axis((box.x0 + box.x1) / 2, vw, L.boardX - m, L.boardX + L.boardSize + m), t);
  const cy = lerp(rest.cy, axis((box.y0 + box.y1) / 2, vh, L.boardY - m - bar / z, L.boardY + L.boardSize + m + bar / z), t);
  return { cx: keep(cx, box.x0, box.x1, vw / 2), cy: keep(cy, box.y0, box.y1, vh / 2 - bar / z) };
}

/**
 * The tightest camera (up to `maxZoom`, scaled by intensity like Fx.focus)
 * that keeps every point of `pts` (world) on screen with `pad` squares of
 * room around it.
 *
 * - The zoom follows the screen shape: a portrait phone has room above and
 *   below its narrow board, so a vertical move is framed much tighter than
 *   on a landscape screen, while a move across the board stays wide.
 * - With `bars` the frame keeps clear of the cinematic bars. A landscape
 *   board fills the height, so a move from rank 1 to rank 8 pulls back a
 *   little (zoom below 1) instead of landing under a bar.
 * - A dutch angle (`rot`) widens the frame so the corners stay in.
 */
function fitShot(fx: Fx, pts: readonly Pt[], maxZoom: number, o: { pad?: number; bars?: boolean; rot?: number } = {}): Shot {
  if (!fx.on.camera || pts.length === 0) return restShot(fx);
  const L = fx.stage.layout;
  const pad = L.sq * (o.pad ?? 0.75);
  const edge = L.sq * 0.1;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  // Room past the board's edge shows nothing: don't pay zoom for it (a lifted
  // piece above the edge still counts).
  x0 = Math.min(x0, Math.max(x0 - pad, L.boardX - edge));
  x1 = Math.max(x1, Math.min(x1 + pad, L.boardX + L.boardSize + edge));
  y0 = Math.min(y0, Math.max(y0 - pad, L.boardY - edge));
  y1 = Math.max(y1, Math.min(y1 + pad, L.boardY + L.boardSize + edge));
  const rot = (o.rot ?? 0) * fx.I;
  const sin = Math.abs(Math.sin(rot));
  const cos = Math.cos(rot);
  const bw = Math.max(1, x1 - x0);
  const bh = Math.max(1, y1 - y0);
  const bar = o.bars ? fx.letterboxBar() : 0;
  const fit = Math.min(L.w / (bw * cos + bh * sin), (L.h - 2 * bar) / (bh * cos + bw * sin));
  const zMax = 1 + (maxZoom - 1) * (0.35 + 0.65 * fx.I);
  const zoom = Math.max(bar > 0 ? 0.8 : 1, Math.min(zMax, fit));
  const c = placeView(fx, { x0, x1, y0, y1 }, zoom, bar);
  return { cx: c.cx, cy: c.cy, zoom, rot: zoom > 1.05 ? rot : 0 };
}

/**
 * Move the camera to a shot. Capped like Fx.focus: the action never waits for
 * the camera. It runs in the camera group (Fx.camAnim), so it replaces any
 * camera move still running, and the next focus/camReset replaces it.
 */
function shoot(fx: Fx, shot: Shot, dur: number, ease: Ease = E.outExpo, cap = 520): Promise<void> {
  if (!fx.on.camera) return Promise.resolve();
  return fx.camMove({ cx: shot.cx, cy: shot.cy, zoom: shot.zoom, rot: shot.rot }, Math.min(dur, cap), ease);
}

/** Like shoot, but the camera keeps creeping in after it has arrived (for a shot that is held). */
function shootHold(fx: Fx, shot: Shot, dur: number, ease: Ease = E.outExpo): void {
  if (!fx.on.camera) return;
  void fx.camPush({ cx: shot.cx, cy: shot.cy, zoom: shot.zoom, rot: shot.rot }, Math.min(dur, 520), ease);
}

/** Hard cut to a shot. Takes the camera: a move still running would pull it off the cut. */
function cutTo(fx: Fx, shot: Shot): void {
  if (!fx.on.camera) return;
  const cam = fx.stage.camera;
  const set = () => {
    cam.cx = shot.cx;
    cam.cy = shot.cy;
    cam.zoom = shot.zoom;
    cam.rot = shot.rot;
    cam.cut();
  };
  set();
  void fx.camAnim(1, set);
}

/** The parts of a move the viewer must see: the mover, where it lands, what it takes. */
function movePoints(s: MoveScene): Pt[] {
  const pts: Pt[] = [s.from, s.to];
  if (s.captured && !s.captured.destroyed) pts.push({ x: s.captured.x, y: s.captured.y });
  return pts;
}

/** A running tracking shot. */
export interface CamTrack {
  /** Hand the camera over, easing onto the final frame. */
  stop(): void;
}

let liveTrack: CamTrack | null = null;

/** Longest a tracking shot may run (it normally ends at the end of impact()). */
const TRACK_MAX_MS = 4000;

/**
 * Tracking shot for the piece's travel. Every frame the camera frames the
 * moving piece together with its destination (and the piece it takes, and the
 * castling rook), so it leads the piece instead of trailing it, the landing
 * square is in frame from the first frame, and the shot tightens onto the
 * landing as the gap closes. Only a move after a black card starts on a cut; a
 * frame far from where the camera stands (after punch-ins on the mover) is a
 * fast zoom that gathers speed and brakes, so the picture is never torn.
 *
 * `ease` (ms) makes the camera sail instead of snapping after the piece.
 *
 * It runs in the camera group (Fx.camAnim): a focus, camReset or shot started
 * meanwhile takes the camera over and ends the track.
 */
function trackShot(s: MoveScene, maxZoom: number, o: { rot?: number; cut?: boolean; ease?: number } = {}): CamTrack {
  liveTrack?.stop();
  const { fx, view } = s;
  if (!fx.on.camera) return { stop: () => {} };
  const cam = fx.stage.camera;
  const rookTo = s.applied.rookMove ? fx.center(s.applied.rookMove.to) : null;
  const goal = (): Shot => {
    const pts: Pt[] = [s.to];
    if (!view.destroyed) pts.push({ x: view.x, y: view.y + view.sprite.y });
    if (s.captured && !s.captured.destroyed) pts.push({ x: s.captured.x, y: s.captured.y });
    if (s.rook && !s.rook.destroyed) pts.push({ x: s.rook.x, y: s.rook.y });
    if (rookTo) pts.push(rookTo);
    return fitShot(fx, pts, maxZoom, { rot: o.rot, bars: s.bars });
  };
  const first = goal();
  let ease = o.ease;
  if (o.cut) cutTo(fx, first);
  else if (!ease && Math.abs(Math.log(first.zoom / Math.max(0.1, cam.zoom))) > 0.3) {
    ease = 75;
    void fx.zoomBlur(s.from, 0.05, 200);
  }
  let t = 0;
  let live = true;
  void fx.camAnim(TRACK_MAX_MS, () => {
    if (!live) return;
    const g = goal();
    // A sailing camera gathers speed first: from rest it must not jump off.
    t += clock.lastScaledDt;
    const tau = ease ? ease * (1 + 2.5 * Math.exp(-t / 90)) : 65;
    const k = 1 - Math.exp(-clock.lastScaledDt / tau);
    cam.cx += (g.cx - cam.cx) * k;
    cam.cy += (g.cy - cam.cy) * k;
    cam.rot += (g.rot - cam.rot) * k;
    // In log space: zooming from 1 to 1.5 and back reads at the same speed.
    cam.zoom *= Math.pow(g.zoom / Math.max(0.1, cam.zoom), k);
  }).then(() => {
    live = false;
  });
  // A hard reset (skip, new game, error) snaps the camera to rest: stop writing it.
  const untrack = fx.track(() => {
    live = false;
  });
  const track: CamTrack = {
    stop() {
      if (liveTrack === track) liveTrack = null;
      untrack();
      if (!live) return;
      live = false;
      // Takes the camera from the track's own move.
      void shoot(fx, goal(), 140, E.outCubic);
    },
  };
  liveTrack = track;
  return track;
}

/** Roll for a shot centered on `p`: smaller when `p` sits near a screen edge, so it can't roll out. */
function rollFor(fx: Fx, p: Pt, rot: number): number {
  const L = fx.stage.layout;
  const c = { x: L.boardX + L.boardSize / 2, y: L.boardY + L.boardSize / 2 };
  const off = Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) / (L.boardSize / 2);
  return rot * clamp(1.15 - off, 0.3, 1);
}

// ---------------------------------------------------------------------
// Approach (piece travel)
// ---------------------------------------------------------------------

export function chooseApproach(s: MoveScene): Approach {
  const lv = s.level;
  const knight = s.facts.piece === 'n';
  // Right after a hard cut (black card, punch-ins) the move itself must read:
  // no 130 ms dash, no teleport.
  const afterCut = s.pre === 'black' || s.pre === 'crash3';
  // After an intro card: no slow-motion or hanging approach on top of it.
  const quick = !!s.introPlayed;
  if (lv <= 0) return 'slide';
  if (lv === 1) return fresh<Approach>('approach', [['slide', 6], ['velocity', 2], ['hop', knight ? 3 : 0.5]]);
  // A piece that turns over in the air needs room to do it: not a single step.
  const far = Math.hypot(s.to.x - s.view.x, s.to.y - s.view.y) / s.fx.sq >= 1.9;
  if (lv === 2) return fresh<Approach>('approach', [['velocity', 4], ['hop', knight ? 4 : 1], ['snap', 2], ['dash', 2], ['slide', 1], ['tumble', knight ? 6 : 0]]);
  return fresh<Approach>('approach', [
    ['tumble', quick ? 0 : knight ? 11 : far ? 6 : 1.5],
    ['glide', quick ? 0 : 3],
    // Velocity covers 80% of the way in its first 140 ms: right after a cut (and
    // under the black card's closing flash) the eye has not found the board yet.
    ['velocity', afterCut ? 0 : 3],
    ['snap', 3],
    ['hop', knight ? 4 : 1],
    ['dash', afterCut ? 0 : 2],
    ['blink', afterCut ? 0 : lv >= 4 ? 1.5 : 0.5],
    ['float', quick ? 0 : lv >= 4 ? 2 : 0.5],
  ]);
}

async function moveRook(s: MoveScene, dur: number): Promise<void> {
  if (!s.rook || !s.applied.rookMove) return;
  await s.board.moveView(s.rook, s.applied.rookMove.to, { dur, ease: E.inOutCubic, lift: 0.4, arc: 0.15 });
}

/** How tight each approach's tracking shot may get on the landing. */
const TRACK_ZOOM: Record<Approach, number> = {
  slide: 1.2,
  velocity: 1.4,
  hop: 1.35,
  glide: 1.5,
  snap: 1.35,
  dash: 1.4,
  blink: 1.45,
  float: 1.35,
  tumble: 1.5,
};

/** How long the piece is in the air, and how much of that is the fall (ms). */
function airTime(lv: number): number {
  return lv >= 4 ? 1060 : lv === 3 ? 880 : 640;
}
const FALL_MS = 66;

/**
 * How a piece turns over in the air: once around an axis of its own (x right,
 * y up, z toward the viewer), so it always comes down upright. The names say
 * what the eye sees.
 */
const FLIGHTS: Record<string, Vec3> = {
  coin: [0.16, 1, 0.1],
  somersault: [1, 0.22, 0.12],
  diagonal: [0.74, 0.66, 0.2],
  corkscrew: [0.42, 0.62, 0.66],
  cartwheel: [0.62, -0.28, 0.74],
};

/**
 * The piece leaves the board as a solid object: it rises toward the viewer and
 * turns over once, slower at the top, so its edge can be seen, while everything
 * under it sinks into the night. Then it slams down in four frames, a little
 * askew, and rights itself on its square.
 */
async function tumble(s: MoveScene): Promise<void> {
  const { fx, board, view } = s;
  const lv = s.level;
  const S = fx.sq;
  const dur = airTime(lv);
  const start = { x: view.x, y: view.y };
  const away = s.to.x - start.x;
  const side = Math.sign(away) || (chance(0.5) ? 1 : -1);
  const rise = lv >= 4 ? 1.55 : lv === 3 ? 1.3 : 0.75;
  const fall = 1 - FALL_MS / dur;
  const light = lightOf(s);
  const [ax, ay, az] = FLIGHTS[novelty.pickOf('flight', Object.keys(FLIGHTS))];
  const axis: Vec3 = [ax, ay * side, az * -side];
  const askew = side * rand(0.2, 0.36) * (lv >= 3 ? 1 : 0.5);
  const { piece, done } = fx.solid(view);
  piece.edge = light;
  const at = { ...start };
  void fx.dim(lv >= 3 ? 0.94 : 0.5, dur * 0.42, E.inOutSine);
  fx.poolOf(() => at, light, 0.9);
  if (lv < 3) fx.burst(start, 'dust', [], 0.6);
  fx.sfx('swoosh', { gain: 0.5, hitIn: 90, rate: 0.9 });
  fx.sfx('reverse', { gain: 0.34 + lv * 0.05, hitIn: dur });
  if (lv >= 3) fx.audio.lowpass(620, dur * 0.4);
  let bright = false;
  const base = lv >= 3 ? 0.55 : 0.4;
  await clock.anim(dur, (_k, raw) => {
    if (view.destroyed) return done();
    const fly = Math.min(1, raw / fall);
    const down = raw <= fall ? 0 : (raw - fall) / (1 - fall);
    const soft = fly * fly * (3 - 2 * fly);
    // Up at once, a long float at the top, down in a blink.
    const up = E.outCubic(Math.min(1, fly / 0.42)) * (0.94 + 0.06 * Math.sin(Math.PI * fly));
    const h = up * (1 - down * down);
    const way = E.inOutSine(fly) * 0.88 + 0.12 * down;
    at.x = start.x + (s.to.x - start.x) * way;
    at.y = start.y + (s.to.y - start.y) * way;
    // One whole turn, half as fast at the top as at the ends.
    const w = lerp(fly, soft, 0.6);
    const turn = (w + (0.5 * Math.sin(2 * Math.PI * w)) / (2 * Math.PI)) * 0.94 + 0.06 * down;
    const hang = Math.sin(Math.PI * fly) * (1 - down);
    const pose: SolidPose = {
      x: at.x,
      y: at.y - h * S * 0.36,
      scale: 1 + rise * h,
      ry: 0,
      rx: 0.16 * hang,
      rz: askew * E.inQuad(fly),
      turn: axisAngle(axis, Math.PI * 2 * turn),
    };
    piece.pose(pose, 0.78 + 0.22 * (1 - hang) + 0.3 * Math.max(0, (fly - 0.8) / 0.2));
    piece.cast(pose, at.x, at.y, h * 1.25, 0.62 * Math.min(1, fly * 6));
    view.position.set(at.x, at.y - h * S * 0.2);
    if (!bright && fly > 0.72) {
      // The light swells in the last moment before the blow.
      bright = true;
      void s.lamp?.to(base + 0.4, dur * 0.28, E.inQuad);
    }
  }, E.linear);
  done();
  board.place(view, s.applied.ply.to);
  void fx.upright(view, askew);
  if (lv >= 3) fx.audio.openFilter(60);
}

export async function approach(s: MoveScene, style: Approach): Promise<void> {
  const { fx, board, view } = s;
  const to = s.applied.ply.to;
  const cols = colors(s);
  const lv = s.level;
  const dist = Math.hypot(s.to.x - view.x, s.to.y - view.y) / fx.sq;
  const cam = fx.stage.camera;
  const rest = cam.rest(fx.stage.layout);
  const moved = Math.abs(cam.zoom - 1) > 0.002 || Math.abs(cam.rot) > 0.001 || Math.hypot(cam.cx - rest.cx, cam.cy - rest.cy) > 0.5;
  // Big moments (and any move that starts with the camera away from rest)
  // track the piece: the landing square is in frame before the piece leaves.
  if (lv >= 3 || moved || (lv === 2 && style === 'snap')) {
    const zoom = lv >= 3 ? TRACK_ZOOM[style] + (style === 'glide' ? lv * 0.03 : 0) : 1.2;
    // In the air the board leans with the piece, and the roll rights itself on the way down.
    const rot = style === 'glide' || style === 'float' ? rand(-0.04, 0.04) : style === 'tumble' ? rand(0.05, 0.09) * (chance(0.5) ? 1 : -1) : 0;
    s.cam = trackShot(s, zoom, { rot, ease: style === 'tumble' ? 150 : undefined, cut: s.pre === 'black' || style === 'dash' });
  }
  const rookP = moveRook(s, style === 'slide' ? 220 : 360);
  if (lv >= 2) {
    // The landing square lights up first: the eye is there before the piece.
    s.lamp = fx.lamp(to, lightOf(s));
    // Without the dark around it, added light only bleaches a light square: paint the square instead.
    if (lv === 2 && style !== 'tumble') s.lamp.sink();
    void s.lamp.to(lv >= 3 ? 0.55 : 0.4, style === 'tumble' ? 420 : 200, E.outQuad);
    if (lv >= 3 && style !== 'tumble') void fx.dim(0.34, 220);
  }
  switch (style) {
    case 'tumble':
      await tumble(s);
      break;
    case 'slide':
      await board.moveView(view, to, { dur: Math.min(260, 140 + dist * 22), ease: lv >= 2 ? E.charge : E.outCubic, lift: 0.15 });
      break;
    case 'velocity': {
      const stop = fx.trail(view, cols[0], 22, 220, 0.4);
      fx.sfx('swoosh', { gain: 0.6 });
      await board.moveView(view, to, { dur: 330, ease: E.charge, lift: 0.5 });
      stop();
      break;
    }
    case 'hop': {
      fx.burst(s.from, 'dust', [], 0.6);
      fx.sfx('whoosh', { gain: 0.45, rate: 1.2 });
      await board.moveView(view, to, { dur: Math.min(560, 400 + dist * 20), ease: E.inOutSine, arc: 0.9 + dist * 0.1, lift: 1 });
      break;
    }
    case 'glide': {
      // Speed ramp: the piece crosses the board at full speed and the last
      // stretch into the landing plays in slow motion, with the camera already on it.
      fx.audio.lowpass(700, 300);
      // The slow motion near the end stretches the 420 ms to about 600.
      fx.sfx('riser', { gain: 0.5, hitIn: 600 });
      const stop = fx.trail(view, cols[1] ?? cols[0], 30, 380, 0.35);
      let ramped = false;
      let released = false;
      await board.moveView(view, to, {
        dur: 420,
        ease: E.charge,
        lift: 0.9,
        arc: 0.25,
        onFrame: (_x, _y, k) => {
          if (!ramped && k > 0.4) {
            ramped = true;
            void fx.slowmo(0.45, 90);
          }
          // Out of the slow motion again for the last stretch: it lands at speed.
          if (ramped && !released && k > 0.72) {
            released = true;
            void fx.speed(1, 60);
          }
        },
      });
      stop();
      fx.audio.openFilter(120);
      void fx.speed(1, 90);
      break;
    }
    case 'snap': {
      fx.sfx('reverse', { gain: 0.6, hitIn: 420 });
      // A creep, then the snap: it hits the square at full speed.
      await board.moveView(view, to, { dur: 420, ease: (t) => slamAt(t, 0.7), lift: 0.8 });
      break;
    }
    case 'dash': {
      const dx = s.to.x - view.x;
      const dy = s.to.y - view.y;
      void fx.whip(-dx * 0.15, -dy * 0.15, 240);
      fx.sfx('swoosh', { gain: 0.8, rate: 1.15 });
      if (fx.on.particles) fx.wp.emit({ shape: 'streak', x: view.x, y: view.y, toX: s.to.x, toY: s.to.y, count: 18, speed: [10, 60], life: [200, 380], size: [0.6, 1.1], colors: [...cols], align: true, angle: Math.atan2(dy, dx), cone: 0.1 });
      await board.moveView(view, to, { dur: 130, ease: E.inQuad, lift: 0.3 });
      break;
    }
    case 'blink': {
      fx.burst({ x: view.x, y: view.y }, 'glow', cols, 1);
      fx.sfx('zap', { gain: 0.6 });
      await clock.anim(120, (k) => {
        if (!view.destroyed) view.alpha = 1 - k;
      }, E.inQuad);
      await board.moveView(view, to, { dur: 1 });
      fx.burst(s.to, 'electric', cols, 1);
      void fx.ring(s.to, cols[0], 2.2, 380);
      await clock.anim(110, (k) => {
        if (!view.destroyed) view.alpha = k;
      }, E.outQuad);
      break;
    }
    case 'float': {
      fx.sfx('reverse', { gain: 0.55, hitIn: 730 });
      const start = { x: view.x, y: view.y };
      const rise = fx.sq * 0.5;
      view.zIndex = 60;
      await clock.anim(240, (k) => {
        if (view.destroyed) return;
        view.setLift(k * 1.3);
        view.y = start.y - k * rise;
      }, E.outCubic);
      await clock.anim(300, (k) => {
        if (view.destroyed) return;
        view.position.set(start.x + (s.to.x - start.x) * k, start.y - rise + (s.to.y - start.y) * k);
      }, E.inOutCubic);
      // A last small rise over the square, never a hang: then the drop.
      const top = rise + fx.sq * 0.07;
      await clock.anim(90, (k) => {
        if (view.destroyed) return;
        view.position.set(s.to.x, s.to.y - rise - (top - rise) * k);
      }, E.outSine);
      // Drop from the hover (the lift eases out with the fall instead of popping).
      await clock.anim(100, (k) => {
        if (view.destroyed) return;
        view.setLift(1.3 * (1 - k));
        view.position.set(s.to.x, s.to.y - top * (1 - k));
      }, E.inCubic);
      await board.moveView(view, to, { dur: 1 });
      break;
    }
  }
  await rookP;
}

// ---------------------------------------------------------------------
// Impact (landing + captures)
// ---------------------------------------------------------------------

export function chooseDestroy(s: MoveScene): Destroy {
  const v = VALUE[s.facts.captured ?? 'p'] ?? 1;
  const lv = s.level;
  if (lv <= 0) return 'fade';
  if (lv === 1) return fresh<Destroy>('destroy', [['fade', 3], ['crush', 2], ['shatter', v >= 3 ? 2 : 1]]);
  return fresh<Destroy>('destroy', [
    ['shatter', 4],
    ['disintegrate', 3],
    ['knockout', 2.5],
    ['crush', 1],
    ['burn', 2],
    ['explode', v >= 5 ? 4 : 1.5],
    ['vaporize', 1.5],
    ['slice', 2],
  ]);
}

async function destroyCaptured(s: MoveScene, style: Destroy): Promise<void> {
  const v = s.captured;
  if (!v || v.destroyed) return;
  const { fx } = s;
  // The piece that takes stays in front of what is left of the other one.
  const own = s.view;
  if (!own.destroyed && own.zIndex < 49) {
    own.zIndex = 49;
    void clock.wait(1400).then(() => {
      if (!own.destroyed && own.zIndex === 49) own.zIndex = 10;
    });
  }
  const at = { x: v.x, y: v.y };
  const dir = { x: Math.sign(at.x - s.from.x) || 0, y: Math.sign(at.y - s.from.y) || -1 };
  const cols = colors(s);
  switch (style) {
    case 'fade':
      await s.board.fadeOut(v, 160);
      break;
    case 'shatter':
      fx.sfx('stage-rubble', { gain: 0.75 });
      fx.shatter(v, 1, dir);
      fx.burst(at, 'sparks', cols, 0.8);
      break;
    case 'disintegrate':
      fx.sfx('reverse', { gain: 0.4, rate: 1.4, hitIn: 260 });
      void fx.disintegrate(v, { x: dir.x || 1, y: -0.7 });
      break;
    case 'knockout':
      fx.sfx('punch', { gain: 0.8 });
      fx.kick(dir.x * fx.sq * 0.25, dir.y * fx.sq * 0.25);
      void fx.knockOut(v, dir);
      break;
    case 'crush':
      fx.sfx('slam', { gain: 0.6 });
      fx.sfx('stage-rubble', { gain: 0.6, rate: 0.9 });
      void fx.crush(v);
      fx.burst(at, 'debris', [0x6b5a45, 0x3b3128, 0xcab89a], 0.8);
      break;
    case 'burn':
      fx.sfx('stage-ignite', { gain: 0.6, rate: 1.1 });
      void fx.burn(v);
      break;
    case 'explode':
      fx.sfx('explosion', { gain: 0.85 });
      fx.sfx('stage-rubble', { gain: 0.5, delay: 60 });
      fx.shatter(v, 1.6, dir, 0xff9a3a);
      fx.burst(at, 'sparks', [0xffc04d, 0xff7a2a, 0xffffff], 1.4);
      fx.burst(at, 'smoke', [], 1);
      fx.burst(at, 'glow', [0xffb347], 1);
      void fx.shockwave(at, { amplitude: fx.sq * 0.4, dur: 650 });
      fx.shake(0.55);
      break;
    case 'vaporize':
      fx.sfx('zap', { gain: 0.8 });
      void fx.pieceFlash(v, 0xffffff, 120);
      fx.burst(at, 'glow', cols, 1.2);
      fx.burst(at, 'electric', cols, 1);
      await clock.anim(160, (k) => {
        if (!v.destroyed) {
          v.alpha = 1 - k;
          v.scale.set(1 + k * 0.4, 1 - k * 0.9);
        }
      }, E.inQuad);
      if (!v.destroyed) v.destroy({ children: true });
      break;
    case 'slice': {
      fx.sfx('metal', { gain: 0.8 });
      const a = rand(-0.8, 0.8);
      const len = fx.sq * 1.6;
      void fx.beam({ x: at.x - Math.cos(a) * len, y: at.y - Math.sin(a) * len }, { x: at.x + Math.cos(a) * len, y: at.y + Math.sin(a) * len }, 0xffffff, 260, 0.08);
      await clock.wait(50);
      fx.slice(v, a, dir);
      break;
    }
  }
}

/** Every piece type lands with its own signature. */
function signatureLanding(s: MoveScene): void {
  const { fx } = s;
  const lv = s.level;
  if (lv < 2) return;
  const pw = 0.5 + lv * 0.15;
  switch ((s.facts.promotion ?? s.facts.piece) as string) {
    case 'n':
      fx.burst(s.to, 'electric', [0x9fe6ff, 0xffffff], pw);
      fx.sfx('zap', { gain: 0.35 + lv * 0.05 });
      if (lv >= 3 && chance(0.5)) {
        fx.sfx('stage-bolt', { gain: 0.45, rate: 1.1 });
        void fx.lightning({ x: s.to.x, y: s.to.y - fx.sq * 3 }, s.to, 0x9fe6ff, 220);
      }
      break;
    case 'r':
      fx.kick(0, fx.sq * 0.12 * lv);
      fx.shake(0.15 + lv * 0.07);
      fx.burst(s.to, 'debris', [0x6b5a45, 0x3b3128, 0xcab89a], pw);
      void fx.ring(s.to, 0xcab89a, 2.2 + lv * 0.3, 520, 0.16);
      fx.sfx('slam', { gain: 0.35 + lv * 0.08 });
      break;
    case 'b':
      void fx.beam(s.from, s.to, 0xfff2c8, 420, 0.07);
      fx.burst(s.to, 'rays', [0xfff2c8, 0xffffff], pw * 0.8);
      fx.sfx('metal', { gain: 0.25 + lv * 0.05 });
      break;
    case 'q':
      fx.burst({ x: s.to.x, y: s.to.y - fx.sq * 0.35 }, 'stars', [0xf5b83d, 0xffe08a, 0xffffff], pw);
      fx.sfx('chime', { gain: 0.2 + lv * 0.05 });
      if (lv >= 3) void fx.pieceFlash(s.view, 0xf5b83d, 360);
      break;
    case 'p':
      fx.burst(s.to, 'dust', [0xd8c7a8], pw * 0.8);
      fx.sfx('punch', { gain: 0.2 + lv * 0.04 });
      break;
    case 'k':
      fx.sfx('heartbeat', { gain: 0.45 + lv * 0.05 });
      void fx.vignettePulse(0.4 + lv * 0.05, 600, 0x4a0000);
      break;
  }
}

export async function impact(s: MoveScene): Promise<void> {
  const { fx, facts } = s;
  const lv = s.level;
  const cap = !!s.captured;
  const big = cap && VALUE[facts.captured ?? 'p'] >= 5;
  // Base board sound.
  if (facts.isCastle) fx.sfx('castle');
  else if (facts.promotion) fx.sfx('promote');
  else if (cap) fx.sfx('capture');
  else fx.sfx('move');
  if (facts.isCheck && !facts.isMate) fx.sfx('check', { gain: 0.8, delay: 30 });

  const track = s.cam;
  try {
    const destroyP = cap ? destroyCaptured(s, chooseDestroy(s)) : Promise.resolve();
    if (lv <= 0) {
      if (cap) fx.burst(s.to, 'dust', [], 0.4);
      await destroyP;
      return;
    }
    if (!s.view.destroyed) void fx.land(s.view, 0.18 + lv * 0.04);
    fx.burst(s.to, 'dust', [], 0.5 + lv * 0.15);
    signatureLanding(s);
    if (lv >= 2) {
      const light = lightOf(s);
      // Dark, then all of the light in one frame, then both die away.
      fx.strike(s.to, light, 0.35 + lv * 0.17);
      const lamp = s.lamp;
      s.lamp = undefined;
      if (lamp) {
        lamp.sink();
        void lamp.to(1 + lv * 0.08, 1).then(() => lamp.off(620 + lv * 80));
      } else if (lv >= 3 && !s.view.destroyed) fx.squareLight(s.view, light, { intensity: 0.5, holdMs: 620 });
      fx.kick(0, fx.sq * 0.06 * lv);
      fx.shake(0.12 + lv * 0.06);
      void fx.ring(s.to, colors(s)[0], 1.5 + lv * 0.4, 420);
      if (cap || lv >= 3) fx.sfx(big ? 'boom' : 'impact', { gain: 0.45 + lv * 0.08 });
      // Every big hit stands on a low note.
      if (lv >= 4 && !big) fx.sfx('boom', { gain: 0.35 + lv * 0.05, rate: 0.85 });
    }
    if (lv >= 3) {
      // The brightest frame stands for a blink; longer reads as the picture hanging.
      fx.hitStop(20 + lv * 6);
      // A light, short radial blur: the landing and the piece it takes must stay
      // readable (on a phone a stronger one smears the whole board for two frames).
      void fx.zoomBlur(s.to, 0.05 + lv * 0.012, 200);
      // A zoom pulse on top of the camera (Fx.bump never touches the tracking shot's zoom).
      void fx.bump(0.04 + lv * 0.01, 260);
      // The pre-roll ducked the music for the build-up: the hit releases it.
      fx.audio.unduck(350);
    }
    if (lv >= 4) {
      // In proportion to the board: a fixed 40 px wave swallows a phone's 46 px
      // square, and the piece that just landed shrinks to a dot under it.
      void fx.shockwave(s.to, { amplitude: fx.sq * (0.2 + lv * 0.04), dur: 700 });
      // A mate's finale plays its own impact frames: stacking both blanks the board
      // for about 300 ms right when the mating piece lands.
      if (!facts.isMate && chance(0.35)) void fx.impactFrames(2);
      fx.burst(s.to, chance(0.5) ? 'sparks' : 'rays', colors(s), 1);
    }
    await destroyP;
    // Let the hit land on screen before the camera moves on.
    if (track && lv >= 3) await fx.wait(150);
  } finally {
    track?.stop();
    s.cam = undefined;
    s.lamp?.off(260);
    s.lamp = undefined;
  }
}

// ---------------------------------------------------------------------
// Motif reveals
// ---------------------------------------------------------------------

function motif(s: MoveScene, ...types: MotifType[]): MotifHit | undefined {
  return s.facts.motifs.find((m) => types.includes(m.type));
}

/**
 * The fork as one picture: the board goes dark, and in a single frame the
 * attacker's square and the square of everything it attacks are the only lights.
 */
async function forkLamps(s: MoveScene, hit: MotifHit, kind: 'fork' | 'royalFork' | 'familyFork'): Promise<void> {
  const { fx } = s;
  const royal = kind !== 'fork';
  const targets = hit.targets.map((t) => fx.center(t));
  const all = [s.to, ...targets];
  const wide = fitShot(fx, all, royal ? 1.55 : 1.45, { rot: rollFor(fx, s.to, rand(0.03, 0.06) * (chance(0.5) ? 1 : -1)), bars: s.bars });
  fx.audio.duck(0.5, 160);
  fx.sfx('reverse', { gain: 0.5, hitIn: 300 });
  // The push carries on under the light, it does not stop for it.
  void shoot(fx, wide, 520, E.inOutCubic);
  await fx.dim(0.78, 300, E.inOutSine);
  // The pieces of the fork stand above the dark and the light: crisp on their squares.
  const raised = [s.applied.ply.to, ...hit.targets].map((q) => s.board.pieceAt(q)).filter((v): v is PieceView => !!v).map((v) => fx.raise(v));
  const own = fx.lamp(s.applied.ply.to, TEAL);
  void own.to(1.3, 1).then(() => own.to(0.8, 380));
  const lights = hit.targets.map((t) => fx.lamp(t, ALERT));
  for (const l of lights) void l.to(1.35, 1).then(() => l.to(0.85, 380));
  void fx.jolt(s.to, 0.8, 420);
  fx.shake(0.35);
  fx.sfx('impact', { gain: 0.8 });
  fx.sfx('boom', { gain: 0.6, rate: 0.85 });
  if (royal) fx.sfx('braam', { gain: 0.6 });
  for (const t of hit.targets) {
    const v = s.board.pieceAt(t);
    if (v) void fx.recoil(v, s.to, 0.8);
  }
  void fx.danger(targets[0], ALERT, 900, 2);
  await fx.wait(260);
  // Still pushing in while the word stands.
  void shoot(fx, { ...wide, zoom: wide.zoom * 1.05, rot: wide.rot * 0.5 }, 1400, E.outQuad, 1400);
  const { color } = captionColor(s);
  const pos = { y: freeY(fx, all, wide) };
  // No style whose echoes would lie over the lit pieces.
  await fx.caption(cap(s, kind), royal ? freshStyle(['trailer', 'impact', 'split'] as CaptionStyle[]) : freshStyle(AGGRESSIVE.filter((x) => x !== 'stack')), { color, accent: ALERT, hold: royal ? 700 : 480, y: pos.y });
  own.off(380);
  for (const l of lights) l.off(380);
  void fx.dim(0, 380).then(() => raised.forEach((down) => down()));
  fx.audio.unduck(400);
}

/**
 * A line as one picture: the board goes dark, the pieces that hold the line
 * stand lit, and in a single frame the light jumps from one to the other. Used
 * for checks (a bolt to the king), pins, skewers and discovered attacks (a beam).
 */
async function lineLamps(s: MoveScene, o: { from: string[]; to: string[]; through?: string[]; link: 'bolt' | 'beam'; hue: number; key: CaptionKey; styles: CaptionStyle[]; size?: number; braam?: boolean }): Promise<void> {
  const { fx } = s;
  const holders = [...new Set(o.from)], hits = [...new Set(o.to)], between = (o.through ?? []).filter((q) => !holders.includes(q) && !hits.includes(q));
  const at = (q: string) => fx.center(q);
  const main = at(hits[0]);
  const wide = fitShot(fx, [...holders, ...between, ...hits].map(at), 1.5, { rot: rollFor(fx, main, rand(0.03, 0.06) * (chance(0.5) ? 1 : -1)), bars: s.bars });
  fx.audio.duck(0.5, 140);
  fx.sfx('reverse', { gain: 0.5, hitIn: 330 });
  void shoot(fx, wide, 480, E.inOutCubic);
  // The one that strikes is lit first; the rest of the board sinks into the night.
  const own = holders.map((q) => fx.lamp(q, o.hue));
  for (const l of own) void l.to(0.75, 260, E.inQuad);
  await fx.dim(0.78, 250, E.inOutSine);
  const raised = [...holders, ...between, ...hits].map((q) => s.board.pieceAt(q)).filter((v): v is PieceView => !!v).map((v) => fx.raise(v));
  await fx.wait(80);
  const lights = hits.map((q) => fx.lamp(q, ALERT));
  const dimly = between.map((q) => fx.lamp(q, o.hue));
  for (const l of own) void l.to(1.4, 1).then(() => l.to(0.8, 380));
  for (const l of lights) void l.to(1.4, 1).then(() => l.to(0.9, 380));
  for (const l of dimly) void l.to(0.6, 1).then(() => l.to(0.4, 380));
  for (const [i, q] of holders.entries()) {
    const goal = at(hits[Math.min(i, hits.length - 1)]);
    if (o.link === 'bolt') void fx.lightning(at(q), goal, 0xff5a48, 420);
    else void fx.beam(at(q), goal, o.hue, 900, 0.16);
  }
  void fx.jolt(main, 0.8, 420);
  fx.shake(0.32);
  fx.sfx(o.link === 'bolt' ? 'stage-bolt' : 'metal', { gain: 0.8 });
  fx.sfx('impact', { gain: 0.75 });
  fx.sfx(o.braam ? 'braam' : 'boom', { gain: 0.55, rate: o.braam ? 1 : 0.85 });
  fx.burst(main, 'electric', [0xffffff, ALERT], 1);
  for (const q of hits) {
    const v = s.board.pieceAt(q);
    if (v) void fx.recoil(v, at(holders[0]), 1);
  }
  void fx.danger(main, ALERT, 900, 2);
  await fx.wait(240);
  void shoot(fx, { ...wide, zoom: wide.zoom * 1.05, rot: wide.rot * 0.5 }, 1300, E.outQuad, 1300);
  await fx.caption(cap(s, o.key), freshStyle(o.styles), { color: C.bone, accent: ALERT, hold: 460, size: o.size ?? 0.9, y: freeY(fx, [...holders, ...hits].map(at), wide) });
  for (const l of [...own, ...lights, ...dimly]) l.off(380);
  void fx.dim(0, 380).then(() => raised.forEach((down) => down()));
  fx.audio.unduck(400);
}

async function forkReveal(s: MoveScene, hit: MotifHit, kind: 'fork' | 'royalFork' | 'familyFork'): Promise<void> {
  const { fx } = s;
  const cols = colors(s);
  const targets = hit.targets.map((t) => fx.center(t));
  const royal = kind !== 'fork';
  const variant = fresh<'lamps' | 'freeze' | 'pullback' | 'spot' | 'strobe'>('fork-variant', [
    ['lamps', 6],
    ['freeze', 3],
    ['pullback', 3],
    ['spot', royal ? 3 : 1.5],
    ['strobe', fx.safe ? 0 : 1.5],
  ]);
  if (variant === 'lamps') return forkLamps(s, hit, kind);
  fx.audio.duck(0.55, 160);
  // The light must reach every target, or the beams end in the dark.
  const reach = Math.max(0, ...targets.map((t) => Math.hypot(t.x - s.to.x, t.y - s.to.y) / fx.sq));
  if (variant === 'spot') void fx.spotlightOn(s.to, 0.85, Math.max(1.4, reach + 0.9));
  if (variant === 'freeze') {
    void fx.grade(royal ? 'redkeep' : gradeFor(s), 1500, 1, 80, 300);
    fx.hitStop(40);
  }
  // The attacker and every target in frame (the pull-back variant starts tight on the attacker).
  const all = [s.to, ...targets];
  const rot = rollFor(fx, s.to, rand(-0.05, 0.05));
  const wide = fitShot(fx, all, royal ? 1.55 : 1.4, { rot, bars: s.bars });
  shootHold(fx, variant === 'pullback' ? fitShot(fx, [s.to], royal ? 1.8 : 1.6, { rot, bars: s.bars }) : wide, 260, E.outExpo);
  fx.sfx('impact', { gain: 0.8 });
  fx.shake(0.4);
  const eyesOff = s.view.destroyed ? () => {} : fx.eyeGlow(s.view, royal ? 0xff2a2a : cols[0], { intensity: 1.1 });
  await fx.wait(180);
  if (variant === 'pullback') shootHold(fx, fitShot(fx, all, 1.25, { bars: s.bars }), 380, E.inOutCubic);
  // Beams (or a coach's marker) to every target, one by one.
  const markers = chance(0.35);
  const lights: Lamp[] = [];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    fx.sfx('zap', { gain: 0.55, rate: 1 + i * 0.12 });
    if (markers) {
      void fx.markerArrow(s.applied.ply.to, hit.targets[i], i % 2 ? 0xff9f1c : 0xf03a3a, 1500, s.facts.piece === 'n');
      void fx.markerCircle(hit.targets[i], 0xf03a3a, 1500);
    } else void fx.beam(s.to, t, cols[0], 1100 - i * 120, 0.2);
    // The square lights up when the beam gets there and stays lit until the word is gone.
    const lit = fx.lamp(hit.targets[i], ALERT);
    lit.sink();
    void lit.to(1.25, 60).then(() => lit.to(0.8, 420));
    lights.push(lit);
    const tv = s.board.pieceAt(hit.targets[i]);
    if (tv) void fx.recoil(tv, s.to, 0.8);
    fx.burst(t, 'electric', cols, 0.6);
    if (variant === 'strobe') void fx.flash(i % 2 ? C.white : cols[0], 0.35, 90);
    await fx.wait(170);
  }
  const { color, accent } = captionColor(s);
  const style = royal ? freshStyle(['trailer', 'impact', 'stack', 'split'] as CaptionStyle[]) : freshStyle(AGGRESSIVE);
  const pos = captionPos(s, s.to, wide);
  if (royal) {
    fx.sfx('braam', { gain: 0.75 });
    void fx.godrays(s.to, 1500, 0.5);
    void fx.caption(cap(s, kind), 'outline', { accent: cols[0], hold: 900 });
  }
  await fx.caption(cap(s, kind), style, { color, accent, hold: royal ? 700 : 500, y: style === 'trailer' ? undefined : pos.y });
  // The eye light colors the piece: it goes with the reveal, or a set piece
  // that snapshots the hero next shows it tinted (Fx.reset removes it on a skip).
  eyesOff();
  for (const l of lights) l.off(380);
  fx.audio.unduck(400);
  if (variant === 'spot') void fx.spotlightOff(300);
}

async function lineReveal(s: MoveScene, hit: MotifHit, key: CaptionKey): Promise<void> {
  const { fx } = s;
  const cols = colors(s);
  const lines = (hit.lines.length ? hit.lines : [[hit.focus[0] ?? s.applied.ply.to, hit.targets[0]] as [string, string]]).filter(([a, b]) => !!a && !!b);
  if (lines.length && s.level >= 2 && fresh<'lamps' | 'day'>('line-variant', [['lamps', 5], ['day', 2]]) === 'lamps') {
    return lineLamps(s, { from: lines.map(([a]) => a), to: lines.map(([, b]) => b), through: hit.targets, link: 'beam', hue: TEAL, key, styles: ['slam', 'glitch', 'split', 'stamp'], size: 0.85 });
  }
  fx.sfx('metal', { gain: 0.7 });
  // The whole line in frame: the slider, the piece in front and the one behind.
  const shot = fitShot(fx, [s.to, ...lines.flat().map((q) => fx.center(q)), ...hit.targets.map((t) => fx.center(t))], 1.3, { bars: s.bars });
  shootHold(fx, shot, 300, E.outExpo);
  const markers = chance(0.4);
  for (const [a, b] of lines) {
    if (markers) void fx.markerArrow(a, b, 0x3a8dff, 1400);
    else void fx.beam(fx.center(a), fx.center(b), cols[0], 1100, 0.14);
  }
  if (markers) for (const t of hit.targets) void fx.markerCircle(t, 0xf03a3a, 1400);
  for (const t of hit.targets) void fx.squareFlash(t, cols[0], 900, 0.45);
  if (chance(0.5)) void fx.grade(gradeFor(s), 1100, 0.8);
  const { color, accent } = captionColor(s);
  await fx.caption(cap(s, key), freshStyle(['slam', 'stack', 'glitch', 'split', 'stamp'] as CaptionStyle[]), { color, accent, hold: 450, size: 0.85, y: captionPos(s, s.to, shot).y });
}

async function checkReveal(s: MoveScene, kind: 'check' | 'doubleCheck' | 'discoveredCheck'): Promise<void> {
  const { fx } = s;
  const kingSq = kingSquareOf(s, s.mover === 'w' ? 'b' : 'w');
  const kp = kingSq ? fx.center(kingSq) : s.to;
  const strong = kind !== 'check' || s.level >= 3;
  const givers = (motif(s, 'double-check', 'discovered-check', 'check')?.lines ?? []).filter(([, b]) => b === kingSq).map(([a]) => a);
  if (strong && kingSq && givers.length && s.level >= 2 && fresh<'lamps' | 'day'>('check-variant', [['lamps', 6], ['day', 2]]) === 'lamps') {
    fx.sfx('heartbeat', { gain: 0.7 });
    return lineLamps(s, { from: givers, to: [kingSq], link: 'bolt', hue: TEAL, key: kind, styles: ALARM, braam: kind === 'doubleCheck' });
  }
  void fx.vignettePulse(0.75, 700, 0x5a0000);
  fx.sfx('heartbeat', { gain: 0.8 });
  if (strong && chance(0.45)) void reticle(fx, kp, kind === 'doubleCheck' ? 'DOUBLE LOCK: KING' : 'TARGET LOCKED: KING', 1400);
  const eyesOff = strong && !s.view.destroyed ? fx.eyeGlow(s.view, 0xff2a2a, { intensity: 1 }) : () => {};
  // Lasers only from the pieces that really give check: a discovered check's
  // focus also lists the piece that moved away, which does not attack the king.
  const hit = motif(s, 'double-check', 'discovered-check', 'check');
  const rays = (hit?.lines ?? []).filter(([, b]) => b === kingSq);
  let shot: Shot | undefined;
  if (strong) {
    fx.sfx(kind === 'doubleCheck' ? 'braam' : 'metal', { gain: 0.7 });
    // The king and whoever checks it, both in frame (a beam from off screen means nothing).
    shot = fitShot(fx, [kp, ...rays.map(([a]) => fx.center(a))], 1.4, { rot: rollFor(fx, kp, rand(-0.06, 0.06)), bars: s.bars });
    shootHold(fx, shot, 300, E.outExpo);
    void fx.grade(chance(0.5) ? 'redkeep' : 'blood', 900, 0.9);
    const beams = chance(0.3);
    for (const [a] of rays) {
      if (beams) void fx.beam(fx.center(a), kp, C.red, 900, 0.16);
      else void fx.lane(fx.center(a), kp, ALERT, 760);
    }
    if (kind === 'doubleCheck') void fx.flash(C.red, 0.3, 260);
  } else {
    void fx.bump(0.035, 240);
    for (const [a] of rays) void fx.lane(fx.center(a), kp, ALERT, 520, 0.6);
  }
  // The light reaches the king and he feels it: his square burns red, he is
  // thrown back and rocks to rest.
  const kv = kingSq ? s.board.pieceAt(kingSq) : undefined;
  if (kv) {
    fx.squareLight(kv, ALERT, { intensity: strong ? 1.1 : 0.8, holdMs: strong ? 1100 : 520 });
    void fx.recoil(kv, rays[0] ? fx.center(rays[0][0]) : s.to, strong ? 1.1 : 0.7);
    void fx.pieceFlash(kv, C.red, 400);
  }
  if (strong) void fx.danger(kp, ALERT, 820, 2);
  void fx.ring(kp, C.red, 2.4, 520, 0.1);
  if (s.level >= 2 || kind !== 'check') {
    await fx.caption(cap(s, kind), pick(strong ? ALARM : ['pop', 'slam'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: strong ? 450 : 300, size: strong ? 0.9 : 0.7, y: captionPos(s, kp, shot).y });
  } else {
    await fx.wait(250);
  }
  eyesOff();
}

function kingSquareOf(s: MoveScene, color: Color): string | null {
  for (const [sq, v] of s.board.pieces) if (v.type === 'k' && v.color === color) return sq;
  return null;
}

async function promotionReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  const under = s.facts.promotion !== 'q';
  const cols = under ? SCHEMES.violet : SCHEMES.gold;
  fx.sfx(under ? 'glitch' : 'chime', { gain: 0.8 });
  // The rest of the board goes dark: the column of light is all there is.
  const night = lv2(s);
  if (night) void fx.dim(0.66, 320, E.inOutSine);
  const lamp = fx.lamp(s.applied.ply.to, cols[0]);
  void lamp.to(0.8, 220);
  void fx.pillar(s.to, cols[0], 1200, 1.3);
  const shot = fitShot(fx, [s.to], 1.5, { bars: s.bars });
  shootHold(fx, shot, 420, E.outExpo);
  fx.burst(s.to, 'magic', cols, 1.2);
  await fx.wait(250);
  if (!s.view.destroyed && s.facts.promotion) {
    s.board.promote(s.view, s.facts.promotion);
    void fx.pieceFlash(s.view, 0xffffff, 420);
  }
  fx.sfx(under ? 'glitch' : chance(0.6) ? 'choir' : 'gong', { gain: 0.7 });
  fx.burst(s.to, 'stars', cols, 1.2);
  void fx.ring(s.to, cols[0], 3, 600);
  void fx.sweep(cols[0], 700, 0.45);
  const stopAura = fx.aura(s.view, cols[0], 3, true);
  const down = night && !s.view.destroyed ? fx.raise(s.view) : () => {};
  void lamp.to(1.5, 1).then(() => lamp.to(0.8, 420));
  await fx.caption(cap(s, under ? 'underpromotion' : 'promotion'), under ? freshStyle(PLAYFUL) : freshStyle(['trailer', 'slam', 'split'] as CaptionStyle[]), { color: under ? C.bone : C.gold, accent: cols[0], hold: 600, y: captionPos(s, s.to, shot).y });
  // Off with the reveal: a set piece that snapshots the piece next would show the glow.
  stopAura();
  lamp.off(380);
  if (night) void fx.dim(0, 380).then(down);
}

/** Big enough for the board to go dark for it. */
const lv2 = (s: MoveScene): boolean => s.level >= 2;

async function castleReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  fx.sfx('whoosh', { gain: 0.5 });
  const kp = s.to;
  const rp = s.rook ? { x: s.rook.x, y: s.rook.y } : kp;
  const mid = { x: (kp.x + rp.x) / 2, y: (kp.y + rp.y) / 2 };
  void fx.ring(mid, C.ice, 2.2, 600, 0.08);
  fx.burst(mid, 'magic', SCHEMES.ice, 0.6);
  if (s.level >= 2) await fx.caption(cap(s, 'castle'), freshStyle(['whisper', 'subtitle', 'pop'] as CaptionStyle[]), { color: C.bone, accent: C.ice, hold: 400, size: 0.8 });
}

async function enPassantReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  fx.sfx('record-scratch', { gain: 0.5 });
  void fx.halftone(700);
  await fx.caption(cap(s, 'enPassant'), freshStyle(['type', 'pop', 'stamp'] as CaptionStyle[]), { color: C.bone, accent: C.gold, hold: 600 });
}

async function sacrificeReveal(s: MoveScene, hit: MotifHit): Promise<void> {
  const { fx } = s;
  // The offered piece is not always the one that moved (a piece can be left
  // hanging on purpose): light the offer, and show who can take it.
  const sq = hit.targets[0] ?? s.applied.ply.to;
  const at = fx.center(sq);
  const offered = s.board.pieceAt(sq) ?? (s.view.destroyed ? undefined : s.view);
  const taker = hit.lines.find(([, b]) => b === sq)?.[0];
  const tp = taker ? fx.center(taker) : null;
  const queen = (offered?.type ?? s.facts.piece) === 'q';
  fx.audio.lowpass(500, 200);
  fx.sfx('reverse', { gain: 0.7, hitIn: 390 });
  void fx.grade(chance(0.5) ? 'noir' : 'redkeep', 1400, 1);
  const shot = fitShot(fx, tp ? [at, tp] : [at], 1.45, { rot: rollFor(fx, at, rand(-0.05, 0.05)), bars: s.bars });
  shootHold(fx, shot, 400, E.outCubic);
  const reach = tp ? Math.hypot(tp.x - at.x, tp.y - at.y) / fx.sq : 0;
  void fx.spotlightOn(at, 0.7, clamp(reach + 0.9, 1.6, 4.5));
  const stop = offered && !offered.destroyed ? fx.aura(offered, colors(s)[0], 2.5, true) : () => {};
  if (taker) {
    const tv = s.board.pieceAt(taker);
    void fx.markerArrow(taker, sq, 0xf03a3a, 1500, tv?.type === 'n');
    if (tv) void fx.throb(tv, 0.16, 420, 2);
  }
  await fx.wait(380);
  fx.audio.openFilter(80);
  fx.sfx('boom', { gain: 0.8 });
  fx.shake(0.4);
  await fx.caption(cap(s, queen ? 'queenSac' : 'sacrifice'), freshStyle(['trailer', 'stack', 'whisper', 'impact'] as CaptionStyle[]), { color: C.bone, accent: colors(s)[0], hold: 600, y: captionPos(s, at, shot).y });
  void fx.spotlightOff(300);
  stop();
}

async function queenCaptureReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  fx.sfx('braam', { gain: 0.7 });
  void fx.grade('mono', 1200, 1);
  const shot = fitShot(fx, [s.to], 1.45, { rot: rollFor(fx, s.to, rand(-0.06, 0.06)), bars: s.bars });
  shootHold(fx, shot, 300, E.outExpo);
  // What is left of her lies in the only light there is.
  const lamp = fx.lamp(s.applied.ply.to, C.gold);
  void lamp.to(0.9, 200);
  void fx.dim(0.62, 420, E.inOutSine);
  const down = s.view.destroyed ? () => {} : fx.raise(s.view);
  void fx.godrays(null, 1300, 0.3, rand(15, 40));
  await fx.caption(cap(s, 'queenCapture'), freshStyle(['trailer', 'slam', 'stack', 'split'] as CaptionStyle[]), { color: C.bone, accent: C.gold, hold: 650, y: captionPos(s, s.to, shot).y });
  lamp.off(420);
  void fx.dim(0, 420).then(down);
}

async function smallTag(s: MoveScene, key: CaptionKey, color = C.bone, accent = C.gold): Promise<void> {
  await s.fx.caption(cap(s, key), freshStyle(['pop', 'whisper', 'subtitle'] as CaptionStyle[]), { color, accent, hold: 420, size: 0.75, y: captionPos(s, s.to).y });
}

/** Pick and play the motif reveal for this move. */
export async function motifReveal(s: MoveScene): Promise<void> {
  const { facts } = s;
  const lv = s.level;
  if (lv <= 0) return;
  const f = (t: MotifType) => motif(s, t);
  if (facts.isMate) return; // finale handles it
  const royal = f('royal-fork');
  const family = f('family-fork');
  const fork = f('fork');
  if (royal && lv >= 2) return forkReveal(s, royal, 'royalFork');
  if (family && lv >= 2) return forkReveal(s, family, 'familyFork');
  if (f('double-check') && lv >= 1) return checkReveal(s, 'doubleCheck');
  if (facts.promotion && lv >= 1) return promotionReveal(s);
  if (fork && lv >= 2) return forkReveal(s, fork, 'fork');
  const sac = f('sacrifice');
  if (sac && lv >= 3) return sacrificeReveal(s, sac);
  if (f('queen-capture') && lv >= 2) return queenCaptureReveal(s);
  if (f('discovered-check') && lv >= 1) return checkReveal(s, 'discoveredCheck');
  const skewer = f('skewer');
  if (skewer && lv >= 2) return lineReveal(s, skewer, 'skewer');
  const pin = f('absolute-pin') ?? f('pin');
  if (pin && lv >= 2) return lineReveal(s, pin, 'pin');
  const disc = f('discovered-attack');
  if (disc && lv >= 2) return lineReveal(s, disc, 'discovered');
  if (facts.isCheck) return checkReveal(s, 'check');
  if (f('en-passant')) return enPassantReveal(s);
  if (facts.isCastle) return castleReveal(s);
  if (f('mate-threat') && lv >= 2) {
    const ks = kingSquareOf(s, s.mover === 'w' ? 'b' : 'w');
    if (ks && chance(0.6)) void reticle(s.fx, s.fx.center(ks), 'MATE THREAT', 1500);
    s.fx.sfx('tick-tock', { gain: 0.7 });
    void s.fx.vignettePulse(0.6, 900, 0x200000);
    return smallTag(s, 'mateThreat', C.bone, C.red);
  }
  if (f('first-blood') && lv >= 2) return smallTag(s, 'firstBlood', C.bone, C.red);
  if (f('desperado') && lv >= 2) return smallTag(s, 'desperado');
  if (f('passed-pawn') && lv >= 2) {
    s.fx.sfx('riser', { gain: 0.4, hitIn: 500 });
    return smallTag(s, 'passedPawn');
  }
  if (f('king-walk') && lv >= 2) return smallTag(s, 'kingWalk');
  if (f('attack-queen') && lv >= 3) return smallTag(s, 'attackQueen', C.bone, C.red);
  if (s.captured && VALUE[facts.captured ?? 'p'] >= 5 && lv >= 3) {
    return s.fx.caption(cap(s, 'bigCapture'), freshStyle(AGGRESSIVE), { ...captionColor(s), hold: 400, size: 0.85, y: captionPos(s, s.to).y });
  }
  if (lv >= 4) {
    return s.fx.caption(cap(s, 'hype'), freshStyle(AGGRESSIVE), { ...captionColor(s), hold: 450, y: captionPos(s, s.to).y });
  }
}

// ---------------------------------------------------------------------
// Pre-roll for big moves (before the piece travels)
// ---------------------------------------------------------------------

export async function preRoll(s: MoveScene): Promise<void> {
  const { fx } = s;
  const lv = s.level;
  if (lv < 3) return;
  // An intro card just played the build-up: a second one only delays the move.
  if (s.introPlayed) {
    s.pre = 'none';
    return;
  }
  const variant = fresh<PreRollKind>('preroll', [
    ['letterbox', 3],
    ['spot', 2],
    ['zoom', 3],
    ['tension', lv >= 4 ? 2 : 0.5],
    ['none', 1],
    ['black', lv >= 5 ? 3.5 : lv >= 4 ? 1.2 : 0],
    ['predrop', lv >= 4 ? 2.5 : 0.6],
    ['crash3', lv >= 3 ? 2 : 0],
  ]);
  s.pre = variant;
  // Every pre-roll frames the whole move (the mover, where it lands, what it
  // takes): the travel that follows plays in view instead of the camera
  // climbing after the piece.
  const moveShot = (zoom: number, rot = 0) => fitShot(fx, movePoints(s), zoom, { rot, bars: s.bars });
  if (variant === 'black') {
    // The card plays before the piece moves; the cut back lands on the move, already framed
    // and already in the dark: the only light that comes on is the one of the landing.
    await blackCut(fx, undefined, 460, () => {
      cutTo(fx, moveShot(1.3));
      void fx.dim(0.34, 0);
    }, 0);
    return;
  }
  if (variant === 'predrop') {
    // Hold: a push onto the move, color drains, the music sinks under a riser. Release on the move.
    fx.audio.lowpass(320, 500);
    fx.sfx('riser', { gain: 0.55, hitIn: 420 });
    void fx.grade('mono', 900, 0.6, 350, 200);
    void fx.vignetteTo(0.5, 400);
    await shoot(fx, moveShot(1.3, rand(-0.04, 0.04)), 420, E.inOutQuad);
    fx.audio.openFilter(15);
    void fx.flash(0xffffff, 0.45, 110);
    fx.shake(0.45);
    void fx.vignetteTo(0, 200);
    return;
  }
  if (variant === 'crash3') {
    // Three hard punch-ins on the mover: wide, medium, extreme close-up. Each one
    // lands already moving and keeps pushing, so the next cut catches the camera
    // in motion; the approach then flies back out to the whole move. Only the
    // last one flashes: more would be a strobe.
    for (const [i, z] of [1.35, 1.8, 2.4].entries()) {
      const shot = fitShot(fx, [s.from], z, { pad: 0.6 });
      cutTo(fx, shot);
      fx.shake(0.25);
      if (i === 2) void fx.flash(0xffffff, 0.3, 90);
      fx.sfx('impact', { gain: 0.5 + i * 0.15, rate: 0.9 + i * 0.12 });
      await shoot(fx, { ...shot, zoom: shot.zoom * 1.07 }, 150, E.linear);
    }
    return;
  }
  fx.audio.duck(0.4, 200);
  if (variant === 'letterbox' || lv >= 4) {
    s.bars = true;
    void fx.letterbox(true, 260);
  }
  if (variant === 'spot') await fx.spotlightOn(s.from, 0.75, 1.5, 180);
  if (variant === 'zoom') await shoot(fx, moveShot(1.25 + lv * 0.04, rollFor(fx, s.from, rand(-0.05, 0.05))), 280, E.outExpo);
  if (variant === 'tension') {
    fx.sfx('heartbeat', { gain: 0.9 });
    // A pulse, not a held vignette: the corners (where the piece may land) stay lit.
    void fx.vignettePulse(0.55, 900);
    await shoot(fx, moveShot(1.35), 320, E.inOutCubic);
  }
  if ((variant === 'letterbox' || variant === 'none') && s.bars) void shoot(fx, moveShot(1), 260, E.outCubic);
  // No word here: the move starts at once, and a caption over the board would
  // sit on the piece as it leaves (captions draw under the bars, so the bar is no place either).
  // A beat, not a pause: the piece leaves almost at once.
  await fx.wait(lv >= 4 ? 90 : 40);
  // The light was on the mover: let it go as the piece leaves, never into the dark.
  if (variant === 'spot') void fx.spotlightOff(160);
}

// ---------------------------------------------------------------------
// Verdict reveals (arrive later from the engine)
// ---------------------------------------------------------------------

export interface VerdictScene {
  fx: Fx;
  board: BoardView;
  verdict: MoveVerdict;
  facts: MoveFacts;
  view?: PieceView;
  at: Pt;
  scheme: SchemeName;
  level: number;
}

function label(fx: Fx, cls: Classification): string {
  const tr: Record<Classification, string> = {
    brilliant: 'MUHTEŞEM', great: 'HARİKA', best: 'EN İYİ', excellent: 'MÜKEMMEL', good: 'İYİ', book: 'KİTAP',
    inaccuracy: 'KUSURLU', mistake: 'HATA', blunder: 'BÜYÜK HATA', miss: 'KAÇIRILDI', forced: 'ZORUNLU',
  };
  const en: Record<Classification, string> = {
    brilliant: 'BRILLIANT', great: 'GREAT MOVE', best: 'BEST MOVE', excellent: 'EXCELLENT', good: 'GOOD', book: 'BOOK',
    inaccuracy: 'INACCURACY', mistake: 'MISTAKE', blunder: 'BLUNDER', miss: 'MISS', forced: 'FORCED',
  };
  const lang = fx.captionLang === 'mix' ? (chance(0.5) ? 'tr' : 'en') : fx.captionLang;
  return (lang === 'tr' ? tr : en)[cls];
}

export async function verdictReveal(v: VerdictScene): Promise<void> {
  const { fx, verdict } = v;
  const cls = verdict.classification;
  const col = CLASS_COLOR[cls];
  switch (cls) {
    case 'brilliant': {
      fx.audio.duck(0.7, 100);
      // Sparks run together on the piece while the board goes dark, then the light.
      fx.sfx('reverse', { gain: 0.55, hitIn: 380 });
      void fx.gather(v.at, SCHEMES.teal, 400);
      void shoot(fx, fitShot(fx, [v.at], 1.25, { bars: true }), 420, E.inQuad);
      await fx.dim(0.7, 380, E.inOutSine);
      fx.strike(v.at, col, 1.2);
      fx.sfx('sparkle', { gain: 0.9 });
      fx.sfx(chance(0.5) ? 'choir' : 'boom', { gain: 0.8, delay: 80 });
      void fx.letterbox(true, 260);
      void shoot(fx, fitShot(fx, [v.at], 1.5, { rot: rollFor(fx, v.at, rand(-0.06, 0.06)), bars: true }), 380, E.outExpo);
      void fx.grade('tealkeep', 1900, 1);
      void fx.godrays(v.at, 1900, 0.6);
      fx.burst(v.at, 'magic', SCHEMES.teal, 1.6);
      fx.burst(v.at, 'stars', SCHEMES.teal, 1.2);
      void fx.ring(v.at, col, 3.5, 700);
      void fx.pillar(v.at, col, 1500, 1.4);
      void fx.sweep(col, 900, 0.55);
      const stop = v.view && !v.view.destroyed ? fx.aura(v.view, col, 3.5) : () => {};
      const eyesOff = v.view && !v.view.destroyed ? fx.eyeGlow(v.view, 0x2ef2d8, { intensity: 1.2 }) : () => {};
      await fx.bigBadge('brilliant', label(fx, 'brilliant'), 750);
      await fx.caption(cap({ fx }, 'brilliant'), freshStyle(['trailer', 'stack', 'split'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 500 });
      fx.audio.unduck(500);
      // Lights off with the reveal: the set piece that may follow snapshots the piece.
      stop();
      eyesOff();
      break;
    }
    case 'great': {
      fx.sfx('chime', { gain: 0.8 });
      void fx.flash(col, 0.35, 220);
      void shoot(fx, fitShot(fx, [v.at], 1.3), 320, E.outExpo);
      fx.burst(v.at, 'stars', SCHEMES.ice, 1);
      void fx.ring(v.at, col, 2.6, 550);
      const eyesOff = v.view && !v.view.destroyed ? fx.eyeGlow(v.view, 0x6fa8ff, { intensity: 1 }) : () => {};
      await fx.bigBadge('great', label(fx, 'great'), 520);
      eyesOff();
      break;
    }
    case 'blunder': {
      const style = fresh<'tape' | 'scratch' | 'freeze'>('blunder-style', [['tape', 3], ['scratch', 3], ['freeze', 2]]);
      if (style === 'tape') {
        fx.audio.music.tapeStop(650);
        void fx.speed(0.25, 500);
      } else {
        fx.sfx('record-scratch', { gain: 0.9 });
        fx.audio.duck(1, 120);
      }
      void fx.grade(chance(0.5) ? 'mono' : 'bleach', 1800, 1);
      void shoot(fx, fitShot(fx, [v.at], 1.55, { rot: rollFor(fx, v.at, rand(-0.08, 0.08)) }), 480, E.outExpo);
      if (style === 'freeze') {
        fx.hitStop(260);
        void fx.oldFilm(1400);
      } else {
        void fx.vhs(1200, 0.8);
      }
      await fx.wait(300);
      void fx.speed(1, 200);
      fx.sfx('boom', { gain: 0.9, rate: 0.8 });
      if (v.view && !v.view.destroyed) void fx.pieceFlash(v.view, C.red, 600);
      void fx.squareFlash(v.facts.to, C.red, 1200, 0.6);
      if (chance(0.35)) await ribbons(fx, 'BLUNDER', 1500, 0xff3b2f, 0x0a0908);
      else await fx.caption(cap({ fx }, 'blunder'), freshStyle(['stamp', 'glitch', 'type', 'impact', 'words'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: 650 });
      fx.audio.unduck(600);
      if (style === 'tape') fx.audio.music.resume(900);
      break;
    }
    case 'mistake': {
      fx.sfx('reverse', { gain: 0.5, hitIn: 220 });
      void fx.grade('bleach', 900, 0.6);
      void fx.bump(0.05, 280);
      await fx.caption(cap({ fx }, 'mistake'), freshStyle(['pop', 'type', 'stamp'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 450, size: 0.8 });
      break;
    }
    case 'miss': {
      fx.sfx('reverse', { gain: 0.5, hitIn: 220 });
      void fx.grade('sepia', 900, 0.6);
      await fx.caption(cap({ fx }, 'miss'), freshStyle(['whisper', 'type', 'pop'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 450, size: 0.8 });
      break;
    }
    default:
      break;
  }
  await revealMateHint(fx, verdict);
}

export async function revealMateHint(fx: Fx, verdict: MoveVerdict): Promise<void> {
  const cls = verdict.classification;
  if (verdict.mateFound && verdict.mateFound >= 2 && verdict.mateFound <= 7 && cls !== 'blunder' && cls !== 'mistake') {
    fx.sfx('tick-tock', { gain: 0.7 });
    await fx.counter(cap({ fx }, 'mateFound', { n: verdict.mateFound }), verdict.mateFound, C.gold);
  } else if (verdict.missedMate && cls !== 'brilliant') {
    await fx.caption(cap({ fx }, 'missedMate'), freshStyle(['type', 'whisper'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: 500, size: 0.8 });
  }
}

/** Whether a verdict deserves a full-screen reveal. */
export function verdictIsBig(v: MoveVerdict): boolean {
  return (
    v.classification === 'brilliant' ||
    v.classification === 'great' ||
    v.classification === 'blunder' ||
    v.classification === 'mistake' ||
    v.classification === 'miss' ||
    (!!v.mateFound && v.mateFound >= 2 && v.mateFound <= 7)
  );
}

// ---------------------------------------------------------------------
// Game endings
// ---------------------------------------------------------------------

/**
 * A toppling piece's contact shadow is its child: it would turn with the piece
 * and stand up as a thin dark streak beside it. Keep it off while it falls (and
 * lies there); the board resets it with the piece.
 */
function hideShadow(v: PieceView): void {
  if (!v.shadow.destroyed) v.shadow.alpha = 0;
}

export async function checkmateFinale(s: MoveScene): Promise<void> {
  const { fx, board } = s;
  const loser: Color = s.mover === 'w' ? 'b' : 'w';
  const kSq = kingSquareOf(s, loser);
  const kp = kSq ? fx.center(kSq) : s.to;
  const kv = kSq ? board.pieceAt(kSq) : undefined;
  const smothered = !!motif(s, 'smothered-mate');
  const backRank = !!motif(s, 'back-rank-mate');
  s.bars = true;
  fx.audio.music.tapeStop(900);
  void fx.letterbox(true, 300);
  fx.hitStop(200);
  void fx.impactFrames(3);
  fx.sfx('boom', { gain: 1 });
  fx.sfx(chance(0.5) ? 'gong' : 'braam', { gain: 0.9, delay: 60 });
  if (chance(0.45)) void ribbons(fx, 'CHECKMATE', 2600);
  fx.shake(0.8);
  void fx.shockwave(kp, { amplitude: fx.sq * 0.47, dur: 900 });
  void fx.grade(pick(['redkeep', 'noir', 'mono', 'goldkeep'] as GradeName[]), 3600, 1, 120, 600);
  // On the king, with the mating piece in the shot when it fits a close-up.
  const rot = rollFor(fx, kp, rand(-0.07, 0.07));
  const both = fitShot(fx, [kp, s.to], 1.75, { rot, bars: true });
  const shot = both.zoom >= 1 + 0.4 * (0.35 + 0.65 * fx.I) ? both : fitShot(fx, [kp], 1.75, { rot, bars: true });
  await shoot(fx, shot, 480, E.outExpo);
  // The king topples.
  if (kv && !kv.destroyed) {
    fx.sfx('slam', { gain: 0.8, delay: 300 });
    const dir = chance(0.5) ? 1 : -1;
    await clock.anim(650, (k) => {
      if (kv.destroyed) return;
      kv.rotation = dir * (Math.PI / 2) * k;
      kv.y = kp.y + fx.sq * 0.25 * k;
      hideShadow(kv);
    }, E.outBounce);
    if (!kv.destroyed) fx.burst({ x: kv.x, y: kv.y }, 'dust', [], 1.2);
  }
  fx.sfx('thunder', { gain: 0.6 });
  void fx.godrays(s.to, 2500, 0.7);
  const winnerView = s.view;
  const stop = !winnerView.destroyed ? fx.aura(winnerView, C.gold, 4) : () => {};
  const key: CaptionKey = smothered ? 'smothered' : backRank ? 'backRank' : 'checkmate';
  // The title in the half away from the fallen king, the kind of mate at that half's outer edge.
  const y = captionY(fx, kp, shot);
  const edge = fx.letterboxBar() + fx.H * 0.06;
  if (key !== 'checkmate') void fx.caption(cap(s, key), 'subtitle', { color: C.bone, accent: C.gold, hold: 1600, y: y > fx.H / 2 ? fx.H - edge : edge });
  await fx.caption(cap(s, 'checkmate'), freshStyle(['trailer', 'stack', 'impact'] as CaptionStyle[]), { color: C.bone, accent: C.gold, hold: 1100, size: 1.15, y });
  setTimeout(stop, 2000);
}

export async function drawFinale(fx: Fx, reason: string): Promise<void> {
  fx.audio.music.tapeStop(1100);
  void fx.letterbox(true, 300);
  void fx.grade('mono', 2600, 1);
  fx.sfx('reverse', { gain: 0.6, hitIn: 900 });
  // Nothing to chase: the camera eases back until the whole board sits between the bars.
  void shoot(fx, fitShot(fx, boardCorners(fx), 1, { bars: true }), 900, E.inOutSine, 900);
  const key: CaptionKey = reason === 'stalemate' ? 'stalemate' : 'draw';
  await fx.caption(captionLine(key, fx.captionLang), key === 'stalemate' ? 'glitch' : 'trailer', { color: C.bone, accent: 0x9a958c, hold: 1200 });
}

export async function timeoutFinale(fx: Fx, loserKing: Pt | null): Promise<void> {
  fx.audio.music.tapeStop(700);
  fx.sfx('braam', { gain: 0.8 });
  fx.sfx('slam', { gain: 0.7 });
  void fx.letterbox(true, 300);
  void fx.grade('blood', 2400, 1);
  const shot = loserKing ? fitShot(fx, [loserKing], 1.5, { rot: rollFor(fx, loserKing, rand(-0.07, 0.07)), bars: true }) : undefined;
  if (shot) shootHold(fx, shot, 480, E.outExpo);
  void fx.vhs(1400, 1);
  await fx.caption(captionLine('timeout', fx.captionLang), freshStyle(['stamp', 'glitch', 'impact'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: 1100, y: loserKing ? captionY(fx, loserKing, shot) : undefined });
}

export async function resignFinale(fx: Fx, loserKing: Pt | null, loserKingView?: PieceView): Promise<void> {
  fx.audio.music.tapeStop(900);
  void fx.letterbox(true, 300);
  void fx.grade('noir', 2600, 1);
  const shot = loserKing ? fitShot(fx, [loserKing], 1.45, { bars: true }) : undefined;
  if (shot) shootHold(fx, shot, 520, E.inOutCubic);
  if (loserKingView && !loserKingView.destroyed) {
    const v = loserKingView;
    const y0 = v.y;
    void clock.anim(800, (k) => {
      if (v.destroyed) return;
      v.rotation = (Math.PI / 2) * k;
      v.y = y0 + fx.sq * 0.25 * k;
      hideShadow(v);
    }, E.outBounce, { delay: 300 });
  }
  fx.sfx('slam', { gain: 0.6, delay: 700 });
  await fx.caption(captionLine('resign', fx.captionLang), freshStyle(['trailer', 'whisper'] as CaptionStyle[]), { color: C.bone, accent: 0x9a958c, hold: 1200, y: loserKing ? captionY(fx, loserKing, shot) : undefined });
}

/** Victory confetti in screen space (after the finale). */
export function celebrate(fx: Fx, color: number): void {
  const L = fx.stage.layout;
  const cols = [color, C.gold, C.bone, 0xffe08a];
  for (let i = 0; i < 3; i++) {
    setTimeout(() => {
      fx.sp.emit({ shape: 'square', x: L.w * (0.2 + i * 0.3), y: L.h * 1.02, count: 70, spread: 30, speed: [600, 1300], angle: -Math.PI / 2, cone: 0.9, life: [1800, 3000], size: [0.1, 0.22], endSize: 1, colors: cols, drag: 1.2, gravity: 700, spin: 12, additive: false, wobble: 90 });
    }, i * 180);
  }
}

// ---------------------------------------------------------------------
// Intro
// ---------------------------------------------------------------------

export async function introSequence(fx: Fx, names: { w: string; b: string }, subtitle: string): Promise<void> {
  const L = fx.stage.layout;
  void fx.letterbox(true, 400);
  cutTo(fx, { ...restShot(fx), zoom: 1.25, rot: rand(-0.06, 0.06) });
  // It peaks as the names come in.
  fx.sfx('riser', { gain: 0.6, hitIn: 1500 });
  // Pull out to the whole board, between the bars (no rank under a bar).
  void shoot(fx, fitShot(fx, boardCorners(fx), 1, { bars: true }), 1500, E.inOutCubic, 1500);
  void fx.godrays(null, 1800, 0.45, 25);
  await fx.wait(400);
  const vs = `${names.w}  ·  ${names.b}`;
  await fx.caption(vs, 'trailer', { color: C.bone, accent: C.gold, hold: 600, sub: subtitle, size: 0.8 });
  fx.sfx('boom', { gain: 0.8 });
  fx.shake(0.35);
  void fx.letterbox(false, 400);
  await fx.caption(captionLine('gameStart', fx.captionLang), freshStyle(['slam', 'split', 'impact'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: 260, sfx: false });
}

export type { Ease };
