/**
 * Cinematic shots: full-screen cutaways (the edit cuts away from the board
 * to a stylized close-up of the piece) and board shots that lean the whole
 * board back in 3D. Each piece type has its own pool of signature shots.
 */
import { BlurFilter, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { Color, PieceType } from '../analysis/types.ts';
import type { PieceView } from '../render/board.ts';
import type { Fx, Pt, CardText, CardStyle } from './kit.ts';
import { makeSigil } from './sigils.ts';
import { rimLightFilter, uniforms } from './filters.ts';
import { clock, E, chance, pick, rand, weighted } from './tween.ts';
import { C } from './palette.ts';
import { laserTexture, radialTexture } from '../render/textures.ts';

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

const recentShots: ShotKind[] = [];

export function pickShot(type: PieceType, hint?: 'check' | 'mate' | 'brilliant' | 'blunder' | 'sacrifice'): ShotKind {
  let pool = POOLS[type].slice();
  if (hint === 'mate' || hint === 'check') pool = [['redDoom', 5], ['eclipse', 2.5], ['fog', 2], ...pool];
  if (hint === 'brilliant') pool = [['neon', 4], ['aura', 3], ['cosmos', 2], ...pool];
  if (hint === 'blunder') pool = [['ink', 4], ['fog', 3], ['redDoom', 1]];
  if (hint === 'sacrifice') pool = [['rim', 3], ['manga', 3], ['sigil', 2], ...pool];
  // Avoid repeating the last two shots.
  const weightedPool = pool.map(([k, w]) => [k, recentShots.slice(-2).includes(k) ? w * 0.15 : w] as [ShotKind, number]);
  const k = weighted(weightedPool);
  recentShots.push(k);
  if (recentShots.length > 6) recentShots.shift();
  return k;
}

export async function playShot(fx: Fx, kind: ShotKind, ctx: ShotContext): Promise<void> {
  fx.onShot?.(true);
  try {
    await runShot(fx, kind, ctx);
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
// Helpers
// ---------------------------------------------------------------------

function cutRoot(fx: Fx): { root: Container; done: () => void } {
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

function fullRect(fx: Fx, color: number): Graphics {
  return new Graphics().rect(-50, -50, fx.W + 100, fx.H + 100).fill(color);
}

function heroSprite(tex: Texture, height: number): Sprite {
  const s = new Sprite(tex);
  s.anchor.set(0.5);
  s.scale.set(height / tex.height);
  return s;
}

/** Cut in with a flash or glitch, run `body`, cut out. */
async function cut(fx: Fx, root: Container, body: () => Promise<void>, how: 'flash' | 'glitch' | 'hard' = 'flash'): Promise<void> {
  root.alpha = 1;
  if (how === 'flash') void fx.flash(0xffffff, 0.9, 140);
  else if (how === 'glitch') {
    void fx.glitch(160, 1);
    void fx.rgbSplit(14, 200);
  }
  fx.sfx(how === 'glitch' ? 'glitch' : 'swoosh', { gain: 0.7 });
  await body();
  void fx.flash(0xffffff, 0.75, 160);
  fx.sfx('reverse', { gain: 0.45, rate: 1.4 });
}

/** Camera-like jitter for a cutaway root. */
function jitter(root: Container, amp: number, ms: number): Promise<void> {
  return clock.anim(ms, (k) => {
    if (root.destroyed) return;
    const a = amp * (1 - k);
    root.x = (Math.random() - 0.5) * a;
    root.y = (Math.random() - 0.5) * a;
  }, E.linear).then(() => {
    if (!root.destroyed) root.position.set(0, 0);
  });
}

function cardPos(fx: Fx, side: 'left' | 'right' | 'center', y = 0.78): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  const m = fx.W * 0.07;
  if (side === 'left') return { x: m, y: fx.H * y, align: 'left' };
  if (side === 'right') return { x: fx.W - m, y: fx.H * y, align: 'right' };
  return { x: fx.W / 2, y: fx.H * y, align: 'center' };
}

function showCard(fx: Fx, ctx: ShotContext, style: CardStyle, pos: { x: number; y: number; align: 'left' | 'right' | 'center' }, hold: number, extra: { color?: number; accent?: number } = {}): Promise<void> {
  if (!ctx.card) return Promise.resolve();
  return fx.storyCard(ctx.card, style, { x: pos.x, y: pos.y, align: pos.align, hold, sfx: false, ...extra });
}

/** Where the "eye" (or crown) of a piece sits, relative to its sprite size. */
function eyeOffset(type: PieceType, color: Color): { x: number; y: number } {
  if (type === 'n') return { x: -0.13, y: -0.2 };
  if (type === 'p') return { x: 0, y: -0.3 };
  return { x: 0, y: -0.36 + (color === 'b' ? 0.02 : 0) };
}

// ---------------------------------------------------------------------
// Cutaways
// ---------------------------------------------------------------------

/** Giant silhouette in darkness with a single rim light and haze. */
export async function cutRimLight(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const fromLeft = chance(0.6);
  root.addChild(fullRect(fx, 0x050505));
  const haze = new Sprite(radialTexture(256, 0, 1.5));
  haze.anchor.set(0.5);
  haze.tint = 0x9aa0a8;
  haze.alpha = 0.14;
  haze.width = haze.height = H * 1.6;
  haze.position.set(fromLeft ? W * 0.15 : W * 0.85, H * 0.25);
  haze.blendMode = 'add';
  root.addChild(haze);
  const hero = heroSprite(ctx.tex, H * 1.3);
  hero.position.set(fromLeft ? W * 0.6 : W * 0.4, H * 0.6);
  hero.rotation = (fromLeft ? -1 : 1) * rand(0.04, 0.12);
  if (!fromLeft) hero.scale.x *= -1;
  const rim = rimLightFilter();
  const u = uniforms(rim);
  const d = fromLeft ? [-0.78, -0.62] : [0.78, -0.62];
  u.uDir = new Float32Array(d);
  u.uDist = Math.max(6, H * 0.011);
  u.uRim = new Float32Array(ctx.accent === undefined ? [1, 1, 1] : [((ctx.accent >> 16) & 255) / 255, ((ctx.accent >> 8) & 255) / 255, (ctx.accent & 255) / 255]);
  u.uRimStrength = 1.9;
  hero.filters = [rim];
  root.addChild(hero);
  // Light source bloom at the frame edge.
  const lamp = new Sprite(radialTexture(256, 0.05, 2.2));
  lamp.anchor.set(0.5);
  lamp.blendMode = 'add';
  lamp.width = lamp.height = H * 0.9;
  lamp.position.set(fromLeft ? -H * 0.1 : W + H * 0.1, H * 0.18);
  lamp.alpha = 0.35;
  root.addChild(lamp);
  const eyeCol = ctx.eye ?? (ctx.type === 'n' ? 0xff2a2a : undefined);
  let glint: Container | null = null;
  if (eyeCol !== undefined) {
    glint = new Container();
    const halo = new Sprite(radialTexture(128, 0, 2.2));
    halo.anchor.set(0.5);
    halo.blendMode = 'add';
    halo.tint = eyeCol;
    halo.width = halo.height = H * 0.16;
    const line = new Sprite(laserTexture());
    line.anchor.set(0.5);
    line.blendMode = 'add';
    line.tint = eyeCol;
    line.width = H * 0.5;
    line.height = H * 0.02;
    const dot = new Sprite(radialTexture(64, 0.3, 1));
    dot.anchor.set(0.5);
    dot.blendMode = 'add';
    dot.width = dot.height = H * 0.025;
    glint.addChild(halo, line, dot);
    glint.alpha = 0;
    root.addChild(glint);
  }
  const eyeOff = eyeOffset(ctx.type, ctx.color);
  // Drifting smoke.
  const smoke: Sprite[] = [];
  for (let i = 0; i < 7; i++) {
    const sm = new Sprite(radialTexture(128, 0, 1.2));
    sm.anchor.set(0.5);
    sm.tint = 0x7a7f86;
    sm.alpha = rand(0.05, 0.12);
    sm.width = sm.height = H * rand(0.5, 1.1);
    sm.position.set(rand(0, W), rand(H * 0.2, H));
    (sm as any)._v = rand(-30, 30);
    smoke.push(sm);
    root.addChild(sm);
  }
  const dur = 1700;
  await cut(fx, root, async () => {
    fx.sfx(chance(0.5) ? 'braam' : 'boom', { gain: 0.7 });
    fx.sfx('heartbeat', { gain: 0.6, delay: 250 });
    const pos = cardPos(fx, fromLeft ? 'left' : 'right', 0.74);
    const cardP = showCard(fx, ctx, 'noir', pos, 900);
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const snap = raw < 0.12 ? 1.18 - 0.18 * E.outExpo(raw / 0.12) : 1;
      const s = (H * 1.3) / ctx.tex.height * snap * (1 + raw * 0.07);
      hero.scale.set(fromLeft ? s : -s, s);
      lamp.alpha = 0.3 + Math.sin(raw * 40) * 0.03 + (raw > 0.1 && raw < 0.14 ? 0.2 : 0);
      if (glint) {
        const hs = (H * 1.3) * (1 + raw * 0.07);
        glint.position.set(hero.x + (fromLeft ? 1 : -1) * eyeOff.x * hs, hero.y + eyeOff.y * hs);
        const on = raw < 0.35 ? 0 : Math.min(1, (raw - 0.35) / 0.06);
        glint.alpha = on * (0.85 + Math.sin(raw * 30) * 0.15);
        if (raw > 0.35 && !(glint as any)._sfx) {
          (glint as any)._sfx = true;
          fx.sfx('sparkle', { gain: 0.5 });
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
    const gs = heroSprite(t, H * rand(0.22, 0.34));
    gs.tint = 0x6f7fb8;
    gs.alpha = 0.22;
    gs.position.set(i % 2 ? W * 0.82 : W * 0.18, H * (0.25 + i * 0.3));
    gs.rotation = rand(-0.5, 0.5);
    gs.filters = [new BlurFilter({ strength: 3 })];
    ghosts.push(gs);
    root.addChild(gs);
  }
  const hero = heroSprite(ctx.tex, H * 0.52);
  hero.tint = 0xdde6ff;
  hero.position.set(W * 0.46, H * 0.48);
  const glow = new GlowFilter({ distance: 10, outerStrength: 1.2, innerStrength: 0, color: 0x7fa8ff, quality: 0.15 });
  hero.filters = [glow];
  root.addChild(hero);
  // Eye flare: soft glow + horizontal anamorphic streak.
  const eye = eyeOffset(ctx.type, ctx.color);
  const flare = new Container();
  const core = new Sprite(radialTexture(128, 0, 2));
  core.anchor.set(0.5);
  core.blendMode = 'add';
  const eyeCol = ctx.eye ?? 0xcfe0ff;
  core.tint = eyeCol;
  const streak = new Sprite(laserTexture());
  streak.anchor.set(0.5);
  streak.blendMode = 'add';
  streak.tint = ctx.eye ?? 0x8fb6ff;
  const pupil = new Sprite(radialTexture(64, 0.25, 1));
  pupil.anchor.set(0.5);
  pupil.blendMode = 'add';
  pupil.tint = 0xffffff;
  flare.addChild(pupil);
  flare.addChild(core, streak);
  flare.alpha = 0;
  root.addChild(flare);
  const dur = 1900;
  await cut(fx, root, async () => {
    fx.sfx('riser', { gain: 0.45 });
    const cardP = (async () => {
      await clock.wait(500);
      await showCard(fx, ctx, 'neon', cardPos(fx, 'right', 0.8), 800, { color: C.bone, accent: 0x7fa8ff });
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
      const s = (H * 0.52) / ctx.tex.height * (1 + raw * 0.08);
      hero.scale.set(s);
      hero.y = H * 0.48 + Math.sin(t * 2.2) * H * 0.01;
      hero.rotation = Math.sin(t * 1.3) * 0.04;
      flare.position.set(hero.x + eye.x * H * 0.52 * (1 + raw * 0.08), hero.y + eye.y * H * 0.52);
      if (raw > 0.32 && !ignited) {
        ignited = true;
        fx.sfx('sparkle', { gain: 0.9 });
        fx.sfx('zap', { gain: 0.5 });
        fx.shake(0.25);
      }
      const ig = raw < 0.32 ? 0 : Math.min(1, (raw - 0.32) / 0.08);
      const pulse = 1 + Math.sin(t * 18) * 0.08;
      flare.alpha = ig;
      core.width = core.height = H * 0.12 * pulse * (1 + ig * 0.4);
      pupil.width = pupil.height = H * 0.028 * (0.8 + ig * 0.4);
      streak.width = W * 0.55 * ig * pulse;
      streak.height = H * 0.035;
      glow.outerStrength = 1 + ig * 2.2;
    }, E.linear);
    await cardP;
  }, chance(0.5) ? 'flash' : 'glitch');
  done();
}

/** Manga panel: white page, black speed lines, the piece's sigil slams in. */
export async function cutManga(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  root.addChild(fullRect(fx, 0xf4f2ee));
  const lines = new Graphics();
  root.addChild(lines);
  const drawLines = () => {
    lines.clear();
    for (let i = 0; i < 46; i++) {
      const y = rand(0, H);
      const len = W * rand(0.25, 0.95);
      const x = rand(-W * 0.3, W * 0.6);
      const th = rand(1.5, H * 0.022);
      lines.rect(x, y, len, th).fill({ color: 0x0a0908, alpha: rand(0.55, 1) });
    }
  };
  drawLines();
  const echo = heroSprite(ctx.tex, H * 0.5);
  echo.tint = 0x0a0908;
  echo.alpha = 0.55;
  echo.position.set(W / 2, H * 0.1);
  echo.filters = [new BlurFilter({ strength: 6 })];
  root.addChild(echo);
  const sigil = makeSigil(ctx.type, H * 0.42, 'black');
  sigil.position.set(W / 2, H * 0.36);
  sigil.scale.set(0);
  root.addChild(sigil);
  const hero = heroSprite(ctx.tex, H * 0.42);
  hero.tint = 0x0a0908;
  hero.position.set(W / 2, H * 0.74);
  root.addChild(hero);
  const dur = 1500;
  await cut(fx, root, async () => {
    fx.sfx('whoosh', { gain: 0.7 });
    void jitter(root, H * 0.02, 260);
    let acc = 0;
    const off = fx.stage.onTick(() => {
      acc += clock.lastScaledDt;
      if (acc > 45) {
        acc = 0;
        if (!lines.destroyed) drawLines();
      }
    });
    fx.track(off);
    await clock.wait(140);
    fx.sfx('impact', { gain: 0.9 });
    fx.sfx('punch', { gain: 0.5 });
    fx.shake(0.5);
    const cardP = showCard(fx, ctx, 'manga', cardPos(fx, 'center', 0.92), 700, { color: 0x0a0908, accent: C.red });
    await clock.anim(dur, (k, raw) => {
      if (root.destroyed) return;
      const s = raw < 0.1 ? E.outBack(raw / 0.1) : 1 + (raw - 0.1) * 0.06;
      sigil.scale.set(s);
      sigil.rotation = (1 - Math.min(1, raw / 0.1)) * -0.4;
      hero.y = H * 0.74 - Math.sin(Math.min(1, raw / 0.08) * Math.PI) * H * 0.02;
    }, E.linear);
    off();
    await cardP;
  }, 'flash');
  done();
}

/** Neon sigil over violet light streaks, the piece glowing below. */
export async function cutSigil(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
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
  const sigil = makeSigil(ctx.type, H * 0.62, 'white');
  sigil.position.set(W * 0.48, H * 0.42);
  sigil.filters = [new GlowFilter({ distance: 10, outerStrength: 2.4, color: hue, quality: 0.15 })];
  sigil.alpha = 0;
  root.addChild(sigil);
  const hero = heroSprite(ctx.tex, H * 0.38);
  hero.position.set(W * 0.74, H * 0.76);
  hero.filters = [new GlowFilter({ distance: 10, outerStrength: 2.6, color: hue, quality: 0.15 })];
  root.addChild(hero);
  const dur = 1700;
  await cut(fx, root, async () => {
    fx.sfx('zap', { gain: 0.6 });
    fx.sfx('bass-drop', { gain: 0.7, delay: 120 });
    const cardP = (async () => {
      await clock.wait(380);
      await showCard(fx, ctx, 'slam', cardPos(fx, 'left', 0.82), 650, { accent: hue });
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
      hero.y = H * 0.76 + Math.sin(raw * 12) * H * 0.006;
    }, E.linear);
    await cardP;
  }, 'glitch');
  done();
}

// ---------------------------------------------------------------------
// Board shots (3D tilt)
// ---------------------------------------------------------------------

function focusOf(fx: Fx, ctx: ShotContext): Pt {
  const sq = ctx.focusSq ?? ctx.to ?? ctx.from;
  return sq ? fx.center(sq) : { x: fx.W / 2, y: fx.H / 2 };
}

/** Red-lit board leaning back, the king falls. */
export async function shotRedDoom(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const focus = ctx.kingView ? { x: ctx.kingView.x, y: ctx.kingView.y } : focusOf(fx, ctx);
  const band = new Sprite(laserTexture());
  band.anchor.set(0.5);
  band.blendMode = 'add';
  band.tint = 0xff2414;
  band.width = W * 2.6;
  band.height = H * 0.42;
  band.rotation = -0.17;
  band.position.set(W * 0.5, H * 0.62);
  band.alpha = 0;
  root.addChild(band);
  fx.sfx('braam', { gain: 0.8 });
  fx.sfx('heartbeat', { gain: 0.8, delay: 300 });
  void fx.letterbox(true, 300);
  void fx.vignetteTo(0.9, 400, 0x000000);
  void fx.grade('duoRed', 3000, 1, 160, 500);
  const tilt = fx.tiltIn({ rx: 0.9, rz: chance(0.5) ? -0.42 : 0.4, zoom: 2.1, focus, at: { x: W * 0.6, y: H * 0.56 } }, 900, E.inOutCubic);
  void clock.anim(2600, (k, raw) => {
    if (!band.destroyed) band.alpha = Math.min(1, raw * 4) * (0.55 + Math.sin(raw * 18) * 0.06);
  }, E.linear);
  await tilt;
  const kv = ctx.kingView;
  if (kv && !kv.destroyed && Math.abs(kv.rotation) < 0.2) {
    const dir = chance(0.5) ? 1 : -1;
    const y0 = kv.y;
    fx.sfx('slam', { gain: 0.7, delay: 380 });
    void clock.anim(700, (k) => {
      if (kv.destroyed) return;
      kv.rotation = dir * (Math.PI / 2) * 0.92 * k;
      kv.y = y0 + fx.sq * 0.22 * k;
      kv.shadow.alpha = 0.6 * k;
    }, E.outBounce);
  }
  await showCard(fx, ctx, 'trailer', cardPos(fx, 'left', 0.3), 1100, { color: C.bone, accent: 0xff4a3a });
  await clock.wait(300);
  void clock.anim(300, (k) => {
    if (!band.destroyed) band.alpha *= 1 - k;
  });
  await fx.vignetteTo(0, 300);
  done();
}

/** Foggy, desaturated board tilted away; tension. */
export async function shotFogNoir(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const fogs: Sprite[] = [];
  for (let i = 0; i < 9; i++) {
    const f = new Sprite(radialTexture(128, 0, 1.1));
    f.anchor.set(0.5);
    f.tint = 0x9a9a9e;
    f.alpha = 0;
    f.width = f.height = H * rand(0.6, 1.3);
    f.position.set(rand(-W * 0.1, W * 1.1), rand(0, H));
    (f as any)._v = rand(-40, 40);
    (f as any)._a = rand(0.06, 0.16);
    fogs.push(f);
    root.addChild(f);
  }
  fx.sfx('riser', { gain: 0.45 });
  fx.sfx('heartbeat', { gain: 0.6 });
  void fx.vignetteTo(0.85, 500);
  void fx.grade('duoNoir', 2600, 1, 200, 500);
  void fx.tiltIn({ rx: 0.62, rz: chance(0.5) ? 0.32 : -0.32, zoom: 1.45, focus: focusOf(fx, ctx), at: { x: W * 0.5, y: H * 0.52 } }, 1000, E.inOutSine);
  const cardP = (async () => {
    await clock.wait(500);
    await showCard(fx, ctx, 'noir', cardPos(fx, 'center', 0.82), 900);
  })();
  await clock.anim(2300, (k, raw) => {
    if (root.destroyed) return;
    for (const f of fogs) {
      f.x += ((f as any)._v * clock.lastScaledDt) / 1000;
      f.alpha = (f as any)._a * Math.min(1, raw * 3) * (raw > 0.85 ? (1 - raw) / 0.15 : 1);
    }
  }, E.linear);
  await cardP;
  await fx.vignetteTo(0, 300);
  done();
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
  void fx.grade('tealkeep', 2600, 1, 160, 500);
  void fx.vignetteTo(0.75, 400);
  fx.sfx('whoosh', { gain: 0.6 });
  const mid = squares.length ? fx.center(squares[Math.floor(squares.length / 2)]) : focusOf(fx, ctx);
  const tilt = fx.tiltIn({ rx: 0.66, rz: chance(0.5) ? -0.6 : 0.55, zoom: 1.6, focus: mid, at: { x: W * 0.5, y: H * 0.55 } }, 700, E.outCubic);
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
    const th = Math.max(3, H * 0.008);
    for (const y of [H * 0.07, H * 0.93]) {
      for (let j = 4; j >= 1; j--) bars.rect(W / 2 - w, y - th * j, w * 2, th * (2 * j + 1)).fill({ color: neon, alpha: 0.06 });
      bars.rect(W / 2 - w, y, w * 2, th).fill(neon);
      bars.rect(W / 2 - w, y + th * 0.3, w * 2, th * 0.4).fill(0xffffff);
    }
  };
  void clock.anim(400, (k) => !bars.destroyed && barsDraw(k), E.outExpo);
  await tilt;
  for (const sq of squares) {
    lit.push(sq);
    drawSquares(1);
    fx.sfx('tick', { gain: 0.35, rate: 1.2 + lit.length * 0.08 });
    await clock.wait(70);
  }
  fx.sfx('zap', { gain: 0.7 });
  const cardP = showCard(fx, ctx, 'neon', cardPos(fx, 'center', 0.84), 900, { accent: neon });
  await clock.anim(1300, (k, raw) => {
    if (!g.destroyed) drawSquares(0.75 + Math.sin(raw * 30) * 0.25);
  }, E.linear);
  await cardP;
  await clock.anim(250, (k) => {
    if (!g.destroyed) g.alpha = 1 - k;
    if (!bars.destroyed) bars.alpha = 1 - k;
  });
  untrackG();
  if (!g.destroyed) g.destroy();
  await fx.vignetteTo(0, 250);
  done();
}

/** Violet aura edit: the hero piece burns pink, everything else purple. */
export async function shotAura(fx: Fx, ctx: ShotContext): Promise<void> {
  const v = ctx.view;
  const at = v && !v.destroyed ? { x: v.x, y: v.y } : focusOf(fx, ctx);
  const pink = pick([0xff4fd8, 0xc77dff, 0x7df9ff]);
  fx.sfx('sparkle', { gain: 0.7 });
  fx.sfx('bass-drop', { gain: 0.6 });
  void fx.grade('duoViolet', 2200, 0.8, 150, 400);
  const stop = v && !v.destroyed ? fx.aura(v, pink, 5, true) : () => {};
  void fx.focus(at, 1.45, 500, E.outExpo, { rot: rand(-0.06, 0.06) });
  void fx.rgbSplit(7, 1400);
  void fx.bloom(0.7, 1600);
  if (ctx.focusSq && ctx.focusSq !== ctx.to) void fx.squareFlash(ctx.focusSq, 0xff3b6b, 1500, 0.7);
  fx.burst(at, 'magic', [pink, 0xffffff], 1.3);
  await showCard(fx, ctx, 'slam', cardPos(fx, 'center', 0.18), 800, { accent: pink });
  setTimeout(stop, 900);
}

/** High-contrast ink poster with a slow push. */
export async function shotInk(fx: Fx, ctx: ShotContext): Promise<void> {
  const at = focusOf(fx, ctx);
  fx.sfx('impact', { gain: 0.8, rate: 0.85 });
  fx.sfx('reverse', { gain: 0.4, delay: 200 });
  void fx.grade('ink', 2300, 1, 60, 400);
  void fx.vignetteTo(0.8, 300);
  await fx.focus(at, 1.35, 260, E.outExpo, { rot: rand(-0.08, 0.08) });
  void fx.camTo({ zoom: fx.stage.camera.zoom * 1.08 }, 1900, E.linear);
  await showCard(fx, ctx, chance(0.5) ? 'noir' : 'slam', cardPos(fx, chance(0.5) ? 'left' : 'right', 0.8), 1000);
  await fx.vignetteTo(0, 300);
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

export async function sacrificeMeme(fx: Fx, type: PieceType, at: Pt): Promise<void> {
  fx.onShot?.(true);
  try {
    await memeBody(fx, type, at);
  } finally {
    fx.onShot?.(false);
  }
}

async function memeBody(fx: Fx, type: PieceType, at: Pt): Promise<void> {
  const L = fx.stage.layout;
  const S = Math.min(L.w, L.h);
  const name = SAC_NAMES[type];
  fx.audio.duck(0.85, 200);
  void fx.letterbox(true, 250);
  void fx.vignetteTo(0.9, 300);
  void fx.grade('duoNoir', 3400, 1, 200, 500);
  void fx.focus(at, 1.5, 900, E.inOutSine, { rot: rand(-0.05, 0.05) });
  const layer = new Container();
  layer.position.set(L.w / 2, L.h / 2);
  fx.cutLayer.addChild(layer);
  const untrack = fx.track(() => !layer.destroyed && layer.destroy({ children: true }));
  const mk = (text: string, font: string, size: number, color: number, extra: Record<string, unknown> = {}) => {
    const t = new Text({ text, style: { fontFamily: font, fontSize: Math.round(size), fill: color, align: 'center', ...extra } as any });
    t.anchor.set(0.5);
    layer.addChild(t);
    return t;
  };
  try {
    // Beat 1: "he.." whispered, the dots appearing one by one.
    const he = mk('he', '"Oswald Variable", Oswald, sans-serif', S * 0.07, C.bone, { fontWeight: '300', letterSpacing: S * 0.01 });
    he.alpha = 0;
    fx.sfx('reverse', { gain: 0.5 });
    await clock.anim(240, (k) => !he.destroyed && (he.alpha = k), E.outCubic);
    for (const dots of ['he.', 'he..']) {
      await clock.wait(260);
      if (!he.destroyed) he.text = dots;
      fx.sfx('tick', { gain: 0.3, rate: 0.7 });
    }
    await clock.wait(420);
    if (!he.destroyed) he.destroy();
    // Beat 2: "SACRIFICED." stamped.
    const sac = mk('SACRIFICED.', 'Anton, Impact, sans-serif', Math.min(S * 0.16, (L.w * 0.86) / (11 * 0.56)), C.bone, {
      stroke: { color: 0x000000, width: S * 0.012, join: 'round' },
      letterSpacing: S * 0.004,
    });
    sac.scale.set(1.8);
    sac.alpha = 0;
    await clock.anim(110, (k) => {
      if (sac.destroyed) return;
      sac.scale.set(1.8 - 0.8 * k);
      sac.alpha = k;
    }, E.inQuad);
    fx.sfx('slam', { gain: 0.9 });
    fx.sfx('impact', { gain: 0.6 });
    fx.shake(0.45);
    fx.hitStop(80);
    await clock.wait(650);
    if (!sac.destroyed) sac.destroy();
    // Beat 3: "THE ROOOOK!!!!!" grows into a scream.
    fx.audio.unduck(120);
    fx.sfx('bass-drop', { gain: 1 });
    fx.sfx('boom', { gain: 0.9 });
    void fx.impactFrames(2);
    void fx.speedLines(at, 1600, 0xffffff, 0.8);
    const big = mk(`THE ${name}!`, 'Anton, Impact, sans-serif', S * 0.2, C.red, {
      stroke: { color: 0x000000, width: S * 0.016, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.8, blur: S * 0.02, distance: 0, angle: 0 },
    });
    const maxW = L.w * 0.94;
    const steps = 6;
    await clock.anim(900, (k, raw) => {
      if (big.destroyed) return;
      const n = 1 + Math.floor(raw * steps);
      const bangs = 1 + Math.floor(raw * 4.99);
      big.text = `THE ${scream(name, n)}${'!'.repeat(bangs)}`;
      const fit = Math.min(1, maxW / Math.max(1, big.width / big.scale.x));
      const s = fit * (1 + Math.sin(raw * Math.PI) * 0.06);
      big.scale.set(s);
      big.x = (Math.random() - 0.5) * S * 0.012 * raw;
      big.y = (Math.random() - 0.5) * S * 0.012 * raw;
      fx.shake(0.04 + raw * 0.05);
    }, E.linear);
    void fx.rgbSplit(16, 500);
    fx.burst(at, 'sparks', [0xff3b2f, 0xffc04d, 0xffffff], 1.5);
    await clock.wait(700);
    await clock.anim(220, (k) => !layer.destroyed && (layer.alpha = 1 - k), E.inQuad);
  } finally {
    untrack();
    if (!layer.destroyed) layer.destroy({ children: true });
    fx.audio.unduck(300);
  }
  await fx.vignetteTo(0, 250);
}

// ---------------------------------------------------------------------
// Eclipse: black silhouette against a blood-red moon
// ---------------------------------------------------------------------

export async function cutEclipse(fx: Fx, ctx: ShotContext): Promise<void> {
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  const red = ctx.color === 'b' ? 0xff2a1a : chance(0.5) ? 0xff2a1a : 0xfff1d6;
  root.addChild(fullRect(fx, 0x070103));
  const sky = new Sprite(radialTexture(256, 0, 1.2));
  sky.anchor.set(0.5);
  sky.tint = red === 0xfff1d6 ? 0x3a2a14 : 0x3a0505;
  sky.width = W * 1.6;
  sky.height = H * 1.6;
  sky.position.set(W * 0.5, H * 0.42);
  root.addChild(sky);
  const moonX = W * (chance(0.5) ? 0.42 : 0.58);
  const moonY = H * 0.42;
  const R = H * 0.38;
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
  const hero = heroSprite(ctx.tex, H * 0.78);
  hero.position.set(W * 0.5, H * 0.62);
  const rim = rimLightFilter();
  const u = uniforms(rim);
  const dx = moonX - W * 0.5;
  const dy = moonY - H * 0.62;
  const dl = Math.hypot(dx, dy) || 1;
  u.uDir = new Float32Array([dx / dl * 0.5, dy / dl]);
  u.uDist = Math.max(5, H * 0.008);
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
      await showCard(fx, ctx, 'trailer', cardPos(fx, 'center', 0.9), 900, { accent: red === 0xfff1d6 ? C.gold : 0xff5a46 });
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

export async function introCard(fx: Fx, view: PieceView, info: IntroInfo, sideColor: number): Promise<void> {
  if (view.destroyed || !fx.on.captions) return;
  fx.onShot?.(true);
  const { root, done } = cutRoot(fx);
  const W = fx.W;
  const H = fx.H;
  try {
    const dim = fullRect(fx, 0x0b0b16);
    dim.alpha = 0;
    root.addChild(dim);
    void fx.grade('mono', 1900, 0.85, 120, 300);
    const start = fx.toScreen({ x: view.x, y: view.y });
    const tex = view.sprite.texture;
    const targetH = H * 0.5;
    const shadow = heroSprite(tex, fx.sq);
    shadow.tint = 0x000000;
    shadow.alpha = 0.6;
    const hero = heroSprite(tex, fx.sq);
    const { OutlineFilter } = await import('pixi-filters');
    hero.filters = [new OutlineFilter({ thickness: Math.max(3, H * 0.006), color: 0xffffff, quality: 0.2 })];
    root.addChild(shadow, hero);
    const band = new Graphics();
    const bandY = H * 0.5;
    band.poly([W * 0.36, bandY - H * 0.12, W * 1.1, bandY - H * 0.16, W * 1.1, bandY + H * 0.06, W * 0.33, bandY + H * 0.1]).fill(sideColor);
    band.alpha = 0.92;
    band.x = W;
    root.addChild(band);
    const nameSize = Math.min(H * 0.17, (W * 0.55) / Math.max(1, info.name.length * 0.52));
    const ghosts: Text[] = [];
    for (let i = 3; i >= 0; i--) {
      const t = new Text({ text: info.name, style: { fontFamily: 'Anton, Impact, sans-serif', fontSize: nameSize, fill: i === 0 ? 0xffffff : sideColor, stroke: { color: 0x000000, width: nameSize * 0.06, join: 'round' } } as any });
      t.anchor.set(0, 0.5);
      t.alpha = i === 0 ? 1 : 0.3;
      t.position.set(W * 1.5, -H);
      ghosts.push(t);
      root.addChild(t);
    }
    const epi = info.epithet
      ? new Text({ text: info.epithet, style: { fontFamily: 'Cinzel, serif', fontWeight: '900', fontSize: H * 0.04, fill: 0xffffff, letterSpacing: H * 0.008 } as any })
      : null;
    if (epi) {
      epi.anchor.set(0, 0);
      epi.alpha = 0;
      root.addChild(epi);
    }
    const stats = new Text({ text: '', style: { fontFamily: '"JetBrains Mono", monospace', fontWeight: '700', fontSize: Math.max(13, H * 0.022), fill: 0xe8e8e8, letterSpacing: H * 0.002 } as any });
    stats.anchor.set(0, 0);
    root.addChild(stats);
    fx.sfx('record-scratch', { gain: 0.7 });
    fx.audio.duck(0.9, 120);
    const nameX = W * 0.42;
    await clock.anim(320, (k) => {
      if (root.destroyed) return;
      dim.alpha = 0.72 * k;
      const x = start.x + (W * 0.24 - start.x) * k;
      const y = start.y + (H * 0.56 - start.y) * k;
      const s = (fx.sq + (targetH - fx.sq) * k) / tex.height;
      hero.position.set(x, y);
      hero.scale.set(s);
      shadow.position.set(x + H * 0.014 * k, y + H * 0.014 * k);
      shadow.scale.set(s);
    }, E.outBack, { scaled: false });
    fx.sfx('impact', { gain: 0.9 });
    fx.shake(0.35);
    void clock.anim(240, (k) => !band.destroyed && (band.x = W * (1 - k)), E.outExpo, { scaled: false });
    await clock.anim(260, (k) => {
      ghosts.forEach((g, i) => {
        if (g.destroyed) return;
        const lag = Math.max(0, k - (3 - i) * 0.08);
        g.position.set(nameX + W * 0.4 * (1 - E.outExpo(Math.min(1, lag / 0.76))) + (3 - i) * nameSize * 0.05, bandY - H * 0.03);
      });
    }, E.linear, { scaled: false });
    if (epi) {
      epi.position.set(nameX, bandY + nameSize * 0.42);
      void clock.anim(260, (k) => !epi.destroyed && (epi.alpha = k), E.outCubic, { scaled: false });
    }
    if (info.stats) {
      stats.position.set(nameX, bandY + nameSize * 0.42 + (epi ? H * 0.06 : 0));
      for (let i = 1; i <= info.stats.length; i++) {
        if (stats.destroyed) break;
        stats.text = info.stats.slice(0, i);
        if (i % 2) fx.sfx('tick', { gain: 0.15, rate: 1.8 });
        await clock.wait(22, false);
      }
    }
    await clock.wait(700, false);
    fx.audio.unduck(200);
    await clock.anim(220, (k) => !root.destroyed && (root.alpha = 1 - k), E.inQuad, { scaled: false });
  } finally {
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
  const bandH = H * 0.09;
  const mkRibbon = (angle: number, y: number, dir: number) => {
    const c = new Container();
    const len = Math.hypot(W, H) * 1.6;
    const g = new Graphics();
    g.rect(-len / 2, -bandH / 2, len, bandH).fill(color);
    for (let x = -len / 2; x < len / 2; x += bandH * 0.6) {
      g.poly([x, -bandH / 2, x + bandH * 0.3, -bandH / 2, x + bandH * 0.15, -bandH / 2 + bandH * 0.12, x - bandH * 0.15, -bandH / 2 + bandH * 0.12]).fill(ink);
      g.poly([x, bandH / 2, x + bandH * 0.3, bandH / 2, x + bandH * 0.15, bandH / 2 - bandH * 0.12, x - bandH * 0.15, bandH / 2 - bandH * 0.12]).fill(ink);
    }
    const text = new Text({ text: Array(14).fill(word).join('  ·  '), style: { fontFamily: 'Anton, Impact, sans-serif', fontSize: bandH * 0.55, fill: ink, letterSpacing: bandH * 0.04 } as any });
    text.anchor.set(0.5);
    c.addChild(g, text);
    c.rotation = angle;
    c.position.set(W / 2, y);
    (c as any)._t = text;
    (c as any)._dir = dir;
    root.addChild(c);
    return c;
  };
  const a = mkRibbon(-0.21, H * 0.45, 1);
  const b = mkRibbon(0.19, H * 0.55, -1);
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
      txt.position.set(at.x + s * 1.0, at.y - s * 0.95);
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

export async function blackCut(fx: Fx, word = pick(ONE_WORDS), ms = 650): Promise<void> {
  if (!fx.on.captions) return;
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
    await clock.wait(ms, false);
  } finally {
    done();
    fx.onShot?.(false);
  }
  fx.audio.unduck(20);
  void fx.flash(0xffffff, 0.8, 90);
  fx.shake(0.4);
}
