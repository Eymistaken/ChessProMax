/**
 * Scenes on the 3D stage, part two: the board itself as a place. The real
 * position rises out of the flat one, a piece falls back onto its square, light
 * comes down from the sky, the screen breaks and there is space behind it.
 */
import type { PieceType } from '../../analysis/types.ts';
import { SKY_MOON, SKY_SMOKE, SKY_SPACE } from '../solid3d/scene.ts';
import { E, chance, clock, pick, rand } from '../tween.ts';
import { destroyGrab, grabWorld } from './craft.ts';
import { add, axisAngle, BEAM, BLADE, BOLT, deg, euler, lin, LYING, mix, mixV, norm, qturn, ramp, scale, SHAFT, slerp, soft, SPLINTER, STREAK, sub, unit, type Actor, type Cine, type Stander, type Vec3 } from './cine.ts';

/** Night over the real board: the squares still show, the pieces only have edges. */
function boardNight(k: Cine, o: { tint?: number; key?: number } = {}): void {
  const { s } = k;
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(o.tint ?? 0x6a6c78, 0.11);
  s.sky.b = lin(o.tint ?? 0x9a9cab, 0.08);
  s.key.color = lin(0xe6ecff, o.key ?? 0.12);
  s.ambient = { sky: lin(0x5a6478, 0.12), ground: lin(0x2a2c34, 0.06) };
  s.rims = [{ dir: norm([-0.7, 0.55, -0.55]), color: lin(0xbcd0ff, 0.7) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(0x8fa4d8, 0.35) }];
  s.studio = lin(0xdfe6ff, 0.35);
  s.fog = { density: 0.05, start: 6 };
}

/** The lens and the light between the flat board (0) and the night on the 3D one (1). */
export function between(k: Cine, bodies: readonly Actor[]): (q: number) => void {
  const { s } = k;
  const l = s.lens;
  const film = { bloom: l.bloom, vignette: l.vignette, fringe: l.fringe, grain: l.grain };
  const fog = s.fog.density;
  const sky = { light: s.sky.light, smoke: s.sky.smoke, stars: s.sky.stars };
  return (q) => {
    const f = 1 - soft(q, 0.02, 0.62);
    if (s.floor) s.floor.flat = f;
    for (const a of bodies) a.flat = f;
    l.film = 1 - f;
    l.bloom = film.bloom * (1 - f);
    l.vignette = film.vignette * (1 - f);
    l.fringe = film.fringe * (1 - f);
    l.grain = film.grain * (1 - f);
    s.fog.density = fog * soft(q, 0.6, 1);
    s.sky.light = sky.light * (1 - f);
    s.sky.smoke = sky.smoke * (1 - f);
    s.sky.stars = sky.stars * (1 - f);
  };
}

/** A camera that leaves the flat picture of the board: 0 = exactly over it, 1 = around `at`. */
export function swoop(k: Cine): (q: number, at: Vec3, yaw: number, pitch: number, dist: number, roll?: number, fov?: number) => void {
  k.above();
  const cam = () => k.s.camera;
  const c = cam();
  const top = { eye: [...c.eye] as Vec3, at: [...c.at] as Vec3, fov: c.fov, shift: [...c.shift] as [number, number], roll: c.roll };
  const high = Math.hypot(...sub(top.eye, top.at));
  return (q, at, yaw, pitch, dist, roll = 0, fov = 17) => {
    const cm = cam();
    const look = mixV(top.at, at, q);
    const a = deg(yaw * q), b = deg(mix(89.9, pitch, q));
    // Evenly nearer to the eye: the distance shrinks by the same share in every moment.
    const far = high * Math.pow(dist / high, q);
    cm.fov = mix(top.fov, fov, q);
    cm.at = look;
    cm.eye = [look[0] + Math.sin(a) * Math.cos(b) * far, look[1] + Math.sin(b) * far, look[2] + Math.cos(a) * Math.cos(b) * far];
    cm.shift = [top.shift[0] * (1 - q), top.shift[1] * (1 - q)];
    cm.roll = mix(top.roll, deg(roll), q);
    cm.hand = 0.0035 * q;
  };
}

/** What the move is aimed at: the pieces it attacks, or the king in check. */
function aims(k: Cine): string[] {
  const { c } = k;
  const list = c.targets.filter((sq) => c.board.pieces.get(sq)?.color === k.foe);
  if (list.length) return list.slice(0, 5);
  return c.facts.isCheck && c.enemyKingSq ? [c.enemyKingSq] : [];
}

/** The color of the hero's square: its own when the red belongs to the targets. */
const heroColor = (k: Cine, marks: readonly string[]): number => (marks.length ? 0x2ee6d0 : k.c.accent);

// ---------------------------------------------------------------------
// 1. Aerial: the flat board turns out to be a place. The pieces rise, the
//    camera swoops down and around, and up again onto the board one plays on.
// ---------------------------------------------------------------------

