/**
 * Signature set pieces, part one. Each one is a complete edit moment built
 * after the reference chess edits: a red rook seeing the king and slicing
 * straight through it, a knight crossing the board for the queen it loves, a
 * silhouette against the full moon, a flower that blooms into the hero, a
 * 3D camera circling the board, and so on.
 */
import { Chess } from 'chess.js';
import { Container, Graphics, Sprite } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { PieceType } from '../../analysis/types.ts';
import type { Pt } from '../kit.ts';
import { clock, E, chance, pick, rand } from '../tween.ts';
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
  flowerTexture,
  fullRect,
  glowSprite,
  grabWorld,
  heroSprite,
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
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function card(c: EditCtx, fallback: { chapter?: string; title: string; line?: string }) {
  return c.card ?? fallback;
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
  for (let i = 0; i < n; i++) {
    const p = new Sprite(tex);
    p.anchor.set(0.5);
    const s = c.fx.H * rand(0.018, 0.034);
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

// ---------------------------------------------------------------------------
// 1. Red line slash: the attacker turns red, sees the king and cuts straight
//    through it along the line (the "rook goes through the king" edit).
// ---------------------------------------------------------------------------

async function redLineSlash(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const mate = c.event === 'mate';
  const kingSq = c.enemyKingSq;
  const hp = fx.center(c.to);
  const kp = kingSq ? fx.center(kingSq) : fx.center(c.targets[0] ?? c.to);
  fx.audio.duck(0.6, 140);
  fx.sfx('heartbeat', { gain: 0.8 });
  void fx.grade('duoRed', 2200, 1, 60, 300);
  void fx.vignetteTo(0.85, 300, 0x2a0000);
  void fx.focus(mid(hp, kp), 1.22, 520, E.inOutCubic, { rot: rand(-0.05, 0.05) });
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
  const bandY = H * 0.56;
  const band = new Graphics();
  band.rect(-20, bandY - H * 0.085, W + 40, H * 0.17).fill({ color: 0xc8100e, alpha: 0.9 });
  band.rect(-20, bandY - H * 0.088, W + 40, H * 0.006).fill({ color: 0xff6a5a, alpha: 0.9 });
  band.rect(-20, bandY + H * 0.082, W + 40, H * 0.006).fill({ color: 0xff6a5a, alpha: 0.6 });
  root.addChild(glowSprite(0xff1a10, H * 1.6, 0.45, 1.4), band);
  // Faint squares on the band, like the board rank seen up close.
  const ranks = new Graphics();
  const sqW = H * 0.17;
  for (let x = -sqW, i = 0; x < W + sqW; x += sqW, i++) if (i % 2) ranks.rect(x, bandY - H * 0.085, sqW, H * 0.17).fill({ color: 0x000000, alpha: 0.18 });
  root.addChild(ranks);
  const atk = heroSprite(c.heroTex, H * 0.24);
  atk.position.set(W * 0.16, bandY);
  atk.tint = 0xffe9e6;
  const kingH = H * 0.3;
  const angle = rand(-0.28, 0.28);
  const king = sliceSprite(c.enemyKingTex, kingH, angle);
  king.root.position.set(W * 0.8, bandY - H * 0.02);
  const kingGlow = glowSprite(0xff2020, kingH * 1.6, 0.0, 1.6);
  kingGlow.position.copyFrom(king.root.position);
  root.addChild(kingGlow, king.root, atk);
  const eyes = new EyeRig(root, atk, pieceSetOf(fx), c.heroType, 0xff2a2a, H * 0.016, { radius: 1.2 });
  const ghosts: Sprite[] = [];
  for (let i = 0; i < 6; i++) {
    const g = heroSprite(c.heroTex, H * 0.24);
    g.tint = 0xff3020;
    g.alpha = 0;
    g.blendMode = 'add';
    ghosts.push(g);
    root.addChild(g);
  }
  const slashLine = new Graphics();
  root.addChild(slashLine);
  await cut(fx, root, async () => {
    // The attacker sees the king.
    await clock.anim(420, (k, raw) => {
      eyes.update(Math.min(1, raw * 3), raw);
      kingGlow.alpha = 0.25 * raw;
      atk.x = W * 0.16 - Math.sin(raw * Math.PI) * W * 0.02;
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
        g.x = atk.x - (i + 1) * W * 0.05;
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
        slashLine.moveTo(king.root.x - ca * L, king.root.y - sa * L).lineTo(king.root.x + ca * L, king.root.y + sa * L).stroke({ color: 0xffffff, width: H * 0.008, alpha: 1 });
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
        king.root.x = W * 0.8 + Math.sin(k * 40) * 4 * (1 - k);
      });
    }
    const cd = card(c, { chapter: mate ? 'THE END' : 'CHECK', title: mate ? 'CUT DOWN.' : pick(['IT SAW THE KING.', 'STRAIGHT THROUGH.', 'NOWHERE TO HIDE.']), line: `${c.facts.san}` });
    await fx.storyCard(cd, pick(['slam', 'noir'] as const), { ...cardPos(fx, 'left', 0.2), hold: 700, sfx: false, accent: 0xff3a2a });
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
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x07040d));
  const moon = glowSprite(0xc9a8ff, H * 1.2, 0.28, 1.3);
  moon.position.set(W * 0.8, H * 0.15);
  root.addChild(moon);
  const loved = heroSprite(c.lovedTex, H * 0.2);
  loved.position.set(W * 0.82, H * 0.56);
  const lovedGlow = glowSprite(0xff7ab8, H * 0.5, 0.35, 1.6);
  lovedGlow.position.copyFrom(loved.position);
  const foeTex = c.victimTex ?? c.enemyKingTex;
  const foe = heroSprite(foeTex, H * 0.24);
  foe.position.set(W * 0.56, H * 0.56);
  foe.tint = 0xff8080;
  const foeGlow = glowSprite(0xff1a1a, H * 0.45, 0.3, 1.8);
  foeGlow.position.copyFrom(foe.position);
  const hero = heroSprite(c.heroTex, H * 0.42);
  hero.position.set(W * 0.2, H * 0.6);
  const rim = rimLightFilter();
  const u = uniforms(rim);
  u.uDir = new Float32Array([0.8, -0.6]);
  u.uDist = Math.max(5, H * 0.008);
  u.uRim = new Float32Array([1, 0.6, 0.9]);
  u.uRimStrength = 1.7;
  u.uBase = new Float32Array([0.6, 0.55, 0.68]);
  hero.filters = [rim];
  root.addChild(lovedGlow, loved, foeGlow, foe, hero);
  const heroEyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xd98bff, H * 0.02);
  const foeEyes = new EyeRig(root, foe, pieceSetOf(fx), c.victimType ?? 'k', 0xff2a2a, H * 0.013);
  const petals = petalsAt(c, root, W * 0.82, H * 0.45, 10, H * 0.2);
  const arcs = new Graphics();
  root.addChild(arcs);
  const [l1, l2] = pick(LOVE_LINES);
  let last = 0;
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.45 });
    const cardP = fx.storyCard(card(c, { chapter: l1, title: l2 }), 'trailer', { ...cardPos(fx, 'center', 0.18), hold: 1300, sfx: false, accent: 0xff7ab8 });
    await clock.anim(900, (k, raw) => {
      const t = raw * 0.9;
      heroEyes.update(raw > 0.35 ? 1 : 0, t);
      foeEyes.update(0.8, t);
      lovedGlow.alpha = 0.3 + Math.sin(t * 6) * 0.05;
      drift(petals, clock.lastScaledDt, 30);
      hero.scale.set((H * 0.42) / c.heroTex.height * (1 + raw * 0.04));
    }, E.linear);
    fx.sfx('whoosh', { gain: 0.7 });
    fx.sfx('zap', { gain: 0.5 });
    const x0 = hero.x;
    const y0 = hero.y;
    await clock.anim(260, (k, raw) => {
      hero.x = x0 + (foe.x - x0) * k;
      hero.y = y0 - Math.sin(raw * Math.PI) * H * 0.18;
      heroEyes.update(1.2, 1 + raw);
      if (raw - last > 0.08) {
        last = raw;
        arcs.clear();
        lightningPath(arcs, { x: hero.x - W * 0.12, y: hero.y + rand(-30, 30) }, { x: hero.x, y: hero.y }, 0xd98bff, H * 0.004, 0.25, 1);
      }
      drift(petals, clock.lastScaledDt, 30);
    }, E.inQuad);
    arcs.clear();
    fx.sfx('slash', { gain: 0.9 });
    fx.sfx('glass', { gain: 0.7 });
    void fx.flash(0xffffff, 0.75, 120);
    fx.shake(0.55);
    sparksAt(c, foe.x, foe.y, [0xffffff, 0xd98bff, 0xff7ab8], 1.4);
    petals.push(...petalsAt(c, root, foe.x, foe.y, 26, H * 0.05));
    for (const p of petals.slice(-26)) (p as any)._v = { x: rand(-500, 500), y: rand(-500, 200), r: rand(-8, 8) };
    await clock.anim(700, (k, raw) => {
      foe.alpha = 1 - k;
      foe.scale.set((H * 0.24) / foeTex.height * (1 + k * 0.4));
      foe.rotation = k * 0.6;
      foeGlow.alpha = 0.3 * (1 - k);
      hero.x = foe.x + (W * 0.66 - foe.x) * k;
      hero.y = y0 - (1 - k) * H * 0.02;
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
  const halo = glowSprite(0x9fb4ff, Math.min(W, H) * 1.5, 0.35, 1.2);
  halo.position.set(W / 2, H * 0.44);
  const moon = new Sprite(moonTexture(512));
  moon.anchor.set(0.5);
  const mSize = Math.min(W, H) * 0.62;
  moon.width = moon.height = mSize;
  moon.position.set(W / 2, H * 0.44);
  root.addChild(halo, moon);
  const clouds: Sprite[] = [];
  for (let i = 0; i < 6; i++) {
    const cl = new Sprite(cloudTexture(256, i + 1));
    cl.anchor.set(0.5);
    cl.width = W * rand(0.7, 1.3);
    cl.height = cl.width * 0.5;
    cl.position.set(rand(0, W), H * rand(0.2, 0.75));
    cl.alpha = rand(0.25, 0.55);
    cl.tint = 0x8f9bb8;
    (cl as any)._v = rand(10, 30) * (chance(0.5) ? 1 : -1);
    clouds.push(cl);
    root.addChild(cl);
  }
  const hero = heroSprite(c.heroTex, mSize * 0.62);
  hero.position.set(W / 2, H * 0.46);
  hero.tint = 0x0b0c14;
  const rim = rimLightFilter();
  const u = uniforms(rim);
  u.uDir = new Float32Array([0, -1]);
  u.uDist = Math.max(4, H * 0.006);
  u.uRim = new Float32Array([0.75, 0.82, 1]);
  u.uRimStrength = 1.4;
  u.uBase = new Float32Array([0.05, 0.06, 0.09]);
  hero.filters = [rim];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, c.eye, H * 0.018, { radius: 1.3 });
  const dur = 2000;
  let lit = false;
  let thunder = false;
  await cut(fx, root, async () => {
    fx.sfx('wind', { gain: 0.5 });
    fx.sfx('braam', { gain: 0.5, delay: 300 });
    const cardP = (async () => {
      await clock.wait(700);
      await fx.storyCard(card(c, { chapter: 'NIGHT FALLS', title: pick(['KNIGHTMARE', 'UNDER THE MOON', 'THE HUNT BEGINS', 'NO MERCY TONIGHT']) }), 'noir', { ...cardPos(fx, 'center', 0.86), hold: 900, sfx: false, accent: c.eye });
    })();
    await clock.anim(dur, (k, raw) => {
      const t = (raw * dur) / 1000;
      const s = (mSize * 0.62) / c.heroTex.height * (1 + raw * 0.12);
      hero.scale.set(s);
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
  const hero = heroSprite(c.heroTex, H * 0.46);
  hero.position.set(W / 2, H * 0.5);
  hero.alpha = 0;
  const glow = new GlowFilter({ distance: 12, outerStrength: 2, innerStrength: 0, color: glowCol, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, glowCol, H * 0.02);
  const petals: Sprite[] = [];
  await cut(fx, root, async () => {
    fx.sfx('chime', { gain: 0.5 });
    fx.sfx('riser', { gain: 0.4 });
    await clock.anim(1000, (k, raw) => {
      const s = (fSize / 512) * (0.15 + 0.85 * E.outBack(Math.min(1, raw * 1.3)));
      fl.scale.set(s);
      fl.rotation = (1 - raw) * -0.8;
      light.alpha = 0.3 * raw;
    }, E.linear);
    // Dive into the heart.
    fx.sfx('whoosh', { gain: 0.7 });
    await clock.anim(380, (k) => {
      fl.scale.set((fSize / 512) * (1 + k * 6));
      fl.alpha = 1 - Math.max(0, k - 0.6) / 0.4;
    }, E.inCubic);
    void fx.flash(0xffffff, 0.8, 140);
    fx.sfx('sub-drop', { gain: 0.8 });
    petals.push(...petalsAt(c, root, W / 2, H / 2, 40, H * 0.15));
    for (const p of petals) (p as any)._v = { x: rand(-700, 700), y: rand(-700, 500), r: rand(-6, 6) };
    hero.alpha = 1;
    const cardP = fx.storyCard(card(c, { title: pick(['IN FULL BLOOM', 'BEAUTIFUL.', 'A FLOWER IN THE STORM', 'ART.']), line: c.facts.san }), 'trailer', { ...cardPos(fx, 'center', 0.84), hold: 900, sfx: false, accent: glowCol });
    await clock.anim(1300, (k, raw) => {
      hero.scale.set((H * 0.46) / c.heroTex.height * (1.15 - 0.15 * E.outCubic(raw)));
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
  const col = pick([0xb05cff, 0xd96bff, 0x5c8bff, 0xff3da6]);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0a0612));
  const fog = glowSprite(col, H * 1.4, 0.22, 1.2);
  fog.position.set(W / 2, H * 0.62);
  root.addChild(fog);
  const hero = heroSprite(c.heroTex, H * 0.56);
  hero.position.set(W / 2, H * 0.56);
  hero.tint = 0xf2d8f2;
  const glow = new GlowFilter({ distance: 18, outerStrength: 3, innerStrength: 0.4, color: col, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xffffff, H * 0.02);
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
      await fx.storyCard(card(c, { chapter: 'POWER', title: pick(['UNLEASHED', 'OVERCHARGED', 'STORMBORN', 'AWAKENED']) }), 'neon', { ...cardPos(fx, 'center', 0.88), hold: 900, sfx: false, accent: col });
    })();
    await clock.anim(dur, (k, raw) => {
      const t = (raw * dur) / 1000;
      acc += clock.lastScaledDt;
      boltAcc += clock.lastScaledDt;
      if (acc > 55) {
        acc = 0;
        arcs.clear();
        const rx = (H * 0.56 * 0.42) * (1 + raw * 0.08);
        for (let i = 0; i < 4; i++) arcAround(arcs, hero.x, hero.y, rx, rx * 1.15, i % 2 ? 0xffffff : col, H * 0.004);
        if (fx.on.particles) fx.sp.emit({ shape: 'ember', x: hero.x, y: hero.y + H * 0.2, count: 4, spread: 60, speed: [40, 160], angle: -Math.PI / 2, cone: 1, life: [600, 1100], size: [0.3, 0.6], colors: [col, 0xffffff], gravity: -120, wobble: 40 });
      }
      if (boltAcc > 520) {
        boltAcc = 0;
        bolts.clear();
        lightningPath(bolts, { x: rand(W * 0.1, W * 0.9), y: -10 }, { x: hero.x + rand(-40, 40), y: hero.y - H * 0.25 }, 0xffffff, H * 0.005, 0.22, 2);
        void fx.flash(col, 0.25, 90);
        fx.sfx('zap', { gain: 0.45 });
        fx.shake(0.25);
      } else bolts.alpha = Math.max(0, 1 - boltAcc / 180);
      eyes.update(raw > 0.2 ? 1.2 : 0, t);
      glow.outerStrength = 3 + Math.sin(t * 25) * 0.8;
      hero.scale.set((H * 0.56) / c.heroTex.height * (1 + raw * 0.06));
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
  const grade = pick(['tealkeep', 'redkeep', 'duoViolet', 'night', 'mono', 'duoCyan', 'goldkeep'] as const);
  const dir = chance(0.5) ? 1 : -1;
  fx.sfx('riser', { gain: 0.35 });
  void fx.grade(grade, 2300, 0.95, 120, 400);
  void fx.letterbox(true, 300);
  const stopEyes = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, c.eye, { intensity: 1.1 }) : () => {};
  const stopAura = c.hero && !c.hero.destroyed ? fx.aura(c.hero, c.accent, 2.5) : () => {};
  void fx.godrays(p, 2000, 0.45, rand(-40, 40));
  await fx.tiltIn({ rx: rand(0.75, 0.95), rz: -0.55 * dir, zoom: 1.45, focus: p }, 520, E.inOutCubic);
  fx.sfx('whoosh', { gain: 0.5 });
  const pulses = (async () => {
    for (let i = 0; i < 3; i++) {
      await fx.wait(420);
      void fx.ring(p, c.accent, 2.4, 420, 0.08);
      fx.sfx('kick', { gain: 0.5 });
      void fx.bump(0.03, 200);
    }
  })();
  await clock.tween(fx.tiltPose, { rz: fx.tiltPose.rz + 1.1 * dir * (0.55 + 0.45 * fx.I) }, 1500, E.inOutSine);
  await pulses;
  if (c.card || chance(0.6)) void fx.caption(c.card?.title ?? pick(['ROUND AND ROUND', 'SEE IT ALL', 'FROM EVERY ANGLE', 'THE WHOLE BOARD']), 'whisper', { color: C.bone, accent: c.accent, hold: 600 });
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
  void fx.focus(p, 1.35, 400, E.outExpo, { rot: rand(-0.08, 0.08) });
  void fx.squareFlash(c.to, 0xff3050, 1600, 0.6);
  if (!v || v.destroyed) {
    await fx.wait(1200);
    return;
  }
  const flower = new Sprite(flowerTexture(256, '#ff2f8e', '#5a0a3e', '#ffd23a'));
  flower.anchor.set(0.5);
  flower.width = flower.height = fx.sq * 0.42;
  flower.position.set(fx.sq * 0.18, -fx.sq * 0.1);
  flower.scale.set(0);
  v.addChild(flower);
  const stop = fx.eyeGlow(v, 0xff3da6, { intensity: 1 });
  v.zIndex = 60;
  await clock.anim(380, (k) => {
    v.scale.set(1 + k * 0.75);
    v.rotation = -k * 0.08;
  }, E.outBack);
  fx.sfx('sparkle', { gain: 0.6 });
  await clock.anim(320, (k) => flower.scale.set(((fx.sq * 0.42) / 256) * k), E.outBack);
  void fx.caption(c.card?.title ?? pick(['QUEEN OF HEARTS', 'PRETTY. DEADLY.', 'BEAUTIFUL', 'SHE CHOSE VIOLENCE']), pick(['pop', 'stamp', 'impact'] as const), { color: C.bone, accent: 0xff3da6, hold: 520, size: 0.9 });
  await fx.wait(700);
  stop();
  await clock.anim(320, (k) => {
    if (v.destroyed) return;
    v.scale.set(1.75 - k * 0.75);
    v.rotation = -0.08 * (1 - k);
    flower.alpha = 1 - k;
  }, E.inOutCubic);
  if (!flower.destroyed) flower.destroy();
  if (!v.destroyed) v.zIndex = 10;
}

// ---------------------------------------------------------------------------
// 8. Execution: the frame freezes, a blade cuts it diagonally, the halves
//    slide apart over a red void.
// ---------------------------------------------------------------------------

async function execution(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x140000));
  const under = glowSprite(0xff1010, H * 1.4, 0.5, 1.3);
  under.position.set(W / 2, H / 2);
  root.addChild(under);
  const p = fx.toScreen(fx.center(c.to));
  const angle = rand(-0.9, -0.5) * (chance(0.5) ? 1 : -1);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const R = Math.max(W, H) * 2;
  const halves = [1, -1].map((side) => {
    const holder = new Container();
    const s = new Sprite(shot.texture);
    const m = new Graphics();
    const nx = -sa * side;
    const ny = ca * side;
    m.poly([p.x - ca * R, p.y - sa * R, p.x + ca * R, p.y + sa * R, p.x + ca * R + nx * R, p.y + sa * R + ny * R, p.x - ca * R + nx * R, p.y - sa * R + ny * R]).fill(0xffffff);
    holder.addChild(s, m);
    s.mask = m;
    root.addChild(holder);
    return { holder, side };
  });
  const line = new Graphics();
  root.addChild(line);
  fx.audio.duck(1, 80);
  fx.hitStop(120);
  await cut(fx, root, async () => {
    await fx.wait(160);
    fx.sfx('shing', { gain: 0.8 });
    await clock.anim(120, (k) => {
      line.clear();
      line.moveTo(p.x - ca * R * k, p.y - sa * R * k).lineTo(p.x + ca * R * k, p.y + sa * R * k).stroke({ color: 0xffffff, width: Math.max(2, H * 0.004), alpha: 1 });
    }, E.outQuad);
    await fx.wait(260);
    fx.sfx('slash', { gain: 1 });
    fx.sfx('sub-drop', { gain: 0.8 });
    fx.audio.unduck(300);
    fx.shake(0.5);
    const word = c.card?.title ?? pick(['EXECUTED.', 'SLICED.', 'CLEAN CUT.', 'GONE.', 'DELETED.']);
    const capP = fx.caption(word, pick(['slam', 'impact', 'stamp'] as const), { color: C.bone, accent: 0xff3b2f, hold: 600 });
    await clock.anim(700, (k, raw) => {
      for (const h of halves) {
        h.holder.position.set(-sa * h.side * H * 0.07 * k, ca * h.side * H * 0.07 * k);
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
  const { root, done } = cutRoot(fx);
  const bg = fullRect(fx, 0xb30d0d);
  root.addChild(bg);
  const sun = glowSprite(0xff7a50, H * 1.1, 0.7, 1.2);
  sun.position.set(W / 2, H * 0.48);
  root.addChild(sun);
  const ground = new Graphics();
  ground.rect(-50, H * 0.74, W + 100, H * 0.4).fill(0x120000);
  root.addChild(ground);
  const atk = heroSprite(c.heroTex, H * 0.32);
  atk.tint = 0x0a0000;
  atk.position.set(-W * 0.2, H * 0.6);
  const kH = H * 0.34;
  const king = sliceSprite(c.enemyKingTex, kH, rand(-0.5, 0.5));
  king.root.position.set(W * 1.2, H * 0.59);
  for (const half of [king.a, king.b]) for (const ch of half.children) if (ch instanceof Sprite) ch.tint = 0x0a0000;
  root.addChild(atk, king.root);
  const black = fullRect(fx, 0x000000);
  black.alpha = 0;
  root.addChild(black);
  await cut(fx, root, async () => {
    fx.sfx('wind', { gain: 0.5 });
    await clock.anim(1000, (k) => {
      atk.x = -W * 0.2 + (W * 0.34 + W * 0.2) * k;
      king.root.x = W * 1.2 - (W * 1.2 - W * 0.68) * k;
    }, E.outCubic);
    for (let hit = 0; hit < 2; hit++) {
      await clock.anim(180, (k) => {
        atk.x = W * 0.34 + Math.sin(k * Math.PI) * W * 0.12;
        king.root.x = W * 0.68 - Math.sin(k * Math.PI) * W * 0.08;
      }, E.inOutQuad);
      fx.sfx(hit === 0 ? 'impact' : 'slash', { gain: 0.9 });
      void fx.impactFrames(1, 0xffffff);
      void fx.flash(0xffffff, 0.9, 60);
      fx.shake(0.5);
      sparksAt(c, W * 0.52, H * 0.55, [0xffffff, 0xffd0c0], 0.8);
      await fx.wait(320);
    }
    fx.sfx('sub-drop', { gain: 0.9 });
    await clock.anim(900, (k, raw) => {
      king.a.position.set(-k * kH * 0.08, raw * raw * H * 0.12);
      king.b.position.set(k * kH * 0.1, raw * raw * H * 0.2);
      king.a.rotation = -raw * 0.3;
      king.b.rotation = raw * 0.5;
    }, E.inQuad);
    await clock.anim(260, (k) => (black.alpha = k), E.linear);
    fx.sfx('tick', { gain: 0.4 });
    await fx.caption(c.card?.title ?? 'CHECKMATE.', 'whisper', { color: C.bone, accent: 0xff3b2f, hold: 700 });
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
  void fx.tiltIn({ rx: 0.42, rz: rand(-0.2, 0.2), zoom: 1.25, focus: p }, 300, E.outCubic);
  const stopEyes = c.hero && !c.hero.destroyed ? fx.eyeGlow(c.hero, c.eye, { intensity: 1.15 }) : () => {};
  const stopAura = c.hero && !c.hero.destroyed ? fx.aura(c.hero, c.accent, 3) : () => {};
  const bpm = pick([100, 108, 116]);
  const beat = 60000 / bpm;
  for (let i = 0; i < 4; i++) {
    void fx.bloom(1.25, beat * 0.7);
    void fx.ring(p, c.accent, 2.6, beat * 0.9, 0.07);
    void fx.dutch(i % 2 ? 0.04 : -0.04, beat * 0.9, E.inOutSine);
    fx.sfx(i === 3 ? 'impact' : 'kick', { gain: i === 3 ? 0.8 : 0.55 });
    if (i === 1) void fx.caption(c.card?.title ?? pick(['STAY CALM.', 'THE STORM', 'EYES OPEN', 'FOCUS.']), 'whisper', { color: C.bone, accent: c.accent, hold: beat * 1.6 });
    await fx.wait(beat);
  }
  stopEyes();
  stopAura();
  void fx.flash(0xffffff, 0.7, 60);
  void fx.vignetteTo(0, 200);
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
  try {
    chess = new Chess(c.facts.fenAfter);
  } catch {
    chess = null;
  }
  void fx.grade('redkeep', 2600, 0.9);
  void fx.focus(kp, 1.45, 420, E.outExpo);
  fx.sfx('heartbeat', { gain: 0.8 });
  const marks = new Graphics();
  fx.stage.overFx.addChild(marks);
  const untrack = fx.track(() => !marks.destroyed && marks.destroy());
  const sq = fx.sq;
  const ring = kingRing(kingSq);
  for (const s of ring) {
    const p = fx.center(s);
    const own = chess?.get(s as any);
    const blocked = !!own && own.color === loser;
    marks.moveTo(p.x - sq * 0.28, p.y - sq * 0.28).lineTo(p.x + sq * 0.28, p.y + sq * 0.28).moveTo(p.x + sq * 0.28, p.y - sq * 0.28).lineTo(p.x - sq * 0.28, p.y + sq * 0.28);
    marks.stroke({ color: blocked ? 0xffb020 : 0xff2a2a, width: sq * 0.09, cap: 'round', alpha: 0.95 });
    let guards: string[] = [];
    try {
      guards = !blocked && chess ? (chess as any).attackers(s, c.mover) ?? [] : [];
    } catch {
      guards = [];
    }
    if (guards[0]) void fx.beam(fx.center(guards[0]), p, 0xff3020, 600, 0.06);
    void fx.squareFlash(s, blocked ? 0xffb020 : 0xff2020, 700, 0.5);
    fx.sfx('stamp', { gain: 0.6, rate: 0.9 + Math.random() * 0.3 });
    void fx.bump(0.02, 120);
    await fx.wait(150);
  }
  void fx.pieceFlash(c.enemyKingView && !c.enemyKingView.destroyed ? c.enemyKingView : (c.hero as any), 0xff2020, 600);
  void fx.ring(kp, 0xff2020, 3, 600, 0.12);
  fx.sfx('braam', { gain: 0.7 });
  await fx.caption(c.card?.title ?? pick(['NO ESCAPE.', 'NOWHERE TO RUN.', 'BOXED IN.', 'THE CAGE CLOSES.']), pick(['stamp', 'slam', 'impact'] as const), { color: C.bone, accent: 0xff3b2f, hold: 700 });
  await clock.anim(240, (k) => (marks.alpha = 1 - k));
  untrack();
  if (!marks.destroyed) marks.destroy();
}

// ---------------------------------------------------------------------------
// 12. The forge: the pawn glows white-hot, three hammer blows, it rises as
//     its new self.
// ---------------------------------------------------------------------------

async function forge(c: EditCtx): Promise<void> {
  const { fx } = c;
  const v = c.hero;
  const p = fx.center(c.to);
  void fx.focus(p, 1.5, 420, E.outExpo);
  void fx.grade('warm', 2400, 0.9);
  void fx.vignetteTo(0.6, 300, 0x1a0800);
  const stopEyes = v && !v.destroyed ? fx.eyeGlow(v, 0xff8a2a, { intensity: 1.2 }) : () => {};
  fx.sfx('fire', { gain: 0.5 });
  for (let i = 0; i < 3; i++) {
    await fx.wait(260);
    fx.sfx('anvil', { gain: 0.8, rate: 1 + i * 0.08 });
    void fx.flash(0xffb060, 0.3 + i * 0.12, 90);
    fx.shake(0.25 + i * 0.12);
    fx.burst(p, 'sparks', [0xffd27a, 0xff8a2a, 0xffffff], 0.9 + i * 0.3);
    if (v && !v.destroyed) void fx.pieceFlash(v, 0xff9a3a, 260);
    void fx.bump(0.04, 160);
  }
  const promo = (c.facts.promotion ?? 'q') as PieceType;
  if (v && !v.destroyed && v.type !== promo) c.board.promote(v, promo);
  fx.sfx('choir', { gain: 0.6 });
  void fx.pillar(p, 0xffe7a0, 1300, 1.3);
  fx.burst(p, 'stars', [0xfff2b0, 0xf5b83d], 1.4);
  void fx.ring(p, 0xf5b83d, 3.2, 700, 0.1);
  if (v && !v.destroyed) void fx.land(v, 0.3, 260);
  await fx.caption(c.card?.title ?? pick(['FORGED IN FIRE', 'ASCENSION', 'REBORN', 'A NEW CROWN']), pick(['trailer', 'slam', 'stack'] as const), { color: C.bone, accent: C.gold, hold: 650 });
  stopEyes();
  void fx.vignetteTo(0, 300);
}

// ---------------------------------------------------------------------------
// 13. Fortress: castling raises stone walls around the king.
// ---------------------------------------------------------------------------

async function fortress(c: EditCtx): Promise<void> {
  const { fx } = c;
  const kingSq = c.to;
  const rookSq = c.facts.isCastle === 'k' ? (c.mover === 'w' ? 'f1' : 'f8') : c.mover === 'w' ? 'd1' : 'd8';
  const kp = fx.center(kingSq);
  const rp = fx.center(rookSq);
  const cx = (kp.x + rp.x) / 2;
  const sq = fx.sq;
  void fx.focus({ x: cx, y: kp.y }, 1.3, 420, E.outExpo);
  void fx.grade(pick(['cold', 'sepia', 'noir'] as const), 2000, 0.8);
  const wall = new Graphics();
  const left = Math.min(kp.x, rp.x) - sq * 0.62;
  const right = Math.max(kp.x, rp.x) + sq * 0.62;
  const base = kp.y + sq * 0.5;
  const rows = 4;
  const bh = sq * 0.16;
  const bw = sq * 0.32;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? bw / 2 : 0;
    for (let x = left - off; x < right; x += bw) {
      const x0 = Math.max(left, x);
      const x1 = Math.min(right, x + bw - 2);
      if (x1 > x0) wall.rect(x0, base - (r + 1) * bh, x1 - x0, bh - 2).fill({ color: r % 2 ? 0x6b6157 : 0x7a6f63 }).stroke({ color: 0x2a241f, width: 1 });
    }
  }
  // Battlements.
  for (let x = left; x < right - sq * 0.1; x += sq * 0.3) wall.rect(x, base - rows * bh - bh * 0.9, sq * 0.16, bh * 0.9).fill(0x7a6f63).stroke({ color: 0x2a241f, width: 1 });
  wall.pivot.set(0, base);
  wall.position.set(0, base);
  wall.scale.y = 0;
  wall.alpha = 0.92;
  fx.stage.overFx.addChild(wall);
  const untrack = fx.track(() => !wall.destroyed && wall.destroy());
  fx.sfx('metal', { gain: 0.6 });
  fx.sfx('stomp', { gain: 0.8 });
  await clock.anim(420, (k) => (wall.scale.y = k), E.outBack);
  fx.burst({ x: cx, y: base }, 'dust', [0xb8a68a], 1.2);
  fx.shake(0.3);
  // Shield over the king.
  const sh = new Graphics();
  const s = sq * 0.5;
  sh.moveTo(0, -s).lineTo(s * 0.8, -s * 0.7).lineTo(s * 0.7, s * 0.2).quadraticCurveTo(0, s * 1.05, -s * 0.7, s * 0.2).lineTo(-s * 0.8, -s * 0.7).closePath();
  sh.fill({ color: 0x9fe6ff, alpha: 0.18 }).stroke({ color: 0xf5e0a0, width: sq * 0.05, alpha: 0.95 });
  sh.position.set(kp.x, kp.y - sq * 0.1);
  sh.scale.set(0);
  fx.stage.overFx.addChild(sh);
  const untrack2 = fx.track(() => !sh.destroyed && sh.destroy());
  fx.sfx('shing', { gain: 0.6 });
  await clock.anim(300, (k) => sh.scale.set(k), E.outBack);
  void fx.caption(c.card?.title ?? pick(['FORTIFIED', 'THE WALLS RISE', 'SAFE. FOR NOW.', 'CASTLE LOCKED']), pick(['stamp', 'trailer', 'slam'] as const), { color: C.bone, accent: 0x9fe6ff, hold: 600, size: 0.9 });
  await fx.wait(800);
  await clock.anim(360, (k) => {
    wall.alpha = 0.92 * (1 - k);
    sh.alpha = 1 - k;
  });
  untrack();
  untrack2();
  if (!wall.destroyed) wall.destroy();
  if (!sh.destroyed) sh.destroy();
}

// ---------------------------------------------------------------------------
// 14. Black hole: the captured queen is swallowed by a collapsing star.
// ---------------------------------------------------------------------------

async function blackHole(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = fx.W;
  const H = fx.H;
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x02020a));
  const stars = new Graphics();
  for (let i = 0; i < 160; i++) stars.circle(rand(0, W), rand(0, H), rand(0.5, 1.6)).fill({ color: 0xdfe8ff, alpha: rand(0.3, 1) });
  root.addChild(stars);
  const cx = W / 2;
  const cy = H * 0.48;
  const R = Math.min(W, H) * 0.16;
  const disk = new Container();
  disk.position.set(cx, cy);
  const accretion = new Graphics();
  for (let i = 0; i < 5; i++) accretion.ellipse(0, 0, R * (1.6 + i * 0.22), R * (0.42 + i * 0.06)).stroke({ color: i % 2 ? 0xffa24a : 0xff5a1a, width: R * 0.08, alpha: 0.75 - i * 0.12 });
  const hot = glowSprite(0xff8a3a, R * 5, 0.45, 1.6);
  const hole = new Graphics().circle(0, 0, R).fill(0x000000);
  const rimG = new Graphics().circle(0, 0, R * 1.04).stroke({ color: 0xffd9a0, width: R * 0.05, alpha: 0.9 });
  disk.addChild(hot, accretion, hole, rimG);
  disk.scale.set(0);
  root.addChild(disk);
  const victimTex = c.victimTex ?? c.enemyKingTex;
  const victim = heroSprite(victimTex, H * 0.2);
  victim.position.set(cx + W * 0.28, cy - H * 0.2);
  root.addChild(victim);
  await cut(fx, root, async () => {
    fx.sfx('implode', { gain: 0.8 });
    await clock.anim(500, (k) => disk.scale.set(k), E.outBack);
    fx.sfx('riser', { gain: 0.5 });
    const capP = fx.caption(c.card?.title ?? pick(['EVENT HORIZON', 'SWALLOWED WHOLE', 'GRAVITY WINS', 'THE QUEEN FALLS IN']), 'whisper', { color: C.bone, accent: 0xff8a3a, hold: 900, y: H * 0.86 });
    const a0 = Math.atan2(victim.y - cy, victim.x - cx);
    const d0 = Math.hypot(victim.x - cx, victim.y - cy);
    await clock.anim(1400, (k, raw) => {
      const a = a0 + raw * Math.PI * 3.2;
      const d = d0 * (1 - k);
      victim.position.set(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.55);
      victim.scale.set(((H * 0.2) / victimTex.height) * (1 - k * 0.95));
      victim.rotation = raw * 9;
      victim.tint = raw > 0.5 ? 0xff9a5a : 0xffffff;
      accretion.rotation += 0.02;
      disk.scale.set(1 + Math.sin(raw * 30) * 0.02);
    }, E.inCubic);
    victim.visible = false;
    fx.sfx('sub-drop', { gain: 1 });
    void fx.flash(0xffffff, 0.95, 220);
    fx.shake(0.7);
    await clock.anim(380, (k) => {
      disk.scale.set(1 - k);
      hot.alpha = 0.45 + k;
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
