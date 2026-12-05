/**
 * Signature set pieces, part one. Each one is a complete edit moment built
 * after the reference chess edits: a red rook seeing the king and slicing
 * straight through it, a knight crossing the board for the queen it loves, a
 * silhouette against the full moon, a flower that blooms into the hero, a
 * 3D camera circling the board, and so on.
 *
 * Cutaway subjects are sized with `heroUnit()` (the height on landscape
 * screens, bounded by the width on portrait phones) and laid out per
 * orientation, so they stay big, centered and whole on a 393 px wide phone.
 */
import { Chess } from 'chess.js';
import { Container, Graphics, Sprite } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { PieceType } from '../../analysis/types.ts';
import type { CardStyle, CardText, Pt } from '../kit.ts';
import { clock, clamp, E, chance, pick, rand } from '../tween.ts';
import { C } from '../palette.ts';
import { rimLightFilter, uniforms } from '../filters.ts';
import { EyeRig } from '../eyes.ts';
import type { EditCtx, Signature } from './types.ts';
import {
  arcAround,
  cardPos,
  cloudTexture,
  cut,
  cutRoot,
  destroyGrab,
  fitCard,
  flowerTexture,
  frameOn,
  fullRect,
  glowSprite,
  grabWorld,
  heroSprite,
  heroUnit,
  isPortrait,
  jitter,
  kingRing,
  lightningPath,
  lineBetween,
  moonTexture,
  petalTexture,
  pieceSetOf,
  sliceSprite,
} from './craft.ts';

const LINE_PIECES: readonly PieceType[] = ['r', 'q', 'b'];

function card(c: EditCtx, fallback: { chapter?: string; title: string; line?: string }) {
  return c.card ?? fallback;
}

/** A story card; long titles take two lines on narrow phones. */
function showStory(c: EditCtx, cd: CardText, style: CardStyle, pos: { x: number; y: number; align: 'left' | 'right' | 'center' }, o: { hold: number; accent?: number; color?: number }): Promise<void> {
  return c.fx.storyCard(fitCard(c.fx, cd).card, style, { ...pos, ...o, sfx: false });
}

/** Rim light shading on a cutaway sprite (keeps dark pieces readable on dark backgrounds). */
function rimLight(s: Sprite, o: { dir: [number, number]; dist: number; rim: [number, number, number]; base: [number, number, number]; strength?: number }): void {
  const f = rimLightFilter();
  const u = uniforms(f);
  u.uDir = new Float32Array(o.dir);
  u.uDist = o.dist;
  u.uRim = new Float32Array(o.rim);
  u.uRimStrength = o.strength ?? 1.6;
  u.uBase = new Float32Array(o.base);
  s.filters = [f];
}

/** Screen-space spark burst (above cutaways). */
function sparksAt(c: EditCtx, x: number, y: number, colors: number[], power = 1): void {
  if (!c.fx.on.particles) return;
  c.fx.sp.emit({ shape: 'spark', x, y, count: 40 * power, speed: [300, 1200], life: [240, 620], size: [0.5, 1.1], endSize: 0.3, colors, drag: 3, align: true, stretch: 2, gravity: 400 });
  c.fx.sp.emit({ shape: 'glow', x, y, count: 5 * power, spread: 6, speed: [0, 60], life: [200, 420], size: [3, 5], endSize: 2, colors, drag: 3, alpha: 0.8 });
}

function petalsAt(c: EditCtx, root: Container, x: number, y: number, n: number, spread: number): Sprite[] {
  const out: Sprite[] = [];
  const tex = petalTexture(pick(['#ff4fa0', '#ff2f8e', '#ff7ab8']));
  const U = heroUnit(c.fx);
  for (let i = 0; i < n; i++) {
    const p = new Sprite(tex);
    p.anchor.set(0.5);
    const s = U * rand(0.018, 0.034);
    p.width = s * 2;
    p.height = s;
    p.position.set(x + rand(-spread, spread), y + rand(-spread, spread));
    p.rotation = rand(0, Math.PI * 2);
    (p as any)._v = { x: rand(-90, 90), y: rand(-60, 120), r: rand(-3, 3) };
    root.addChild(p);
    out.push(p);
  }
  return out;
}

function drift(list: Sprite[], dtMs: number, gravity = 40): void {
  const dt = dtMs / 1000;
  for (const p of list) {
    if (p.destroyed) continue;
    const v = (p as any)._v;
    v.y += gravity * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.rotation += v.r * dt;
    p.scale.y = Math.abs(Math.sin(p.rotation * 1.7)) * 0.9 * Math.sign(p.scale.y || 1) + 0.1 * Math.sign(p.scale.y || 1);
  }
}

/** Caption height that keeps clear of a point on screen (the subject). */
function clearOf(c: EditCtx, world: Pt): number {
  const s = c.fx.toScreen(world);
  return s.y < c.fx.H / 2 ? c.fx.H * 0.72 : c.fx.H * 0.28;
}

// ---------------------------------------------------------------------------
// 1. Red line slash: the attacker turns red, sees the king and cuts straight
//    through it along the line (the "rook goes through the king" edit).
// ---------------------------------------------------------------------------