export async function aerial(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const all = k.position();
  const hero = all.get(c.to);
  const marks = aims(k);
  const col = heroColor(k, marks);
  const at = k.square(c.to);
  boardNight(k);
  s.key.at = [at.x - 2.2, 5.2, at.z + 2.6];
  s.key.to = [at.x, 0.3, at.z];
  s.key.inner = 2;
  s.key.outer = 12;
  const lamp = k.lamp(c.to, col, 0, 0.8);
  const alarm = marks.map((sq) => k.lamp(sq, 0xff2a22, 0, 0.7));
  const halo = k.light([at.x, 0.55, at.z + 0.1], col, 0, 0.8);
  const eyes = hero ? k.eyes(hero.actor, hero.color, hero.type, c.eye, { size: 0.34, light: 0.35 }) : null;
  k.plain();
  Object.assign(s.lens, { bloom: 0.75, vignette: 0.8, fringe: 0.012, grain: 0.022 });
  const film = between(k, [...all.values()].map((st) => st.actor));
  const fly = swoop(k);
  const [from, to] = k.clearWay(c.to, 56);
  const dir = Math.sign(to - from);
  // The targets belong into the picture.
  const mid = marks.reduce<Vec3>((m, sq) => add(m, scale([k.square(sq).x, 0, k.square(sq).z], 1 / marks.length)), [0, 0, 0]);
  const look = mixV([at.x, 0.36, at.z], [mid[0], 0.36, mid[2]], marks.length ? 0.32 : 0);
  const wide = k.tall ? 1.25 : 1;
  const near = 5.6 * wide, nearer = 4.9 * wide;
  const night = (q: number) => {
    film(q);
    s.key.color = lin(0xf0f3ff, 1.25 * soft(q, 0.1, 0.8));
    s.camera.blur = 0.36 * q;
  };
  const stand = (q: number, yaw: number) => {
    // The hero first, the rest in a wave that runs outward from it.
    for (const st of all.values()) {
      const p = k.square(st.sq);
      const wait = st === hero ? 0.1 : 0.18 + 0.03 * Math.hypot(p.x - at.x, p.z - at.z);
      st.rise(E.outBack(unit((q - wait) / 0.42)), yaw * unit(q * 1.5));
    }
  };
  film(0);
  stand(0, 0);
  fx.sfx('whoosh', { gain: 0.6, rate: 0.85, delay: 60 });
  fx.sfx('riser', { gain: 0.35, hitIn: 1000 });
  fx.audio.lowpass(700, 400);
  void k.dissolve(0, 1, 130);
  await k.run(1080, (_, t) => {
    const q = E.inOutCubic(t);
    fly(q, look, from, 27, near, dir * 5);
    night(q);
    stand(t * 1.05, from);
    lamp.level = 0.75 * soft(t, 0.4, 0.95);
    halo.color = lin(col, 0.6 * soft(t, 0.5, 1));
  });
  fx.audio.openFilter(80);
  fx.sfx('impact', { gain: 0.6 });
  fx.sfx('sub-drop', { gain: 0.6 });
  k.hit(0.5);
  const ring = k.ring(at.x, at.z, col, 0);
  k.sparks([at.x, 0.1, at.z], [0xffffff, col], 0.8, { dir: [0, 1, 0], cone: 0.9, light: 5 });
  k.dust([0xcfd6e6, col], { count: 30, at: [at.x, 0.8, at.z], box: [2, 0.8, 2] });
  const words = (async () => {
    await k.wait(160);
    if (c.card || chance(0.6)) await k.card({ title: pick(['FROM EVERY ANGLE', 'SEE IT ALL', 'THE WHOLE BOARD', 'LOOK CLOSER.']) }, { hold: 700, accent: col });
  })();
  await k.run(1500, (_, t) => {
    const yaw = mix(from, to, E.inOutSine(t));
    fly(1, look, yaw, mix(27, 21, E.outSine(t)), mix(near, nearer, E.outSine(t)), dir * mix(5, -2, t));
    stand(1.05, yaw);
    lamp.level = 0.75 + 0.45 * Math.exp(-t * 9);
    ring.radius = 3.4 * E.outCubic(unit(t * 1.5));
    ring.level = 0.9 * (1 - unit(t * 1.5));
    eyes?.set(soft(t, 0.05, 0.12) * (1 + Math.exp(-(t - 0.1) * 10)) * 0.7);
    // One after the other, on the beat.
    alarm.forEach((a, i) => {
      const w = 0.12 + i * 0.1;
      a.level = t < w ? 0 : 0.9 + 0.8 * Math.exp(-(t - w) * 16);
    });
  });
  await words;
  // Up again: everything lies down, the light comes back, and it is the board.
  fx.sfx('whoosh', { gain: 0.5, rate: 1.1 });
  eyes?.set(0);
  await k.run(700, (_, t) => {
    const q = 1 - E.inOutCubic(t);
    fly(q, look, to, 21, nearer, dir * -2);
    night(q);
    stand(1.05 * q, to * q);
    lamp.level = 0.75 * q;
    halo.color = lin(col, 0.6 * q);
    for (const a of alarm) a.level = 0.9 * q;
    if (t > 0.84) k.shot.sprite.alpha = 1 - soft(t, 0.84, 1);
  });
}

// ---------------------------------------------------------------------
// 2. The gift: the piece alone in the dark, turning; then it falls onto the
//    square it gives itself up on, and that square is all the light there is.
// ---------------------------------------------------------------------

export async function gift(k: Cine): Promise<void> {
  const { fx, c } = k;
  const col = c.event === 'brilliant' ? 0x2ee6d0 : c.event === 'great' ? 0x5fb8ff : pick([0x2ee6d0, 0xf5b83d, 0x2ee6d0]);
  let { s } = k;
  s.floor = null;
  s.sky.a = lin(0x6a6c78, 0.1);
  s.sky.b = lin(col, 0.05);
  s.key.color = [0, 0, 0];
  const a = k.hero({ size: 2 });
  a.at = [0, 0, 0];
  s.rims = [{ dir: norm([-0.75, 0.5, -0.45]), color: lin(0xdfe8ff, 0.2) }, { dir: norm([0.8, -0.2, -0.5]), color: lin(col, 0.2) }];
  s.camera.fov = 15;
  s.camera.blur = 0.3;
  k.dust([0xdfe8ff, col], { count: 30, at: [0, 0, 0.8], box: [2.2, 1.4, 1.4] });
  fx.sfx('choir', { gain: 0.45 });
  fx.audio.lowpass(900, 300);
  const axis = norm([rand(0.1, 0.35), 1, rand(-0.25, 0.25)]);
  const side = chance(0.5) ? 1 : -1;
  await k.run(1320, (_, t) => {
    const turn = side * mix(-150, 24, E.inOutSine(t));
    a.turn = axisAngle(axis, deg(turn));
    s.rims[0].color = lin(0xdfe8ff, 0.4 + 2 * soft(t, 0.1, 0.6));
    s.rims[1].color = lin(col, 0.3 + 1.5 * soft(t, 0.2, 0.7));
    s.key.color = lin(0xf2f5ff, 0.7 * soft(t, 0.5, 1));
    s.key.at = [-3, 3, 4];
    s.key.to = [0, 0, 0];
    s.camera.orbit([0, 0, 0], mix(-6, 5, t), mix(-5, 7, t), mix(6.6, 5.6, E.inOutSine(t)));
    s.camera.roll = deg(side * mix(-6, 4, t));
  });
  // Black for a breath: the longest moment is the one before the blow.
  fx.audio.duck(1, 40);
  const dark = k.next();
  dark.floor = null;
  dark.lens.veil = [0, 0, 0, 1];
  await k.wait(fx.safe ? 60 : 150);
  // The square.
  s = k.next();
  const all = k.position({ standing: false });
  const me = all.get(c.to);
  const at = k.square(c.to);
  boardNight(k, { key: 1.1 });
  // A narrow light on the piece itself: it keeps its own color.
  Object.assign(s.key, { at: [at.x - 1.6, 5.2, at.z + 2.4], to: [at.x, 0.1, at.z], inner: 1.5, outer: 9, soft: 3 });
  const lamp = k.lamp(c.to, col, 1.6, 0.7);
  const glow = k.light([at.x, 0.5, at.z], col, 1.6, 0.8);
  const ring = k.ring(at.x, at.z, col, 1.2);
  const ring2 = k.ring(at.x, at.z, 0xffffff, 0.7);
  if (me) {
    me.actor.size = 1.02;
    me.rise(0);
  }
  s.camera.fov = 16;
  s.camera.blur = 0.45;
  fx.audio.unduck(260);
  fx.audio.openFilter(40);
  fx.sfx('sub-drop', { gain: 1 });
  fx.sfx('impact', { gain: 0.8 });
  fx.sfx('slam', { gain: 0.5 });
  k.hit(1.3);
  void k.veil(col, 0.55, 220);
  k.sparks([at.x, 0.15, at.z], [0xffffff, col], 1.5, { dir: [0, 1, 0], cone: 1.1, light: 6 });
  const words = (async () => {
    await k.wait(260);
    await k.card({ title: pick(['A GIFT.', 'TAKE IT.', 'FOR THE CAUSE', 'WORTH IT.']) }, { style: 'noir', hold: 720, accent: col });
  })();
  // A little toward the middle of the board: past its edge there is only the dark.
  const look: Vec3 = [at.x * 0.8, 0.1, at.z * 0.8];
  const tilt = side * 0.32;
  await k.run(1500, (_, t) => {
    lamp.level = 0.85 + 0.95 * Math.exp(-t * 7) + 0.05 * Math.sin(s.time * 9);
    glow.color = lin(col, 0.16 + 1.7 * Math.exp(-t * 6));
    ring.radius = 4.2 * E.outCubic(unit(t * 1.4));
    ring.level = 1.2 * (1 - unit(t * 1.4));
    ring2.radius = 2.6 * E.outCubic(unit(t * 1.9));
    ring2.level = 0.7 * (1 - unit(t * 1.9));
    if (me) {
      // It lands askew, bounces once and rights itself.
      const wob = Math.exp(-t * 6) * Math.cos(t * 22);
      me.actor.turn = qturn(LYING, [0, 1, 0], tilt * Math.exp(-t * 5.5) * Math.cos(t * 13));
      me.actor.at = [at.x, 0.09 + 0.16 * Math.abs(wob) * (1 - unit(t * 3)), at.z];
    }
    s.camera.orbit(look, mix(-16, 6, E.outSine(t)) * side, mix(47, 55, t), mix(4.6, 5.3, E.outCubic(t)));
    s.camera.roll = deg(side * mix(13, 3, E.outCubic(t)));
  });
  await words;
}

