/**
 * Cinematic shots: full-screen cutaways (the edit cuts away from the board
 * to a stylized close-up of the piece) and board shots that lean the whole
 * board back in 3D. Each piece type has its own pool of signature shots.
 *
 * Every shot composes for both screen shapes: landscape (subject and text
 * side by side) and an upright phone (subject above, text below), with heroes
 * sized so they fit the narrow axis instead of the screen height alone.
 */
import { BlurFilter, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { GlowFilter, OutlineFilter } from 'pixi-filters';
import type { Color, MoveFacts, PieceType } from '../analysis/types.ts';
import type { PieceView } from '../render/board.ts';
import type { Fx, Pt, CardText, CardStyle } from './kit.ts';
import { makeSigil } from './sigils.ts';
import { rimLightFilter, uniforms } from './filters.ts';
import { clock, E, chance, clamp, lerp, pick, rand, weighted, type Ease } from './tween.ts';
import { C } from './palette.ts';
import { laserTexture, radialTexture } from '../render/textures.ts';
import { EyeRig } from './eyes.ts';
import { novelty } from './edits/novelty.ts';

export type CutKind = 'rim' | 'cosmos' | 'manga' | 'sigil' | 'eclipse';
export type BoardShotKind = 'redDoom' | 'fog' | 'neon' | 'aura' | 'ink';
export type ShotKind = CutKind | BoardShotKind;

export interface ShotContext {
  type: PieceType;
  color: Color;
  /** Texture of the hero piece. */
  tex: Texture;
  /** Hero piece view on the board, if any. */
  view?: PieceView;
  from?: string;
  to?: string;
  /** Square to focus board shots on (defaults to `to`). */
  focusSq?: string;
  /** Extra piece textures to float in the background (victims, kings). */
  extras?: Texture[];
  card?: CardText;
  /** King view to topple in the red shot. */
  kingView?: PieceView;
  accent?: number;
  /** Color of the eye glint (danger red, brilliant teal, gold...). */
  eye?: number;
  /** The move itself, when there is one. */
  facts?: MoveFacts;
}

// ---------------------------------------------------------------------
// Shot selection
// ---------------------------------------------------------------------

const POOLS: Record<PieceType, [ShotKind, number][]> = {
  n: [['cosmos', 4], ['sigil', 3], ['rim', 2.5], ['manga', 2], ['neon', 1], ['fog', 1]],
  q: [['manga', 4], ['aura', 3], ['eclipse', 2.5], ['cosmos', 2.5], ['sigil', 2], ['rim', 1.5], ['ink', 1]],
  r: [['rim', 4], ['manga', 2.5], ['fog', 2], ['sigil', 2], ['ink', 2], ['eclipse', 1]],
  b: [['neon', 4], ['aura', 3], ['sigil', 2], ['cosmos', 1.5], ['manga', 1]],
  p: [['rim', 3], ['manga', 2.5], ['sigil', 2], ['ink', 2], ['fog', 1]],
  k: [['redDoom', 4], ['eclipse', 3], ['fog', 3], ['rim', 2], ['ink', 1]],
};


export function pickShot(type: PieceType, hint?: 'check' | 'mate' | 'brilliant' | 'blunder' | 'sacrifice'): ShotKind {
  let pool = POOLS[type].slice();
  if (hint === 'mate' || hint === 'check') pool = [['redDoom', 5], ['eclipse', 2.5], ['fog', 2], ...pool];
  if (hint === 'brilliant') pool = [['neon', 4], ['aura', 3], ['cosmos', 2], ...pool];
  if (hint === 'blunder') pool = [['ink', 4], ['fog', 3], ['redDoom', 1]];
  if (hint === 'sacrifice') pool = [['rim', 3], ['manga', 3], ['sigil', 2], ...pool];
  // Never the same shot twice in a row; recent ones come back slowly (shared memory with the set pieces).
  return novelty.pick('shot', pool);
}

/** Shots that have a version on the 3D stage; null when this one has none here. Set by the edit library. */
type StagedShot = (fx: Fx, kind: ShotKind, ctx: ShotContext) => Promise<void> | null;
let staged: StagedShot | null = null;
export function stageShots(play: StagedShot): void {
  staged = play;
}

export async function playShot(fx: Fx, kind: ShotKind, ctx: ShotContext): Promise<void> {
  fx.onShot?.(true);
  try {
    const film = staged?.(fx, kind, ctx);
    if (film) {
      fx.endDistortions();
      fx.endEyeGlows();
    }
    await (film ?? runShot(fx, kind, ctx));
  } finally {
    fx.onShot?.(false);
  }
}

function runShot(fx: Fx, kind: ShotKind, ctx: ShotContext): Promise<void> {
  switch (kind) {
    case 'rim':
      return cutRimLight(fx, ctx);
    case 'cosmos':
      return cutCosmos(fx, ctx);
    case 'manga':
      return cutManga(fx, ctx);
    case 'sigil':
      return cutSigil(fx, ctx);
    case 'eclipse':
      return cutEclipse(fx, ctx);
    case 'redDoom':
      return shotRedDoom(fx, ctx);
    case 'fog':
      return shotFogNoir(fx, ctx);
    case 'neon':
      return shotNeonPath(fx, ctx);
    case 'aura':
      return shotAura(fx, ctx);
    case 'ink':
      return shotInk(fx, ctx);
  }
}

// ---------------------------------------------------------------------
// Helpers (shared with the set pieces through edits/craft.ts)
// ---------------------------------------------------------------------

export function cutRoot(fx: Fx): { root: Container; done: () => void } {
  const root = new Container();
  fx.cutLayer.addChild(root);
  const kill = () => {
    if (!root.destroyed) root.destroy({ children: true });
  };
  const untrack = fx.track(kill);
  return {
    root,
    done: () => {
      untrack();
      kill();
    },
  };
}

export function fullRect(fx: Fx, color: number): Graphics {
  return new Graphics().rect(-50, -50, fx.W + 100, fx.H + 100).fill(color);
}

export function heroSprite(tex: Texture, height: number): Sprite {
  const s = new Sprite(tex);
  s.anchor.set(0.5);
  s.scale.set(height / tex.height);
  return s;
}

/**
 * Cut in with a flash or glitch, run `body`, cut out. `light`: the color of the
 * light the camera dives through on its way in (a hard cut has none by itself).
 */
export async function cut(fx: Fx, root: Container, body: () => Promise<void>, how: 'flash' | 'glitch' | 'hard' = 'flash', light?: number): Promise<void> {
  if (how !== 'hard' || light !== undefined) {
    // The board does not just vanish: the camera rushes into the light first.
    root.visible = false;
    await fx.dive(how === 'glitch' ? 100 : 150, light);
    if (root.destroyed) return;
    root.visible = true;
  }
  // A ripple from the move's impact must not bend the cutaway.
  fx.endDistortions();
  root.alpha = 1;
  // The light that filled the frame dies away over the new picture.
  if (light !== undefined) void fx.flash(light, 0.6, 200);
  else if (how === 'flash') void fx.flash(0xffffff, 0.9, 140);
  else if (how === 'glitch') {
    void fx.glitch(160, 1);
    void fx.rgbSplit(14, 200);
  }
  fx.sfx(how === 'glitch' ? 'glitch' : 'swoosh', { gain: 0.7 });
  await body();
  // The card leaves with the picture it belongs to.
  fx.cutTexts();
  void fx.flash(0xffffff, 0.75, 160);
  void fx.arrive();
  fx.sfx('reverse', { gain: 0.45, rate: 1.4, hitIn: 60 });
}

/** Camera-like jitter for a cutaway root. */
export function jitter(root: Container, amp: number, ms: number): Promise<void> {
  return clock.anim(ms, (k) => {
    if (root.destroyed) return;
    const a = amp * (1 - k);
    root.x = (Math.random() - 0.5) * a;
    root.y = (Math.random() - 0.5) * a;
  }, E.linear).then(() => {
    if (!root.destroyed) root.position.set(0, 0);
  });
}

export function cardPos(fx: Fx, side: 'left' | 'right' | 'center', y = 0.78): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  const m = fx.W * 0.07;
  if (side === 'left') return { x: m, y: fx.H * y, align: 'left' };
  if (side === 'right') return { x: fx.W - m, y: fx.H * y, align: 'right' };
  return { x: fx.W / 2, y: fx.H * y, align: 'center' };
}

export function showCard(fx: Fx, ctx: ShotContext, style: CardStyle, pos: { x: number; y: number; align: 'left' | 'right' | 'center' }, hold: number, extra: { color?: number; accent?: number } = {}): Promise<void> {
  if (!ctx.card) return Promise.resolve();
  return fx.storyCard(ctx.card, style, { x: pos.x, y: pos.y, align: pos.align, hold, sfx: false, ...extra });
}

/** Id of the piece set on the board (eye positions are measured per set). */
export function pieceSetOf(fx: Fx): string {
  return fx.board.textures?.set ?? 'cburnett';
}

// ---------------------------------------------------------------------
// Composition helpers (this module only)
// ---------------------------------------------------------------------

/** An upright phone screen: stack subject and text instead of setting them side by side. */
function isPortrait(fx: Fx): boolean {
  return fx.H > fx.W * 1.05;
}

/**
 * Hero height that fits both axes: at most `maxH` tall and at most `maxW`
 * (a fraction of the screen width) wide. Piece art fills about 90% of its
 * square texture, so the widest pieces are about 0.9 of their height.
 */
function heroFit(fx: Fx, maxH: number, maxW: number): number {
  return Math.max(8, Math.min(maxH, (fx.W * maxW) / 0.9));
}

/**
 * Card anchor for a shot. Landscape keeps the requested side; a portrait
 * screen always centers it (a side card only gets half of a narrow width, so
 * its title shrank to nothing). The text block stays clear of the letterbox
 * bars and the screen edges.
 */
function shotCardPos(fx: Fx, side: 'left' | 'right' | 'center', y: number, yPortrait = y): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  const p = isPortrait(fx) ? cardPos(fx, 'center', yPortrait) : cardPos(fx, side, y);
  const bar = fx.letterboxBar();
  const m = Math.min(fx.W, fx.H) * 0.13;
  p.y = Math.max(bar + m, Math.min(fx.H - bar - m, p.y));
  return p;
}

/** Card on the far half of the screen from a subject at screen height `subjectY`. */
function cardAway(fx: Fx, subjectY: number, side: 'left' | 'right' | 'center' = 'center'): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  return shotCardPos(fx, side, subjectY < fx.H * 0.5 ? 0.8 : 0.22);
}

