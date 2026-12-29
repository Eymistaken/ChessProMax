/**
 * Signature set pieces, part two: recipes read off the reference edits
 * (the king's crown eyes, judgment pillars, a sunrise behind the mated king,
 * the red LED alarm board, the screen shattering into space...) and a few
 * from the wider research (a heart monitor flatlining, a VHS rewind on a
 * blunder, a coronation).
 *
 * Every cutaway here is laid out for both a landscape screen and a portrait
 * phone: subjects are sized by both screen sides, kept inside the band the
 * cinematic bars never cover, and black pieces get a light behind them and a
 * rim so they never vanish into a dark ground.
 */
import { BlurFilter, Container, Graphics, PerspectiveMesh, Sprite, Texture } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { CardStyle, CardText, Fx, Pt } from '../kit.ts';
import { clock, E, pick, rand } from '../tween.ts';
import { C } from '../palette.ts';
import { rimLightFilter, uniforms } from '../filters.ts';
import { EyeRig } from '../eyes.ts';
import { laserTexture } from '../../render/textures.ts';
import type { EditCtx, Signature } from './types.ts';
import { onStage } from './cine.ts';
import { beamShot, dusk, kingSees } from './films3d.ts';
import { adrift, ascension, gift, pillar } from './films3dB.ts';
import { breakOut, comet, embers } from './films3dC.ts';
import { cardPos, cut, cutRoot, destroyGrab, frameOn, fullRect, glowSprite, grabWorld, heroSprite, lightningPath, moonTexture, pieceSetOf, sliceSprite } from './craft.ts';

// ---------------------------------------------------------------------
// Local stagecraft
// ---------------------------------------------------------------------

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function mixColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(mix((a >> s) & 255, (b >> s) & 255, Math.max(0, Math.min(1, t))));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The band of the screen the cinematic bars never cover, with a small margin. */
function safe(fx: Fx): { top: number; bot: number } {
  const bar = fx.letterboxBar();
  const m = Math.min(fx.W, fx.H) * 0.03;
  return { top: bar + m, bot: fx.H - bar - m };
}

/** Caption line near the top of the frame, clear of the bars. */
function capHigh(fx: Fx): number {
  return Math.max(fx.H * 0.16, safe(fx).top + Math.min(fx.W, fx.H) * 0.08);
}

/** Caption line near the bottom of the frame, clear of the bars and the skip button. */
function capLow(fx: Fx): number {
  return Math.min(fx.H * 0.84, safe(fx).bot - Math.min(fx.W, fx.H) * 0.08);
}

/**
 * A story card placed high or low so all of its lines (chapter above the
 * title; line and sub below it) stay inside the bar-free band. On a narrow
 * screen a long title is broken onto two lines first (storyCard shrinks a
 * title to the width, so one long line on a phone would end up tiny).
 */
function placeCard(fx: Fx, card: CardText, style: CardStyle, where: 'high' | 'low'): { card: CardText; y: number; top: number; bottom: number } {
  let title = card.title;
  if ((fx.W < 600 || fx.H > fx.W * 1.05) && !title.includes('\n') && title.length > 14) {
    let best = -1;
    for (let i = 0; i < title.length; i++) if (title[i] === ' ' && (best < 0 || Math.abs(i - title.length / 2) < Math.abs(best - title.length / 2))) best = i;
    if (best > 0) title = `${title.slice(0, best)}\n${title.slice(best + 1)}`;
  }
  const S = Math.min(fx.W, fx.H);
  const cinzel = style === 'trailer' || style === 'noir';
  // The title's full size (storyCard only ever shrinks it to fit the width).
  const titleH = S * (cinzel ? 0.1 : 0.15) * 1.3 * title.split('\n').length;
  const chapterH = card.chapter ? Math.max(13, S * 0.03) * 1.3 : 0;
  const lineH = card.line ? Math.max(14, S * 0.036) * 1.3 : 0;
  const subH = card.sub ? Math.max(12, S * 0.024) * 1.3 : 0;
  const above = titleH * 0.58 + chapterH;
  const below = Math.max(titleH * 0.5, titleH * 0.56 + lineH * (subH ? 1.35 : 1) + subH);
  const band = safe(fx);
  // 1.05: the card grows a little while it holds.
  const y = where === 'high' ? Math.max(capHigh(fx), band.top + above * 1.05) : Math.min(capLow(fx), band.bot - below * 1.05);
  return { card: { ...card, title }, y, top: y - above * 1.05, bottom: y + below * 1.05 };
}

/** Thin bright outline so a piece reads on any ground (fixed distance: one compiled shader). */
function rim(color: number, strength = 2): GlowFilter {
  return new GlowFilter({ distance: 10, outerStrength: strength, innerStrength: 0, color, quality: 0.2 });
}

interface PieceBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Center of the topmost opaque row (the crown tip, the head). */
  topX: number;
  /** Middle of the leftmost opaque column (a knight's muzzle). */
  leftY: number;
}

const boxCache = new WeakMap<Texture, PieceBox>();

/** Where the drawn piece sits inside its square texture (fractions of the texture). */
function pieceBox(tex: Texture): PieceBox {
  const hit = boxCache.get(tex);
  if (hit) return hit;
  let box: PieceBox = { top: 0.12, bottom: 0.88, left: 0.16, right: 0.84, topX: 0.5, leftY: 0.55 };
  try {
    const src = (tex.source as unknown as { resource?: CanvasImageSource }).resource;
    const f = tex.frame;
    if (src && f.width > 0 && f.height > 0) {
      const n = 96;
      const cv = document.createElement('canvas');
      cv.width = cv.height = n;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, n, n);
        const a = ctx.getImageData(0, 0, n, n).data;
        const on = (x: number, y: number) => a[(y * n + x) * 4 + 3] > 60;
        let top = n;
        let bottom = -1;
        let left = n;
        let right = -1;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++)
            if (on(x, y)) {
              if (y < top) top = y;
              if (y > bottom) bottom = y;
              if (x < left) left = x;
              if (x > right) right = x;
            }
        if (bottom > top && right > left) {
          let sx = 0;
          let cx = 0;
          for (let x = 0; x < n; x++) if (on(x, top)) (sx += x), cx++;
          let sy = 0;
          let cy = 0;
          for (let y = 0; y < n; y++) if (on(left, y)) (sy += y), cy++;
          box = {
            top: top / n,
            bottom: (bottom + 1) / n,
            left: left / n,
            right: (right + 1) / n,
            topX: cx ? (sx / cx + 0.5) / n : 0.5,
            leftY: cy ? (sy / cy + 0.5) / n : 0.55,
          };
        }
      }
    }
  } catch {
    /* keep the default box */
  }
  boxCache.set(tex, box);
  return box;
}

const silCache = new WeakMap<Texture, Texture>();

/** A white silhouette of a piece texture: tint it for glows, heat and ghosts (works for black pieces too). */
function silhouette(tex: Texture): Texture {
  const hit = silCache.get(tex);
  if (hit && !hit.destroyed) return hit;
  try {
    const src = (tex.source as unknown as { resource?: CanvasImageSource }).resource;
    if (!src) return tex;
    const f = tex.frame;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(f.width));
    cv.height = Math.max(1, Math.round(f.height));
    const ctx = cv.getContext('2d');
    if (!ctx) return tex;
    ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const t = Texture.from(cv);
    silCache.set(tex, t);
    return t;
  } catch {
    return tex;
  }
}

/** A piece sprite standing on `foot` (its drawn base, not the texture edge). */
function standing(tex: Texture, height: number, foot: Pt): Sprite {
  const s = heroSprite(tex, height);
  s.anchor.set(0.5, pieceBox(tex).bottom);
  s.position.set(foot.x, foot.y);
  return s;
}

/** Screen point of a texture point (u, v in 0..1) on a sprite, in `space` coordinates. */
function texPoint(space: Container, s: Sprite, u: number, v: number): Pt {
  const t = s.texture;
  const g = s.toGlobal({ x: (u - s.anchor.x) * t.width, y: (v - s.anchor.y) * t.height });
  return space.toLocal(g);
}

function starfield(w: number, h: number, n: number): Graphics {
  const g = new Graphics();
  for (let i = 0; i < n; i++) g.circle(rand(0, w), rand(0, h), rand(0.5, 1.8)).fill({ color: pick([0xdfe8ff, 0xffffff, 0xb8c8ff]), alpha: rand(0.3, 1) });
  return g;
}

function smoke(root: Container, x: number, y: number, n: number, spread: number, size: number, tint = 0x40383a): Sprite[] {
  const out: Sprite[] = [];
  for (let i = 0; i < n; i++) {
    const s = glowSprite(tint, size * rand(0.6, 1.3), rand(0.12, 0.3), 1.1);
    s.blendMode = 'normal';
    s.position.set(x + rand(-spread, spread), y + rand(-spread * 0.3, spread * 0.3));
    (s as any)._v = rand(-20, 20);
    root.addChild(s);
    out.push(s);
  }
  return out;
}

function drift(puffs: Sprite[]): void {
  for (const p of puffs) if (!p.destroyed) p.x += ((p as any)._v * clock.lastScaledDt) / 1000;
}

function screenSparks(c: EditCtx, x: number, y: number, colors: number[], power = 1): void {
  if (!c.fx.on.particles) return;
  c.fx.sp.emit({ shape: 'spark', x, y, count: 36 * power, speed: [260, 1100], life: [240, 600], size: [0.5, 1], endSize: 0.3, colors, drag: 3, align: true, stretch: 2, gravity: 380 });
}

/** Four corner brackets closing on a point (a lock-on). */
function drawBrackets(g: Graphics, x: number, y: number, r: number, color: number, width: number, alpha: number): void {
  const l = r * 0.42;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    g.moveTo(x + sx * r, y + sy * (r - l)).lineTo(x + sx * r, y + sy * r).lineTo(x + sx * (r - l), y + sy * r);
  }
  g.stroke({ color, width, alpha, cap: 'round', join: 'round' });
}

// ---------------------------------------------------------------------
// The set pieces
// ---------------------------------------------------------------------

