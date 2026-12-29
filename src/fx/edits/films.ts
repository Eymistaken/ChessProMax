/** Short, beat-driven cutaways. All actors use the current set and position. */
import { Container, Graphics, Sprite } from 'pixi.js';
import { EyeRig } from '../eyes.ts';
import { clock, E, lerp, rand } from '../tween.ts';
import { blossom, cloudTexture, cut, cutRoot, fullRect, glowSprite, heroSprite, heroUnit, lightningPath, moonTexture, petalTexture, pieceSetOf, sliceSprite } from './craft.ts';
import { onStage } from './cine.ts';
import { galaxy } from './films3dB.ts';
import { moonPetals } from './films3dC.ts';
import type { EditCtx, Signature } from './types.ts';

const unit = (x: number) => Math.max(0, Math.min(1, x));

function light(root: Container, x: number, y: number, size: number, color: number, alpha: number) {
  const s = root.addChild(glowSprite(color, size, alpha, 1.6));
  s.position.set(x, y);
  return s;
}

/** Layers of mist at different distances. The clouds pan more slowly than the foreground. */
function sky(c: EditCtx, root: Container, color: number) {
  const { W, H, quality } = c.fx;
  root.addChild(fullRect(c.fx, 0x060511));
  const halo = light(root, W / 2, H * 0.52, Math.max(W, H) * 1.35, color, 0.58);
  const stars = root.addChild(new Graphics());
  if (c.fx.on.particles) {
    for (let i = 0; i < 70 * (1 + quality); i++) {
      stars.circle(rand(0, W), rand(0, H), rand(0.3, 1.5)).fill({ color: 0xffedff, alpha: rand(0.14, 0.75) });
    }
  }
  const clouds = Array.from({ length: 4 + quality }, (_, i) => {
    const s = root.addChild(new Sprite(cloudTexture(256, i + 1)));
    s.anchor.set(0.5);
    s.width = Math.max(W * 0.87, H * 0.65);
    s.height = s.width * 0.5;
    s.tint = color;
    s.alpha = 0.32;
    s.blendMode = 'add';
    s.rotation = -0.28;
    s.y = H * (0.25 + (i % 3) * 0.24);
    return s;
  });
  return (t: number) => {
    stars.y = -H * 0.06 * t;
    halo.alpha = 0.45 + 0.14 * Math.sin(t * 5);
    clouds.forEach((s, i) => { s.x = W * (i % 2 ? 0.94 - t * 0.24 : 0.07 + t * 0.24); });
  };
}

function burst(c: EditCtx, x: number, y: number, color: number) {
  const { fx } = c;
  if (!fx.on.particles) return;
  const u = heroUnit(fx);
  fx.sp.emit({ shape: 'spark', x, y, count: 18 + 14 * fx.quality, speed: [0.28 * u, 1.4 * u], life: [220, 750],
    size: [0.45, 1], endSize: 0.1, colors: [0xffffff, color], drag: 2, gravity: u * 0.3, align: true, stretch: 2 });
}