/** Font size at which `text` is at most `maxW` wide in this style, capped at `cap`. */
function fitFont(text: string, style: Record<string, unknown>, maxW: number, cap: number): number {
  const probe = new Text({ text, style: { ...style, fontSize: 100, letterSpacing: 0 } as any });
  const w = probe.width;
  probe.destroy();
  return Math.max(9, Math.min(cap, (100 * maxW * 0.96) / Math.max(1, w)));
}

/** A layer above the post-processing (color grades, impact frames), under the letterbox bars and the flash. */
function topRoot(fx: Fx): { root: Container; done: () => void } {
  const root = new Container();
  fx.stage.top.addChildAt(root, 0);
  const kill = () => {
    if (!root.destroyed) root.destroy({ children: true });
  };
  const untrack = fx.track(kill);
  return {
    root,
    done: () => {
      untrack();
      kill();
    },
  };
}

interface Pose {
  x: number;
  y: number;
  /** Drawn height in screen pixels. */
  h: number;
  rot: number;
}

/** Where a board piece is drawn on screen right now (center, drawn height, rotation). */
function screenPose(fx: Fx, view: PieceView | undefined, fallback: Pt): Pose {
  if (view && !view.destroyed) {
    const sp = view.sprite;
    const th = sp.texture.height;
    const a = sp.toGlobal({ x: 0, y: -th * sp.anchor.y });
    const b = sp.toGlobal({ x: 0, y: th * (1 - sp.anchor.y) });
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, h: Math.hypot(b.x - a.x, b.y - a.y), rot: Math.atan2(-(b.x - a.x), b.y - a.y) };
  }
  const p = fx.toScreen(fallback);
  const cam = fx.stage.camera;
  return { x: p.x, y: p.y, h: fx.sq * cam.zoom, rot: cam.rot };
}

function applyPose(s: Sprite, p: Pose): void {
  s.position.set(p.x, p.y);
  s.scale.set(p.h / s.texture.height);
  s.rotation = p.rot;
}

function lerpPose(a: Pose, b: Pose, k: number): Pose {
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), h: lerp(a.h, b.h, k), rot: lerp(a.rot, b.rot, k) };
}

/**
 * Bring the camera home fast and keep it there until released. The tilt
 * photographs what the camera sees, and a camera tween still running from
 * the move (a push-in from the impact) kept zooming after settle(): the tilt
 * then lost the edge ranks (the king on the back rank was simply not in the
 * picture). Created after those tweens, this one writes last every frame.
 */
function holdCameraHome(fx: Fx, easeMs = 150): { home: Promise<void>; release: () => void } {
  const cam = fx.stage.camera;
  const r = cam.rest(fx.stage.layout);
  let from: { cx: number; cy: number; zoom: number; rot: number } | null = null;
  let t = 0;
  let resolveHome!: () => void;
  const home = new Promise<void>((res) => (resolveHome = res));
  const group = clock.newGroup();
  void clock.anim(120000, () => {
    if (!from) from = { cx: cam.cx, cy: cam.cy, zoom: cam.zoom, rot: cam.rot };
    t += clock.lastRealDt;
    const k = easeMs <= 0 ? 1 : E.outCubic(Math.min(1, t / easeMs));
    cam.cx = lerp(from.cx, r.cx, k);
    cam.cy = lerp(from.cy, r.cy, k);
    cam.zoom = lerp(from.zoom, 1, k);
    cam.rot = lerp(from.rot, 0, k);
    cam.offX = cam.offY = 0;
    if (k >= 1) resolveHome();
  }, E.linear, { scaled: false, group });
  let untrack = () => {};
  const release = () => {
    untrack();
    clock.cancelGroup(group);
    resolveHome();
  };
  untrack = fx.track(release);
  return { home, release };
}

/**
 * Where the tilt pivot lands on screen. A focus near the top edge of the
 * board has little board above it (the far side recedes into the dark), so
 * it sits higher and the near ranks fill the frame; a focus near the bottom
 * edge sits lower for the same reason.
 */
function tiltTarget(fx: Fx, focus: Pt, x = 0.5): Pt {
  return { x: fx.W * x, y: fx.H * (0.38 + 0.22 * boardFrac(fx, focus)) };
}

/** How far down the board (0 = top edge, 1 = bottom edge) a screen point at rest is. */
function boardFrac(fx: Fx, focus: Pt): number {
  const L = fx.stage.layout;
  return Math.max(0, Math.min(1, (focus.y - L.boardY) / Math.max(1, L.boardSize)));
}

/**
 * Card position for a tilted board. A focus on the far ranks leaves the dark
 * above the board empty, so the card goes up there; a focus on the near ranks
 * leaves the space below the near edge free. (Placing it by screen half put
 * the card on the busy squares right under a back-rank king.)
 */
function tiltCardPos(fx: Fx, focus: Pt, rz: number): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  const far = boardFrac(fx, focus) < 0.5;
  // rz > 0 turns the board clockwise: its left side rises and its right side
  // drops, so the free corner is top right (far ranks) or bottom left (near ranks).
  const side = far === rz > 0 ? 'right' : 'left';
  return shotCardPos(fx, side, far ? 0.17 : 0.84);
}

// ---------------------------------------------------------------------
// Cutaways
// ---------------------------------------------------------------------

/** Giant silhouette in darkness with a single rim light and haze. */
export async function cutRimLight(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const port = isPortrait(fx);
  const fromLeft = chance(0.6);
  // Landscape crops the giant at the frame edge; a phone keeps its head and shoulders in frame.
  const heroH = port ? heroFit(fx, H * 1.3, 1.05) : H * 1.3;
  const heroX = port ? W * (fromLeft ? 0.54 : 0.46) : fromLeft ? W * 0.6 : W * 0.4;
  const heroY = port ? H * 0.44 : H * 0.6;
  root.addChild(fullRect(fx, 0x050505));
  const haze = new Sprite(radialTexture(256, 0, 1.5));
  haze.anchor.set(0.5);
  haze.tint = 0x9aa0a8;
  haze.alpha = 0.14;
  haze.width = haze.height = Math.max(W, H) * 1.2;
  haze.position.set(fromLeft ? W * 0.15 : W * 0.85, H * 0.25);
  haze.blendMode = 'add';
  root.addChild(haze);
  const hero = heroSprite(ctx.tex, heroH);
  hero.position.set(heroX, heroY);
  hero.rotation = (fromLeft ? -1 : 1) * rand(0.04, 0.12);
  if (!fromLeft) hero.scale.x *= -1;
  const rim = rimLightFilter();
  const u = uniforms(rim);
  const d = fromLeft ? [-0.78, -0.62] : [0.78, -0.62];
  u.uDir = new Float32Array(d);
  u.uDist = Math.max(5, heroH * 0.0085);
  u.uRim = new Float32Array(ctx.accent === undefined ? [1, 1, 1] : [((ctx.accent >> 16) & 255) / 255, ((ctx.accent >> 8) & 255) / 255, (ctx.accent & 255) / 255]);
  u.uRimStrength = 1.9;
  hero.filters = [rim];
  root.addChild(hero);
  // Light source bloom at the frame edge.
  const lamp = new Sprite(radialTexture(256, 0.05, 2.2));
  lamp.anchor.set(0.5);
  lamp.blendMode = 'add';
  lamp.width = lamp.height = S * 1.1;
  lamp.position.set(fromLeft ? -S * 0.12 : W + S * 0.12, H * 0.18);
  lamp.alpha = 0.35;
  root.addChild(lamp);
  const eyeCol = ctx.eye ?? (ctx.type === 'n' ? 0xff2a2a : undefined);
  // Eyes ignite and their light falls on the dark silhouette.
  const rig = eyeCol !== undefined ? new EyeRig(root, hero, pieceSetOf(fx), ctx.type, eyeCol, heroH * 0.02, { radius: 1.25 }) : null;
  let eyesLit = false;
  // Drifting smoke.
  const smoke: Sprite[] = [];
  for (let i = 0; i < 7; i++) {
    const sm = new Sprite(radialTexture(128, 0, 1.2));
    sm.anchor.set(0.5);
    sm.tint = 0x7a7f86;
    sm.alpha = rand(0.05, 0.12);
    sm.width = sm.height = Math.max(W, H) * rand(0.4, 0.8);
    sm.position.set(rand(0, W), rand(H * 0.2, H));
    (sm as any)._v = rand(-30, 30);
    smoke.push(sm);
    root.addChild(sm);
  }
  const dur = 1700;
  await cut(fx, root, async () => {
    fx.sfx(chance(0.5) ? 'braam' : 'boom', { gain: 0.7 });
    fx.sfx('heartbeat', { gain: 0.6, delay: 250 });
    const cardP = showCard(fx, ctx, 'noir', shotCardPos(fx, fromLeft ? 'left' : 'right', 0.74, 0.84), 900);
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const snap = raw < 0.12 ? 1.18 - 0.18 * E.outExpo(raw / 0.12) : 1;
      const s = (heroH / ctx.tex.height) * snap * (1 + raw * 0.07);
      hero.scale.set(fromLeft ? s : -s, s);
      lamp.alpha = 0.3 + Math.sin(raw * 40) * 0.03 + (raw > 0.1 && raw < 0.14 ? 0.2 : 0);
      if (rig) {
        const on = raw < 0.35 ? 0 : Math.min(1, (raw - 0.35) / 0.06);
        rig.update(on * (1.05 + Math.sin(raw * 30) * 0.08), (raw * dur) / 1000);
        if (raw > 0.35 && !eyesLit) {
          eyesLit = true;
          fx.sfx('sparkle', { gain: 0.5 });
          fx.sfx('zap', { gain: 0.25 });
        }
      }
      u.uRimStrength = 1.6 + Math.sin(raw * 9) * 0.25;
      for (const sm of smoke) sm.x += ((sm as any)._v * clock.lastScaledDt) / 1000;
    }, E.linear);
    await cardP;
  }, 'flash');
  done();
}