// ---------------------------------------------------------------------
// 3. Pillar: light from the sky comes down on the victim and burns it away.
// ---------------------------------------------------------------------

export async function pillar(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const col = c.mover === 'w' ? pick([0xff2a3a, 0x7a86ff]) : 0xff2a3a;
  const v = c.event === 'mate' ? k.king({ size: 1.35, yaw: 14 }) : k.victim({ size: 1.35, yaw: 14 });
  s.sky = { mode: SKY_MOON, a: lin(col === 0xff2a3a ? 0x3a1620 : 0x262c50, 0.45), b: lin(col === 0xff2a3a ? 0xffc8c4 : 0xd6dcff), c: lin(0xffffff), smoke: 1, stars: 0.3, light: 0.55, extra: 1, sun: [0.12, 0.3, -1], size: 0.2, horizon: 0 };
  s.fog = { density: 0.05, start: 6 };
  s.floor!.pale = lin(0x5a5660);
  s.key.color = lin(0xdfe4ff, 0.25);
  s.rims = [{ dir: norm([0.2, 0.6, -0.8]), color: lin(0xffe0dc, 1.1) }, { dir: norm([-0.8, 0.2, -0.5]), color: lin(col, 0.5) }];
  s.pool = { x: 0, z: 0, radius: 1.5, level: 0, color: lin(col) };
  const low = k.light([0, 0.2, 0.7], col, 0, 1.4);
  const wide = k.light([0, 1.4, 0.4], col, 0, 3);
  const base = k.glowBall([0, 0.12, 0], col, 1.6);
  const core = { points: [[0, 9, -0.05], [0, 4, -0.05], [0, 0, -0.05]] as Vec3[], width: 0.32, color: lin(mixHex(col, 0xffffff, 0.45)), light: 0, kind: BEAM };
  const veils = [-0.75, -0.42, 0.36, 0.7].map((x) => ({ points: [[x * 1.25, 9, -0.7], [x, 0, -0.45]] as Vec3[], width: rand(0.2, 0.42), color: lin(col), light: 0, kind: SHAFT }));
  k.always(() => {
    if (core.light > 0.01) s.ribbons.list.push(core);
    for (const q of veils) if (q.light > 0.01) s.ribbons.list.push(q);
  });
  s.camera.fov = 16;
  s.camera.blur = 0.2;
  fx.sfx('riser', { gain: 0.4, hitIn: 620 });
  fx.sfx('lock', { gain: 0.4 });
  const speck = k.flare([0, 5.2, -1], 0xffffff, 0.8);
  await k.run(620, (_, t) => {
    // A thread of light finds it first.
    core.width = 0.03;
    core.light = 1.4 * soft(t, 0.2, 0.9);
    speck.level = 0.6 * t;
    low.color = lin(col, 0.5 * t);
    s.camera.orbit([0, 0.92, 0], mix(-16, -11, t), mix(6, 5, t), mix(6.7, 6.3, t));
    s.camera.roll = deg(-3);
  });
  speck.level = 0;
  fx.sfx('stage-bolt', { gain: 0.9 });
  fx.sfx('stage-column', { gain: 0.85 });
  fx.sfx('sub-drop', { gain: 1 });
  k.hit(1.5);
  void k.veil(0xffffff, 0.9, 190);
  const bolts = [0, 1, 2].map(() => k.bolt([rand(-0.3, 0.3), 6, -0.3], [rand(-0.12, 0.12), 0.05, 0.1], 0xffffff, { width: 0.05, light: 9, rough: 0.12, branches: 3, every: 0.07 }));
  k.smoke([0, 0.15, 0.1], 14, 0x4a2a30, { spread: [0.7, 0.1, 0.5], size: [0.5, 1.1], cover: 0.32, speed: [0.5, 1.8] });
  const ring = k.ring(0, 0, col, 1);
  const words = (async () => {
    await k.wait(520);
    await k.card({ chapter: 'THE VERDICT', title: pick(['JUDGMENT.', 'SENTENCED.', 'NO APPEAL.']) }, { hold: 680, accent: col });
  })();
  let ash = 0;
  await k.run(1900, (_, t) => {
    const on = 1 - soft(t, 0.5, 0.8);
    core.width = 0.3 * (0.35 + 0.65 * on) * (1 + 0.6 * Math.exp(-t * 16));
    core.light = 4.6 * on * (0.92 + 0.08 * Math.sin(s.time * 70));
    veils.forEach((q, i) => (q.light = 0.7 * on * (0.7 + 0.3 * Math.sin(s.time * 3 + i * 2))));
    for (const b of bolts) b.power = on * (0.5 + 0.5 * Math.exp(-t * 3));
    base.level = 1.5 * on;
    s.pool.level = 1.3 * on + 0.25 * (1 - t);
    low.color = lin(col, 3 * on + 0.6 * (1 - t));
    wide.color = lin(col, 1.6 * on);
    ring.radius = 5 * E.outCubic(unit(t * 1.2));
    ring.level = 1 - unit(t * 1.2);
    // White hot, then eaten from the edges.
    v.heat = lin(mixHex(col, 0xffffff, 0.75), 3.4);
    v.heatK = 0.9 * (1 - soft(t, 0.1, 0.5));
    v.burnColor = lin(mixHex(col, 0xffb060, 0.5), 3);
    v.burn = soft(t, 0.14, 0.82);
    ash += clock.lastScaledDt;
    if (ash > 34 && t < 0.8) {
      ash = 0;
      const p = v.point(rand(-0.32, 0.32), rand(-0.4, 0.42));
      s.motes.emit({ at: p, count: 3, kind: SPLINTER, spread: 0.05, dir: [0.15, 1, 0.2], cone: 0.7, speed: [0.3, 1.3], life: [0.8, 1.9], size: [0.008, 0.022], colors: [0x2a2024, 0x4a2c2c, 0xff7a4a], light: 1, cover: 1, drag: 0.7, gravity: 0.4, spin: 5 });
      s.motes.emit({ at: p, count: 3, kind: STREAK, spread: 0.05, dir: [0.1, 1, 0.1], cone: 0.5, speed: [0.5, 2], life: [0.4, 1.1], size: [0.004, 0.01], colors: [0xffffff, col], light: 5, drag: 0.8, gravity: 0.6 });
    }
    if (on > 0.3) k.hit(0.045);
    s.camera.orbit([0, mix(0.92, 0.8, t), 0], mix(-11, 9, E.outSine(t)), mix(5, 9, t), mix(6.3, 5.7, E.outCubic(t)));
    s.camera.roll = deg(mix(-3, 3, t));
  });
  await words;
}

