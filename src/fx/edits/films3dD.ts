/**
 * Scenes on the 3D stage, part four: the short shots between the big scenes.
 * One idea each, about two seconds, always the piece that just moved (or the
 * king it moved against).
 */
import type { MoveFacts, PieceType } from '../../analysis/types.ts';
import type { Fx } from '../kit.ts';
import type { ShotContext, ShotKind } from '../shots.ts';
import { SKY_MOON, SKY_SMOKE } from '../solid3d/scene.ts';
import { E, chance, pick, rand } from '../tween.ts';
import { lineBetween } from './craft.ts';
import { add, axisAngle, BLADE, Cine, deg, euler, lin, mix, mixV, norm, onStage, qmul, qturn, ramp, rotate, scale, soft, STREAK, unit, type Stander, type Vec3 } from './cine.ts';
import { between, deepSpace, mixHex, swoop } from './films3dB.ts';
import type { EditCtx } from './types.ts';

/** The words of a shot, when it was given any. */
async function words(k: Cine, delay: number, hold: number, accent: number, y?: number): Promise<void> {
  if (!k.c.card) return;
  await k.wait(delay);
  await k.card(k.c.card, { hold, accent, y });
}

// ---------------------------------------------------------------------
// Rim: nothing but an edge of light that wanders over it, until it looks up.
// ---------------------------------------------------------------------

async function rim(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  s.floor = null;
  s.fog.density = 0;
  s.sky.a = lin(0x6a6c78, 0.1);
  s.sky.b = lin(0x8a8c9b, 0.04);
  s.key.color = [0, 0, 0];
  s.ambient = { sky: lin(0x5a6478, 0.05), ground: lin(0x2a2c34, 0.02) };
  s.studio = lin(0xdfe6ff, 0.22);
  const a = k.hero({ size: 2.6 });
  a.at = [0, 0, 0];
  const top = a.model.box.top;
  const eyes = k.eyes(a, c.mover, c.heroType, c.eye, { size: 0.24, light: 0.9 });
  const side = chance(0.5) ? 1 : -1;
  const cold = 0xdfe8ff;
  s.camera.fov = 14;
  s.camera.blur = 0.4;
  k.dust([0xcfd6e6], { count: 24, at: [0, 0, 1], box: [2, 1.2, 1] });
  fx.sfx('riser', { gain: 0.3, hitIn: 820 });
  const said = words(k, 380, 900, c.accent);
  let lit = false;
  await k.run(1950, (_, t) => {
    // The light goes once around behind it.
    const w = mix(-2.5, 1.1, E.inOutSine(unit(t * 1.15))) * side;
    s.rims[0] = { dir: norm([Math.sin(w), 0.42 + 0.25 * Math.cos(w), -0.62]), color: lin(cold, 3 * soft(t, 0.02, 0.18)) };
    s.rims[1] = { dir: norm([-Math.sin(w), -0.2, -0.7]), color: lin(c.accent, 0.9 * soft(t, 0.3, 0.6)) };
    s.key.color = lin(cold, 0.16 * soft(t, 0.5, 0.9));
    if (!lit && t > 0.42) {
      lit = true;
      fx.sfx('sparkle', { gain: 0.6 });
      fx.sfx('zap', { gain: 0.35 });
      k.hit(0.25);
    }
    eyes.set(t < 0.42 ? 0 : 1 + 1.5 * Math.exp(-(t - 0.42) * 16));
    a.turn = euler(deg(side * mix(-40, 14, E.inOutSine(t))), deg(mix(4, -2, t)));
    s.camera.orbit([0, top * 0.42, 0], side * mix(8, -6, t), mix(-7, 2, t), mix(5.2, 4.3, E.inOutSine(t)));
    s.camera.roll = deg(side * mix(-7, 3, t));
  });
  await said;
}

// ---------------------------------------------------------------------
// Cosmos: it hangs among the stars; what it has beaten drifts behind it.
// ---------------------------------------------------------------------

