/**
 * New Year set pieces: they join the edit library only while the New Year
 * season runs (see core/season.ts), and are favored then.
 *
 * - giftWrap: the captured piece in a gift box; the lid pops, it shatters into snow.
 * - sleighRide: the hero flies a reindeer sleigh across a huge moon.
 * - snowGlobe: the board shrinks into a snow globe that is shaken.
 * - starOnTop: a tree builds itself out of lights; the promoted piece becomes its star.
 * - frozen: frost creeps in, the piece turns to ice and cracks.
 * - midnight: a clock strikes twelve over a skyline, fireworks over the hero.
 *
 * Like the other set pieces, every cutaway is laid out for landscape screens
 * and portrait phones alike, keeps clear of the cinematic bars, lights black
 * pieces from behind, runs on the fx clock (skippable) and cleans up after
 * itself. Photosensitive mode gets no flashes and slower, softer fireworks;
 * low graphics quality gets fewer sprites and no outline filters.
 */
import { Container, Graphics, Sprite, Text, Texture, type Filter } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { PieceType } from '../../analysis/types.ts';
import type { PieceView } from '../../render/board.ts';
import type { CardStyle, CardText, Fx, Pt } from '../kit.ts';
import { clock, E, pick, rand } from '../tween.ts';
import { rimLightFilter, uniforms } from '../filters.ts';
import { EyeRig } from '../eyes.ts';
import type { EditCtx, Signature } from './types.ts';
import { cardPos, cloudTexture, cut, cutRoot, destroyGrab, fitCard, frameOn, fullRect, glowSprite, grabWorld, heroSprite, isPortrait, moonTexture, pieceSetOf } from './craft.ts';
import {
  GIFT_BODY,
  GIFT_LID,
  GLOBE_BASE,
  TEAM,
  baubleTexture,
  bowTexture,
  frostSegments,
  giftBodyTexture,
  giftLidTexture,
  globeBaseTexture,
  globeGlassTexture,
  shade,
  snowflakeTexture,
  streamerTexture,
  teamTexture,
} from './xmasArt.ts';

const PIECE_EN: Record<PieceType, string> = { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' };

/** Festive palette for confetti, lights and fireworks. */
const FESTIVE = [0xe8283a, 0x2fbf5a, 0xf5c542, 0x4aa8ff, 0xffffff, 0xff6ec7];

// ---------------------------------------------------------------------
// Local stagecraft
// ---------------------------------------------------------------------

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function mixColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(mix((a >> s) & 255, (b >> s) & 255, Math.max(0, Math.min(1, t))));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function colorDist(a: number, b: number): number {
  return Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));
}

function luma(c: number): number {
  return 0.3 * ((c >> 16) & 255) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255);
}

/** Sprite and particle counts by graphics quality. */
function count(fx: Fx, n: number): number {
  return Math.max(1, Math.round(n * (fx.quality === 0 ? 0.4 : fx.quality === 1 ? 0.7 : 1)));
}

/** The band of the screen the cinematic bars never cover, with a small margin. */
function band(fx: Fx): { top: number; bot: number } {
  const bar = fx.letterboxBar();
  const m = Math.min(fx.W, fx.H) * 0.03;
  return { top: bar + m, bot: fx.H - bar - m };
}

function capHigh(fx: Fx): number {
  return Math.max(fx.H * 0.16, band(fx).top + Math.min(fx.W, fx.H) * 0.08);
}

function capLow(fx: Fx): number {
  return Math.min(fx.H * 0.84, band(fx).bot - Math.min(fx.W, fx.H) * 0.08);
}

/**
 * A story card placed high or low so all of its lines stay inside the
 * bar-free band; a long title is broken onto two lines on a narrow screen.
 */
function placeCard(fx: Fx, card: CardText, style: CardStyle, where: 'high' | 'low'): { card: CardText; y: number; top: number; bottom: number } {
  const fitted = fitCard(fx, card).card;
  const title = fitted.title;
  const S = Math.min(fx.W, fx.H);
  const cinzel = style === 'trailer' || style === 'noir';
  const titleH = S * (cinzel ? 0.1 : 0.15) * 1.3 * title.split('\n').length;
  const chapterH = card.chapter ? Math.max(13, S * 0.03) * 1.3 : 0;
  const lineH = card.line ? Math.max(14, S * 0.036) * 1.3 : 0;
  const subH = card.sub ? Math.max(12, S * 0.024) * 1.3 : 0;
  const above = titleH * 0.58 + chapterH;
  const below = Math.max(titleH * 0.5, titleH * 0.56 + lineH * (subH ? 1.35 : 1) + subH);
  const b = band(fx);
  const y = where === 'high' ? Math.max(capHigh(fx), b.top + above * 1.05) : Math.min(capLow(fx), b.bot - below * 1.05);
  return { card: fitted, y, top: y - above * 1.05, bottom: y + below * 1.05 };
}

function showCard(fx: Fx, pc: { card: CardText; y: number }, style: CardStyle, hold: number, accent: number): Promise<void> {
  return fx.storyCard(pc.card, style, { ...cardPos(fx, 'center', pc.y / fx.H), hold, sfx: false, accent });
}

/** Thin bright outline so a piece reads on any ground (none on low quality). */
function rim(fx: Fx, color: number, strength = 2): Filter[] {
  if (fx.quality === 0) return [];
  return [new GlowFilter({ distance: 10, outerStrength: strength, innerStrength: 0, color, quality: 0.2 })];
}

/** Rim-light shading on a cutaway sprite; returns the filter so its color can change. */
function rimLight(fx: Fx, s: Sprite, o: { dir: [number, number]; dist: number; rim: number; base: [number, number, number]; strength?: number }): Filter | null {
  if (fx.quality === 0) return null;
  const f = rimLightFilter();
  const u = uniforms(f);
  u.uDir = new Float32Array(o.dir);
  u.uDist = o.dist;
  u.uRim = rgb(o.rim);
  u.uRimStrength = o.strength ?? 1.5;
  u.uBase = new Float32Array(o.base);
  s.filters = [f];
  return f;
}

function rgb(c: number): Float32Array {
  return new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);
}

interface PieceBox {
  top: number;
  bottom: number;
}

const boxCache = new WeakMap<Texture, PieceBox>();

/** Top and bottom of the drawn piece inside its square texture (fractions). */
function pieceBox(tex: Texture): PieceBox {
  const hit = boxCache.get(tex);
  if (hit) return hit;
  let box: PieceBox = { top: 0.12, bottom: 0.88 };
  try {
    const src = (tex.source as unknown as { resource?: CanvasImageSource }).resource;
    const f = tex.frame;
    if (src && f.width > 0 && f.height > 0) {
      const n = 64;
      const cv = document.createElement('canvas');
      cv.width = cv.height = n;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, n, n);
        const a = ctx.getImageData(0, 0, n, n).data;
        let top = n;
        let bottom = -1;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++)
            if (a[(y * n + x) * 4 + 3] > 60) {
              if (y < top) top = y;
              if (y > bottom) bottom = y;
            }
        if (bottom > top) box = { top: top / n, bottom: (bottom + 1) / n };
      }
    }
  } catch {
    /* keep the default box */
  }
  boxCache.set(tex, box);
  return box;
}

const silCache = new WeakMap<Texture, Texture>();

/** A white silhouette of a piece texture (tint it for ice, glows and ghosts). */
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

function starfield(w: number, h: number, n: number): Graphics {
  const g = new Graphics();
  for (let i = 0; i < n; i++) g.circle(rand(0, w), rand(0, h), rand(0.5, 1.7)).fill({ color: pick([0xdfe8ff, 0xffffff, 0xb8c8ff]), alpha: rand(0.3, 1) });
  return g;
}

interface Flake {
  s: Sprite;
  vx: number;
  vy: number;
  ph: number;
  w: number;
  vr: number;
}

/** Snow falling inside a cutaway: a few crystals near the lens, many small flakes further off. */
function snowfall(parent: Container, n: number, box: { x: number; y: number; w: number; h: number }, S: number): (dtMs: number) => void {
  const flakes: Flake[] = [];
  for (let i = 0; i < n; i++) {
    const near = Math.random() < 0.22;
    const s = near ? new Sprite(snowflakeTexture(1 + (i % 3))) : glowSprite(0xffffff, 8, 1, 1.3);
    s.anchor.set(0.5);
    const size = S * (near ? rand(0.03, 0.05) : rand(0.008, 0.018));
    s.width = s.height = size;
    s.alpha = near ? rand(0.65, 0.9) : rand(0.45, 0.85);
    s.position.set(box.x + Math.random() * box.w, box.y + Math.random() * box.h);
    parent.addChild(s);
    flakes.push({ s, vx: rand(-0.02, 0.03) * S, vy: S * (near ? rand(0.16, 0.24) : rand(0.05, 0.11)), ph: rand(0, 10), w: S * rand(0.01, 0.03), vr: rand(-1.2, 1.2) });
  }
  let t = 0;
  return (dtMs: number) => {
    const dt = dtMs / 1000;
    t += dt;
    for (const f of flakes) {
      if (f.s.destroyed) continue;
      f.s.y += f.vy * dt;
      f.s.x += f.vx * dt + Math.cos(t * 1.3 + f.ph) * f.w * dt;
      f.s.rotation += f.vr * dt;
      if (f.s.y > box.y + box.h + 12) {
        f.s.y = box.y - 12;
        f.s.x = box.x + Math.random() * box.w;
      }
    }
  };
}