export function mixHex(a: number, b: number, k: number): number {
  const ch = (h: number) => Math.round(mix((a >> h) & 255, (b >> h) & 255, k));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

// ---------------------------------------------------------------------
// 4. Galaxy: the screen breaks around the hero, it falls through space and
//    lands on what is left of the board, between everything it attacks.
// ---------------------------------------------------------------------

export async function galaxy(k: Cine): Promise<void> {
  const { fx } = k;
  const grab = grabWorld(fx);
  const targets = aims(k);
  const cyan = 0x38d6ff;
  try {
    await throughGlass(k, grab, { tint: cyan, fall: true });
    // What is left of the board, adrift.
    k.next();
    await island(k, targets, cyan);
  } finally {
    destroyGrab(grab);
  }
}

/**
 * The picture of a moment ago is glass: it cracks where the move landed, bursts
 * into the room, and the hero comes through it out of deep space. `fall`: at
 * the end it drops away again. Returns the hero and the camera's distance.
 */
export async function throughGlass(k: Cine, grab: ReturnType<typeof grabWorld>, o: { tint: number; fall?: boolean }): Promise<{ h: Actor; cam: number }> {
  const { fx, c, s } = k;
  const { tint } = o;
  deepSpace(k, 0.75);
  // The glass: exactly where the game's picture was.
  const pane = k.shot.pane(grab.texture, fx.W, fx.H);
  const glass = s.add(pane, { size: 8, thick: 0.008 });
  const tan = Math.tan(deg(14));
  const m = Math.max(fx.W, fx.H), n = Math.min(fx.W, fx.H);
  // Its shorter side fills the shorter side of the view.
  const dist = (8 * (n / m)) / 2 / tan;
  s.camera.fov = 14;
  s.camera.at = [0, 0, 0];
  s.camera.eye = [0, 0, dist + 0.032];
  s.camera.hand = 0;
  glass.flat = 1;
  glass.casts = false;
  const p = fx.toScreen(fx.center(c.to));
  const hit = { x: (p.x - fx.W / 2) / m, y: (fx.H / 2 - p.y) / m };
  const from: Vec3 = [hit.x * 8, hit.y * 8, 0];
  s.key.color = [0, 0, 0];
  const film = { ...s.lens };
  k.plain();
  // It holds, and one thinks nothing of it. Then the first cracks.
  fx.audio.lowpass(500, 260);
  const lit = k.flare(from, 0xffffff, 2.4);
  const glow = k.light(add(from, [0, 0, 0.5]), tint, 0, 1.6);
  const pale = mixHex(tint, 0xffffff, 0.7);
  const cracks = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2 + rand(-0.25, 0.25);
    return k.bolt(add(from, [0, 0, 0.06]), add(from, [Math.cos(a) * rand(1.6, 4), Math.sin(a) * rand(1.6, 4), 0.06]), pale, { width: 0.022, light: 4, rough: 0.12, branches: 3, every: 9 });
  });
  fx.sfx('glass-crack', { gain: 0.9 });
  fx.sfx('glass-crack', { gain: 0.8, delay: 130 });
  await k.run(300, (_, t) => {
    lit.level = 1.2 * soft(t, 0.1, 1);
    cracks.forEach((b, i) => (b.power = soft(t, i * 0.05, 0.2 + i * 0.05)));
    s.camera.jolt = 0.12;
  });
  // It gives way.
  fx.audio.openFilter(40);
  fx.sfx('glass', { gain: 1 });
  fx.sfx('sub-drop', { gain: 1 });
  fx.sfx('explosion', { gain: 0.5 });
  for (const b of cracks) b.power = 0;
  const d = k.shot.debris(pane, fx.quality === 0 ? 30 : 74, hit);
  d.gravity = 0.04;
  d.drag = 0.5;
  // Out of the way of what comes through the middle, and away from the blow.
  d.burst([0.01, 0, -0.06], 0.16, { up: 0, spin: 1 });
  d.burst([hit.x, hit.y, -0.12], 0.3, { up: 0, spin: 2.6 });
  glass.debris = d;
  glass.core = lin(pale, 1.8);
  s.lens.film = 1;
  Object.assign(s.lens, { bloom: film.bloom, vignette: film.vignette, fringe: film.fringe, grain: film.grain });
  k.hit(1.4);
  void k.veil(tint, 0.5, 200);
  k.sparks(from, [0xffffff, tint], 1.5, { light: 5 });
  const h = k.hero({ size: 1.9 });
  const spin = norm([0.75, 0.55, rand(-0.3, 0.3)]);
  s.rims = [{ dir: norm([-0.6, 0.6, -0.5]), color: lin(tint, 2.2) }, { dir: norm([0.8, -0.1, -0.5]), color: lin(0xa86cff, 2) }];
  s.key = { at: [-3, 4, 7], to: [0, 0, 0], color: lin(0xf0f4ff, 1), inner: 8, outer: 16, soft: 3 };
  k.dust([0xffffff, 0xa8c8ff], { count: 40, at: [0, 0, 1], box: [4, 2.4, 3], light: 1.4 });
  // From where the camera stands: its face never falls into the dark.
  k.light([-1.2, 1.6, 7.5], 0xeef2ff, 1.5, 9);
  s.camera.hand = 0.003;
  const cam = 11.5;
  await k.run(o.fall ? 1500 : 1250, (_, t) => {
    glass.flat = 1 - soft(t, 0, 0.12);
    lit.level = 1.4 * (1 - soft(t, 0, 0.25));
    glow.color = lin(tint, 3 * (1 - soft(t, 0, 0.4)));
    const out = E.outCubic(unit(t / 0.75));
    h.at = mixV([from[0] * 0.4, from[1] * 0.4, -3.4], [0.15, -0.05, mix(1.6, 2.6, t)], out);
    h.turn = axisAngle(spin, mix(-4.6, o.fall ? 0.7 : 0.12, E.outQuad(t)));
    s.camera.eye = [mix(0, 0.7, t), mix(0, 0.35, t), mix(dist, cam, E.outCubic(t))];
    s.camera.roll = deg(mix(0, -9, E.inOutSine(t)));
    s.camera.at = mixV([0, 0, 0], h.at, soft(t, 0.1, 0.7));
    s.camera.blur = 0.3 * soft(t, 0.1, 0.5);
    // Before the cut it falls away, faster and faster.
    if (o.fall && t > 0.86) {
      const q = E.inCubic((t - 0.86) / 0.14);
      h.at = add(h.at, [0, -q * 1.2, -q * 5]);
      s.lens.rush = [0.5, 0.5, 0.4 * q];
    }
  });
  return { h, cam };
}