async function cosmos(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  deepSpace(k, 0.8);
  const a = k.hero({ size: 1.9 });
  a.at = [0, 0, 0];
  s.key = { at: [-3, 3.4, 5], to: [0, 0, 0], color: lin(0xf2f5ff, 1.15), inner: 10, outer: 20, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.5, -0.5]), color: lin(0x6aa8ff, 2.2) }, { dir: norm([0.8, -0.1, -0.5]), color: lin(0xb06cff, 1.8) }];
  const lost = [k.king({ size: 1.1 }), k.piece(k.foe, 'q', { size: 1 }), k.piece(k.foe, 'r', { size: 0.9 })].map((b, i) => {
    b.tint = [0.5, 0.5, 0.6];
    const home: Vec3 = [[-3.1, 3.3, -2.2][i], [0.9, -0.5, -1.5][i], [-4.4, -5.2, -3.6][i]];
    return { b, home, axis: norm([rand(-1, 1), rand(-1, 1), rand(-1, 1)]), w: rand(0.35, 0.7) };
  });
  const eyes = k.eyes(a, c.mover, c.heroType, c.eye, { size: 0.28, light: 0.7 });
  const side = chance(0.5) ? 1 : -1;
  s.camera.fov = 16;
  s.camera.blur = 0.55;
  k.dust([0xffffff, 0xa8c8ff], { count: 34, at: [0, 0, 1.4], box: [2.6, 1.5, 1.6], light: 1.3 });
  fx.sfx('riser', { gain: 0.3, hitIn: 700 });
  fx.sfx('choir', { gain: 0.35 });
  const said = words(k, 420, 950, c.accent);
  let lit = false;
  await k.run(2050, (_, t) => {
    a.turn = qmul(euler(deg(side * mix(-62, 20, E.outCubic(t))), deg(mix(14, -3, t)), deg(side * mix(-16, 5, t))), [0, 0, 0, 1]);
    a.at = [0, 0.04 * Math.sin(t * 4), 0];
    for (const q of lost) {
      q.b.at = add(q.home, [side * 0.35 * t, 0.12 * Math.sin(t * 3 + q.w * 9), 0]);
      q.b.turn = axisAngle(q.axis, q.w * (t * 2 + 3));
    }
    if (!lit && t > 0.36) {
      lit = true;
      fx.sfx('sparkle', { gain: 0.6 });
    }
    eyes.set(t < 0.36 ? 0 : 0.9 + 1.2 * Math.exp(-(t - 0.36) * 14));
    s.camera.orbit([0, 0, 0], side * mix(16, -10, E.inOutSine(t)), mix(-8, 6, t), mix(6.8, 5.6, E.outSine(t)));
    s.camera.roll = deg(side * mix(8, -3, t));
  });
  await said;
}

// ---------------------------------------------------------------------
// Eclipse: a red moon right behind its head, light streaming past it.
// ---------------------------------------------------------------------

async function eclipse(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const red = pick([0xff5a40, 0xff5a40, 0xffa050]);
  s.floor = null;
  s.fog.density = 0;
  s.sky = { mode: SKY_MOON, a: lin(0x3a1416, 0.45), b: lin(red), c: lin(0xffe0d8), smoke: 0.9, stars: 0.4, light: 0.5, extra: 1, sun: [0, 0.02, -1], size: 0.2, horizon: 0 };
  s.key.color = [0, 0, 0];
  s.ambient = { sky: lin(0x6a3030, 0.06), ground: lin(0x2a1414, 0.04) };
  s.studio = lin(0xffc8b8, 0.18);
  s.rims = [{ dir: norm([-0.2, 0.6, -0.8]), color: lin(red, 2.4) }, { dir: norm([0.4, -0.3, -0.8]), color: lin(red, 1.6) }];
  const a = k.hero({ size: 1.95 });
  a.at = [0, -0.06, 0];
  a.tint = [0.12, 0.1, 0.1];
  a.side = a.back = 1;
  const eyes = k.eyes(a, c.mover, c.heroType, 0xffe2c8, { size: 0.26, light: 0.5 });
  const side = chance(0.5) ? 1 : -1;
  s.camera.fov = 15;
  s.camera.blur = 0.1;
  s.lens.vignette = 0.95;
  s.lens.threshold = 0.6;
  s.lens.raysFrom = [0, 0.6, -30];
  s.lens.raysDecay = 0.975;
  k.dust([0xffb8a0], { count: 26, at: [0, 0, 1], box: [2, 1.3, 1], light: 1 });
  fx.sfx('braam', { gain: 0.5 });
  fx.sfx('choir', { gain: 0.35 });
  const said = words(k, 360, 1000, red);
  await k.run(2100, (_, t) => {
    // It slides in front of the moon, and for a moment covers it.
    a.at = [side * mix(1.15, -0.05, E.outCubic(unit(t * 1.35))), -0.06, 0];
    a.turn = euler(deg(side * mix(-34, 8, E.outSine(t))), 0, deg(side * mix(-5, 2, t)));
    const over = Math.exp(-Math.pow((t - 0.5) * 3.4, 2));
    // Once its eye is open there are no more streaks: they would come out of the eye.
    s.lens.rays = (0.5 + 1.1 * over) * (1 - soft(t, 0.44, 0.52));
    s.sky.light = 0.42 + 0.3 * over;
    eyes.set(t < 0.52 ? 0 : 0.8 + 1.4 * Math.exp(-(t - 0.52) * 14));
    s.camera.eye = [side * mix(-0.35, 0.25, t), mix(-0.16, 0.08, t), mix(6.4, 5.7, E.outSine(t))];
    s.camera.at = [0, 0.02, 0];
    s.camera.roll = deg(side * mix(4, -2, t));
  });
  await said;
}