/** A blink past the king, a lingering cut, then a slow-motion split. */
export async function silhouetteDuel(c: EditCtx): Promise<void> {
  const { fx } = c;
  const { W, H } = fx;
  const u = heroUnit(fx);
  const { root, done } = cutRoot(fx);
  const drift = sky(c, root, 0xc51032);
  const x = W * 0.48, y = H * 0.5;
  const angle = -Math.atan(0.33 * u / W);
  const lineY = (px: number) => y + (px - x) * Math.tan(angle);
  const disk = root.addChild(heroSprite(moonTexture(), u * 0.63));
  disk.position.set(x, y);
  disk.tint = 0xff7663;
  const mist = light(root, x, y, u * 1.14, 0xff3a17, 0.6);
  const h = Math.min(W * 0.37, H * 0.41);
  const king = sliceSprite(c.enemyKingTex, h, angle);
  king.root.position.set(x, y);
  for (const half of [king.a, king.b]) {
    for (const child of half.children) if (child instanceof Sprite) child.tint = 0x200c22;
  }
  root.addChild(king.root);
  const start = W * 0.21;
  const end = Math.min(W * 0.79, W * 0.91 - h * 0.48);
  const speed = root.addChild(new Graphics());
  speed.rotation = angle;
  speed.position.set(x, y);
  for (let i = 0; i < 66; i++) {
    const a = rand(-W, W * 0.4), b = rand(-H * 0.6, H * 0.6);
    speed.poly([a, b, a + W * rand(0.09, 0.53), b, a, b + u * rand(0.001, 0.009)])
      .fill({ color: i % 2 ? 0xffc9a4 : 0x140414, alpha: rand(0.18, 0.73) });
  }
  speed.alpha = 0;
  const ghosts = Array.from({ length: 6 }, () => {
    const echo = root.addChild(heroSprite(c.heroTex, h * 0.88));
    echo.blendMode = 'add';
    echo.tint = 0xff384c;
    echo.alpha = 0;
    return echo;
  });
  const aura = light(root, start, lineY(start), h * 1.8, 0xff4951, 0.4);
  const hero = root.addChild(heroSprite(c.heroTex, h * 0.88));
  hero.position.set(start, lineY(start));
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, 0xff3939, h * 0.045);
  const seam = root.addChildAt(new Container(), root.getChildIndex(aura));
  seam.position.set(x, y);
  seam.rotation = angle;
  light(seam, 0, 0, W * 2, 0xff2c22, 1).height = u * 0.17;
  light(seam, 0, 0, W * 2, 0xffdfc6, 1).height = u * 0.045;
  seam.addChild(new Graphics().poly([-W, 0, 0, -u * 0.005, W, 0, 0, u * 0.005]).fill(0xffffff));
  seam.alpha = 0;
  const pose = (px: number, lean: number, time: number) => {
    hero.position.set(px, lineY(px));
    hero.rotation = lean;
    aura.position.copyFrom(hero.position);
    eyes.update(unit(time * 2.2), time);
    drift(time * 0.5);
  };
  // Leave the attacker's silhouette at the launch point. The remaining echoes
  // are exposure streaks along the cut, never intermediate poses of the hero.
  const launch = start - W * 0.04;
  ghosts.forEach((g, i) => {
    const t = i / ghosts.length;
    g.x = lerp(launch, end, t);
    g.y = lineY(g.x);
    g.rotation = i === 0 ? -0.2 : 0.58;
    g.scale.x *= i === 0 ? 1 : 1.45;
    g.tint = i === 0 ? 0xffb78a : 0xff384c;
  });
  const sparks = Array.from({ length: fx.on.particles ? 18 + fx.quality * 10 : 0 }, (_, i) => {
    const s = root.addChild(new Graphics());
    const size = rand(0.004, 0.018) * u;
    s.poly([0, -size, size * 0.42, size * 0.7, -size * 0.33, size]).fill(i % 3 ? 0xffc180 : 0xff492b);
    s.alpha = 0;
    return { s, dx: rand(-0.46, 0.46), dy: rand(-0.39, 0.12), spin: rand(-6, 6) };
  });
  const glint = light(seam, 0, 0, h * 0.45, 0xfff1ce, 0);
  // A pressure wave trails the landing, perpendicular to the cut.
  const wake = root.addChildAt(new Graphics(), root.getChildIndex(aura));
  wake.position.set(end - h * 0.28, lineY(end - h * 0.28));
  wake.rotation = angle;
  wake.ellipse(0, 0, h * 0.16, h * 0.71).stroke({ width: u * 0.005, color: 0xffecd1 });
  wake.ellipse(0, 0, h * 0.19, h * 0.82).stroke({ width: u * 0.002, color: 0xff8962 });
  wake.alpha = 0;
  try {
    await cut(fx, root, async () => {
      fx.sfx('whip', { gain: 0.74, rate: 1.25, delay: 135 });
      await clock.anim(280, k => {
        pose(lerp(start, launch, k), -0.2 * k, k * 0.42);
        disk.scale.set((u / disk.texture.height) * (0.63 + k * 0.04));
        aura.alpha = 0.32 + k * 0.5;
        speed.alpha = 0.32 * k ** 4;
      }, E.inQuad);

      // One hard cut, including at low frame rates. The king stays whole for
      // a beat after the attacker has already landed on the opposite side.
      pose(end, 0.42, 0.46);
      speed.alpha = seam.alpha = 1;
      seam.scale.y = 1.45;
      ghosts.forEach((g, i) => { g.alpha = i === 0 ? 0.78 : 0.36; });
      fx.sfx('slash', { gain: 1, rate: 1.15 });
      void fx.flash(0xffecd1, 0.28, 55);
      await clock.anim(310, t => {
        const brake = E.outQuart(t);
        wake.alpha = 0.86 * (1 - t) ** 3;
        wake.scale.set(0.26 + brake * 1.36);
        speed.alpha = 1 - unit(t * 2.6);
        speed.x = x + W * 0.24 * brake;
        pose(end + W * 0.025 * brake, 0.42 - 0.52 * brake, 0.46 + 0.22 * brake);
        ghosts.forEach((g, i) => {
          const fade = unit(t * 1.6 - i * 0.1);
          g.alpha = (i === 0 ? 0.78 : 0.36) * (1 - fade) ** 2;
        });
        seam.scale.y = 1.45 - 1.33 * brake;
        glint.x = h * (t - 0.5);
        glint.alpha = Math.sin(Math.PI * t);
        aura.alpha = 0.82 - brake * 0.37;
      }, E.linear);

      fx.sfx('sub-drop', { gain: 0.85 });
      fx.sfx('glass', { gain: 0.42, rate: 0.74 });
      // Decelerate the halves, embers and attacker together. Keep the camera
      // pushing in through the final hold without slowing the game clock.
      root.pivot.set(x, y);
      root.position.set(x, y);
      await clock.anim(1080, t => {
        const k = 0.72 * E.outCubic(t) + 0.28 * t;
        root.scale.set(1 + 0.072 * E.outSine(t));
        king.a.position.set(-h * 0.21 * k, h * (0.07 * k + 0.38 * k * k));
        king.b.position.set(h * 0.11 * k, h * (-0.46 * k + 0.26 * k * k));
        king.a.rotation = -0.49 * k;
        king.b.rotation = 0.31 * k;
        seam.alpha = 1 - unit(t * 2.5);
        seam.scale.y = 0.12 + 0.82 * k;
        mist.alpha = 1 - 0.68 * k;
        pose(end + W * (0.025 + 0.012 * k), -0.1 + 0.13 * k, 0.68 + 0.35 * k);
        for (const { s, dx, dy, spin } of sparks) {
          s.position.set(x + u * dx * k, y + u * (dy * k + 0.21 * k * k));
          s.rotation = spin * k;
          s.alpha = 1 - t ** 3;
        }
      }, E.linear);
    }, 'hard', 0xffe3c0);
  } finally {
    eyes.destroy();
    done();
  }
}