/** Bokeh: out-of-focus Christmas lights far behind the subject. */
function bokeh(fx: Fx, parent: Container, n: number, y0: number, y1: number): Sprite[] {
  const S = Math.min(fx.W, fx.H);
  const out: Sprite[] = [];
  for (let i = 0; i < n; i++) {
    const s = glowSprite(pick(FESTIVE), S * rand(0.06, 0.16), rand(0.12, 0.32), 1.8);
    s.position.set(rand(0, fx.W), rand(y0, y1));
    (s as any)._ph = rand(0, 10);
    (s as any)._a = s.alpha;
    parent.addChild(s);
    out.push(s);
  }
  return out;
}

function twinkle(list: Sprite[], t: number, safe: boolean): void {
  const amp = safe ? 0.12 : 0.3;
  for (const s of list) if (!s.destroyed) s.alpha = (s as any)._a * (1 - amp + amp * Math.sin(t * 2.2 + (s as any)._ph));
}

/** Gold glitter and white stars bursting from a point (screen particles, above cutaways). */
function glitter(fx: Fx, x: number, y: number, power = 1, colors = [0xffffff, 0xfff1b0, 0xf5c542, 0xbfe8ff]): void {
  if (!fx.on.particles) return;
  fx.sp.emit({ shape: 'star', x, y, count: 26 * power, speed: [120, 620], life: [500, 1100], size: [0.25, 0.6], endSize: 0.2, colors, drag: 2.2, spin: 6, gravity: 120 });
  fx.sp.emit({ shape: 'glow', x, y, count: 4 * power, spread: 8, speed: [0, 60], life: [260, 520], size: [2.5, 4.5], endSize: 2, colors, drag: 3, alpha: 0.7 });
}

function card(c: EditCtx, fallback: CardText): CardText {
  return c.card ?? fallback;
}

// ---------------------------------------------------------------------
// 1. Gift wrap: the captured piece arrives in a gift box that rattles; the
//    lid pops off, confetti and streamers fly, the piece rises out of the
//    light and bursts into snowflakes.
// ---------------------------------------------------------------------