// 1. The king sees: a giant king in black, its crown eyes flare on the drop.
async function crownEyes(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0c0c0f));
  const top = glowSprite(0x2a2a35, Math.max(W, H) * 1.1, 0.6, 1.2);
  top.position.set(W / 2, H * 0.1);
  root.addChild(top);
  // Giant, but sized by both sides: on a portrait phone a king sized by the
  // height alone is wider than the screen and its eyes land on the edges.
  const kH = Math.min(H * 1.25, W * 1.45);
  const king = heroSprite(c.enemyKingTex, kH);
  king.position.set(W / 2, W >= H ? H * 0.62 : H * 0.6);
  const rimF = rimLightFilter();
  const u = uniforms(rimF);
  u.uDir = new Float32Array([-0.3, -0.95]);
  u.uDist = Math.max(5, kH * 0.0065);
  u.uRim = new Float32Array([1, 1, 1]);
  u.uRimStrength = 1.3;
  u.uBase = new Float32Array([0.87, 0.86, 0.92]);
  u.uFalloff = 1.2;
  king.filters = [rimF];
  root.addChild(king);
  const eyeCol = c.event === 'mate' ? 0xff8a8a : 0xcfe0ff;
  const eyes = new EyeRig(root, king, pieceSetOf(fx), 'k', eyeCol, S * 0.032, { radius: 0.9 });
  await cut(fx, root, async () => {
    fx.audio.lowpass(600, 500);
    fx.sfx('heartbeat', { gain: 0.7 });
    const s00 = kH / c.enemyKingTex.height;
    await clock.anim(560, (k, raw) => {
      king.scale.set(s00 * (1 + raw * 0.07));
    }, E.linear);
    void fx.rgbSplit(10, 260);
    void fx.impactFrames(2);
    fx.audio.openFilter(60);
    fx.sfx('sub-drop', { gain: 0.9 });
    fx.sfx('impact', { gain: 0.6 });
    // Zoom rush into the eyes: the point between them glides to the frame
    // center while the king grows (no jump on the first frame).
    const e0 = eyes.eyeGlobal(0);
    const e1 = eyes.glints.length > 1 ? eyes.eyeGlobal(1) : e0;
    const ex = (e0.x + e1.x) / 2;
    const ey = (e0.y + e1.y) / 2;
    void fx.zoomBlur({ x: ex, y: ey }, 0.4, 160);
    const s0 = king.scale.x;
    const p0 = { x: king.x, y: king.y };
    const dEyes = Math.max(1, Math.hypot(e1.x - e0.x, e1.y - e0.y));
    const zMax = eyes.glints.length > 1 ? Math.max(1.05, Math.min(2.1, (W * 0.42) / dEyes)) : 1.8;
    const goal = { x: W / 2, y: H * 0.45 };
    await clock.anim(170, (k) => {
      const z = 1 + k * (zMax - 1);
      king.scale.set(s0 * z);
      king.position.set(mix(ex, goal.x, k) + (p0.x - ex) * z, mix(ey, goal.y, k) + (p0.y - ey) * z);
      eyes.update(k * 1.6, k);
    }, E.inCubic);
    fx.sfx('sparkle', { gain: 0.7 });
    const text = c.card?.title ?? pick(['THE KING SEES.', 'HE KNOWS.', 'FEAR.', 'IT IS COMING.']);
    const style = pick(['whisper', 'trailer', 'subtitle'] as const);
    const capP = fx.caption(text, style, { color: C.bone, accent: eyeCol, hold: 700, y: capLow(fx), size: style === 'whisper' ? 1.3 : 1.2 });
    const kx = king.x;
    await clock.anim(950, (k, raw) => {
      eyes.update(1.6 - raw * 0.6, 1 + raw);
      king.x = kx + Math.sin(raw * 9) * S * 0.002;
    }, E.linear);
    await capP;
  }, 'hard', 0xaab4d8);
  eyes.destroy();
  done();
}

// 2. Judgment: red pillars slam down from the sky, closing in, the last one on the victim.
async function judgment(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x050203));
  const moon = new Sprite(moonTexture(256, '#d8d0d0'));
  moon.anchor.set(0.5);
  moon.width = moon.height = S * 0.5;
  moon.position.set(W * 0.5, H * 0.3);
  moon.alpha = 0.35;
  moon.tint = 0xffb0b0;
  root.addChild(moon);
  const base = H * (W >= H ? 0.74 : 0.68);
  const vTex = c.victimTex ?? c.enemyKingTex;
  const vBox = pieceBox(vTex);
  const vH = Math.min(H * 0.3, W * 0.42);
  const vMid = base - (vBox.bottom - vBox.top) * vH * 0.5;
  // The victim stands in a red backlight with a pale rim: a black piece reads on the dark ground.
  const back = glowSprite(0xff3b4a, vH * 1.7, 0.45, 1.3);
  back.position.set(W / 2, vMid);
  const pool = glowSprite(0xff3b4a, vH * 1.9, 0.5, 1.5);
  pool.scale.y *= 0.24;
  pool.position.set(W / 2, base);
  const victim = standing(vTex, vH, { x: W / 2, y: base });
  victim.filters = [rim(0xffc8c8, 1.8)];
  const blaze = standing(silhouette(vTex), vH, { x: W / 2, y: base });
  blaze.alpha = 0;
  root.addChild(back, pool, victim, blaze);
  const pillars = new Container();
  pillars.blendMode = 'add';
  root.addChild(pillars);
  const hot = glowSprite(0xff6a6a, S * 0.7, 0, 1.4);
  hot.position.set(W / 2, base);
  root.addChild(hot);
  const puffs = smoke(root, W / 2, base, 8, W * 0.2, S * 0.4, 0x3a1010);
  for (const p of puffs) p.alpha = 0;
  // Lock-on brackets on the victim before the sentence falls.
  const lock = new Graphics();
  root.addChild(lock);
  // Side pillars fall from the outside in, alternating; the last one hits the victim.
  const n = pick([3, 4, 5]);
  const gap = Math.min(W * 0.15, S * 0.22);
  const sides: number[] = [];
  for (let j = Math.ceil((n - 1) / 2); j >= 1; j--) sides.push(-j, j);
  const order = [...sides.slice(0, n - 1).map((j) => j * gap * rand(0.9, 1.08)), 0];
  await cut(fx, root, async () => {
    fx.sfx('lock', { gain: 0.5 });
    await clock.anim(240, (k) => {
      lock.clear();
      drawBrackets(lock, W / 2, vMid, vH * (0.95 - 0.35 * k), 0xff3b4a, Math.max(2, S * 0.006), 0.95);
    }, E.outExpo);
    for (const [i, off] of order.entries()) {
      const last = i === order.length - 1;
      const x = W / 2 + off;
      const w = last ? vH * 0.62 : S * rand(0.04, 0.1);
      const p = new Graphics();
      p.rect(x - w / 2, -20, w, base + 20).fill({ color: 0xff3b4a, alpha: last ? 0.85 : rand(0.45, 0.8) });
      p.rect(x - w * 0.08, -20, w * 0.16, base + 20).fill({ color: 0xffffff, alpha: 0.95 });
      p.ellipse(x, base, w * 1.1, w * 0.22).fill({ color: 0xff8a8a, alpha: 0.7 });
      pillars.addChild(p);
      fx.sfx(i === 0 ? 'sub-drop' : 'impact', { gain: i === 0 || last ? 0.9 : 0.6 });
      void fx.flash(0xff6060, last ? 0.5 : 0.3, 70);
      fx.shake(last ? 0.55 : 0.3);
      screenSparks(c, x, base, [0xffffff, 0xff6a6a], last ? 1.1 : 0.5);
      if (last) {
        lock.clear();
        blaze.alpha = 1;
        blaze.tint = 0xffe0e0;
      }
      await fx.wait(last ? 120 : 140);
    }
    const text = c.card?.title ?? pick(['JUDGMENT.', 'SENTENCED.', 'NO APPEAL.', 'THE VERDICT IS IN.']);
    const capP = fx.caption(text, pick(['slam', 'impact', 'stack'] as const), { color: C.bone, accent: 0xff3b4a, hold: 650, y: capLow(fx) });
    let acc = 0;
    await clock.anim(1000, (k, raw) => {
      hot.alpha = 0.9 * (1 - raw * 0.6);
      for (const p of puffs) {
        p.alpha = Math.min(0.3, raw * 0.6);
        p.y -= 0.2;
      }
      drift(puffs);
      pillars.alpha = 1 - Math.max(0, raw - 0.55) / 0.45;
      // The victim burns away inside the last pillar.
      blaze.tint = mixColor(0xffe0e0, 0xff4a3a, raw * 2);
      blaze.alpha = Math.max(0, 1 - raw * 1.4);
      victim.alpha = Math.max(0, 1 - raw * 1.6);
      blaze.scale.y = victim.scale.y * (1 + raw * 0.25);
      back.alpha = 0.45 * (1 - raw);
      acc += clock.lastScaledDt;
      if (acc > 90 && raw < 0.6 && fx.on.particles) {
        acc = 0;
        fx.sp.emit({ shape: 'ember', x: W / 2, y: vMid, count: 8, spread: vH * 0.3, speed: [60, 220], angle: -Math.PI / 2, cone: 0.8, life: [500, 900], size: [0.4, 0.8], colors: [0xff6a4a, 0xffd0a0], gravity: -160 });
      }
    }, E.linear);
    await capP;
  }, 'hard', 0xff3030);
  done();
}

// 3. Sunrise: the mated king on an endless board, a white-hot sun rising behind it,
//    the king's own silhouette thrown down the floor toward the camera.
async function sunrise(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const M = Math.max(W, H);
  const { root, done } = cutRoot(fx);
  const horizon = H * (W >= H ? 0.46 : 0.44);
  const kTex = c.enemyKingTex;
  const kBox = pieceBox(kTex);
  const kH = Math.min(H * 0.34, W * 0.52);
  const foot = { x: W / 2, y: horizon + Math.min(H * 0.08, kH * 0.3) };
  root.addChild(fullRect(fx, 0x0b080a));
  // The sun: a disc rising out of the horizon (the floor hides its lower part) and its glow.
  const sunR = kH * 0.95;
  const halo = glowSprite(0xffffff, M * 1.25, 0, 1.25);
  halo.position.set(W / 2, horizon);
  const discGlow = glowSprite(0xffffff, sunR * 3.4, 0, 1.6);
  const disc = new Graphics().circle(0, 0, sunR).fill(0xffffff);
  disc.position.set(W / 2, horizon + sunR);
  discGlow.position.copyFrom(disc.position);
  root.addChild(halo, discGlow, disc);
  // Endless floor in perspective.
  const floor = new Graphics();
  floor.rect(-50, horizon, W + 100, H - horizon + 50).fill(0x0e0a0a);
  const rows = 12;
  const colW = M / 8;
  for (let r = 0; r < rows; r++) {
    const y0 = horizon + Math.pow(r / rows, 2.2) * (H - horizon);
    const y1 = horizon + Math.pow((r + 1) / rows, 2.2) * (H - horizon);
    const sx = (x: number, y: number) => W / 2 + (x - W / 2) * ((y - horizon) / (H - horizon)) * 3;
    for (let f = -12; f < 12; f++) {
      if ((r + f) % 2 === 0) continue;
      const xa = W / 2 + f * colW;
      const xb = W / 2 + (f + 1) * colW;
      floor.poly([sx(xa, y0), y0, sx(xb, y0), y0, sx(xb, y1), y1, sx(xa, y1), y1]).fill({ color: 0x2a2222, alpha: 0.8 });
    }
  }
  root.addChild(floor);
  // The sun's light running along the floor toward the camera.
  const sheen = glowSprite(0xffffff, M * 0.9, 0, 1.4);
  sheen.scale.y *= 0.22;
  sheen.position.set(W / 2, horizon + 2);
  root.addChild(sheen);
  // The shadow: the king's silhouette projected on the floor, widening as it nears the camera.
  const shadow = new PerspectiveMesh({ texture: kTex, verticesX: 10, verticesY: 10 });
  shadow.tint = 0x000000;
  shadow.alpha = 0;
  shadow.filters = [new BlurFilter({ strength: Math.max(2, kH * 0.012), quality: 2 })];
  const lenMax = Math.min(H - foot.y + kH * 0.1, kH * 2.3);
  const setShadow = (len: number) => {
    const wn = kH;
    const wf = kH * 1.9;
    const far = foot.y + len;
    const near = foot.y - (1 - kBox.bottom) * len * 0.55;
    shadow.setCorners(foot.x - wf / 2, far, foot.x + wf / 2, far, foot.x + wn / 2, near, foot.x - wn / 2, near);
  };
  setShadow(lenMax);
  const contact = new Graphics().ellipse(0, 0, kH * 0.3, kH * 0.05).fill({ color: 0x000000, alpha: 0.8 });
  contact.position.set(foot.x, foot.y);
  const king = standing(kTex, kH, foot);
  king.tint = 0x050505;
  const kRim = rim(0xffe6da, 1.1);
  king.filters = [kRim];
  root.addChild(shadow, contact, king);
  const puffs = smoke(root, W / 2, foot.y + kH * 0.1, 10, W * 0.35, M * 0.2, 0x302424);
  await cut(fx, root, async () => {
    fx.sfx('explosion', { gain: 0.7 });
    fx.sfx('sub-drop', { gain: 1 });
    fx.audio.duck(0.5, 200);
    const capP = (async () => {
      await clock.wait(500);
      const pc = placeCard(fx, c.card ?? { chapter: 'THE END', title: pick(['A NEW DAWN', 'THE SUN SETS ON A KING', 'IT IS OVER.']), line: c.facts.san }, 'trailer', 'low');
      await fx.storyCard(pc.card, 'trailer', { ...cardPos(fx, 'center', pc.y / H), hold: 900, sfx: false, accent: 0xff9a9a });
    })();
    await clock.anim(1900, (k, raw) => {
      if (root.destroyed) return;
      const light = E.outExpo(Math.min(1, raw / 0.1));
      const up = E.outCubic(Math.min(1, raw / 0.55));
      // White-hot first, then the color of a dying day.
      const col = raw < 0.5 ? mixColor(0xffffff, 0xffb0a0, raw / 0.5) : mixColor(0xffb0a0, 0xe5515a, (raw - 0.5) / 0.5);
      disc.y = horizon + sunR * (0.95 - 1.05 * up);
      discGlow.y = disc.y;
      disc.tint = col;
      discGlow.tint = col;
      halo.tint = col;
      sheen.tint = col;
      discGlow.alpha = 0.9 * light;
      halo.alpha = light * (0.85 - 0.3 * raw);
      sheen.alpha = 0.55 * light;
      kRim.color = col;
      // Long at first light, shorter as the sun climbs.
      setShadow(lenMax * (1 - 0.22 * up));
      shadow.alpha = 0.8 * light;
      drift(puffs);
    }, E.linear);
    fx.audio.unduck(800);
    await capP;
  }, 'flash');
  done();
}