/** The piece floats in a starfield; its eyes ignite. */
export async function cutCosmos(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const port = isPortrait(fx);
  root.addChild(fullRect(fx, 0x03060f));
  const nebula = new Sprite(radialTexture(256, 0, 1.3));
  nebula.anchor.set(0.5);
  nebula.tint = 0x1c3270;
  nebula.alpha = 0.55;
  nebula.width = W * 1.4;
  nebula.height = H * 1.4;
  nebula.position.set(W * 0.45, H * 0.45);
  root.addChild(nebula);
  // Three star layers for parallax and twinkle.
  const layers: Graphics[] = [];
  for (let l = 0; l < 3; l++) {
    const g = new Graphics();
    const n = 50 + l * 30;
    for (let i = 0; i < n; i++) {
      const r = rand(0.6, 1.8) * (l === 0 ? 1.6 : 1);
      g.circle(rand(0, W * 1.2), rand(0, H), r).fill({ color: l === 0 ? 0xdfe8ff : 0x9fb4ff, alpha: rand(0.35, 1) });
    }
    layers.push(g);
    root.addChild(g);
  }
  // Dim pieces drifting in the dark.
  const ghosts: Sprite[] = [];
  for (const [i, t] of (ctx.extras ?? []).slice(0, 3).entries()) {
    const gs = heroSprite(t, S * rand(0.26, 0.4));
    gs.tint = 0x6f7fb8;
    gs.alpha = 0.22;
    gs.position.set(i % 2 ? W * 0.84 : W * 0.16, H * (port ? 0.14 + i * 0.34 : 0.25 + i * 0.3));
    gs.rotation = rand(-0.5, 0.5);
    gs.filters = [new BlurFilter({ strength: 3 })];
    ghosts.push(gs);
    root.addChild(gs);
  }
  const heroH = port ? heroFit(fx, H * 0.5, 0.8) : H * 0.52;
  const heroX = port ? W * 0.5 : W * 0.46;
  const heroY = port ? H * 0.42 : H * 0.48;
  const hero = heroSprite(ctx.tex, heroH);
  hero.tint = 0xdde6ff;
  hero.position.set(heroX, heroY);
  const glow = new GlowFilter({ distance: 10, outerStrength: 1.2, innerStrength: 0, color: 0x7fa8ff, quality: 0.15 });
  hero.filters = [glow];
  root.addChild(hero);
  // The eyes ignite in the piece's own eye sockets and light up its face.
  const rig = new EyeRig(root, hero, pieceSetOf(fx), ctx.type, ctx.eye ?? 0xcfe0ff, heroH * 0.042, { radius: 1.1 });
  const dur = 1900;
  await cut(fx, root, async () => {
    fx.sfx('riser', { gain: 0.45, hitIn: dur * 0.32 });
    const cardP = (async () => {
      await clock.wait(500);
      await showCard(fx, ctx, 'neon', shotCardPos(fx, 'right', 0.8, 0.82), 800, { color: C.bone, accent: 0x7fa8ff });
    })();
    let ignited = false;
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const t = raw * dur / 1000;
      layers.forEach((g, i) => {
        g.x = -t * (8 + i * 14);
        g.alpha = 0.7 + Math.sin(t * (3 + i) + i) * 0.3;
      });
      ghosts.forEach((g, i) => {
        g.rotation += 0.002 * (i % 2 ? 1 : -1);
        g.y += Math.sin(t * 1.5 + i) * 0.15;
      });
      const s = heroH / ctx.tex.height * (1 + raw * 0.08);
      hero.scale.set(s);
      hero.y = heroY + Math.sin(t * 2.2) * heroH * 0.02;
      hero.rotation = Math.sin(t * 1.3) * 0.04;
      if (raw > 0.32 && !ignited) {
        ignited = true;
        fx.sfx('sparkle', { gain: 0.9 });
        fx.sfx('zap', { gain: 0.5 });
        fx.shake(0.25);
      }
      const ig = raw < 0.32 ? 0 : Math.min(1, (raw - 0.32) / 0.08);
      const pulse = 1 + Math.sin(t * 18) * 0.08;
      rig.update(ig * pulse * 1.1, t);
      glow.outerStrength = 1 + ig * 2.2;
    }, E.linear);
    await cardP;
  }, chance(0.5) ? 'flash' : 'glitch');
  done();
}

/** Manga panel: white page, black speed lines, the piece's sigil slams in behind it. */
export async function cutManga(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const port = isPortrait(fx);
  root.addChild(fullRect(fx, 0xf4f2ee));
  const lines = new Graphics();
  root.addChild(lines);
  // The lines race past instead of being drawn anew all the time, which would
  // flicker, and they stay thin and pale where the words stand.
  const thick = Math.min(W, H) * 0.024;
  const [wordsTop, wordsEnd] = port ? [0.75, 0.97] : [0.31, 0.68];
  const race = Array.from({ length: 46 }, (_, i) => {
    const y = ((i + rand(0, 1)) / 46) * H;
    const words = y > H * wordsTop - thick && y < H * wordsEnd;
    const th = words ? rand(1, 2) : rand(1.5, thick);
    return { x: rand(-W, W), y, len: W * rand(0.35, 0.95), th, alpha: words ? 0.22 : rand(0.55, 1), v: W * rand(0.0011, 0.0019) * (fx.safe ? 0.3 : 1) };
  });
  const drawLines = (dt = 0) => {
    lines.clear();
    for (const l of race) {
      l.x += l.v * dt;
      if (l.x > W) l.x = -l.len;
      lines.rect(l.x, l.y, l.len, l.th).fill({ color: 0x0a0908, alpha: l.alpha });
    }
  };
  drawLines();
  // Portrait: stacked, card below. Landscape: the hero right of center, the card on the left half.
  const heroH = port ? heroFit(fx, H * 0.4, 0.74) : H * 0.46;
  const hx = port ? W * 0.5 : W * 0.64;
  const hy = port ? H * 0.47 : H * 0.6;
  const sigil = makeSigil(ctx.type, heroH * 1.12, 'black');
  const sx = hx;
  const sy = hy - heroH * 0.42;
  sigil.position.set(sx, sy);
  sigil.scale.set(0);
  root.addChild(sigil);
  // Afterimage: a blurred copy trails in from the upper left and melts into the hero on the slam.
  const echo = heroSprite(ctx.tex, heroH);
  echo.tint = 0x0a0908;
  echo.alpha = 0.5;
  echo.filters = [new BlurFilter({ strength: 6 })];
  root.addChild(echo);
  const hero = heroSprite(ctx.tex, heroH);
  hero.tint = 0x0a0908;
  hero.position.set(hx, hy);
  // A paper-white keyline cuts the black piece out of the black sigil behind it.
  hero.filters = [new OutlineFilter({ thickness: Math.max(3, Math.round(heroH * 0.018)), color: 0xf4f2ee, quality: 0.25 })];
  root.addChild(hero);
  const dur = 1500;
  await cut(fx, root, async () => {
    fx.sfx('whoosh', { gain: 0.7 });
    void jitter(root, Math.min(W, H) * 0.025, 260);
    const off = fx.stage.onTick(() => {
      if (!lines.destroyed) drawLines(clock.lastScaledDt);
    });
    const untrackOff = fx.track(off);
    await clock.wait(140);
    fx.sfx('impact', { gain: 0.9 });
    fx.sfx('punch', { gain: 0.5 });
    fx.shake(0.5);
    const pos = port ? shotCardPos(fx, 'center', 0.84, 0.85) : shotCardPos(fx, 'left', 0.5);
    const cardP = showCard(fx, ctx, 'manga', pos, 700, { color: 0x0a0908, accent: C.red });
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const s = raw < 0.1 ? E.outBack(raw / 0.1) : 1 + (raw - 0.1) * 0.06;
      sigil.scale.set(s);
      sigil.rotation = (1 - Math.min(1, raw / 0.1)) * -0.4;
      hero.y = hy - Math.sin(Math.min(1, raw / 0.08) * Math.PI) * heroH * 0.05;
      const e = Math.min(1, raw / 0.16);
      echo.position.set(hx - heroH * 0.45 * (1 - E.outCubic(e)), hy - heroH * 0.12 * (1 - E.outCubic(e)));
      echo.alpha = 0.5 * (1 - e);
    }, E.linear);
    off();
    untrackOff();
    await cardP;
  }, 'flash');
  done();
}

/** Neon sigil over violet light streaks, the piece glowing below. */
export async function cutSigil(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const port = isPortrait(fx);
  const hue = pick([0xff5fd2, 0xb07bff, 0x5fd8ff, 0xffb347]);
  root.addChild(fullRect(fx, 0x0d0414));
  const streaks: Sprite[] = [];
  for (let i = 0; i < 18; i++) {
    const st = new Sprite(laserTexture());
    st.anchor.set(0.5);
    st.rotation = Math.PI / 2;
    st.blendMode = 'add';
    st.tint = chance(0.5) ? hue : 0xffffff;
    st.width = H * rand(0.6, 1.4);
    st.height = rand(4, 26);
    st.alpha = rand(0.15, 0.6);
    st.position.set(rand(0, W), rand(0, H));
    (st as any)._v = rand(80, 420) * (chance(0.5) ? 1 : -1);
    streaks.push(st);
    root.addChild(st);
  }
  const shards = new Graphics();
  root.addChild(shards);
  const shardData = Array.from({ length: 26 }, () => ({ x: rand(0, W), y: rand(-H, H), v: rand(60, 220), s: rand(3, 9), r: rand(0, 3) }));
  const sigilSize = port ? Math.min(H * 0.46, W * 0.86) : H * 0.62;
  const sigil = makeSigil(ctx.type, sigilSize, 'white');
  sigil.position.set(port ? W * 0.5 : W * 0.48, port ? H * 0.3 : H * 0.42);
  sigil.filters = [new GlowFilter({ distance: 10, outerStrength: 2.4, color: hue, quality: 0.15 })];
  sigil.alpha = 0;
  root.addChild(sigil);
  const heroH = port ? heroFit(fx, H * 0.32, 0.6) : H * 0.38;
  const hx = port ? W * 0.5 : W * 0.74;
  const hy = port ? H * 0.6 : H * 0.76;
  const hero = heroSprite(ctx.tex, heroH);
  hero.position.set(hx, hy);
  hero.filters = [new GlowFilter({ distance: 10, outerStrength: 2.6, color: hue, quality: 0.15 })];
  root.addChild(hero);
  const dur = 1700;
  await cut(fx, root, async () => {
    fx.sfx('zap', { gain: 0.6 });
    fx.sfx('bass-drop', { gain: 0.7, delay: 120 });
    const cardP = (async () => {
      await clock.wait(380);
      await showCard(fx, ctx, 'slam', shotCardPos(fx, 'left', 0.82, 0.86), 650, { accent: hue });
    })();
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const dt = clock.lastScaledDt / 1000;
      for (const st of streaks) {
        st.y += (st as any)._v * dt;
        if (st.y > H * 1.5) st.y = -H * 0.5;
        if (st.y < -H * 0.5) st.y = H * 1.5;
        st.alpha = Math.max(0.05, st.alpha + (Math.random() - 0.5) * 0.08);
      }
      shards.clear();
      for (const p of shardData) {
        p.y += p.v * dt;
        if (p.y > H) p.y = -20;
        shards.poly([p.x, p.y - p.s * 2, p.x + p.s, p.y, p.x, p.y + p.s * 2, p.x - p.s, p.y]).fill({ color: hue, alpha: 0.7 });
      }
      const inK = Math.min(1, raw / 0.12);
      sigil.alpha = inK;
      sigil.scale.set(1.25 - 0.25 * E.outExpo(inK) + raw * 0.05);
      sigil.rotation = (1 - E.outExpo(inK)) * 0.3;
      hero.y = hy + Math.sin(raw * 12) * heroH * 0.016;
    }, E.linear);
    await cardP;
  }, 'glitch');
  done();
}