async function giftWrap(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const M = Math.max(W, H);
  const tall = isPortrait(fx);
  const vTex = c.victimTex ?? c.enemyKingTex;
  const vType: PieceType = c.victimType ?? 'k';
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x080706));
  const warm = glowSprite(0xff9a4a, M * 1.1, 0.3, 1.2);
  warm.position.set(W / 2, H * 0.6);
  root.addChild(warm);
  const lights = bokeh(fx, root, count(fx, 14), H * 0.04, H * 0.6);
  // Paper by side, ribbon in the moment's accent (gold or red when it would not read on the paper).
  const paper = c.mover === 'w' ? 0xb3141e : 0x14633a;
  let ribbon = c.accent;
  if (colorDist(ribbon, paper) < 150 || luma(ribbon) < 80) ribbon = c.mover === 'w' ? 0xf2c14e : 0xd8262e;
  const pattern = pick(['stripes', 'dots', 'stars'] as const);
  const pc = placeCard(
    fx,
    card(c, { chapter: 'SPECIAL DELIVERY', title: pick(['UNWRAPPED', 'NAUGHTY LIST', 'GIFT RECEIVED', 'NO RETURNS']), line: `THE ${PIECE_EN[vType]} · ${c.to.toUpperCase()}` }),
    'slam',
    'high',
  );
  const b = band(fx);
  const ratio = GIFT_BODY.h / GIFT_BODY.w;
  let bw = Math.min(W * (tall ? 0.6 : 0.34), H * 0.4);
  const boxBot = Math.min(b.bot - S * 0.03, H * (tall ? 0.82 : 0.88));
  // The piece rises out of the box below the card: shrink the box until it has the room.
  for (let i = 0; i < 3; i++) {
    const need = bw * ratio + bw * 0.95 * 0.92 + bw * 0.1;
    const avail = boxBot - pc.bottom - S * 0.02;
    if (need > avail) bw *= Math.max(0.6, avail / need);
  }
  const bh = bw * ratio;
  const boxTop = boxBot - bh;
  const vH = bw * 0.95;
  const box = new Container();
  root.addChild(box);
  const shadow = new Graphics().ellipse(W / 2, boxBot, bw * 0.62, bw * 0.07).fill({ color: 0x000000, alpha: 0.55 });
  box.addChild(shadow);
  const raysC = new Container();
  raysC.position.set(W / 2, boxTop);
  raysC.alpha = 0;
  const rays = new Graphics();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.2;
    const len = M * 0.7;
    const wd = 0.035 + (i % 2) * 0.03;
    rays.poly([0, 0, Math.cos(a - wd) * len, Math.sin(a - wd) * len, Math.cos(a + wd) * len, Math.sin(a + wd) * len]).fill({ color: 0xfff0b0, alpha: i % 2 ? 0.35 : 0.6 });
  }
  rays.blendMode = 'add';
  raysC.addChild(rays);
  const inner = glowSprite(0xffd890, bw * 2.4, 0, 1.4);
  inner.position.set(W / 2, boxTop);
  box.addChild(raysC, inner);
  const vFoot0 = boxBot - bh * 0.06;
  const vFoot1 = boxTop - vH * 0.04;
  const victim = standing(vTex, vH, { x: W / 2, y: vFoot0 });
  victim.filters = rim(fx, 0xffe3a0, 2);
  box.addChild(victim);
  const eyes = new EyeRig(box, victim, pieceSetOf(fx), vType, 0xff3b3b, S * 0.022);
  const body = new Sprite(giftBodyTexture(paper, ribbon, pattern));
  body.anchor.set(0.5, 1);
  body.width = bw;
  body.height = bh;
  body.position.set(W / 2, boxBot);
  box.addChild(body);
  const lidW = bw * 1.1;
  const lidH = lidW * (GIFT_LID.h / GIFT_LID.w);
  const lid = new Container();
  const lidS = new Sprite(giftLidTexture(paper, ribbon));
  lidS.anchor.set(0.5, 1);
  lidS.width = lidW;
  lidS.height = lidH;
  const bow = new Sprite(bowTexture(ribbon));
  bow.anchor.set(0.5, 0.88);
  bow.width = bw * 0.62;
  bow.height = bow.width * (170 / 256);
  bow.y = -lidH * 0.78;
  lid.addChild(lidS, bow);
  const lidY0 = boxTop + lidH * 0.3;
  lid.position.set(W / 2, lidY0);
  box.addChild(lid);
  // The box swings about its base while it rattles.
  box.pivot.set(W / 2, boxBot);
  box.position.set(W / 2, boxBot);
  const streamers: { s: Sprite; vx: number; vy: number; vr: number }[] = [];
  const flakes: { s: Sprite; vx: number; vy: number; vr: number }[] = [];
  const lidV = { x: 0, y: 0, r: 0 };
  let lidFlying = false;
  let t = 0;
  const step = () => {
    const dt = clock.lastScaledDt / 1000;
    t += dt;
    twinkle(lights, t, fx.safe);
    if (lidFlying && !lid.destroyed) {
      lidV.y += bw * 7 * dt;
      lid.x += lidV.x * dt;
      lid.y += lidV.y * dt;
      lid.rotation += lidV.r * dt;
    }
    for (const st of streamers) {
      if (st.s.destroyed) continue;
      st.vy += bw * 3.2 * dt;
      st.vx *= Math.exp(-1.2 * dt);
      st.s.x += st.vx * dt;
      st.s.y += st.vy * dt;
      st.s.rotation += st.vr * dt;
    }
    for (const f of flakes) {
      if (f.s.destroyed) continue;
      f.vx *= Math.exp(-1.8 * dt);
      f.vy = f.vy * Math.exp(-1.8 * dt) + bw * 0.5 * dt;
      f.s.x += f.vx * dt;
      f.s.y += f.vy * dt;
      f.s.rotation += f.vr * dt;
      f.s.alpha = Math.max(0, f.s.alpha - dt * 0.7);
    }
  };
  await cut(fx, root, async () => {
    fx.sfx('jingle', { gain: 0.55 });
    // It drops in and lands.
    const drop = clock.anim(420, (k) => {
      box.y = boxBot - (1 - k) * H * 0.95;
      step();
    }, E.outBounce);
    await clock.wait(150);
    fx.sfx('stomp', { gain: 0.5 });
    fx.sfx('crunch', { gain: 0.5 });
    await drop;
    // Something inside wants out.
    fx.sfx('tick', { gain: 0.35, rate: 0.8 });
    fx.sfx('tick', { gain: 0.4, rate: 0.7, delay: 220 });
    fx.sfx('tick', { gain: 0.45, rate: 0.6, delay: 420 });
    await clock.anim(600, (k, raw) => {
      const a = 0.07 * raw;
      box.rotation = Math.sin(raw * 55) * a;
      lid.y = lidY0 - Math.abs(Math.sin(raw * 38)) * bh * 0.07 * raw;
      step();
    }, E.linear);
    box.rotation = 0;
    // Pop.
    fx.sfx('pop', { gain: 1 });
    fx.sfx('sparkle', { gain: 0.6 });
    fx.hitStop(60);
    void fx.flash(0xfff2c0, 0.4, 160);
    fx.shake(0.25);
    lidFlying = true;
    const side = Math.random() < 0.5 ? -1 : 1;
    lidV.x = side * bw * rand(1.2, 1.8);
    lidV.y = -bw * rand(3.4, 4.2);
    lidV.r = side * rand(3, 5);
    if (fx.on.particles) {
      fx.sp.emit({ shape: 'square', x: W / 2, y: boxTop, count: 90, spread: 24, speed: [500, 1300], angle: -Math.PI / 2, cone: 1.5, life: [900, 1700], size: [0.22, 0.42], endSize: 0.8, colors: FESTIVE, gravity: 900, drag: 1.3, spin: 14, wobble: 40, additive: false, alpha: 1, endAlpha: 0.5 });
      glitter(fx, W / 2, boxTop, 0.8);
    }
    const ns = fx.quality === 0 ? 4 : 9;
    for (let i = 0; i < ns; i++) {
      const s = new Sprite(streamerTexture());
      s.anchor.set(0.5);
      s.width = bw * rand(0.28, 0.42);
      s.height = s.width * 0.3;
      s.tint = pick(FESTIVE);
      s.position.set(W / 2 + rand(-bw * 0.2, bw * 0.2), boxTop);
      root.addChild(s);
      const a = -Math.PI / 2 + rand(-0.9, 0.9);
      const sp = bw * rand(2.2, 3.6);
      streamers.push({ s, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vr: rand(-7, 7) });
    }
    // The light, then the piece out of it.
    fx.sfx('choir', { gain: 0.35 });
    await clock.anim(760, (k, raw) => {
      inner.alpha = Math.min(0.9, raw * 2.2);
      raysC.alpha = Math.min(1, raw * 2);
      raysC.rotation = Math.sin(raw * 2) * 0.05;
      victim.y = mix(vFoot0, vFoot1, E.outBack(Math.min(1, raw * 1.25)));
      eyes.update(raw > 0.55 ? (raw - 0.55) * 2.6 : 0, raw * 2);
      step();
    }, E.linear);
    // NAUGHTY: the eyes flare, then it bursts into snow.
    fx.sfx('heartbeat-2', { gain: 0.3 });
    await clock.anim(240, (k, raw) => {
      eyes.update(1.2, 1 + raw);
      victim.y = vFoot1 + Math.sin(raw * Math.PI * 2) * vH * 0.02;
      step();
    }, E.linear);
    fx.sfx('glass-crack', { gain: 0.5 });
    fx.sfx('shimmer', { gain: 0.7 });
    void fx.flash(0xffffff, 0.35, 160);
    const vc = { x: W / 2, y: vFoot1 - vH * 0.45 };
    victim.alpha = 0;
    eyes.update(0, 2);
    glitter(fx, vc.x, vc.y, 1.2);
    const nf = count(fx, 26);
    for (let i = 0; i < nf; i++) {
      const s = new Sprite(snowflakeTexture(1 + (i % 3)));
      s.anchor.set(0.5);
      s.width = s.height = vH * rand(0.08, 0.2);
      s.position.set(vc.x + rand(-vH * 0.2, vH * 0.2), vc.y + rand(-vH * 0.35, vH * 0.35));
      s.tint = pick([0xffffff, 0xdff4ff, 0xbfe6ff]);
      root.addChild(s);
      const a = Math.atan2(s.y - vc.y, s.x - vc.x) + rand(-0.4, 0.4);
      const sp = bw * rand(0.8, 2.4);
      flakes.push({ s, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - bw * 0.4, vr: rand(-4, 4) });
    }
    const capP = showCard(fx, pc, 'slam', 900, ribbon);
    await clock.anim(900, (k, raw) => {
      inner.alpha = 0.9 * (1 - raw * 0.7);
      raysC.alpha = 1 - raw;
      step();
    }, E.linear);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------
// 2. Sleigh ride: a reindeer team crosses a huge moon on Christmas Eve,
//    the hero in the sleigh with glowing eyes, gold sparkles behind it.
// ---------------------------------------------------------------------

/** Mostly steady, easing almost to a stop as the sleigh crosses the middle of the moon. */
function glide(t: number): number {
  const u = 2 * t - 1;
  return 0.5 + 0.5 * (0.32 * u + 0.68 * Math.sign(u) * Math.pow(Math.abs(u), 2.3));
}

async function sleighRide(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const tall = isPortrait(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x03050d));
  const sky = glowSprite(0x1a2d5a, Math.max(W, H) * 1.4, 0.55, 1.1);
  sky.blendMode = 'normal';
  sky.position.set(W / 2, H * 0.55);
  root.addChild(sky, starfield(W, H, count(fx, 180)));
  const mSize = Math.min(W * 0.86, H * 0.62);
  const mc = { x: W / 2, y: H * (tall ? 0.42 : 0.44) };
  const halo = glowSprite(0x9fb4ff, mSize * 2.3, 0.35, 1.2);
  halo.position.set(mc.x, mc.y);
  const moon = new Sprite(moonTexture(512, '#eef2fa'));
  moon.anchor.set(0.5);
  moon.width = moon.height = mSize;
  moon.position.set(mc.x, mc.y);
  root.addChild(halo, moon);
  const clouds: Sprite[] = [];
  if (fx.quality > 0)
    for (let i = 0; i < 4; i++) {
      const cl = new Sprite(cloudTexture(256, i + 3));
      cl.anchor.set(0.5);
      cl.width = Math.max(W, mSize * 1.5) * rand(0.6, 1.1);
      cl.height = cl.width * 0.5;
      cl.position.set(rand(0, W), mc.y + mSize * rand(0.2, 0.75));
      cl.alpha = rand(0.22, 0.4);
      cl.tint = 0x8f9bb8;
      (cl as any)._v = rand(10, 26) * (i % 2 ? 1 : -1);
      clouds.push(cl);
      root.addChild(cl);
    }
  // The team: one silhouette texture per gallop beat, the passenger a separate sprite in the tub.
  const teamH = mSize * 0.46;
  const k = teamH / TEAM.h;
  const teamW = TEAM.w * k;
  const team = new Container();
  const seat = { x: TEAM.seatU * TEAM.w * k + 22 * k, y: TEAM.seatV * TEAM.h * k - 4 * k };
  const hH = TEAM.tub * k * 1.7;
  const hero = standing(c.heroTex, hH, seat);
  hero.tint = 0x07080e;
  rimLight(fx, hero, { dir: [0, -1], dist: Math.max(3, hH * 0.02), rim: 0xc8d6ff, base: [0.05, 0.06, 0.09], strength: 1.4 });
  const heroBack = glowSprite(0xffe9a8, hH * 1.2, 0, 1.6);
  heroBack.position.set(seat.x, seat.y - hH * 0.5);
  const teamS = new Sprite(teamTexture(0));
  teamS.scale.set(k);
  team.addChild(heroBack, hero, teamS);
  team.pivot.set(seat.x, seat.y);
  if (fx.quality === 2) team.filters = rim(fx, 0xbfd0ff, 1.1);
  root.addChild(team);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, c.eye, S * 0.02, { radius: 1.2 });
  const snow = snowfall(root, count(fx, 46), { x: 0, y: -20, w: W, h: H + 40 }, S);
  const span = W + teamW * 1.8;
  const y0 = mc.y + mSize * 0.2;
  const y1 = mc.y - mSize * 0.14;
  const pc = placeCard(fx, card(c, { chapter: 'CHRISTMAS EVE', title: pick(['HO HO HO', 'ON DASHER!', 'SLAY RIDE', 'NIGHT RIDE']), line: `THE ${PIECE_EN[c.heroType]} · ${c.facts.san}` }), 'noir', 'low');
  let frameAcc = 0;
  let frame: 0 | 1 = 0;
  let sparkAcc = 0;
  let rang = false;
  let lit = false;
  await cut(fx, root, async () => {
    fx.sfx('jingle', { gain: 0.75 });
    fx.sfx('wind', { gain: 0.35 });
    const capP = (async () => {
      await clock.wait(1300);
      await showCard(fx, pc, 'noir', 900, 0xffd36b);
    })();
    const dur = 2700;
    await clock.anim(dur, (_k, raw) => {
      const dt = clock.lastScaledDt;
      const g = glide(raw);
      const x = W / 2 + (g - 0.5) * span;
      const y = mix(y0, y1, raw) + Math.sin(raw * Math.PI * 5) * mSize * 0.012;
      team.position.set(x, y);
      team.rotation = -0.09 + Math.sin(raw * Math.PI * 5 + 1) * 0.015;
      frameAcc += dt;
      if (frameAcc > 130) {
        frameAcc = 0;
        frame = frame ? 0 : 1;
        teamS.texture = teamTexture(frame);
      }
      for (const cl of clouds) if (!cl.destroyed) cl.x += ((cl as any)._v * dt) / 1000;
      snow(dt);
      // Gold dust from the runners.
      sparkAcc += dt;
      if (fx.on.particles && sparkAcc > (fx.quality === 0 ? 90 : 40)) {
        sparkAcc = 0;
        const tail = team.toGlobal({ x: 10 * k, y: (TEAM.seatV * TEAM.h + 34) * k });
        const local = root.toLocal(tail);
        fx.sp.emit({ shape: 'star', x: local.x, y: local.y, count: 3, spread: 6, speed: [20, 90], angle: Math.PI + 0.2, cone: 1.2, life: [600, 1200], size: [0.2, 0.45], endSize: 0.1, colors: [0xffe08a, 0xfff6d0, 0xf5b83d], drag: 1.5, gravity: 40, spin: 4 });
      }
      if (raw > 0.42 && !lit) {
        lit = true;
        fx.sfx('sparkle', { gain: 0.6 });
        fx.sfx('bell', { gain: 0.35 });
      }
      if (raw > 0.6 && !rang) {
        rang = true;
        fx.sfx('jingle', { gain: 0.55 });
        fx.sfx('whoosh', { gain: 0.4 });
      }
      heroBack.alpha = 0.35 * Math.max(0, 1 - Math.abs(raw - 0.5) * 3);
      eyes.update(raw < 0.38 ? 0 : Math.min(1.15, (raw - 0.38) * 6), raw * 3);
    }, E.linear);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------
// 3. Snow globe: the board shrinks into a glass globe on a wooden base; a
//    hand shakes it, snow swirls around the king inside.
// ---------------------------------------------------------------------

async function snowGlobe(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const M = Math.max(W, H);
  const focusSq = c.event === 'mate' ? (c.enemyKingSq ?? c.to) : c.to;
  // Snapshot exactly what the camera shows now.
  if (fx.tilted) await fx.tiltOut(200);
  fx.stage.camera.apply(fx.stage.world, fx.stage.layout, 0);
  const fp = fx.toScreen(fx.center(focusSq));
  const a1 = fx.toScreen(fx.center('a1'));
  const b1 = fx.toScreen(fx.center('b1'));
  const sqS = Math.max(8, Math.hypot(b1.x - a1.x, b1.y - a1.y));
  const shot = grabWorld(fx);
  const untrackShot = fx.track(() => destroyGrab(shot));
  const { root, done } = cutRoot(fx);
  const bg = new Container();
  bg.addChild(fullRect(fx, 0x06080f));
  const warm = glowSprite(0xffb86b, M * 0.9, 0.3, 1.3);
  bg.addChild(warm);
  const lights = fx.quality > 0 ? bokeh(fx, bg, count(fx, 12), H * 0.05, H * 0.95) : [];
  bg.alpha = 0;
  root.addChild(bg);
  const titles: Record<string, CardText> = {
    mate: { chapter: 'THE END', title: 'MERRY CHECKMATE', line: c.facts.san },
    castle: { chapter: 'SAFE AND SOUND', title: 'HOME FOR THE HOLIDAYS', line: c.facts.san },
  };
  const pc = placeCard(fx, card(c, titles[c.event] ?? { chapter: 'PICTURE PERFECT', title: pick(['SNOW WONDER', 'MERRY AND BRIGHT']), line: c.facts.san }), 'trailer', 'high');
  const b = band(fx);
  // Globe and base between the card and the bottom of the band.
  const avail = b.bot - pc.bottom - S * 0.04;
  const R = Math.max(S * 0.16, Math.min(W * 0.4, avail / 2.55));
  const gc = { x: W / 2, y: Math.min(pc.bottom + S * 0.02 + R, b.bot - R * 1.55) };
  warm.position.set(gc.x, gc.y);
  const globe = new Container();
  root.addChild(globe);
  const inside = new Container();
  const snap = new Sprite(shot.texture);
  const s1 = Math.max(0.35, Math.min(1.6, (2 * R) / (sqS * 4.6)));
  const tint = new Graphics().rect(-M, -M, M * 3, M * 3).fill({ color: 0x9fc8ff, alpha: 0 });
  const kingGlow = glowSprite(0xffe0a0, R * 1.1, 0, 1.5);
  kingGlow.position.set(gc.x, gc.y);
  // Snow on the floor of the globe, and the flakes that swirl.
  const ground = new Graphics();
  ground.ellipse(gc.x, gc.y + R * 0.95, R * 1.05, R * 0.32).fill({ color: 0xf2f8ff, alpha: 0.95 });
  ground.ellipse(gc.x - R * 0.2, gc.y + R * 0.7, R * 0.5, R * 0.1).fill({ color: 0xffffff, alpha: 0.7 });
  ground.alpha = 0;
  const flakeC = new Container();
  inside.addChild(snap, tint, kingGlow, ground, flakeC);
  const mask = new Graphics();
  globe.addChild(inside, mask);
  inside.mask = mask;
  const glass = new Sprite(globeGlassTexture());
  glass.anchor.set(0.5);
  glass.width = glass.height = R * 2.04;
  glass.position.set(gc.x, gc.y);
  glass.alpha = 0;
  const base = new Sprite(globeBaseTexture());
  base.anchor.set(0.5, 0);
  base.width = R * 2.2;
  base.height = base.width * (GLOBE_BASE.h / GLOBE_BASE.w);
  const baseY = gc.y + R * 0.8;
  base.position.set(gc.x, baseY + R * 0.2);
  base.alpha = 0;
  globe.addChild(glass, base);
  const pivotY = baseY + base.height;
  globe.pivot.set(gc.x, pivotY);
  globe.position.set(gc.x, pivotY);
  const flakes: { s: Sprite; a: number; r: number; vy: number; ph: number }[] = [];
  const nFlakes = count(fx, 70);
  for (let i = 0; i < nFlakes; i++) {
    const big = i % 7 === 0;
    const s = big ? new Sprite(snowflakeTexture(1 + (i % 3))) : glowSprite(0xffffff, 8, 1, 1.2);
    s.anchor.set(0.5);
    s.width = s.height = R * (big ? rand(0.07, 0.11) : rand(0.025, 0.05));
    if (!big) s.blendMode = 'normal';
    s.visible = false;
    flakeC.addChild(s);
    flakes.push({ s, a: rand(0, Math.PI * 2), r: R * rand(0.1, 0.9), vy: R * rand(0.08, 0.2), ph: rand(0, 10) });
  }
  let swirl = 0;
  let t = 0;
  const flakeStep = (dt: number) => {
    t += dt;
    for (const f of flakes) {
      if (f.s.destroyed) continue;
      if (swirl > 0.02) {
        // Vortex: around the middle, rising with the shake.
        f.a += dt * swirl * (2.4 - f.r / R);
        f.s.x = gc.x + Math.cos(f.a) * f.r;
        f.s.y = gc.y + Math.sin(f.a) * f.r * 0.85 - swirl * R * 0.1;
      } else {
        f.s.y += f.vy * dt;
        f.s.x += Math.cos(t * 1.4 + f.ph) * R * 0.05 * dt;
        if (f.s.y > gc.y + R * 0.8) {
          f.s.y = gc.y - R * rand(0.6, 0.9);
          f.s.x = gc.x + rand(-R * 0.7, R * 0.7);
        }
      }
      f.s.rotation += dt;
    }
  };
  const M0 = Math.hypot(W, H);
  const place = (k: number) => {
    const cx = mix(fp.x, gc.x, k);
    const cy = mix(fp.y, gc.y, k);
    const s = mix(1, s1, k);
    snap.scale.set(s);
    snap.position.set(cx - fp.x * s, cy - fp.y * s);
    mask.clear().circle(cx, cy, mix(M0, R, k)).fill(0xffffff);
  };
  place(0);
  await cut(fx, root, async () => {
    fx.sfx('whoosh', { gain: 0.6 });
    fx.sfx('shimmer', { gain: 0.4 });
    await clock.anim(820, (k) => {
      place(k);
      bg.alpha = Math.min(1, k * 1.4);
    }, E.inOutCubic);
    fx.sfx('chime', { gain: 0.6 });
    await clock.anim(340, (k) => {
      glass.alpha = k;
      base.alpha = k;
      base.y = baseY + R * 0.2 * (1 - k);
      ground.alpha = k;
      (tint as Graphics).alpha = 1;
      tint.clear().rect(-M, -M, M * 3, M * 3).fill({ color: 0x9fc8ff, alpha: 0.18 * k });
    }, E.outCubic);
    for (const f of flakes) {
      f.s.visible = true;
      f.s.x = gc.x + Math.cos(f.a) * f.r;
      f.s.y = gc.y + R * 0.75;
    }
    // Shake it.
    fx.sfx('jingle', { gain: 0.4 });
    fx.sfx('crunch', { gain: 0.35 });
    await clock.anim(760, (_k, raw) => {
      const d = 1 - raw;
      globe.rotation = Math.sin(raw * Math.PI * 7) * 0.1 * d;
      globe.x = gc.x + Math.sin(raw * Math.PI * 7 + 0.6) * R * 0.06 * d;
      swirl = Math.min(1.6, raw * 5) * (1 - raw * 0.55);
      ground.alpha = 1 - raw * 0.7;
      for (const s of lights) if (!s.destroyed) s.alpha = 0.2 + 0.1 * Math.sin(raw * 9 + s.x);
      flakeStep(clock.lastScaledDt / 1000);
    }, E.linear);
    globe.rotation = 0;
    globe.x = gc.x;
    swirl = 0;
    for (const f of flakes) f.vy *= 0.7;
    if (c.event === 'mate') fx.sfx('bell', { gain: 0.5 });
    const capP = showCard(fx, pc, 'trailer', 1000, 0xffd36b);
    await clock.anim(1500, (_k, raw) => {
      globe.scale.set(1 + 0.04 * raw);
      kingGlow.alpha = 0.45 * Math.min(1, raw * 3);
      ground.alpha = 0.3 + 0.7 * raw;
      twinkle(lights, t, fx.safe);
      flakeStep(clock.lastScaledDt / 1000);
    }, E.linear);
    await capP;
  }, 'hard', 0xcfe6ff);
  done();
  untrackShot();
  destroyGrab(shot);
}

// ---------------------------------------------------------------------
// 4. Star on top: a tree builds itself out of lights, turning; the promoted
//    piece rises up its middle and becomes the star.
// ---------------------------------------------------------------------

function starPoly(g: Graphics, cx: number, cy: number, r: number, inner: number, color: number, alpha = 1): void {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * inner;
    pts.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.poly(pts).fill({ color, alpha });
}

async function starOnTop(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const tall = isPortrait(fx);
  const promo = (c.facts.promotion ?? c.heroType) as PieceType;
  const tex = c.board.texHi(c.mover, promo);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x03060b));
  const skyGlow = glowSprite(0x163056, Math.max(W, H) * 1.3, 0.5, 1.1);
  skyGlow.blendMode = 'normal';
  skyGlow.position.set(W / 2, H * 0.3);
  root.addChild(skyGlow, starfield(W, H, count(fx, 140)));
  const b = band(fx);
  let th = Math.min(H * 0.64, (W * (tall ? 0.95 : 0.8)) / 0.74);
  th = Math.min(th, (b.bot - b.top - S * 0.05) / 1.3);
  const ph = th * 0.27;
  const apexY = b.top + ph * 1.12;
  const baseY = apexY + th;
  const halfW = th * 0.37;
  const cx = W / 2;
  // Snowy ground and the tree's shadow.
  const ground = new Graphics();
  ground.ellipse(cx, baseY + th * 0.02, halfW * 2.6, th * 0.07).fill({ color: 0xdfeaf7, alpha: 0.9 });
  ground.ellipse(cx, baseY + th * 0.02, halfW * 1.2, th * 0.035).fill({ color: 0x0a1424, alpha: 0.5 });
  ground.alpha = 0;
  root.addChild(ground);
  // The tree: three jagged tiers, lit side and shadow side.
  const tree = new Graphics();
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const ty = apexY + th * (i * 0.25);
    const by = Math.min(baseY - th * 0.06, apexY + th * (0.4 + i * 0.25));
    const hw = halfW * (0.45 + i * 0.28);
    const pts: number[] = [cx, ty];
    const teeth = 5 + i * 2;
    for (let j = 0; j <= teeth; j++) {
      const x = cx + hw - (2 * hw * j) / teeth;
      pts.push(x, by + (j % 2 ? -th * 0.035 : 0));
    }
    tree.poly(pts).fill(0x0d3320);
    tree.poly([cx, ty, cx + hw, by, cx, by]).fill({ color: 0x041a0e, alpha: 0.55 });
  }
  tree.rect(cx - halfW * 0.09, baseY - th * 0.07, halfW * 0.18, th * 0.08).fill(0x3a2210);
  tree.alpha = 0;
  root.addChild(tree);
  // Two garlands of lights on a turning helix; baubles on the front.
  const turns = 4.2;
  const nb = count(fx, 86);
  const bulbs: { glow: Sprite; core: Sprite; t: number; a0: number; tw: number }[] = [];
  const bulbLayer = new Container();
  const tinsel = new Graphics();
  root.addChild(tinsel, bulbLayer);
  const bulbR = th * 0.012;
  for (let i = 0; i < nb; i++) {
    const tt = (i + 0.5) / nb;
    const col = FESTIVE[i % (FESTIVE.length - 1)];
    const glow = glowSprite(col, bulbR * 9, 0, 1.6);
    const core = glowSprite(0xffffff, bulbR * 2.4, 0, 0.8);
    core.tint = mixColor(col, 0xffffff, 0.6);
    bulbLayer.addChild(glow, core);
    bulbs.push({ glow, core, t: tt, a0: tt * turns * Math.PI * 2 + (i % 2) * Math.PI, tw: rand(0, 10) });
  }
  const baubles: { s: Sprite; t: number; a0: number; pop: number }[] = [];
  const nBaubles = fx.quality === 0 ? 5 : 10;
  for (let i = 0; i < nBaubles; i++) {
    const s = new Sprite(baubleTexture(pick([0xd81f2a, 0xf5c542, 0x2f6fd8, 0xc0c8d8])));
    s.anchor.set(0.5, 0.1);
    s.height = th * rand(0.05, 0.065);
    s.width = s.height * (128 / 148);
    s.visible = false;
    bulbLayer.addChild(s);
    baubles.push({ s, t: 0.08 + (i / nBaubles) * 0.78 + rand(-0.03, 0.03), a0: rand(0, Math.PI * 2), pop: 0 });
  }
  const helix = (tt: number, a: number) => {
    const r = (1 - tt) * halfW * 0.92;
    return { x: cx + r * Math.sin(a), y: baseY - th * 0.08 - tt * th * 0.86 + r * Math.cos(a) * 0.14, z: Math.cos(a) };
  };
  let spin = 0;
  let progress = 0;
  let time = 0;
  const drawLights = () => {
    tinsel.clear();
    if (fx.quality > 0) {
      for (let g = 0; g < 2; g++) {
        let first = true;
        for (let j = 0; j <= 60; j++) {
          const tt = (j / 60) * Math.min(1, progress);
          const p = helix(tt, tt * turns * Math.PI * 2 + g * Math.PI + spin);
          if (p.z < 0) {
            first = true;
            continue;
          }
          if (first) tinsel.moveTo(p.x, p.y);
          else tinsel.lineTo(p.x, p.y);
          first = false;
        }
        tinsel.stroke({ color: 0xf5c542, width: Math.max(1, th * 0.004), alpha: 0.55 });
      }
    }
    for (const bb of bulbs) {
      if (bb.glow.destroyed) continue;
      const on = bb.t <= progress;
      const p = helix(bb.t, bb.a0 + spin);
      const front = (p.z + 1) / 2;
      const flick = fx.safe ? 0.9 + 0.1 * Math.sin(time * 1.5 + bb.tw) : 0.7 + 0.3 * Math.sin(time * 4 + bb.tw);
      const a = on ? (0.2 + 0.8 * front) * flick : 0;
      bb.glow.position.set(p.x, p.y);
      bb.core.position.set(p.x, p.y);
      bb.glow.alpha = a * 0.8;
      bb.core.alpha = a;
      const sc = 0.6 + 0.5 * front;
      bb.glow.scale.set((bulbR * 9 * sc) / 128);
      bb.core.scale.set((bulbR * 2.4 * sc) / 128);
    }
    for (const bl of baubles) {
      if (bl.s.destroyed) continue;
      const p = helix(bl.t, bl.a0 + spin * 0.999);
      const show = bl.t <= progress && p.z > 0.1;
      bl.s.visible = show;
      if (show) {
        bl.pop = Math.min(1, bl.pop + clock.lastScaledDt / 220);
        bl.s.position.set(p.x, p.y);
        bl.s.alpha = Math.min(1, (p.z - 0.1) * 4);
        bl.s.scale.set((th * 0.058 * (0.7 + 0.3 * p.z) * E.outBack(bl.pop)) / 148);
      }
    }
  };
  // The topper: the promoted piece, a gold star behind it, rays.
  const topY = apexY - ph * 0.46;
  const starG = new Graphics();
  starPoly(starG, 0, 0, ph * 0.78, 0.45, 0xf5c542);
  starPoly(starG, 0, 0, ph * 0.6, 0.45, 0xfff0a8, 0.9);
  starG.position.set(cx, topY);
  starG.scale.set(0);
  const rays = new Graphics();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const len = ph * (i % 2 ? 1.6 : 2.6);
    rays.poly([0, 0, Math.cos(a - 0.05) * len, Math.sin(a - 0.05) * len, Math.cos(a + 0.05) * len, Math.sin(a + 0.05) * len]).fill({ color: 0xfff2b8, alpha: 0.5 });
  }
  rays.blendMode = 'add';
  rays.position.set(cx, topY);
  rays.alpha = 0;
  const topGlow = glowSprite(0xffd36b, ph * 4.5, 0, 1.4);
  topGlow.position.set(cx, topY);
  root.addChild(topGlow, rays, starG);
  const hero = heroSprite(tex, ph);
  const startY = H + ph;
  hero.position.set(cx, startY);
  hero.filters = rim(fx, 0xffe08a, 2.2);
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), promo, 0xffd36b, S * 0.02);
  const snow = fx.quality > 0 ? snowfall(root, count(fx, 30), { x: 0, y: -20, w: W, h: H + 40 }, S) : null;
  const pc = placeCard(fx, card(c, { chapter: 'ON THE LAST RANK', title: 'THE STAR ON TOP', line: `PAWN → ${PIECE_EN[promo]} · ${c.facts.san}` }), 'trailer', 'low');
  const frameStep = () => {
    const dt = clock.lastScaledDt / 1000;
    time += dt;
    spin += dt * 0.9;
    drawLights();
    snow?.(clock.lastScaledDt);
  };
  await cut(fx, root, async () => {
    fx.sfx('jingle', { gain: 0.4 });
    fx.sfx('chime', { gain: 0.5 });
    // The tree builds itself, bottom to top.
    let chimes = 0;
    await clock.anim(1250, (_k, raw) => {
      tree.alpha = Math.min(1, raw * 3);
      ground.alpha = Math.min(1, raw * 3);
      progress = E.outCubic(raw);
      if (raw > (chimes + 1) * 0.22 && chimes < 4) {
        chimes++;
        fx.sfx('sparkle', { gain: 0.25 + chimes * 0.05, rate: 0.9 + chimes * 0.12 });
      }
      frameStep();
    }, E.linear);
    // The piece rises up the middle.
    fx.sfx('riser', { gain: 0.4, hitIn: 780 });
    fx.sfx('choir', { gain: 0.5 });
    let trail = 0;
    await clock.anim(780, (k) => {
      hero.y = mix(startY, topY, k);
      trail += clock.lastScaledDt;
      if (fx.on.particles && trail > 40) {
        trail = 0;
        fx.sp.emit({ shape: 'glow', x: cx, y: hero.y + ph * 0.4, count: 2, spread: 6, speed: [10, 60], angle: Math.PI / 2, cone: 0.8, life: [300, 600], size: [0.6, 1.2], endSize: 0.2, colors: [0xffe08a, 0xfff6d0], drag: 2, alpha: 0.7 });
      }
      frameStep();
    }, E.outCubic);
    // It locks in as the star.
    fx.sfx('bell', { gain: 0.6 });
    fx.sfx('shimmer', { gain: 0.7 });
    void fx.flash(0xfff2c0, 0.4, 200);
    glitter(fx, cx, topY, 1.1);
    const capP = showCard(fx, pc, 'trailer', 900, 0xffd36b);
    await clock.anim(1500, (_k, raw) => {
      const pop = E.outBack(Math.min(1, raw * 3));
      starG.scale.set(pop);
      starG.rotation = raw * 0.6;
      rays.alpha = Math.min(1, raw * 3) * (fx.safe ? 0.5 : 0.8);
      rays.rotation = -raw * 0.5;
      topGlow.alpha = Math.min(0.85, raw * 3);
      hero.scale.set((ph / tex.height) * (1 + 0.06 * Math.sin(Math.min(1, raw * 3) * Math.PI)));
      eyes.update(Math.min(1.1, raw * 4), raw * 3);
      root.scale.set(1 + 0.08 * E.inOutCubic(raw));
      root.position.set(-cx * 0.08 * E.inOutCubic(raw), -topY * 0.08 * E.inOutCubic(raw));
      frameStep();
    }, E.linear);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------
// 5. Frozen: frost creeps in from the edges of the screen, the piece turns
//    to ice inside a block that cracks, then it all thaws.
// ---------------------------------------------------------------------

async function frozen(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const sq = fx.sq;
  // A pin or a skewer freezes the piece that cannot move; a blunder freezes the piece that made it.
  let ice: PieceView | undefined;
  if ((c.event === 'pin' || c.event === 'skewer') && c.targets.length) {
    for (const t of c.targets) {
      const v = c.board.pieceAt(t);
      if (v && !v.destroyed && v.color !== c.mover) {
        ice = v;
        break;
      }
    }
  }
  if (!ice && c.hero && !c.hero.destroyed) ice = c.hero;
  const pts: Pt[] = [fx.center(c.to)];
  if (ice) pts.push({ x: ice.x, y: ice.y });
  if (fx.tilted) void fx.tiltOut(240);
  {
    const f = frameOn(fx, pts, 1.75, 1.3);
    if (f.zoom > 1.03) void fx.focus(f.p, f.zoom, 460, E.outCubic, { frac: 1 });
  }
  fx.sfx('frost', { gain: 0.9 });
  fx.sfx('wind', { gain: 0.4 });
  void fx.grade('cold', 3000, 0.85);
  void fx.vignetteTo(0.5, 700, 0xcdeeff);
  // Screen frost: crystals growing in from every edge.
  const { root, done } = cutRoot(fx);
  const segs = frostSegments(W, H, count(fx, 36), S * 0.3).sort((a, b) => a.at - b.at);
  const frost = new Graphics();
  const frostGlow = new Graphics();
  frostGlow.blendMode = 'add';
  root.addChild(frostGlow, frost);
  let drawn = 0;
  const growFrost = (p: number) => {
    let n = drawn;
    while (n < segs.length && segs[n].at <= p) n++;
    if (n === drawn) return;
    for (let i = drawn; i < n; i++) {
      const s = segs[i];
      frost.moveTo(s.x0, s.y0).lineTo(s.x1, s.y1).stroke({ color: 0xeef9ff, width: s.width, alpha: 0.85, cap: 'round' });
      if (fx.quality > 0) frostGlow.moveTo(s.x0, s.y0).lineTo(s.x1, s.y1).stroke({ color: 0x8fd8ff, width: s.width * 3.5, alpha: 0.12, cap: 'round' });
    }
    drawn = n;
  };
  // The piece in ice.
  let group: Container | null = null;
  let spr: Sprite | null = null;
  let tint0 = 0xffffff;
  let sheen: Sprite | null = null;
  let block: Graphics | null = null;
  let blockMask: Graphics | null = null;
  let cracks: Graphics | null = null;
  let untrackIce: (() => void) | null = null;
  const bw = sq * 0.94;
  const bh = sq * 1.0;
  if (ice) {
    spr = ice.sprite;
    tint0 = spr.tint as number;
    group = new Container();
    group.position.set(ice.x, ice.y);
    sheen = new Sprite(silhouette(spr.texture));
    sheen.anchor.copyFrom(spr.anchor);
    sheen.scale.copyFrom(spr.scale);
    sheen.position.copyFrom(spr.position);
    sheen.tint = 0xd8f4ff;
    sheen.blendMode = 'add';
    sheen.alpha = 0;
    block = new Graphics();
    const x0 = -bw / 2;
    const y0 = -bh / 2 - sq * 0.02;
    const d = sq * 0.12;
    // Front face, top face and side face of the ice cube.
    block.rect(x0, y0, bw, bh).fill({ color: 0xbfeaff, alpha: 0.26 }).stroke({ color: 0xffffff, width: Math.max(1, sq * 0.025), alpha: 0.75 });
    block.poly([x0, y0, x0 + d, y0 - d, x0 + bw + d, y0 - d, x0 + bw, y0]).fill({ color: 0xe6f7ff, alpha: 0.45 }).stroke({ color: 0xffffff, width: Math.max(1, sq * 0.02), alpha: 0.7 });
    block.poly([x0 + bw, y0, x0 + bw + d, y0 - d, x0 + bw + d, y0 + bh - d, x0 + bw, y0 + bh]).fill({ color: 0x7fc4ec, alpha: 0.35 });
    block.poly([x0 + bw * 0.12, y0 + bh * 0.1, x0 + bw * 0.3, y0 + bh * 0.1, x0 + bw * 0.1, y0 + bh * 0.62, x0 + bw * 0.04, y0 + bh * 0.5]).fill({ color: 0xffffff, alpha: 0.35 });
    blockMask = new Graphics();
    cracks = new Graphics();
    group.addChild(sheen, block, cracks, blockMask);
    block.mask = blockMask;
    fx.stage.overFx.addChild(group);
    const g = group;
    const s = spr;
    untrackIce = fx.track(() => {
      if (!g.destroyed) g.destroy({ children: true });
      if (!s.destroyed) s.tint = tint0;
    });
  }
  const maskTo = (k: number) => {
    if (!blockMask) return;
    const top = bh / 2 + sq * 0.16 - (bh + sq * 0.2) * k;
    blockMask.clear().rect(-bw, top, bw * 2.2, bh + sq * 0.4).fill(0xffffff);
  };
  maskTo(0);
  let sparkAcc = 0;
  await clock.anim(950, (k, raw) => {
    growFrost(raw);
    if (spr && !spr.destroyed) spr.tint = mixColor(tint0, 0x8fd0ff, k * 0.85);
    if (sheen && !sheen.destroyed) sheen.alpha = 0.5 * k;
    maskTo(k);
    sparkAcc += clock.lastScaledDt;
    if (ice && !ice.destroyed && fx.on.particles && sparkAcc > 70) {
      sparkAcc = 0;
      fx.wp.emit({ shape: 'star', x: ice.x, y: ice.y, count: 2, spread: 22, speed: [5, 30], life: [300, 600], size: [0.15, 0.35], endSize: 0.1, colors: [0xffffff, 0xcdf0ff], drag: 2 });
    }
  }, E.outCubic);
  growFrost(1);
  fx.sfx('crunch', { gain: 0.4 });
  await fx.wait(220);
  // The crack.
  fx.sfx('glass-crack', { gain: 0.85 });
  fx.hitStop(80);
  fx.shake(0.25);
  if (cracks) {
    const o = { x: bw * 0.18, y: -bh * 0.22 };
    const w = Math.max(1, sq * 0.022);
    for (let i = 0; i < 5; i++) {
      let x = o.x;
      let y = o.y;
      const a0 = (i / 5) * Math.PI * 2 + rand(-0.3, 0.3);
      cracks.moveTo(x, y);
      for (let j = 0; j < 4; j++) {
        const a = a0 + rand(-0.5, 0.5);
        const l = sq * rand(0.08, 0.16);
        x = Math.max(-bw / 2, Math.min(bw / 2, x + Math.cos(a) * l));
        y = Math.max(-bh / 2, Math.min(bh / 2, y + Math.sin(a) * l));
        cracks.lineTo(x, y);
      }
      cracks.stroke({ color: 0xffffff, width: w, alpha: 0.95, cap: 'round', join: 'round' });
    }
  }
  if (ice && !ice.destroyed && fx.on.particles) {
    fx.wp.emit({ shape: 'shard', x: ice.x + bw * 0.18, y: ice.y - bh * 0.22, count: 14, speed: [80, 260], life: [400, 800], size: [0.12, 0.3], endSize: 0.6, colors: [0xe6f7ff, 0xbfe6ff, 0xffffff], gravity: 600, drag: 1.5, spin: 8, additive: false });
  }
  const evTitle: Record<string, string[]> = {
    pin: ['FROZEN IN PLACE', "DON'T MOVE.", 'FROZEN'],
    skewer: ['FROSTBITE', 'COLD STEEL', 'FROZEN'],
  };
  const title = c.card?.title ?? pick(evTitle[c.event] ?? ['FROZEN', 'COLD BLOODED', 'FROSTBITE', 'ICE COLD']);
  const sp = ice && !ice.destroyed ? fx.toScreen({ x: ice.x, y: ice.y }) : fx.toScreen(fx.center(c.to));
  const capY = sp.y < H / 2 ? Math.min(H * 0.74, capLow(fx)) : Math.max(H * 0.26, capHigh(fx));
  const capP = c.card
    ? fx.storyCard(fitCard(fx, c.card).card, 'noir', { ...cardPos(fx, 'center', capY / H), hold: 800, sfx: false, accent: 0x9fe6ff })
    : fx.caption(title, pick(['stack', 'trailer', 'impact'] as const), { color: 0xeef9ff, accent: 0x6fd0ff, hold: 800, y: capY });
  await fx.wait(900);
  // Thaw.
  void fx.vignetteTo(0, 500);
  await clock.anim(520, (k) => {
    frost.alpha = 1 - k;
    frostGlow.alpha = 1 - k;
    if (spr && !spr.destroyed) spr.tint = mixColor(0x8fd0ff, tint0, k);
    if (group && !group.destroyed) group.alpha = 1 - k;
  }, E.inOutCubic);
  await capP;
  if (spr && !spr.destroyed) spr.tint = tint0;
  untrackIce?.();
  if (group && !group.destroyed) group.destroy({ children: true });
  done();
}

// ---------------------------------------------------------------------
// 6. Midnight: a clock over the skyline counts the last seconds of the
//    year, strikes twelve, and fireworks burst over the hero.
// ---------------------------------------------------------------------

function skyline(W: number, H: number, horizon: number, S: number, lit: number): Graphics {
  const g = new Graphics();
  let x = -20;
  const windows: [number, number][] = [];
  while (x < W + 20) {
    const w = S * rand(0.05, 0.13);
    const nearMid = Math.abs(x + w / 2 - W / 2) < S * 0.16;
    const h = nearMid ? S * rand(0.05, 0.08) : S * rand(0.1, 0.3);
    g.rect(x, horizon - h, w, H - horizon + h + 20).fill(0x05060c);
    if (!nearMid && Math.random() < 0.3) g.rect(x + w * 0.4, horizon - h - S * 0.03, w * 0.08, S * 0.03).fill(0x05060c);
    for (let wy = horizon - h + S * 0.015; wy < horizon - S * 0.01; wy += S * 0.022)
      for (let wx = x + S * 0.01; wx < x + w - S * 0.012; wx += S * 0.02) if (Math.random() < lit) windows.push([wx, wy]);
    x += w + S * rand(0, 0.01);
  }
  const ww = S * 0.008;
  for (const [wx, wy] of windows) g.rect(wx, wy, ww, ww * 1.3).fill({ color: pick([0xffd38a, 0xffe7b0, 0xffb860]), alpha: rand(0.45, 0.95) });
  return g;
}

function clockFace(g: Graphics, r: number, minutes: number, seconds: number): void {
  g.clear();
  g.circle(0, 0, r).fill({ color: 0x0c1426, alpha: 0.85 }).stroke({ color: 0xf5c542, width: Math.max(2, r * 0.04), alpha: 0.95 });
  g.circle(0, 0, r * 0.9).stroke({ color: 0xf5c542, width: Math.max(1, r * 0.01), alpha: 0.5 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const r0 = r * (i % 3 === 0 ? 0.7 : 0.78);
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
      .lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86)
      .stroke({ color: 0xffe9a8, width: Math.max(1.5, r * (i % 3 === 0 ? 0.035 : 0.018)), alpha: 0.95, cap: 'round' });
  }
  // Hour hand on twelve, minute hand on `minutes` (60 = twelve), a thin second hand.
  const hand = (a: number, len: number, w: number, color: number) =>
    g.moveTo(0, 0).lineTo(Math.cos(a) * len, Math.sin(a) * len).stroke({ color, width: w, alpha: 1, cap: 'round' });
  hand(-Math.PI / 2 - ((60 - minutes) / 60) * (Math.PI / 6), r * 0.45, r * 0.06, 0xffe9a8);
  hand(-Math.PI / 2 - ((60 - minutes) / 60) * Math.PI * 2, r * 0.7, r * 0.04, 0xffe9a8);
  hand(-Math.PI / 2 + (seconds / 60) * Math.PI * 2, r * 0.78, Math.max(1, r * 0.012), 0xff5a5a);
  g.circle(0, 0, r * 0.05).fill(0xf5c542);
}

async function midnight(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const S = Math.min(W, H);
  const M = Math.max(W, H);
  const safe = fx.safe;
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x02030a));
  const high = glowSprite(0x0e1a3a, M * 1.2, 0.6, 1.1);
  high.blendMode = 'normal';
  high.position.set(W / 2, 0);
  const low = glowSprite(0x2a1050, M * 1.1, 0.5, 1.2);
  low.blendMode = 'normal';
  low.position.set(W / 2, H);
  root.addChild(high, low, starfield(W, H * 0.8, count(fx, 120)));
  const titles: Record<string, [string, string]> = {
    mate: ['HAPPY NEW YEAR', 'NEW YEAR. NEW KING.'],
    brilliant: ['A BRILLIANT NEW YEAR', `${c.facts.san} !!`],
    comeback: ['HAPPY NEW YEAR', 'A FRESH START'],
    sacrifice: ['OUT WITH THE OLD', 'IN WITH THE NEW'],
  };
  const [tTitle, tLine] = titles[c.event] ?? ['HAPPY NEW YEAR', c.facts.san];
  // The New Year card is this set piece's payoff: a story card keeps only its chapter.
  const pc = placeCard(fx, { chapter: c.card?.chapter ?? 'MIDNIGHT', title: tTitle, line: tLine }, 'neon', 'high');
  const b = band(fx);
  const horizon = b.bot - S * 0.05;
  // The hero on a low roof in the middle of the skyline.
  let hH = Math.min(H * 0.38, W * 0.52);
  const tex = c.heroTex;
  const box = pieceBox(tex);
  const foot = { x: W / 2, y: horizon - S * 0.05 };
  const visible = box.bottom - box.top;
  if (foot.y - hH * visible < pc.bottom + S * 0.02) hH = Math.max(S * 0.18, (foot.y - pc.bottom - S * 0.02) / visible);
  const heroTop = foot.y - hH * visible;
  // The clock behind the hero's shoulders.
  const Rc = Math.min(W * 0.36, hH * 0.72, (foot.y - pc.bottom) * 0.48);
  const clockC = { x: W / 2, y: Math.max(pc.bottom + Rc * 0.92, heroTop + hH * 0.12) };
  const clockGlow = glowSprite(0xffd36b, Rc * 3.2, 0.25, 1.4);
  clockGlow.position.set(clockC.x, clockC.y);
  const face = new Graphics();
  face.position.set(clockC.x, clockC.y);
  root.addChild(clockGlow, face);
  const skyGlows = new Container();
  root.addChild(skyGlows);
  root.addChild(skyline(W, H, horizon, S, fx.quality === 0 ? 0.12 : 0.28));
  const backL = glowSprite(0xffe2b0, hH * 1.5, 0.35, 1.5);
  backL.position.set(foot.x, foot.y - hH * visible * 0.5);
  const hero = standing(tex, hH, foot);
  const rimF = rimLight(fx, hero, { dir: [0, -1], dist: Math.max(3, hH * 0.018), rim: 0xffe9a8, base: [0.75, 0.74, 0.8], strength: 1.5 });
  root.addChild(backL, hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, c.eye, S * 0.022);
  const numStyle = { fontFamily: 'Anton, Impact, sans-serif', fontSize: Math.round(Rc * 1.05), fill: 0xffffff, stroke: { color: 0x000000, width: Math.round(Rc * 0.05), join: 'round' }, dropShadow: { color: 0xffd36b, alpha: 0.85, blur: Rc * 0.18, distance: 0, angle: 0 } } as any;
  let minutes = 59;
  let seconds = 57;
  clockFace(face, Rc, minutes, seconds);
  face.alpha = 0;
  clockGlow.alpha = 0;
  // Fireworks: rockets climb from the roofs and burst in the sky.
  const rockets: { s: Sprite; x0: number; y0: number; x1: number; y1: number; age: number; dur: number; col: number; done: boolean }[] = [];
  const flares: { s: Sprite; age: number }[] = [];
  const launch = (col: number, x1: number, y1: number, sound: boolean) => {
    const x0 = x1 + rand(-S * 0.08, S * 0.08);
    const s = glowSprite(0xfff1c8, S * 0.03, 1, 1.4);
    s.position.set(x0, horizon);
    root.addChild(s);
    rockets.push({ s, x0, y0: horizon, x1, y1, age: 0, dur: 600, col, done: false });
    if (sound) fx.sfx('firework', { gain: 0.6 });
  };
  const burst = (x: number, y: number, col: number) => {
    const light = shade(col, 1.6);
    if (fx.on.particles) {
      fx.sp.emit({ shape: 'spark', x, y, count: safe ? 40 : 70, speed: [110, 340], life: [800, 1400], size: [0.35, 0.7], endSize: 0.15, colors: [col, light, 0xffffff], drag: 1.6, align: true, stretch: 1.1, gravity: 130 });
      fx.sp.emit({ shape: 'glow', x, y, count: 3, spread: 4, speed: [0, 30], life: [240, 460], size: [3, 5], endSize: 1.5, colors: [light], drag: 3, alpha: safe ? 0.35 : 0.75 });
      if (fx.quality === 2) fx.sp.emit({ shape: 'star', x, y, count: 18, spread: 50, speed: [20, 120], life: [900, 1600], size: [0.15, 0.3], endSize: 0.05, colors: [light, 0xffffff], drag: 1.2, gravity: 60, fadeIn: 0.3 });
    }
    const f = glowSprite(col, M * 0.6, safe ? 0.12 : 0.35, 1.3);
    f.position.set(x, y);
    skyGlows.addChild(f);
    flares.push({ s: f, age: 0 });
    if (rimF) uniforms(rimF).uRim = rgb(light);
    backL.tint = light;
  };
  const step = () => {
    const dt = clock.lastScaledDt;
    for (const r of rockets) {
      if (r.done || r.s.destroyed) continue;
      r.age += dt;
      const k = Math.min(1, r.age / r.dur);
      const e = E.outCubic(k);
      r.s.position.set(mix(r.x0, r.x1, e), mix(r.y0, r.y1, e));
      if (fx.on.particles && fx.quality > 0) fx.sp.emit({ shape: 'ember', x: r.s.x, y: r.s.y, count: 1, speed: [5, 30], angle: Math.PI / 2, cone: 0.6, life: [200, 400], size: [0.3, 0.5], colors: [0xffd38a, 0xffffff], drag: 2, gravity: 80 });
      if (k >= 1) {
        r.done = true;
        r.s.visible = false;
        burst(r.x1, r.y1, r.col);
      }
    }
    for (const f of flares) {
      if (f.s.destroyed) continue;
      f.age += dt;
      f.s.alpha = Math.max(0, (safe ? 0.12 : 0.35) * (1 - f.age / 900));
    }
  };
  await cut(fx, root, async () => {
    fx.sfx('tick', { gain: 0.4 });
    await clock.anim(460, (k) => {
      face.alpha = k;
      clockGlow.alpha = 0.25 * k;
      face.scale.set(0.9 + 0.1 * k);
    }, E.outCubic);
    // 3 · 2 · 1
    for (const n of [3, 2, 1]) {
      seconds++;
      clockFace(face, Rc, minutes, seconds);
      fx.sfx('bell', { gain: 0.5 });
      fx.sfx('tick', { gain: 0.3 });
      const num = new Text({ text: String(n), style: numStyle });
      num.anchor.set(0.5);
      num.position.set(clockC.x, clockC.y);
      root.addChild(num);
      await clock.anim(430, (k, raw) => {
        if (num.destroyed) return;
        num.scale.set(1.5 - 0.5 * E.outExpo(raw));
        num.alpha = raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3;
        clockGlow.alpha = 0.25 + 0.25 * (1 - raw);
        eyes.update(0, raw);
      }, E.linear);
      num.destroy();
    }
    // Twelve.
    minutes = 60;
    seconds = 0;
    clockFace(face, Rc, minutes, seconds);
    fx.hitStop(80);
    fx.sfx('boom', { gain: 0.6 });
    fx.sfx('bell', { gain: 0.8, rate: 0.75 });
    if (!safe) void fx.flash(0xffe7b0, 0.35, 220);
    fx.sfx('crowd', { gain: 0.5, delay: 500 });
    const capP = (async () => {
      await clock.wait(700);
      await showCard(fx, pc, 'neon', 1000, 0xffd36b);
    })();
    const n = safe ? 4 : count(fx, 7);
    const gap = safe ? 380 : 210;
    let launched = 0;
    let acc = gap;
    await clock.anim(2100, (_k, raw) => {
      acc += clock.lastScaledDt;
      if (launched < n && acc >= gap && raw < 0.75) {
        acc = 0;
        const col = FESTIVE[launched % FESTIVE.length];
        const x1 = W * (0.15 + 0.7 * ((launched * 0.37 + 0.13) % 1));
        const y1 = mix(b.top + S * 0.08, Math.max(b.top + S * 0.12, clockC.y - Rc * 0.2), Math.random());
        launch(col === 0xffffff ? 0xffe08a : col, x1, y1, launched < 4);
        launched++;
      }
      face.alpha = 1 - raw * 0.5;
      eyes.update(Math.min(1.1, raw * 6), 1 + raw * 3);
      step();
    }, E.linear);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------

export const SIGNATURES_XMAS: Signature[] = [
  { id: 'giftWrap', season: 'xmas', events: { bigCapture: 4, queenCapture: 4, capture: 1, sacrifice: 1 }, when: (c) => !!c.victimTex, run: giftWrap },
  { id: 'sleighRide', season: 'xmas', events: { check: 3, fork: 3, royalFork: 3, brilliant: 2, great: 2, comeback: 2 }, run: sleighRide },
  { id: 'snowGlobe', season: 'xmas', events: { mate: 4, castle: 2, great: 1 }, run: snowGlobe },
  { id: 'starOnTop', season: 'xmas', events: { promotion: 6 }, when: (c) => !!c.facts.promotion, run: starOnTop },
  { id: 'frozen', season: 'xmas', events: { blunder: 4, pin: 3, skewer: 3 }, run: frozen },
  { id: 'midnight', season: 'xmas', events: { mate: 3, brilliant: 3, comeback: 3, sacrifice: 2 }, run: midnight },
];