// 4. LED alarm: the board fills with red dots, a lock-on frame, the targets light one by one.
async function ledAlarm(c: EditCtx): Promise<void> {
  const { fx } = c;
  const sq = fx.sq;
  const hp = fx.center(c.to);
  const tps = c.targets.map((t) => fx.center(t));
  // Frame the hero and its targets at once (also undoes any offset a previous beat left).
  if (fx.tilted) void fx.tiltOut(240);
  {
    const f = frameOn(fx, [hp, ...tps], 1.6, 1.2);
    if (f.zoom > 1.03) void fx.camTo({ cx: f.p.x, cy: f.p.y, zoom: f.zoom, rot: 0 }, 280, E.outCubic);
    else void fx.camReset(280, E.outCubic);
  }
  const dots = new Graphics();
  fx.stage.overFx.addChild(dots);
  const untrack = fx.track(() => !dots.destroyed && dots.destroy());
  const allSq: string[] = [];
  for (let f = 0; f < 8; f++) for (let r = 1; r <= 8; r++) allSq.push(String.fromCharCode(97 + f) + r);
  const keep = new Set([...c.targets, c.to]);
  const draw = (sqs: string[], density: number) => {
    dots.clear();
    for (const s of sqs) {
      if (Math.random() > density && !keep.has(s)) continue;
      const p = fx.center(s);
      const pitch = sq * 0.14;
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) dots.circle(p.x + i * pitch, p.y + j * pitch, sq * 0.045).fill({ color: keep.has(s) ? 0xff6a75 : 0xff3a4a, alpha: keep.has(s) ? 0.85 : 0.5 });
    }
  };
  fx.sfx('glitch', { gain: 0.6 });
  void fx.grade('redkeep', 2000, 0.9);
  void fx.vignetteTo(0.6, 200, 0x200000);
  for (let i = 0; i < 6; i++) {
    draw(allSq, 0.55);
    fx.sfx('tick', { gain: 0.25, rate: 1.5 });
    await fx.wait(65);
  }
  draw([...keep], 1);
  // Lock-on frame around the hero.
  const lock = new Graphics();
  lock.rect(-sq * 0.55, -sq * 0.55, sq * 1.1, sq * 1.1).stroke({ color: 0xffffff, width: sq * 0.04, alpha: 0.95 });
  lock.position.set(hp.x, hp.y);
  lock.rotation = 0.6;
  lock.scale.set(1.8);
  fx.stage.overFx.addChild(lock);
  const untrack2 = fx.track(() => !lock.destroyed && lock.destroy());
  fx.sfx('lock', { gain: 0.6 });
  await clock.anim(220, (k) => {
    lock.rotation = 0.6 * (1 - k) + 0.12;
    lock.scale.set(1.8 - 0.8 * k);
  }, E.outExpo);
  const stopEyes = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, 0xff2a2a, { intensity: 1.1 }) : () => {};
  for (const [i, t] of c.targets.entries()) {
    void fx.squareFlash(t, 0xff3040, 900, 0.7);
    void fx.beam(hp, fx.center(t), 0xffffff, 300, 0.04);
    fx.burst(fx.center(t), 'dust', [0xffffff], 0.6);
    fx.sfx('tick', { gain: 0.55, rate: 1 + i * 0.25 });
    const tv = c.board.pieceAt(t);
    if (tv) void fx.throb(tv, 0.18, 300, 1);
    await fx.wait(250);
  }
  // The caption goes on the half of the frame away from the action.
  const ys = [hp, ...tps].map((p) => fx.toScreen(p).y);
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const capY = mean < fx.H / 2 ? capLow(fx) - fx.H * 0.04 : capHigh(fx) + fx.H * 0.04;
  void fx.caption(c.card?.title ?? pick(['DANGER', 'ALL OF THEM.', 'TARGETS ACQUIRED', 'PICK ONE.']), pick(['glitch', 'stamp', 'impact'] as const), { color: C.bone, accent: 0xff3a4a, hold: 520, size: 0.85, y: capY });
  await fx.wait(600);
  stopEyes();
  await clock.anim(260, (k) => {
    dots.alpha = 1 - k;
    lock.alpha = 1 - k;
  });
  void fx.vignetteTo(0, 260);
  untrack();
  untrack2();
  if (!dots.destroyed) dots.destroy();
  if (!lock.destroyed) lock.destroy();
}

// 5. Breakout: the screen cracks and shatters toward the camera; the hero bursts out into a nebula.
async function breakout(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const M = Math.max(W, H);
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x04030c));
  const neb = new Container();
  for (const [col, x, y, s] of [[0x3a5bff, 0.3, 0.35, 1.1], [0x7a3cff, 0.7, 0.55, 1.2], [0xff7a3a, 0.55, 0.2, 0.7]] as const) {
    const g = glowSprite(col, M * s, 0.35, 1.2);
    g.position.set(W * x, H * y);
    neb.addChild(g);
  }
  neb.addChild(starfield(W, H, 180));
  neb.alpha = 0;
  root.addChild(neb);
  const hH = Math.min(H * 0.5, W * 0.78);
  const hero = heroSprite(c.heroTex, hH);
  hero.position.set(W / 2, H * 0.48);
  hero.filters = [new GlowFilter({ distance: 10, outerStrength: 1.6, innerStrength: 0, color: 0xb48cff, quality: 0.2 })];
  hero.alpha = 0;
  const heroBack = glowSprite(0x8a6cff, hH * 1.6, 0, 1.3);
  heroBack.position.copyFrom(hero.position);
  root.addChild(heroBack, hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0x9fb4ff, S * 0.03);
  // Shards: triangles fanning from the impact point, each showing its piece of the frozen frame.
  const ip = fx.toScreen(fx.center(c.to));
  const shards: { holder: Container; v: { x: number; y: number; r: number } }[] = [];
  const n = 18;
  const R = M * 1.5;
  const angles = Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 + rand(-0.12, 0.12)).sort((a, b) => a - b);
  for (let i = 0; i < n; i++) {
    const a0 = angles[i];
    const a1 = angles[(i + 1) % n] + (i === n - 1 ? Math.PI * 2 : 0);
    const holder = new Container();
    const s = new Sprite(shot.texture);
    const m = new Graphics().poly([ip.x, ip.y, ip.x + Math.cos(a0) * R, ip.y + Math.sin(a0) * R, ip.x + Math.cos(a1) * R, ip.y + Math.sin(a1) * R]).fill(0xffffff);
    holder.addChild(s, m);
    s.mask = m;
    holder.pivot.set(ip.x, ip.y);
    holder.position.set(ip.x, ip.y);
    root.addChild(holder);
    const am = (a0 + a1) / 2;
    shards.push({ holder, v: { x: Math.cos(am), y: Math.sin(am), r: rand(-0.7, 0.7) } });
  }
  const cracks = new Graphics();
  root.addChild(cracks);
  await cut(fx, root, async () => {
    fx.audio.lowpass(500, 300);
    await fx.wait(180);
    fx.sfx('glass-crack', { gain: 0.7 });
    for (const a of angles) lightningPath(cracks, ip, { x: ip.x + Math.cos(a) * M * rand(0.18, 0.45), y: ip.y + Math.sin(a) * M * rand(0.18, 0.45) }, 0x9fe6ff, Math.max(1.5, S * 0.003), 0.08, 0);
    await fx.wait(120);
    fx.audio.openFilter(40);
    fx.sfx('glass', { gain: 0.9 });
    fx.sfx('sub-drop', { gain: 0.9 });
    void fx.flash(0x9fe6ff, 0.5, 90);
    fx.shake(0.5);
    const text = c.card?.title ?? pick(['OUT OF THIS WORLD', 'BEYOND.', 'GALAXY BRAIN', 'COSMIC.']);
    const capP = (async () => {
      await clock.wait(450);
      await fx.caption(text, 'whisper', { color: C.bone, accent: 0xb48cff, hold: 900, y: capLow(fx), size: 1.5 });
    })();
    const s0 = hH / c.heroTex.height;
    let lit = false;
    await clock.anim(1500, (k, raw) => {
      if (root.destroyed) return;
      cracks.alpha = 1 - Math.min(1, raw * 4);
      for (const sh of shards) {
        const z = 1 + raw * 0.9;
        sh.holder.scale.set(z);
        sh.holder.position.set(ip.x + sh.v.x * W * 0.9 * E.inQuad(raw), ip.y + sh.v.y * H * 0.9 * E.inQuad(raw));
        sh.holder.rotation = sh.v.r * raw;
        sh.holder.alpha = 1 - Math.max(0, raw - 0.45) / 0.55;
      }
      neb.alpha = Math.min(1, raw * 2.5);
      // The hero bursts out of the hole toward the camera, then floats.
      const burst = E.outBack(Math.min(1, Math.max(0, raw - 0.06) / 0.3));
      hero.alpha = Math.min(1, Math.max(0, raw - 0.06) * 6);
      heroBack.alpha = 0.55 * hero.alpha;
      hero.scale.set(s0 * (0.45 + 0.55 * burst) * (1 + raw * 0.05));
      hero.rotation = Math.sin(raw * 3.2) * 0.06;
      hero.y = H * 0.48 + Math.sin(raw * Math.PI * 2) * S * 0.01;
      if (raw > 0.4 && !lit) {
        lit = true;
        fx.sfx('sparkle', { gain: 0.6 });
      }
      eyes.update(raw > 0.4 ? 1.1 : 0, raw * 2);
    }, E.linear);
    await capP;
  }, 'hard');
  eyes.destroy();
  done();
  destroyGrab(shot);
}

