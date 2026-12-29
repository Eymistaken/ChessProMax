/**
 * Scenes on the 3D stage, part three: a flower, a comet, a black hole, embers
 * under the skin, and the two that explain the board: the line that ends at
 * the king and the squares he cannot go to.
 */
import { Chess } from 'chess.js';
import { SKY_HOLE, SKY_MOON, SKY_SMOKE, SKY_SPACE } from '../solid3d/scene.ts';
import { BLOOD, Flower, PALE, petalArt, ROSE, type FlowerColors } from '../solid3d/flora.ts';
import { E, chance, clock, pick, rand } from '../tween.ts';
import { destroyGrab, grabWorld, kingRing, lineBetween } from './craft.ts';
import { add, along, axisAngle, BEAM, BLADE, deg, DUST, euler, lin, mix, mixV, norm, qmul, qturn, ramp, rotate, scale, soft, STREAK, sub, unit, type Actor, type Cine, type Glow, type Stander, type Vec3 } from './cine.ts';
import { between, mixHex, swoop, throughGlass } from './films3dB.ts';

/** A flower on the stage, with the light in its heart. */
function flower(k: Cine, colors: FlowerColors, size: number): { f: Flower; heart: Glow; set(open: number, light: number): void } {
  const f = new Flower(k.s, k.shot.leaf(petalArt(colors)), { size, sparse: k.fx.quality === 0 });
  const heart = k.light([0, 0, 0], 0xffb060, 0, size * 0.42);
  const gold = lin(0xffc868);
  const seeds = Array.from({ length: k.fx.quality === 0 ? 8 : 18 }, (_, i) => {
    const a = i * 2.4, r = 0.028 * Math.sqrt(i + 0.6);
    const p = { at: [0, 0, 0] as Vec3, size: size * rand(0.02, 0.034), kind: DUST, color: gold, level: 0, turn: 0 };
    k.s.motes.pins.push(p);
    return { p, from: [Math.cos(a) * r, Math.sin(a) * r, 0.2 + 0.05 * Math.cos(i)] as Vec3 };
  });
  return {
    f,
    heart,
    set: (open, light) => {
      f.open(open, Math.sin(k.s.time * 1.7));
      const up = rotate(f.turn, [0, 0, 1]);
      heart.at = add(f.at, scale(up, size * 0.24));
      heart.color = scale(lin(0xffa04a), light);
      f.ember(0xff7a4a, 0.1 * light);
      for (const q of seeds) {
        q.p.at = add(f.at, scale(rotate(f.turn, q.from), size * (0.5 + 0.5 * open)));
        q.p.level = 0.9 * light * unit(open * 2 - 0.4);
      }
    },
  };
}

// ---------------------------------------------------------------------
// 1. Blossom: a flower opens in the dark, the camera dives into its heart
//    and comes out on the hero, petals coming down around it.
// ---------------------------------------------------------------------

export async function blossoming(k: Cine): Promise<void> {
  const { fx, c } = k;
  const colors = pick([ROSE, PALE, BLOOD]);
  const tint = colors === PALE ? 0xb58cff : colors === BLOOD ? 0xff3a4a : 0xff5aa8;
  let { s } = k;
  s.floor = null;
  s.sky.a = lin(mixHex(0x5a5a68, tint, 0.3), 0.1);
  s.sky.b = lin(tint, 0.04);
  s.fog.density = 0;
  const fl = flower(k, colors, 1.15);
  s.key = { at: [-3, 3.6, 4.4], to: [0, 0, 0], color: lin(0xfff0f6, 0), inner: 10, outer: 22, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.5, -0.6]), color: lin(tint, 1.2) }, { dir: norm([0.8, -0.3, -0.5]), color: lin(0x7a5cff, 0.9) }];
  s.camera.fov = 15;
  s.camera.blur = 0.34;
  k.dust([0xffffff, tint], { count: 30, at: [0, 0, 1.2], box: [2, 1.4, 1.4], light: 1 });
  fx.sfx('choir', { gain: 0.5 });
  fx.sfx('chime', { gain: 0.5 });
  const spin = chance(0.5) ? 1 : -1;
  await k.run(1500, (_, t) => {
    fl.f.turn = euler(deg(mix(-24, -4, t)), deg(mix(-34, -6, E.outSine(t))), spin * mix(0, 0.9, t));
    fl.set(E.inOutSine(unit(t * 1.12)), 0.5 + 1.7 * soft(t, 0.3, 1));
    s.key.color = lin(0xfff0f6, 1.35 * soft(t, 0, 0.45));
    // Slowly nearer, and then right into its heart.
    const dive = E.inCubic(ramp(t, 0.76, 1));
    s.camera.eye = mixV([0.5 * (1 - t), 0.2, mix(6.4, 5, t)], add(fl.f.at, [0, 0, 0.5]), dive * 0.94);
    s.camera.at = [0, 0, 0];
    s.camera.roll = spin * deg(mix(-6, 8, t) + 26 * dive);
    s.lens.rush = [0.5, 0.5, 0.42 * dive];
    s.lens.veil = [1, 0.93, 0.86, Math.pow(dive, 3)];
    s.camera.blur = 0.34 * (1 - dive);
  });
  s = k.next();
  s.floor = null;
  s.fog.density = 0;
  s.sky.a = lin(mixHex(0x5a5a68, tint, 0.35), 0.055);
  s.sky.b = lin(tint, 0.035);
  const a = k.hero({ size: 2 });
  a.at = [0, 0, 0];
  s.key = { at: [-3, 3.4, 4.6], to: [0, 0, 0], color: lin(0xfff4f8, 0.9), inner: 10, outer: 20, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.6, -0.5]), color: lin(tint, 2.6) }, { dir: norm([0.8, 0.1, -0.5]), color: lin(0x8a6cff, 1.6) }];
  // The flower stays with it, at the edge of its head.
  const small = flower(k, colors, 0.33);
  const high = a.model.box.top * 0.56;
  let beside = a.model.box.right;
  while (beside > 0.05 && !k.fx.studio.solid(c.mover, c.heroType)!.covers(beside, high)) beside -= 0.02;
  const eyes = k.eyes(a, c.mover, c.heroType, c.eye, { size: 0.26, light: 0.5 });
  s.camera.fov = 15;
  s.camera.blur = 0.36;
  fx.sfx('sub-drop', { gain: 0.8 });
  fx.sfx('sparkle', { gain: 0.5 });
  k.hit(0.6);
  void k.veil(0xffeedd, 0.95, 380);
  const petal = [Number('0x' + colors.petal.slice(1)), Number('0x' + colors.rim.slice(1))];
  k.petals(26, petal, { at: [0, 0.2, 1], box: [2.4, 1.4, 1.6], light: 0.75 });
  k.petals(7, petal, { at: [0.3, 0.4, 3.4], box: [1.3, 0.8, 0.5], size: [0.05, 0.1], light: 0.5 });
  k.dust([0xffffff, tint], { count: 24, at: [0, 0, 1], box: [2, 1.4, 1.4] });
  const words = (async () => {
    await k.wait(420);
    await k.card({ title: pick(['IN FULL BLOOM', 'BEAUTIFUL.', 'BORN FOR THIS', 'IT BLOOMS.']) }, { style: 'noir', hold: 820, accent: tint });
  })();
  let fell = 0;
  await k.run(1750, (_, t) => {
    a.turn = euler(deg(mix(-34, 16, E.outCubic(t))), deg(3), deg(mix(4, -2, t)));
    small.f.at = a.point(beside - 0.02, high, 1.9);
    small.f.turn = qturn(a.turn, [0, 0, 1], 0.4 + 0.3 * t);
    small.set(E.outBack(unit(t * 2.4)), 1.1);
    eyes.set(soft(t, 0.2, 0.26) * (1 + Math.exp(-Math.max(0, t - 0.24) * 14)) * 0.8);
    fell += clock.lastScaledDt;
    if (fell > 120) {
      fell = 0;
      k.petals(2, petal, { at: [rand(-1, 1.6), 1.7, rand(0, 1.8)], box: [0.4, 0.1, 0.3], light: 0.75 });
    }
    s.camera.orbit([0, 0.02, 0], mix(-7, 6, t), mix(-3, 5, t), mix(6.2, 5.4, E.outCubic(t)));
    s.camera.roll = spin * deg(mix(9, -2, E.outCubic(t)));
  });
  await words;
}

// ---------------------------------------------------------------------
// 2. Moon garden: a blossom breaks in the moonlight. Its petals fly to the
//    knight; or, on a sacrifice, the piece itself turns into petals that find
//    their way to the one it was given for.
// ---------------------------------------------------------------------