/** Night over the board, seen from the foot of it. */
function standing(k: Cine, yaw: number): Map<string, Stander> {
  const all = k.position({ standing: true });
  for (const st of all.values()) st.rise(1, yaw);
  return all;
}

/** Out of the way of the camera: whoever stands right in front of it, on its whole way. */
function makeRoom(k: Cine, all: Map<string, Stander>, eyes: readonly Vec3[], at: Vec3, keep: readonly string[], wide = 0.55): void {
  for (const st of all.values()) {
    if (keep.includes(st.sq)) continue;
    const p = k.square(st.sq);
    for (const e of eyes) {
      const dx = at[0] - e[0], dz = at[2] - e[2];
      const l2 = dx * dx + dz * dz || 1;
      const t = unit(((p.x - e[0]) * dx + (p.z - e[2]) * dz) / l2);
      if (Math.hypot(e[0] + dx * t - p.x, e[2] + dz * t - p.z) > wide) continue;
      st.actor.visible = false;
      break;
    }
  }
}

// ---------------------------------------------------------------------
// Doom: the king on his real square, the light behind him, his shadow
// reaching for the camera. On mate he falls into it.
// ---------------------------------------------------------------------

async function doom(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const sq = c.enemyKingSq ?? c.to;
  const red = 0xff3020;
  const q = k.square(sq);
  const back = q.z < 0 ? 0 : 180;
  // From the side of the board where there is most of it behind the camera.
  const [from, to] = k.clearWay(sq, 26, 42);
  const yaw0 = back + (back ? -from : from), yaw1 = back + (back ? -to : to);
  const all = standing(k, (yaw0 + yaw1) / 2);
  const king = all.get(sq);
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x5a2a28, 0.1);
  s.sky.b = lin(red, 0.055);
  s.sky.light = 1;
  const f = deg((yaw0 + yaw1) / 2);
  const front: Vec3 = [Math.sin(f), 0, Math.cos(f)];
  s.sky.sun = [-front[0], 0.1, -front[2]];
  s.sky.size = 0.7;
  s.fog = { density: 0.1, start: 4.8 };
  s.ambient = { sky: lin(0x6a4040, 0.12), ground: lin(0x2a1818, 0.06) };
  s.studio = lin(0xffc0b0, 0.3);
  s.key = { at: [q.x - front[0] * 6.5, 3.1, q.z - front[2] * 6.5], to: [q.x + front[0] * 1.5, 0, q.z + front[2] * 1.5], color: lin(red, 5.6), inner: 14, outer: 26, soft: 2.4 };
  s.rims = [{ dir: norm([-front[0], 0.5, -front[2]]), color: lin(0xff6a50, 2.2) }, { dir: norm([front[2], 0.3, -front[0]]), color: lin(0xff4030, 0.8) }];
  const face = k.light(add([q.x, 1, q.z], scale(front, 1.6)), 0xff6a50, 0.35, 1.4);
  const eyes = king ? k.eyes(king.actor, king.color, king.type, red, { size: 0.24, light: 0.8 }) : null;
  s.lens.rays = 0.6;
  s.lens.raysFrom = add([q.x, 1.3, q.z], scale(front, -9));
  s.camera.fov = 15;
  s.camera.blur = 0.35;
  const at: Vec3 = [q.x, 0.42, q.z];
  const near = k.tall ? 5.6 : 4.6;
  const eye = (yaw: number, d: number): Vec3 => add(at, [Math.sin(deg(yaw)) * d, 0, Math.cos(deg(yaw)) * d]);
  makeRoom(k, all, [eye(yaw0, near), eye((yaw0 + yaw1) / 2, near), eye(yaw1, near)], at, [sq]);
  k.smoke([q.x - front[0] * 2, 0.15, q.z - front[2] * 2], 10, 0x4a2422, { spread: [2.4, 0.1, 2], size: [0.6, 1.2], cover: 0.26, speed: [0.03, 0.16], life: [2.6, 4], rise: 0.02 });
  k.dust([0xffa890], { count: 26, at: [q.x, 0.7, q.z], box: [1.8, 0.7, 1.8], light: 1.2 });
  fx.sfx('braam', { gain: 0.6 });
  fx.sfx('heartbeat', { gain: 0.8, delay: 260 });
  const falls = c.facts.isMate && !!king;
  const said = words(k, 420, falls ? 1300 : 900, 0xff5a46);
  const upright = king?.actor.turn, stood = king?.actor.at;
  let thud = false;
  const down = chance(0.5) ? 1 : -1;
  await k.run(falls ? 2700 : 2050, (_, t) => {
    const yaw = mix(yaw0, yaw1, E.inOutSine(t));
    s.camera.orbit([at[0], mix(0.5, 0.36, t), at[2]], yaw, mix(13, 7, E.outSine(t)), near * mix(1.12, 0.9, E.outSine(t)));
    s.camera.roll = deg(mix(-4, 3, t));
    s.key.color = lin(red, 5.6 * (0.94 + 0.06 * Math.sin(s.time * 13)));
    face.color = lin(0xff6a50, 0.35 + 0.25 * t);
    eyes?.set(soft(t, 0.2, 0.24) * (0.7 + 0.8 * Math.exp(-Math.max(0, t - 0.24) * 14)) * (falls ? 1 - soft(t, 0.62, 0.72) : 1));
    if (!falls || !king || !upright || !stood) return;
    const x = unit((t - 0.34) / 0.24);
    const settle = t > 0.58 ? 0.08 * Math.abs(Math.sin((t - 0.58) * 30)) * Math.exp(-(t - 0.58) * 18) : 0;
    const sway = 0.045 * Math.sin(t * 26) * soft(t, 0.18, 0.3) * (1 - x);
    const ang = (Math.PI / 2) * (E.inCubic(x) - settle) + sway;
    const right: Vec3 = [Math.cos(f), 0, -Math.sin(f)];
    const half = Math.min(-king.actor.model.box.left, king.actor.model.box.right) * king.actor.size * 0.72;
    const foot = king.actor.model.box.foot * king.actor.size;
    const roll = axisAngle(front, -down * ang);
    king.actor.at = add(add([q.x, 0.09 * king.actor.size * E.inCubic(x), q.z], scale(right, down * half)), rotate(roll, add(scale(right, -down * half), [0, -foot, 0])));
    king.actor.turn = qmul(roll, upright);
    if (!thud && x >= 1) {
      thud = true;
      fx.sfx('slam', { gain: 0.9 });
      fx.sfx('sub-drop', { gain: 1 });
      k.hit(1);
      k.smoke([q.x + right[0] * down * 0.5, 0.06, q.z + right[2] * down * 0.5], 9, 0x5a3230, { spread: [0.4, 0.03, 0.3], size: [0.2, 0.45], cover: 0.3, speed: [0.3, 1] });
    }
  });
  await said;
}