// 6. Laser: a low angle, the attacker towering in the foreground; the beam leaves
//    its crown (a knight's muzzle), crosses the frame and cuts the lit target in two.
async function laser(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const M = Math.max(W, H);
  const land = W >= H;
  const { root, done } = cutRoot(fx);
  // Push-ins scale around the frame center.
  root.pivot.set(W / 2, H / 2);
  root.position.set(W / 2, H / 2);
  const horizon = H * (land ? 0.6 : 0.5);
  root.addChild(fullRect(fx, 0x070508));
  const tTex = c.victimTex ?? c.enemyKingTex;
  const tBox = pieceBox(tTex);
  const tH = land ? Math.min(H * 0.34, W * 0.24) : Math.min(W * 0.5, H * 0.25);
  const tFoot = land ? { x: W * 0.72, y: H * 0.7 } : { x: W * 0.66, y: H * 0.5 };
  const tMid = { x: tFoot.x, y: tFoot.y - (tBox.bottom - tBox.top) * tH * 0.52 };
  const sky = glowSprite(0x4a1018, M * 1.2, 0.6, 1.1);
  sky.position.set(tFoot.x, horizon);
  root.addChild(sky);
  // Floor plane: lines running to a vanishing point behind the target.
  const floor = new Graphics();
  floor.rect(-60, horizon, W + 120, H - horizon + 60).fill(0x0d0809);
  for (let i = -12; i <= 12; i++) floor.moveTo(tFoot.x + i * M * 0.02, horizon).lineTo(tFoot.x + i * M * 0.5, H + 60);
  for (let r = 1; r < 9; r++) {
    const y = horizon + (H - horizon) * Math.pow(r / 9, 1.8);
    floor.moveTo(-60, y).lineTo(W + 60, y);
  }
  floor.stroke({ color: 0xff3b3b, width: 1, alpha: 0.13 });
  root.addChild(floor);
  // The target: a pool of light on the floor, a red backlight and a pale rim.
  const pool = glowSprite(0xff3b3b, tH * 2, 0.55, 1.6);
  pool.scale.y *= 0.26;
  pool.position.set(tFoot.x, tFoot.y);
  const back = glowSprite(0xff4a4a, tH * 1.9, 0.5, 1.3);
  back.position.copyFrom(tMid);
  const target = new Container();
  const tSprite = standing(tTex, tH, { x: 0, y: 0 });
  tSprite.filters = [rim(0xffd6cc, 2.2)];
  const tHot = standing(silhouette(tTex), tH, { x: 0, y: 0 });
  tHot.tint = 0xff7a3a;
  tHot.alpha = 0;
  target.addChild(tSprite, tHot);
  target.position.set(tFoot.x, tFoot.y);
  const reticle = new Graphics();
  root.addChild(pool, back, target, reticle);
  // The attacker: huge, low, cut off at the bottom of the frame, its crown in full view.
  const aTex = c.heroTex;
  const aBox = pieceBox(aTex);
  const aH = land ? Math.min(H * 0.8, W * 0.46) : Math.min(W * 0.9, H * 0.46);
  const aFoot = land ? { x: W * 0.22, y: H + aH * 0.06 } : { x: W * 0.33, y: H + aH * 0.02 };
  const aBack = glowSprite(c.mover === 'b' ? 0xff5a5a : 0x5a2a30, aH * 1.4, c.mover === 'b' ? 0.45 : 0.35, 1.3);
  aBack.position.set(aFoot.x, aFoot.y - (aBox.bottom - aBox.top) * aH * 0.6);
  const atk = standing(aTex, aH, aFoot);
  // Knights face left in every set: turn it toward the target.
  if (c.heroType === 'n' && tFoot.x > aFoot.x) atk.scale.x *= -1;
  atk.filters = [rim(c.mover === 'b' ? 0xffb0a0 : 0xff6a6a, c.mover === 'b' ? 2.2 : 1.2)];
  root.addChild(aBack, atk);
  const mu = c.heroType === 'n' ? { u: aBox.left + 0.015, v: aBox.leftY } : { u: aBox.topX, v: aBox.top + 0.025 };
  const muzzle = () => texPoint(root, atk, mu.u, mu.v);
  // Beam layers, the charge at the muzzle and the flare on the target, above everything.
  const beam = new Container();
  const bGlow = new Sprite(laserTexture());
  const bBody = new Sprite(laserTexture());
  const bCore = new Sprite(laserTexture());
  bGlow.tint = 0xff2a2a;
  bBody.tint = 0xff7a7a;
  bCore.tint = 0xffffff;
  for (const s of [bGlow, bBody, bCore]) {
    s.anchor.set(0, 0.5);
    s.blendMode = 'add';
    s.width = 0;
    beam.addChild(s);
  }
  const charge = glowSprite(0xff3b3b, S * 0.2, 0, 2);
  const chargeCore = glowSprite(0xffffff, S * 0.08, 0, 2);
  const flare = glowSprite(0xff3b3b, S * 0.42, 0, 1.5);
  const flareCore = glowSprite(0xffffff, S * 0.16, 0, 2);
  flare.position.copyFrom(tMid);
  flareCore.position.copyFrom(tMid);
  root.addChild(beam, charge, chargeCore, flare, flareCore);
  const thick = S * 0.05;
  const lw = Math.max(2, S * 0.006);
  await cut(fx, root, async () => {
    fx.sfx('riser', { gain: 0.45, hitIn: 420 });
    fx.sfx('lock', { gain: 0.5, delay: 120 });
    // Lock-on and charge.
    await clock.anim(420, (k) => {
      const m = muzzle();
      charge.position.copyFrom(m);
      chargeCore.position.copyFrom(m);
      charge.alpha = 0.9 * k;
      chargeCore.alpha = k;
      charge.scale.set(((S * 0.2) / 128) * (0.4 + 0.8 * k));
      reticle.clear();
      drawBrackets(reticle, tMid.x, tMid.y, tH * (0.95 - 0.4 * k), 0xff3b3b, lw, 0.95);
      root.scale.set(1 + 0.03 * k);
    }, E.outCubic);
    void fx.flash(0xffffff, 0.7, 60);
    fx.sfx('laser', { gain: 0.9 });
    fx.shake(0.25);
    reticle.clear();
    let acc = 0;
    let broke = false;
    let halves: { a: Container; b: Container; nx: number; ny: number; root: Container } | null = null;
    const breakTarget = (ang: number) => {
      broke = true;
      const sl = sliceSprite(tTex, tH, ang + rand(-0.15, 0.15));
      sl.root.position.set(tFoot.x, tFoot.y - (tBox.bottom - 0.5) * tH);
      sl.root.filters = [rim(0xffb08a, 2.6)];
      root.addChildAt(sl.root, root.getChildIndex(target));
      target.visible = false;
      halves = { a: sl.a, b: sl.b, nx: -Math.sin(ang), ny: Math.cos(ang), root: sl.root };
      fx.sfx('explosion', { gain: 0.7 });
      void fx.flash(0xff8a6a, 0.45, 90);
      fx.shake(0.45);
      const g = root.toGlobal(tMid);
      screenSparks(c, g.x, g.y, [0xffffff, 0xff8a3a, 0xff3b3b], 1.3);
      if (fx.on.particles) fx.sp.emit({ shape: 'ember', x: g.x, y: g.y, count: 26, spread: tH * 0.3, speed: [80, 300], angle: -Math.PI / 2, cone: 1.4, life: [500, 1100], size: [0.4, 0.9], colors: [0xff7a3a, 0xffd0a0], gravity: -120 });
    };
    await clock.anim(1000, (k, raw) => {
      if (root.destroyed) return;
      const a = muzzle();
      const b = tMid;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      // The bolt crosses the frame in 80 ms, holds while it burns, then cuts off.
      const travel = E.outQuad(Math.min(1, raw / 0.08));
      const w = raw < 0.74 ? 1 + Math.sin(raw * 70) * 0.1 : Math.max(0, 1 - (raw - 0.74) / 0.2);
      for (const s of [bGlow, bBody, bCore]) {
        s.position.set(a.x, a.y);
        s.rotation = ang;
        s.width = len * travel;
      }
      bGlow.height = thick * 2.8 * w;
      bBody.height = thick * 1.1 * w;
      bCore.height = thick * 0.4 * w;
      charge.position.copyFrom(a);
      chargeCore.position.copyFrom(a);
      charge.alpha = 0.9 * Math.min(1, w);
      chargeCore.alpha = Math.min(1, w);
      if (travel >= 1) {
        flare.alpha = 0.85 * Math.min(1, w);
        flareCore.alpha = Math.min(1, w);
        flare.scale.set(((S * 0.42) / 128) * (0.9 + Math.sin(raw * 50) * 0.12));
        if (!broke) {
          tHot.alpha = Math.min(0.85, (raw - 0.08) * 1.8);
          target.x = tFoot.x + Math.sin(raw * 90) * S * 0.004;
        }
        acc += clock.lastScaledDt;
        if (acc > 80) {
          acc = 0;
          const g = root.toGlobal(b);
          screenSparks(c, g.x, g.y, [0xffffff, 0xff5a3a], 0.35);
        }
        if (!broke && raw > 0.6) breakTarget(ang);
      }
      if (halves) {
        const t = Math.max(0, raw - 0.6) / 0.4;
        const d = E.outCubic(t) * tH * 0.32;
        halves.a.position.set(halves.nx * d, halves.ny * d + t * t * tH * 0.3);
        halves.b.position.set(-halves.nx * d, -halves.ny * d + t * t * tH * 0.3);
        halves.a.rotation = t * 0.25;
        halves.b.rotation = -t * 0.2;
        halves.root.alpha = 1 - Math.max(0, t - 0.35) / 0.65;
      }
      back.alpha = 0.5 + 0.35 * Math.min(1, w) * (broke ? 0.4 : 1);
      root.scale.set(1.03 + 0.02 * raw);
      fx.shake(0.04);
    }, E.linear);
    beam.visible = false;
    charge.visible = chargeCore.visible = false;
    flare.visible = flareCore.visible = false;
    const text = c.card?.title ?? pick(['TARGET DOWN', 'VAPORIZED', 'ERASED.', 'LOCKED. FIRED.']);
    await fx.caption(text, pick(['stamp', 'slam', 'glitch'] as const), { color: C.bone, accent: 0xff3b3b, hold: 520, y: land ? H * 0.2 : capHigh(fx) });
  }, 'flash');
  done();
}