export async function moonPetals(k: Cine): Promise<void> {
  const { fx, c } = k;
  const gift = c.event === 'sacrifice';
  const tint = gift ? 0xff4a78 : 0xa27aff;
  const colors = gift ? BLOOD : ROSE;
  const petal = gift ? [0xff2a50, 0xffa0b4, 0xd0143c] : [0xff4a9a, 0xffd0ea, 0xc060ff];
  let { s } = k;
  const night = (size: number) => {
    s.floor = null;
    s.fog.density = 0;
    s.sky = { mode: SKY_MOON, a: lin(gift ? 0x3a1828 : 0x33285a, 0.5), b: lin(gift ? 0xffc4cc : 0xd8ccff), c: lin(0xffffff), smoke: 1, stars: 0.6, light: 0.85, extra: 1, sun: [0, 0.02, -1], size, horizon: 0 };
    s.ambient = { sky: lin(0x5a4a7a, 0.14), ground: lin(0x2a2038, 0.08) };
    s.lens.vignette = 0.9;
  };
  night(0.23);
  s.key = { at: [-2.4, 3.4, 4.6], to: [0, 0, 0], color: lin(0xffeef8, 1.1), inner: 10, outer: 20, soft: 3 };
  s.rims = [{ dir: norm([0, 0.5, -0.85]), color: lin(0xffe6f4, 2) }, { dir: norm([0.8, -0.2, -0.5]), color: lin(tint, 1.4) }];
  const fl = flower(k, colors, 1);
  s.camera.fov = 16;
  s.camera.blur = 0.2;
  fx.sfx('choir', { gain: 0.45 });
  fx.sfx('wind', { gain: 0.45 });
  fx.sfx('riser', { gain: 0.3, hitIn: 1000 });
  const spin = chance(0.5) ? 1 : -1;
  await k.run(1000, (_, t) => {
    fl.f.turn = euler(deg(spin * mix(-30, -6, t)), deg(mix(-30, -10, t)), spin * mix(0, 0.7, t));
    fl.set(E.inOutSine(unit(t * 1.15)), 0.5 + 1.2 * t);
    s.camera.orbit([0, 0, 0], mix(-4, 3, t), mix(-4, 2, t), mix(6.4, 5.4, E.inOutSine(t)));
    s.camera.roll = deg(spin * mix(5, 0, t));
  });
  // It lets go of everything at once.
  fx.sfx('sub-drop', { gain: 0.8 });
  fx.sfx('sparkle', { gain: 0.6 });
  k.hit(0.7);
  void k.veil(mixHex(tint, 0xffffff, 0.6), 0.55, 240);
  fl.f.drop(1, [0, 0.25, 0.5], 2.3);
  k.petals(34, petal, { at: [0, 0, 0.3], box: [0.5, 0.5, 0.3], wind: [0, 0.3, 1], light: 0.8, life: [1.6, 3.2] });
  const a = k.hero({ size: 2.05 });
  a.at = [0, -0.04, -0.25];
  a.tint = [0.2, 0.2, 0.3];
  a.side = a.back = 1;
  const eyes = k.eyes(a, c.mover, c.heroType, gift ? 0xff4a6a : 0xb48aff, { size: 0.32, light: 1.1 });
  k.always((dt) => fl.f.update(dt, [Math.sin(s.time * 0.9) * 0.7, 0.25, 0.1], 0.3));
  const title = gift ? pick(['THE LAST PETAL', 'GIVEN AWAY.', 'FOR YOU.', 'SHE WILL REMEMBER.']) : pick(['KNIGHTMARE', 'MOONLIT.', 'THE NIGHT GARDEN', 'IT CAME WITH THE MOON']);
  const words = (async () => {
    await k.wait(gift ? 900 : 560);
    await k.card({ chapter: gift ? 'SACRIFICE' : 'NIGHT FALLS', title }, { style: 'noir', hold: gift ? 1150 : 880, accent: tint, y: k.tall ? 0.8 : 0.88 });
  })();
  if (!gift) {
    await k.run(1900, (_, t) => {
      a.visible = true;
      // Out of the cloud of petals: at first only an outline before the moon.
      a.turn = euler(deg(spin * mix(-70, 12, E.outCubic(unit(t * 1.4)))), 0, deg(mix(6, -2, t)));
      a.size = mix(1.5, 2.05, E.outBack(unit(t * 2.2)));
      s.key.color = lin(0xffeef8, mix(1.1, 0.35, soft(t, 0, 0.3)));
      heartOut(fl, 1 - soft(t, 0, 0.25));
      eyes.set(soft(t, 0.26, 0.31) * (1 + 1.4 * Math.exp(-Math.max(0, t - 0.3) * 12)));
      // The petals circle it on a leaning ring: under it in front, over it behind.
      fl.f.shrink(mix(1, 0.42, soft(t, 0, 0.4)));
      fl.f.steer((p, i) => {
        const w = p.angle + s.time * (1.1 + (i % 5) * 0.12) * spin;
        const r = 1.25 + (i % 7) * 0.1;
        return { at: [Math.cos(w) * r, -Math.sin(w) * 0.62 + 0.09 * Math.sin(i * 3.7) + 0.05, Math.sin(w) * r * 0.8], k: 0.07 * soft(t, 0.03, 0.3) };
      });
      s.camera.orbit([0, 0, 0], mix(3, -4, t), mix(2, -2, t), mix(5.4, 5, E.outSine(t)) - 1.4 * E.inCubic(ramp(t, 0.86, 1)));
    });
  } else {
    // On the left it comes apart; on the right somebody is standing.
    const far = k.tall ? 0.8 : 1.35;
    const her = k.piece(c.mover, c.lovedType, { size: 1.35 });
    her.at = [far + 2.8, -0.12, -0.7];
    her.tint = [0.24, 0.22, 0.3];
    her.side = her.back = 1;
    const hers = k.eyes(her, c.mover, c.lovedType, 0xff9ab4, { size: 0.24, light: 0.9 });
    a.burnColor = lin(0xff4a78, 3);
    a.burnEdge = 0.05;
    let acc = 0;
    await k.run(2500, (_, t) => {
      const go = soft(t, 0.24, 0.72);
      a.turn = euler(deg(spin * mix(-60, 8, E.outCubic(unit(t * 1.7)))), 0, deg(mix(5, -3, t)));
      a.at = [mix(0, -far * 0.75, E.inOutSine(unit(t * 1.5))), -0.04, -0.25];
      s.key.color = lin(0xffeef8, mix(1.1, 0.4, soft(t, 0, 0.3)));
      heartOut(fl, 1 - soft(t, 0, 0.2));
      eyes.set(soft(t, 0.12, 0.16) * (1 - soft(t, 0.42, 0.6)));
      a.burn = go;
      acc += clock.lastScaledDt;
      if (go > 0.01 && go < 0.96 && acc > 26) {
        acc = 0;
        // What it was drifts over to her.
        const p = a.point(rand(-0.34, 0.34), rand(-0.42, 0.42), 1);
        k.petals(2, petal, { at: p, box: [0.05, 0.05, 0.05], wind: norm(add(sub(her.at, p), [0, rand(0.2, 0.9), rand(-0.2, 0.7)])), light: 0.85, life: [1.4, 2.6] });
      }
      her.at = [mix(far + 2.8, far * 0.72, E.outCubic(unit((t - 0.18) * 1.6))), -0.12, -0.7];
      her.turn = euler(deg(mix(-50, -14, E.outCubic(unit((t - 0.18) * 1.6)))));
      hers.set(soft(t, 0.68, 0.74) * (1 + Math.exp(-Math.max(0, t - 0.72) * 14)) * 0.8);
      fl.f.shrink(mix(1, 0.3, soft(t, 0, 0.45)));
      fl.f.steer((p, i) => {
        const w = p.angle + s.time * (1 + (i % 5) * 0.1);
        const r = 0.82 + (i % 6) * 0.07;
        return { at: add(her.at, [Math.cos(w) * r, -Math.sin(w) * 0.44 + 0.06 * Math.sin(i * 3.7), Math.sin(w) * r * 0.75]), k: 0.045 * soft(t, 0.2, 0.55) };
      });
      s.camera.orbit([mix(0, 0.16, soft(t, 0.2, 0.8)), 0, 0], mix(3, -5, t), mix(2, -1, t), mix(5.4, 5.9, E.inOutSine(t)));
    });
  }
  await words;
}