/** Stars, and a bank of gas in the direction of `heart`. */
/** Black space; the gas glows beside what is in the middle, not behind it. */
export function deepSpace(k: Cine, light: number, heart: Vec3 = [chance(0.5) ? 0.24 : -0.36, 0.14, -0.95]): void {
  const { s } = k;
  s.sky = { mode: SKY_SPACE, a: lin(0x2f7dff, 0.3), b: lin(0xb03cff, 0.3), c: lin(0xd8e4ff), smoke: 1, stars: 1, light, extra: 1, sun: heart, size: 0.3, horizon: 0 };
  s.floor = null;
  s.fog.density = 0;
  s.ambient = { sky: lin(0x5a64a8, 0.16), ground: lin(0x5a2c78, 0.12) };
}

/** Behind what the camera looks down on, a little to the side: there the gas glows. */
function behind(yaw: number, pitch: number, aside = 24, above = 26): Vec3 {
  const a = deg(yaw + aside), b = deg(pitch - above);
  return [-Math.sin(a) * Math.cos(b), -Math.sin(b), -Math.cos(a) * Math.cos(b)];
}

async function island(k: Cine, targets: string[], light: number): Promise<void> {
  const { s, fx, c } = k;
  const at = k.square(c.to);
  const focus = targets.reduce<Vec3>((m, sq) => add(m, scale([k.square(sq).x, 0, k.square(sq).z], 1 / targets.length)), [0, 0, 0]);
  // A little below the middle of it all: the words stand there.
  const look = add(mixV([at.x, 0, at.z], focus, targets.length ? 0.45 : 0), [0, 0, 0.55]);
  const yaw = rand(-20, 20);
  deepSpace(k, 0.6, behind(yaw, 56));
  s.key = { at: [look[0] - 3, 7, look[2] + 4], to: look, color: lin(0xdfe6ff, 0.5), inner: 14, outer: 34, soft: 3 };
  s.rims = [{ dir: norm([-0.8, 0.35, -0.4]), color: lin(0x5a8cff, 1.8) }, { dir: norm([0.8, 0.25, 0.2]), color: lin(0xc06cff, 1.2) }];
  const slab = k.slab([c.to, ...targets]);
  const all = k.position({ slab });
  // What the move is about still holds together; the farther away, the more of it has gone.
  const places = [c.to, ...targets].map((sq) => k.square(sq));
  slab.scatter((p) => {
    const d = Math.min(...places.map((q) => Math.hypot(p.x - q.x, p.z - q.z)));
    const out = norm([p.x - look[0], 0, p.z - look[2]]);
    const far = Math.max(0, d - 1.15);
    const tilt = rand(-0.02, 0.02) + far * rand(0.1, 0.3);
    return {
      at: add(scale(out, 0.04 + far * rand(0.3, 0.7)), [0, rand(-0.05, 0.05) - far * rand(0.05, 0.75), 0]),
      axis: norm([rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)]),
      angle: tilt,
      drift: scale(add(out, [0, rand(-0.6, 0.2), 0]), 0.03 + far * 0.07),
      spin: rand(-0.12, 0.12) * Math.min(1, far),
    };
  });
  k.always(() => {
    for (const st of all.values()) st.rise(0);
  });
  // Grit between the fragments.
  s.motes.emit({ at: look, spread: [4.5, 0.6, 4.5], count: 70, kind: SPLINTER, speed: [0.01, 0.08], life: [4, 7], size: [0.012, 0.05], colors: [0x5a6a9a, 0x6a4a8a, 0x2a2a38], light: 0.6, cover: 1, spin: 0.7, drag: 0.05 });
  const lamp = k.tile(c.to, light, slab);
  const alarm = targets.map((sq) => k.tile(sq, 0xff2a22, slab));
  const far = k.tall ? 12.5 : 10;
  s.camera.fov = 17;
  s.camera.blur = 0.22;
  const me = all.get(c.to);
  if (me) me.actor.visible = false;
  const h = k.hero({ size: 0.98, thick: 0.17 });
  const spin = norm([1, 0.4, 0.5]);
  fx.sfx('reverse', { gain: 0.5, hitIn: 520 });
  await k.run(540, (_, t) => {
    const q = E.inQuad(t);
    h.at = mixV([at.x + 1.4, 7.5, at.z + 5.5], [at.x, 0.09, at.z], q);
    h.turn = slerp(qturn(LYING, spin, 3.4 * (1 - q)), LYING, q * q);
    s.camera.orbit(look, yaw - 9, 60, far * mix(1.25, 0.96, E.outQuad(t)));
    s.camera.roll = deg(mix(16, 9, t));
    s.lens.rush = [0.5, 0.5, 0.3 * (1 - t)];
  });
  s.lens.rush = [0.5, 0.5, 0];
  fx.sfx('impact', { gain: 0.9 });
  fx.sfx('boom', { gain: 0.8 });
  k.hit(1.4);
  void k.veil(light, 0.5, 200);
  k.sparks([at.x, 0.2, at.z], [0xffffff, light], 1.4, { dir: [0, 1, 0], cone: 1.1 });
  const words = (async () => {
    await k.wait(560);
    await k.card({ title: targets.length > 2 ? 'ALL OF THEM.' : 'PICK ONE.' }, { hold: 700, accent: light });
  })();
  await k.run(1900, (_, t) => {
    lamp.level = 1 + 1.1 * Math.exp(-t * 8);
    // It lands askew and rights itself; the fragment gives way under it for a moment.
    const p = slab.carry(slab.cell(at.x, at.z), [at.x, 0.09 - 0.16 * Math.exp(-t * 6) * Math.sin(Math.min(1, t * 9) * Math.PI), at.z], qturn(LYING, [0, 1, 0], 0.34 * Math.exp(-t * 7) * Math.cos(t * 15)));
    Object.assign(h, p);
    // One after the other, on the beat.
    alarm.forEach((a, i) => {
      const w = 0.1 + i * 0.1;
      a.level = t < w ? 0 : 0.95 + 1.1 * Math.exp(-(t - w) * 15);
    });
    s.camera.orbit(look, yaw + mix(-9, 12, E.outSine(t)), mix(60, 48, t), far * mix(0.96, 0.78, E.outCubic(t)));
    s.camera.roll = deg(mix(9, 1, t));
  });
  await words;
}

// ---------------------------------------------------------------------
// 4b. Adrift: the board one plays on cracks, light comes through, and it
//     drifts apart among the stars; then everything snaps back together.
// ---------------------------------------------------------------------