// ---------------------------------------------------------------------
// Noir: black and white, fog between the pieces, one lamp over the one that moved.
// ---------------------------------------------------------------------

async function noir(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const q = k.square(c.to);
  const [from, to] = k.clearWay(c.to, 34, 64);
  const all = standing(k, (from + to) / 2);
  const hero = all.get(c.to);
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x8a8a8a, 0.12);
  s.sky.b = lin(0xb0b0b0, 0.08);
  s.fog = { density: 0.13, start: 4.4 };
  s.ambient = { sky: lin(0x808080, 0.1), ground: lin(0x303030, 0.05) };
  s.rims = [{ dir: norm([-0.7, 0.5, -0.6]), color: lin(0xffffff, 1) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(0xffffff, 0.5) }];
  s.key = { at: [q.x + 0.4, 6.4, q.z + 0.6], to: [q.x, 0, q.z], color: lin(0xffffff, 0), inner: 5, outer: 8.5, soft: 2.6 };
  s.lens.saturation = 0;
  s.lens.contrast = 1.16;
  s.lens.grain = 0.05;
  const cone = { points: [[q.x + 0.4, 6.4, q.z + 0.6], [q.x, 0, q.z]] as Vec3[], width: (x: number) => 0.08 + 0.72 * x, color: lin(0xffffff), light: 0 as number, kind: 2 };
  k.always(() => cone.light > 0.01 && s.ribbons.list.push(cone));
  const eyes = hero ? k.eyes(hero.actor, hero.color, hero.type, 0xffffff, { size: 0.26, light: 0.4 }) : null;
  s.camera.fov = 16;
  s.camera.blur = 0.5;
  const at: Vec3 = [q.x, 0.4, q.z];
  const near = k.tall ? 6.4 : 5.2;
  k.smoke([q.x, 0.12, q.z], 12, 0x707070, { spread: [2.6, 0.08, 2.2], size: [0.6, 1.2], cover: 0.22, speed: [0.03, 0.14], life: [2.6, 4], rise: 0.01 });
  k.dust([0xffffff], { count: 26, at: [q.x, 1, q.z], box: [0.8, 1, 0.8], light: 0.9 });
  fx.sfx('lock', { gain: 0.6, delay: 180 });
  fx.sfx('heartbeat', { gain: 0.6, delay: 420 });
  const said = words(k, 420, 950, 0xf4ecd8);
  await k.run(2050, (_, t) => {
    // The lamp stutters on.
    const on = t < 0.09 ? 0 : k.wild && t < 0.14 ? 0.7 : k.wild && t < 0.165 ? 0.15 : 1;
    s.key.color = lin(0xffffff, 3.4 * on);
    cone.light = 0.34 * on;
    eyes?.set(soft(t, 0.42, 0.46) * (0.6 + 0.9 * Math.exp(-Math.max(0, t - 0.46) * 14)));
    s.camera.orbit(at, mix(from, to, E.inOutSine(t)), mix(19, 11, E.inOutSine(t)), near * mix(1.1, 0.86, E.outSine(t)));
    s.camera.roll = deg(mix(5, -3, t));
  });
  await said;
}