// 7. Float: the sacrificed piece alone in the dark, then it lands on its glowing square.
async function floatIsolate(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const col = c.event === 'brilliant' ? 0x2ee6d0 : c.event === 'great' ? 0x5fb8ff : pick([0x2ee6d0, 0xf5b83d]);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x020203));
  const hBox = pieceBox(c.heroTex);
  const hH = Math.min(H * 0.4, W * 0.72);
  const floatY = H * 0.4;
  const plateY = H * 0.74;
  // Where the hero stands once it has landed: its drawn base on the tile's center.
  const landY = plateY - (hBox.bottom - 0.5) * hH;
  const halo = glowSprite(0xffffff, hH * 1.6, 0.25, 1.5);
  halo.position.set(W / 2, floatY);
  // The square it gives itself up on, seen in perspective.
  const tw = Math.min(W * 0.62, hH * 1.15);
  const td = tw * 0.3;
  const plate = new Graphics();
  plate.poly([-tw * 0.36, -td / 2, tw * 0.36, -td / 2, tw / 2, td / 2, -tw / 2, td / 2]).fill({ color: col, alpha: 0.95 });
  plate.poly([-tw / 2, td / 2, tw / 2, td / 2, tw / 2, td * 0.72, -tw / 2, td * 0.72]).fill({ color: mixColor(col, 0x000000, 0.55), alpha: 0.95 });
  plate.poly([-tw * 0.36, -td / 2, tw * 0.36, -td / 2, tw / 2, td / 2, -tw / 2, td / 2]).stroke({ color: 0xffffff, width: Math.max(2, S * 0.004), alpha: 0.8 });
  plate.position.set(W / 2, plateY);
  plate.alpha = 0.25;
  const spill = glowSprite(col, tw * 2.2, 0, 1.6);
  spill.scale.y *= 0.5;
  spill.position.copyFrom(plate.position);
  const cracks = new Graphics();
  cracks.position.copyFrom(plate.position);
  cracks.blendMode = 'add';
  // The hero's shadow on the tile, darker and tighter as it comes down.
  const shade = new Graphics().ellipse(0, 0, tw * 0.3, td * 0.3).fill({ color: 0x000000, alpha: 0.75 });
  shade.position.set(W / 2, plateY);
  shade.alpha = 0;
  const hero = heroSprite(c.heroTex, hH);
  hero.position.set(W / 2, floatY);
  root.addChild(halo, spill, plate, cracks, shade, hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, col, S * 0.026);
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.45 });
    fx.audio.lowpass(900, 300);
    const text = c.card?.title ?? pick(['A GIFT.', 'TAKE IT.', 'FOR THE CAUSE', 'WORTH IT.']);
    const capP = fx.caption(text, 'whisper', { color: C.bone, accent: col, hold: 900, y: capHigh(fx), size: 1.45 });
    await clock.anim(900, (k, raw) => {
      hero.y = floatY + Math.sin(raw * Math.PI * 2) * H * 0.012;
      hero.rotation = Math.sin(raw * 5) * 0.06;
      halo.y = hero.y;
      plate.alpha = 0.25 + 0.5 * raw;
      shade.alpha = 0.25 * raw;
      eyes.update(raw > 0.35 ? 1 : 0, raw);
    }, E.linear);
    await clock.anim(300, (k) => {
      hero.y = mix(floatY, landY, k);
      hero.rotation *= 1 - k;
      halo.y = hero.y;
      shade.alpha = 0.25 + 0.6 * k;
      shade.scale.set(1.3 - 0.4 * k);
    }, E.inQuad);
    hero.rotation = 0;
    fx.audio.openFilter(40);
    fx.sfx('sub-drop', { gain: 0.9 });
    fx.sfx('impact', { gain: 0.6 });
    void fx.flash(col, 0.55, 140);
    fx.shake(0.4);
    screenSparks(c, W / 2, plateY, [0xffffff, col], 1);
    // The tile cracks with light under the impact.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand(-0.2, 0.2);
      lightningPath(cracks, { x: 0, y: 0 }, { x: Math.cos(a) * tw * 0.42, y: Math.sin(a) * td * 0.42 }, 0xffffff, Math.max(1.5, S * 0.003), 0.12, 0);
    }
    plate.alpha = 1;
    await clock.anim(700, (k, raw) => {
      spill.alpha = 0.9 * (1 - raw * 0.5);
      spill.scale.set(((tw * 2.2) / 128) * (1 + k * 0.5), ((tw * 2.2) / 128) * 0.5 * (1 + k * 0.5));
      cracks.alpha = 1 - raw * 0.6;
      eyes.update(1.2, 2 + raw);
    }, E.outCubic);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// 8. Vengeance: the piece alone in darkness, its flame drifting red to violet, ink impact frames.
async function vengeance(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x060408));
  const hH = Math.min(H * 0.46, W * 0.7);
  const floorG = new Graphics();
  floorG.ellipse(W / 2, H * 0.78, Math.min(W * 0.48, hH * 1.25), H * 0.07).fill({ color: 0x1a1218, alpha: 0.9 });
  root.addChild(floorG);
  const hero = heroSprite(c.heroTex, hH);
  hero.position.set(W / 2, H * 0.57);
  const glow = new GlowFilter({ distance: 22, outerStrength: 4, innerStrength: 0.5, color: 0xff3344, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xff3b3b, S * 0.03);
  const arcs = new Graphics();
  arcs.blendMode = 'add';
  root.addChild(arcs);
  const ink = fullRect(fx, 0xffffff);
  ink.alpha = 0;
  root.addChild(ink);
  const hueAt = (t: number) => (t < 0.5 ? mixColor(0xff3344, 0xd040ff, t / 0.5) : mixColor(0xd040ff, 0x7270cb, (t - 0.5) / 0.5));
  let acc = 0;
  let inked = 0;
  await cut(fx, root, async () => {
    fx.sfx('fire', { gain: 0.6 });
    fx.sfx('braam', { gain: 0.6 });
    const capP = (async () => {
      await clock.wait(700);
      const pc = placeCard(fx, c.card ?? { chapter: 'REVENGE', title: pick(['YOU TOOK HER.', 'NOW I TAKE EVERYTHING', 'NO MORE MERCY', 'BLOOD FOR BLOOD']) }, 'slam', 'high');
      await fx.storyCard(pc.card, 'slam', { ...cardPos(fx, 'center', Math.max(0.22, pc.y / H)), hold: 800, sfx: false, accent: 0xff3344 });
    })();
    await clock.anim(1800, (k, raw) => {
      if (root.destroyed) return;
      const col = hueAt(raw);
      glow.color = col;
      glow.outerStrength = 4 + Math.sin(raw * 40) * 1.2;
      acc += clock.lastScaledDt;
      if (acc > 70) {
        acc = 0;
        if (fx.on.particles) fx.sp.emit({ shape: 'ember', x: hero.x, y: hero.y + hH * 0.3, count: 6, spread: hH * 0.15, speed: [60, 220], angle: -Math.PI / 2, cone: 0.9, life: [500, 1000], size: [0.4, 0.8], colors: [col, 0xffffff], gravity: -200, wobble: 50 });
        arcs.clear();
        if (raw > 0.4) lightningPath(arcs, { x: hero.x + rand(-1, 1) * hH * 0.12, y: hero.y - hH * 0.55 }, { x: hero.x + rand(-1, 1) * hH * 0.18, y: hero.y + rand(-1, 1) * hH * 0.08 }, 0xb9c8ff, Math.max(1.5, S * 0.003), 0.3, 1);
      }
      eyes.update(raw > 0.25 ? 1.2 : 0, raw * 2);
      // One ink impact frame (two frames of inverted white) at the midpoint.
      if (inked === 0 && raw >= 0.5) {
        inked = 1;
        ink.alpha = 1;
        hero.tint = 0x000000;
        fx.sfx('impact', { gain: 0.8 });
      } else if (inked === 1 && raw >= 0.55) {
        inked = 2;
        ink.alpha = 0;
        hero.tint = 0xffffff;
      }
    }, E.linear);
    ink.alpha = 0;
    hero.tint = 0xffffff;
    await capP;
  }, 'glitch');
  eyes.destroy();
  done();
}

// 9. Red omen: a red comet crosses the sky above the king standing in the smoke; its light catches him.
async function omen(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x07050a));
  root.addChild(starfield(W, H * 0.7, 90));
  const kTex = c.enemyKingTex;
  const kBox = pieceBox(kTex);
  const kH = Math.min(H * 0.4, W * 0.56);
  const foot = { x: W / 2, y: Math.min(H * 0.86, safe(fx).bot - S * 0.02) };
  const kTop = foot.y - (kBox.bottom - kBox.top) * kH;
  const kMid = { x: foot.x, y: foot.y - (kBox.bottom - kBox.top) * kH * 0.5 };
  const back = glowSprite(0xff4050, kH * 1.8, 0.22, 1.3);
  back.position.copyFrom(kMid);
  root.addChild(back);
  const puffs = smoke(root, W / 2, foot.y, 9, W * 0.4, S * 0.45, 0x2a2228);
  const king = standing(kTex, kH, foot);
  // A black king on a black night: the comet's red light draws his outline.
  const kRim = rim(0xff6070, 1.2);
  king.filters = [kRim];
  root.addChild(king);
  const tail = new Graphics();
  tail.blendMode = 'add';
  const comet = new Container();
  comet.addChild(glowSprite(0xff4050, S * 0.17, 1, 1.6), glowSprite(0xffffff, S * 0.05, 1, 2));
  root.addChild(tail, comet);
  const trail: Sprite[] = [];
  const p0 = { x: -W * 0.12, y: Math.max(H * 0.12, safe(fx).top + S * 0.03) };
  const p1 = { x: W * 1.15, y: H * 0.42 };
  const dir = { x: p1.x - p0.x, y: p1.y - p0.y };
  const dl = Math.hypot(dir.x, dir.y);
  const ux = dir.x / dl;
  const uy = dir.y / dl;
  await cut(fx, root, async () => {
    fx.sfx('reverse', { gain: 0.6, hitIn: 360 });
    fx.sfx('braam', { gain: 0.5, delay: 200 });
    const text = c.card?.title ?? pick(['AN OMEN.', 'THE SKY BLEEDS', 'IT BEGINS.', 'DOOM APPROACHES']);
    const capP = (async () => {
      await clock.wait(650);
      await fx.caption(text, 'whisper', { color: C.bone, accent: 0xff4050, hold: 900, y: Math.min(H * 0.52, kTop - S * 0.07), size: 1.4 });
    })();
    // The trail is laid at a fixed spacing along the path, so it reads as one
    // smooth streak at any frame rate.
    const step = S * 0.025;
    let laid = 0;
    await clock.anim(1500, (k) => {
      if (root.destroyed) return;
      const x = mix(p0.x, p1.x, k);
      const y = mix(p0.y, p1.y, k);
      comet.position.set(x, y);
      // A tapered tail streaming behind the head.
      const L = S * 0.55;
      const wd = S * 0.035;
      const nx = -uy;
      const ny = ux;
      tail.clear();
      for (const [lk, wk, a] of [[1, 1, 0.22], [0.7, 0.55, 0.45], [0.4, 0.22, 0.85]] as const) {
        tail.poly([x + nx * wd * wk, y + ny * wd * wk, x - ux * L * lk, y - uy * L * lk, x - nx * wd * wk, y - ny * wd * wk]).fill({ color: lk === 0.4 ? 0xffc0b0 : 0xff4050, alpha: a });
      }
      const fade = Math.pow(0.4, clock.lastScaledDt / 1000);
      for (const t of trail) t.alpha *= fade;
      const run = k * dl;
      while (laid + step <= run) {
        laid += step;
        const t = glowSprite(pick([0xe5515a, 0xff4050, 0xff8a7a]), S * rand(0.09, 0.15), 0.4, 1.3);
        t.position.set(p0.x + ux * laid, p0.y + uy * laid);
        root.addChildAt(t, root.getChildIndex(tail));
        trail.push(t);
      }
      // The king catches the light as the comet passes overhead.
      const near = Math.max(0, 1 - Math.abs(x - W / 2) / (W * 0.6));
      kRim.outerStrength = 1.2 + 2.4 * near;
      back.alpha = 0.22 + 0.4 * near;
      drift(puffs);
    }, E.inOutSine);
    tail.clear();
    await capP;
  }, 'flash');
  done();
}