export async function adrift(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const marks = aims(k);
  const col = heroColor(k, marks);
  const at = k.square(c.to);
  const own = [c.to, ...marks, ...[...fx.board.pieces.keys()].filter((q) => q !== c.to && !marks.includes(q))];
  const slab = k.slab(own.slice(0, fx.quality === 0 ? 20 : 34));
  const all = k.position({ slab });
  const [from, to] = k.clearWay(c.to, 50);
  const dir = Math.sign(to - from);
  deepSpace(k, 0.7, behind((from + to) / 2, 24, 14, 20));
  s.key = { at: [at.x - 2.4, 6.4, at.z + 3], to: [at.x, 0.9, at.z], color: [0, 0, 0], inner: 4, outer: 20, soft: 3 };
  s.rims = [{ dir: norm([-0.8, 0.35, -0.4]), color: lin(0x6aa0ff, 1.5) }, { dir: norm([0.8, 0.2, -0.3]), color: lin(0xc06cff, 1.3) }];
  const lamp = k.tile(c.to, col, slab);
  const alarm = marks.map((sq) => k.tile(sq, 0xff2a22, slab));
  const hero = all.get(c.to);
  const eyes = hero ? k.eyes(hero.actor, hero.color, hero.type, c.eye, { size: 0.32, light: 0.35 }) : null;
  const film = between(k, [slab.actor, ...[...all.values()].map((st) => st.actor)]);
  const fly = swoop(k);
  // Where every fragment floats once it is loose.
  slab.scatter((p) => {
    const dx = p.x - at.x, dz = p.z - at.z;
    const d = Math.hypot(dx, dz);
    if (slab.cell(at.x, at.z) === p.index) return { at: [0, 0.85, 0], axis: [0.3, 0, 1], angle: 0.06 * dir, drift: [0, 0.03, 0], spin: 0.02 };
    const out: Vec3 = [dx / (d || 1), 0, dz / (d || 1)];
    return {
      at: add(scale(out, 0.35 + d * rand(0.16, 0.4)), [0, rand(-1.5, 0.5) - d * 0.06, 0]),
      axis: norm([rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)]),
      angle: rand(0.08, 0.2) + d * rand(0.02, 0.07),
      drift: add(scale(out, 0.05), [0, rand(-0.07, 0.05), 0]),
      spin: rand(-0.12, 0.12),
    };
  });
  let yaw = 0, up = 0;
  k.always(() => {
    for (const st of all.values()) st.rise(E.outBack(up), yaw);
  });
  const seam = lin(mixHex(col, 0xffffff, 0.35), 1);
  film(0);
  slab.whole = 1;
  fx.sfx('glass-crack', { gain: 0.8, rate: 0.7 });
  fx.sfx('riser', { gain: 0.5, hitIn: 620 });
  fx.sfx('stomp', { gain: 0.5, delay: 80 });
  fx.audio.lowpass(500, 260);
  void k.dissolve(0, 1, 120);
  // It strains: light between the fragments.
  await k.run(620, (_, t) => {
    const strain = E.inQuad(t);
    slab.whole = 1 - 0.045 * strain * (1 + 0.25 * Math.sin(t * 46));
    slab.actor.core = scale(seam, 7 * strain);
    fly(0.1 * strain, [at.x, 0.4, at.z], from, 30, 9, 0);
    film(0.24 * strain);
    s.camera.jolt = Math.max(s.camera.jolt, 0.34 * strain);
  });
  fx.audio.openFilter(40);
  fx.sfx('explosion', { gain: 0.75 });
  fx.sfx('sub-drop', { gain: 1 });
  k.hit(1.4);
  void k.veil(col, 0.5, 200);
  k.sparks([at.x, 0.2, at.z], [0xffffff, col], 2, { dir: [0, 1, 0], cone: 1.3 });
  s.motes.emit({ at: [at.x * 0.5, 0, at.z * 0.5], spread: [3.6, 0.2, 3.6], count: 90, kind: SPLINTER, dir: [0, 1, 0], cone: 1, speed: [0.3, 2.2], life: [2.4, 4.4], size: [0.012, 0.06], colors: [fx.board.theme.light, fx.board.theme.dark, 0x2a2a38], light: 0.7, cover: 1, spin: 3, drag: 1.4 });
  k.dust([0xffffff, 0xa8c8ff], { count: 30, at: [at.x, 1, at.z], box: [4, 2, 3], light: 1.3 });
  const look: Vec3 = [at.x, 1.2, at.z];
  const wide = k.tall ? 1.25 : 1;
  await k.run(1050, (_, t) => {
    const q = E.outExpo(t);
    slab.whole = 0.955 * (1 - q);
    up = unit((t - 0.02) / 0.6);
    yaw = from * E.inOutCubic(t);
    slab.actor.core = mixV(scale(seam, 7), lin(0x1a1a22), soft(t, 0, 0.7));
    fly(mix(0.1, 1, E.inOutCubic(t)), look, from, 24, 6.6 * wide, dir * 7);
    film(mix(0.24, 1, soft(t, 0, 0.6)));
    s.key.color = lin(0xf0f3ff, 1.2 * soft(t, 0.1, 0.8));
    s.camera.blur = 0.3 * t;
    lamp.level = 0.9 * soft(t, 0.4, 0.8);
  });
  const words = (async () => {
    await k.wait(120);
    await k.card({ title: pick(['THE BOARD GAVE WAY', 'OUT OF THIS WORLD', 'NO GROUND LEFT', 'ZERO GRAVITY']) }, { hold: 720, accent: col });
  })();
  await k.run(1650, (_, t) => {
    yaw = mix(from, to, E.inOutSine(t));
    fly(1, look, yaw, mix(24, 15, E.inOutSine(t)), mix(6.6, 5.6, E.outSine(t)) * wide, dir * mix(7, -3, t));
    eyes?.set(soft(t, 0.04, 0.1) * (1 + Math.exp(-(t - 0.08) * 10)) * 0.75);
    lamp.level = 0.9 + 0.08 * Math.sin(s.time * 5);
    alarm.forEach((a, i) => {
      const w = 0.12 + i * 0.09;
      a.level = t < w ? 0 : 0.95 + 0.9 * Math.exp(-(t - w) * 16);
    });
  });
  await words;
  // Back: faster and faster, and shut.
  fx.sfx('reverse', { gain: 0.7, hitIn: 660 });
  eyes?.set(0);
  await k.run(660, (_, t) => {
    const q = E.inCubic(t);
    slab.whole = q;
    up = 1 - soft(t, 0.25, 0.9);
    yaw = to * (1 - E.inOutCubic(t));
    fly(1 - E.inOutCubic(t), look, to, 15, 5.6 * wide, dir * -3);
    film(1 - soft(t, 0.35, 1));
    s.key.color = lin(0xf0f3ff, 1.2 * (1 - t));
    s.camera.blur = 0.3 * (1 - t);
    lamp.level = 0.9 * (1 - q);
    for (const a of alarm) a.level = 0.95 * (1 - q);
  });
  slab.whole = 1;
  fx.sfx('slam', { gain: 0.8 });
  fx.sfx('impact', { gain: 0.6 });
  fx.shake(0.4);
  await k.dissolve(1, 0, 130);
}

// ---------------------------------------------------------------------
// 5. Ascension: the pawn burns in a column of light, and something else stands there.
// ---------------------------------------------------------------------