async function redLineSlash(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const U = heroUnit(fx);
  const tall = isPortrait(fx);
  const mate = c.event === 'mate';
  const kingSq = c.enemyKingSq;
  const hp = fx.center(c.to);
  const kp = kingSq ? fx.center(kingSq) : fx.center(c.targets[0] ?? c.to);
  fx.audio.duck(0.6, 140);
  fx.sfx('heartbeat', { gain: 0.8 });
  void fx.grade('duoRed', 2200, 1, 60, 300);
  void fx.vignetteTo(0.85, 300, 0x2a0000);
  // The attacker and the king both in frame, the line between them centered.
  const shot = frameOn(fx, [hp, kp], 1.35);
  void fx.focus(shot.p, shot.zoom, 360, E.outExpo, { rot: rand(-0.04, 0.04), frac: 1 });
  const eyesOff = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, 0xff2a2a, { intensity: 1.2 }) : () => {};
  const path = kingSq ? lineBetween(c.to, kingSq) : [];
  for (const [i, sq] of path.entries()) {
    void fx.squareFlash(sq, 0xff1a1a, 900, 0.75);
    fx.sfx('tick', { gain: 0.35, rate: 1 + i * 0.12 });
    await fx.wait(65);
  }
  if (kingSq) void fx.squareFlash(kingSq, 0xff1a1a, 1300, 0.9);
  void fx.beam(hp, kp, 0xff2020, 800, 0.14);
  fx.sfx('charge', { gain: 0.6 });
  await fx.wait(320);
  eyesOff();

  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0d0000));
  // Portrait phones: the band and both pieces a size up (the width is the limit there).
  const boost = tall ? 1.4 : 1;
  const bandY = H * (tall ? 0.52 : 0.56);
  const bandH = U * 0.17 * boost;
  const band = new Graphics();
  band.rect(-20, bandY - bandH / 2, W + 40, bandH).fill({ color: 0xc8100e, alpha: 0.9 });
  band.rect(-20, bandY - bandH * 0.52, W + 40, bandH * 0.035).fill({ color: 0xff6a5a, alpha: 0.9 });
  band.rect(-20, bandY + bandH * 0.48, W + 40, bandH * 0.035).fill({ color: 0xff6a5a, alpha: 0.6 });
  const backGlow = glowSprite(0xff1a10, Math.max(W, H) * 1.1, 0.45, 1.4);
  backGlow.position.set(W / 2, bandY);
  root.addChild(backGlow, band);
  // Faint squares on the band, like the board rank seen up close.
  const ranks = new Graphics();
  for (let x = -bandH, i = 0; x < W + bandH; x += bandH, i++) if (i % 2) ranks.rect(x, bandY - bandH / 2, bandH, bandH).fill({ color: 0x000000, alpha: 0.18 });
  root.addChild(ranks);
  const atkH = U * 0.24 * boost;
  const kingH = U * 0.3 * boost;
  // Both inside the frame whatever the screen shape.
  const atkX = Math.max(W * 0.16, atkH * 0.42 + W * 0.03);
  const kingX = Math.min(W * 0.8, W - kingH * 0.46 - W * 0.03);
  const atk = heroSprite(c.heroTex, atkH);
  atk.position.set(atkX, bandY);
  atk.tint = 0xffe9e6;
  const angle = rand(-0.28, 0.28);
  const king = sliceSprite(c.enemyKingTex, kingH, angle);
  king.root.position.set(kingX, bandY - bandH * 0.12);
  const kingGlow = glowSprite(0xff2020, kingH * 1.6, 0.0, 1.6);
  kingGlow.position.copyFrom(king.root.position);
  root.addChild(kingGlow, king.root, atk);
  const eyes = new EyeRig(root, atk, pieceSetOf(fx), c.heroType, 0xff2a2a, atkH * 0.067, { radius: 1.2 });
  const ghosts: Sprite[] = [];
  for (let i = 0; i < 6; i++) {
    const g = heroSprite(c.heroTex, atkH);
    g.tint = 0xff3020;
    g.alpha = 0;
    g.blendMode = 'add';
    ghosts.push(g);
    root.addChild(g);
  }
  const ghostGap = Math.max(W * 0.05, atkH * 0.3);
  const slashLine = new Graphics();
  root.addChild(slashLine);
  await cut(fx, root, async () => {
    // The attacker sees the king.
    await clock.anim(420, (k, raw) => {
      eyes.update(Math.min(1, raw * 3), raw);
      kingGlow.alpha = 0.25 * raw;
      atk.x = atkX - Math.sin(raw * Math.PI) * W * 0.02;
    });
    fx.sfx('whip', { gain: 0.6 });
    // The dash through the king.
    const x0 = atk.x;
    const x1 = W * 1.2;
    let crossed = false;
    await clock.anim(200, (k) => {
      atk.x = x0 + (x1 - x0) * k;
      eyes.update(1, 1 + k);
      ghosts.forEach((g, i) => {
        g.x = atk.x - (i + 1) * ghostGap;
        g.y = atk.y;
        g.alpha = Math.max(0, 0.5 - i * 0.08) * (1 - k * 0.3);
      });
      if (!crossed && atk.x >= king.root.x) {
        crossed = true;
        fx.sfx('slash', { gain: 1 });
        fx.sfx(mate ? 'sub-drop' : 'impact', { gain: 0.8 });
        void fx.impactFrames(2);
        void fx.flash(0xff2020, 0.6, 120);
        fx.shake(0.6);
        sparksAt(c, king.root.x, king.root.y, [0xffffff, 0xff3a2a, 0xffb0a0], 1.2);
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const L = kingH * 1.2;
        slashLine.clear();
        slashLine.moveTo(king.root.x - ca * L, king.root.y - sa * L).lineTo(king.root.x + ca * L, king.root.y + sa * L).stroke({ color: 0xffffff, width: U * 0.008, alpha: 1 });
      }
    }, E.inQuad);
    ghosts.forEach((g) => (g.alpha = 0));
    eyes.update(0, 0);
    // The halves part.
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const gap = mate ? kingH * 0.35 : kingH * 0.06;
    await clock.anim(mate ? 900 : 380, (k, raw) => {
      slashLine.alpha = 1 - raw;
      king.a.position.set(nx * gap * k, ny * gap * k + (mate ? raw * raw * H * 0.25 : 0));
      king.b.position.set(-nx * gap * k, -ny * gap * k + (mate ? raw * raw * H * 0.32 : 0));
      if (mate) {
        king.a.rotation = raw * 0.25;
        king.b.rotation = -raw * 0.35;
        king.root.alpha = 1 - Math.max(0, raw - 0.6) / 0.4;
      }
      kingGlow.alpha = 0.6 * (1 - raw);
    }, E.outCubic);
    if (!mate) {
      // Only a check: the king pulls itself together, shaken.
      await clock.anim(260, (k) => {
        king.a.position.set(nx * gap * (1 - k), ny * gap * (1 - k));
        king.b.position.set(-nx * gap * (1 - k), -ny * gap * (1 - k));
        king.root.x = kingX + Math.sin(k * 40) * 4 * (1 - k);
      });
    }
    const cd = card(c, { chapter: mate ? 'THE END' : 'CHECK', title: mate ? 'CUT DOWN.' : pick(['IT SAW THE KING.', 'STRAIGHT THROUGH.', 'NOWHERE TO HIDE.']), line: `${c.facts.san}` });
    await showStory(c, cd, pick(['slam', 'noir'] as const), tall ? cardPos(fx, 'center', 0.24) : cardPos(fx, 'left', 0.2), { hold: 700, accent: 0xff3a2a });
  }, 'hard');
  eyes.destroy();
  done();
  fx.audio.unduck(400);
  void fx.vignetteTo(0, 300);
}

// ---------------------------------------------------------------------------
// 2. For love: the knight crosses the board for the piece it loves.
// ---------------------------------------------------------------------------

const LOVE_LINES = [
  ['FOR LOVE', 'SACRIFICES ARE MADE'],
  ['NOT HER.', 'NEVER HER.'],
  ['HE CROSSED THE BOARD', 'FOR HER'],
  ['A KNIGHT', 'IN SHINING ARMOR'],
  ['TOUCH HER', 'AND YOU FALL'],
  ['SOME VOWS', 'ARE KEPT IN BLOOD'],
];

async function forLove(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const U = heroUnit(fx);
  // Landscape: a row (hero, foe, loved one). Portrait: a rising diagonal, so
  // all three stay big and none of them hangs off the sides of the phone.
  const lay = isPortrait(fx)
    ? { hero: { x: W * 0.28, y: H * 0.7, h: U * 0.5 }, foe: { x: W * 0.66, y: H * 0.5, h: U * 0.3 }, loved: { x: W * 0.72, y: H * 0.33, h: U * 0.26 }, land: { x: W * 0.5, y: H * 0.6 }, moon: { x: W * 0.78, y: H * 0.16 } }
    : { hero: { x: W * 0.2, y: H * 0.6, h: U * 0.42 }, foe: { x: W * 0.56, y: H * 0.56, h: U * 0.24 }, loved: { x: W * 0.82, y: H * 0.56, h: U * 0.2 }, land: { x: W * 0.66, y: H * 0.6 }, moon: { x: W * 0.8, y: H * 0.15 } };
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x07040d));
  const moon = glowSprite(0xc9a8ff, Math.max(W, H) * 0.9, 0.28, 1.3);
  moon.position.set(lay.moon.x, lay.moon.y);
  root.addChild(moon);
  const loved = heroSprite(c.lovedTex, lay.loved.h);
  loved.position.set(lay.loved.x, lay.loved.y);
  const lovedGlow = glowSprite(0xff7ab8, lay.loved.h * 2.5, 0.35, 1.6);
  lovedGlow.position.copyFrom(loved.position);
  const foeTex = c.victimTex ?? c.enemyKingTex;
  const foe = heroSprite(foeTex, lay.foe.h);
  foe.position.set(lay.foe.x, lay.foe.y);
  // A dark red figure with a hot rim: reads the same for a black or a white foe.
  rimLight(foe, { dir: [-0.8, -0.6], dist: Math.max(3, lay.foe.h * 0.025), rim: [1, 0.32, 0.28], base: [0.6, 0.24, 0.24], strength: 1.7 });
  const foeGlow = glowSprite(0xff1a1a, lay.foe.h * 1.9, 0.38, 1.8);
  foeGlow.position.copyFrom(foe.position);
  const hero = heroSprite(c.heroTex, lay.hero.h);
  hero.position.set(lay.hero.x, lay.hero.y);
  rimLight(hero, { dir: [0.8, -0.6], dist: Math.max(5, lay.hero.h * 0.019), rim: [1, 0.6, 0.9], base: [0.6, 0.55, 0.68], strength: 1.7 });
  root.addChild(lovedGlow, loved, foeGlow, foe, hero);
  const heroEyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xd98bff, lay.hero.h * 0.048);
  const foeEyes = new EyeRig(root, foe, pieceSetOf(fx), c.victimType ?? 'k', 0xff2a2a, lay.foe.h * 0.054);
  const petals = petalsAt(c, root, lay.loved.x, lay.loved.y - lay.loved.h * 0.45, 10, U * 0.2);
  const arcs = new Graphics();
  root.addChild(arcs);
  const [l1, l2] = pick(LOVE_LINES);
  let last = 0;
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.45 });
    const cardP = showStory(c, card(c, { chapter: l1, title: l2 }), 'trailer', cardPos(fx, 'center', 0.18), { hold: 1300, accent: 0xff7ab8 });
    await clock.anim(900, (k, raw) => {
      const t = raw * 0.9;
      heroEyes.update(raw > 0.35 ? 1 : 0, t);
      foeEyes.update(0.8, t);
      lovedGlow.alpha = 0.3 + Math.sin(t * 6) * 0.05;
      drift(petals, clock.lastScaledDt, 30);
      hero.scale.set((lay.hero.h / c.heroTex.height) * (1 + raw * 0.04));
    }, E.linear);
    fx.sfx('whoosh', { gain: 0.7 });
    fx.sfx('zap', { gain: 0.5 });
    const x0 = hero.x;
    const y0 = hero.y;
    const len = Math.hypot(foe.x - x0, foe.y - y0) || 1;
    const dx = (foe.x - x0) / len;
    const dy = (foe.y - y0) / len;
    await clock.anim(260, (k, raw) => {
      hero.x = x0 + (foe.x - x0) * k;
      hero.y = y0 + (foe.y - y0) * k - Math.sin(raw * Math.PI) * U * 0.18;
      heroEyes.update(1.2, 1 + raw);
      if (raw - last > 0.08) {
        last = raw;
        arcs.clear();
        lightningPath(arcs, { x: hero.x - dx * U * 0.22, y: hero.y - dy * U * 0.22 + rand(-30, 30) }, { x: hero.x, y: hero.y }, 0xd98bff, U * 0.004, 0.25, 1);
      }
      drift(petals, clock.lastScaledDt, 30);
    }, E.inQuad);
    arcs.clear();
    fx.sfx('slash', { gain: 0.9 });
    fx.sfx('glass', { gain: 0.7 });
    void fx.flash(0xffffff, 0.75, 120);
    fx.shake(0.55);
    sparksAt(c, foe.x, foe.y, [0xffffff, 0xd98bff, 0xff7ab8], 1.4);
    petals.push(...petalsAt(c, root, foe.x, foe.y, 26, U * 0.05));
    for (const p of petals.slice(-26)) (p as any)._v = { x: rand(-500, 500), y: rand(-500, 200), r: rand(-8, 8) };
    await clock.anim(700, (k, raw) => {
      foe.alpha = 1 - k;
      foe.scale.set((lay.foe.h / foeTex.height) * (1 + k * 0.4));
      foe.rotation = k * 0.6;
      foeGlow.alpha = 0.38 * (1 - k);
      hero.x = foe.x + (lay.land.x - foe.x) * k;
      hero.y = foe.y + (lay.land.y - foe.y) * k;
      lovedGlow.alpha = 0.35 + 0.5 * Math.sin(Math.min(1, raw * 1.5) * Math.PI);
      foeEyes.update(1 - k, raw);
      heroEyes.update(1, 2 + raw);
      drift(petals, clock.lastScaledDt, 260);
    }, E.outCubic);
    fx.sfx('chime', { gain: 0.6 });
    await cardP;
  }, 'flash');
  heroEyes.destroy();
  foeEyes.destroy();
  done();
}