// 10. Dream: whiteout, faint ghosts of the hero and its loved one, black ink closes in,
//     a giant black silhouette slides through the last band of light.
async function inkDream(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0xf4f4f4));
  const gs = S * 0.32;
  const g1 = heroSprite(c.heroTex, gs);
  g1.position.set(W / 2 - gs * 0.55, H * 0.5);
  const g2 = heroSprite(c.lovedTex, gs);
  g2.position.set(W / 2 + gs * 0.55, H * 0.5);
  for (const g of [g1, g2]) {
    g.alpha = 0;
    g.tint = 0x9a9a9a;
  }
  root.addChild(g1, g2);
  const gTex = c.enemyKingTex;
  const gBox = pieceBox(gTex);
  const giantH = Math.min(H * 1.15, W * 1.5);
  const giant = heroSprite(gTex, giantH);
  giant.tint = 0x050505;
  // The upper third of the giant (its crown) runs through the band of light,
  // from off the left edge to off the right: a shadow passing, never parked.
  giant.y = H * 0.5 + giantH * (0.5 - (gBox.top + (gBox.bottom - gBox.top) * 0.32));
  const gHalf = giantH * (gBox.right - gBox.left) * 0.5;
  const gx0 = -gHalf;
  const gx1 = W + gHalf * 0.6;
  giant.x = gx0;
  root.addChild(giant);
  // Ink with stable torn edges (no per-frame noise), closing from both sides.
  const band = Math.max(gs * 0.62, H * 0.16);
  const cols = Math.ceil(W / (S / 22)) + 2;
  const jag = Array.from({ length: cols + 1 }, () => [rand(-0.5, 0.5), rand(-0.5, 0.5)]);
  const ink = new Graphics();
  root.addChild(ink);
  const drawInk = (k: number, t: number) => {
    ink.clear();
    const reach = (H * 0.5 - band) * k;
    for (const [side, sgn] of [[0, 1], [1, -1]] as const) {
      const y0 = side === 0 ? -20 : H + 20;
      const pts: number[] = [-20, y0];
      for (let i = 0; i <= cols; i++) {
        const x = -20 + (i * (W + 40)) / cols;
        const j = jag[i][side] * S * 0.05 + Math.sin(t * 3 + i * 0.7) * S * 0.004;
        const y = side === 0 ? reach + j : H - reach + j;
        pts.push(x, sgn > 0 ? Math.max(-20, y) : Math.min(H + 20, y));
      }
      pts.push(W + 20, y0);
      ink.poly(pts).fill(0x050505);
    }
  };
  await cut(fx, root, async () => {
    fx.audio.lowpass(700, 400);
    fx.sfx('choir', { gain: 0.35 });
    await clock.anim(350, (k) => {
      g1.alpha = 0.45 * k;
      g2.alpha = 0.45 * k;
    });
    fx.sfx('reverse', { gain: 0.5, hitIn: 600 });
    await clock.anim(600, (k, raw) => drawInk(k, raw), E.inQuad);
    fx.audio.openFilter(60);
    fx.sfx('whoosh', { gain: 0.7 });
    const text = c.card?.title ?? pick(['A MEMORY.', 'REMEMBER.', 'ONCE UPON A BOARD', 'THEN DARKNESS']);
    const capY = H * 0.5 + band + (H * 0.5 - band) * 0.4;
    const capP = fx.caption(text, 'whisper', { color: C.bone, accent: c.accent, hold: 700, y: Math.min(capY, capLow(fx)), size: 1.4 });
    await clock.anim(1500, (k, raw) => {
      giant.x = mix(gx0, gx1, k);
      drawInk(1, 1 + raw);
      // The memory fades once the shadow has passed over it.
      const past = Math.max(0, Math.min(1, (giant.x - W * 0.35) / (W * 0.6)));
      g1.alpha = 0.45 * (1 - 0.6 * past);
      g2.alpha = g1.alpha;
    }, E.inOutSine);
    await capP;
  }, 'flash');
  done();
}

// 11. Space board: the board breaks into floating chunks among the stars; the hero's
//     chunk drifts to the center of the frame, then everything snaps back.
async function spaceBreakup(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x03030a));
  root.addChild(starfield(W, H, 200));
  const L = fx.stage.layout;
  const p0 = fx.toScreen({ x: L.boardX, y: L.boardY });
  const p1 = fx.toScreen({ x: L.boardX + L.boardSize, y: L.boardY + L.boardSize });
  const cs = (p1.x - p0.x) / 4;
  const hs = fx.toScreen(fx.center(c.to));
  const ts = c.targets.map((t) => fx.toScreen(fx.center(t)));
  const inChunk = (p: Pt, x: number, y: number) => p.x >= x && p.x < x + cs && p.y >= y && p.y < y + cs;
  const chunks: { holder: Container; hero: boolean; target: boolean; x0: number; y0: number; goal?: Pt; v: { x: number; y: number; r: number; z: number } }[] = [];
  let heroChunk: (typeof chunks)[number] | null = null;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const holder = new Container();
      const s = new Sprite(shot.texture);
      const x = p0.x + i * cs;
      const y = p0.y + j * cs;
      const m = new Graphics().rect(x, y, cs, cs).fill(0xffffff);
      holder.addChild(s, m);
      s.mask = m;
      const isHero = inChunk(hs, x, y);
      // The hero's chunk turns and grows around the hero itself.
      const cx = isHero ? hs.x : x + cs / 2;
      const cy = isHero ? hs.y : y + cs / 2;
      holder.pivot.set(cx, cy);
      holder.position.set(cx, cy);
      const isTarget = !isHero && ts.some((t) => inChunk(t, x, y));
      const edgeCol = isHero ? 0xfff0c8 : isTarget ? 0xff3b3b : i < 2 ? 0x5f7fff : 0xff8a3a;
      const edge = new Graphics().rect(x, y, cs, cs).stroke({ color: edgeCol, width: isHero || isTarget ? Math.max(3, S * 0.008) : 2, alpha: 0.95 });
      holder.addChild(edge);
      if (isHero || isTarget) holder.filters = [rim(edgeCol, isHero ? 2.4 : 1.6)];
      const ch: (typeof chunks)[number] = { holder, hero: isHero, target: isTarget, x0: x, y0: y, v: { x: rand(-0.25, 0.25), y: rand(-0.25, 0.25), r: rand(-0.4, 0.4), z: rand(0.8, 1.2) } };
      if (isHero) heroChunk = ch;
      chunks.push(ch);
      root.addChild(holder);
    }
  // The victims' chunks float above the rest; the hero's on top, to the middle of the frame, growing.
  for (const ch of chunks) if (ch.target) root.addChild(ch.holder);
  const hc = heroChunk as (typeof chunks)[number] | null;
  if (hc) root.addChild(hc.holder);
  const heroZ = Math.max(1.2, Math.min(2.4, (S * 0.44) / Math.max(1, cs)));
  const heroGoal = { x: W / 2, y: H * 0.44 };
  // The other chunks drift apart around the middle of the screen, spread to
  // fill both sides of it (the board itself may sit off-center).
  const bc = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
  const B = Math.max(1, p1.x - p0.x);
  const spX = Math.max(1.3, (W * 0.95) / B);
  const spY = Math.max(1.3, (H * 0.95) / B);
  const band = safe(fx);
  // Where the hero's chunk ends up (it grows around the hero, not its own center).
  const hb = hc
    ? { l: heroGoal.x - (hs.x - hc.x0) * heroZ, r: heroGoal.x + (hc.x0 + cs - hs.x) * heroZ, t: heroGoal.y - (hs.y - hc.y0) * heroZ, b: heroGoal.y + (hc.y0 + cs - hs.y) * heroZ }
    : { l: W / 2, r: W / 2, t: heroGoal.y, b: heroGoal.y };
  // The victims' chunks come to rest beside the hero's (above it on a portrait
  // screen), never behind it and never off the frame.
  const portrait = H > W * 1.05;
  const gap = cs * 0.62;
  const used = new Map<string, number>();
  const victims = chunks.filter((ch) => ch.target).sort((a, b) => a.x0 - b.x0);
  for (const [i, ch] of victims.entries()) {
    const cx = ch.x0 + cs / 2;
    const cy = ch.y0 + cs / 2;
    let g: Pt;
    if (portrait) {
      g = { x: W / 2 + (i - (victims.length - 1) / 2) * gap * 2, y: hb.t - cs * 0.7 };
    } else {
      const side = cx < hs.x ? 'l' : 'r';
      const n = used.get(side) ?? 0;
      used.set(side, n + 1);
      g = { x: side === 'l' ? hb.l - cs * 0.75 : hb.r + cs * 0.75, y: (hb.t + hb.b) / 2 + (n === 0 ? Math.sign(cy - hs.y) * cs * 0.2 : cs * 1.1) };
    }
    ch.goal = { x: Math.max(cs * 0.6, Math.min(W - cs * 0.6, g.x)), y: Math.max(band.top + cs * 0.55, Math.min(band.bot - cs * 0.55, g.y)) };
  }
  const place = (d: number) => {
    for (const ch of chunks) {
      if (ch.hero) {
        ch.holder.x = mix(ch.holder.pivot.x, heroGoal.x, d);
        ch.holder.y = mix(ch.holder.pivot.y, heroGoal.y, d);
        ch.holder.rotation = 0.06 * d;
        ch.holder.scale.set(1 + (heroZ - 1) * d);
      } else {
        const gx = ch.goal ? ch.goal.x : W / 2 + (ch.holder.pivot.x - bc.x) * spX + ch.v.x * cs;
        const gy = ch.goal ? ch.goal.y : H / 2 + (ch.holder.pivot.y - bc.y) * spY + ch.v.y * cs;
        ch.holder.x = mix(ch.holder.pivot.x, gx, d);
        ch.holder.y = mix(ch.holder.pivot.y, gy, d);
        ch.holder.rotation = (ch.target ? ch.v.r * 0.3 : ch.v.r) * d;
        ch.holder.scale.set(1 + ((ch.target ? 1.1 : ch.v.z) - 1) * d);
        ch.holder.alpha = ch.target ? 1 : 1 - 0.3 * d;
      }
    }
  };
  await cut(fx, root, async () => {
    fx.sfx('implode', { gain: 0.6 });
    fx.sfx('choir', { gain: 0.4 });
    const text = c.card?.title ?? pick(['ZERO GRAVITY', 'THE BOARD BREAKS', 'ANOTHER DIMENSION', 'LOST IN SPACE']);
    const capY = hc ? Math.min(capLow(fx), hb.b + S * 0.07) : capLow(fx);
    const capP = (async () => {
      await clock.wait(250);
      await fx.caption(text, 'subtitle', { color: C.bone, accent: 0x9fb4ff, hold: 800, y: capY, size: 1.15 });
    })();
    await clock.anim(1300, (k, raw) => place(E.outCubic(Math.min(1, raw * 1.6))), E.linear);
    fx.sfx('whoosh', { gain: 0.6 });
    await clock.anim(420, (k) => place(1 - k), E.inCubic);
    fx.sfx('slam', { gain: 0.7 });
    fx.shake(0.4);
    await capP;
  }, 'flash');
  done();
  destroyGrab(shot);
}

