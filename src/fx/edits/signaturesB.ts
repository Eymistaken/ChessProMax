/**
 * Signature set pieces, part two: recipes read off the reference edits
 * (the king's crown eyes, judgment pillars, a sunrise behind the mated king,
 * the red LED alarm board, the screen shattering into space...) and a few
 * from the wider research (a heart monitor flatlining, a VHS rewind on a
 * blunder, a coronation).
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { BlurFilter } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import { clock, E, chance, pick, rand } from '../tween.ts';
import { C } from '../palette.ts';
import { rimLightFilter, uniforms } from '../filters.ts';
import { EyeRig } from '../eyes.ts';
import { makeSigil } from '../sigils.ts';
import type { EditCtx, Signature } from './types.ts';
import { cardPos, cloudTexture, cut, cutRoot, destroyGrab, flowerTexture, fullRect, glowSprite, grabWorld, heroSprite, lightningPath, moonTexture, pieceSetOf, sliceSprite } from './craft.ts';

const H_ = (c: EditCtx) => c.fx.H;
const W_ = (c: EditCtx) => c.fx.W;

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

function screenSparks(c: EditCtx, x: number, y: number, colors: number[], power = 1): void {
  if (!c.fx.on.particles) return;
  c.fx.sp.emit({ shape: 'spark', x, y, count: 36 * power, speed: [260, 1100], life: [240, 600], size: [0.5, 1], endSize: 0.3, colors, drag: 3, align: true, stretch: 2, gravity: 380 });
}

// 1. The king sees: a giant king in black, its crown eyes flare on the drop.
async function crownEyes(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0c0c0f));
  const top = glowSprite(0x2a2a35, H * 1.2, 0.6, 1.2);
  top.position.set(W / 2, H * 0.1);
  root.addChild(top);
  const king = heroSprite(c.enemyKingTex, H * 1.25);
  king.position.set(W / 2, H * 0.62);
  const rim = rimLightFilter();
  const u = uniforms(rim);
  u.uDir = new Float32Array([-0.3, -0.95]);
  u.uDist = Math.max(5, H * 0.008);
  u.uRim = new Float32Array([1, 1, 1]);
  u.uRimStrength = 1.3;
  u.uBase = new Float32Array([0.87, 0.86, 0.92]);
  u.uFalloff = 1.2;
  king.filters = [rim];
  root.addChild(king);
  const eyeCol = c.event === 'mate' ? 0xff8a8a : 0xcfe0ff;
  const eyes = new EyeRig(root, king, pieceSetOf(fx), 'k', eyeCol, H * 0.03, { radius: 0.9 });
  await cut(fx, root, async () => {
    fx.audio.lowpass(600, 500);
    fx.sfx('heartbeat', { gain: 0.7 });
    await clock.anim(700, (k, raw) => {
      king.scale.set(((H * 1.25) / c.enemyKingTex.height) * (1 + raw * 0.08));
    }, E.linear);
    void fx.rgbSplit(10, 260);
    void fx.impactFrames(2);
    fx.audio.openFilter(60);
    fx.sfx('sub-drop', { gain: 0.9 });
    fx.sfx('impact', { gain: 0.6 });
    // Zoom rush into the eyes.
    const e0 = eyes.eyeGlobal(0);
    const e1 = eyes.glints.length > 1 ? eyes.eyeGlobal(1) : e0;
    const ex = (e0.x + e1.x) / 2;
    const ey = (e0.y + e1.y) / 2;
    void fx.zoomBlur({ x: ex, y: ey }, 0.4, 160);
    const s0 = king.scale.x;
    const p0 = { x: king.x, y: king.y };
    // Push in until the two eyes span about 40% of the frame width.
    const dEyes = Math.max(1, Math.hypot(e1.x - e0.x, e1.y - e0.y));
    const zMax = eyes.glints.length > 1 ? Math.max(1.05, Math.min(2.1, (W * 0.42) / dEyes)) : 1.8;
    await clock.anim(160, (k) => {
      const z = 1 + k * (zMax - 1);
      king.scale.set(s0 * z);
      king.position.set(W / 2 + (p0.x - ex) * z, H * 0.45 + (p0.y - ey) * z);
      eyes.update(k * 1.6, k);
    }, E.inCubic);
    fx.sfx('sparkle', { gain: 0.7 });
    const capP = fx.caption(c.card?.title ?? pick(['THE KING SEES.', 'HE KNOWS.', 'FEAR.', 'IT IS COMING.']), pick(['whisper', 'trailer', 'subtitle'] as const), { color: C.bone, accent: eyeCol, hold: 700, y: H * 0.86, size: 1.2 });
    await clock.anim(950, (k, raw) => {
      eyes.update(1.6 - raw * 0.6, 1 + raw);
      king.x += Math.sin(raw * 9) * 0.4;
    }, E.linear);
    await capP;
  }, 'hard');
  eyes.destroy();
  done();
}

// 2. Judgment: red pillars slam down from the sky on 8th notes.
async function judgment(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x050203));
  const moon = new Sprite(moonTexture(256, '#d8d0d0'));
  moon.anchor.set(0.5);
  moon.width = moon.height = Math.min(W, H) * 0.5;
  moon.position.set(W * 0.5, H * 0.34);
  moon.alpha = 0.35;
  moon.tint = 0xffb0b0;
  root.addChild(moon);
  const base = H * 0.72;
  const victim = heroSprite(c.victimTex ?? c.enemyKingTex, H * 0.16);
  victim.position.set(W / 2, base - H * 0.07);
  victim.tint = 0x2a0a0a;
  root.addChild(victim);
  const pillars = new Container();
  pillars.blendMode = 'add';
  root.addChild(pillars);
  const hot = glowSprite(0xff6a6a, H * 0.5, 0, 1.4);
  hot.position.set(W / 2, base);
  root.addChild(hot);
  const puffs = smoke(root, W / 2, base, 8, W * 0.2, H * 0.3, 0x3a1010);
  for (const p of puffs) p.alpha = 0;
  const point = glowSprite(0xff2020, H * 0.05, 1, 2);
  point.position.set(W / 2, base - H * 0.1);
  root.addChild(point);
  await cut(fx, root, async () => {
    await fx.wait(220);
    point.visible = false;
    const n = pick([3, 4, 5]);
    for (let i = 0; i < n; i++) {
      const x = W / 2 + (i - (n - 1) / 2) * W * rand(0.12, 0.17);
      const w = W * rand(0.03, 0.1);
      const p = new Graphics();
      p.rect(x - w / 2, -20, w, base + 20).fill({ color: 0xff3b4a, alpha: rand(0.45, 0.8) });
      p.rect(x - w * 0.08, -20, w * 0.16, base + 20).fill({ color: 0xffffff, alpha: 0.95 });
      pillars.addChild(p);
      fx.sfx(i === 0 ? 'sub-drop' : 'impact', { gain: i === 0 ? 0.9 : 0.6 });
      void fx.flash(0xff6060, 0.35, 70);
      fx.shake(0.35);
      screenSparks(c, x, base, [0xffffff, 0xff6a6a], 0.6);
      await fx.wait(150);
    }
    const capP = fx.caption(c.card?.title ?? pick(['JUDGMENT.', 'SENTENCED.', 'NO APPEAL.', 'THE VERDICT IS IN.']), pick(['slam', 'impact', 'stack'] as const), { color: C.bone, accent: 0xff3b4a, hold: 650, y: H * 0.88 });
    await clock.anim(1000, (k, raw) => {
      hot.alpha = 0.9 * (1 - raw * 0.6);
      for (const p of puffs) {
        p.alpha = Math.min(0.3, raw * 0.6);
        p.x += ((p as any)._v * clock.lastScaledDt) / 1000;
        p.y -= 0.2;
      }
      pillars.alpha = 1 - Math.max(0, raw - 0.6) / 0.4;
      victim.alpha = 1 - raw;
    }, E.linear);
    await capP;
  }, 'hard');
  done();
}

// 3. Sunrise: the mated king on an endless board, a white-hot dome rising behind it.
async function sunrise(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  const sky = new Graphics();
  sky.rect(-50, -50, W + 100, H * 0.42 + 50).fill(0x0b080a);
  root.addChild(sky);
  const horizon = H * 0.42;
  // Endless floor in perspective.
  const floor = new Graphics();
  floor.rect(-50, horizon, W + 100, H).fill(0x0e0a0a);
  const rows = 12;
  for (let r = 0; r < rows; r++) {
    const y0 = horizon + Math.pow(r / rows, 2.2) * (H - horizon);
    const y1 = horizon + Math.pow((r + 1) / rows, 2.2) * (H - horizon);
    const cols = 16;
    for (let f = -cols; f < cols; f++) {
      if ((r + f) % 2 === 0) continue;
      const sx = (x: number, y: number) => W / 2 + (x - W / 2) * ((y - horizon) / (H - horizon)) * 3;
      const xa = W / 2 + (f * W) / 8;
      const xb = W / 2 + ((f + 1) * W) / 8;
      floor.poly([sx(xa, y0), y0, sx(xb, y0), y0, sx(xb, y1), y1, sx(xa, y1), y1]).fill({ color: 0x2a2222, alpha: 0.8 });
    }
  }
  root.addChild(floor);
  const dome = glowSprite(0xffffff, W * 1.3, 0, 1.3);
  dome.position.set(W / 2, horizon);
  dome.scale.set(0.01);
  root.addChild(dome);
  const wedges = new Graphics();
  root.addChild(wedges);
  const king = heroSprite(c.enemyKingTex, H * 0.2);
  king.position.set(W / 2, horizon + H * 0.02);
  king.tint = 0x050505;
  root.addChild(king);
  const puffs = smoke(root, W / 2, horizon + H * 0.08, 10, W * 0.35, H * 0.25, 0x302424);
  await cut(fx, root, async () => {
    fx.sfx('explosion', { gain: 0.7 });
    fx.sfx('sub-drop', { gain: 1 });
    fx.audio.duck(0.5, 200);
    const capP = (async () => {
      await clock.wait(500);
      await fx.storyCard(c.card ?? { chapter: 'THE END', title: pick(['A NEW DAWN', 'THE SUN SETS ON A KING', 'IT IS OVER.']), line: c.facts.san }, 'trailer', { ...cardPos(fx, 'center', 0.84), hold: 900, sfx: false, accent: 0xff9a9a });
    })();
    await clock.anim(1900, (k, raw) => {
      const rise = Math.min(1, raw / 0.08);
      dome.scale.set(((W * 1.3) / 128) * (0.2 + 0.8 * E.outExpo(rise)));
      const t = Math.max(0, (raw - 0.08) / 0.92);
      dome.tint = t < 0.33 ? 0xffffff : t < 0.66 ? 0xff9a9a : 0xe5515a;
      dome.alpha = 1 - t * 0.45;
      wedges.clear();
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i - 4.5) * 0.12;
        const len = H;
        wedges.poly([king.x, king.y + H * 0.08, king.x + Math.cos(a - 0.03) * len, king.y + Math.sin(a - 0.03) * len, king.x + Math.cos(a + 0.03) * len, king.y + Math.sin(a + 0.03) * len]).fill({ color: 0x000000, alpha: 0.45 * rise });
      }
      for (const p of puffs) p.x += ((p as any)._v * clock.lastScaledDt) / 1000;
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
        for (let j = -3; j <= 3; j++) dots.circle(p.x + i * pitch, p.y + j * pitch, sq * 0.035).fill({ color: keep.has(s) ? 0xff6a75 : 0xff3a4a, alpha: keep.has(s) ? 0.85 : 0.5 });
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
  const hp = fx.center(c.to);
  lock.rect(-sq * 0.55, -sq * 0.55, sq * 1.1, sq * 1.1).stroke({ color: 0xffffff, width: sq * 0.03, alpha: 0.9 });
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
    void fx.beam(hp, fx.center(t), 0xffffff, 300, 0.03);
    fx.burst(fx.center(t), 'dust', [0xffffff], 0.6);
    fx.sfx('tick', { gain: 0.55, rate: 1 + i * 0.25 });
    const tv = c.board.pieceAt(t);
    if (tv) void fx.throb(tv, 0.18, 300, 1);
    await fx.wait(250);
  }
  void fx.caption(c.card?.title ?? pick(['DANGER', 'ALL OF THEM.', 'TARGETS ACQUIRED', 'PICK ONE.']), pick(['glitch', 'stamp', 'impact'] as const), { color: C.bone, accent: 0xff3a4a, hold: 520, size: 0.85 });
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

// 5. Breakout: the screen cracks and shatters toward the camera; the hero floats in a nebula.
async function breakout(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x04030c));
  const neb = new Container();
  for (const [col, x, y, s] of [[0x3a5bff, 0.3, 0.35, 1.1], [0x7a3cff, 0.7, 0.55, 1.2], [0xff7a3a, 0.55, 0.2, 0.7]] as const) {
    const g = glowSprite(col, Math.max(W, H) * s, 0.35, 1.2);
    g.position.set(W * x, H * y);
    neb.addChild(g);
  }
  neb.addChild(starfield(W, H, 180));
  neb.alpha = 0;
  root.addChild(neb);
  const hero = heroSprite(c.heroTex, H * 0.42);
  hero.position.set(W / 2, H * 0.5);
  const rim = new GlowFilter({ distance: 10, outerStrength: 1.6, innerStrength: 0, color: 0xb48cff, quality: 0.2 });
  hero.filters = [rim];
  hero.alpha = 0;
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0x9fb4ff, H * 0.02);
  // Shards: triangles fanning from the impact point, each showing its piece of the frozen frame.
  const ip = fx.toScreen(fx.center(c.to));
  const shards: { holder: Container; v: { x: number; y: number; r: number } }[] = [];
  const n = 18;
  const R = Math.max(W, H) * 1.5;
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
    await fx.wait(220);
    fx.sfx('glass-crack', { gain: 0.7 });
    for (const a of angles) lightningPath(cracks, ip, { x: ip.x + Math.cos(a) * W * rand(0.2, 0.6), y: ip.y + Math.sin(a) * W * rand(0.2, 0.6) }, 0x9fe6ff, Math.max(1.5, H * 0.002), 0.08, 0);
    await fx.wait(120);
    fx.audio.openFilter(40);
    fx.sfx('glass', { gain: 0.9 });
    fx.sfx('sub-drop', { gain: 0.9 });
    void fx.flash(0x9fe6ff, 0.5, 90);
    fx.shake(0.5);
    const capP = (async () => {
      await clock.wait(500);
      await fx.caption(c.card?.title ?? pick(['OUT OF THIS WORLD', 'BEYOND.', 'GALAXY BRAIN', 'COSMIC.']), 'whisper', { color: C.bone, accent: 0xb48cff, hold: 900, y: H * 0.86 });
    })();
    await clock.anim(1500, (k, raw) => {
      cracks.alpha = 1 - Math.min(1, raw * 4);
      for (const sh of shards) {
        const z = 1 + raw * 0.9;
        sh.holder.scale.set(z);
        sh.holder.position.set(ip.x + sh.v.x * W * 0.9 * E.inQuad(raw), ip.y + sh.v.y * H * 0.9 * E.inQuad(raw));
        sh.holder.rotation = sh.v.r * raw;
        sh.holder.alpha = 1 - Math.max(0, raw - 0.45) / 0.55;
      }
      neb.alpha = Math.min(1, raw * 2);
      hero.alpha = Math.min(1, Math.max(0, raw - 0.15) * 3);
      hero.rotation = Math.sin(raw * 3) * 0.08;
      hero.scale.set(((H * 0.42) / c.heroTex.height) * (0.85 + raw * 0.15) * Math.max(0.15, Math.abs(Math.cos(raw * 2.2))));
      eyes.update(raw > 0.5 ? 1.1 : 0, raw * 2);
    }, E.linear);
    await capP;
  }, 'hard');
  eyes.destroy();
  done();
  destroyGrab(shot);
}

// 6. Laser: low angle, the attacker huge in the foreground, a beam cracks the target.
async function laser(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x060404));
  const floorG = new Graphics();
  floorG.rect(-50, H * 0.62, W + 100, H).fill(0x120c0c);
  root.addChild(floorG);
  const target = heroSprite(c.victimTex ?? c.enemyKingTex, H * 0.14);
  target.position.set(W * 0.76, H * 0.56);
  root.addChild(target);
  const ring = new Graphics();
  ring.position.set(target.x, H * 0.63);
  root.addChild(ring);
  const atk = heroSprite(c.heroTex, H * 0.62);
  atk.position.set(W * 0.18, H * 0.72);
  atk.filters = [new BlurFilter({ strength: 2 })];
  root.addChild(atk);
  const beam = new Container();
  beam.blendMode = 'add';
  root.addChild(beam);
  await cut(fx, root, async () => {
    fx.sfx('riser', { gain: 0.4 });
    await clock.anim(480, (k) => {
      ring.clear();
      ring.ellipse(0, 0, H * 0.04 + H * 0.08 * k, (H * 0.04 + H * 0.08 * k) * 0.3).stroke({ color: 0xff3b3b, width: H * 0.008, alpha: 0.95 });
    }, E.outCubic);
    void fx.flash(0xffffff, 0.9, 60);
    fx.sfx('laser', { gain: 0.9 });
    fx.sfx('explosion', { gain: 0.6, delay: 120 });
    const sx = W * 0.3;
    const sy = H * 0.5;
    const draw = (w: number) => {
      beam.removeChildren();
      const g = new Graphics();
      const ang = Math.atan2(target.y - sy, target.x - sx);
      const len = Math.hypot(target.x - sx, target.y - sy);
      g.rotation = ang;
      g.position.set(sx, sy);
      g.rect(0, -H * 0.045 * w, len, H * 0.09 * w).fill({ color: 0xff3b3b, alpha: 0.3 });
      g.rect(0, -H * 0.012 * w, len, H * 0.024 * w).fill({ color: 0xffd6d6, alpha: 0.85 });
      g.rect(0, -H * 0.003 * w, len, H * 0.006 * w).fill({ color: 0xffffff, alpha: 1 });
      beam.addChild(g);
    };
    let acc = 0;
    await clock.anim(1100, (k, raw) => {
      draw(raw < 0.75 ? 1 + Math.sin(raw * 60) * 0.12 : (1 - raw) * 4);
      acc += clock.lastScaledDt;
      if (acc > 90) {
        acc = 0;
        screenSparks(c, target.x, target.y, [0xffffff, 0xff5a3a], 0.35);
      }
      target.tint = raw > 0.2 ? 0xff8a6a : 0xffffff;
      target.alpha = raw > 0.55 ? 1 - (raw - 0.55) / 0.45 : 1;
      target.x = W * 0.76 + (raw > 0.2 ? Math.sin(raw * 80) * 3 : 0);
      fx.shake(0.04);
    }, E.linear);
    beam.removeChildren();
    await fx.caption(c.card?.title ?? pick(['TARGET DOWN', 'VAPORIZED', 'ERASED.', 'LOCKED. FIRED.']), pick(['stamp', 'slam', 'glitch'] as const), { color: C.bone, accent: 0xff3b3b, hold: 520, y: H * 0.2 });
  }, 'flash');
  done();
}

// 7. Float: the sacrificed piece alone in the dark, then it descends onto an exploding square.
async function floatIsolate(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const col = c.event === 'brilliant' ? 0x2ee6d0 : c.event === 'great' ? 0x5fb8ff : pick([0x2ee6d0, 0xf5b83d]);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x020203));
  const halo = glowSprite(0xffffff, H * 0.55, 0.25, 1.5);
  halo.position.set(W / 2, H * 0.42);
  const hero = heroSprite(c.heroTex, H * 0.34);
  hero.position.set(W / 2, H * 0.42);
  root.addChild(halo, hero);
  const plate = new Graphics();
  plate.rect(-H * 0.12, -H * 0.04, H * 0.24, H * 0.08).fill({ color: col, alpha: 0.95 });
  plate.position.set(W / 2, H * 0.74);
  plate.alpha = 0;
  const spill = glowSprite(col, H * 0.7, 0, 1.6);
  spill.position.copyFrom(plate.position);
  root.addChild(spill, plate);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, col, H * 0.018);
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.45 });
    fx.audio.lowpass(900, 300);
    const capP = fx.caption(c.card?.title ?? pick(['A GIFT.', 'TAKE IT.', 'FOR THE CAUSE', 'WORTH IT.']), 'whisper', { color: C.bone, accent: col, hold: 900, y: H * 0.14 });
    await clock.anim(1000, (k, raw) => {
      const t = raw * 1.0;
      hero.y = H * 0.42 + Math.sin(t * Math.PI * 2) * H * 0.012;
      hero.rotation = Math.sin(t * 5) * 0.08;
      plate.alpha = raw;
      eyes.update(raw > 0.4 ? 1 : 0, t);
    }, E.linear);
    await clock.anim(320, (k) => {
      hero.y = H * 0.42 + (H * 0.62 - H * 0.42) * k;
      halo.y = hero.y;
    }, E.inQuad);
    fx.audio.openFilter(40);
    fx.sfx('sub-drop', { gain: 0.9 });
    fx.sfx('impact', { gain: 0.6 });
    void fx.flash(col, 0.6, 140);
    fx.shake(0.4);
    screenSparks(c, W / 2, H * 0.72, [0xffffff, col], 1);
    await clock.anim(700, (k, raw) => {
      spill.alpha = 0.9 * (1 - raw * 0.5);
      spill.scale.set(((H * 0.7) / 128) * (1 + k * 0.6));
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
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x060408));
  const floorG = new Graphics();
  floorG.ellipse(W / 2, H * 0.78, W * 0.5, H * 0.08).fill({ color: 0x1a1218, alpha: 0.9 });
  root.addChild(floorG);
  const hero = heroSprite(c.heroTex, H * 0.46);
  hero.position.set(W / 2, H * 0.55);
  const glow = new GlowFilter({ distance: 22, outerStrength: 4, innerStrength: 0.5, color: 0xff3344, quality: 0.2 });
  hero.filters = [glow];
  root.addChild(hero);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xff3b3b, H * 0.02);
  const arcs = new Graphics();
  arcs.blendMode = 'add';
  root.addChild(arcs);
  const ink = fullRect(fx, 0xffffff);
  ink.alpha = 0;
  root.addChild(ink);
  const hueAt = (t: number) => (t < 0.33 ? 0xff3344 : t < 0.66 ? 0xd040ff : 0x7270cb);
  let acc = 0;
  await cut(fx, root, async () => {
    fx.sfx('fire', { gain: 0.6 });
    fx.sfx('braam', { gain: 0.6 });
    const capP = (async () => {
      await clock.wait(800);
      await fx.storyCard(c.card ?? { chapter: 'REVENGE', title: pick(['YOU TOOK HER.', 'NOW I TAKE EVERYTHING', 'NO MORE MERCY', 'BLOOD FOR BLOOD']) }, 'slam', { ...cardPos(fx, 'center', 0.14), hold: 800, sfx: false, accent: 0xff3344 });
    })();
    await clock.anim(1800, (k, raw) => {
      const col = hueAt(raw);
      glow.color = col;
      glow.outerStrength = 4 + Math.sin(raw * 40) * 1.2;
      acc += clock.lastScaledDt;
      if (acc > 70) {
        acc = 0;
        if (fx.on.particles) fx.sp.emit({ shape: 'ember', x: hero.x, y: hero.y + H * 0.15, count: 6, spread: 70, speed: [60, 220], angle: -Math.PI / 2, cone: 0.9, life: [500, 1000], size: [0.4, 0.8], colors: [col, 0xffffff], gravity: -200, wobble: 50 });
        arcs.clear();
        if (raw > 0.4) lightningPath(arcs, { x: hero.x + rand(-60, 60), y: hero.y - H * 0.25 }, { x: hero.x + rand(-80, 80), y: hero.y + rand(-40, 40) }, 0xb9c8ff, H * 0.003, 0.3, 1);
      }
      eyes.update(raw > 0.25 ? 1.2 : 0, raw * 2);
      if (Math.abs(raw - 0.5) < 0.012 && ink.alpha === 0) {
        ink.alpha = 1;
        hero.tint = 0x000000;
        fx.sfx('impact', { gain: 0.8 });
        setTimeout(() => {
          if (!ink.destroyed) ink.alpha = 0;
          if (!hero.destroyed) hero.tint = 0xffffff;
        }, 90);
      }
    }, E.linear);
    await capP;
  }, 'glitch');
  eyes.destroy();
  done();
}

// 9. Red omen: a red comet crosses the sky above a small king in the smoke.
async function omen(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x07050a));
  root.addChild(starfield(W, H * 0.7, 90));
  const king = heroSprite(c.enemyKingTex, H * 0.14);
  king.position.set(W / 2, H * 0.8);
  king.tint = 0x1a1a1a;
  const puffs = smoke(root, W / 2, H * 0.84, 9, W * 0.4, H * 0.3, 0x2a2228);
  root.addChild(king);
  const comet = new Container();
  const head = glowSprite(0xff4050, H * 0.12, 1, 2);
  comet.addChild(head);
  root.addChild(comet);
  const trail: Sprite[] = [];
  await cut(fx, root, async () => {
    fx.sfx('reverse', { gain: 0.6 });
    fx.sfx('braam', { gain: 0.5, delay: 200 });
    const capP = (async () => {
      await clock.wait(700);
      await fx.caption(c.card?.title ?? pick(['AN OMEN.', 'THE SKY BLEEDS', 'IT BEGINS.', 'DOOM APPROACHES']), 'whisper', { color: C.bone, accent: 0xff4050, hold: 900, y: H * 0.3 });
    })();
    let acc = 0;
    await clock.anim(1500, (k, raw) => {
      const x = -W * 0.1 + W * 1.25 * k;
      const y = H * 0.08 + H * 0.3 * k;
      comet.position.set(x, y);
      acc += clock.lastScaledDt;
      if (acc > 30) {
        acc = 0;
        const t = glowSprite(pick([0xe5515a, 0xff4050, 0xff8a7a]), H * rand(0.08, 0.16), 0.6, 1.3);
        t.position.set(x, y);
        root.addChildAt(t, root.getChildIndex(comet));
        trail.push(t);
      }
      for (const t of trail) t.alpha *= 0.985;
      for (const p of puffs) p.x += ((p as any)._v * clock.lastScaledDt) / 1000;
    }, E.inOutSine);
    await capP;
  }, 'flash');
  done();
}

// 10. Dream: whiteout, faint line ghosts, black ink burns in, a giant silhouette slides through.
async function inkDream(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0xf4f4f4));
  const g1 = heroSprite(c.heroTex, H * 0.16);
  g1.position.set(W * 0.42, H * 0.5);
  const g2 = heroSprite(c.lovedTex, H * 0.16);
  g2.position.set(W * 0.6, H * 0.5);
  for (const g of [g1, g2]) {
    g.alpha = 0;
    g.tint = 0x9a9a9a;
  }
  root.addChild(g1, g2);
  const ink = new Graphics();
  root.addChild(ink);
  const giant = heroSprite(c.enemyKingTex, H * 1.4);
  giant.tint = 0x050505;
  giant.position.set(-W * 0.6, H * 0.7);
  root.addChild(giant);
  await cut(fx, root, async () => {
    fx.audio.lowpass(700, 400);
    fx.sfx('choir', { gain: 0.35 });
    await clock.anim(500, (k) => {
      g1.alpha = 0.35 * k;
      g2.alpha = 0.35 * k;
    });
    fx.sfx('reverse', { gain: 0.5 });
    await clock.anim(700, (k) => {
      ink.clear();
      const h = H * 0.5 * k;
      for (const fromTop of [true, false]) {
        const pts: number[] = [];
        const y0 = fromTop ? -10 : H + 10;
        pts.push(-10, y0);
        for (let x = -10; x <= W + 20; x += W / 28) {
          const jag = (Math.random() - 0.5) * H * 0.04;
          pts.push(x, fromTop ? h + jag : H - h + jag);
        }
        pts.push(W + 20, y0);
        ink.poly(pts).fill(0x050505);
      }
    }, E.inQuad);
    fx.audio.openFilter(60);
    fx.sfx('whoosh', { gain: 0.7 });
    const capP = fx.caption(c.card?.title ?? pick(['A MEMORY.', 'REMEMBER.', 'ONCE UPON A BOARD', 'THEN DARKNESS']), 'whisper', { color: C.bone, accent: c.accent, hold: 700, y: H * 0.86 });
    await clock.anim(900, (k) => (giant.x = -W * 0.6 + W * 1.2 * k), E.outCubic);
    await capP;
  }, 'flash');
  done();
}

// 11. Space board: the board breaks into floating chunks among the stars, then snaps back.
async function spaceBreakup(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const shot = grabWorld(fx);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x03030a));
  root.addChild(starfield(W, H, 200));
  const L = fx.stage.layout;
  const chunks: { holder: Container; v: { x: number; y: number; r: number; z: number } }[] = [];
  const size = L.boardSize / 4;
  const p0 = fx.toScreen({ x: L.boardX, y: L.boardY });
  const p1 = fx.toScreen({ x: L.boardX + L.boardSize, y: L.boardY + L.boardSize });
  const sx = (p1.x - p0.x) / L.boardSize;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const holder = new Container();
      const s = new Sprite(shot.texture);
      const x = p0.x + i * size * sx;
      const y = p0.y + j * size * sx;
      const m = new Graphics().rect(x, y, size * sx, size * sx).fill(0xffffff);
      holder.addChild(s, m);
      s.mask = m;
      const cx = x + (size * sx) / 2;
      const cy = y + (size * sx) / 2;
      holder.pivot.set(cx, cy);
      holder.position.set(cx, cy);
      const edge = new Graphics().rect(x, y, size * sx, size * sx).stroke({ color: i < 2 ? 0x5f7fff : 0xff8a3a, width: 2, alpha: 0.9 });
      holder.addChild(edge);
      root.addChild(holder);
      chunks.push({ holder, v: { x: (cx - W / 2) / W, y: (cy - H / 2) / H, r: rand(-0.4, 0.4), z: rand(0.8, 1.25) } });
    }
  await cut(fx, root, async () => {
    fx.sfx('implode', { gain: 0.6 });
    fx.sfx('choir', { gain: 0.4 });
    const capP = fx.caption(c.card?.title ?? pick(['ZERO GRAVITY', 'THE BOARD BREAKS', 'ANOTHER DIMENSION', 'LOST IN SPACE']), 'whisper', { color: C.bone, accent: 0x9fb4ff, hold: 800, y: H * 0.1 });
    await clock.anim(1300, (k, raw) => {
      for (const ch of chunks) {
        const d = E.outCubic(Math.min(1, raw * 1.6));
        ch.holder.x = ch.holder.pivot.x + ch.v.x * W * 0.35 * d;
        ch.holder.y = ch.holder.pivot.y + ch.v.y * H * 0.35 * d;
        ch.holder.rotation = ch.v.r * d;
        ch.holder.scale.set(1 + (ch.v.z - 1) * d);
      }
    }, E.linear);
    fx.sfx('whoosh', { gain: 0.6 });
    await clock.anim(420, (k) => {
      for (const ch of chunks) {
        const d = 1 - k;
        ch.holder.x = ch.holder.pivot.x + ch.v.x * W * 0.35 * d;
        ch.holder.y = ch.holder.pivot.y + ch.v.y * H * 0.35 * d;
        ch.holder.rotation = ch.v.r * d;
        ch.holder.scale.set(1 + (ch.v.z - 1) * d);
      }
    }, E.inCubic);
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
  const W = W_(c);
  const H = H_(c);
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
  for (let i = 0; i < 3; i++) {
    const holder = new Container();
    let poly: number[];
    let cx: number;
    let cy: number;
    let size: number;
    if (tall) {
      const y0 = (H / 3) * i;
      const y1 = (H / 3) * (i + 1);
      const k = W * 0.09;
      poly = [0, y0 + k, W, y0 - k, W, y1 - k, 0, y1 + k];
      cx = W * (i % 2 ? 0.62 : 0.38);
      cy = (y0 + y1) / 2;
      size = Math.min(H / 3 * 0.8, W * 0.5);
    } else {
      const x0 = (W / 3) * i;
      const x1 = (W / 3) * (i + 1);
      const k = H * 0.12;
      poly = [x0 + k, 0, x1 + k, 0, x1 - k, H, x0 - k, H];
      cx = (x0 + x1) / 2;
      cy = H * 0.52;
      size = Math.min(H * 0.34, (W / 3) * 0.85);
    }
    const m = new Graphics().poly(poly).fill(0xffffff);
    const bg = new Graphics().rect(0, 0, W, H).fill(bgs[i]);
    const lines = new Graphics();
    for (let k = 0; k < 40; k++) {
      const a = rand(0, Math.PI * 2);
      lines.moveTo(cx + Math.cos(a) * size * 0.45, cy + Math.sin(a) * size * 0.45).lineTo(cx + Math.cos(a) * H, cy + Math.sin(a) * H);
    }
    lines.stroke({ color: i === 0 ? 0x0a0908 : 0xffffff, width: 2, alpha: 0.35 });
    const p = heroSprite(texs[i], size);
    p.position.set(cx, cy);
    if (i > 0) p.tint = i === 1 ? 0xffd0d0 : 0xffffff;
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
      await fx.wait(220);
    }
    await fx.caption(c.card?.title ?? (c.heroType === 'n' ? 'KNIGHT FORK' : pick(['DOUBLE TROUBLE', 'TWO FOR ONE', 'CHOOSE.', 'FORKED.'])), pick(['stamp', 'slam', 'impact'] as const), { color: 0xffffff, accent: 0xff9f1c, hold: 700, y: H * 0.14 });
  }, 'hard');
  done();
}

// 13. Monitor: an ECG trace beats across the screen; on mate it flatlines.
async function heartMonitor(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const mate = c.event === 'mate';
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x020604));
  const grid = new Graphics();
  for (let x = 0; x < W; x += H * 0.05) grid.moveTo(x, 0).lineTo(x, H);
  for (let y = 0; y < H; y += H * 0.05) grid.moveTo(0, y).lineTo(W, y);
  grid.stroke({ color: 0x0f3a1c, width: 1, alpha: 0.7 });
  root.addChild(grid);
  const king = heroSprite(c.enemyKingTex, H * 0.2);
  king.position.set(W * 0.5, H * 0.25);
  king.alpha = 0.85;
  root.addChild(king);
  const trace = new Graphics();
  root.addChild(trace);
  const col = mate ? 0xff3b3b : 0x3bff7a;
  const base = H * 0.6;
  const beatsAt = mate ? [0.12, 0.3, 0.45] : [0.12, 0.3, 0.48, 0.66, 0.84];
  const yAt = (x: number) => {
    let y = base;
    for (const b of beatsAt) {
      const d = x / W - b;
      if (d > -0.02 && d < 0.04) y += Math.sin((d + 0.02) / 0.06 * Math.PI * 2) * -H * 0.12 * (d < 0.01 ? 1 : 0.4);
    }
    return y;
  };
  let beepIdx = 0;
  await cut(fx, root, async () => {
    await clock.anim(1800, (k) => {
      trace.clear();
      const end = W * k;
      trace.moveTo(0, base);
      for (let x = 0; x <= end; x += 3) trace.lineTo(x, yAt(x));
      trace.stroke({ color: col, width: Math.max(2, H * 0.004), alpha: 1 });
      if (beepIdx < beatsAt.length && k >= beatsAt[beepIdx]) {
        beepIdx++;
        fx.sfx('beep', { gain: 0.6 });
        fx.sfx('heartbeat', { gain: 0.5 });
      }
    }, E.linear);
    if (mate) {
      fx.sfx('flatline', { gain: 0.8 });
      king.tint = 0x555555;
    }
    await fx.caption(c.card?.title ?? (mate ? pick(['FLATLINE.', 'NO PULSE.', 'TIME OF DEATH']) : pick(['STILL BREATHING', 'HEART RATE RISING', 'PULSE: CRITICAL'])), mate ? 'whisper' : 'type', { color: C.bone, accent: col, hold: 800, font: 'mono', y: H * 0.82 });
  }, 'hard');
  done();
}

// 14. Rewind: a blunder plays back on a VHS tape.
async function rewind(c: EditCtx): Promise<void> {
  const { fx } = c;
  const H = H_(c);
  fx.sfx('rewind', { gain: 0.8 });
  void fx.vhs(1500, 1);
  void fx.grade('vintage', 1500, 0.9);
  const capA = fx.caption('◀◀ REWIND', 'type', { color: 0xffffff, accent: 0xffffff, hold: 500, font: 'mono', size: 0.7, x: fx.W * 0.5, y: H * 0.12 });
  if (c.hero && !c.hero.destroyed) {
    const v = c.hero;
    const home = fx.center(c.from);
    const dest = fx.center(c.to);
    await clock.anim(500, (k) => {
      if (!v.destroyed) v.position.set(dest.x + (home.x - dest.x) * k + Math.sin(k * 60) * 2, dest.y + (home.y - dest.y) * k);
    }, E.inOutQuad);
    await fx.wait(220);
    fx.sfx('tick', { gain: 0.5 });
    await clock.anim(220, (k) => {
      if (!v.destroyed) v.position.set(home.x + (dest.x - home.x) * k, home.y + (dest.y - home.y) * k);
    }, E.inQuad);
    fx.sfx('record-scratch', { gain: 0.6 });
  } else await fx.wait(900);
  await capA;
  await fx.caption(c.card?.title ?? pick(['WHY.', 'HE REALLY DID IT', 'NOT AGAIN', 'REPLAY THAT']), pick(['type', 'glitch'] as const), { color: C.bone, accent: 0xff3b2f, hold: 600, size: 0.9 });
}

// 15. Coronation: a golden sun, the new piece rises, a crown descends.
async function coronation(c: EditCtx): Promise<void> {
  const { fx } = c;
  const W = W_(c);
  const H = H_(c);
  const promo = c.facts.promotion ?? c.heroType;
  const tex = c.board.texHi(c.mover, promo);
  const { root, done } = cutRoot(fx);
  root.addChild(fullRect(fx, 0x0e0904));
  const sun = new Sprite(moonTexture(256, '#ffd36b'));
  sun.anchor.set(0.5);
  sun.width = sun.height = Math.min(W, H) * 0.7;
  sun.position.set(W / 2, H * 0.45);
  sun.tint = 0xffc04d;
  const corona = glowSprite(0xffb020, Math.min(W, H) * 1.5, 0.5, 1.3);
  corona.position.copyFrom(sun.position);
  root.addChild(corona, sun);
  const hero = heroSprite(tex, H * 0.44);
  hero.position.set(W / 2, H * 0.75);
  hero.tint = 0x1a1206;
  root.addChild(hero);
  const crown = makeSigil('k', H * 0.12, 'white');
  crown.position.set(W / 2, -H * 0.1);
  crown.tint = 0xffd36b;
  root.addChild(crown);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), promo, 0xffd36b, H * 0.02);
  await cut(fx, root, async () => {
    fx.sfx('choir', { gain: 0.6 });
    fx.sfx('riser', { gain: 0.4 });
    const capP = (async () => {
      await clock.wait(600);
      await fx.storyCard(c.card ?? { chapter: 'ASCENSION', title: pick(['LONG LIVE THE QUEEN', 'FROM PAWN TO POWER', 'CROWNED.', 'A NEW ROYAL']) }, 'trailer', { ...cardPos(fx, 'center', 0.12), hold: 900, sfx: false, accent: 0xffd36b });
    })();
    await clock.anim(900, (k) => {
      hero.y = H * 0.75 - H * 0.2 * k;
      corona.alpha = 0.5 + 0.2 * k;
      eyes.update(k > 0.6 ? 1 : 0, k);
    }, E.outCubic);
    fx.sfx('bell', { gain: 0.7 });
    await clock.anim(500, (k) => {
      crown.y = -H * 0.1 + (hero.y - H * 0.26 + H * 0.1) * k;
      eyes.update(1.1, 1 + k);
    }, E.outBounce);
    void fx.flash(0xffe7a0, 0.5, 160);
    screenSparks(c, W / 2, hero.y - H * 0.2, [0xfff2b0, 0xf5b83d], 0.8);
    await capP;
  }, 'flash');
  eyes.destroy();
  done();
}

// 16. Ghost en passant: the skipped square holds a ghost; the strike hits the ghost.
async function ghostPassant(c: EditCtx): Promise<void> {
  const { fx } = c;
  const capSq = c.to[0] + c.from[1];
  const ghostSq = c.to;
  const p = fx.center(ghostSq);
  const opp = c.mover === 'w' ? 'b' : 'w';
  const ghost = new Sprite(c.board.texHi(opp, 'p'));
  ghost.anchor.set(0.5);
  ghost.width = ghost.height = fx.sq;
  ghost.position.set(p.x, p.y);
  ghost.tint = 0x9fe6ff;
  ghost.alpha = 0.55;
  ghost.blendMode = 'add';
  fx.stage.overFx.addChild(ghost);
  const untrack = fx.track(() => !ghost.destroyed && ghost.destroy());
  fx.sfx('reverse', { gain: 0.5 });
  void fx.grade('cold', 1600, 0.8);
  void fx.focus(p, 1.4, 360, E.outExpo);
  await fx.wait(380);
  void fx.impactFrames(2);
  fx.sfx('glass', { gain: 0.6 });
  fx.burst(p, 'magic', [0x9fe6ff, 0xffffff], 1);
  fx.burst(fx.center(capSq), 'dust', [0x9fe6ff], 1);
  await clock.anim(320, (k) => {
    ghost.alpha = 0.55 * (1 - k);
    ghost.scale.set((fx.sq / ghost.texture.width) * (1 + k * 0.6));
  });
  untrack();
  if (!ghost.destroyed) ghost.destroy();
  await fx.caption(c.card?.title ?? pick(['EN PASSANT', 'GOOGLE EN PASSANT', 'HOLY HELL', 'GHOST CAPTURE']), pick(['pop', 'stamp', 'slam'] as const), { color: C.bone, accent: 0x9fe6ff, hold: 600 });
}

export const SIGNATURES_B: Signature[] = [
  { id: 'crownEyes', events: { check: 3, discovered: 3, mate: 2, royalFork: 2 }, run: crownEyes },
  { id: 'judgment', events: { queenCapture: 3, mate: 3, sacrifice: 2, bigCapture: 2 }, run: judgment },
  { id: 'sunrise', events: { mate: 4 }, run: sunrise },
  { id: 'ledAlarm', events: { fork: 4, royalFork: 4, skewer: 2, discovered: 2 }, when: (c) => c.targets.length >= 2, run: ledAlarm },
  { id: 'breakout', events: { brilliant: 4, great: 2, royalFork: 2, comeback: 2 }, run: breakout },
  { id: 'laser', events: { bigCapture: 3, queenCapture: 3, sacrifice: 1 }, when: (c) => !!c.victimTex, run: laser },
  { id: 'floatIsolate', events: { sacrifice: 4, brilliant: 3, great: 1 }, run: floatIsolate },
  { id: 'vengeance', events: { bigCapture: 2, queenCapture: 2, capture: 1, check: 1, comeback: 3 }, pieces: ['n', 'r', 'b', 'q'], run: vengeance },
  { id: 'omen', events: { check: 2, discovered: 2, mate: 1, blunder: 2 }, run: omen },
  { id: 'inkDream', events: { sacrifice: 3, great: 2, comeback: 2, castle: 1 }, run: inkDream },
  { id: 'spaceBreakup', events: { fork: 2, royalFork: 3, brilliant: 3, comeback: 1 }, run: spaceBreakup },
  { id: 'triptych', events: { fork: 4, royalFork: 4 }, when: (c) => c.targets.length >= 2, run: triptych },
  { id: 'heartMonitor', events: { mate: 3, check: 2, discovered: 1 }, run: heartMonitor },
  { id: 'rewind', events: { blunder: 5 }, run: rewind },
  { id: 'coronation', events: { promotion: 4 }, when: (c) => !!c.facts.promotion, run: coronation },
  { id: 'ghostPassant', events: { enPassant: 6 }, run: ghostPassant },
];

void cloudTexture;
void flowerTexture;
void sliceSprite;
void chance;