function heartOut(fl: ReturnType<typeof flower>, k: number): void {
  fl.heart.color = scale(lin(0xffa04a), 1.7 * k);
  fl.set(1, 0);
  fl.heart.color = scale(lin(0xffa04a), 1.7 * k);
}

// ---------------------------------------------------------------------
// 3. Comet: a red star crosses the sky behind the king; his shadow turns with
//    its light, and it comes down beyond the horizon.
// ---------------------------------------------------------------------

export async function comet(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const red = 0xff3a44;
  s.sky = { mode: SKY_SPACE, a: lin(0x6a1a2a, 0.1), b: lin(0x3a1c5a, 0.12), c: lin(0xffe2dc), smoke: 1, stars: 0.9, light: 0.35, extra: 1, sun: [0.2, 0.4, -1], size: 0.3, horizon: 0 };
  s.fog = { density: 0.045, start: 7 };
  s.floor!.pale = lin(0x5a4c50);
  s.floor!.deep = lin(0x0c0a0c);
  s.ambient = { sky: lin(0x4a3a4a, 0.12), ground: lin(0x1c1418, 0.08) };
  s.rims = [{ dir: norm([-0.3, 0.5, -0.8]), color: lin(red, 0.5) }, { dir: norm([0.7, 0.3, -0.6]), color: lin(0x8a90c8, 0.9) }];
  const a = k.king({ size: 1.5, yaw: 8 });
  const eyes = k.eyes(a, k.foe, 'k', red, { size: 0.2, light: 0.9 });
  k.smoke([0, 0.2, -2], 8, 0x3a2a30, { spread: [3.4, 0.15, 0.8], size: [0.8, 1.6], cover: 0.26, speed: [0.02, 0.12], life: [3.4, 5], rise: 0.01 });
  k.dust([0xffd0c8], { count: 22, at: [0, 0.8, 1], box: [2.2, 0.8, 1.4], light: 0.8 });
  const dir = chance(0.5) ? 1 : -1;
  const reach = k.tall ? 0.5 : 1;
  const p0: Vec3 = [-9.6 * dir * reach, k.tall ? 8.6 : 5.3, -14], p1: Vec3 = [7.8 * dir * reach, 0.4, -19];
  const at = (t: number): Vec3 => {
    const q = mixV(p0, p1, t);
    return [q[0], q[1] + 1.1 * Math.sin(Math.PI * Math.min(1, t)), q[2]];
  };
  const head = k.glowBall(p0, red, 1.7);
  const star = k.flare(p0, 0xffe2d8, 1.5);
  const tail = { points: [p0, p0] as Vec3[], width: (q: number) => 0.34 * Math.pow(q, 1.6), color: lin(red), light: ((q: number) => 3.4 * q * q) as (q: number) => number, kind: BEAM };
  const veil = { points: [p0, p0] as Vec3[], width: (q: number) => 0.9 * Math.pow(q, 0.8), color: lin(red), light: ((q: number) => 0.5 * q) as (q: number) => number, kind: BLADE };
  let flying = true;
  k.always(() => {
    if (flying) s.ribbons.list.push(veil, tail);
  });
  s.key = { at: p0, to: [0, 0.4, 0], color: lin(red, 0), inner: 26, outer: 42, soft: 2.2 };
  s.camera.fov = 15.5;
  s.camera.blur = 0.16;
  fx.sfx('reverse', { gain: 0.5, hitIn: 700 });
  fx.sfx('braam', { gain: 0.5, delay: 160 });
  fx.sfx('fire', { gain: 0.5, delay: 420 });
  const words = (async () => {
    await k.wait(700);
    await k.card({ title: pick(['AN OMEN.', 'THE SKY BLEEDS', 'IT BEGINS.', 'DOOM APPROACHES']) }, { style: 'noir', hold: 1050, accent: 0xff5a50 });
  })();
  await k.run(1450, (_, t) => {
    const q = 0.12 * t + 0.88 * Math.pow(t, 1.35);
    const h = at(q);
    head.at = star.at = h;
    head.level = 1.15 * soft(t, 0, 0.15);
    star.level = 1.5 * soft(t, 0, 0.15);
    const trail = Array.from({ length: 22 }, (_, i) => at(q - 0.3 * (1 - i / 21)));
    tail.points = trail;
    veil.points = trail;
    s.key.at = h;
    s.key.color = lin(red, 4.4 * soft(t, 0.02, 0.35) * (1 - 0.35 * t));
    s.rims[0].dir = norm(h);
    s.rims[0].color = lin(red, 1.4 + 2.4 * Math.sin(Math.PI * t));
    if (Math.random() < 0.8) s.motes.emit({ at: h, spread: 0.12, count: 2, kind: STREAK, dir: norm(sub(at(q - 0.05), h)), cone: 0.35, speed: [1, 4], life: [0.4, 1.1], size: [0.012, 0.03], colors: [0xffb8a0, red], light: 5, drag: 0.7, gravity: -0.8 });
    // He turns after it.
    a.turn = euler(deg(dir * mix(-16, 20, E.inOutSine(t))));
    eyes.set(0.5 * soft(t, 0.3, 0.4));
    s.camera.orbit([0, 0.92, 0], dir * mix(8, -3, t), mix(5, 3.4, t), mix(6.6, 6.1, t));
    s.camera.roll = deg(dir * mix(-4, 2, t));
  });
  // Beyond the horizon: light first, then the wind.
  flying = false;
  star.level = 0;
  fx.sfx('explosion', { gain: 0.9 });
  fx.sfx('sub-drop', { gain: 1 });
  k.hit(1);
  void k.veil(0xffd0c4, 0.7, 260);
  const ring = k.ring(p1[0] * 0.6, p1[2] * 0.8, red, 1.3);
  s.key.at = [p1[0], 1.6, p1[2]];
  s.lens.raysFrom = [p1[0], 0.4, p1[2]];
  let blown = false;
  await k.run(1350, (_, t) => {
    const on = Math.exp(-t * 2.6);
    head.at = [p1[0], 0.3, p1[2]];
    head.size = 5.5;
    head.level = 1.5 * on;
    s.key.color = lin(mixHex(red, 0xffc0a0, on), 11 * on + 0.8);
    s.rims[0].color = lin(red, 3 * on + 1.5);
    s.lens.rays = 0.8 * on;
    ring.radius = 26 * E.outSine(t);
    ring.level = 1.4 * (1 - t);
    if (!blown && t > 0.2) {
      blown = true;
      fx.sfx('wind', { gain: 0.7 });
      k.hit(0.6);
      s.motes.emit({ at: [p1[0] * 0.3, 0.3, -4], spread: [2.4, 0.3, 0.6], count: 70, kind: STREAK, dir: norm([-dir * 0.55, 0.1, 1]), cone: 0.24, speed: [5, 12], life: [0.5, 1.1], size: [0.006, 0.014], colors: [0xffa080, red], light: 4, drag: 0.5 });
      k.smoke([p1[0] * 0.2, 0.2, -3], 12, 0x4a2c2e, { spread: [2.6, 0.2, 0.6], size: [0.6, 1.3], cover: 0.3, speed: [1.2, 2.8], life: [1.2, 2] });
    }
    a.turn = euler(deg(dir * 20), deg(-5 * Math.exp(-Math.max(0, t - 0.2) * 5) * soft(t, 0.2, 0.26)), deg(-dir * 4 * soft(t, 0.2, 0.3) * Math.exp(-Math.max(0, t - 0.3) * 4)));
    eyes.set(0.5 + 0.7 * soft(t, 0.22, 0.28));
    s.camera.orbit([0, 0.92, 0], dir * mix(-3, -9, t), 3.4, mix(6.1, 5.5, E.outSine(t)));
    s.camera.roll = deg(dir * mix(2, 5, t));
  });
  await words;
}

// ---------------------------------------------------------------------
// 4. Swallowed: the taken piece comes apart on its way into a black hole.
// ---------------------------------------------------------------------