// 12. Triptych: three skewed manga panels, the forker and its two victims, speed lines, a meme title.
async function triptych(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const opp = c.mover === 'w' ? 'b' : 'w';
  const texs = [c.heroTex, ...c.targets.slice(0, 2).map((t) => {
    const v = c.board.pieceAt(t);
    return v ? c.board.texHi(v.color, v.type) : c.board.texHi(opp, 'k');
  })];
  while (texs.length < 3) texs.push(c.enemyKingTex);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0a0908));
  const panels: Container[] = [];
  const bgs = [0xf4efe6, 0xc81d1d, 0x1a1a1a];
  // Side by side on wide screens, stacked bands on tall ones; edges slanted like a manga page.
  const tall = H > W * 1.15;
  // On a tall screen the bands split the part of the frame the bars never cover.
  const bar = fx.letterboxBar();
  const bandH = (H - 2 * bar) / 3;
  for (let i = 0; i < 3; i++) {
    const holder = new Container();
    let poly: number[];
    let cx: number;
    let cy: number;
    let size: number;
    if (tall) {
      const y0 = i === 0 ? -20 : bar + bandH * i;
      const y1 = i === 2 ? H + 20 : bar + bandH * (i + 1);
      const k = W * 0.09;
      poly = [0, y0 + (i === 0 ? 0 : k), W, y0 - (i === 0 ? 0 : k), W, y1 - (i === 2 ? 0 : k), 0, y1 + (i === 2 ? 0 : k)];
      cx = W * (i % 2 ? 0.62 : 0.38);
      cy = bar + bandH * (i + 0.5);
      size = Math.min(bandH * 0.8, W * 0.5);
    } else {
      const x0 = (W / 3) * i;
      const x1 = (W / 3) * (i + 1);
      const k = H * 0.12;
      poly = [x0 + k, 0, x1 + k, 0, x1 - k, H, x0 - k, H];
      cx = (x0 + x1) / 2;
      cy = H * 0.54;
      size = Math.min(H * 0.36, (W / 3) * 0.85);
    }
    const m = new Graphics().poly(poly).fill(0xffffff);
    const bg = new Graphics().rect(0, 0, W, H).fill(bgs[i]);
    const lines = new Graphics();
    for (let k = 0; k < 40; k++) {
      const a = rand(0, Math.PI * 2);
      lines.moveTo(cx + Math.cos(a) * size * 0.45, cy + Math.sin(a) * size * 0.45).lineTo(cx + Math.cos(a) * Math.max(W, H), cy + Math.sin(a) * Math.max(W, H));
    }
    lines.stroke({ color: i === 0 ? 0x0a0908 : 0xffffff, width: 2, alpha: 0.35 });
    const p = heroSprite(texs[i], size);
    p.position.set(cx, cy);
    if (i === 1) p.tint = 0xffd0d0;
    // A black piece on the dark panel gets a white outline.
    if (i === 2 && opp === 'b') p.filters = [rim(0xffffff, 1.6)];
    if (i === 0 && c.mover === 'b') p.filters = [rim(0xffffff, 0.8)];
    holder.addChild(bg, lines, p, m);
    holder.mask = m;
    const border = new Graphics().poly(poly).stroke({ color: 0x0a0908, width: 8 });
    holder.addChild(border);
    holder.alpha = 0;
    root.addChild(holder);
    panels.push(holder);
  }
  await cut(fx, root, async () => {
    for (const [i, p] of panels.entries()) {
      fx.sfx(i === 0 ? 'impact' : 'punch', { gain: 0.7, rate: 1 + i * 0.1 });
      p.alpha = 1;
      if (tall) p.x = (i % 2 ? 1 : -1) * W * 0.1;
      else p.y = -H * 0.05;
      void clock.tween(p, { x: 0, y: 0 }, 160, E.outBack);
      fx.shake(0.25);
      await fx.wait(200);
    }
    // Tall: the title sits on the seam between the first two panels, clear of the pieces.
    const capY = tall ? bar + bandH : Math.max(H * 0.2, capHigh(fx));
    await fx.caption(c.card?.title ?? (c.heroType === 'n' ? 'KNIGHT FORK' : pick(['DOUBLE TROUBLE', 'TWO FOR ONE', 'CHOOSE.', 'FORKED.'])), pick(['stamp', 'slam', 'impact'] as const), { color: 0xffffff, accent: 0xff9f1c, hold: 700, y: capY });
  }, 'hard', 0xffffff);
  done();
}

// 13. Monitor: an ECG trace sweeps across the screen; on mate it flatlines.
async function heartMonitor(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const mate = c.event === 'mate';
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x020604));
  const grid = new Graphics();
  const step = S * 0.06;
  for (let x = 0; x < W; x += step) grid.moveTo(x, 0).lineTo(x, H);
  for (let y = 0; y < H; y += step) grid.moveTo(0, y).lineTo(W, y);
  grid.stroke({ color: 0x0f3a1c, width: 1, alpha: 0.7 });
  root.addChild(grid);
  const col = mate ? 0xff3b3b : 0x3bff7a;
  const kH = Math.min(H * 0.3, W * 0.5);
  const kY = Math.max(H * 0.3, safe(fx).top + kH * 0.5);
  const kBack = glowSprite(col, kH * 1.6, 0.18, 1.3);
  kBack.position.set(W / 2, kY);
  const king = heroSprite(c.enemyKingTex, kH);
  king.position.set(W / 2, kY);
  const kRim = rim(col, 1.6);
  king.filters = [kRim];
  root.addChild(kBack, king);
  const trace = new Graphics();
  root.addChild(trace);
  const head = new Container();
  head.addChild(glowSprite(col, S * 0.08, 1, 2), glowSprite(0xffffff, S * 0.025, 1, 2));
  root.addChild(head);
  const base = H * 0.64;
  const amp = S * 0.17;
  const bw = Math.min(W * 0.1, S * 0.13);
  const beatsX = (mate ? [0.14, 0.3, 0.46] : [0.12, 0.3, 0.48, 0.66, 0.84]).map((f) => f * W);
  // One heartbeat (P, QRS, T), in beat widths and amplitudes (negative is up).
  const ecg: [number, number][] = [[-0.5, 0], [-0.42, -0.08], [-0.34, 0], [-0.12, 0], [-0.07, 0.15], [0, -1], [0.06, 0.35], [0.11, 0], [0.2, 0], [0.32, -0.2], [0.44, 0], [0.5, 0]];
  const beatAt = (d: number) => {
    if (d <= -0.5 || d >= 0.5) return 0;
    for (let i = 1; i < ecg.length; i++) {
      const [x1, y1] = ecg[i];
      const [x0, y0] = ecg[i - 1];
      if (d <= x1) return mix(y0, y1, (d - x0) / (x1 - x0));
    }
    return 0;
  };
  const yAt = (x: number) => {
    let y = base;
    for (const b of beatsX) y += beatAt((x - b) / bw) * amp;
    return y;
  };
  const flatFrom = beatsX[beatsX.length - 1] + bw * 0.6;
  let beepIdx = 0;
  let flat = false;
  const glowW = Math.max(6, S * 0.018);
  const lineW = Math.max(2, S * 0.005);
  await cut(fx, root, async () => {
    await clock.anim(1800, (k, raw) => {
      if (root.destroyed) return;
      const end = W * k;
      trace.clear();
      trace.moveTo(0, base);
      for (let x = 0; x <= end; x += 2) trace.lineTo(x, yAt(x));
      trace.stroke({ color: col, width: glowW, alpha: 0.22, join: 'round' });
      trace.moveTo(0, base);
      for (let x = 0; x <= end; x += 2) trace.lineTo(x, yAt(x));
      trace.stroke({ color: col, width: lineW, alpha: 1, join: 'round' });
      head.position.set(end, yAt(end));
      if (beepIdx < beatsX.length && end >= beatsX[beepIdx]) {
        beepIdx++;
        fx.sfx('beep', { gain: 0.6 });
        fx.sfx('heartbeat', { gain: 0.5 });
        kBack.alpha = 0.45;
      }
      kBack.alpha = Math.max(flat ? 0.05 : 0.18, kBack.alpha - clock.lastScaledDt / 900);
      if (mate && !flat && end >= flatFrom) {
        flat = true;
        fx.sfx('flatline', { gain: 0.8 });
      }
      if (mate && flat) {
        // The king loses his color as the line runs flat.
        const t = Math.min(1, (end - flatFrom) / (W * 0.3));
        king.tint = mixColor(0xffffff, 0x555555, t);
        kRim.outerStrength = 1.6 * (1 - t * 0.8);
      }
    }, E.linear);
    const text = c.card?.title ?? (mate ? pick(['FLATLINE.', 'NO PULSE.', 'TIME OF DEATH']) : pick(['STILL BREATHING', 'HEART RATE RISING', 'PULSE: CRITICAL']));
    await fx.caption(text, mate ? 'whisper' : 'type', { color: C.bone, accent: col, hold: 800, font: 'mono', y: Math.min(capLow(fx), base + amp * 0.9), size: mate ? 1.4 : 1 });
  }, 'hard', 0x35ff7a);
  done();
}

// 14. Rewind: a blunder plays back on a VHS tape; the taken piece flickers back for a moment.
async function rewind(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  fx.sfx('rewind', { gain: 0.8 });
  void fx.vhs(1500, 1);
  void fx.grade('vintage', 1500, 0.9);
  const home = fx.center(c.from);
  const dest = fx.center(c.to);
  // Frame the whole move.
  const span = Math.hypot(dest.x - home.x, dest.y - home.y) + fx.sq * 2.4;
  const z = Math.max(1, Math.min(1.5, (S * 0.9) / span));
  if (z > 1.03) void fx.camTo({ cx: (home.x + dest.x) / 2, cy: (home.y + dest.y) / 2, zoom: z }, 260, E.outCubic);
  // The tape's on-screen text sits on a dark strip, as a VCR draws it: the
  // plain mono letters would vanish on the light squares.
  const strip = (y: number) => {
    const g = new Graphics().rect(0, y - S * 0.055, W, S * 0.11).fill({ color: 0x000000, alpha: 0.6 });
    g.alpha = 0;
    fx.cutLayer.addChild(g);
    const off = fx.track(() => !g.destroyed && g.destroy());
    void clock.anim(120, (k) => {
      if (!g.destroyed) g.alpha = k;
    });
    return async () => {
      await clock.anim(160, (k) => {
        if (!g.destroyed) g.alpha = 1 - k;
      });
      off();
      if (!g.destroyed) g.destroy();
    };
  };
  const stripA = strip(capHigh(fx));
  const capA = fx.caption('◀◀ REWIND', 'type', { color: 0xffffff, accent: 0xffffff, hold: 500, font: 'mono', size: 0.85, x: W * 0.5, y: capHigh(fx) });
  let ghost: Sprite | null = null;
  let untrack = () => {};
  if (c.victimTex) {
    const gs = new Sprite(c.victimTex);
    gs.anchor.set(0.5);
    gs.width = gs.height = fx.sq;
    gs.position.set(dest.x, dest.y);
    gs.alpha = 0;
    fx.stage.overFx.addChild(gs);
    ghost = gs;
    untrack = fx.track(() => !gs.destroyed && gs.destroy());
  }
  if (c.hero && !c.hero.destroyed) {
    const v = c.hero;
    await clock.anim(500, (k) => {
      if (!v.destroyed) v.position.set(dest.x + (home.x - dest.x) * k + Math.sin(k * 60) * 2, dest.y + (home.y - dest.y) * k);
      if (ghost && !ghost.destroyed) ghost.alpha = 0.8 * Math.min(1, k * 2) * (0.85 + Math.random() * 0.15);
    }, E.inOutQuad);
    await fx.wait(220);
    fx.sfx('tick', { gain: 0.5 });
    await clock.anim(220, (k) => {
      if (!v.destroyed) v.position.set(home.x + (dest.x - home.x) * k, home.y + (dest.y - home.y) * k);
    }, E.inQuad);
    fx.sfx('record-scratch', { gain: 0.6 });
  } else await fx.wait(900);
  if (ghost && !ghost.destroyed) {
    fx.burst(dest, 'dust', [0xd8c7a8], 0.8);
    const g = ghost;
    const s0 = g.scale.x;
    void clock.anim(260, (k) => {
      if (g.destroyed) return;
      g.alpha = 0.8 * (1 - k);
      g.scale.set(s0 * (1 + k * 0.4));
    }, E.outQuad).then(() => {
      untrack();
      if (!g.destroyed) g.destroy();
    });
  }
  await capA;
  void stripA();
  const stripB = strip(H / 2);
  await fx.caption(c.card?.title ?? pick(['WHY.', 'HE REALLY DID IT', 'NOT AGAIN', 'REPLAY THAT']), pick(['type', 'glitch'] as const), { color: C.bone, accent: 0xff3b2f, hold: 600, size: 0.9, y: H / 2 });
  await stripB();
  untrack();
  if (ghost && !ghost.destroyed) ghost.destroy();
}