// ---------------------------------------------------------------------
// Board shots (3D tilt)
// ---------------------------------------------------------------------

/** World point the board shot is about (focus square, else the move's target). */
function focusOf(fx: Fx, ctx: ShotContext): Pt {
  const sq = ctx.focusSq ?? ctx.to ?? ctx.from;
  return sq ? fx.center(sq) : fx.stage.screenToWorld(fx.W / 2, fx.H / 2);
}

/**
 * Lay a fallen piece's contact shadow flat on the board. The shadow is a
 * child of the piece, so it rotated with the toppling king and stood up as
 * a thin dark streak beside it, growing as it faded in ("a line just
 * grows"). Counter-rotating it keeps a soft ellipse on the board under the
 * piece, stretched along the piece as it comes to rest on its side.
 */
function layShadow(view: PieceView, k: number): void {
  const sh = view.shadow;
  if (sh.destroyed) return;
  const b = view.baseSize;
  const th = -view.rotation;
  const w = b * lerp(0.86, 1.18, k);
  const h = b * lerp(0.36, 0.3, k);
  // Board-space offset from the piece's origin: under its base, then under the body lying on its side.
  const dy = b * lerp(0.36, 0.3, k);
  sh.rotation = th;
  sh.position.set(-dy * Math.sin(th), dy * Math.cos(th));
  sh.scale.set(w / sh.texture.width, h / sh.texture.height);
  sh.alpha = 0.55 * Math.min(1, k * 1.4);
}

/** Red-lit board leaning back, the king falls. */
export async function shotRedDoom(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const port = isPortrait(fx);
  const kv = ctx.kingView && !ctx.kingView.destroyed ? ctx.kingView : undefined;
  const cam = holdCameraHome(fx, 140);
  try {
    const band = new Sprite(laserTexture());
    band.anchor.set(0.5);
    band.blendMode = 'add';
    band.tint = 0xff2414;
    band.width = Math.max(W, H) * 2.2;
    band.height = Math.min(W, H) * 0.5;
    band.rotation = -0.17;
    band.alpha = 0;
    root.addChild(band);
    fx.sfx('braam', { gain: 0.8 });
    fx.sfx('heartbeat', { gain: 0.8, delay: 300 });
    void fx.letterbox(true, 300);
    void fx.vignetteTo(0.85, 400, 0x000000);
    void fx.grade('duoRed', 3000, 1, 160, 500);
    await cam.home;
    const focus = fx.toScreen(kv ? { x: kv.x, y: kv.y } : focusOf(fx, ctx));
    const at = tiltTarget(fx, focus, port ? 0.5 : 0.56);
    band.position.set(W * 0.5, at.y + Math.min(W, H) * 0.06);
    // Fast in (most of the lean happens in the first beats), the king already framed.
    const rz = (chance(0.5) ? -1 : 1) * (port ? 0.3 : 0.42);
    const tilt = fx.tiltIn({ rx: 0.9, rz, zoom: port ? 1.8 : 2.1, focus, at }, 620, E.outCubic);
    void clock.anim(2600, (k, raw) => {
      if (!band.destroyed) band.alpha = Math.min(1, raw * 4) * (0.55 + Math.sin(raw * 18) * 0.06);
    }, E.linear);
    await tilt;
    if (kv && !kv.destroyed && Math.abs(kv.rotation) < 0.2) {
      const dir = chance(0.5) ? 1 : -1;
      const y0 = kv.y;
      fx.sfx('slam', { gain: 0.7, delay: 380 });
      void clock.anim(700, (k) => {
        if (kv.destroyed) return;
        kv.rotation = dir * (Math.PI / 2) * 0.92 * k;
        kv.y = y0 + fx.sq * 0.22 * k;
        layShadow(kv, Math.max(0, Math.min(1, k)));
      }, E.outBounce);
    }
    await showCard(fx, ctx, 'trailer', tiltCardPos(fx, focus, rz), 1100, { color: C.bone, accent: 0xff4a3a });
    await clock.wait(300);
    void clock.anim(300, (k) => {
      if (!band.destroyed) band.alpha *= 1 - k;
    });
    await fx.vignetteTo(0, 300);
  } finally {
    cam.release();
    done();
  }
}

/** Foggy, desaturated board tilted away; tension. */
export async function shotFogNoir(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const port = isPortrait(fx);
  const cam = holdCameraHome(fx, 140);
  try {
    const fogs: Sprite[] = [];
    for (let i = 0; i < 9; i++) {
      const f = new Sprite(radialTexture(128, 0, 1.1));
      f.anchor.set(0.5);
      f.tint = 0xa8a8b0;
      f.alpha = 0;
      f.width = f.height = Math.max(W, H) * rand(0.35, 0.75);
      f.position.set(rand(-W * 0.1, W * 1.1), rand(0, H));
      (f as any)._v = rand(-40, 40);
      (f as any)._a = rand(0.08, 0.2);
      fogs.push(f);
      root.addChild(f);
    }
    fx.sfx('riser', { gain: 0.45 });
    fx.sfx('heartbeat', { gain: 0.6 });
    void fx.vignetteTo(0.8, 400);
    void fx.grade('duoNoir', 2600, 1, 200, 500);
    await cam.home;
    const focus = fx.toScreen(focusOf(fx, ctx));
    const at = tiltTarget(fx, focus);
    const rz = chance(0.5) ? 0.32 : -0.32;
    void fx.tiltIn({ rx: 0.62, rz, zoom: port ? 1.6 : 1.45, focus, at }, 700, E.outCubic);
    const cardP = (async () => {
      await clock.wait(450);
      await showCard(fx, ctx, 'noir', tiltCardPos(fx, focus, rz), 900);
    })();
    await clock.anim(2200, (k, raw) => {
      if (root.destroyed) return;
      for (const f of fogs) {
        f.x += ((f as any)._v * clock.lastScaledDt) / 1000;
        f.alpha = (f as any)._a * Math.min(1, raw * 3) * (raw > 0.85 ? (1 - raw) / 0.15 : 1);
      }
    }, E.linear);
    await cardP;
    await fx.vignetteTo(0, 300);
  } finally {
    cam.release();
    done();
  }
}

/** Squares along a sliding path between two squares. */
function pathSquares(from: string, to: string, type: PieceType): string[] {
  const f0 = from.charCodeAt(0) - 97;
  const r0 = from.charCodeAt(1) - 49;
  const f1 = to.charCodeAt(0) - 97;
  const r1 = to.charCodeAt(1) - 49;
  const df = Math.sign(f1 - f0);
  const dr = Math.sign(r1 - r0);
  const straight = f0 === f1 || r0 === r1 || Math.abs(f1 - f0) === Math.abs(r1 - r0);
  if (type === 'n' || !straight) return [from, to];
  const out: string[] = [];
  let f = f0;
  let r = r0;
  while (true) {
    out.push(String.fromCharCode(97 + f) + String(r + 1));
    if (f === f1 && r === r1) break;
    f += df;
    r += dr;
    if (out.length > 9) break;
  }
  return out;
}

/** Monochrome board leaning back, the move's path glowing neon. */
export async function shotNeonPath(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const neon = 0x22e6ff;
  const squares = ctx.from && ctx.to ? pathSquares(ctx.from, ctx.to, ctx.type) : ctx.to ? [ctx.to] : [];
  // Glow is faked with stacked translucent shapes (no full-screen glow filter).
  const g = new Graphics();
  fx.stage.underFx.addChild(g);
  const untrackG = fx.track(() => !g.destroyed && g.destroy());
  const bars = new Graphics();
  bars.blendMode = 'add';
  root.addChild(bars);
  const cam = holdCameraHome(fx, 140);
  try {
    void fx.grade('tealkeep', 2600, 1, 160, 500);
    void fx.vignetteTo(0.75, 400);
    fx.sfx('whoosh', { gain: 0.6 });
    const lit: string[] = [];
    const drawSquares = (pulse: number) => {
      g.clear();
      const s = fx.sq;
      lit.forEach((sq, i) => {
        const p = fx.center(sq);
        const a = (i === lit.length - 1 ? 0.95 : 0.7) * pulse;
        for (let k = 3; k >= 1; k--) {
          const pad = s * 0.09 * k;
          g.roundRect(p.x - s / 2 - pad, p.y - s / 2 - pad, s + pad * 2, s + pad * 2, pad).fill({ color: neon, alpha: a * 0.07 });
        }
        g.rect(p.x - s / 2 + 2, p.y - s / 2 + 2, s - 4, s - 4).fill({ color: neon, alpha: a * 0.7 });
        g.rect(p.x - s / 2 + 2, p.y - s / 2 + 2, s - 4, s - 4).stroke({ color: 0xffffff, alpha: a * 0.8, width: 2 });
      });
    };
    const barsDraw = (k: number) => {
      bars.clear();
      const w = W * 0.5 * k;
      const th = Math.max(3, Math.min(W, H) * 0.008);
      const inset = Math.max(fx.letterboxBar(), H * 0.05) + th * 4;
      for (const y of [inset, H - inset]) {
        for (let j = 4; j >= 1; j--) bars.rect(W / 2 - w, y - th * j, w * 2, th * (2 * j + 1)).fill({ color: neon, alpha: 0.06 });
        bars.rect(W / 2 - w, y, w * 2, th).fill(neon);
        bars.rect(W / 2 - w, y + th * 0.3, w * 2, th * 0.4).fill(0xffffff);
      }
    };
    void clock.anim(400, (k) => !bars.destroyed && barsDraw(k), E.outExpo);
    await cam.home;
    // Frame the whole path: its middle at the pivot, zoomed only as far as the path still fits.
    const ends = squares.length ? [fx.toScreen(fx.center(squares[0])), fx.toScreen(fx.center(squares[squares.length - 1]))] : [];
    const mid = squares.length ? fx.toScreen(fx.center(squares[Math.floor(squares.length / 2)])) : fx.toScreen(focusOf(fx, ctx));
    const span = ends.length ? Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y) + fx.sq * 1.5 : fx.sq * 2;
    const zoom = Math.max(1, Math.min(1.6, (Math.min(W, H * 1.2) * 0.78) / span));
    const at = { x: W * 0.5, y: H * 0.5 };
    await fx.tiltIn({ rx: 0.66, rz: chance(0.5) ? -0.6 : 0.55, zoom, focus: mid, at }, 560, E.outCubic);
    for (const sq of squares) {
      lit.push(sq);
      drawSquares(1);
      fx.sfx('tick', { gain: 0.35, rate: 1.2 + lit.length * 0.08 });
      await clock.wait(60);
    }
    fx.sfx('zap', { gain: 0.7 });
    const cardP = showCard(fx, ctx, 'neon', shotCardPos(fx, 'center', 0.82, 0.8), 900, { accent: neon });
    await clock.anim(1300, (k, raw) => {
      if (!g.destroyed) drawSquares(0.75 + Math.sin(raw * 30) * 0.25);
    }, E.linear);
    await cardP;
    await clock.anim(250, (k) => {
      if (!g.destroyed) g.alpha = 1 - k;
      if (!bars.destroyed) bars.alpha = 1 - k;
    });
    await fx.vignetteTo(0, 250);
  } finally {
    cam.release();
    untrackG();
    if (!g.destroyed) g.destroy();
    done();
  }
}