/** Use just the fork motif. Other motifs on the same move can name unrelated squares. */
function forkTargets(c: EditCtx) {
  const fork = c.facts.motifs.find(m => ['fork', 'royal-fork', 'family-fork'].includes(m.type));
  return (fork?.targets ?? []).filter(sq => {
    const piece = c.board.pieces.get(sq);
    return piece && piece.color !== c.mover;
  }).sort((a, b) => c.fx.center(a).x - c.fx.center(b).x);
}

/** A cyan rift opens in the board. The knight falls through, strikes each
 * target in turn, and the camera dives back to the real squares. */
async function galacticFork(c: EditCtx): Promise<void> {
  const { fx } = c;
  const { W, H } = fx;
  const u = Math.min(W, H);
  const targets = forkTargets(c);
  if (targets.length < 2) return;
  const { root, done } = cutRoot(fx);
  const drift = sky(c, root, 0x5435c4);
  const x = W / 2, y = H * 0.57;
  const tiles = new Container();
  root.addChild(tiles);
  tiles.position.set(x, y);
  const shards = Array.from({ length: 32 }, (_, i) => {
    const s = tiles.addChild(new Graphics());
    const size = u * (0.04 + (i % 5) * 0.015);
    s.rect(-size / 2, -size / 2, size, size).fill(i % 2 ? 0x231c42 : 0x44448c)
      .stroke({ color: 0xb2cdff, alpha: 0.56, width: 1 });
    return { s, angle: i * 2.4, depth: 0.25 + (i % 8) / 8 };
  });
  const ring = root.addChild(new Container());
  ring.position.set(x, y);
  light(ring, 0, 0, u, 0x31caff, 0.86);
  ring.addChild(new Graphics().circle(0, 0, u * 0.21).fill(0x070417));
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    ring.addChild(new Graphics().arc(0, 0, u * (0.21 + i * 0.003), a, a + 0.8 + (i % 4) * 0.23)
      .stroke({ color: i % 2 ? 0x8a63ff : 0xccffff, width: u * (i % 3 ? 0.002 : 0.006) }));
  }
  const bolts = root.addChild(new Graphics());
  const actors = targets.map((sq, i) => {
    const v = c.board.pieces.get(sq)!;
    const group = root.addChild(new Container());
    const t = i / Math.max(1, targets.length - 1);
    const col = v.type === 'k' ? 0xff3245 : 0xffbd48;
    const size = Math.min(u * 0.23, W * 0.76 / targets.length);
    const halo = light(group, 0, 0, size * 2.5, col, 0.55);
    const piece = group.addChild(heroSprite(c.board.texHi(v.color, v.type), size));
    group.position.set(W * (0.18 + 0.64 * t), H * 0.28 - Math.sin(t * Math.PI) * u * 0.08);
    group.alpha = 0;
    return { group, halo, piece, sq, col };
  });
  const hero = root.addChild(heroSprite(c.heroTex, u * 0.36));
  hero.position.set(x, y);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), 'n', 0x47fbff, u * 0.018);
  try {
    await cut(fx, root, async () => {
      fx.sfx('riser', { gain: 0.65, hitIn: 2300 });
      let hit = -1;
      await clock.anim(2350, t => {
        drift(t);
        const emerge = E.outCubic(unit((t - 0.16) / 0.28));
        const exit = E.inCubic(unit((t - 0.81) / 0.19));
        ring.rotation = t * 5.6;
        ring.scale.set(E.outExpo(unit(t * 4)) + exit * 4);
        for (const { s, angle, depth } of shards) {
          const a = angle + t * depth;
          const r = (0.12 + depth * 0.48) * (1 + exit * 2 + 0.3 * emerge);
          s.position.set(Math.cos(a) * W * r, Math.sin(a) * H * r);
          s.rotation = a + t * 2;
          s.scale.set(depth, depth * Math.cos(a * 3));
        }
        hero.rotation = (emerge - 1) * 2.7 - 0.13;
        hero.scale.set(u * 0.36 / c.heroTex.height * emerge * (1 + exit * 3));
        hero.y = y + (1 - emerge) * u * 0.16 - Math.sin(t * 8) * u * 0.022;
        eyes.update(emerge * 1.1, t * 2.35);
        bolts.clear();
        actors.forEach(({ group, halo, piece, col }, i) => {
          const age = t - 0.42 - i * 0.27 / (actors.length - 1);
          group.alpha = unit((age + 0.15) * 9) * (1 - exit);
          group.scale.set(0.6 + 0.4 * E.outBack(unit((age + 0.15) * 7)));
          piece.rotation = Math.sin(i + t * 5) * 0.13;
          if (age < 0) return;
          if (hit < i) {
            hit = i;
            fx.sfx('zap', { gain: 0.65, rate: 0.9 + i * 0.15 });
            burst(c, group.x, group.y, col);
          }
          halo.alpha = 1 - unit(age * 8) * 0.37;
          if (age < 0.1) lightningPath(bolts, hero, group, 0xd6faff, u * 0.004, 0.13, 2);
          else bolts.moveTo(x, y).lineTo(group.x, group.y).stroke({ color: 0x8bceff, width: u * 0.002, alpha: 0.65 });
        });
      }, E.linear);
    }, 'hard', 0x8a7bff);
  } finally {
    eyes.destroy();
    done();
  }
  for (const { sq, col } of actors) void fx.squareFlash(sq, col, 580, 0.68);
  void fx.squareFlash(c.to, 0x27cbff, 580, 0.75);
  await fx.wait(320);
}