export async function ascension(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const gold = 0xffc04a;
  const promo = (c.facts.promotion ?? c.heroType) as PieceType;
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(0x6a5a48, 0.12);
  s.sky.b = lin(0xb08a50, 0.1);
  s.fog = { density: 0.075, start: 5 };
  s.floor!.pale = lin(0x6e6252);
  s.floor!.deep = lin(0x120e0a);
  s.key = { at: [-2.6, 4.6, 3.6], to: [0, 0.8, 0], color: lin(0xfff0d8, 0.5), inner: 4, outer: 14, soft: 3 };
  s.rims = [{ dir: norm([-0.7, 0.5, -0.5]), color: lin(0xffe2b0, 1.2) }, { dir: norm([0.8, 0.3, -0.5]), color: lin(gold, 0.8) }];
  const pawn = k.piece(c.mover, 'p', { size: 1.15, yaw: 12 });
  const queen = k.piece(c.mover, promo, { size: 1.8, yaw: 12 });
  queen.burn = 1;
  queen.burnColor = lin(gold, 4);
  queen.visible = false;
  const col = { points: [[0, 9, 0], [0, 4, 0], [0, 0, 0]] as Vec3[], width: 0.02, color: lin(0xffd890), light: 0, kind: BEAM };
  const veil = [-0.55, 0.05, 0.6].map((x) => ({ points: [[x * 0.8, 9, -0.25], [x, 0, -0.2]] as Vec3[], width: rand(0.45, 0.75), color: lin(0xff9a3a), light: 0, kind: SHAFT }));
  k.always(() => {
    if (col.light > 0.01) s.ribbons.list.push(col);
    for (const q of veil) if (q.light > 0.01) s.ribbons.list.push(q);
  });
  s.pool = { x: 0, z: 0, radius: 1.4, level: 0, color: lin(gold) };
  const low = k.light([0, 0.25, 0.8], gold, 0, 1.3);
  const mid = k.light([0, 1.3, 0.9], gold, 0, 2);
  k.dust([0xffe0a0], { count: 40, at: [0, 1.1, 0.3], box: [1.8, 1.2, 1.2], rise: 0.12, light: 1.6 });
  s.camera.fov = 16;
  s.camera.blur = 0.26;
  fx.sfx('choir', { gain: 0.55 });
  fx.sfx('riser', { gain: 0.45, hitIn: 1150 });
  let acc = 0;
  const rise = (n: number) => {
    acc += clock.lastScaledDt * n;
    if (acc < 30) return;
    s.motes.emit({ at: [0, 0.1, 0], spread: [0.6, 0.1, 0.45], count: Math.floor(acc / 30), kind: STREAK, dir: [0, 1, 0], cone: 0.08, speed: [1.2, 3.8], life: [0.5, 1.2], size: [0.005, 0.012], colors: [0xffffff, 0xffd070], light: 5, drag: 0.2, gravity: 0.8 });
    acc %= 30;
  };
  await k.run(1150, (_, t) => {
    const on = E.inQuad(t);
    col.width = mix(0.015, 0.2, on);
    col.light = 1.2 + 2.2 * on;
    for (const q of veil) q.light = 0.5 * on;
    pawn.heat = lin(0xffd890, 3.2);
    pawn.heatK = 0.95 * soft(t, 0.35, 1);
    pawn.stand(0, 0, 0.42 * E.inOutSine(t));
    pawn.turn = euler(deg(12 + 250 * E.inQuad(t)));
    s.pool.level = 0.9 * on;
    low.color = lin(gold, 2 * on);
    mid.color = lin(gold, 1.2 * on);
    rise(1 + 5 * on);
    s.camera.orbit([0, mix(0.62, 1.05, t), 0], mix(-16, -4, t), mix(3, 7, t), mix(5.2, 6.4, E.inOutSine(t)));
    s.camera.roll = deg(-3);
    s.camera.jolt = Math.max(s.camera.jolt, 0.14 * on);
  });
  pawn.visible = false;
  queen.visible = true;
  fx.sfx('sub-drop', { gain: 0.8 });
  fx.sfx('stage-column', { gain: 0.8 });
  fx.sfx('bell', { gain: 0.8 });
  fx.sfx('chime', { gain: 0.5, delay: 120 });
  k.hit(1.3);
  void k.veil(0xfff0c8, 0.95, 320);
  k.sparks([0, 0.9, 0.2], [0xffffff, 0xffd070, gold], 1.8, { light: 6 });
  const ring = k.ring(0, 0, gold, 1.2);
  const words = (async () => {
    await k.wait(540);
    await k.card({ chapter: 'ASCENSION', title: promo === 'q' ? pick(['LONG LIVE THE QUEEN', 'FROM PAWN TO POWER', 'CROWNED.']) : pick(['REBORN', 'FROM PAWN TO POWER']) }, { style: 'trailer', hold: 900, accent: gold });
  })();
  const eyes = k.eyes(queen, c.mover, promo, 0xffe0a0, { size: 0.16, light: 0.5 });
  await k.run(1900, (_, t) => {
    const on = 1 - soft(t, 0.12, 0.62);
    col.width = 0.2 + 0.55 * Math.exp(-t * 12);
    col.light = 3.6 * on;
    for (const q of veil) q.light = 0.5 * on + 0.1;
    // Out of the fire, from the foot to the crown.
    queen.burn = 1 - soft(t, 0, 0.36);
    queen.heat = lin(0xffe2a8, 2.6);
    queen.heatK = 0.7 * (1 - soft(t, 0.05, 0.5));
    queen.turn = euler(deg(mix(-34, 12, E.outCubic(t))));
    s.pool.level = 0.9 * on + 0.22;
    low.color = lin(gold, 2.6 * on + 0.5);
    mid.color = lin(gold, 1.6 * on + 0.3);
    s.key.color = lin(0xfff0d8, mix(0.5, 1.5, soft(t, 0.2, 0.7)));
    ring.radius = 5 * E.outCubic(unit(t * 1.3));
    ring.level = 1.2 * (1 - unit(t * 1.3));
    eyes.set(0.8 * soft(t, 0.42, 0.46) * (1 + 1.4 * Math.exp(-Math.max(0, t - 0.46) * 14)));
    rise(5 * on + 0.6);
    s.camera.orbit([0, 1.05, 0], mix(-4, 9, E.outSine(t)), mix(7, 3, t), mix(6.6, 5.7, E.outCubic(t)));
    s.camera.roll = deg(mix(-3, 2, t));
  });
  await words;
}

// ---------------------------------------------------------------------
// 6. Fortress: the king and the rook change places, and stone walls come up
//    out of the board around them. Torches, dust, a moon behind the towers.
// ---------------------------------------------------------------------