export async function swallowed(k: Cine): Promise<void> {
  const { s, fx } = k;
  const fire = 0xff8a34;
  const size = k.tall ? 0.105 : 0.115;
  s.floor = null;
  s.fog.density = 0;
  s.sky = { mode: SKY_HOLE, a: lin(0x1c2550, 0.3), b: lin(0xff7420), c: lin(0xffe6c8), smoke: 1, stars: 1, light: 0, extra: 1, sun: [0, 0.03, -1], size, horizon: 0 };
  s.ambient = { sky: lin(0x4a5480, 0.14), ground: lin(0x3a2418, 0.12) };
  s.rims = [{ dir: norm([-0.8, -0.2, -0.6]), color: lin(fire, 2.8) }, { dir: norm([0.5, 0.6, -0.6]), color: lin(0xffc890, 1.4) }];
  s.key = { at: [3, 3, 6], to: [0.4, 0.2, 0], color: lin(0xcfd8ff, 0.7), inner: 10, outer: 24, soft: 3 };
  const v = k.victim({ size: k.tall ? 1.1 : 1.3 });
  const start: Vec3 = k.tall ? [0.35, 0.95, 0.4] : [1.45, 0.55, 0.8];
  s.camera.fov = 16;
  s.camera.blur = 0.12;
  s.camera.at = [0, 0, 0];
  const hole: Vec3 = [0, 0.03 * 22, -16];
  // It ends in the moment the piece is gone.
  fx.sfx('stage-void', { gain: 0.95, hitIn: 2470 });
  fx.sfx('implode', { gain: 0.5 });
  fx.sfx('sub-drop', { gain: 0.6 });
  fx.audio.lowpass(700, 500);
  const spin = norm([0.4, 1, 0.3]);
  const pose = (t: number) => {
    v.at = mixV(start, add(start, [-0.35, -0.12, -0.7]), E.inQuad(t));
    v.turn = axisAngle(spin, -0.5 + 1.5 * t);
  };
  const cam = (t: number) => {
    s.camera.eye = [mix(0.7, -0.35, t), mix(-0.25, 0.2, t), mix(7, 6.2, t)];
    s.camera.roll = deg(mix(-9, 6, t));
  };
  await k.run(820, (_, t) => {
    s.sky.light = 0.85 * E.outCubic(t);
    s.sky.size = size * mix(0.55, 1, E.outCubic(t));
    pose(t);
    cam(t * 0.3);
    s.camera.jolt = Math.max(s.camera.jolt, 0.08 * t);
  });
  fx.sfx('glass-crack', { gain: 0.7, rate: 0.8 });
  fx.sfx('riser', { gain: 0.6, hitIn: 1500 });
  const words = (async () => {
    await k.wait(240);
    await k.card({ title: pick(['EVENT HORIZON', 'SWALLOWED WHOLE', 'GRAVITY WINS', 'NO WAY BACK']) }, { style: 'noir', hold: 1050, accent: fire });
  })();
  // Its fragments fall one after the other, the nearest first.
  const d = k.shot.debris(v.model, fx.quality === 0 ? 16 : 44);
  d.gravity = 0;
  v.debris = d;
  v.core = lin(0xff6a24, 2.4);
  pose(1);
  const at0 = v.at, turn0 = v.turn;
  v.at = [0, 0, 0];
  v.turn = [0, 0, 0, 1];
  const parts = new Map<number, { from: Vec3; wait: number; w: number; axis: Vec3; roll: number }>();
  d.scatter((p) => {
    const from = add(at0, rotate(turn0, [p.x * v.size, p.y * v.size, 0]));
    parts.set(p.index, { from, wait: 0.05 + 0.36 * unit((p.x + 0.5) * 0.7 + rand(0, 0.35)), w: rand(5.5, 7.5), axis: norm([rand(-1, 1), rand(-1, 1), rand(-1, 1)]), roll: rand(2, 7) });
    return {};
  });
  const threads = [0, 1, 2, 3].map((i) => ({ points: [start, start] as Vec3[], width: (q: number) => 0.03 * Math.sin(Math.PI * q), color: lin(fire), light: ((q: number) => 2.4 * q) as (q: number) => number, kind: BLADE, seed: i * 1.57 }));
  let pull = 0;
  /** Along the way in: around the axis to the hole, faster and narrower. */
  const way = (from: Vec3, u: number, w: number): Vec3 => {
    const e = u * u * (3 - 2 * u);
    const mid = mixV(from, hole, Math.pow(e, 1.7));
    const r0 = Math.hypot(from[0], from[1]);
    const a0 = Math.atan2(from[1], from[0]);
    const r = r0 * Math.pow(1 - e, 0.7) * (1 + 1.5 * e * (1 - e));
    const a = a0 - w * e * e;
    return [Math.cos(a) * r + hole[0] * e, Math.sin(a) * r * mix(1, 0.62, e) + hole[1] * e, mid[2]];
  };
  k.always(() => {
    for (const q of threads) if (pull > 0.02) s.ribbons.list.push({ ...q, light: (x: number) => 2.4 * x * pull });
  });
  await k.run(1650, (_, t) => {
    d.scatter((p) => {
      const o = parts.get(p.index)!;
      const u = unit((t - o.wait) / (0.98 - o.wait));
      const w = way(o.from, u, o.w);
      return {
        p: sub(scale(w, 1 / v.size), [p.x, p.y, 0]),
        q: u > 0 ? qmul(turn0, axisAngle(o.axis, o.roll * u)) : turn0,
        k: u > 0.9 ? 1 - (u - 0.9) * 10 : 1,
      };
    });
    v.heat = lin(0xffa860, 2.6);
    v.heatK = 0.85 * soft(t, 0.3, 0.95);
    pull = Math.sin(Math.PI * unit(t * 1.05));
    threads.forEach((q) => {
      q.points = Array.from({ length: 18 }, (_, i) => way(add(at0, [Math.cos(q.seed) * 0.35, Math.sin(q.seed) * 0.35, 0]), unit(t * 1.1 - 0.3 * (1 - i / 17)), 6.2 + q.seed));
    });
    if (Math.random() < 0.7) s.motes.emit({ at: way(at0, unit(t * 0.9), 6.5), spread: 0.2, count: 2, kind: STREAK, dir: norm(sub(hole, at0)), cone: 0.4, speed: [2, 6], life: [0.3, 0.9], size: [0.006, 0.016], colors: [0xffffff, 0xffb070], light: 5, drag: 0.2 });
    s.sky.light = 0.85 + 0.5 * t;
    s.sky.size = size * (1 + 0.1 * t);
    cam(0.3 + 0.7 * t);
    s.camera.jolt = Math.max(s.camera.jolt, 0.08 + 0.3 * t * t);
    s.lens.rush = [0.5, 0.5, 0.16 * E.inQuad(t)];
  });
  v.visible = false;
  fx.audio.openFilter(60);
  // It has had enough, and closes.
  fx.sfx('sub-drop', { gain: 1 });
  fx.sfx('explosion', { gain: 0.6, delay: 300 });
  await k.run(320, (_, t) => {
    s.sky.size = size * 1.1 * (1 - E.inBack(t) * 0.985);
    s.sky.light = 1.35 + 3 * t * t;
    s.lens.rush = [0.5, 0.5, 0.16 * (1 - t)];
  });
  s.lens.rush = [0.5, 0.5, 0];
  s.sky.light = 0;
  const flash = k.flare(hole, 0xffffff, 9);
  const glow = k.glowBall(hole, fire, 9);
  k.hit(1.1);
  void k.veil(0xfff0dc, 0.8, 300);
  await k.run(760, (_, t) => {
    flash.level = 3 * Math.exp(-t * 6);
    glow.level = 0.9 * Math.exp(-t * 3);
    cam(1);
  });
  await words;
}

// ---------------------------------------------------------------------
// 5. Breakout: through the glass of the screen, and it stays: before the
//    stars, its eyes light up.
// ---------------------------------------------------------------------

export async function breakOut(k: Cine): Promise<void> {
  const { fx, c } = k;
  const grab = grabWorld(fx);
  const cyan = c.accent;
  try {
    const { h, cam } = await throughGlass(k, grab, { tint: cyan });
    const { s } = k;
    const eyes = k.eyes(h, c.mover, c.heroType, c.eye, { size: 0.32, light: 0.8 });
    fx.sfx('sparkle', { gain: 0.6 });
    const words = k.card({ title: pick(['OUT OF THIS WORLD', 'BEYOND.', 'GALAXY BRAIN', 'COSMIC.']) }, { hold: 900, accent: cyan });
    const from = { eye: [...s.camera.eye] as Vec3, at: [...s.camera.at] as Vec3, roll: s.camera.roll };
    const turn = h.turn, at = h.at;
    await k.run(1300, (_, t) => {
      const q = E.inOutSine(t);
      h.turn = qturn(turn, [0.2, 1, 0], 0.5 * Math.sin(t * 1.6));
      h.at = add(at, [0, 0.05 * Math.sin(t * 3), 0]);
      eyes.set(soft(t, 0.03, 0.09) * (1 + 1.3 * Math.exp(-Math.max(0, t - 0.08) * 14)));
      s.camera.eye = mixV(from.eye, add(h.at, [-0.4, 0.05, cam - 2.4]), q);
      s.camera.at = mixV(from.at, h.at, q);
      s.camera.roll = mix(from.roll, deg(3), q);
    });
    await words;
  } finally {
    destroyGrab(grab);
  }
}

