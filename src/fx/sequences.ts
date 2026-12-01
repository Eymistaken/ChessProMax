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
import type { Fx, Pt, CaptionStyle, GradeName } from './kit.ts';
import { caption as captionLine, type CaptionKey, PIECE_NAMES } from './captions.ts';
import { clock, E, chance, pick, rand, weighted, type Ease } from './tween.ts';
import { C, CLASS_COLOR, SCHEMES, type SchemeName } from './palette.ts';
import { blackCut, reticle, ribbons } from './shots.ts';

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
}

export type Approach = 'slide' | 'glide' | 'velocity' | 'hop' | 'snap' | 'dash' | 'blink' | 'float';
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

/** Screen position of a world point, nudged so captions don't cover the hero piece. */
function captionPos(s: MoveScene, p: Pt): { x: number; y: number } {
  const sp = s.fx.toScreen(p);
  const L = s.fx.stage.layout;
  const y = sp.y > L.h * 0.5 ? L.h * 0.28 : L.h * 0.72;
  return { x: L.w / 2, y };
}

// ---------------------------------------------------------------------
// Approach (piece travel)
// ---------------------------------------------------------------------

export function chooseApproach(s: MoveScene): Approach {
  const lv = s.level;
  const knight = s.facts.piece === 'n';
  if (lv <= 0) return 'slide';
  if (lv === 1) return fresh<Approach>('approach', [['slide', 6], ['velocity', 2], ['hop', knight ? 3 : 0.5]]);
  if (lv === 2) return fresh<Approach>('approach', [['velocity', 4], ['hop', knight ? 4 : 1], ['snap', 2], ['dash', 2], ['slide', 1]]);
  return fresh<Approach>('approach', [
    ['glide', 3],
    ['velocity', 3],
    ['snap', 3],
    ['hop', knight ? 4 : 1],
    ['dash', 2],
    ['blink', lv >= 4 ? 1.5 : 0.5],
    ['float', lv >= 4 ? 2 : 0.5],
  ]);
}

async function moveRook(s: MoveScene, dur: number): Promise<void> {
  if (!s.rook || !s.applied.rookMove) return;
  await s.board.moveView(s.rook, s.applied.rookMove.to, { dur, ease: E.inOutCubic, lift: 0.4, arc: 0.15 });
}