export async function fortress3d(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const all = k.position();
  const short = c.facts.isCastle === 'k';
  const rank = c.mover === 'w' ? '1' : '8';
  const rookSq = (short ? 'f' : 'd') + rank;
  const pk = k.square(c.to), pr = k.square(rookSq);
  const from = { k: k.square(c.from), r: k.square((short ? 'h' : 'a') + rank) };
  const mid: Vec3 = [(pk.x + pr.x) / 2, 0.42, pk.z];
  const near = mid[2] > 0 ? 1 : -1;
  // From outside the board, where nothing stands in front of them.
  const yaw = (near > 0 ? 0 : 180) + rand(12, 22) * (mid[0] > 0 ? -1 : 1);
  const back: Vec3 = [Math.sin(deg(yaw)), 0, Math.cos(deg(yaw))];
  boardNight(k);
  s.sky = { ...s.sky, mode: SKY_MOON, a: lin(0x2b3350, 0.34), b: lin(0xccd8ff), c: lin(0xffffff), stars: 0.5, light: 0.62, sun: [-back[0] + 0.34 * back[2], 0.3, -back[2] - 0.34 * back[0]], size: 0.13 };
  s.fog = { density: 0.035, start: 7 };
  Object.assign(s.key, { at: [mid[0] + back[0] * 3 - back[2] * 2.4, 5, mid[2] + back[2] * 3 + back[0] * 2.4], to: [mid[0], 0.3, mid[2]], color: lin(0xe6eeff, 1.05), inner: 8, outer: 18 });
  for (const st of all.values()) st.rise(1, yaw);
  const king = all.get(c.to), rook = all.get(rookSq);
  // The walls: one behind them, one on either side, the last one in front as high as a step.
  const wall = fx.studio.prop('wall')!;
  const half = Math.abs(pk.x - pr.x) / 2 + 0.72;
  const far = 0.52;
  const walls = [
    { x: mid[0], z: mid[2] - far * near, size: half * 2 + 0.16, turn: near > 0 ? 0 : 180, wait: 0, top: 1 },
    { x: mid[0] - half, z: mid[2] + 0.12 * near, size: 1.36, turn: near > 0 ? 90 : -90, wait: 0.1, top: 1.15 },
    { x: mid[0] + half, z: mid[2] + 0.12 * near, size: 1.36, turn: near > 0 ? 90 : -90, wait: 0.17, top: 1.15 },
  ].map((w) => {
    const a = s.add(wall, { size: w.size, thick: 0.16 / w.size });
    a.turn = euler(deg(w.turn));
    a.rough = 0.8;
    a.bump = 1.5;
    a.visible = false;
    const tall = (a.model.box.top - a.model.box.foot) * w.size;
    return { ...w, a, tall };
  });
  const torches = [-1, 1].map((q) => ({ at: [mid[0] + q * (half - 0.2), 0.86, mid[2] - (far - 0.14) * near] as Vec3, seed: rand(0, 9) }));
  const flames = torches.map((t) => ({ light: k.light(t.at, 0xff9a3c, 0, 0.9), glow: k.glowBall(t.at, 0xff8a2a, 0.34) }));
  s.camera.fov = 16;
  s.camera.blur = 0.3;
  const wide = k.tall ? 1.3 : 1;
  const place = (st: Stander | undefined, a: { x: number; z: number }, b: { x: number; z: number }, t: number, lift: number) => {
    if (!st) return;
    const q = E.inOutCubic(t);
    const y = -st.actor.model.box.foot * st.actor.size;
    st.actor.at = [mix(a.x, b.x, q), y + lift * Math.sin(Math.PI * q), mix(a.z, b.z, q)];
    st.actor.turn = euler(deg(yaw + 360 * q * (lift > 0 ? 1 : 0)), 0, deg(lift > 0 ? 0 : -7 * Math.sin(Math.PI * q) * Math.sign(b.x - a.x)));
  };
  place(king, from.k, pk, 0, 0);
  place(rook, from.r, pr, 0, 0.75);
  fx.sfx('metal', { gain: 0.4 });
  fx.sfx('whoosh', { gain: 0.5 });
  await k.run(720, (_, t) => {
    place(king, from.k, pk, unit(t * 1.12), 0);
    place(rook, from.r, pr, unit((t - 0.05) * 1.1), 0.8);
    s.camera.orbit(mid, yaw + mix(-13, -6, t), mix(26, 21, t), mix(6, 5.3, E.outSine(t)) * wide);
  });
  place(king, from.k, pk, 1, 0);
  place(rook, from.r, pr, 1, 0);
  fx.sfx('slam', { gain: 0.7 });
  k.hit(0.6);
  k.sparks([pr.x, 0.05, pr.z], [0xffffff, 0xcfd8ff], 0.6, { dir: [0, 1, 0], cone: 1.1, light: 4 });
  const words = (async () => {
    await k.wait(620);
    await k.card({ title: pick(['FORTIFIED', 'THE WALLS RISE', 'SAFE. FOR NOW.', 'CASTLE LOCKED']) }, { hold: 760, accent: 0xffb060 });
  })();
  fx.sfx('stomp', { gain: 0.8, delay: 60 });
  fx.sfx('stomp', { gain: 0.7, delay: 210, rate: 0.9 });
  fx.sfx('stomp', { gain: 0.7, delay: 330, rate: 1.05 });
  const landed = walls.map(() => false);
  let lit = false;
  await k.run(1950, (_, t) => {
    walls.forEach((w, i) => {
      const q = unit((t - 0.02 - w.wait) / 0.2);
      if (q <= 0) return;
      w.a.visible = true;
      // Out of the board with a jolt, a little too far, and back into its bed.
      const up = E.outBack(q);
      const foot = -w.a.model.box.foot * w.size;
      w.a.at = [w.x + (q < 1 ? rand(-0.008, 0.008) : 0), foot - w.tall * (1 - up * w.top) - (w.top - 1) * w.tall, w.z];
      if (q < 0.7) {
        k.smoke([w.x + rand(-0.4, 0.4) * w.size * Math.cos(deg(w.turn)), 0.05, w.z + rand(-0.4, 0.4) * w.size * Math.sin(deg(w.turn))], 1, 0x5a5552, { spread: [0.1, 0.04, 0.1], size: [0.14, 0.32], cover: 0.3, speed: [0.1, 0.5] });
        s.motes.emit({ at: [w.x, 0.06, w.z], spread: [Math.abs(Math.cos(deg(w.turn))) * w.size * 0.5, 0.02, Math.abs(Math.sin(deg(w.turn))) * w.size * 0.5], count: 2, kind: SPLINTER, dir: [0, 1, 0], cone: 0.9, speed: [0.5, 1.7], life: [0.5, 1], size: [0.01, 0.03], colors: [0x8a8580, 0x4a4644], light: 0.8, cover: 1, gravity: -4, spin: 6, drag: 0.4 });
        s.camera.jolt = Math.max(s.camera.jolt, 0.28);
      }
      if (!landed[i] && q > 0.55) {
        landed[i] = true;
        k.hit(0.5);
      }
    });
    if (!lit && t > 0.42) {
      lit = true;
      fx.sfx('stage-ignite', { gain: 0.45, rate: 1.2 });
    }
    flames.forEach((f, i) => {
      const flick = 0.85 + 0.1 * Math.sin(s.time * 19 + torches[i].seed) + 0.08 * Math.sin(s.time * 33 + torches[i].seed * 2);
      const on = soft(t, 0.42 + i * 0.05, 0.47 + i * 0.05) * flick;
      f.light.color = lin(0xff9a3c, 3.4 * on);
      f.glow.level = 1.5 * on;
      if (on > 0.4 && Math.random() < 0.5) s.motes.emit({ at: torches[i].at, spread: 0.03, count: 1, kind: STREAK, dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9], life: [0.3, 0.8], size: [0.004, 0.009], colors: [0xffd070, 0xff7a2a], light: 5, drag: 0.6, gravity: 0.6 });
    });
    s.camera.orbit(add(mid, [0, 0.06 * t, 0]), yaw + mix(-6, 12, E.outSine(t)), mix(21, 16, t), mix(5.3, 4.9, E.outSine(t)) * wide);
    s.camera.roll = deg(mix(0, 2.5, t));
  });
  await words;
}

export type { Actor };
export { BOLT };