// ---------------------------------------------------------------------
// Aura: on its own square it lights up, and everybody around it sees it.
// ---------------------------------------------------------------------

async function aura(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const q = k.square(c.to);
  const tint = pick([c.accent, 0x9a6cff, 0x38d6ff]);
  const [from, to] = k.clearWay(c.to, 48, 66);
  const all = standing(k, (from + to) / 2);
  const hero = all.get(c.to);
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(mixHex(0x5a5a68, tint, 0.2), 0.1);
  s.sky.b = lin(tint, 0.03);
  s.fog = { density: 0.06, start: 6 };
  s.key = { at: [q.x - 2, 5, q.z + 2.6], to: [q.x, 0.3, q.z], color: lin(0xeef2ff, 0.4), inner: 3, outer: 11, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.5, -0.6]), color: lin(0xc8d4ff, 0.6) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(tint, 0.6) }];
  const lamp = k.lamp(c.to, tint, 0, 0.8);
  const glow = k.light([q.x, 0.5, q.z + 0.1], tint, 0, 1.5);
  const ring = k.ring(q.x, q.z, tint, 0);
  const fire = hero?.actor.ignite({ power: 0, height: 0.5, outer: lin(tint) });
  const eyes = hero ? k.eyes(hero.actor, hero.color, hero.type, 0xffffff, { size: 0.28, light: 0.4 }) : null;
  s.camera.fov = 16;
  s.camera.blur = 0.36;
  const at: Vec3 = [q.x, 0.46, q.z];
  const near = k.tall ? 6.2 : 5;
  fx.sfx('charge', { gain: 0.45 });
  fx.sfx('riser', { gain: 0.3, hitIn: 520 });
  const said = words(k, 560, 900, tint);
  let lit = false;
  await k.run(2100, (_, t) => {
    const on = ramp(t, 0.24, 0.27);
    if (!lit && t > 0.25) {
      lit = true;
      fx.sfx('stage-ignite', { gain: 0.75 });
      fx.sfx('sub-drop', { gain: 0.7 });
      fx.sfx('impact', { gain: 0.5 });
      k.hit(0.7);
      k.sparks([q.x, 0.15, q.z], [0xffffff, tint], 1.1, { dir: [0, 1, 0], cone: 0.9, light: 5 });
    }
    const flick = 0.93 + 0.07 * Math.sin(s.time * 27);
    if (fire) fire.power = on * flick * (1 - 0.35 * t);
    lamp.level = 0.25 * soft(t, 0, 0.2) + on * (0.6 + 1.1 * Math.exp(-Math.max(0, t - 0.27) * 9));
    glow.color = lin(tint, on * flick * (0.9 + 2 * Math.exp(-Math.max(0, t - 0.27) * 8)));
    ring.radius = 4.4 * E.outCubic(ramp(t, 0.25, 0.75));
    ring.level = on * 1.1 * (1 - ramp(t, 0.25, 0.75));
    eyes?.set(on * (0.8 + Math.exp(-Math.max(0, t - 0.27) * 10)));
    if (on && Math.random() < 0.6) s.motes.emit({ at: [q.x, 0.1, q.z], spread: [0.4, 0.05, 0.3], count: 1, kind: STREAK, dir: [0, 1, 0], cone: 0.2, speed: [0.7, 2], life: [0.4, 1], size: [0.004, 0.009], colors: [0xffffff, tint], light: 5, drag: 0.4, gravity: 0.6 });
    s.camera.orbit(at, mix(from, to, E.inOutSine(t)), mix(25, 15, E.inOutSine(t)), near * mix(1.08, 0.88, E.outSine(t)));
    s.camera.roll = deg(mix(-5, 3, t));
  });
  await said;
}