// ---------------------------------------------------------------------------
// 3. Moon silhouette: a black piece against the full moon, clouds drifting,
//    the eyes catch fire.
// ---------------------------------------------------------------------------

async function moonSilhouette(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const { root, done } = cutRoot(fx);
  const sky = new Graphics();
  sky.rect(-50, -50, W + 100, H + 100).fill(0x05070f);
  root.addChild(sky);
  // On a phone the moon fills the width (the height has room to spare).
  const mSize = Math.min(W * 0.86, H * 0.62);
  const heroH = mSize * 0.62;
  const halo = glowSprite(0x9fb4ff, mSize * 2.4, 0.35, 1.2);
  halo.position.set(W / 2, H * 0.44);
  const moon = new Sprite(moonTexture(512));
  moon.anchor.set(0.5);
  moon.width = moon.height = mSize;
  moon.position.set(W / 2, H * 0.44);
  root.addChild(halo, moon);
  const clouds: Sprite[] = [];
  for (let i = 0; i < 6; i++) {
    const cl = new Sprite(cloudTexture(256, i + 1));
    cl.anchor.set(0.5);
    cl.width = Math.max(W, mSize * 1.6) * rand(0.7, 1.3);
    cl.height = cl.width * 0.5;
    cl.position.set(rand(0, W), H * 0.44 + mSize * rand(-0.75, 0.9));
    cl.alpha = rand(0.25, 0.55);
    cl.tint = 0x8f9bb8;
    (cl as any)._v = rand(10, 30) * (chance(0.5) ? 1 : -1);
    clouds.push(cl);
    root.addChild(cl);
  }
  const hero = heroSprite(c.heroTex, heroH);
  hero.position.set(W / 2, H * 0.44 + mSize * 0.03);
  hero.tint = 0x0b0c14;
  rimLight(hero, { dir: [0, -1], dist: Math.max(4, heroH * 0.016), rim: [0.75, 0.82, 1], base: [0.05, 0.06, 0.09], strength: 1.4 });
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, c.eye, heroH * 0.047, { radius: 1.3 });
  const dur = 2000;
  let lit = false;
  let thunder = false;
  await cut(fx, root, async () => {
    fx.sfx('wind', { gain: 0.5 });
    fx.sfx('braam', { gain: 0.5, delay: 300 });
    const cardP = (async () => {
      await clock.wait(700);
      await showStory(c, card(c, { chapter: 'NIGHT FALLS', title: pick(['KNIGHTMARE', 'UNDER THE MOON', 'THE HUNT BEGINS', 'NO MERCY TONIGHT']) }), 'noir', cardPos(fx, 'center', isPortrait(fx) ? 0.79 : 0.86), { hold: 900, accent: c.eye });
    })();
    await clock.anim(dur, (k, raw) => {
      const t = (raw * dur) / 1000;
      hero.scale.set((heroH / c.heroTex.height) * (1 + raw * 0.12));
      moon.scale.set((mSize / 512) * (1 + raw * 0.04));
      for (const cl of clouds) cl.x += ((cl as any)._v * clock.lastScaledDt) / 1000;
      if (raw > 0.4 && !lit) {
        lit = true;
        fx.sfx('sparkle', { gain: 0.6 });
        fx.sfx('sub-drop', { gain: 0.7 });
      }
      eyes.update(raw < 0.4 ? 0 : Math.min(1.15, (raw - 0.4) * 8), t);
      if (raw > 0.7 && !thunder && chance(0.5)) {
        thunder = true;
        fx.sfx('thunder', { gain: 0.7 });
        void fx.flash(0xcfd8ff, 0.45, 160);
      }
    }, E.linear);
    await cardP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------------
// 4. Bloom: a flower opens in the dark, the camera dives into its heart and
//    comes out on the hero.
// ---------------------------------------------------------------------------

async function bloom(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const palettes: [string, string, string, number][] = [
    ['#ff2f8e', '#7a0a3e', '#ffe03a', 0xff4fa0],
    ['#b05cff', '#3a0a6a', '#ffe9a0', 0xc08bff],
    ['#ff5a3a', '#6a120a', '#ffd23a', 0xff7a4a],
    ['#3ad0ff', '#0a3a6a', '#fff3a0', 0x7fe0ff],
  ];
  const [petal, deep, heart, glowCol] = pick(palettes);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x060308));
  const fl = new Sprite(flowerTexture(512, petal, deep, heart));
  fl.anchor.set(0.5);
  fl.position.set(W * 0.5, H * 0.46);
  const fSize = Math.min(W, H) * 0.8;
  const light = glowSprite(glowCol, fSize * 1.6, 0.25, 1.4);
  light.position.copyFrom(fl.position);
  root.addChild(light, fl);
  // The whole hero inside the frame on a narrow phone too.
  const heroH = Math.min(H * 0.46, W * 0.6);
  const hero = heroSprite(c.heroTex, heroH);
  hero.position.set(W / 2, H * 0.5);
  hero.alpha = 0;
  const glow = new GlowFilter({ distance: 12, outerStrength: 2, innerStrength: 0, color: glowCol, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, glowCol, heroH * 0.043);
  const petals: Sprite[] = [];
  await cut(fx, root, async () => {
    fx.sfx('chime', { gain: 0.5 });
    fx.sfx('riser', { gain: 0.4 });
    await clock.anim(850, (k, raw) => {
      const s = (fSize / 512) * (0.15 + 0.85 * E.outBack(Math.min(1, raw * 1.3)));
      fl.scale.set(s);
      fl.rotation = (1 - raw) * -0.8;
      light.alpha = 0.3 * raw;
    }, E.linear);
    // Dive into the heart.
    fx.sfx('whoosh', { gain: 0.7 });
    await clock.anim(360, (k) => {
      fl.scale.set((fSize / 512) * (1 + k * 6));
      fl.alpha = 1 - Math.max(0, k - 0.6) / 0.4;
    }, E.inCubic);
    void fx.flash(0xffffff, 0.8, 140);
    fx.sfx('sub-drop', { gain: 0.8 });
    petals.push(...petalsAt(c, root, W / 2, H / 2, 40, heroH * 0.33));
    for (const p of petals) (p as any)._v = { x: rand(-700, 700), y: rand(-700, 500), r: rand(-6, 6) };
    hero.alpha = 1;
    const cardP = showStory(c, card(c, { title: pick(['IN FULL BLOOM', 'BEAUTIFUL.', 'A FLOWER IN THE STORM', 'ART.']), line: c.facts.san }), 'trailer', cardPos(fx, 'center', 0.84), { hold: 900, accent: glowCol });
    await clock.anim(1300, (k, raw) => {
      hero.scale.set((heroH / c.heroTex.height) * (1.15 - 0.15 * E.outCubic(raw)));
      eyes.update(raw > 0.15 ? 1.1 : 0, raw * 1.3);
      glow.outerStrength = 2 + Math.sin(raw * 20) * 0.4;
      drift(petals, clock.lastScaledDt, 300);
    }, E.linear);
    await cardP;
  }, 'flash');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------------
// 5. Storm aura: the hero stands in a purple thunderstorm of its own making.
// ---------------------------------------------------------------------------

async function stormAura(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const tall = isPortrait(fx);
  const col = pick([0xb05cff, 0xd96bff, 0x5c8bff, 0xff3da6]);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0a0612));
  const heroH = Math.min(H * 0.56, W * 0.66);
  const fog = glowSprite(col, Math.max(W, H) * 1.1, 0.22, 1.2);
  fog.position.set(W / 2, H * 0.62);
  root.addChild(fog);
  const hero = heroSprite(c.heroTex, heroH);
  hero.position.set(W / 2, H * 0.56);
  hero.tint = 0xf2d8f2;
  const glow = new GlowFilter({ distance: 18, outerStrength: 3, innerStrength: 0.4, color: col, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xffffff, heroH * 0.036);
  const arcs = new Graphics();
  arcs.blendMode = 'add';
  root.addChild(arcs);
  const bolts = new Graphics();
  bolts.blendMode = 'add';
  root.addChild(bolts);
  let acc = 0;
  let boltAcc = 0;
  const dur = 2100;
  await cut(fx, root, async () => {
    fx.sfx('thunder', { gain: 0.6 });
    fx.sfx('charge', { gain: 0.6 });
    const cardP = (async () => {
      await clock.wait(600);
      // Clear of the skip button on a phone.
      await showStory(c, card(c, { chapter: 'POWER', title: pick(['UNLEASHED', 'OVERCHARGED', 'STORMBORN', 'AWAKENED']) }), 'neon', cardPos(fx, 'center', tall ? 0.79 : 0.88), { hold: 900, accent: col });
    })();
    await clock.anim(dur, (k, raw) => {
      const t = (raw * dur) / 1000;
      acc += clock.lastScaledDt;
      boltAcc += clock.lastScaledDt;
      if (acc > 55) {
        acc = 0;
        arcs.clear();
        const rx = heroH * 0.42 * (1 + raw * 0.08);
        for (let i = 0; i < 4; i++) arcAround(arcs, hero.x, hero.y, rx, rx * 1.15, i % 2 ? 0xffffff : col, Math.max(2, heroH * 0.007));
        if (fx.on.particles) fx.sp.emit({ shape: 'ember', x: hero.x, y: hero.y + heroH * 0.36, count: 4, spread: 60, speed: [40, 160], angle: -Math.PI / 2, cone: 1, life: [600, 1100], size: [0.3, 0.6], colors: [col, 0xffffff], gravity: -120, wobble: 40 });
      }
      if (boltAcc > 520) {
        boltAcc = 0;
        bolts.clear();
        lightningPath(bolts, { x: rand(W * 0.1, W * 0.9), y: -10 }, { x: hero.x + rand(-40, 40), y: hero.y - heroH * 0.45 }, 0xffffff, Math.max(2, heroH * 0.009), 0.22, 2);
        void fx.flash(col, 0.25, 90);
        fx.sfx('zap', { gain: 0.45 });
        fx.shake(0.25);
      } else bolts.alpha = Math.max(0, 1 - boltAcc / 180);
      eyes.update(raw > 0.2 ? 1.2 : 0, t);
      glow.outerStrength = 3 + Math.sin(t * 25) * 0.8;
      hero.scale.set((heroH / c.heroTex.height) * (1 + raw * 0.06));
      fog.alpha = 0.2 + Math.sin(t * 3) * 0.04;
    }, E.linear);
    await cardP;
  }, 'glitch');
  eyes.destroy();
  done();
}

// ---------------------------------------------------------------------------
// 6. Orbit: the board tilts into 3D and the camera circles the move.
// ---------------------------------------------------------------------------

async function orbit(c: EditCtx): Promise<void> {
  const { fx } = c;
  const p = fx.center(c.to);
  // Not the darkest grades, and not at full strength: the grade also tints the
  // caption, and at 0.95 'night' left a blue queen and a blue title on a blue board.
  const grade = pick(['tealkeep', 'redkeep', 'duoViolet', 'mono', 'duoCyan', 'goldkeep'] as const);
  const dir = chance(0.5) ? 1 : -1;
  fx.sfx('riser', { gain: 0.35 });
  void fx.grade(grade, 2300, 0.75, 120, 400);
  void fx.letterbox(true, 300);
  const stopEyes = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, c.eye, { intensity: 1.1 }) : () => {};
  const stopAura = c.hero && !c.hero.destroyed ? fx.aura(c.hero, c.accent, 2.5) : () => {};
  void fx.godrays(p, 2000, 0.45, rand(-40, 40));
  // The tilt pivots on what the camera shows (screen space), not on raw board coordinates.
  await fx.tiltIn({ rx: rand(0.75, 0.95), rz: -0.55 * dir, zoom: 1.45, focus: fx.toScreen(p) }, 520, E.inOutCubic);
  fx.sfx('whoosh', { gain: 0.5 });
  const pulses = (async () => {
    for (let i = 0; i < 3; i++) {
      await fx.wait(420);
      void fx.ring(p, c.accent, 2.4, 420, 0.08);
      fx.sfx('kick', { gain: 0.5 });
      void fx.bump(0.03, 200);
    }
  })();
  // The caption rides the orbit and is gone before the board settles (it used
  // to start at the end and hang over the HUD after the shot). A stroked
  // title over the dark space the tilt opens above the board: a light title
  // on the light squares did not read.
  const capP = (async () => {
    if (!c.card && !chance(0.6)) return;
    await fx.wait(300);
    await fx.caption(c.card?.title ?? pick(['ROUND AND ROUND', 'SEE IT ALL', 'FROM EVERY ANGLE', 'THE WHOLE BOARD']), 'trailer', { color: C.bone, accent: c.accent, hold: 700, y: fx.H * 0.17, size: 0.9 });
  })();
  await clock.tween(fx.tiltPose, { rz: fx.tiltPose.rz + 1.1 * dir * (0.55 + 0.45 * fx.I) }, 1500, E.inOutSine);
  await pulses;
  await capP;
  stopEyes();
  stopAura();
  await fx.tiltOut(500);
  void fx.letterbox(false, 300);
}