export async function approach(s: MoveScene, style: Approach): Promise<void> {
  const { fx, board, view } = s;
  const to = s.applied.ply.to;
  const cols = colors(s);
  const dist = Math.hypot(s.to.x - view.x, s.to.y - view.y) / fx.sq;
  const rookP = moveRook(s, style === 'slide' ? 220 : 360);
  switch (style) {
    case 'slide':
      await board.moveView(view, to, { dur: Math.min(260, 140 + dist * 22), ease: E.outCubic, lift: 0.15 });
      break;
    case 'velocity': {
      const stop = fx.trail(view, cols[0], 22, 220, 0.4);
      fx.sfx('swoosh', { gain: 0.6 });
      await board.moveView(view, to, { dur: 420, ease: E.velocity, lift: 0.5 });
      stop();
      break;
    }
    case 'hop': {
      fx.burst(s.from, 'dust', [], 0.6);
      fx.sfx('whoosh', { gain: 0.45, rate: 1.2 });
      await board.moveView(view, to, { dur: 420 + dist * 20, ease: E.inOutCubic, arc: 0.9 + dist * 0.1, lift: 1 });
      break;
    }
    case 'glide': {
      void fx.slowmo(0.35, 160);
      fx.audio.lowpass(700, 300);
      fx.sfxScaled('riser', { gain: 0.5 });
      const stop = fx.trail(view, cols[1] ?? cols[0], 30, 420, 0.35);
      void fx.focus(s.to, 1.35 + s.level * 0.05, 650, E.inOutCubic, { rot: rand(-0.05, 0.05) });
      await board.moveView(view, to, { dur: 520, ease: E.inOutSine, lift: 0.9, arc: 0.25 });
      stop();
      fx.audio.openFilter(120);
      void fx.speed(1, 90);
      break;
    }
    case 'snap': {
      fx.sfx('reverse', { gain: 0.6 });
      void fx.focus(s.to, 1.25, 600, E.inCubic);
      await board.moveView(view, to, { dur: 560, ease: E.snap, lift: 0.8 });
      fx.hitStop(70);
      break;
    }
    case 'dash': {
      const dx = s.to.x - view.x;
      const dy = s.to.y - view.y;
      void fx.whip(-dx * 0.15, -dy * 0.15, 240);
      fx.sfx('swoosh', { gain: 0.8, rate: 1.15 });
      if (fx.on.particles) fx.wp.emit({ shape: 'streak', x: view.x, y: view.y, toX: s.to.x, toY: s.to.y, count: 18, speed: [10, 60], life: [200, 380], size: [0.6, 1.1], colors: [...cols], align: true, angle: Math.atan2(dy, dx), cone: 0.1 });
      await board.moveView(view, to, { dur: 130, ease: E.outExpo, lift: 0.3 });
      break;
    }
    case 'blink': {
      fx.burst({ x: view.x, y: view.y }, 'glow', cols, 1);
      fx.sfx('zap', { gain: 0.6 });
      await clock.anim(120, (k) => (view.alpha = 1 - k), E.inQuad);
      await board.moveView(view, to, { dur: 1 });
      fx.burst(s.to, 'electric', cols, 1);
      void fx.ring(s.to, cols[0], 2.2, 380);
      await clock.anim(110, (k) => (view.alpha = k), E.outQuad);
      break;
    }
    case 'float': {
      fx.sfx('reverse', { gain: 0.55 });
      void fx.focus(s.to, 1.3, 700, E.inOutCubic);
      const start = { x: view.x, y: view.y };
      view.zIndex = 60;
      await clock.anim(360, (k) => {
        view.setLift(k * 1.4);
        view.y = start.y - k * fx.sq * 0.6;
      }, E.outCubic);
      const mid = { x: s.to.x, y: s.to.y - fx.sq * 0.6 };
      await clock.anim(300, (k) => {
        view.position.set(start.x + (mid.x - start.x) * k, start.y - fx.sq * 0.6 + (mid.y - (start.y - fx.sq * 0.6)) * k);
      }, E.inOutCubic);
      await clock.wait(90);
      await board.moveView(view, to, { dur: 130, ease: E.inQuad, lift: 1 });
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
  const at = { x: v.x, y: v.y };
  const dir = { x: Math.sign(at.x - s.from.x) || 0, y: Math.sign(at.y - s.from.y) || -1 };
  const cols = colors(s);
  switch (style) {
    case 'fade':
      await s.board.fadeOut(v, 160);
      break;
    case 'shatter':
      fx.sfx(chance(0.5) ? 'glass' : 'impact', { gain: 0.7 });
      fx.shatter(v, 1, dir);
      fx.burst(at, 'sparks', cols, 0.8);
      break;
    case 'disintegrate':
      fx.sfx('reverse', { gain: 0.4, rate: 1.4 });
      void fx.disintegrate(v, { x: dir.x || 1, y: -0.7 });
      break;
    case 'knockout':
      fx.sfx('punch', { gain: 0.8 });
      fx.kick(dir.x * fx.sq * 0.25, dir.y * fx.sq * 0.25);
      void fx.knockOut(v, dir);
      break;
    case 'crush':
      fx.sfx('slam', { gain: 0.7 });
      void fx.crush(v);
      fx.burst(at, 'debris', [0x6b5a45, 0x3b3128, 0xcab89a], 0.8);
      break;
    case 'burn':
      fx.sfx('fire', { gain: 0.7 });
      void fx.burn(v);
      break;
    case 'explode':
      fx.sfx('explosion', { gain: 0.9 });
      fx.shatter(v, 1.6, dir);
      fx.burst(at, 'sparks', [0xffc04d, 0xff7a2a, 0xffffff], 1.4);
      fx.burst(at, 'smoke', [], 1);
      fx.burst(at, 'glow', [0xffb347], 1);
      void fx.shockwave(at, { amplitude: 34, dur: 650 });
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
      fx.hitStop(60);
      await clock.wait(60);
      if (!v.destroyed) fx.shards.shatter(v.sprite.texture, at.x, at.y, v.baseSize, { grid: 2, power: 0.6, dirX: Math.sin(a), dirY: -Math.cos(a), life: 700 });
      if (!v.destroyed) v.destroy({ children: true });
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
      if (lv >= 3 && chance(0.5)) void fx.lightning({ x: s.to.x, y: s.to.y - fx.sq * 3 }, s.to, 0x9fe6ff, 220);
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

  const destroyP = cap ? destroyCaptured(s, chooseDestroy(s)) : Promise.resolve();
  if (lv <= 0) {
    if (cap) fx.burst(s.to, 'dust', [], 0.4);
    await destroyP;
    return;
  }
  void fx.land(s.view, 0.18 + lv * 0.04);
  fx.burst(s.to, 'dust', [], 0.5 + lv * 0.15);
  signatureLanding(s);
  if (lv >= 2) {
    fx.kick(0, fx.sq * 0.06 * lv);
    fx.shake(0.12 + lv * 0.06);
    void fx.ring(s.to, colors(s)[0], 1.5 + lv * 0.4, 420);
    if (cap || lv >= 3) fx.sfx(big ? 'boom' : 'impact', { gain: 0.45 + lv * 0.08 });
  }
  if (lv >= 3) {
    fx.hitStop(55 + lv * 15);
    void fx.zoomBlur(s.to, 0.12 + lv * 0.03, 300);
    void fx.bump(0.04 + lv * 0.01, 260);
    if (chance(0.5)) void fx.rgbSplit(6 + lv * 2, 260);
    else void fx.bulge(s.to, 0.28, 260);
  }
  if (lv >= 4) {
    void fx.shockwave(s.to, { amplitude: 24 + lv * 4, dur: 700 });
    if (chance(0.45)) void fx.impactFrames(2 + (lv === 5 ? 1 : 0));
    else void fx.flash(colors(s)[0], 0.35, 220);
    fx.burst(s.to, chance(0.5) ? 'sparks' : 'rays', colors(s), 1);
  }
  await destroyP;
}

// ---------------------------------------------------------------------
// Motif reveals
// ---------------------------------------------------------------------

function motif(s: MoveScene, ...types: MotifType[]): MotifHit | undefined {
  return s.facts.motifs.find((m) => types.includes(m.type));
}

async function forkReveal(s: MoveScene, hit: MotifHit, kind: 'fork' | 'royalFork' | 'familyFork'): Promise<void> {
  const { fx } = s;
  const cols = colors(s);
  const targets = hit.targets.map((t) => fx.center(t));
  const royal = kind !== 'fork';
  const variant = fresh<'freeze' | 'pullback' | 'spot' | 'strobe'>('fork-variant', [
    ['freeze', 3],
    ['pullback', 3],
    ['spot', royal ? 3 : 1.5],
    ['strobe', fx.safe ? 0 : 1.5],
  ]);
  fx.audio.duck(0.55, 160);
  if (variant === 'spot') void fx.spotlightOn(s.to, 0.85, 1.4 + targets.length * 0.2);
  if (variant === 'freeze') {
    void fx.grade(royal ? 'redkeep' : gradeFor(s), 1500, 1, 80, 300);
    fx.hitStop(160);
  }
  void fx.focus(s.to, royal ? 1.55 : 1.35, 260, E.outExpo, { rot: rand(-0.06, 0.06) });
  fx.sfx('impact', { gain: 0.8 });
  fx.shake(0.4);
  const eyesOff = s.view.destroyed ? () => {} : fx.eyeGlow(s.view, royal ? 0xff2a2a : cols[0], { intensity: 1.1, holdMs: 1800 });
  void eyesOff;
  await fx.wait(180);
  // Beams (or a coach's marker) to every target, one by one.
  const markers = chance(0.35);
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    fx.sfx('zap', { gain: 0.55, rate: 1 + i * 0.12 });
    if (markers) {
      void fx.markerArrow(s.applied.ply.to, hit.targets[i], i % 2 ? 0xff9f1c : 0xf03a3a, 1500, s.facts.piece === 'n');
      void fx.markerCircle(hit.targets[i], 0xf03a3a, 1500);
    } else void fx.beam(s.to, t, cols[0], 1100 - i * 120, 0.2);
    void fx.squareFlash(hit.targets[i], C.red, 900, 0.55);
    const tv = s.board.pieceAt(hit.targets[i]);
    if (tv) void fx.throb(tv, 0.2, 500, 2);
    fx.burst(t, 'electric', cols, 0.6);
    if (variant === 'strobe') void fx.flash(i % 2 ? C.white : cols[0], 0.35, 90);
    await fx.wait(170);
  }
  if (variant === 'pullback') {
    const all = [s.to, ...targets];
    const cx = all.reduce((a, p) => a + p.x, 0) / all.length;
    const cy = all.reduce((a, p) => a + p.y, 0) / all.length;
    void fx.camTo({ cx, cy, zoom: 1.18, rot: 0 }, 420, E.inOutCubic);
  }
  const { color, accent } = captionColor(s);
  const style = royal ? freshStyle(['trailer', 'impact', 'stack', 'split'] as CaptionStyle[]) : freshStyle(AGGRESSIVE);
  const pos = captionPos(s, s.to);
  if (royal) {
    fx.sfx('braam', { gain: 0.75 });
    void fx.godrays(s.to, 1500, 0.5);
    void fx.caption(cap(s, kind), 'outline', { accent: cols[0], hold: 900 });
  }
  await fx.caption(cap(s, kind), style, { color, accent, hold: royal ? 700 : 500, y: style === 'trailer' ? undefined : pos.y });
  fx.audio.unduck(400);
  if (variant === 'spot') void fx.spotlightOff(300);
}

async function lineReveal(s: MoveScene, hit: MotifHit, key: CaptionKey): Promise<void> {
  const { fx } = s;
  const cols = colors(s);
  fx.sfx('metal', { gain: 0.7 });
  void fx.focus(s.to, 1.25, 300, E.outExpo);
  const markers = chance(0.4);
  for (const [a, b] of hit.lines.length ? hit.lines : [[hit.focus[0] ?? s.applied.ply.to, hit.targets[0]] as [string, string]]) {
    if (!a || !b) continue;
    if (markers) void fx.markerArrow(a, b, 0x3a8dff, 1400);
    else void fx.beam(fx.center(a), fx.center(b), cols[0], 1100, 0.14);
  }
  if (markers) for (const t of hit.targets) void fx.markerCircle(t, 0xf03a3a, 1400);
  for (const t of hit.targets) void fx.squareFlash(t, cols[0], 900, 0.45);
  if (chance(0.5)) void fx.grade(gradeFor(s), 1100, 0.8);
  const { color, accent } = captionColor(s);
  await fx.caption(cap(s, key), freshStyle(['slam', 'stack', 'glitch', 'split', 'stamp'] as CaptionStyle[]), { color, accent, hold: 450, size: 0.85, y: captionPos(s, s.to).y });
}

async function checkReveal(s: MoveScene, kind: 'check' | 'doubleCheck' | 'discoveredCheck'): Promise<void> {
  const { fx } = s;
  const kingSq = kingSquareOf(s, s.mover === 'w' ? 'b' : 'w');
  const kp = kingSq ? fx.center(kingSq) : s.to;
  const strong = kind !== 'check' || s.level >= 3;
  void fx.vignettePulse(0.75, 700, 0x5a0000);
  fx.sfx('heartbeat', { gain: 0.8 });
  if (strong && chance(0.45)) void reticle(fx, kp, kind === 'doubleCheck' ? 'DOUBLE LOCK: KING' : 'TARGET LOCKED: KING', 1400);
  if (strong && !s.view.destroyed) fx.eyeGlow(s.view, 0xff2a2a, { intensity: 1, holdMs: 1400 });
  if (strong) {
    fx.sfx(kind === 'doubleCheck' ? 'braam' : 'metal', { gain: 0.7 });
    void fx.focus(kp, 1.4, 300, E.outExpo, { rot: rand(-0.08, 0.08) });
    void fx.grade(chance(0.5) ? 'redkeep' : 'blood', 900, 0.9);
    const attackers = motif(s, 'double-check', 'discovered-check', 'check');
    if (attackers) for (const f of attackers.focus) void fx.beam(fx.center(f), kp, C.red, 900, 0.16);
    if (kind === 'doubleCheck') void fx.strobe(C.red, 2, 90);
  } else {
    void fx.bump(0.035, 240);
  }
  const kv = kingSq ? s.board.pieceAt(kingSq) : undefined;
  if (kv) {
    void fx.throb(kv, 0.14, 420, 2);
    void fx.pieceFlash(kv, C.red, 400);
  }
  void fx.ring(kp, C.red, 2.4, 520, 0.1);
  if (s.level >= 2 || kind !== 'check') {
    await fx.caption(cap(s, kind), pick(strong ? ALARM : ['pop', 'slam'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: strong ? 450 : 300, size: strong ? 0.9 : 0.7, y: captionPos(s, kp).y });
  } else {
    await fx.wait(250);
  }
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
  void fx.pillar(s.to, cols[0], 1200, 1.3);
  void fx.focus(s.to, 1.5, 420, E.outExpo);
  fx.burst(s.to, 'magic', cols, 1.2);
  await fx.wait(250);
  if (!s.view.destroyed && s.facts.promotion) {
    s.board.promote(s.view, s.facts.promotion);
    void fx.pieceFlash(s.view, 0xffffff, 420);
  }
  fx.sfx(under ? 'glitch' : chance(0.6) ? 'choir' : 'gong', { gain: 0.7 });
  fx.burst(s.to, 'stars', cols, 1.2);
  void fx.ring(s.to, cols[0], 3, 600);
  void fx.bloom(1.3, 900);
  void fx.sweep(cols[0], 700, 0.45);
  const stopAura = fx.aura(s.view, cols[0], 3, true);
  await fx.caption(cap(s, under ? 'underpromotion' : 'promotion'), under ? freshStyle(PLAYFUL) : freshStyle(['trailer', 'slam', 'split'] as CaptionStyle[]), { color: under ? C.bone : C.gold, accent: cols[0], hold: 600 });
  setTimeout(stopAura, 1800);
}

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

async function sacrificeReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  const queen = s.facts.piece === 'q';
  fx.audio.lowpass(500, 200);
  fx.sfx('reverse', { gain: 0.7 });
  void fx.grade(chance(0.5) ? 'noir' : 'redkeep', 1400, 1);
  void fx.focus(s.to, 1.45, 500, E.outCubic, { rot: rand(-0.05, 0.05) });
  void fx.spotlightOn(s.to, 0.7, 1.6);
  const stop = fx.aura(s.view, colors(s)[0], 2.5, true);
  await fx.wait(380);
  fx.audio.openFilter(80);
  fx.sfx('boom', { gain: 0.8 });
  fx.shake(0.4);
  await fx.caption(cap(s, queen ? 'queenSac' : 'sacrifice'), freshStyle(['trailer', 'stack', 'whisper', 'impact'] as CaptionStyle[]), { color: C.bone, accent: colors(s)[0], hold: 600 });
  void fx.spotlightOff(300);
  setTimeout(stop, 1200);
}

async function queenCaptureReveal(s: MoveScene): Promise<void> {
  const { fx } = s;
  fx.sfx('braam', { gain: 0.7 });
  void fx.grade('mono', 1200, 1);
  void fx.focus(s.to, 1.45, 300, E.outExpo, { rot: rand(-0.07, 0.07) });
  void fx.godrays(null, 1300, 0.4, rand(15, 40));
  await fx.caption(cap(s, 'queenCapture'), freshStyle(['trailer', 'slam', 'stack', 'split'] as CaptionStyle[]), { color: C.bone, accent: C.gold, hold: 650 });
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
  if (f('sacrifice') && lv >= 3) return sacrificeReveal(s);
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
    s.fx.sfx('riser', { gain: 0.4 });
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
  const variant = fresh<'letterbox' | 'spot' | 'zoom' | 'tension' | 'none' | 'black' | 'predrop' | 'crash3'>('preroll', [
    ['letterbox', 3],
    ['spot', 2],
    ['zoom', 3],
    ['tension', lv >= 4 ? 2 : 0.5],
    ['none', 1],
    ['black', lv >= 5 ? 3.5 : lv >= 4 ? 1.2 : 0],
    ['predrop', lv >= 4 ? 2.5 : 0.6],
    ['crash3', lv >= 3 ? 2 : 0],
  ]);
  if (variant === 'black') {
    await blackCut(fx);
    return;
  }
  if (variant === 'predrop') {
    // Hold: slow push, color drains, the music sinks under a riser. Release on the move.
    fx.audio.lowpass(320, 1100);
    fx.sfx('riser', { gain: 0.55 });
    void fx.grade('mono', 1500, 0.6, 600, 200);
    void fx.vignetteTo(0.7, 900);
    await fx.focus(s.from, 1.25, 1100, E.inQuad, { rot: rand(-0.04, 0.04) });
    fx.audio.openFilter(15);
    void fx.flash(0xffffff, 0.55, 110);
    fx.shake(0.45);
    void fx.vignetteTo(0, 200);
    return;
  }
  if (variant === 'crash3') {
    // Three hard punch-ins: wide, medium, extreme close-up.
    for (const [i, z] of [1.35, 1.8, 2.4].entries()) {
      const f = fx.frame(s.from.x, s.from.y, 1 + (z - 1) * (0.35 + 0.65 * fx.I));
      const cam = fx.stage.camera;
      cam.cx = f.cx;
      cam.cy = f.cy;
      cam.zoom = 1 + (z - 1) * (0.35 + 0.65 * fx.I);
      fx.shake(0.25);
      void fx.flash(0xffffff, 0.3, 70);
      fx.sfx('impact', { gain: 0.5 + i * 0.15, rate: 0.9 + i * 0.12 });
      await fx.wait(190);
    }
    return;
  }
  fx.audio.duck(0.4, 200);
  if (variant === 'letterbox' || lv >= 4) void fx.letterbox(true, 300);
  if (variant === 'spot') void fx.spotlightOn(s.from, 0.75, 1.5, 200);
  if (variant === 'zoom') await fx.focus(s.from, 1.25 + lv * 0.04, 300, E.outExpo, { rot: rand(-0.05, 0.05) });
  if (variant === 'tension') {
    fx.sfx('heartbeat', { gain: 0.9 });
    void fx.vignetteTo(0.65, 260);
    await fx.focus(s.from, 1.35, 420, E.inOutCubic);
  }
  if (lv >= 4 && chance(0.5)) void fx.caption(cap(s, 'tension'), 'whisper', { color: C.bone, hold: 300, size: 0.8, y: fx.H * 0.8 });
  if (variant === 'spot') void fx.spotlightOff(220);
  await fx.wait(lv >= 4 ? 160 : 60);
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
      fx.hitStop(120);
      void fx.flash(col, 0.6, 260);
      fx.sfx('sparkle', { gain: 0.9 });
      fx.sfx(chance(0.5) ? 'choir' : 'boom', { gain: 0.8, delay: 80 });
      void fx.letterbox(true, 260);
      void fx.focus(v.at, 1.5, 380, E.outExpo, { rot: rand(-0.06, 0.06) });
      void fx.grade('tealkeep', 1900, 1);
      void fx.godrays(v.at, 1900, 0.6);
      void fx.bloom(1.4, 1600);
      fx.burst(v.at, 'magic', SCHEMES.teal, 1.6);
      fx.burst(v.at, 'stars', SCHEMES.teal, 1.2);
      void fx.ring(v.at, col, 3.5, 700);
      void fx.pillar(v.at, col, 1500, 1.4);
      void fx.sweep(col, 900, 0.55);
      const stop = v.view && !v.view.destroyed ? fx.aura(v.view, col, 3.5) : () => {};
      if (v.view && !v.view.destroyed) fx.eyeGlow(v.view, 0x2ef2d8, { intensity: 1.2, holdMs: 2600 });
      await fx.bigBadge('brilliant', label(fx, 'brilliant'), 750);
      await fx.caption(cap({ fx }, 'brilliant'), freshStyle(['trailer', 'stack', 'split'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 500 });
      fx.audio.unduck(500);
      setTimeout(stop, 2500);
      break;
    }
    case 'great': {
      fx.sfx('chime', { gain: 0.8 });
      void fx.flash(col, 0.35, 220);
      void fx.focus(v.at, 1.3, 320, E.outExpo);
      fx.burst(v.at, 'stars', SCHEMES.ice, 1);
      void fx.ring(v.at, col, 2.6, 550);
      if (v.view && !v.view.destroyed) fx.eyeGlow(v.view, 0x6fa8ff, { intensity: 1, holdMs: 1700 });
      await fx.bigBadge('great', label(fx, 'great'), 520);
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
      void fx.focus(v.at, 1.55, 520, E.outExpo, { rot: rand(-0.1, 0.1) });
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
      fx.sfx('reverse', { gain: 0.5 });
      void fx.grade('bleach', 900, 0.6);
      void fx.bump(0.05, 280);
      await fx.caption(cap({ fx }, 'mistake'), freshStyle(['pop', 'type', 'stamp'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 450, size: 0.8 });
      break;
    }
    case 'miss': {
      fx.sfx('reverse', { gain: 0.5 });
      void fx.grade('sepia', 900, 0.6);
      await fx.caption(cap({ fx }, 'miss'), freshStyle(['whisper', 'type', 'pop'] as CaptionStyle[]), { color: C.bone, accent: col, hold: 450, size: 0.8 });
      break;
    }
    default:
      break;
  }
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

export async function checkmateFinale(s: MoveScene): Promise<void> {
  const { fx, board } = s;
  const loser: Color = s.mover === 'w' ? 'b' : 'w';
  const kSq = kingSquareOf(s, loser);
  const kp = kSq ? fx.center(kSq) : s.to;
  const kv = kSq ? board.pieceAt(kSq) : undefined;
  const smothered = !!motif(s, 'smothered-mate');
  const backRank = !!motif(s, 'back-rank-mate');
  fx.audio.music.tapeStop(900);
  void fx.letterbox(true, 300);
  fx.hitStop(200);
  void fx.impactFrames(3);
  fx.sfx('boom', { gain: 1 });
  fx.sfx(chance(0.5) ? 'gong' : 'braam', { gain: 0.9, delay: 60 });
  if (chance(0.45)) void ribbons(fx, 'CHECKMATE', 2600);
  fx.shake(0.8);
  void fx.shockwave(kp, { amplitude: 40, dur: 900 });
  void fx.grade(pick(['redkeep', 'noir', 'mono', 'goldkeep'] as GradeName[]), 3600, 1, 120, 600);
  await fx.focus(kp, 1.75, 700, E.outExpo, { rot: rand(-0.12, 0.12) });
  // The king topples.
  if (kv) {
    fx.sfx('slam', { gain: 0.8, delay: 300 });
    const dir = chance(0.5) ? 1 : -1;
    await clock.anim(650, (k) => {
      if (kv.destroyed) return;
      kv.rotation = dir * (Math.PI / 2) * k;
      kv.y = kp.y + fx.sq * 0.25 * k;
    }, E.outBounce);
    fx.burst({ x: kv.x, y: kv.y }, 'dust', [], 1.2);
  }
  fx.sfx('thunder', { gain: 0.6 });
  void fx.godrays(s.to, 2500, 0.7);
  const winnerView = s.view;
  const stop = !winnerView.destroyed ? fx.aura(winnerView, C.gold, 4) : () => {};
  const key: CaptionKey = smothered ? 'smothered' : backRank ? 'backRank' : 'checkmate';
  if (key !== 'checkmate') void fx.caption(cap(s, key), 'subtitle', { color: C.bone, accent: C.gold, hold: 1600 });
  await fx.caption(cap(s, 'checkmate'), freshStyle(['trailer', 'stack', 'impact'] as CaptionStyle[]), { color: C.bone, accent: C.gold, hold: 1100, size: 1.15 });
  setTimeout(stop, 2000);
}

export async function drawFinale(fx: Fx, reason: string): Promise<void> {
  fx.audio.music.tapeStop(1100);
  void fx.letterbox(true, 300);
  void fx.grade('mono', 2600, 1);
  fx.sfx('reverse', { gain: 0.6 });
  void fx.camTo({ zoom: 1.08 }, 1600, E.inOutSine);
  const key: CaptionKey = reason === 'stalemate' ? 'stalemate' : 'draw';
  await fx.caption(captionLine(key, fx.captionLang), key === 'stalemate' ? 'glitch' : 'trailer', { color: C.bone, accent: 0x9a958c, hold: 1200 });
}

export async function timeoutFinale(fx: Fx, loserKing: Pt | null): Promise<void> {
  fx.audio.music.tapeStop(700);
  fx.sfx('braam', { gain: 0.8 });
  fx.sfx('slam', { gain: 0.7 });
  void fx.letterbox(true, 300);
  void fx.grade('blood', 2400, 1);
  if (loserKing) void fx.focus(loserKing, 1.5, 600, E.outExpo, { rot: rand(-0.08, 0.08) });
  void fx.vhs(1400, 1);
  await fx.caption(captionLine('timeout', fx.captionLang), freshStyle(['stamp', 'glitch', 'impact'] as CaptionStyle[]), { color: C.bone, accent: C.red, hold: 1100 });
}

export async function resignFinale(fx: Fx, loserKing: Pt | null, loserKingView?: PieceView): Promise<void> {
  fx.audio.music.tapeStop(900);
  void fx.letterbox(true, 300);
  void fx.grade('noir', 2600, 1);
  if (loserKing) void fx.focus(loserKing, 1.45, 800, E.inOutCubic);
  if (loserKingView && !loserKingView.destroyed) {
    const v = loserKingView;
    const y0 = v.y;
    void clock.anim(800, (k) => {
      if (v.destroyed) return;
      v.rotation = (Math.PI / 2) * k;
      v.y = y0 + fx.sq * 0.25 * k;
    }, E.outBounce, { delay: 300 });
  }
  fx.sfx('slam', { gain: 0.6, delay: 700 });
  await fx.caption(captionLine('resign', fx.captionLang), freshStyle(['trailer', 'whisper'] as CaptionStyle[]), { color: C.bone, accent: 0x9a958c, hold: 1200 });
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
  fx.stage.camera.zoom = 1.25;
  fx.stage.camera.rot = rand(-0.06, 0.06);
  fx.sfx('riser', { gain: 0.6 });
  void fx.camTo({ zoom: 1, rot: 0, cx: L.w / 2, cy: L.h / 2 }, 1700, E.inOutCubic);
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