/** A blossom breaks in the moonlight. Its petals travel to the knight's
 * crown or, on a sacrifice, on to the piece left behind. */
async function moonGarden(c: EditCtx): Promise<void> {
  const { fx } = c;
  const { W, H } = fx;
  const u = Math.min(W, H);
  const { root, done } = cutRoot(fx);
  const sacrifice = c.event === 'sacrifice';
  const drift = sky(c, root, sacrifice ? 0x922452 : 0x4739ae);
  const x = W / 2, y = H * 0.47;
  const moon = root.addChild(heroSprite(moonTexture(), u * 0.63));
  moon.position.set(x, y);
  moon.tint = sacrifice ? 0xffb3bc : 0xb4bbff;
  const halo = light(root, x, y, u * 1.25, 0x896bff, 0.5);
  const hero = root.addChild(heroSprite(c.heroTex, u * 0.48));
  hero.position.set(x, y);
  const eyes = new EyeRig(root, hero, pieceSetOf(fx), c.heroType, sacrifice ? 0xff3f68 : 0x936aff, u * 0.022);
  const loved = root.addChild(heroSprite(c.lovedTex, u * 0.42));
  loved.position.set(x, y);
  loved.alpha = 0;
  const flower = blossom(u * 0.54);
  root.addChild(flower.root);
  const petals = Array.from({ length: fx.on.particles ? 16 + fx.quality * 12 : 0 }, (_, i) => {
    const p = root.addChild(heroSprite(petalTexture(), u * rand(0.014, 0.044)));
    return { p, a: i * 2.4, scale: p.scale.x, radius: rand(0.29, 0.7), delay: rand(0, 0.15) };
  });
  let struck = false;
  try {
    await cut(fx, root, async () => {
      fx.sfx('chime', { gain: 0.65 });
      fx.sfx('choir', { gain: 0.4 });
      await clock.anim(2750, t => {
        drift(t);
        const reveal = E.inOutCubic(unit((t - 0.25) / 0.25));
        const pass = E.inOutCubic(unit((t - 0.55) / 0.21));
        const fall = unit((t - 0.73) / 0.27);
        moon.alpha = reveal * 0.92;
        halo.alpha = 0.24 + 0.69 * Math.sin(t * Math.PI);
        hero.alpha = reveal * (sacrifice ? 1 - pass : 1);
        hero.rotation = (1 - reveal) * -0.65 + (sacrifice ? pass * 0.6 : 0);
        hero.y = y + u * (0.26 * (1 - reveal) + (sacrifice ? pass * 0.25 : -t * 0.02));
        eyes.update(hero.alpha * unit((t - 0.42) * 14), t * 2.75);
        if (sacrifice) loved.alpha = pass;
        flower.open(unit(t / 0.28));
        flower.root.scale.set(1 - 0.76 * reveal - 0.08 * fall);
        flower.root.rotation = t * 1.5;
        flower.root.position.set(x + reveal * u * 0.115 + fall * u * 0.04, y - reveal * u * 0.115 + fall ** 2 * u * 0.45);
        if (!struck && t >= 0.33) {
          struck = true;
          fx.sfx('sub-drop', { gain: 0.72 });
          burst(c, x, y, 0xff64ab);
          void fx.flash(0xe3ceff, 0.42, 150);
        }
        for (const { p, a, radius, scale, delay } of petals) {
          const k = unit((t - 0.24 - delay) * 1.7);
          const r = u * radius * E.outCubic(k);
          p.alpha = Math.sin(Math.PI * k);
          p.position.set(x + Math.cos(a + k) * r, y + Math.sin(a + k) * r + k * k * u * 0.31);
          p.rotation = a + k * 6;
          p.scale.set(scale, scale * Math.cos(a + k * 9));
        }
      }, E.linear);
    }, 'hard', 0xb8ccff);
  } finally {
    eyes.destroy();
    done();
  }
}

export const FILMS: Signature[] = [
  { id: 'galacticFork', events: { fork: 16, royalFork: 22, sacrifice: 14 }, when: c => c.heroType === 'n' && forkTargets(c).length >= 2, run: onStage(galaxy, galacticFork, { how: 'none' }) },
  { id: 'knightmare', events: { check: 8, royalFork: 6, bigCapture: 7, queenCapture: 9, brilliant: 10, mate: 8 }, when: c => c.heroType === 'n', run: onStage(moonPetals, moonGarden, { light: 0xb8ccff }) },
  { id: 'lastPetal', events: { sacrifice: 14 }, when: c => c.heroType !== 'k', run: onStage(moonPetals, moonGarden, { light: 0xb8ccff }) },
];