// ---------------------------------------------------------------------------
// 7. Halftone: the board turns into red print dots, the hero grows huge on
//    its square wearing a flower.
// ---------------------------------------------------------------------------

async function halftoneBloom(c: EditCtx): Promise<void> {
  const { fx } = c;
  const v = c.hero;
  const p = fx.center(c.to);
  fx.sfx('impact', { gain: 0.7 });
  void fx.halftone(1900);
  void fx.grade(pick(['duoRed', 'blood', 'redkeep'] as const), 1900, 1);
  // Close in hard and fast: the hero is the whole frame of this edit.
  void fx.focus(p, isPortrait(fx) ? 1.75 : 1.55, 320, E.outExpo, { rot: rand(-0.08, 0.08), frac: 1 });
  void fx.squareFlash(c.to, 0xff3050, 1600, 0.6);
  if (!v || v.destroyed) {
    await fx.wait(1200);
    return;
  }
  const z0 = v.zIndex;
  const s0 = v.scale.x;
  const r0 = v.rotation;
  const grow = 2.1;
  const fl = fx.sq * 0.5;
  const flower = new Sprite(flowerTexture(256, '#ff2f8e', '#5a0a3e', '#ffd23a'));
  flower.anchor.set(0.5);
  flower.position.set(fx.sq * 0.2, -fx.sq * 0.26);
  flower.scale.set(0);
  v.addChild(flower);
  const restore = () => {
    if (!flower.destroyed) flower.destroy();
    if (v.destroyed) return;
    v.scale.set(s0);
    v.rotation = r0;
    v.zIndex = z0;
  };
  const untrack = fx.track(restore);
  const stop = fx.eyeGlow(v, 0xff3da6, { intensity: 1 });
  v.zIndex = 60;
  await clock.anim(380, (k) => {
    if (v.destroyed) return;
    v.scale.set(s0 * (1 + k * (grow - 1)));
    v.rotation = r0 - k * 0.08;
  }, E.outBack);
  fx.sfx('sparkle', { gain: 0.6 });
  await clock.anim(320, (k) => {
    if (!flower.destroyed) flower.scale.set((fl / 256) * k);
  }, E.outBack);
  // The caption takes the half of the screen the hero is not in.
  void fx.caption(c.card?.title ?? pick(['QUEEN OF HEARTS', 'PRETTY. DEADLY.', 'BEAUTIFUL', 'SHE CHOSE VIOLENCE']), pick(['pop', 'stamp', 'impact'] as const), { color: C.bone, accent: 0xff3da6, hold: 520, size: 0.9, y: clearOf(c, p) });
  await fx.wait(700);
  stop();
  await clock.anim(320, (k) => {
    if (v.destroyed) return;
    v.scale.set(s0 * (grow - k * (grow - 1)));
    v.rotation = r0 - 0.08 * (1 - k);
    if (!flower.destroyed) flower.alpha = 1 - k;
  }, E.inOutCubic);
  untrack();
  restore();
}