// ---------------------------------------------------------------------
// The way: the move once more, in the round. The camera goes with it.
// ---------------------------------------------------------------------

async function theWay(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const all = k.position();
  const hero = all.get(c.to);
  const a = k.square(c.from), b = k.square(c.to);
  const col = c.accent;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const hop = c.heroType === 'n';
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x6a6c78, 0.1);
  s.sky.b = lin(col, 0.03);
  s.fog = { density: 0.05, start: 7 };
  s.ambient = { sky: lin(0x5a6478, 0.14), ground: lin(0x2a2c34, 0.06) };
  s.key = { at: [b.x - 2, 5.4, b.z + 2.8], to: [b.x, 0.2, b.z], color: [0, 0, 0], inner: 4, outer: 14, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.55, -0.55]), color: lin(0xbcd0ff, 0.8) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(col, 0.8) }];
  const victim = c.victimType ? k.piece(k.foe, c.victimType, { size: 0.96, thick: 0.17 }) : null;
  const path = [c.from, ...lineBetween(c.from, c.to)];
  const lamps = path.map((sq) => k.lamp(sq, col, 0, 0.35));
  const goal = k.lamp(c.to, col, 0, 0.8);
  const near = k.light([a.x, 0.5, a.z], col, 0, 0.9);
  const ring = k.ring(b.x, b.z, col, 0);
  k.plain();
  Object.assign(s.lens, { bloom: 0.75, vignette: 0.8, fringe: 0.012, grain: 0.022 });
  const film = between(k, [...[...all.values()].map((st) => st.actor), ...(victim ? [victim] : [])]);
  const fly = swoop(k);
  const [from, to] = k.clearWay(c.to, 40, 60);
  const wide = k.tall ? 1.3 : 1;
  const mid = mixV([a.x, 0.35, a.z], [b.x, 0.35, b.z], 0.5);
  const trail = { points: [[a.x, 0.4, a.z], [a.x, 0.4, a.z]] as Vec3[], width: (x: number) => 0.16 * x, color: lin(col), light: 0 as number, kind: BLADE };
  k.always(() => trail.light > 0.01 && s.ribbons.list.push(trail));
  let yaw = 0, up = 0;
  let hx = a.x, hz = a.z, hy = 0, lean = 0;
  const heroAt = (x: number, z: number, y: number) => {
    if (!hero) return;
    hero.rise(up, yaw);
    hero.actor.at = [x, hero.actor.at[1] + y, z + mix(0, 0.12, up)];
    if (lean) hero.actor.turn = qturn(hero.actor.turn, norm([(b.z - a.z) / (len || 1), 0, -(b.x - a.x) / (len || 1)]), lean);
  };
  k.always(() => {
    for (const st of all.values()) if (st !== hero) st.rise(up, yaw);
    heroAt(hx, hz, hy);
    if (victim && !victim.debris) {
      const foot = -victim.model.box.foot * victim.size;
      victim.turn = qmul(euler(deg(yaw)), axisAngle([1, 0, 0], (-Math.PI / 2) * (1 - up)));
      victim.at = [b.x, mix((victim.size * victim.thick) / 2, foot, up), b.z + mix(0, 0.12, up)];
    }
  });
  film(0);
  fx.sfx('whoosh', { gain: 0.5, rate: 0.85 });
  fx.audio.lowpass(800, 300);
  void k.dissolve(0, 1, 130);
  // Down to where it began.
  await k.run(780, (_, t) => {
    const q = E.inOutCubic(t);
    up = E.outBack(unit((t - 0.14) / 0.6));
    yaw = from * q;
    fly(q, mixV(mid, [a.x, 0.35, a.z], 0.35), from, 27, 5.6 * wide, 4);
    film(q);
    s.key.color = lin(0xf0f4ff, 1.1 * soft(t, 0.2, 0.9));
    s.camera.blur = 0.34 * q;
    lamps[0].level = 0.7 * soft(t, 0.5, 0.9);
    near.color = lin(col, 0.8 * soft(t, 0.5, 1));
  });
  fx.audio.openFilter(60);
  fx.sfx(hop ? 'whoosh' : 'whip', { gain: 0.7 });
  const go = Math.min(430, 230 + len * 34);
  await k.run(go, (_, t) => {
    const q = E.inOutQuad(t);
    hx = mix(a.x, b.x, q);
    hz = mix(a.z, b.z, q);
    hy = hop ? 1.05 * Math.sin(Math.PI * q) : 0.05 * Math.sin(Math.PI * q);
    lean = (hop ? 0.35 : 0.2) * Math.sin(Math.PI * q);
    near.at = [hx, 0.5 + hy, hz];
    trail.points = Array.from({ length: 12 }, (_, i) => {
      const w = q * (i / 11);
      return [mix(a.x, b.x, w), 0.42 + (hop ? 1.05 * Math.sin(Math.PI * w) : 0), mix(a.z, b.z, w)] as Vec3;
    });
    trail.light = 2.6;
    lamps.forEach((l, i) => (l.level = Math.max(l.level, q * lamps.length >= i ? 0.7 : 0)));
    yaw = mix(from, mix(from, to, 0.35), t);
    fly(1, mixV([a.x, 0.35, a.z], [b.x, 0.4, b.z], 0.35 + 0.65 * q), yaw, mix(27, 21, t), mix(5.6, 4.6, t) * wide, 4);
  });
  hx = b.x;
  hz = b.z;
  hy = lean = 0;
  fx.sfx('slam', { gain: 0.8 });
  fx.sfx('sub-drop', { gain: 0.7 });
  k.hit(0.9);
  void k.veil(mixHex(col, 0xffffff, 0.4), 0.4, 170);
  k.sparks([b.x, 0.25, b.z], [0xffffff, col], 1.3, { light: 6 });
  if (victim) {
    fx.sfx('stage-rubble', { gain: 0.8 });
    const d = k.shot.debris(victim.model, fx.quality === 0 ? 12 : 30);
    d.floor = victim.model.box.foot;
    d.gravity = 5;
    const push = rotate(euler(deg(-yaw)), norm([b.x - a.x, 0, b.z - a.z]));
    d.burst([-push[0] * 0.3, 0, -push[2] * 0.3], 2.6, { up: 0.7, spin: 11, along: scale(push, 0.9) });
    victim.debris = d;
    victim.core = lin(col, 1.6);
  }
  const said = words(k, 160, 850, col);
  await k.run(1350, (_, t) => {
    trail.light = 2.6 * (1 - unit(t * 3));
    goal.level = 0.8 + 1.1 * Math.exp(-t * 9);
    lamps.forEach((l) => (l.level = 0.7 * (1 - soft(t, 0, 0.5))));
    near.at = [b.x, 0.5, b.z];
    near.color = lin(col, 0.5 + 1.6 * Math.exp(-t * 8));
    ring.radius = 3.6 * E.outCubic(unit(t * 1.5));
    ring.level = 1 - unit(t * 1.5);
    if (victim) victim.core = lin(col, 1.6 * (1 - soft(t, 0, 0.6)));
    yaw = mix(mix(from, to, 0.35), to, E.outSine(t));
    fly(1, [b.x, 0.4, b.z], yaw, mix(21, 17, t), mix(4.6, 4.9, t) * wide, mix(4, -2, t));
  });
  await said;
  if (victim) victim.visible = false;
  fx.sfx('whoosh', { gain: 0.45, rate: 1.1 });
  await k.run(640, (_, t) => {
    const q = 1 - E.inOutCubic(t);
    up = 1 - E.inOutCubic(unit(t * 1.15));
    yaw = to * q;
    fly(q, [b.x, 0.4, b.z], to, 17, 4.9 * wide, -2);
    film(q);
    s.key.color = lin(0xf0f4ff, 1.1 * q);
    s.camera.blur = 0.34 * q;
    goal.level = 0.8 * q;
    near.color = lin(col, 0.5 * q);
    if (t > 0.83) k.shot.sprite.alpha = 1 - soft(t, 0.83, 1);
  });
}