// ---------------------------------------------------------------------
// 6. Embers: very close to the eye, until the skin cracks and there is fire
//    underneath; then it stands in flames that turn from red to violet.
// ---------------------------------------------------------------------

export async function embers(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const tones = pick([[0xff3a24, 0xff2a78, 0x9a4cff], [0xff6a1c, 0xff2a3a, 0xc03cff]]).map((v) => lin(v));
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x5a4a50, 0.1);
  s.sky.b = lin(0x7a3a3a, 0.05);
  s.fog = { density: 0.085, start: 4.5 };
  const a = k.hero({ size: 1.75, yaw: 20 });
  a.tint = c.mover === 'w' ? [0.34, 0.32, 0.34] : [1, 1, 1];
  a.core = lin(0xff4a1a, 3.4);
  a.burnColor = lin(0xff6a24, 3.4);
  a.burnEdge = 0.045;
  s.key = { at: [-3.2, 3.6, 3.4], to: [0, 1, 0], color: lin(0xdfe6ff, 0.55), inner: 6, outer: 16, soft: 3 };
  s.rims = [{ dir: norm([-0.8, 0.4, -0.5]), color: lin(0xffc0b0, 1.2) }, { dir: norm([0.8, 0.2, -0.5]), color: lin(0xff4a30, 0.7) }];
  s.floor!.pale = lin(0x5c5458);
  const eyes = k.eyes(a, c.mover, c.heroType, 0xff5a34, { size: 0.24, light: 0.9 });
  const inside = k.light([0, 0.9, 0.9], 0xff4a24, 0, 1);
  const foot = k.light([0, 0.2, 0.7], 0xff4a24, 0, 0.9);
  s.pool = { x: 0, z: 0.05, radius: 1.3, level: 0, color: tones[0] };
  const e = eyes.at();
  const side = chance(0.5) ? 1 : -1;
  s.camera.fov = 13;
  s.camera.blur = 1.1;
  k.dust([0xffd0b8], { count: 24, at: [0, 1, 0.8], box: [1.4, 0.9, 1] });
  fx.audio.lowpass(600, 300);
  fx.sfx('heartbeat', { gain: 0.9 });
  fx.sfx('heartbeat', { gain: 0.9, delay: 520 });
  const ash = (n: number) => {
    const p = a.point(rand(-0.34, 0.34), rand(-0.3, 0.42), 1.1);
    s.motes.emit({ at: p, spread: 0.05, count: n, kind: STREAK, dir: [0, 1, 0.1], cone: 0.5, speed: [0.3, 1.3], life: [0.5, 1.3], size: [0.004, 0.009], colors: [0xffc070, 0xff5a24], light: 5, drag: 0.7, gravity: 0.5 });
  };
  await k.run(1040, (_, t) => {
    eyes.set(1.3 * soft(t, 0.24, 0.3) * (1 - 0.25 * Math.sin(t * 20)));
    a.burn = 0.3 * E.inQuad(ramp(t, 0.3, 1));
    inside.color = lin(0xff4a24, 0.9 * ramp(t, 0.3, 1));
    if (t > 0.35 && Math.random() < 0.6) ash(1);
    // Close enough to see the grain of the stone.
    s.camera.eye = add(e, [side * mix(1.2, 0.75, t), mix(0.1, -0.12, t), mix(2.5, 2.05, t)]);
    s.camera.at = add(e, [side * mix(0.18, 0.05, t), -0.05, 0]);
    s.camera.roll = deg(side * mix(-10, -4, t));
  });
  fx.audio.openFilter(40);
  fx.sfx('impact', { gain: 0.8 });
  fx.sfx('sub-drop', { gain: 0.9 });
  fx.sfx('stage-ignite', { gain: 0.9 });
  fx.sfx('braam', { gain: 0.5 });
  k.hit(1.1);
  void k.negative(60).then(() => k.drained(70));
  const fire = a.ignite({ power: 0, height: 0.7, outer: tones[0] });
  k.sparks([0, 0.9, 0.3], [0xffffff, 0xff8a4a, 0xff3a2a], 1.6);
  const words = (async () => {
    await k.wait(420);
    await k.card({ chapter: 'REVENGE', title: pick(['NOW I TAKE EVERYTHING', 'NO MORE MERCY', 'BLOOD FOR BLOOD', 'IT REMEMBERS.']) }, { hold: 820, accent: 0xff4a3a });
  })();
  await k.run(1750, (_, t) => {
    const heat = E.outCubic(unit(t / 0.16)) * (0.95 + 0.06 * Math.sin(s.time * 27));
    const col = along(tones, ramp(t, 0.14, 0.8));
    fire.power = heat;
    fire.outer = col;
    fire.height = mix(0.55, 0.9, soft(t, 0, 0.4));
    s.pool.color = col;
    s.pool.level = 0.8 * heat;
    foot.color = scale(col, 1.2 * heat);
    inside.color = scale(col, 0.35 * heat);
    a.burn = 0.3 + 0.05 * Math.sin(s.time * 3.1);
    a.core = mixV(lin(0xff4a1a, 3.4), scale(col, 3.2), ramp(t, 0.2, 0.9));
    a.burnColor = mixV(lin(0xff6a24, 3.4), scale(col, 3.4), ramp(t, 0.2, 0.9));
    eyes.set(1.1 + 0.9 * Math.exp(-t * 9));
    if (Math.random() < 0.8) ash(2);
    s.camera.fov = mix(13, 16, E.outCubic(unit(t * 2.4)));
    s.camera.orbit([0, 0.86, 0], side * mix(20, -4, E.outSine(t)), mix(-1, 7, t), mix(4.6, 6.3, E.outCubic(unit(t * 1.6))));
    s.camera.roll = deg(side * mix(-9, 3, E.outCubic(t)));
    s.camera.blur = 0.3;
  });
  await words;
}

// ---------------------------------------------------------------------
// 7. For the one: a row in the dark. The focus wanders from the loved one to
//    the one that threatens her, and then somebody else is there.
// ---------------------------------------------------------------------

const LOVE_LINES = [
  ['FOR LOVE', 'SACRIFICES ARE MADE'],
  ['NOT HER.', 'NEVER HER.'],
  ['IT CROSSED THE BOARD', 'FOR HER'],
  ['TOUCH HER', 'AND YOU FALL'],
  ['SOME VOWS', 'ARE KEPT IN BLOOD'],
];