// ---------------------------------------------------------------------------
// 8. Execution: the frame freezes, a blade cuts it diagonally, the halves
//    slide apart over a red void.
// ---------------------------------------------------------------------------

async function execution(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const U = heroUnit(fx);
  const wp = fx.center(c.to);
  // Freeze a frame centered on the capture: the camera may still be on the
  // start of the move (a piece from the bottom rank taking on the top one).
  await fx.focus(wp, isPortrait(fx) ? 1.8 : 1.6, 200, E.outCubic, { frac: 1 });
  fx.stage.camera.apply(fx.stage.world, fx.stage.layout, 0);
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x140000));
  const p = fx.toScreen(wp);
  const under = glowSprite(0xff1010, Math.max(W, H) * 1.2, 0.5, 1.3);
  under.position.set(p.x, p.y);
  root.addChild(under);
  const angle = rand(-0.9, -0.5) * (chance(0.5) ? 1 : -1);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const R = Math.max(W, H) * 2;
  // The captured piece rises from the square as a red ghost and is cut with the frame.
  const gh = U * 0.34;
  // On the top rank there is no room above the square: the ghost stays whole below the bar.
  const gTop = fx.letterboxBar() + gh * 0.55;
  const gy0 = Math.max(p.y, gTop);
  const gy1 = Math.max(p.y - gh * 0.28, gTop);
  const halves = [1, -1].map((side) => {
    const holder = new Container();
    const content = new Container();
    content.addChild(new Sprite(shot.texture));
    let ghost: Sprite | null = null;
    if (c.victimTex) {
      ghost = heroSprite(c.victimTex, gh);
      ghost.position.set(p.x, gy0);
      ghost.alpha = 0;
      ghost.filters = [new GlowFilter({ distance: 10, outerStrength: 2.6, innerStrength: 0, color: 0xff2a1a, quality: 0.2 })];
      content.addChild(ghost);
    }
    const m = new Graphics();
    const nx = -sa * side;
    const ny = ca * side;
    m.poly([p.x - ca * R, p.y - sa * R, p.x + ca * R, p.y + sa * R, p.x + ca * R + nx * R, p.y + sa * R + ny * R, p.x - ca * R + nx * R, p.y - sa * R + ny * R]).fill(0xffffff);
    holder.addChild(content, m);
    content.mask = m;
    root.addChild(holder);
    return { holder, side, ghost };
  });
  const line = new Graphics();
  root.addChild(line);
  fx.audio.duck(1, 80);
  fx.hitStop(120);
  await cut(fx, root, async () => {
    // The ghost rises while the blade flashes across.
    void clock.anim(520, (k) => {
      for (const h of halves) {
        if (!h.ghost || h.ghost.destroyed) continue;
        h.ghost.alpha = 0.92 * Math.min(1, k * 2);
        h.ghost.y = gy0 + (gy1 - gy0) * k;
      }
    }, E.outCubic);
    await fx.wait(160);
    fx.sfx('shing', { gain: 0.8 });
    await clock.anim(120, (k) => {
      line.clear();
      line.moveTo(p.x - ca * R * k, p.y - sa * R * k).lineTo(p.x + ca * R * k, p.y + sa * R * k).stroke({ color: 0xffffff, width: Math.max(2, U * 0.004), alpha: 1 });
    }, E.outQuad);
    await fx.wait(260);
    fx.sfx('slash', { gain: 1 });
    fx.sfx('sub-drop', { gain: 0.8 });
    fx.audio.unduck(300);
    fx.shake(0.5);
    void fx.flash(0xff3020, 0.35, 120);
    sparksAt(c, p.x, p.y, [0xffffff, 0xff3a2a, 0xffb0a0], 1);
    const word = c.card?.title ?? pick(['EXECUTED.', 'SLICED.', 'CLEAN CUT.', 'GONE.', 'DELETED.']);
    const capP = fx.caption(word, pick(['slam', 'impact', 'stamp'] as const), { color: C.bone, accent: 0xff3b2f, hold: 600, y: p.y < H / 2 ? H * 0.74 : H * 0.26 });
    await clock.anim(700, (k, raw) => {
      for (const h of halves) {
        h.holder.position.set(-sa * h.side * U * 0.07 * k, ca * h.side * U * 0.07 * k);
        h.holder.rotation = h.side * 0.035 * k;
      }
      line.alpha = 1 - raw;
    }, E.outCubic);
    await capP;
  }, 'hard');
  done();
  destroyGrab(shot);
}

// ---------------------------------------------------------------------------
// 9. Silhouette duel: two black figures on a red void, two hits, the king
//    falls in halves, cut to black. (Mate finale.)
// ---------------------------------------------------------------------------

async function silhouetteDuel(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const U = heroUnit(fx);
  const tall = isPortrait(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0xb30d0d));
  const groundY = H * (tall ? 0.64 : 0.74);
  const sun = glowSprite(0xff7a50, Math.max(W, H) * 1.1, 0.7, 1.2);
  sun.position.set(W / 2, groundY - H * 0.26);
  root.addChild(sun);
  const ground = new Graphics();
  ground.rect(-50, groundY, W + 100, H).fill(0x120000);
  root.addChild(ground);
  // Both figures stand on the ground line, apart, whatever the screen shape.
  const aH = U * 0.32 * (tall ? 1.1 : 1);
  const kH = U * 0.34 * (tall ? 1.1 : 1);
  const ax = W * (tall ? 0.28 : 0.34);
  const kx = W * (tall ? 0.72 : 0.68);
  const ay = groundY - aH * 0.44;
  const ky = groundY - kH * 0.45;
  const atk = heroSprite(c.heroTex, aH);
  atk.tint = 0x0a0000;
  atk.position.set(-W * 0.2, ay);
  const ang = rand(-0.5, 0.5);
  const king = sliceSprite(c.enemyKingTex, kH, ang);
  king.root.position.set(W * 1.2, ky);
  for (const half of [king.a, king.b]) for (const ch of half.children) if (ch instanceof Sprite) ch.tint = 0x0a0000;
  const slash = new Graphics();
  root.addChild(atk, king.root, slash);
  const black = fullRect(fx, 0x000000);
  black.alpha = 0;
  root.addChild(black);
  // They lunge until they clash in the gap between them.
  const gap = Math.max(0, kx - ax - aH * 0.35 - kH * 0.45);
  const lungeA = gap * 0.6 + U * 0.02;
  const lungeK = gap * 0.4 + U * 0.02;
  await cut(fx, root, async () => {
    fx.sfx('wind', { gain: 0.5 });
    await clock.anim(700, (k) => {
      atk.x = -W * 0.2 + (ax + W * 0.2) * k;
      king.root.x = W * 1.2 - (W * 1.2 - kx) * k;
    }, E.outCubic);
    for (let hit = 0; hit < 2; hit++) {
      await clock.anim(180, (k) => {
        atk.x = ax + Math.sin(k * Math.PI) * lungeA;
        king.root.x = kx - Math.sin(k * Math.PI) * lungeK;
      }, E.inOutQuad);
      fx.sfx(hit === 0 ? 'impact' : 'slash', { gain: 0.9 });
      void fx.impactFrames(1, 0xffffff);
      void fx.flash(0xffffff, 0.9, 60);
      fx.shake(0.5);
      sparksAt(c, (ax + aH * 0.35 + kx - kH * 0.45) / 2, groundY - kH * 0.5, [0xffffff, 0xffd0c0], 0.8);
      if (hit === 1) {
        // The second blow is the cut: a white line across the king.
        const L = kH * 0.85;
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        slash.clear();
        slash.moveTo(kx - cs * L, ky - sn * L).lineTo(kx + cs * L, ky + sn * L).stroke({ color: 0xffffff, width: Math.max(2, U * 0.008), alpha: 1 });
      }
      await fx.wait(320);
    }
    fx.sfx('sub-drop', { gain: 0.9 });
    await clock.anim(900, (k, raw) => {
      king.a.position.set(-k * kH * 0.08, raw * raw * U * 0.12);
      king.b.position.set(k * kH * 0.1, raw * raw * U * 0.2);
      king.a.rotation = -raw * 0.3;
      king.b.rotation = raw * 0.5;
      slash.alpha = 1 - Math.min(1, raw * 2.5);
    }, E.inQuad);
    await clock.anim(260, (k) => (black.alpha = k), E.linear);
    fx.sfx('tick', { gain: 0.4 });
    await fx.caption(c.card?.title ?? 'CHECKMATE.', 'whisper', { color: C.bone, accent: 0xff3b2f, hold: 700, size: tall ? 1.7 : 1.2 });
  }, 'hard');
  done();
}