// ---------------------------------------------------------------------

const SHOTS: Partial<Record<ShotKind, { film: (k: Cine) => Promise<void>; how: 'hard' | 'none'; light?: number }>> = {
  rim: { film: rim, how: 'hard', light: 0xcfdcff },
  cosmos: { film: cosmos, how: 'hard', light: 0xcfd8ff },
  eclipse: { film: eclipse, how: 'hard', light: 0xff9a80 },
  redDoom: { film: doom, how: 'hard', light: 0xff2a18 },
  fog: { film: noir, how: 'hard', light: 0xffffff },
  aura: { film: aura, how: 'hard', light: 0xe2d8ff },
  neon: { film: theWay, how: 'none' },
};

/** A shot as the 3D stage plays it, or null when it has none (or there is no stage here). */
export function stagedShot(fx: Fx, kind: ShotKind, ctx: ShotContext): Promise<void> | null {
  const shot = SHOTS[kind];
  if (!shot || !fx.studio.painter?.prepared || !ctx.to) return null;
  let enemyKingSq: string | null = null;
  for (const [sq, v] of fx.board.pieces) if (v.type === 'k' && v.color !== ctx.color) enemyKingSq = sq;
  const facts = { san: '', from: ctx.from ?? ctx.to, to: ctx.to, piece: ctx.type, color: ctx.color, isMate: !!ctx.kingView, isCheck: false, motifs: [], ...(ctx.facts ?? {}) } as unknown as MoveFacts;
  const c = {
    fx,
    board: fx.board,
    facts,
    event: 'quiet',
    tier: 3,
    mover: ctx.color,
    hero: ctx.view,
    heroType: ctx.type,
    heroTex: ctx.tex,
    victimType: ctx.facts?.captured as PieceType | undefined,
    enemyKingSq,
    from: ctx.from ?? ctx.to,
    to: ctx.to,
    targets: [],
    accent: ctx.accent ?? 0xf5b83d,
    eye: ctx.eye ?? 0xf5b83d,
    card: ctx.card,
    replay: false,
  } as unknown as EditCtx;
  return onStage(shot.film, () => Promise.resolve(), { how: shot.how, light: shot.light })(c);
}