export async function forTheOne(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const rose = 0xff6aa8, violet = 0xb07aff, red = 0xff2a2a;
  s.sky = { mode: SKY_MOON, a: lin(0x2c2244, 0.4), b: lin(0xe2d0ff), c: lin(0xffffff), smoke: 1, stars: 0.4, light: 0.55, extra: 1, sun: [0.42, 0.2, -1], size: 0.15, horizon: 0 };
  s.fog = { density: 0.05, start: 7 };
  s.floor!.pale = lin(0x5e5668);
  s.key.color = lin(0xe2dcff, 0.35);
  s.rims = [{ dir: norm([0.3, 0.6, -0.8]), color: lin(0xe2d0ff, 1.3) }, { dir: norm([-0.8, 0.3, -0.5]), color: lin(violet, 0.9) }];
  const lay = k.tall
    ? { hero: [-0.75, 2.4] as [number, number], foe: [0.18, -0.4] as [number, number], her: [0.72, -2.6] as [number, number] }
    : { hero: [-2.1, 1.5] as [number, number], foe: [0.35, -0.5] as [number, number], her: [2.35, -1.9] as [number, number] };
  const her = k.piece(c.mover, c.lovedType, { size: 1.25, at: lay.her, yaw: -18 });
  const foe = k.victim({ size: 1.4, at: lay.foe, yaw: 30 });
  const h = k.hero({ size: 1.45, at: lay.hero, yaw: 34 });
  const eyes = k.eyes(h, c.mover, c.heroType, violet, { size: 0.26, light: 0.7 });
  const his = k.eyes(foe, k.foe, c.victimType ?? 'k', red, { size: 0.22, light: 0.8 });
  const soft1 = k.light(add(her.at, [0.3, 0.5, 0.8]), rose, 0.9, 1.3);
  const hot = k.light(add(foe.at, [0.4, 0.3, -0.7]), red, 0, 1.4);
  const mine = k.light(add(h.at, [-0.5, 0.5, 0.9]), violet, 0, 1.2);
  k.petals(12, [0xff8ac0, 0xffd6ea], { at: add(her.at, [0, 0.6, 0]), box: [0.9, 0.7, 0.9], light: 0.7, life: [2, 4] });
  s.camera.fov = 16;
  s.camera.blur = 1.1;
  s.camera.hand = 0.005;
  const mid: Vec3 = [(lay.hero[0] + lay.her[0]) / 2, 0.6, (lay.hero[1] + lay.her[1]) / 2];
  const dist = k.tall ? 10 : 8.6;
  const far = (p: Actor) => Math.hypot(...sub(p.at, s.camera.eye));
  const view = (t: number) => {
    s.camera.orbit(mid, mix(-6, 9, t), mix(4.4, 6.5, t), dist * mix(1, 0.93, t));
  };
  fx.sfx('choir', { gain: 0.45 });
  fx.sfx('heartbeat', { gain: 0.7, delay: 520 });
  const [l1, l2] = pick(LOVE_LINES);
  const words = (async () => {
    await k.wait(260);
    await k.card({ chapter: l1, title: l2 }, { hold: 1500, accent: rose });
  })();
  view(0);
  let focus = far(her);
  s.camera.focus = focus;
  await k.run(1250, (_, t) => {
    view(t * 0.55);
    // Her, then what stands before her, then the one in front.
    const want = t < 0.36 ? far(her) : t < 0.72 ? far(foe) : far(h);
    focus += (want - focus) * Math.min(1, clock.lastScaledDt / 75);
    s.camera.focus = focus;
    hot.color = lin(red, 1.7 * soft(t, 0.34, 0.5));
    his.set(0.9 * soft(t, 0.42, 0.46));
    mine.color = lin(violet, 1.5 * soft(t, 0.68, 0.82));
    eyes.set(1.2 * soft(t, 0.76, 0.8) * (1 + Math.exp(-Math.max(0, t - 0.8) * 16)));
    foe.turn = euler(deg(mix(30, 40, t)));
  });
  // There in a quarter of a second.
  fx.sfx('whoosh', { gain: 0.8 });
  fx.sfx('zap', { gain: 0.5 });
  const p0 = h.at, p1 = add(foe.at, [0, 0.12, 0]);
  const trail = { points: [p0, p0] as Vec3[], width: (q: number) => 0.3 * q, color: lin(violet), light: 0 as number, kind: BLADE };
  k.always(() => trail.light > 0.01 && s.ribbons.list.push(trail));
  await k.run(230, (_, t) => {
    const q = E.inQuad(t);
    h.at = add(mixV(p0, p1, q), [0, 0.5 * Math.sin(Math.PI * q), 0]);
    h.turn = euler(deg(34 + 40 * q), 0, deg(-24 * Math.sin(Math.PI * q)));
    trail.points = Array.from({ length: 8 }, (_, i) => add(mixV(p0, p1, q * (i / 7)), [0, 0.5 * Math.sin(Math.PI * q * (i / 7)), 0]));
    trail.light = 2.6;
    s.camera.focus = mix(far(h), far(foe), q);
    s.camera.blur = mix(1.1, 0.4, q);
    view(0.55 + 0.05 * t);
  });
  fx.sfx('slash', { gain: 0.9 });
  fx.sfx('glass', { gain: 0.7 });
  fx.sfx('sub-drop', { gain: 0.8 });
  k.hit(1.1);
  void k.veil(0xffe2f2, 0.6, 180);
  void k.negative(50);
  const d = k.shot.debris(foe.model, fx.quality === 0 ? 14 : 36);
  const push = norm(sub(p1, p0));
  d.floor = foe.model.box.foot;
  d.burst([-0.1, 0, 0], 1.6, { up: 0.5, spin: 9, along: [push[0], 0.2, push[2]] });
  foe.debris = d;
  foe.core = lin(0xff3a3a, 2);
  k.sparks(foe.at, [0xffffff, violet, rose], 1.6);
  k.petals(40, [0xff5aa0, 0xffd6ea, 0xd090ff], { at: foe.at, box: [0.4, 0.5, 0.4], wind: [0.4, 0.5, 0.6], light: 0.8, life: [1.4, 3] });
  const land = mixV([foe.at[0], h.at[1], foe.at[2]], [her.at[0], h.at[1], her.at[2]], 0.56);
  const from = h.at;
  await k.run(1450, (_, t) => {
    const q = E.outCubic(unit(t * 1.7));
    const y = -h.model.box.foot * h.size;
    h.at = [mix(from[0], land[0], q), y + 0.34 * Math.sin(Math.PI * q) * (1 - q), mix(from[2], land[2], q) + 0.3 * q];
    h.turn = euler(deg(mix(74, 18, q)), 0, deg(-8 * (1 - q)));
    trail.light = 2.6 * (1 - unit(t * 4));
    foe.core = lin(0xff3a3a, 2 * (1 - soft(t, 0, 0.6)));
    hot.color = lin(red, 1.7 * (1 - soft(t, 0, 0.3)));
    his.set(0);
    mine.at = add(h.at, [-0.5, 0.5, 0.9]);
    eyes.set(1.2 - 0.6 * t);
    soft1.color = lin(rose, 0.9 + 1.5 * soft(t, 0.2, 0.6));
    her.turn = euler(deg(mix(-18, -36, E.inOutSine(t))));
    s.camera.focus = mix(far(foe), far(h), soft(t, 0, 0.3));
    s.camera.blur = mix(0.4, 0.8, t);
    view(0.6 + 0.4 * t);
  });
  await words;
}

// ---------------------------------------------------------------------
// 8. The line: from behind the attacker one sees what it sees; the squares
//    between light up, and it goes straight through.
// ---------------------------------------------------------------------

/** Hides what stands between the camera and what matters, for the whole way of the camera. */
function clearSight(k: Cine, all: Map<string, Stander>, ways: readonly [Vec3, Vec3][], keep: ReadonlySet<string>, wide = 0.62): void {
  for (const st of all.values()) {
    if (keep.has(st.sq)) continue;
    const p = k.square(st.sq);
    for (const [a, b] of ways) {
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const l2 = dx * dx + dz * dz || 1;
      const t = unit(((p.x - a[0]) * dx + (p.z - a[2]) * dz) / l2);
      if (Math.hypot(a[0] + dx * t - p.x, a[2] + dz * t - p.z) > wide) continue;
      st.actor.visible = false;
      break;
    }
  }
}