// ---------------------------------------------------------------------------
// 10. Calm to storm: the world drains of color except the moment, pulses on
//     the beat, sways, then snaps back.
// ---------------------------------------------------------------------------

async function calmStorm(c: EditCtx): Promise<void> {
  const { fx } = c;
  const p = fx.center(c.to);
  const keep = c.event === 'brilliant' || c.event === 'great' ? 'tealkeep' : c.event === 'sacrifice' || c.event === 'check' ? 'redkeep' : pick(['goldkeep', 'tealkeep', 'redkeep'] as const);
  void fx.flash(0xffffff, 0.9, 50);
  fx.sfx('sub-drop', { gain: 0.8 });
  void fx.grade(keep, 2600, 1, 30, 300);
  void fx.vignetteTo(0.7, 200);
  // The hero stays lit and the rest falls quiet, so the drained (white) board
  // cannot swallow a white piece or the caption.
  void fx.spotlightOn(p, 0.72, 2.2, 200);
  void fx.tiltIn({ rx: 0.42, rz: rand(-0.2, 0.2), zoom: 1.25, focus: fx.toScreen(p) }, 300, E.outCubic);
  const stopEyes = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, c.eye, { intensity: 1.15 }) : () => {};
  const stopAura = c.hero && !c.hero.destroyed ? fx.aura(c.hero, c.accent, 3) : () => {};
  const bpm = pick([100, 108, 116]);
  const beat = 60000 / bpm;
  for (let i = 0; i < 4; i++) {
    void fx.bloom(0.45, beat * 0.7);
    void fx.ring(p, c.accent, 2.6, beat * 0.9, 0.07);
    void fx.dutch(i % 2 ? 0.04 : -0.04, beat * 0.9, E.inOutSine);
    fx.sfx(i === 3 ? 'impact' : 'kick', { gain: i === 3 ? 0.8 : 0.55 });
    if (i === 1) void fx.caption(c.card?.title ?? pick(['STAY CALM.', 'THE STORM', 'EYES OPEN', 'FOCUS.']), 'whisper', { color: C.bone, accent: c.accent, hold: beat * 1.6, y: fx.H * 0.8, size: isPortrait(fx) ? 1.7 : 1.15 });
    await fx.wait(beat);
  }
  stopEyes();
  stopAura();
  void fx.flash(0xffffff, 0.7, 60);
  void fx.vignetteTo(0, 200);
  void fx.spotlightOff(220);
  void fx.dutch(0, 200);
  await fx.tiltOut(260);
}

// ---------------------------------------------------------------------------
// 11. No escape: every square around the mated king gets a red X, in rhythm,
//     with a laser from the piece that guards it.
// ---------------------------------------------------------------------------

async function noEscape(c: EditCtx): Promise<void> {
  const { fx } = c;
  const kingSq = c.enemyKingSq;
  if (!kingSq) return;
  const kp = fx.center(kingSq);
  const loser = c.mover === 'w' ? 'b' : 'w';
  let chess: Chess | null = null;
  let probe: Chess | null = null;
  try {
    chess = new Chess(c.facts.fenAfter);
    // Without the king, line pieces see through its square: the square behind it is covered too.
    probe = new Chess(c.facts.fenAfter);
    probe.remove(kingSq as any);
  } catch {
    chess = null;
    probe = null;
  }
  void fx.grade('redkeep', 2600, 0.9);
  const ring = kingRing(kingSq);
  // The whole box around the king and the piece that closed it, in one frame.
  const near = Math.max(Math.abs(c.to.charCodeAt(0) - kingSq.charCodeAt(0)), Math.abs(c.to.charCodeAt(1) - kingSq.charCodeAt(1))) <= 3;
  const shot = frameOn(fx, [kp, ...(near ? [fx.center(c.to)] : []), ...ring.map((s) => fx.center(s))], 1.7, 0.55);
  void fx.focus(shot.p, shot.zoom, 360, E.outExpo, { frac: 1 });
  fx.sfx('heartbeat', { gain: 0.8 });
  const marks = new Container();
  fx.stage.overFx.addChild(marks);
  const untrack = fx.track(() => !marks.destroyed && marks.destroy({ children: true }));
  const sq = fx.sq;
  await fx.wait(140);
  for (const s of ring) {
    if (marks.destroyed) break;
    const p = fx.center(s);
    const own = chess?.get(s as any);
    const blocked = !!own && own.color === loser;
    const g = new Graphics();
    if (blocked) {
      // Its own piece walls the king in: a box around it, the piece stays visible
      // (orange-red, so it keeps its color under the red-keep grade).
      g.roundRect(-sq * 0.44, -sq * 0.44, sq * 0.88, sq * 0.88, sq * 0.08).stroke({ color: 0xff6a20, width: sq * 0.07, alpha: 1 });
    } else {
      const a = sq * 0.27;
      g.moveTo(-a, -a).lineTo(a, a).moveTo(a, -a).lineTo(-a, a).stroke({ color: 0xff2a2a, width: sq * 0.1, cap: 'round', alpha: 0.95 });
    }
    g.position.set(p.x, p.y);
    g.scale.set(1.7);
    marks.addChild(g);
    void clock.anim(140, (k) => {
      if (!g.destroyed) g.scale.set(1.7 - 0.7 * k);
    }, E.outCubic);
    let guards: string[] = [];
    try {
      guards = !blocked && probe ? probe.attackers(s as any, c.mover) : [];
    } catch {
      guards = [];
    }
    if (guards[0]) void fx.beam(fx.center(guards[0]), p, 0xff3020, 600, 0.08);
    void fx.squareFlash(s, blocked ? 0xff6a20 : 0xff2020, 700, 0.5);
    fx.sfx('stamp', { gain: 0.6, rate: 0.9 + Math.random() * 0.3 });
    void fx.bump(0.02, 120);
    await fx.wait(150);
  }
  const kv = c.enemyKingView && !c.enemyKingView.destroyed ? c.enemyKingView : c.board.pieces.get(kingSq);
  if (kv && !kv.destroyed) void fx.pieceFlash(kv, 0xff2020, 600);
  void fx.ring(kp, 0xff2020, 3, 600, 0.12);
  fx.sfx('braam', { gain: 0.7 });
  await fx.caption(c.card?.title ?? pick(['NO ESCAPE.', 'NOWHERE TO RUN.', 'BOXED IN.', 'THE CAGE CLOSES.']), pick(['stamp', 'slam', 'impact'] as const), { color: C.bone, accent: 0xff3b2f, hold: 700, y: clearOf(c, kp) });
  await clock.anim(240, (k) => {
    if (!marks.destroyed) marks.alpha = 1 - k;
  });
  untrack();
  if (!marks.destroyed) marks.destroy({ children: true });
}

// ---------------------------------------------------------------------------
// 12. The forge: the pawn glows white-hot, three hammer blows, it rises as
//     its new self.
// ---------------------------------------------------------------------------