/** Violet aura edit: the hero piece burns in a pool of light, everything else sinks into purple. */
export async function shotAura(fx: Fx, ctx: ShotContext): Promise<void> {
  const v = ctx.view;
  const at = v && !v.destroyed ? { x: v.x, y: v.y } : focusOf(fx, ctx);
  const pink = pick([0xff4fd8, 0xc77dff, 0x7df9ff]);
  fx.sfx('sparkle', { gain: 0.7 });
  fx.sfx('bass-drop', { gain: 0.6 });
  // Not at full strength: the duotone maps a white piece and the light
  // squares to the same pale pink, and the hero vanished into the board.
  void fx.grade('duoViolet', 1700, 0.62, 150, 350); // ends with the card, not after it
  const stop = v && !v.destroyed ? fx.aura(v, pink, 5, true) : () => {};
  void fx.spotlightOn(at, 0.7, 2.2, 260);
  void fx.focus(at, 1.45, 420, E.outExpo, { rot: rand(-0.06, 0.06) });
  void fx.rgbSplit(7, 1400);
  void fx.bloom(0.7, 1600);
  if (ctx.focusSq && ctx.focusSq !== ctx.to) void fx.squareFlash(ctx.focusSq, 0xff3b6b, 1500, 0.7);
  fx.burst(at, 'magic', [pink, 0xffffff], 1.3);
  // The card goes on the far side of the hero (it used to sit on top of a piece on the back rank).
  await clock.wait(220);
  const hy = fx.toScreen(at).y;
  await showCard(fx, ctx, 'slam', cardAway(fx, hy), 800, { accent: pink });
  void fx.spotlightOff(320);
  void clock.wait(500).then(stop);
}

/** High-contrast ink poster with a slow push. */
export async function shotInk(fx: Fx, ctx: ShotContext): Promise<void> {
  const at = focusOf(fx, ctx);
  fx.sfx('impact', { gain: 0.8, rate: 0.85 });
  fx.sfx('reverse', { gain: 0.4, hitIn: 260 });
  void fx.grade('ink', 2300, 1, 60, 400);
  void fx.vignetteTo(0.7, 300);
  await fx.focus(at, 1.35, 260, E.outExpo, { rot: rand(-0.08, 0.08) });
  // The slow push stops with the card: a fixed-length camTo kept zooming
  // after the shot, fighting settle() as the board came back.
  const cam = fx.stage.camera;
  const z0 = cam.zoom;
  const push = clock.newGroup();
  const stopPush = () => clock.cancelGroup(push);
  const untrackPush = fx.track(stopPush);
  if (fx.on.camera) void clock.anim(1900, (k) => (cam.zoom = z0 * (1 + 0.08 * k)), E.linear, { group: push });
  const hy = fx.toScreen(at).y;
  try {
    await showCard(fx, ctx, chance(0.5) ? 'noir' : 'slam', cardAway(fx, hy, chance(0.5) ? 'left' : 'right'), 1000);
  } finally {
    stopPush();
    untrackPush();
  }
  // Fades out under settle() instead of holding a dead, zoomed beat after the card.
  void fx.vignetteTo(0, 300);
}

// ---------------------------------------------------------------------
// "he.. SACRIFICED. THE ROOOOK!!!!!"
// ---------------------------------------------------------------------