export async function straightThrough(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const mate = c.event === 'mate' || c.facts.isMate;
  const kingSq = c.enemyKingSq!;
  const red = 0xff241c;
  const all = k.position({ standing: true });
  const p = k.square(c.to), q = k.square(kingSq);
  const way = norm([q.x - p.x, 0, q.z - p.z]);
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  const yaw = (Math.atan2(way[0], way[2]) * 180) / Math.PI;
  const across: Vec3 = [way[2], 0, -way[0]];
  const side = chance(0.5) ? 1 : -1;
  boardDusk(k);
  // Everybody looks at the camera behind the attacker; the attacker looks ahead.
  for (const st of all.values()) st.rise(1, yaw + 180);
  const a = all.get(c.to)!, king = all.get(kingSq)!;
  const h = a.actor, v = king.actor;
  h.turn = euler(deg(yaw + 180 + side * 24));
  const between = lineBetween(c.to, kingSq);
  const lamps = [c.to, ...between].map((sq) => k.lamp(sq, red, 0, 0.5));
  const his = k.lamp(kingSq, red, 0, 0.8);
  const eyeAt = (back: number, up: number, off: number): Vec3 => add([p.x, up, p.z], add(scale(way, -back), scale(across, off * side)));
  const ways: [Vec3, Vec3][] = [[eyeAt(4.6, 0, 1.25), [q.x, 0, q.z]], [eyeAt(3.7, 0, 0.8), [q.x, 0, q.z]], [add([q.x, 0, q.z], add(scale(across, side * 3.4), scale(way, -1.6))), [q.x, 0, q.z]]];
  clearSight(k, all, ways, new Set([c.to, kingSq]));
  Object.assign(s.key, { at: [q.x - way[0] * 1.5 + across[0], 5.4, q.z - way[2] * 1.5 + across[2]], to: [q.x, 0.3, q.z], color: lin(0xffe2dc, 1), inner: 3, outer: 11 });
  s.rims = [{ dir: way, color: lin(red, 1.5) }, { dir: norm([across[0], 0.7, across[2]]), color: lin(0xd8dcff, 0.7) }];
  const near = k.light(add(h.at, [0, 0.3, 0]), red, 0, 0.9);
  const eyes = k.eyes(v, k.foe, 'k', 0xffffff, { size: 0.22, light: 0.4 });
  // A long lens: he is far away, and still there is nothing between them.
  s.camera.fov = k.tall ? 13 : 10.5;
  s.camera.blur = 1;
  const d0 = () => Math.hypot(...sub(h.at, s.camera.eye)), d1 = () => Math.hypot(...sub(v.at, s.camera.eye));
  fx.audio.duck(0.55, 140);
  fx.sfx('heartbeat', { gain: 0.9 });
  fx.sfx('charge', { gain: 0.5, delay: 380 });
  let ticks = 0;
  await k.run(1080, (_, t) => {
    s.camera.eye = eyeAt(mix(4.6, 3.7, E.inOutSine(t)), mix(1.7, 1.35, t), mix(1.25, 0.8, t));
    s.camera.at = add([p.x, 0.5, p.z], scale(way, len * 0.5));
    s.camera.roll = deg(side * mix(7, 2, t));
    // From its own back to what it sees.
    s.camera.focus = mix(d0(), d1(), E.inOutCubic(ramp(t, 0.24, 0.6)));
    lamps.forEach((l, i) => {
      const w = 0.42 + (0.4 * i) / lamps.length;
      l.level = t < w ? 0 : 0.8 + 0.6 * Math.exp(-(t - w) * 18);
      if (t >= w && ticks <= i) {
        ticks = i + 1;
        fx.sfx('tick', { gain: 0.45, rate: 0.9 + i * 0.12 });
      }
    });
    his.level = t < 0.86 ? 0 : 1.2 + 0.8 * Math.exp(-(t - 0.86) * 18);
    eyes.set(soft(t, 0.87, 0.89) * 0.9);
    near.color = lin(red, 1.1 * soft(t, 0.4, 0.8));
  });
  // Through.
  fx.sfx('whip', { gain: 0.9 });
  const trail = { points: [h.at, h.at] as Vec3[], width: (x: number) => 0.34 * x, color: lin(red), light: 0 as number, kind: BLADE };
  k.always(() => trail.light > 0.01 && s.ribbons.list.push(trail));
  const from = h.at;
  const run = mate ? len + 2.6 : len - 0.78;
  const eye0 = [...s.camera.eye] as Vec3, at0 = [...s.camera.at] as Vec3;
  const lean = norm([across[0], 0, across[2]]);
  let hit = false;
  const upright = h.turn;
  await k.run(mate ? 230 : 190, (_, t) => {
    const x = E.inQuad(t) * run;
    h.at = add(from, scale(way, x));
    h.turn = qturn(upright, lean, 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.1)));
    trail.points = Array.from({ length: 6 }, (_, i) => add(from, scale(way, x * (i / 5))));
    trail.light = 3.4;
    s.camera.at = mixV(at0, v.at, E.outQuad(t));
    s.camera.eye = add(eye0, scale(way, 0.9 * E.inQuad(t)));
    s.lens.rush = [0.5, 0.5, 0.3 * t];
    if (mate && !hit && x > len) {
      hit = true;
      fx.sfx('slash', { gain: 1 });
      k.hit(1);
    }
  });
  s.lens.rush = [0.5, 0.5, 0];
  fx.sfx(mate ? 'sub-drop' : 'impact', { gain: 0.95 });
  void k.negative(55);
  void k.veil(red, 0.5, 170);
  k.hit(1);
  k.sparks(v.at, [0xffffff, 0xff8a6a, red], mate ? 1.8 : 1.1, { dir: add(way, [0, 0.3, 0]), cone: 0.7 });
  const words = (async () => {
    await k.wait(320);
    await k.card({ chapter: mate ? 'THE END' : 'CHECK', title: mate ? pick(['CUT DOWN.', 'STRAIGHT THROUGH.', 'END OF THE LINE']) : pick(['IT SAW THE KING.', 'ONE STEP AWAY.', 'NOWHERE TO HIDE.']), line: c.facts.san }, { hold: 820, accent: 0xff4a3a });
  })();
  // From the side: what is left of him, or how close it was.
  const look: Vec3 = [q.x, 0.45, q.z];
  const eye1 = add(look, add(scale(across, side * 3.5), add(scale(way, -1.9), [0, 0.75, 0])));
  s.camera.fov = k.tall ? 19 : 15;
  // Under the flash he has turned toward us: the cut is seen from the front.
  v.turn = euler(Math.atan2(eye1[0] - q.x, eye1[2] - q.z) - deg(10 * side));
  s.key.to = [q.x, 0.4, q.z];
  Object.assign(s.key, { at: [eye1[0] * 0.6 + q.x * 0.4, 4.6, eye1[2] * 0.6 + q.z * 0.4], color: lin(0xfff0ec, 1.7), inner: 5, outer: 13 });
  if (mate) {
    const tilt = 0.42 * side;
    const n: [number, number] = [-Math.sin(tilt), Math.cos(tilt)];
    const base = s.add(v.model, { size: v.size, thick: v.thick });
    Object.assign(base, { at: v.at, turn: v.turn, bump: v.bump, rough: v.rough, tint: v.tint });
    v.cut = { nx: -n[0], ny: -n[1], c: -0.02 };
    base.cut = { nx: n[0], ny: n[1], c: 0.02 };
    const t0 = v.turn, y0 = v.at;
    eyes.set(0);
    await k.run(1500, (_, t) => {
      const e = E.outCubic(t);
      const f = E.inQuad(unit(t * 1.35));
      v.core = base.core = lin(red, mix(6, 0.8, soft(t, 0, 0.7)));
      const slide = rotate(t0, [Math.cos(tilt), Math.sin(tilt), 0]);
      v.at = add(y0, add(scale(slide, -side * 0.42 * e), [0, -0.5 * f, 0]));
      v.turn = qturn(t0, rotate(t0, [0, 0, 1]), side * 0.95 * f);
      trail.light = 3.4 * (1 - unit(t * 3));
      h.at = add(from, scale(way, run + 0.3 * e));
      his.level = 0.9 + 0.9 * Math.exp(-t * 8);
      lamps.forEach((l) => (l.level = 0.8 * (1 - soft(t, 0, 0.5))));
      s.camera.eye = mixV(add(eye1, scale(way, -0.4)), add(eye1, scale(way, 0.9)), E.outSine(t));
      s.camera.at = add(look, [0, -0.1 * e, 0]);
      s.camera.focus = null;
      s.camera.blur = 0.4;
      s.camera.roll = deg(side * mix(-6, 1, e));
    });
  } else {
    const t0 = v.turn;
    const stop = h.at;
    await k.run(1300, (_, t) => {
      trail.light = 3.4 * (1 - unit(t * 3));
      // It stands before him; the wind of it arrives a moment later.
      h.turn = qturn(upright, lean, -0.2 * Math.exp(-t * 7) * Math.cos(t * 20));
      h.at = add(stop, scale(way, 0.05 * Math.exp(-t * 6)));
      v.turn = qturn(t0, lean, 0.26 * Math.exp(-Math.max(0, t - 0.04) * 4.5) * Math.sin(Math.min(1, t * 12) * Math.PI * 0.5) * Math.cos(Math.max(0, t - 0.04) * 13));
      his.level = 1 + 0.8 * Math.exp(-t * 7);
      eyes.set(0.9 + Math.exp(-t * 6));
      near.at = add(h.at, [0, 0.3, 0]);
      near.color = lin(red, 1.4);
      s.camera.eye = mixV(add(eye1, scale(way, -0.7)), add(eye1, scale(way, 0.5)), E.outSine(t));
      s.camera.at = add(look, scale(way, -0.3));
      s.camera.focus = null;
      s.camera.blur = 0.4;
      s.camera.roll = deg(side * mix(-6, 1, E.outCubic(t)));
    });
  }
  await words;
  fx.audio.unduck(400);
}

/** The real board in a red night. */
function boardDusk(k: Cine): void {
  const { s } = k;
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x5a4448, 0.13);
  s.sky.b = lin(0x8a3a3a, 0.06);
  s.ambient = { sky: lin(0x6a6070, 0.2), ground: lin(0x2a2024, 0.08) };
  s.studio = lin(0xffe2dc, 0.5);
  s.fog = { density: 0.05, start: 7 };
}