async function forge(c: EditCtx): Promise<void> {
  const { fx } = c;
  const v = c.hero && !c.hero.destroyed ? c.hero : null;
  const p = fx.center(c.to);
  void fx.focus(p, isPortrait(fx) ? 1.8 : 1.6, 340, E.outExpo, { frac: 1 });
  void fx.grade('warm', 2400, 0.9);
  void fx.vignetteTo(0.6, 300, 0x1a0800);
  // The square becomes a forge: a hot glow under the piece.
  const heat = glowSprite(0xff7a1a, fx.sq * 2.6, 0, 1.5);
  heat.position.set(p.x, p.y);
  fx.stage.underFx.addChild(heat);
  const z0 = v?.zIndex ?? 10;
  const s0 = v?.scale.x ?? 1;
  const restore = () => {
    if (!heat.destroyed) heat.destroy();
    if (!v || v.destroyed) return;
    v.zIndex = z0;
    v.scale.set(s0);
    v.sprite.tint = 0xffffff;
  };
  const untrack = fx.track(restore);
  if (v) v.zIndex = 60;
  const stopEyes = v ? fx.eyeGlow(v, 0xff8a2a, { intensity: 1.2 }) : () => {};
  fx.sfx('fire', { gain: 0.5 });
  const hot = [0xffc48a, 0xff9a4a, 0xffe6c0];
  for (let i = 0; i < 3; i++) {
    await fx.wait(240);
    fx.sfx('anvil', { gain: 0.8, rate: 1 + i * 0.08 });
    void fx.flash(0xffb060, 0.3 + i * 0.12, 90);
    fx.shake(0.25 + i * 0.12);
    fx.burst(p, 'sparks', [0xffd27a, 0xff8a2a, 0xffffff], 0.9 + i * 0.3);
    void fx.bump(0.04, 160);
    if (!v || v.destroyed) continue;
    void fx.pieceFlash(v, 0xff9a3a, 260);
    v.sprite.tint = hot[i];
    // Each blow squashes it and it comes back bigger, hotter.
    const from = s0 * (1 + i * 0.22);
    const to = s0 * (1.22 + i * 0.22);
    const h0 = 0.3 + i * 0.25;
    void clock.anim(220, (k, raw) => {
      if (v.destroyed) return;
      const s = from + (to - from) * k;
      const q = Math.sin(raw * Math.PI);
      v.scale.set(s * (1 + 0.12 * q), s * (1 - 0.16 * q));
      if (!heat.destroyed) heat.alpha = h0 + 0.25 * k;
    }, E.outCubic);
  }
  await fx.wait(220);
  const promo = (c.facts.promotion ?? 'q') as PieceType;
  if (v && !v.destroyed && v.type !== promo) c.board.promote(v, promo);
  if (v && !v.destroyed) v.sprite.tint = 0xffffff;
  fx.sfx('choir', { gain: 0.6 });
  void fx.pillar(p, 0xffe7a0, 1300, 1.3);
  fx.burst(p, 'stars', [0xfff2b0, 0xf5b83d], 1.4);
  void fx.ring(p, 0xf5b83d, 3.2, 700, 0.1);
  const capP = fx.caption(c.card?.title ?? pick(['FORGED IN FIRE', 'ASCENSION', 'REBORN', 'A NEW CROWN']), pick(['trailer', 'slam', 'stack'] as const), { color: C.bone, accent: C.gold, hold: 650, y: clearOf(c, p) });
  // It stands tall as its new self, then settles on its square.
  await fx.wait(420);
  const big = v && !v.destroyed ? v.scale.x : s0;
  await clock.anim(320, (k) => {
    if (v && !v.destroyed) v.scale.set(big + (s0 - big) * k);
    if (!heat.destroyed) heat.alpha = Math.max(0, heat.alpha - 0.06);
  }, E.inOutCubic);
  if (v && !v.destroyed) void fx.land(v, 0.3, 260);
  await capP;
  stopEyes();
  void fx.vignetteTo(0, 300);
  untrack();
  restore();
}

// ---------------------------------------------------------------------------
// 13. Fortress: castling raises stone walls behind the king and the rook.
// ---------------------------------------------------------------------------

async function fortress(c: EditCtx): Promise<void> {
  const { fx } = c;
  const kingSq = c.to;
  const rookSq = c.facts.isCastle === 'k' ? (c.mover === 'w' ? 'f1' : 'f8') : c.mover === 'w' ? 'd1' : 'd8';
  const kp = fx.center(kingSq);
  const rp = fx.center(rookSq);
  const sq = fx.sq;
  const mid = { x: (kp.x + rp.x) / 2, y: kp.y };
  // Straight onto the castled pair (they sit on the edge rank).
  void fx.focus(mid, isPortrait(fx) ? 1.9 : 1.7, 340, E.outExpo, { frac: 1 });
  void fx.grade(pick(['cold', 'sepia', 'noir'] as const), 2300, 0.8);
  void fx.vignetteTo(0.5, 300);
  // A curtain wall with a tower at each end rises BEHIND the pair: it is drawn
  // under the pieces, so the king and the rook stand in front of it.
  const left = Math.min(kp.x, rp.x) - sq * 0.8;
  const right = Math.max(kp.x, rp.x) + sq * 0.8;
  const base = kp.y + sq * 0.46;
  // On the far edge rank (the side castling at the top of the screen) the
  // camera stops about 0.45 squares past the board: the towers and the crest
  // shrink to end below that line instead of under the bar or off screen.
  const topLimit = fx.stage.layout.boardY - sq * 0.4;
  const fit = clamp((base - topLimit) / (sq * 1.86), 0.6, 1);
  const wallH = sq * 0.95 * fit;
  const towerW = sq * 0.46;
  const towerH = sq * 1.4 * fit;
  const brickH = sq * 0.16;
  const brickW = sq * 0.32;
  const line = Math.max(1, sq * 0.015);
  const mortar = 0x2a241f;
  const stone = new Graphics();
  const bricks = (x0: number, x1: number, top: number) => {
    for (let r = 0, y = base; y > top + 0.5; r++, y -= brickH) {
      const h = Math.min(brickH, y - top);
      const off = r % 2 ? brickW / 2 : 0;
      for (let x = x0 - off; x < x1; x += brickW) {
        const a = Math.max(x0, x);
        const b = Math.min(x1, x + brickW);
        if (b - a > 1) stone.rect(a, y - h, b - a, h).fill({ color: r % 2 ? 0x6b6157 : 0x7a6f63 }).stroke({ color: mortar, width: line });
      }
    }
  };
  const merlons = (x0: number, x1: number, top: number) => {
    const w = sq * 0.16;
    for (let x = x0; x + w <= x1 + 0.5; x += sq * 0.3) stone.rect(x, top - brickH * 0.9, w, brickH * 0.9).fill(0x7a6f63).stroke({ color: mortar, width: line });
  };
  bricks(left + towerW * 0.5, right - towerW * 0.5, base - wallH);
  merlons(left + towerW * 0.6, right - towerW * 0.6, base - wallH);
  for (const tx of [left, right - towerW]) {
    bricks(tx, tx + towerW, base - towerH);
    merlons(tx, tx + towerW, base - towerH);
    stone.rect(tx + towerW * 0.42, base - towerH * 0.8, towerW * 0.16, sq * 0.26).fill(0x14100d);
  }
  stone.pivot.set(0, base);
  stone.position.set(0, base);
  stone.scale.y = 0;
  fx.stage.underFx.addChild(stone);
  // The crest above the wall, over the king.
  const sh = new Graphics();
  const s = sq * 0.34 * fit;
  sh.moveTo(0, -s).lineTo(s * 0.8, -s * 0.7).lineTo(s * 0.7, s * 0.2).quadraticCurveTo(0, s * 1.05, -s * 0.7, s * 0.2).lineTo(-s * 0.8, -s * 0.7).closePath();
  sh.fill({ color: 0x1d3a5f, alpha: 0.95 }).stroke({ color: 0xf5e0a0, width: sq * 0.05, alpha: 1 });
  sh.moveTo(-s * 0.42, s * 0.12).lineTo(0, -s * 0.32).lineTo(s * 0.42, s * 0.12).stroke({ color: 0xf5c84a, width: sq * 0.06, cap: 'round', join: 'round' });
  sh.position.set(kp.x, base - towerH - sq * 0.12 * fit);
  sh.scale.set(0);
  fx.stage.overFx.addChild(sh);
  const untrack = fx.track(() => {
    if (!stone.destroyed) stone.destroy();
    if (!sh.destroyed) sh.destroy();
  });
  fx.sfx('metal', { gain: 0.6 });
  fx.sfx('stomp', { gain: 0.8 });
  await clock.anim(380, (k) => {
    if (!stone.destroyed) stone.scale.y = k;
  }, E.outBack);
  fx.burst({ x: mid.x, y: base }, 'dust', [0xb8a68a], 1.2);
  fx.shake(0.3);
  fx.sfx('shing', { gain: 0.6 });
  const kv = c.hero && !c.hero.destroyed ? c.hero : c.board.pieces.get(kingSq);
  if (kv && !kv.destroyed) void fx.pieceFlash(kv, 0xf5e0a0, 420);
  void fx.ring(kp, 0xf5e0a0, 1.6, 500, 0.08);
  await clock.anim(280, (k) => {
    if (!sh.destroyed) sh.scale.set(k);
  }, E.outBack);
  void fx.caption(c.card?.title ?? pick(['FORTIFIED', 'THE WALLS RISE', 'SAFE. FOR NOW.', 'CASTLE LOCKED']), pick(['stamp', 'trailer', 'slam'] as const), { color: C.bone, accent: 0x9fe6ff, hold: 600, size: 0.9, y: clearOf(c, kp) });
  await fx.wait(900);
  await clock.anim(360, (k) => {
    if (!stone.destroyed) stone.alpha = 1 - k;
    if (!sh.destroyed) sh.alpha = 1 - k;
  });
  void fx.vignetteTo(0, 260);
  untrack();
  if (!stone.destroyed) stone.destroy();
  if (!sh.destroyed) sh.destroy();
}