const SAC_NAMES: Record<PieceType, string> = { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' };

/** Stretch the vowel the way a commentator screams it. */
function scream(name: string, n: number): string {
  const i = name.search(/[AEIOU]/);
  const vowel = name === 'ROOK' ? 'O' : name === 'QUEEN' ? 'E' : name === 'KNIGHT' ? 'I' : name === 'BISHOP' ? 'I' : name[i] ?? 'O';
  const at = name.indexOf(vowel);
  return name.slice(0, at + 1) + vowel.repeat(n) + name.slice(at + 1);
}

/** The board piece of `type` drawn at (or nearest to) world point `at`. */
function pieceNear(fx: Fx, type: PieceType, at: Pt): PieceView | undefined {
  let best: PieceView | undefined;
  let bd = fx.sq * 0.6;
  for (const v of fx.board.pieces.values()) {
    if (v.destroyed || v.type !== type) continue;
    const d = Math.hypot(v.x - at.x, v.y - at.y);
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return best;
}

/**
 * The rook sacrifice meme. The board freezes and drains to gray with the rook
 * still in color and lit (it sits above the grade), "he.." is whispered,
 * "SACRIFICED." is stamped, then the rook jumps into a hero shot over red
 * rays while "THE ROOOOOK!!!!!" grows into a scream; it ends by flying the
 * rook back onto its square as the color returns, leaving nothing behind.
 * Written for the rook (the director only plays it for rook moves); any other
 * piece still works, with its own name.
 */
export async function sacrificeMeme(fx: Fx, type: PieceType, at: Pt, view?: PieceView): Promise<void> {
  if (!fx.on.captions) return;
  fx.onShot?.(true);
  try {
    await memeBody(fx, type, at, view);
  } finally {
    fx.onShot?.(false);
  }
}

async function memeBody(fx: Fx, type: PieceType, at: Pt, given?: PieceView): Promise<void> {
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const port = isPortrait(fx);
  const name = SAC_NAMES[type] ?? 'PIECE';
  const view = given && !given.destroyed ? given : pieceNear(fx, type, at);
  const color: Color = view?.color ?? 'w';
  const tex = fx.board.texHi(color, type);
  const { root, done } = topRoot(fx);
  const sprite = view?.sprite;
  const shown = sprite?.visible ?? true;
  const restore = () => {
    if (sprite && !sprite.destroyed) sprite.visible = shown;
  };
  const untrackRestore = fx.track(restore);
  const wait = (ms: number) => clock.wait(ms, false);
  const anim = (ms: number, fn: (k: number, raw: number) => void, ease: Ease = E.linear) => clock.anim(ms, fn, ease, { scaled: false });
  const anton = 'Anton, Impact, sans-serif';
  // Planned length, so the gray grade fades out exactly with the outro.
  const OUTRO_AT = 2070;
  fx.audio.duck(0.85, 200);
  try {
    // --- Layers (screen space, above the grade) ---
    const dark = fullRect(fx, 0x000000);
    dark.alpha = 0;
    const rays = new Graphics();
    rays.alpha = 0;
    rays.blendMode = 'add';
    const burst = new Sprite(radialTexture(256, 0, 1.4));
    burst.anchor.set(0.5);
    burst.blendMode = 'add';
    burst.tint = 0xff2a1a;
    burst.alpha = 0;
    const lamp = new Sprite(radialTexture(256, 0, 1.8));
    lamp.anchor.set(0.5);
    lamp.blendMode = 'add';
    lamp.tint = 0xffc46b;
    lamp.alpha = 0;
    const hero = new Sprite(tex);
    hero.anchor.set(0.5);
    const glow = new GlowFilter({ distance: 12, outerStrength: 0, innerStrength: 0, color: 0xffc46b, quality: 0.2 });
    hero.filters = [glow];
    const words = new Container();
    root.addChild(dark, rays, burst, lamp, hero, words);
    let pose = screenPose(fx, view, at);
    applyPose(hero, pose);
    if (sprite) sprite.visible = false;
    // Hero follows its square while the camera moves (until the hero shot takes over).
    // The rook also rises a little off its square (more on a phone, where a
    // square is small) and is kept clear of the screen edge.
    let follow = true;
    let punch = 1;
    let lift = 1;
    const LIFT = port ? 1.5 : 1.18;
    const off = fx.stage.onTick(() => {
      if (hero.destroyed) return;
      if (follow) {
        pose = screenPose(fx, undefined, view && !view.destroyed ? { x: view.x, y: view.y } : at);
        const h = pose.h * punch * lift;
        const mx = Math.min(W / 2, h * 0.6);
        const my = Math.min(H / 2, h * 0.6 + fx.letterboxBar());
        pose = { ...pose, h, x: clamp(pose.x, mx, W - mx), y: clamp(pose.y, my, H - my) };
        applyPose(hero, pose);
      }
      lamp.position.set(hero.x, hero.y);
      lamp.width = lamp.height = (hero.height || pose.h) * 3.2;
    });
    const untrackOff = fx.track(off);

    // --- Beat 0: freeze frame. The board goes gray, the rook stays lit. ---
    fx.sfx('heartbeat', { gain: 0.52 });
    void fx.flash(0xffffff, 0.3, 140);
    void fx.letterbox(true, 240);
    void fx.grade('duoNoir', OUTRO_AT + 450, 1, 140, 420);
    void fx.vignetteTo(0.8, 260);
    void fx.focus(at, 1.3, 320, E.outExpo);
    // The gray board also sinks into shadow, so the lit rook and the words carry the frame.
    const DIM = 0.4;
    void anim(260, (k) => {
      if (lamp.destroyed) return;
      lamp.alpha = 0.5 * k;
      lift = 1 + (LIFT - 1) * k;
      dark.alpha = DIM * k;
      glow.outerStrength = 2.2 * k;
    }, E.outCubic);
    await wait(160);

    // --- Beat 1: "he.." whispered, the dots typed one by one, on the far side of the rook. ---
    const textY = (rookY: number) => (rookY > H * 0.56 ? H * (port ? 0.2 : 0.24) : H * (port ? 0.81 : 0.78));
    const heSize = port ? W * 0.11 : S * 0.095;
    const heStyle = {
      fontFamily: '"Oswald Variable", Oswald, sans-serif',
      fontWeight: '500',
      fill: 0xffffff,
      letterSpacing: heSize * 0.08,
      stroke: { color: 0x000000, width: heSize * 0.08, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.85, blur: heSize * 0.18, distance: 0, angle: 0 },
    };
    const he = new Text({ text: 'he..', style: { ...heStyle, fontSize: Math.round(heSize) } as any });
    const heW = he.width;
    he.text = 'he';
    he.anchor.set(0, 0.5);
    const y1 = textY(pose.y);
    he.position.set(W / 2 - heW / 2, y1);
    he.alpha = 0;
    words.addChild(he);
    fx.sfx('reverse', { gain: 0.45, hitIn: 510 });
    await anim(125, (k) => {
      if (he.destroyed) return;
      he.alpha = k;
      he.y = y1 + (1 - k) * heSize * 0.25;
    }, E.outCubic);
    for (const dots of ['he.', 'he..']) {
      await wait(105);
      if (!he.destroyed) he.text = dots;
    }
    await wait(110);
    await anim(65, (k) => !he.destroyed && (he.alpha = 1 - k), E.inQuad);
    he.destroy();

    // --- Beat 2: "SACRIFICED." stamped; the rook takes the hit. ---
    const sacSize = fitFont('SACRIFICED.', { fontFamily: anton }, W * 0.86, S * 0.16);
    const sac = new Text({
      text: 'SACRIFICED.',
      style: {
        fontFamily: anton,
        fontSize: Math.round(sacSize),
        fill: 0xffffff,
        letterSpacing: sacSize * 0.02,
        stroke: { color: 0x000000, width: sacSize * 0.09, join: 'round' },
        dropShadow: { color: 0x000000, alpha: 0.8, blur: sacSize * 0.08, distance: sacSize * 0.04, angle: Math.PI / 2 },
      } as any,
    });
    sac.anchor.set(0.5);
    const y2 = textY(pose.y);
    sac.position.set(W / 2, y2);
    sac.alpha = 0;
    words.addChild(sac);
    await anim(110, (k) => {
      if (sac.destroyed) return;
      sac.scale.set(1.9 - 0.9 * k);
      sac.alpha = k;
    }, E.inQuad);
    fx.sfx('slam', { gain: 0.9 });
    fx.shake(0.45);
    fx.hitStop(70);
    void fx.flash(0xffffff, 0.25, 120);
    void fx.bump(0.06, 200);
    void anim(220, (k) => {
      punch = 1 + 0.16 * (1 - k);
    }, E.outCubic);
    await anim(330, (k) => !sac.destroyed && sac.scale.set(1 + 0.03 * k), E.linear);
    await anim(70, (k) => {
      if (sac.destroyed) return;
      sac.alpha = 1 - k;
      sac.scale.set(1.03 + 0.12 * k);
    }, E.inQuad);
    sac.destroy();

    // --- Beat 3: the scream. Hero shot of the rook over red rays; the name grows. ---
    fx.audio.unduck(120);
    fx.sfx('bass-drop', { gain: 1 });
    void fx.flash(0xffffff, 0.55, 160);
    void fx.impactFrames(2);
    const heroH = port ? Math.min(W * 0.56, H * 0.3) : Math.min(H * 0.44, W * 0.3);
    const heroPose: Pose = { x: W / 2, y: port ? H * 0.34 : H * 0.38, h: heroH, rot: 0 };
    void fx.speedLines(fx.stage.screenToWorld(heroPose.x, heroPose.y), 720, 0xffffff, 0.48);
    follow = false;
    const fromPose = { ...pose };
    burst.position.set(heroPose.x, heroPose.y);
    burst.width = burst.height = heroH * 3.2;
    rays.position.set(heroPose.x, heroPose.y);
    const R = Math.hypot(W, H);
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2) / 32;
      rays.poly([0, 0, Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R]).fill({ color: i % 2 ? 0xff3a20 : 0xff7a3a, alpha: 0.55 });
    }
    void anim(160, (k) => {
      if (dark.destroyed) return;
      dark.alpha = DIM + (0.55 - DIM) * k;
      rays.alpha = 0.32 * k;
      burst.alpha = 0.9 * k;
    }, E.outCubic);
    await anim(155, (k) => !hero.destroyed && applyPose(hero, lerpPose(fromPose, heroPose, k)), E.outBack);
    fx.shake(0.5);
    // Text: "THE" in white, the screaming name in red. One line on landscape, two stacked on a phone.
    const maxO = port ? 3 : 4;
    const finalName = `${scream(name, maxO)}!`;
    const nameSize = port
      ? fitFont(finalName, { fontFamily: anton }, W * 0.9, S * 0.2)
      : fitFont(`THE ${finalName}`, { fontFamily: anton }, W * 0.9, S * 0.2);
    const bigStyle = (size: number, fill: number) => ({
      fontFamily: anton,
      fontSize: Math.round(size),
      fill,
      stroke: { color: 0x000000, width: size * 0.1, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.75, blur: size * 0.05, distance: size * 0.06, angle: Math.PI / 2 },
    });
    const theSize = port ? nameSize * 0.72 : nameSize;
    const the = new Text({ text: 'THE', style: bigStyle(theSize, 0xffffff) as any });
    const big = new Text({ text: '', style: bigStyle(nameSize, 0xff2d1f) as any });
    const block = new Container();
    block.addChild(the, big);
    words.addChild(block);
    const heroBottom = heroPose.y + heroH * 0.5;
    const blockY = port ? heroBottom + (H - heroBottom) * 0.36 : heroBottom + (H - fx.letterboxBar() - heroBottom) * 0.5;
    block.position.set(W / 2, blockY);
    const layoutWords = () => {
      if (port) {
        the.anchor.set(0.5, 1);
        big.anchor.set(0.5, 0);
        the.position.set(0, -nameSize * 0.02);
        big.position.set(0, -nameSize * 0.06);
      } else {
        the.anchor.set(0, 0.5);
        big.anchor.set(0, 0.5);
        const gap = nameSize * 0.22;
        const total = the.width + gap + big.width;
        the.position.set(-total / 2, 0);
        big.position.set(-total / 2 + the.width + gap, 0);
      }
    };
    // Stretch the word in three beats. Keep the baseline still so the
    // final hold reads at any refresh rate.
    let last = -1;
    await anim(460, (_, t) => {
      if (big.destroyed) return;
      const beat = t < 0.24 ? 0 : t < 0.54 ? 1 : 2;
      if (beat !== last) {
        big.text = beat === 2 ? finalName : scream(name, beat);
        layoutWords();
        last = beat;
      }
      const age = Math.min(1, (t - [0, 0.24, 0.54][beat]) / 0.21);
      block.scale.set(1 + 0.09 * (1 - E.outCubic(age)));
      rays.rotation = 0.12 * t;
      hero.scale.set((heroH / tex.height) * (1 + t * 0.05));
    });
    fx.shake(0.26);
    fx.burst(at, 'sparks', [0xff3b2f, 0xffc04d, 0xffffff], 0.8);
    await anim(270, k => {
      if (block.destroyed) return;
      block.scale.set(1 + 0.03 * k);
      rays.rotation = 0.12 + 0.03 * k;
    }, E.outSine);

    // --- Beat 4: out. The words punch out, the rook flies home, the color comes back. ---
    fx.audio.unduck(300);
    void fx.vignetteTo(0, 380);
    void fx.letterbox(false, 380);
    void fx.camReset(420);
    void anim(220, (k) => {
      if (block.destroyed) return;
      block.alpha = 1 - k;
      block.scale.set(1.03 + 0.25 * k);
    }, E.inQuad);
    const heroFrom: Pose = { x: hero.x, y: hero.y, h: heroH * 1.05, rot: hero.rotation };
    await anim(420, (k) => {
      if (hero.destroyed) return;
      // Re-read the square every frame: the camera is easing home underneath.
      const home = screenPose(fx, undefined, view && !view.destroyed ? { x: view.x, y: view.y } : at);
      applyPose(hero, lerpPose(heroFrom, home, k));
      glow.outerStrength = 2.2 * (1 - k);
      lamp.alpha = 0.5 * (1 - k);
      dark.alpha = 0.55 * (1 - k);
      rays.alpha = 0.32 * (1 - k);
      burst.alpha = 0.9 * (1 - k);
    }, E.inOutCubic);
    off();
    untrackOff();
  } finally {
    untrackRestore();
    restore();
    done();
    fx.audio.unduck(300);
  }
}

// ---------------------------------------------------------------------
// Eclipse: black silhouette against a blood-red moon
// ---------------------------------------------------------------------