/** A gold crown drawn at width `w`, its base on y = 0. */
function crownGraphic(w: number): Graphics {
  const h = w * 0.62;
  const g = new Graphics();
  const lw = Math.max(2, w * 0.03);
  g.poly([-w / 2, 0, -w / 2, -h * 0.3, -w * 0.52, -h * 0.88, -w * 0.25, -h * 0.5, 0, -h, w * 0.25, -h * 0.5, w * 0.52, -h * 0.88, w / 2, -h * 0.3, w / 2, 0])
    .fill(0xf7c948)
    .stroke({ color: 0x7a4a00, width: lw, join: 'round' });
  g.rect(-w / 2, -h * 0.24, w, h * 0.24).fill(0xd9961c).stroke({ color: 0x7a4a00, width: lw, join: 'round' });
  for (const [x, y] of [[-w * 0.52, -h * 0.88], [0, -h], [w * 0.52, -h * 0.88]] as const) g.circle(x, y, w * 0.06).fill(0xfff2b0).stroke({ color: 0x7a4a00, width: lw * 0.7 });
  for (const [x, cl] of [[-w * 0.28, 0xd0203a], [0, 0x2a6cff], [w * 0.28, 0xd0203a]] as const) g.circle(x, -h * 0.12, w * 0.055).fill(cl).stroke({ color: 0xfff2b0, width: lw * 0.5 });
  return g;
}

// 15. Coronation: a golden sun, the new piece rises into it, a crown comes down on its head.
async function coronation(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const promo = c.facts.promotion ?? c.heroType;
  const tex = c.board.texHi(c.mover, promo);
  const hBox = pieceBox(tex);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0e0904));
  // The card goes up top; the head and its crown are laid out below its last line.
  const pc = placeCard(fx, c.card ?? { chapter: 'ASCENSION', title: pick(['LONG LIVE THE QUEEN', 'FROM PAWN TO POWER', 'CROWNED.', 'A NEW ROYAL']) }, 'trailer', 'high');
  const band = safe(fx);
  const hw = hBox.right - hBox.left;
  const hh = hBox.bottom - hBox.top;
  let hH = Math.min(H * 0.5, W * 0.82);
  // Head top: below the card by the crown's height; the piece's base inside the band.
  let headTop = 0;
  for (let i = 0; i < 2; i++) {
    headTop = Math.max(H * 0.42 + hH * 0.06, pc.bottom + hw * hH * 0.6 * 0.62 + S * 0.035);
    if (headTop + hh * hH > band.bot) hH = Math.max(H * 0.2, (band.bot - headTop) / hh);
  }
  const sunD = Math.min(W * 0.86, H * 0.52);
  const sunY = headTop - hH * 0.06;
  const sun = new Sprite(moonTexture(256, '#ffd36b'));
  sun.anchor.set(0.5);
  sun.width = sun.height = sunD;
  sun.position.set(W / 2, sunY);
  sun.tint = 0xffc04d;
  const corona = glowSprite(0xffb020, Math.max(W, H) * 0.95, 0.5, 1.3);
  corona.position.copyFrom(sun.position);
  root.addChild(corona, sun);
  // At rest the head sits just inside the sun's lower half: a dark silhouette on gold.
  const restY = headTop + (0.5 - hBox.top) * hH;
  const startY = restY + H * 0.22;
  const hero = heroSprite(tex, hH);
  hero.position.set(W / 2, startY);
  hero.tint = 0x1a1206;
  root.addChild(hero);
  const cw = hw * hH * 0.6;
  const ch = cw * 0.62;
  const crown = crownGraphic(cw);
  crown.filters = [rim(0xffd36b, 1.6)];
  const crownX = W / 2 + (hBox.topX - 0.5) * hH;
  const crownY = headTop + ch * 0.16;
  crown.position.set(crownX, -ch * 0.2);
  root.addChild(crown);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), promo, 0xffd36b, S * 0.028);
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.6 });
    fx.sfx('riser', { gain: 0.4, hitIn: 990 });
    const capP = (async () => {
      await clock.wait(500);
      await fx.storyCard(pc.card, 'trailer', { ...cardPos(fx, 'center', pc.y / H), hold: 900, sfx: false, accent: 0xffd36b });
    })();
    await clock.anim(800, (k) => {
      hero.y = mix(startY, restY, k);
      corona.alpha = 0.5 + 0.2 * k;
      eyes.update(k > 0.6 ? 1 : 0, k);
    }, E.outCubic);
    // The bell rings when the crown first touches (outBounce: a third of the way in).
    fx.sfx('bell', { gain: 0.7, delay: 185 });
    await clock.anim(520, (k) => {
      crown.y = mix(-ch * 0.2, crownY, k);
      crown.rotation = (1 - k) * 0.25;
      eyes.update(1.1, 1 + k);
    }, E.outBounce);
    void fx.flash(0xffe7a0, 0.5, 160);
    screenSparks(c, crownX, crownY - ch * 0.5, [0xfff2b0, 0xf5b83d], 0.9);
    await clock.anim(500, (k) => {
      eyes.update(1.1 + 0.2 * Math.sin(k * 6), 2 + k);
      corona.alpha = 0.7 + 0.15 * Math.sin(k * Math.PI);
    }, E.linear);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// 16. Ghost en passant: the taken pawn's ghost rises, drifts back to the square it
//     skipped, and the strike lands on the ghost.
async function ghostPassant(c: EditCtx): Promise<void> {
  const { fx } = c;
  const H = fx.H;
  const sq = fx.sq;
  const capSq = c.to[0] + c.from[1];
  const ghostSq = c.to;
  const pg = fx.center(ghostSq);
  const pc = fx.center(capSq);
  const opp = c.mover === 'w' ? 'b' : 'w';
  // A pale cyan spirit built from the pawn's silhouette: a black pawn must not vanish.
  const ghost = new Container();
  // The 'cold' grade turns the board nearly white: an additive glow would
  // vanish on it, so the halo is painted (normal blend) and the rim is deep blue.
  const aura = glowSprite(0x3fc2ff, sq * 1.9, 0.5, 1.4);
  aura.blendMode = 'normal';
  const body = new Sprite(silhouette(c.board.texHi(opp, 'p')));
  body.anchor.set(0.5);
  body.width = body.height = sq * 1.12;
  body.tint = 0xc8f4ff;
  body.alpha = 0.92;
  ghost.addChild(aura, body);
  ghost.filters = [rim(0x1f8fff, 2.4)];
  ghost.position.set(pc.x, pc.y);
  ghost.alpha = 0;
  fx.stage.overFx.addChild(ghost);
  const untrack = fx.track(() => !ghost.destroyed && ghost.destroy({ children: true }));
  fx.sfx('reverse', { gain: 0.5, hitIn: 540 });
  void fx.grade('cold', 1600, 0.8);
  void fx.focus({ x: (pg.x + pc.x) / 2, y: (pg.y + pc.y) / 2 }, 1.45, 320, E.outExpo);
  await clock.anim(240, (k) => {
    ghost.alpha = k;
    ghost.y = pc.y - sq * 0.12 * k;
  }, E.outCubic);
  await clock.anim(300, (k, raw) => {
    ghost.position.set(mix(pc.x, pg.x, k), mix(pc.y - sq * 0.12, pg.y, k));
    body.rotation = Math.sin(raw * Math.PI * 3) * 0.08;
  }, E.inOutCubic);
  void fx.impactFrames(2);
  fx.sfx('glass', { gain: 0.6 });
  fx.burst(pg, 'magic', [0x9fe6ff, 0xffffff], 1);
  fx.burst(pc, 'dust', [0x9fe6ff], 0.8);
  void fx.ring(pg, 0x9fe6ff, 2.4, 420, 0.1);
  if (c.hero && !c.hero.destroyed) void fx.throb(c.hero, 0.16, 260, 1);
  await clock.anim(320, (k) => {
    ghost.alpha = 1 - k;
    ghost.scale.set(1 + k * 0.7);
  });
  untrack();
  if (!ghost.destroyed) ghost.destroy({ children: true });
  // The caption goes above or below the strike, never on it.
  const sp = fx.toScreen(pg);
  const off = sq * fx.stage.camera.zoom * 1.7;
  const y = sp.y > H / 2 ? sp.y - off : sp.y + off;
  await fx.caption(c.card?.title ?? pick(['EN PASSANT', 'GOOGLE EN PASSANT', 'HOLY HELL', 'GHOST CAPTURE']), pick(['pop', 'stamp', 'slam'] as const), { color: C.bone, accent: 0x9fe6ff, hold: 600, y: Math.max(capHigh(fx), Math.min(capLow(fx), y)) });
}

export const SIGNATURES_B: Signature[] = [
  { id: 'crownEyes', events: { check: 3, discovered: 3, mate: 2, royalFork: 2 }, run: onStage(kingSees, crownEyes, { light: 0xaab4d8 }) },
  { id: 'judgment', events: { queenCapture: 3, mate: 3, sacrifice: 2, bigCapture: 2 }, run: onStage(pillar, judgment, { light: 0xffd0d0 }) },
  { id: 'sunrise', events: { mate: 5 }, run: onStage(dusk, sunrise, { light: 0xffc8b8 }) },
  { id: 'ledAlarm', events: { fork: 4, royalFork: 4, skewer: 2, discovered: 2 }, when: (c) => c.targets.length >= 2, run: ledAlarm },
  { id: 'breakout', events: { brilliant: 4, great: 2, royalFork: 2, comeback: 2 }, run: onStage(breakOut, breakout, { how: 'none' }) },
  { id: 'laser', events: { bigCapture: 3, queenCapture: 3, sacrifice: 1 }, when: (c) => !!c.victimTex, run: onStage(beamShot, laser, { light: 0xffd8d0 }) },
  { id: 'floatIsolate', events: { sacrifice: 4, brilliant: 3, great: 1 }, run: onStage(gift, floatIsolate, { light: 0xd8fff8 }) },
  { id: 'vengeance', events: { bigCapture: 2, queenCapture: 2, capture: 1, check: 1, comeback: 3 }, pieces: ['n', 'r', 'b', 'q'], run: onStage(embers, vengeance, { light: 0xffc0a8 }) },
  { id: 'omen', events: { check: 2, discovered: 2, mate: 1, blunder: 2 }, run: onStage(comet, omen, { light: 0xffb8b0 }) },
  { id: 'inkDream', events: { sacrifice: 3, great: 2, comeback: 2, castle: 1 }, run: inkDream },
  { id: 'spaceBreakup', events: { fork: 2, royalFork: 3, brilliant: 3, comeback: 1 }, run: onStage(adrift, spaceBreakup, { how: 'none' }) },
  { id: 'triptych', events: { fork: 4, royalFork: 4 }, when: (c) => c.targets.length >= 2, run: triptych },
  { id: 'heartMonitor', events: { mate: 3, check: 2, discovered: 1 }, run: heartMonitor },
  { id: 'rewind', events: { blunder: 5 }, run: rewind },
  { id: 'coronation', events: { promotion: 4 }, when: (c) => !!c.facts.promotion, run: coronation },
  { id: 'ascension', events: { promotion: 6 }, when: (c) => !!c.facts.promotion, run: onStage(ascension, coronation, { light: 0xffe8b0 }) },
  { id: 'ghostPassant', events: { enPassant: 6 }, run: ghostPassant },
];