// ---------------------------------------------------------------------------
// 14. Black hole: the captured queen is swallowed by a collapsing star.
// ---------------------------------------------------------------------------

async function blackHole(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const U = heroUnit(fx);
  const tall = isPortrait(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x02020a));
  const stars = new Graphics();
  for (let i = 0; i < 160; i++) stars.circle(rand(0, W), rand(0, H), rand(0.5, 1.6)).fill({ color: 0xdfe8ff, alpha: rand(0.3, 1) });
  root.addChild(stars);
  const cx = W / 2;
  const cy = H * (tall ? 0.46 : 0.48);
  const R = Math.min(W * 0.17, H * 0.16);
  // The disk keeps one tilt; its matter streams around it (the ellipses no longer spin in the screen plane).
  const tilt = -0.22;
  const disk = new Container();
  disk.position.set(cx, cy);
  const accretion = new Graphics();
  for (let i = 0; i < 5; i++) accretion.ellipse(0, 0, R * (1.6 + i * 0.22), R * (0.42 + i * 0.06)).stroke({ color: i % 2 ? 0xffa24a : 0xff5a1a, width: R * 0.08, alpha: 0.75 - i * 0.12 });
  accretion.rotation = tilt;
  const swirl = new Graphics();
  swirl.rotation = tilt;
  swirl.blendMode = 'add';
  const hot = glowSprite(0xff8a3a, R * 5, 0.45, 1.6);
  const hole = new Graphics().circle(0, 0, R).fill(0x000000);
  const rimG = new Graphics().circle(0, 0, R * 1.04).stroke({ color: 0xffd9a0, width: R * 0.05, alpha: 0.9 });
  disk.addChild(hot, accretion, swirl, hole, rimG);
  disk.scale.set(0);
  root.addChild(disk);
  let spin = 0;
  const drawSwirl = () => {
    spin += clock.lastScaledDt / 1000;
    swirl.clear();
    for (let i = 0; i < 5; i++) {
      const rx = R * (1.6 + i * 0.22);
      const ry = R * (0.42 + i * 0.06);
      for (let j = 0; j < 3; j++) {
        const a = spin * (3.2 - i * 0.4) + (j * Math.PI * 2) / 3 + i * 0.9;
        swirl.circle(Math.cos(a) * rx, Math.sin(a) * ry, R * 0.05).fill({ color: 0xffe2b0, alpha: 0.85 });
      }
    }
  };
  const victimTex = c.victimTex ?? c.enemyKingTex;
  const vH = U * (tall ? 0.24 : 0.2);
  const victim = heroSprite(victimTex, vH);
  // A black piece vanishes against space: the disk's light outlines it.
  victim.filters = [new GlowFilter({ distance: 12, outerStrength: 2.4, innerStrength: 0, color: 0xffb070, quality: 0.2 })];
  const vx0 = cx + W * (tall ? 0.2 : 0.28);
  const vy0 = cy - H * 0.2;
  victim.position.set(vx0, vy0);
  const back = glowSprite(0xffc890, vH * 1.7, 0.35, 1.6);
  back.position.copyFrom(victim.position);
  root.addChild(back, victim);
  // Its start in the disk's own (tilted, flattened) polar coordinates, so the spiral follows the disk.
  const dx0 = vx0 - cx;
  const dy0 = vy0 - cy;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const ux = dx0 * ct + dy0 * st;
  const uy = (-dx0 * st + dy0 * ct) / 0.55;
  const a0 = Math.atan2(uy, ux);
  const d0 = Math.hypot(ux, uy);
  await cut(fx, root, async () => {
    fx.sfx('implode', { gain: 0.8 });
    await clock.anim(500, (k) => {
      disk.scale.set(k);
      drawSwirl();
    }, E.outBack);
    fx.sfx('riser', { gain: 0.5 });
    const capP = fx.caption(c.card?.title ?? pick(['EVENT HORIZON', 'SWALLOWED WHOLE', 'GRAVITY WINS', 'THE QUEEN FALLS IN']), 'whisper', { color: C.bone, accent: 0xff8a3a, hold: 900, y: H * (tall ? 0.8 : 0.86), size: tall ? 1.7 : 1.2 });
    await clock.anim(1400, (k, raw) => {
      const a = a0 + raw * Math.PI * 3.2;
      const d = d0 * (1 - k);
      const ex = Math.cos(a) * d;
      const ey = Math.sin(a) * d * 0.55;
      victim.position.set(cx + ex * ct - ey * st, cy + ex * st + ey * ct);
      victim.scale.set((vH / victimTex.height) * (1 - k * 0.95));
      victim.rotation = raw * 9;
      victim.tint = raw > 0.5 ? 0xff9a5a : 0xffffff;
      back.position.copyFrom(victim.position);
      back.width = back.height = vH * 1.7 * (1 - k * 0.9);
      back.alpha = 0.35 * (1 - k);
      drawSwirl();
      disk.scale.set(1 + Math.sin(raw * 30) * 0.02);
    }, E.inCubic);
    victim.visible = false;
    back.visible = false;
    fx.sfx('sub-drop', { gain: 1 });
    void fx.flash(0xffffff, 0.95, 220);
    fx.shake(0.7);
    await clock.anim(380, (k) => {
      disk.scale.set(1 - k);
      hot.alpha = 0.45 + k;
      drawSwirl();
    }, E.inBack);
    await capP;
  }, 'glitch');
  done();
}

// ---------------------------------------------------------------------------

export const SIGNATURES_A: Signature[] = [
  {
    id: 'redLineSlash',
    events: { check: 5, discovered: 4, mate: 4, skewer: 3, royalFork: 2, sacrifice: 1 },
    pieces: LINE_PIECES,
    when: (c) => !!c.enemyKingSq && lineBetween(c.to, c.enemyKingSq).length + 1 >= 2 && (c.to[0] === c.enemyKingSq[0] || c.to[1] === c.enemyKingSq[1] || Math.abs(c.to.charCodeAt(0) - c.enemyKingSq.charCodeAt(0)) === Math.abs(c.to.charCodeAt(1) - c.enemyKingSq.charCodeAt(1))),
    run: redLineSlash,
  },
  { id: 'forLove', events: { fork: 4, royalFork: 4, sacrifice: 4, bigCapture: 3, queenCapture: 3, check: 2, brilliant: 2 }, pieces: ['n', 'b', 'r', 'p'], run: forLove },
  { id: 'moonSilhouette', events: { fork: 3, royalFork: 3, check: 3, mate: 2, sacrifice: 2, bigCapture: 2, brilliant: 2, great: 2 }, run: moonSilhouette },
  { id: 'bloom', events: { brilliant: 4, great: 3, promotion: 3, comeback: 3, sacrifice: 2, castle: 1 }, run: bloom },
  { id: 'stormAura', events: { fork: 3, royalFork: 3, check: 2, sacrifice: 3, brilliant: 3, comeback: 2, queenCapture: 2 }, run: stormAura },
  { id: 'orbit', events: { check: 2, fork: 2, bigCapture: 2, sacrifice: 2, brilliant: 2, great: 2, pin: 2, skewer: 2, discovered: 2, queenCapture: 2, comeback: 2 }, run: orbit },
  { id: 'halftoneBloom', events: { check: 2, fork: 3, royalFork: 2, bigCapture: 2, queenCapture: 2, great: 1 }, pieces: ['q', 'n', 'b'], run: halftoneBloom },
  { id: 'execution', events: { queenCapture: 4, bigCapture: 3, mate: 2, blunder: 2, sacrifice: 1 }, run: execution },
  { id: 'silhouetteDuel', events: { mate: 5 }, run: silhouetteDuel },
  { id: 'calmStorm', events: { brilliant: 4, sacrifice: 3, great: 2, check: 1, comeback: 2 }, run: calmStorm },
  { id: 'noEscape', events: { mate: 4 }, run: noEscape },
  { id: 'forge', events: { promotion: 6 }, when: (c) => !!c.facts.promotion, run: forge },
  { id: 'fortress', events: { castle: 6 }, pieces: ['k'], run: fortress },
  { id: 'blackHole', events: { queenCapture: 4, bigCapture: 1 }, when: (c) => !!c.victimTex, run: blackHole },
];

void jitter;