export async function cutEclipse(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const port = isPortrait(fx);
  const red = ctx.color === 'b' ? 0xff2a1a : chance(0.5) ? 0xff2a1a : 0xfff1d6;
  root.addChild(fullRect(fx, 0x070103));
  const sky = new Sprite(radialTexture(256, 0, 1.2));
  sky.anchor.set(0.5);
  sky.tint = red === 0xfff1d6 ? 0x3a2a14 : 0x3a0505;
  sky.width = W * 1.6;
  sky.height = H * 1.6;
  sky.position.set(W * 0.5, H * 0.42);
  root.addChild(sky);
  const moonX = port ? W * 0.5 : W * (chance(0.5) ? 0.42 : 0.58);
  const moonY = port ? H * 0.36 : H * 0.42;
  const R = port ? Math.min(H * 0.38, W * 0.44) : H * 0.38;
  const halo = new Sprite(radialTexture(256, 0.32, 2.4));
  halo.anchor.set(0.5);
  halo.blendMode = 'add';
  halo.tint = red;
  halo.width = halo.height = R * 4.2;
  halo.position.set(moonX, moonY);
  const moon = new Graphics();
  moon.circle(0, 0, R).fill(red === 0xfff1d6 ? 0xfff1d6 : 0xd81c10);
  moon.circle(-R * 0.08, -R * 0.1, R * 0.86).fill({ color: red === 0xfff1d6 ? 0xffffff : 0xff3a24, alpha: 0.65 });
  for (let i = 0; i < 9; i++) moon.circle(rand(-R * 0.6, R * 0.6), rand(-R * 0.6, R * 0.6), R * rand(0.05, 0.16)).fill({ color: 0x000000, alpha: 0.08 });
  moon.position.set(moonX, moonY);
  root.addChild(halo, moon);
  const heroH = port ? heroFit(fx, H * 0.6, 0.86) : H * 0.78;
  const hx = W * 0.5;
  const hy = port ? H * 0.58 : H * 0.62;
  const hero = heroSprite(ctx.tex, heroH);
  hero.position.set(hx, hy);
  const rim = rimLightFilter();
  const u = uniforms(rim);
  const dx = moonX - hx;
  const dy = moonY - hy;
  const dl = Math.hypot(dx, dy) || 1;
  u.uDir = new Float32Array([dx / dl * 0.5, dy / dl]);
  u.uDist = Math.max(5, heroH * 0.01);
  u.uBase = new Float32Array([0.02, 0.0, 0.0]);
  u.uRim = new Float32Array(red === 0xfff1d6 ? [1, 0.95, 0.85] : [1, 0.69, 0.6]);
  u.uRimStrength = 2.2;
  u.uFalloff = 0.4;
  hero.filters = [rim];
  root.addChild(hero);
  const embers = new Graphics();
  root.addChild(embers);
  const em = Array.from({ length: 40 }, () => ({ x: rand(0, W), y: rand(0, H), v: rand(20, 80), s: rand(1, 3) }));
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.7 });
    fx.sfx('braam', { gain: 0.6, delay: 100 });
    const cardP = (async () => {
      await clock.wait(450);
      await showCard(fx, ctx, 'trailer', shotCardPos(fx, 'center', 0.87, 0.88), 900, { accent: red === 0xfff1d6 ? C.gold : 0xff5a46 });
    })();
    await clock.anim(2000, (k, raw) => {
      if (root.destroyed) return;
      const z = 1 + raw * 0.08;
      root.scale.set(z);
      root.position.set((W - W * z) / 2, (H - H * z) / 2);
      halo.alpha = 0.75 + Math.sin(raw * 12) * 0.08;
      embers.clear();
      const dt = clock.lastScaledDt / 1000;
      for (const e of em) {
        e.y -= e.v * dt;
        e.x += Math.sin(e.y * 0.02) * 0.4;
        if (e.y < 0) e.y = H;
        embers.circle(e.x, e.y, e.s).fill({ color: red, alpha: 0.6 });
      }
    }, E.linear);
    await cardP;
  }, 'flash');
  done();
}

// ---------------------------------------------------------------------
// Character intro card (fighting-game style): THE KNIGHT
// ---------------------------------------------------------------------

export interface IntroInfo {
  name: string;
  epithet?: string;
  stats?: string;
}

/**
 * The piece lifts off its square into a character card: name on a slanted
 * band in its side's color, epithet and stats typed underneath, then it flies
 * back onto its square. The card sits above the gray grade, so the band keeps
 * its color while the board behind drains.
 */
export async function introCard(fx: Fx, view: PieceView, info: IntroInfo, sideColor: number): Promise<void> {
  if (view.destroyed || !fx.on.captions) return;
  fx.onShot?.(true);
  const { root, done } = topRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const port = isPortrait(fx);
  const sprite = view.sprite;
  const shown = sprite.visible;
  const restore = () => {
    if (!sprite.destroyed) sprite.visible = shown;
  };
  const untrackRestore = fx.track(restore);
  const anim = (ms: number, fn: (k: number, raw: number) => void, ease: Ease = E.linear) => clock.anim(ms, fn, ease, { scaled: false });
  try {
    const stats = info.stats ?? '';
    void fx.grade('mono', 1500 + stats.length * 22 + 700, 0.85, 120, 320);
    const dim = fullRect(fx, 0x0b0b16);
    dim.alpha = 0;
    root.addChild(dim);
    const tex = fx.board.texHi(view.color, view.type);
    const start = screenPose(fx, view, { x: view.x, y: view.y });
    const targetH = port ? heroFit(fx, H * 0.34, 0.62) : Math.min(H * 0.5, W * 0.32);
    const target: Pose = port ? { x: W * 0.5, y: H * 0.3, h: targetH, rot: 0 } : { x: W * 0.24, y: H * 0.56, h: targetH, rot: 0 };
    const shadow = new Sprite(tex);
    shadow.anchor.set(0.5);
    shadow.tint = 0x000000;
    shadow.alpha = 0.55;
    const hero = new Sprite(tex);
    hero.anchor.set(0.5);
    hero.filters = [new OutlineFilter({ thickness: Math.max(3, targetH * 0.012), color: 0xffffff, quality: 0.2 })];
    root.addChild(shadow, hero);
    applyPose(hero, start);
    applyPose(shadow, start);
    sprite.visible = false;
    // Text block: right of the hero on landscape, under it on a phone.
    const nameX = port ? W * 0.08 : W * 0.42;
    const maxW = port ? W * 0.84 : W * 0.52;
    const anton = 'Anton, Impact, sans-serif';
    const nameSize = fitFont(info.name, { fontFamily: anton }, maxW, S * 0.17);
    const nameY = port ? H * 0.62 : H * 0.47;
    const bh = nameSize * 1.25;
    const band = new Graphics();
    // Long enough to keep sliding to the left while the card holds.
    const run = W * 0.05;
    if (port) band.poly([-20, nameY - bh * 0.62, W + 20 + run, nameY - bh * 0.81, W + 20 + run, nameY + bh * 0.45, -20, nameY + bh * 0.6]).fill(sideColor);
    else band.poly([nameX - nameSize * 0.55, nameY - bh * 0.62, W + 20 + run, nameY - bh * 0.81, W + 20 + run, nameY + bh * 0.45, nameX - nameSize * 0.8, nameY + bh * 0.6]).fill(sideColor);
    band.alpha = 0.94;
    band.x = W;
    root.addChild(band);
    const ghosts: Text[] = [];
    for (let i = 3; i >= 0; i--) {
      const t = new Text({ text: info.name, style: { fontFamily: anton, fontSize: Math.round(nameSize), fill: i === 0 ? 0xffffff : sideColor, stroke: { color: 0x000000, width: nameSize * 0.06, join: 'round' } } as any });
      t.anchor.set(0, 0.5);
      t.alpha = i === 0 ? 1 : 0.3;
      t.position.set(W * 1.5, -H);
      ghosts.push(t);
      root.addChild(t);
    }
    const epiTop = nameY + bh * 0.6 + S * 0.02;
    let epi: Text | null = null;
    let epiSize = 0;
    if (info.epithet) {
      const epiStyle = { fontFamily: 'Cinzel, serif', fontWeight: '900' };
      epiSize = fitFont(info.epithet, epiStyle, maxW * 0.86, S * 0.05);
      epi = new Text({ text: info.epithet, style: { ...epiStyle, fontSize: Math.round(epiSize), fill: 0xffffff, letterSpacing: epiSize * 0.12, dropShadow: { color: 0x000000, alpha: 0.8, blur: epiSize * 0.2, distance: 0, angle: 0 } } as any });
      epi.anchor.set(0, 0);
      epi.alpha = 0;
      epi.position.set(nameX, epiTop);
      root.addChild(epi);
    }
    const monoStyle = { fontFamily: '"JetBrains Mono", monospace', fontWeight: '700' };
    const statsSize = stats ? Math.max(11, fitFont(stats, monoStyle, maxW, S * 0.028)) : 12;
    const statsText = new Text({ text: '', style: { ...monoStyle, fontSize: Math.round(statsSize), fill: 0xe8e8e8, letterSpacing: statsSize * 0.04 } as any });
    statsText.anchor.set(0, 0);
    statsText.position.set(nameX, epi ? epiTop + epiSize * 1.6 : epiTop);
    root.addChild(statsText);
    fx.sfx('record-scratch', { gain: 0.7 });
    fx.audio.duck(0.9, 120);
    await anim(320, (k) => {
      if (root.destroyed) return;
      dim.alpha = 0.72 * Math.min(1, k);
      const p = lerpPose(start, target, k);
      applyPose(hero, p);
      applyPose(shadow, { ...p, x: p.x + targetH * 0.03 * k, y: p.y + targetH * 0.03 * k });
    }, E.outBack);
    fx.sfx('impact', { gain: 0.9 });
    fx.shake(0.35);
    // From the hit until it leaves, every layer of the card keeps drifting at its own
    // pace (the piece comes closer, the band and the name slide on): the card is read
    // for a second or more, and a still picture that long looks like a hang.
    const slide = { band: W, name: 0, epi: S * 0.04 };
    const holdMs = 260 + stats.length * 22 + 700;
    let pose = target;
    const life = clock.newGroup();
    const untrackLife = fx.track(() => clock.cancelGroup(life));
    void clock.anim(holdMs + 400, (_k, raw) => {
      if (root.destroyed) return;
      const t = (raw * (holdMs + 400)) / holdMs;
      pose = { x: target.x + W * 0.012 * t, y: target.y - targetH * 0.012 * t, h: targetH * (1 + 0.07 * t), rot: -0.018 * t };
      applyPose(hero, pose);
      const lift = targetH * (0.03 + 0.012 * t);
      applyPose(shadow, { ...pose, x: pose.x + lift, y: pose.y + lift });
      band.x = slide.band - run * 0.7 * t;
      ghosts.forEach((g, i) => {
        if (g.destroyed) return;
        const lag = Math.max(0, slide.name - (3 - i) * 0.08);
        g.position.set(nameX - W * 0.014 * t + W * 0.4 * (1 - E.outExpo(Math.min(1, lag / 0.76))) + (3 - i) * nameSize * (0.05 + 0.025 * t), nameY);
      });
      if (epi) epi.x = nameX + slide.epi - W * 0.008 * t;
      statsText.x = nameX - W * 0.004 * t;
    }, E.linear, { scaled: false, group: life });
    void anim(240, (k) => (slide.band = W * (1 - k)), E.outExpo);
    await anim(260, (k) => (slide.name = k));
    if (epi) {
      const e = epi;
      void anim(260, (k) => {
        if (e.destroyed) return;
        e.alpha = k;
        slide.epi = (1 - k) * S * 0.04;
      }, E.outCubic);
    }
    for (let i = 1; i <= stats.length; i++) {
      if (statsText.destroyed) break;
      statsText.text = stats.slice(0, i);
      if (i % 2) fx.sfx('tick', { gain: 0.15, rate: 1.8 });
      await clock.wait(22, false);
    }
    await clock.wait(700, false);
    fx.audio.unduck(200);
    // Out: the text slides off, the piece flies back onto its square, both from where they are by now.
    clock.cancelGroup(life);
    untrackLife();
    const texts = [...ghosts, epi, statsText].filter((t): t is Text => !!t);
    const held = pose;
    const bandAt = band.x;
    await anim(340, (k) => {
      if (root.destroyed) return;
      const home = screenPose(fx, undefined, { x: view.x, y: view.y });
      const p = lerpPose(held, home, k);
      applyPose(hero, p);
      applyPose(shadow, { ...p, x: p.x + targetH * 0.042 * (1 - k), y: p.y + targetH * 0.042 * (1 - k) });
      shadow.alpha = 0.55 * (1 - k);
      dim.alpha = 0.72 * (1 - k);
      band.x = bandAt + W * 0.6 * k;
      band.alpha = 0.94 * (1 - k);
      for (const t of texts) {
        if (!t.destroyed) t.alpha = Math.min(t.alpha, 1 - Math.min(1, k * 1.6));
      }
    }, E.inOutCubic);
  } finally {
    untrackRestore();
    restore();
    done();
    fx.onShot?.(false);
  }
}