// ---------------------------------------------------------------------
// 9. Cornered: around the mated king one square after the other turns red,
//    with a line from whoever guards it. Then he falls.
// ---------------------------------------------------------------------

export async function cornered(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const kingSq = c.enemyKingSq!;
  const red = 0xff241c, amber = 0xff7a1e;
  const all = k.position();
  const king = all.get(kingSq)!;
  const q = k.square(kingSq);
  let after: Chess | null = null, bare: Chess | null = null;
  try {
    after = new Chess(c.facts.fenAfter);
    // Without the king, line pieces see through its square: the square behind it is covered too.
    bare = new Chess(c.facts.fenAfter);
    bare.remove(kingSq as never);
  } catch {
    after = bare = null;
  }
  const guardOf = (sq: string): string | null => {
    try {
      return (bare?.attackers(sq as never, c.mover) ?? [])[0] ?? null;
    } catch {
      return null;
    }
  };
  // Around him, clockwise from the far side.
  const ring = kingRing(kingSq).sort((a, b) => {
    const pa = k.square(a), pb = k.square(b);
    return Math.atan2(pa.x - q.x, -(pa.z - q.z)) - Math.atan2(pb.x - q.x, -(pb.z - q.z));
  });
  const cells = ring.map((sq) => {
    const own = after?.get(sq as never);
    const blocked = !!own && own.color === k.foe;
    return { sq, blocked, lamp: k.lamp(sq, blocked ? amber : red, 0, 0.5), guard: blocked ? null : guardOf(sq) };
  });
  boardDusk(k);
  Object.assign(s.key, { at: [q.x - 1.8, 5.6, q.z + 2.4], to: [q.x, 0.2, q.z], color: lin(0xf6f0ff, 1.5), inner: 2.5, outer: 9, soft: 3 });
  s.rims = [{ dir: norm([-0.7, 0.55, -0.55]), color: lin(0xffd0c8, 0.8) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(red, 0.6) }];
  const base = k.lamp(kingSq, 0xffffff, 0, 0.3);
  const eyes = k.eyes(king.actor, k.foe, 'k', red, { size: 0.26, light: 0.5 });
  k.plain();
  Object.assign(s.lens, { bloom: 0.75, vignette: 0.85, fringe: 0.012, grain: 0.022 });
  const film = between(k, [...all.values()].map((st) => st.actor));
  const fly = swoop(k);
  const [from, to] = k.clearWay(kingSq, 44, 60);
  const look: Vec3 = [q.x * 0.94, 0.25, q.z * 0.94];
  const wide = k.tall ? 1.35 : 1;
  const beams: { from: Vec3; to: Vec3; age: number }[] = [];
  k.always((dt) => {
    for (const b of beams) {
      b.age += dt;
      const on = Math.exp(-b.age * 2.6);
      if (on > 0.03) s.ribbons.list.push({ points: [b.from, b.to], width: 0.028, color: lin(red), light: 5 * on, kind: BLADE });
    }
  });
  film(0);
  for (const st of all.values()) st.rise(0);
  fx.sfx('heartbeat', { gain: 0.9 });
  fx.sfx('whoosh', { gain: 0.5, rate: 0.85 });
  fx.audio.lowpass(700, 400);
  void k.dissolve(0, 1, 130);
  const stand = (t: number, yaw: number) => {
    for (const st of all.values()) {
      const p = k.square(st.sq);
      st.rise(E.outBack(unit((t - 0.12 - 0.03 * Math.hypot(p.x - q.x, p.z - q.z)) / 0.42)), yaw);
    }
  };
  await k.run(860, (_, t) => {
    const e = E.inOutCubic(t);
    fly(e, look, from, 46, 5.8 * wide, -4);
    film(e);
    stand(t * 1.05, from * e);
    s.camera.blur = 0.3 * e;
    base.level = 0.35 * soft(t, 0.5, 1);
  });
  fx.audio.openFilter(80);
  // One after the other, on the beat.
  const beat = 135;
  let shown = 0;
  const total = cells.length * beat + 420;
  await k.run(total, (_, t) => {
    const ms = t * total;
    cells.forEach((cell, i) => {
      const age = ms - i * beat;
      cell.lamp.level = age < 0 ? 0 : (cell.blocked ? 0.62 : 0.9) + 1.1 * Math.exp(-age / 70);
      if (age < 0 || shown > i) return;
      shown = i + 1;
      fx.sfx('stamp', { gain: 0.65, rate: 0.9 + i * 0.05 });
      k.hit(0.16);
      if (!cell.guard) return;
      const g = all.get(cell.guard);
      const sq = k.square(cell.sq);
      const top = g ? add(g.actor.at, [0, g.actor.model.box.top * g.actor.size * 0.7, 0]) : null;
      if (top) beams.push({ from: top, to: [sq.x, 0.05, sq.z], age: 0 });
    });
    const yaw = mix(from, to, E.inOutSine(t));
    fly(1, look, yaw, mix(46, 34, E.inOutSine(t)), mix(5.8, 5, E.inOutSine(t)) * wide, mix(-4, 2, t));
    stand(1.05, yaw);
    // He looks around.
    king.actor.turn = euler(deg(yaw + 26 * Math.sin(ms / 190) * (1 - 0.6 * t)));
    eyes.set(0.7 * soft(t, 0.1, 0.2));
    base.level = 0.35 * (1 - 0.7 * t);
  });
  fx.sfx('braam', { gain: 0.7 });
  const words = (async () => {
    await k.wait(80);
    await k.card({ title: pick(['NO ESCAPE.', 'NOWHERE TO RUN.', 'BOXED IN.', 'THE CAGE CLOSES.']) }, { style: 'noir', hold: 1050, accent: 0xff4a3a });
  })();
  // The last light goes, and he goes down.
  const actor = king.actor;
  const f = deg(to);
  const right: Vec3 = [Math.cos(f), 0, -Math.sin(f)], front: Vec3 = [Math.sin(f), 0, Math.cos(f)];
  // To the side where nobody stands.
  const room = (d: number) => Math.min(9, ...[...all.values()].filter((st) => st !== king).map((st) => {
    const o = k.square(st.sq);
    return Math.hypot(o.x - q.x - right[0] * d * 0.9, o.z - q.z - right[2] * d * 0.9);
  }));
  const down = room(1) + rand(0, 0.1) > room(-1) ? 1 : -1;
  const foot = actor.model.box.foot * actor.size;
  const wide2 = Math.min(-actor.model.box.left, actor.model.box.right) * actor.size * 0.72;
  let thud = 0;
  await k.run(1650, (_, t) => {
    // Over the edge of his foot, one small bounce, and still.
    const x = unit((t - 0.12) / 0.32);
    const bounce = t > 0.44 ? 0.09 * Math.abs(Math.sin((t - 0.44) * 22)) * Math.exp(-(t - 0.44) * 13) : 0;
    const ang = (Math.PI / 2) * (E.inCubic(x) - bounce) + 0.05 * Math.sin(t * 40) * (1 - unit(t / 0.12));
    const pivot = add([q.x, 0, q.z], scale(right, down * wide2));
    const arm = add(scale(right, -down * wide2), [0, -foot, 0]);
    const roll = axisAngle(front, -down * ang);
    actor.at = add(add(pivot, rotate(roll, arm)), [0, 0.09 * actor.size * E.inCubic(x), 0]);
    actor.turn = qmul(roll, euler(deg(to)));
    if (thud === 0 && x >= 1) {
      thud = 1;
      fx.sfx('slam', { gain: 0.9 });
      fx.sfx('sub-drop', { gain: 1 });
      k.hit(0.9);
      k.smoke([q.x + right[0] * down * 0.5, 0.06, q.z + right[2] * down * 0.5], 8, 0x4a4040, { spread: [0.4, 0.03, 0.3], size: [0.2, 0.42], cover: 0.3, speed: [0.3, 1] });
    }
    eyes.set(0.7 * (1 - soft(t, 0.36, 0.46)));
    cells.forEach((cell) => (cell.lamp.level = (cell.blocked ? 0.62 : 0.9) * (1 + 0.1 * Math.sin(s.time * 6))));
    s.key.color = lin(0xf6f0ff, 1.5 - 0.7 * soft(t, 0.4, 0.8));
    const yaw = to + 10 * Math.sign(to - from) * E.outSine(t);
    fly(1, look, yaw, mix(34, 48, E.inOutSine(t)), mix(5, 6.2, E.inOutSine(t)) * wide, mix(2, -3, t));
  });
  await words;
}