// ---------------------------------------------------------------------
// Caution-tape ribbons with a repeating word
// ---------------------------------------------------------------------

export async function ribbons(fx: Fx, word: string, dur = 1800, color = 0xffe600, ink = 0x0a0908): Promise<void> {
  if (!fx.on.captions) return;
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  // Sized by the short side: on a phone the screen height made a tape a fifth of the width tall.
  const bandH = Math.min(W, H) * 0.085;
  // Across the board (on a phone the board is not at the screen's middle).
  const L = fx.stage.layout;
  const bc = fx.toScreen({ x: L.boardX + L.boardSize / 2, y: L.boardY + L.boardSize / 2 });
  const cy = Math.max(H * 0.3, Math.min(H * 0.7, bc.y));
  const mkRibbon = (angle: number, y: number, dir: number) => {
    const c = new Container();
    const len = Math.hypot(W, H) * 1.6;
    const g = new Graphics();
    g.rect(-len / 2, -bandH / 2, len, bandH).fill(color);
    for (let x = -len / 2; x < len / 2; x += bandH * 0.6) {
      g.poly([x, -bandH / 2, x + bandH * 0.3, -bandH / 2, x + bandH * 0.15, -bandH / 2 + bandH * 0.12, x - bandH * 0.15, -bandH / 2 + bandH * 0.12]).fill(ink);
      g.poly([x, bandH / 2, x + bandH * 0.3, bandH / 2, x + bandH * 0.15, bandH / 2 - bandH * 0.12, x - bandH * 0.15, bandH / 2 - bandH * 0.12]).fill(ink);
    }
    const reps = Math.max(8, Math.ceil(len / (bandH * 0.55 * (word.length * 0.5 + 2))) + 2);
    const text = new Text({ text: Array(reps).fill(word).join('  ·  '), style: { fontFamily: 'Anton, Impact, sans-serif', fontSize: bandH * 0.55, fill: ink, letterSpacing: bandH * 0.04 } as any });
    text.anchor.set(0.5);
    c.addChild(g, text);
    c.rotation = angle;
    c.position.set(W / 2, y);
    (c as any)._t = text;
    (c as any)._dir = dir;
    root.addChild(c);
    return c;
  };
  const a = mkRibbon(-0.21, cy - bandH * 0.6, 1);
  const b = mkRibbon(0.19, cy + bandH * 0.6, -1);
  fx.sfx('slam', { gain: 0.8 });
  fx.sfx('impact', { gain: 0.6, delay: 90 });
  await clock.anim(dur, (k, raw) => {
    if (root.destroyed) return;
    const inK = Math.min(1, raw / 0.14);
    for (const r of [a, b]) {
      const t = (r as any)._t as Text;
      t.x = (r as any)._dir * (raw * W * 0.45 - W * 0.2);
      r.scale.set(1, E.outBack(inK));
    }
    root.alpha = raw > 0.85 ? (1 - raw) / 0.15 : 1;
  }, E.linear);
  done();
}

// ---------------------------------------------------------------------
// Targeting reticle locking onto a piece
// ---------------------------------------------------------------------

export async function reticle(fx: Fx, at: Pt, label: string, dur = 1300, color = 0xff3b30): Promise<void> {
  const g = new Graphics();
  fx.stage.overFx.addChild(g);
  const txt = new Text({ text: '', style: { fontFamily: '"JetBrains Mono", monospace', fontWeight: '700', fontSize: Math.max(11, fx.sq * 0.17), fill: color } as any });
  txt.anchor.set(0, 0.5);
  fx.stage.overFx.addChild(txt);
  const untrack = fx.track(() => {
    if (!g.destroyed) g.destroy();
    if (!txt.destroyed) txt.destroy();
  });
  const s = fx.sq;
  // The label goes to the left of the target when it would leave the screen on the right.
  txt.text = label;
  const leftSide = fx.toScreen({ x: at.x + s + txt.width, y: at.y }).x > fx.W - 6;
  txt.text = '';
  if (leftSide) txt.anchor.set(1, 0.5);
  fx.sfx('tick', { gain: 0.5, rate: 2.2 });
  fx.sfx('tick', { gain: 0.5, rate: 2.4, delay: 110 });
  fx.sfx('tick', { gain: 0.6, rate: 2.7, delay: 200 });
  fx.sfx('zap', { gain: 0.4, delay: 300 });
  await clock.anim(dur, (k, raw) => {
    if (g.destroyed) return;
    g.clear();
    const lock = Math.min(1, raw / 0.25);
    const scale = 1 + 2 * (1 - E.outBack(lock));
    const r = s * 0.62 * scale;
    const b = s * 0.22;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.moveTo(at.x + sx * r, at.y + sy * (r - b)).lineTo(at.x + sx * r, at.y + sy * r).lineTo(at.x + sx * (r - b), at.y + sy * r);
    }
    g.stroke({ color, width: Math.max(2, s * 0.05), alpha: 0.95 });
    const rot = raw * 3;
    for (let i = 0; i < 12; i++) {
      const a0 = rot + (i * Math.PI) / 6;
      g.arc(at.x, at.y, s * 0.9, a0, a0 + 0.3).stroke({ color, width: 2, alpha: 0.7 });
      g.moveTo(at.x + Math.cos(-rot * 1.4 + (i * Math.PI) / 6) * s * 0.75, at.y + Math.sin(-rot * 1.4 + (i * Math.PI) / 6) * s * 0.75);
      g.arc(at.x, at.y, s * 0.75, -rot * 1.4 + (i * Math.PI) / 6, -rot * 1.4 + (i * Math.PI) / 6 + 0.18).stroke({ color, width: 1.5, alpha: 0.5 });
    }
    g.moveTo(at.x - s * 1.2, at.y).lineTo(at.x - s * 0.3, at.y).moveTo(at.x + s * 0.3, at.y).lineTo(at.x + s * 1.2, at.y).stroke({ color, width: 1.5, alpha: 0.6 });
    g.moveTo(at.x, at.y - s * 1.2).lineTo(at.x, at.y - s * 0.3).moveTo(at.x, at.y + s * 0.3).lineTo(at.x, at.y + s * 1.2).stroke({ color, width: 1.5, alpha: 0.6 });
    if (!txt.destroyed) {
      const n = Math.floor(Math.min(1, raw / 0.6) * label.length);
      txt.text = label.slice(0, n) + (n < label.length && Math.random() < 0.5 ? '█' : '');
      txt.position.set(at.x + (leftSide ? -s : s) * 1.0, at.y - s * 0.95);
      txt.alpha = raw > 0.85 ? (1 - raw) / 0.15 : 1;
    }
    g.alpha = raw > 0.85 ? (1 - raw) / 0.15 : 1;
  }, E.linear);
  untrack();
  if (!g.destroyed) g.destroy();
  if (!txt.destroyed) txt.destroy();
}

// ---------------------------------------------------------------------
// Smash cut to black with one word
// ---------------------------------------------------------------------

const ONE_WORDS = ['BUT...', 'THEN.', 'WAIT.', 'SILENCE.', 'AND THEN...', 'NOBODY SAW IT.', 'HE KNEW.', 'ONE MOVE.'];

export async function blackCut(fx: Fx, word = pick(ONE_WORDS), ms = 650, under?: () => void, flash = 0.8): Promise<void> {
  if (!fx.on.captions) return under?.();
  fx.onShot?.(true);
  const { root, done } = cutRoot(fx);
  try {
    root.addChild(fullRect(fx, 0x000000));
    const S = Math.min(fx.W, fx.H);
    const t = new Text({ text: word, style: { fontFamily: '"Oswald Variable", Oswald, sans-serif', fontWeight: '500', fontSize: S * 0.075, fill: 0xffffff, letterSpacing: S * 0.018 } as any });
    t.anchor.set(0.5);
    t.position.set(fx.W / 2, fx.H / 2);
    root.addChild(t);
    fx.audio.duck(1, 15);
    // The word keeps coming closer: black is a held breath, not a stopped film.
    void clock.anim(ms + 200, (_, q) => !t.destroyed && t.scale.set(1 + 0.07 * q), E.linear);
    if (fx.safe) {
      // No hard cut between a bright board and black.
      root.alpha = 0;
      await clock.anim(140, (k) => !root.destroyed && (root.alpha = k), E.inOutSine);
    }
    await clock.wait(fx.safe ? ms - 140 : ms, false);
    under?.();
    if (fx.safe) await clock.anim(200, (k) => !root.destroyed && (root.alpha = 1 - k), E.inOutSine);
  } finally {
    done();
    fx.onShot?.(false);
  }
  fx.audio.unduck(20);
  if (flash > 0) void fx.flash(0xffffff, flash, 90);
  fx.shake(0.4);
}
