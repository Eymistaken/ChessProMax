/**
 * Scenes on the 3D stage, part one: the piece itself in the dark. Fire, a moon,
 * a beam, a blade, the king who knows, the last light of the day.
 *
 * One rule runs through all of them: more than half of the picture is dark, and
 * the light comes with the event.
 */
import { SKY_DAWN, SKY_MOON, SKY_SMOKE } from '../solid3d/scene.ts';
import { E, chance, pick, rand } from '../tween.ts';
import { add, along, BEAM, BLADE, BOLT, deg, euler, lin, mix, mixV, norm, qturn, ramp, scale, SHAFT, soft, STREAK, sub, unit, type Actor, type Cine, type Vec3 } from './cine.ts';

/** The studio in the dark: gray smoke far behind, a floor that only shows near the light. */
function darkStudio(k: Cine, o: { smoke?: number; tint?: number; floor?: boolean } = {}): void {
  const { s } = k;
  s.sky.mode = SKY_SMOKE;
  s.sky.a = lin(o.tint ?? 0x6a6c78, 0.15);
  s.sky.b = lin(o.tint ?? 0x9a9cab, 0.12 * (o.smoke ?? 1));
  s.fog = { density: 0.085, start: 4.5 };
  if (o.floor === false) s.floor = null;
}

// ---------------------------------------------------------------------
// 1. Fire: the piece burns in its own light, red first, then the color of the moment.
// ---------------------------------------------------------------------

const FIRES: [number, number, number][] = [
  [0xff2a1c, 0xb23cff, 0x5a50f2],
  [0xff5a14, 0xff2a4a, 0xa23cff],
  [0x2ee6d0, 0x4a7cff, 0x8a4cff],
  [0xffb428, 0xff5a1c, 0xff2438],
];

export async function flaming(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  const tones = pick(FIRES).map((v) => lin(v));
  darkStudio(k);
  const a = k.hero({ size: k.tall ? 1.55 : 1.75, yaw: 26 });
  const fire = a.ignite({ power: 0, height: 0.8, outer: tones[0] });
  s.key = { at: [-3.4, 3.4, 3.2], to: [-0.25, 1.15, 0], color: [0, 0, 0], inner: 2, outer: 13, soft: 3 };
  s.floor!.pale = lin(0x6c6e80);
  s.shades = [[0, 0.02, 0.5]];
  s.pool = { x: 0, z: 0.05, radius: 1.35, level: 0, color: tones[0] };
  const foot = k.light([0, 0.18, 0.7], 0xffffff, 0, 0.85);
  const left = k.light([-0.85, 1, -0.5], 0xffffff, 0, 0.9);
  const right = k.light([0.95, 0.7, -0.45], 0xffffff, 0, 0.9);
  const front = k.light([0.2, 0.9, 1.6], 0xffffff, 0, 2.2);
  const eyes = k.eyes(a, c.mover, c.heroType, 0xffffff, { size: 0.2, light: 0.25 });
  s.camera.fov = 16.5;
  s.camera.blur = 0.34;
  let acc = 0;
  let heat = 0;
  k.always((dt) => {
    const flick = 0.92 + 0.08 * Math.sin(s.time * 31) + 0.06 * Math.sin(s.time * 17.3);
    const col = fire.outer;
    foot.color = scale(col, 1.1 * heat * flick);
    left.color = scale(col, 1.9 * heat * flick);
    right.color = scale(col, 1.8 * heat * flick);
    front.color = scale(col, 0.55 * heat * flick);
    s.pool.color = col;
    s.pool.level = 0.85 * heat;
    fire.power = heat;
    acc += dt * 26 * heat;
    if (acc < 1) return;
    const hex = 0xffffff;
    s.motes.emit({ at: [0, 0.2, 0], spread: [0.75, 0.2, 0.25], count: Math.floor(acc), kind: STREAK, speed: [0.5, 1.6], dir: [0, 1, 0], cone: 0.4, life: [0.4, 1.1], size: [0.003, 0.008], colors: [hex], light: 2.4, drag: 1.1, gravity: 0.5 });
    acc %= 1;
  });
  fx.sfx('stage-ignite', { gain: 0.8 });
  fx.sfx('braam', { gain: 0.45 });
  fx.sfx('stage-bolt', { gain: 0.6, delay: 940 });
  const words = (async () => {
    await k.wait(1150);
    await k.card({ chapter: 'POWER', title: pick(['UNLEASHED', 'OVERCHARGED', 'STORMBORN', 'AWAKENED']) }, { hold: 760 });
  })();
  let struck = false;
  const yaw0 = -14, yaw1 = 5;
  await k.run(2500, (_, t) => {
    // Catches fire at once, burns, and swells before the cut.
    heat = Math.min(1, E.outCubic(unit(t / 0.13))) * (1 + 0.9 * soft(t, 0.9, 1));
    fire.outer = along(tones, ramp(t, 0.12, 0.46));
    fire.height = mix(0.5, 0.86, soft(t, 0, 0.3)) + 0.25 * soft(t, 0.9, 1);
    s.key.color = lin(0xf2f0ff, 1.35 * soft(t, 0.1, 0.4));
    eyes.set(0.35 * soft(t, 0.33, 0.37) + 1.2 * Math.exp(-Math.abs(t - 0.39) * 40));
    s.camera.orbit([0.05, 0.84, 0], mix(yaw0, yaw1, E.outSine(t)), mix(5, 8, t), mix(7.3, 6, E.outCubic(t)) - 1.1 * soft(t, 0.9, 1));
    s.camera.roll = deg(mix(11, 5, t));
    if (!struck && t > 0.36) {
      struck = true;
      // Its own lightning runs over it.
      const e = eyes.at();
      for (let i = 0; i < 3; i++) {
        const b = k.bolt(i === 0 ? e : a.point(rand(-0.3, 0.3), rand(0.1, 0.4), 1.6), [rand(-0.8, 0.8), 0.03, rand(0.2, 0.6)], 0xcfd4ff, { width: 0.02, light: 9, rough: 0.3, branches: 1 });
        void k.run(420, (_k, q) => (b.power = 1 - q));
      }
      k.hit(0.7);
      fx.sfx('zap', { gain: 0.6 });
      void k.drained(120);
      k.petals(9, [0xff2a44, 0xd0143c], { at: [0.4, 1.3, 2.6], box: [1.8, 1, 1.2], size: [0.05, 0.1], light: 0.55 });
    }
  });
  await words;
}

// ---------------------------------------------------------------------
// 2. Moon: the piece hangs before the moon, first far away, then huge; its eye opens.
// ---------------------------------------------------------------------

export async function moonlit(k: Cine): Promise<void> {
  const { fx, c } = k;
  const red = c.event === 'mate' || c.event === 'sacrifice' ? chance(0.6) : chance(0.2);
  const cold = red ? 0xffb0a0 : 0xd4dcff;
  const sky = (radius: number) => {
    const { s } = k;
    s.floor = null;
    s.key.color = [0, 0, 0];
    s.sky = { mode: SKY_MOON, a: lin(red ? 0x3a1418 : 0x2c3350, 0.5), b: lin(cold), c: lin(0xffffff), smoke: 1, stars: 0.5, light: 0.9, extra: 1, sun: [0, 0.02, -1], size: radius, horizon: 0 };
    s.fog.density = 0;
    s.ambient = { sky: lin(0x46506e, 0.1), ground: lin(0x20242f, 0.06) };
    s.lens.vignette = 0.9;
  };
  const dark = (a: Actor) => {
    a.tint = [0.16, 0.18, 0.24];
    a.side = 1;
    a.back = 1;
  };
  // Far away.
  let { s } = k;
  sky(0.105);
  const far = k.hero({ size: 1.05 });
  far.at = [0, 0, 0];
  dark(far);
  s.camera.fov = 16;
  s.camera.at = [0, 0, 0];
  s.camera.eye = [0, 0, 6];
  s.rims = [{ dir: norm([-0.3, 0.7, -0.7]), color: lin(cold, 1.1) }, { dir: norm([0.7, 0.2, -0.7]), color: lin(cold, 0.5) }];
  fx.sfx('wind', { gain: 0.6 });
  fx.sfx('riser', { gain: 0.3, hitIn: 900 });
  await k.run(880, (_, t) => {
    s.sky.light = mix(0.12, 1, E.inQuad(t));
    s.camera.eye = [0, 0, mix(6.6, 5.7, t)];
    far.turn = euler(deg(mix(-18, 6, t)), 0, deg(mix(-78, -60, t)));
    s.time += 0.004;
  });
  // Close: the moon fills the frame.
  s = k.next();
  sky(k.tall ? 0.24 : 0.265);
  const a = k.hero({ size: k.tall ? 2.05 : 2.3 });
  a.at = [0, -0.05, 0];
  dark(a);
  s.rims = [{ dir: norm([-0.25, 0.85, -0.5]), color: lin(cold, 1.5) }, { dir: norm([0.8, 0.1, -0.6]), color: lin(cold, 0.7) }];
  s.camera.fov = 16;
  s.camera.at = [0, 0, 0];
  const eyes = k.eyes(a, c.mover, c.heroType, red ? 0xff3a2a : c.eye, { size: 0.36, light: 1.3 });
  fx.sfx('sub-drop', { gain: 0.8 });
  fx.sfx('braam', { gain: 0.4 });
  k.dust([cold], { count: 20, box: [2, 1.6, 1], at: [0, 0, 1], light: 0.5 });
  void k.findFocus(420, 2.2, 0.12, 2.6);
  const words = (async () => {
    await k.wait(620);
    await k.card({ chapter: 'NIGHT FALLS', title: pick(['KNIGHTMARE', 'UNDER THE MOON', 'THE HUNT BEGINS', 'NO MERCY TONIGHT']) }, { style: 'noir', hold: 820, accent: c.eye, y: k.tall ? 0.8 : 0.88 });
  })();
  let open = false;
  await k.run(1750, (_, t) => {
    const lid = t < 0.24 ? 0 : 1.5 * Math.exp(-(t - 0.24) * 9) + 1;
    eyes.set(lid * soft(t, 0.235, 0.25));
    if (!open && t > 0.24) {
      open = true;
      fx.sfx('sparkle', { gain: 0.55 });
      fx.sfx('shing', { gain: 0.35 });
    }
    const push = 0.9 * E.inCubic(ramp(t, 0.84, 1));
    s.camera.eye = [mix(0.35, -0.25, t), mix(-0.12, 0.1, t), mix(6.25, 5.75, E.outSine(t)) - push * 3];
    if (push > 0) s.camera.at = mixV([0, 0, 0], eyes.at(), push / 0.9);
    a.turn = euler(deg(mix(-12, 12, t)), 0, deg(mix(5, -3, t)));
  });
  await words;
}

// ---------------------------------------------------------------------
// 3. Beam: the hero looks, and what it looks at is gone.
// ---------------------------------------------------------------------

export async function beamShot(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  darkStudio(k, { smoke: 0.7 });
  const heroAt: [number, number] = k.tall ? [-0.75, 1.7] : [-1.95, 0.75];
  const foeAt: [number, number] = k.tall ? [0.55, -1.9] : [1.75, -1.15];
  const a = k.hero({ size: 1.35, at: heroAt });
  const b = k.victim({ size: 1.3, at: foeAt });
  // Side by side with the line between them.
  const way = norm([foeAt[0] - heroAt[0], 0, foeAt[1] - heroAt[1]]);
  // Knights look to the left of their picture: seen from the other side it looks
  // along the beam, but never so far around that only its edge is left to see.
  const off = Math.min(38, (Math.atan2(-way[2], way[0]) * 180) / Math.PI);
  a.turn = euler(deg(c.heroType === 'n' ? 180 + off : 24));
  if (c.heroType === 'n') a.back = 1;
  b.turn = euler(deg(-20));
  const hot = 0xff3a2a;
  s.key = { at: [-4, 4.2, 3.6], to: [heroAt[0], 0.8, heroAt[1]], color: lin(0xe6ecff, 0.8), inner: 3, outer: 12, soft: 3 };
  s.floor!.pale = lin(0x64666f);
  const under = k.light([foeAt[0], 0.12, foeAt[1] + 0.35], hot, 0, 0.9);
  const behind = k.light([foeAt[0] + 0.5, 0.9, foeAt[1] - 0.7], hot, 0, 1.6);
  const near = k.light(add(a.at, [0.5, 0.2, 0.7]), 0xffffff, 0, 1.1);
  const eyes = k.eyes(a, c.mover, c.heroType, 0xffffff, { size: 0.3, light: 0.8 });
  s.camera.fov = 16;
  s.camera.blur = 0.2;
  const mid: Vec3 = [(heroAt[0] + foeAt[0]) / 2, 0.55, (heroAt[1] + foeAt[1]) / 2];
  const goal = add(b.at, [0, 0.08, 0]);
  const beam = { points: [[0, 0, 0], [0, 0, 1]] as Vec3[], width: 0.17, color: lin(0xffb8a8), light: 0, kind: BEAM };
  const glow = k.glowBall(goal, hot, 0.9);
  const tip = k.flare(goal, 0xffffff, 0.7);
  const aim = () => (c.heroType === 'n' ? eyes.at() : a.point(0, a.model.box.top - 0.04, 0.4));
  k.always(() => {
    const from = aim();
    // On past the target, into the dark.
    const far = add(goal, scale(norm(sub(goal, from)), broken ? 7 : 0));
    beam.points = [from, mixV(from, goal, 0.5), goal, ...(broken ? [far] : [])];
    if (beam.light > 0.01) s.ribbons.list.push(beam);
  });
  let broken = false;
  fx.sfx('charge', { gain: 0.5 });
  fx.sfx('lock', { gain: 0.4, delay: 120 });
  await k.run(560, (_, t) => {
    s.camera.orbit(mid, mix(-10, -7, t), mix(9, 8, t), mix(8.6, 8.1, t));
    s.camera.roll = deg(mix(9, 8, t));
    under.color = lin(hot, 1.7 * soft(t, 0.1, 0.8));
    behind.color = lin(hot, 0.6 * soft(t, 0.3, 1));
    eyes.set(1.4 * E.inQuad(t));
    if (Math.random() < 0.6) {
      // Drawn in from all sides.
      const from = aim();
      const d = norm([rand(-1, 1), rand(-1, 1), rand(-1, 1)]);
      s.motes.emit({ at: add(from, scale(d, 0.8)), count: 1, kind: STREAK, dir: scale(d, -1), cone: 0.05, speed: [2.4, 3], life: [0.22, 0.3], size: [0.004, 0.008], colors: [0xffffff, 0xffb0a0], light: 5, drag: 0 });
    }
  });
  // It is there in a single frame.
  fx.sfx('laser', { gain: 0.8 });
  fx.sfx('stage-column', { gain: 0.6, rate: 1.15 });
  fx.sfx('sub-drop', { gain: 0.9 });
  k.hit(1.2);
  void k.veil(0xffffff, 0.85, 150);
  const burst = () => {
    broken = true;
    const d = k.shot.debris(b.model, fx.quality === 0 ? 14 : 34);
    d.floor = b.model.box.foot;
    d.gravity = 1.5;
    b.debris = d;
    const inside = norm(sub(goal, aim()));
    d.burst([-0.15, 0.05, 0], 1.7, { up: 0.5, spin: 9, along: [inside[0] * 1.2, 0.25, inside[2]] });
    b.core = lin(0xff5a28, 2.4);
    k.sparks(goal, [0xffffff, 0xff8a4a, 0xff3a2a], 1.6, { dir: add(inside, [0, 0.4, 0]), cone: 0.8 });
    k.smoke(goal, 10, 0x3a2a2c, { spread: [0.3, 0.2, 0.3], size: [0.4, 0.8], cover: 0.35, speed: [0.3, 1.2] });
    fx.sfx('explosion', { gain: 0.7 });
    fx.sfx('stage-rubble', { gain: 0.6, delay: 80 });
    k.hit(1);
  };
  const words = (async () => {
    await k.wait(700);
    await k.card({ chapter: 'TARGET', title: pick(['ERASED.', 'VAPORIZED', 'NOTHING LEFT', 'LOCKED. FIRED.']) }, { hold: 640, accent: 0xff5a46 });
  })();
  await k.run(1750, (_, t) => {
    const on = Math.min(1, t / 0.02) * (1 - soft(t, 0.5, 0.86));
    beam.light = 5.2 * on * (0.9 + 0.1 * Math.sin(s.time * 60));
    beam.width = 0.17 * (0.45 + 0.55 * on) * (1 + 0.5 * Math.exp(-t * 18));
    tip.level = 3.4 * on;
    glow.level = 0.85 * on;
    near.color = lin(0xffe2da, 2.2 * on);
    under.color = lin(hot, 2.4 * on + 0.7);
    behind.color = lin(hot, 2.6 * on + 0.5);
    eyes.set(1.6 * on + 0.35);
    if (!broken) {
      b.heatK = 0.85 * ramp(t, 0.01, 0.07);
      b.heat = lin(0xff9a5a, 3);
      if (t > 0.075) burst();
    } else {
      b.heatK = 0.85 * (1 - soft(t, 0.075, 0.3));
      b.core = lin(0xff5a28, 2.4 * (1 - soft(t, 0.2, 0.95)));
    }
    if (on > 0.3) {
      k.hit(0.05);
      if (Math.random() < 0.7) k.sparks(goal, [0xffffff, 0xff9a6a], 0.12, { cone: 1 });
    }
    s.camera.orbit(mid, mix(-7, 13, E.outSine(t)), mix(8, 6, t), mix(8.1, 7.1, E.outCubic(t)));
    s.camera.roll = deg(mix(8, 4, t));
  });
  await words;
}

// ---------------------------------------------------------------------
// 4. Blade: one stroke, a breath in which nothing happens, then it falls in two.
// ---------------------------------------------------------------------

export async function bladeCut(k: Cine): Promise<void> {
  const { fx, c } = k;
  const mate = c.event === 'mate';
  const red = 0xff2a22;
  // The victim, a moment before.
  let { s } = k;
  const set = () => {
    darkStudio(k, { tint: 0x7a5a5e, smoke: 0.9 });
    s.key = { at: [-3, 4.4, 3.4], to: [0, 0.8, 0], color: lin(0xffe9e4, 0.9), inner: 4, outer: 14, soft: 3 };
    s.floor!.pale = lin(0x5c5458);
    k.light([0.9, 1.2, -1.2], red, 2.2, 1.8);
    k.light([-1.1, 0.5, -0.9], red, 1.1, 1.3);
  };
  set();
  const who = (o: Parameters<Cine['king']>[0]) => (mate ? k.king(o) : k.victim(o));
  const v = who({ size: 1.8, yaw: -16 });
  s.camera.fov = 15;
  s.camera.blur = 0.3;
  fx.sfx('heartbeat', { gain: 0.8 });
  await k.run(430, (_, t) => {
    s.camera.orbit([0, 1.02, 0], mix(-14, -8, t), 4, mix(4.7, 4.3, t));
    s.camera.roll = deg(-4);
    v.turn = euler(deg(mix(-16, -10, t)));
  });
  // The stroke: the hero is a streak of light across the frame.
  s = k.next();
  set();
  const w = who({ size: 1.55, yaw: -8 });
  const h = k.hero({ size: 1.35 });
  s.camera.fov = 16;
  s.camera.blur = 0.16;
  const tilt = deg(rand(18, 27) * (chance(0.5) ? 1 : -1));
  const dir: Vec3 = [Math.cos(tilt), Math.sin(tilt), 0];
  const mid: Vec3 = [0, w.at[1] + 0.02, 0.4];
  const at = (q: number): Vec3 => add(mid, scale(dir, q));
  const trail = { points: [at(-6), at(-6)] as Vec3[], width: (q: number) => 0.12 * q, color: lin(0xffd8cc), light: 0 as number, kind: BLADE };
  k.always(() => trail.light > 0.01 && s.ribbons.list.push(trail));
  const flash = k.flare(mid, 0xffffff, 1.1);
  const wake = k.light(mid, 0xffc8b8, 0, 1.8);
  fx.sfx('whip', { gain: 0.7 });
  fx.audio.duck(0.9, 60);
  s.camera.orbit([0, 0.85, 0], 0, 5, 6.6);
  await k.run(190, (_, t) => {
    const q = mix(-4.4, 3.9, E.inOutSine(t));
    h.at = add(at(q), [0, 0, 0.15]);
    h.turn = euler(deg(mix(60, -30, t)), 0, tilt);
    trail.points = [at(Math.max(-5, q - 4.5)), at(q - 2), at(q)];
    trail.light = 5;
    flash.at = at(q);
    flash.level = 2.4;
    wake.at = at(q);
    wake.color = lin(0xffc8b8, 2.6);
  });
  fx.sfx('slash', { gain: 1 });
  h.visible = false;
  k.hit(0.8);
  void k.negative(60);
  // Nothing, for a breath. Only the line glows.
  const lit = lin(red, 5);
  const c0 = dir[1] * 0 + 0.02 / w.size;
  // The plane of the cut in the picture of the victim.
  const n: [number, number] = [-dir[1], dir[0]];
  const seam = { points: [add(mid, scale(dir, -0.75)), add(mid, scale(dir, 0.75))] as Vec3[], width: (q: number) => 0.035 * Math.sin(Math.PI * q), color: lin(0xffe0d4), light: 6 as number, kind: BLADE };
  k.always(() => seam.light > 0.01 && s.ribbons.list.push(seam));
  await k.run(330, (_, t) => {
    trail.light = 5 * (1 - unit(t * 2.2));
    flash.level = 2.4 * (1 - unit(t * 2.5));
    wake.color = lin(0xffc8b8, 2.6 * (1 - t));
    seam.light = mix(7, 3.5, t);
    s.camera.orbit([0, 0.85, 0], mix(0, 3, t), 5, mix(6.6, 6.3, t));
  });
  // Then it falls.
  const top = w;
  const base = who({ size: 1.55, yaw: -8 });
  top.cut = { nx: -n[0], ny: -n[1], c: -c0 };
  base.cut = { nx: n[0], ny: n[1], c: c0 };
  top.core = base.core = lit;
  const t0 = top.turn, y0 = top.at;
  const slide = Math.sign(dir[1]) || 1;
  fx.sfx('sub-drop', { gain: 0.95 });
  fx.sfx('glass', { gain: 0.45, rate: 0.8 });
  fx.audio.unduck(400);
  k.sparks(mid, [0xffffff, 0xff8a6a, red], 1.5, { dir, cone: 0.9 });
  k.hit(0.9);
  const words = (async () => {
    await k.wait(420);
    await k.card({ chapter: mate ? 'THE END' : undefined, title: mate ? 'CUT DOWN.' : pick(['EXECUTED.', 'SLICED.', 'CLEAN CUT.', 'GONE.']), line: c.facts.san }, { hold: 640, accent: red });
  })();
  await k.run(1500, (_, t) => {
    const q = 0.75 * E.outCubic(t) + 0.25 * t;
    seam.light = 3.5 * (1 - unit(t * 5));
    // Down along the cut, turning over; the foot tips the other way.
    top.at = add(y0, [-dir[0] * slide * 0.62 * q, -Math.abs(dir[1]) * 0.62 * q + 0.1 * q - 0.55 * t * t, 0.32 * q]);
    top.turn = qturn(t0, [0.25, 0.1 * slide, slide], 0.95 * q);
    base.turn = qturn(t0, [0, 0, -slide], 0.1 * q);
    const cool = lin(red, mix(5, 0.7, soft(t, 0, 0.7)));
    top.core = base.core = cool;
    s.camera.orbit([0, 0.8 - 0.12 * q, 0], mix(3, 15, E.outSine(t)), mix(5, 9, t), mix(6.3, 5.7, E.outCubic(t)));
    s.camera.roll = deg(mix(0, 5, t));
  });
  await words;
}

// ---------------------------------------------------------------------
// 5. The king sees: out of the black, turning, too large for the frame.
// ---------------------------------------------------------------------

export async function kingSees(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  darkStudio(k, { smoke: 0.8 });
  const a = k.king({ size: 1.9 });
  const cold = 0xc8d4ff;
  s.key.color = [0, 0, 0];
  s.rims = [{ dir: norm([-0.7, 0.5, -0.6]), color: [0, 0, 0] }, { dir: norm([0.8, 0.5, -0.45]), color: [0, 0, 0] }];
  const eyes = k.eyes(a, k.foe, 'k', c.event === 'mate' ? 0xff3a2a : 0xff4a3a, { size: 0.2, light: 1.1 });
  const lamp = k.flare([-1.9, 1.75, -1.3], 0xffffff, 1.3);
  s.camera.fov = 14;
  s.camera.blur = 0.42;
  k.dust([0xcfd6e6], { count: 26, at: [0, 1.2, 0.6] });
  fx.audio.lowpass(600, 400);
  fx.sfx('heartbeat', { gain: 0.8 });
  fx.sfx('heartbeat', { gain: 0.8, delay: 620 });
  fx.sfx('riser', { gain: 0.3, hitIn: 1180 });
  const roll = chance(0.5) ? 1 : -1;
  await k.run(1180, (_, t) => {
    // A single light finds its edge, then its face.
    s.rims[0].color = lin(cold, 2.6 * soft(t, 0.05, 0.5));
    s.rims[1].color = lin(cold, 1.2 * soft(t, 0.35, 0.9));
    s.key.color = lin(cold, 0.42 * soft(t, 0.45, 1));
    lamp.level = 0.55 * soft(t, 0.72, 0.98);
    a.turn = euler(deg(mix(-82, 22, E.inOutSine(t))));
    s.camera.orbit([0, mix(1.05, 1.2, t), 0], mix(-6, 4, t), mix(3, -3, t), mix(6.4, 4.5, E.inOutSine(t)));
    s.camera.roll = deg(roll * mix(2, 9, t));
  });
  fx.audio.openFilter(60);
  fx.sfx('sub-drop', { gain: 0.95 });
  fx.sfx('impact', { gain: 0.6 });
  k.hit(1);
  void k.negative(55);
  void k.rush(0.35, 0, 260, eyes.at());
  const words = k.card({ title: pick(['THE KING SEES.', 'HE KNOWS.', 'FEAR.', 'IT IS COMING.']) }, { style: 'noir', hold: 640, accent: 0xff5a46, y: k.tall ? 0.86 : 0.91 });
  await k.run(1150, (_, t) => {
    eyes.set(1.15 + 1.3 * Math.exp(-t * 9));
    lamp.level = 0.55 * (1 - soft(t, 0, 0.2));
    s.key.color = lin(cold, 0.42 - 0.16 * t);
    a.turn = euler(deg(22 + 5 * Math.sin(t * 1.6)), 0, deg(1.4 * Math.sin(t * 9) * (1 - t)));
    s.camera.orbit([0, 1.2, 0], mix(4, 11, t), -3, mix(3.9, 3.55, E.outCubic(t)));
  });
  await words;
}

// ---------------------------------------------------------------------
// 6. Dusk: the mated king on an endless board, the last light behind him.
// ---------------------------------------------------------------------

/** The eye of the piece that did it: it opens in the dark, and its light fills the picture. */
async function eyeOpens(k: Cine): Promise<void> {
  const { s, fx, c } = k;
  darkStudio(k, { smoke: 0.5 });
  s.floor = null;
  const a = k.hero({ size: 2.6 });
  a.at = [0, 0, 0];
  const eyes = k.eyes(a, c.mover, c.heroType, 0xff6a50, { size: 0.16, light: 0.8 });
  const spot = eyes.at();
  s.key.color = [0, 0, 0];
  const cold = 0xcdd6f2;
  s.rims = [{ dir: norm([-0.75, 0.45, -0.5]), color: [0, 0, 0] }, { dir: norm([0.8, 0.2, -0.5]), color: [0, 0, 0] }];
  s.camera.fov = 13;
  s.camera.blur = 0.5;
  k.dust([0xffd8c8], { count: 20, at: [spot[0], spot[1], 0.8], box: [1, 0.6, 0.7], light: 1.1 });
  fx.sfx('heartbeat', { gain: 0.8 });
  fx.sfx('riser', { gain: 0.5, hitIn: 1080 });
  const side = spot[0] > 0.02 ? -1 : 1;
  let lit = false;
  await k.run(1080, (_, t) => {
    s.rims[0].color = lin(cold, 2.4 * soft(t, 0, 0.3) * (1 - 0.7 * soft(t, 0.7, 1)));
    s.rims[1].color = lin(0xff7a62, 1.6 * soft(t, 0.2, 0.6));
    if (!lit && t > 0.3) {
      lit = true;
      fx.sfx('sparkle', { gain: 0.6 });
    }
    const swell = Math.pow(unit((t - 0.55) / 0.45), 2.4);
    eyes.set(t < 0.3 ? 0 : 0.7 + 1.1 * Math.exp(-(t - 0.3) * 16) + 9 * swell);
    // Straight into it.
    const q = E.inCubic(t);
    s.camera.at = [mix(spot[0] * 0.45, spot[0], E.inOutSine(t)), mix(spot[1] * 0.7, spot[1], E.inOutSine(t)), 0];
    s.camera.eye = [s.camera.at[0] + side * mix(1.1, 0.06, q), s.camera.at[1] + mix(-0.35, 0, q), mix(5.2, 1.5, q)];
    s.camera.roll = deg(side * mix(5, -2, t));
    s.lens.veil = [1, 0.94, 0.9, (fx.safe ? 0.25 : 1) * Math.pow(unit((t - 0.76) / 0.24), 2)];
  });
}

export async function dusk(k: Cine): Promise<void> {
  const { fx, c } = k;
  await eyeOpens(k);
  // Black, and not a sound: once in a game, before the biggest blow of it.
  const s = k.next();
  s.lens.veil = [0, 0, 0, 1];
  fx.audio.duck(1, 30);
  await k.wait(290);
  const a = k.king({ size: 1.15 });
  a.tint = [0.9, 0.8, 0.8];
  s.sky = { mode: SKY_DAWN, a: lin(0x5a2a2c, 0.3), b: lin(0xff4a3c), c: lin(0xffe6d8), smoke: 0.5, stars: 0, light: 1, extra: 1, sun: [0, 0, -1], size: 0.42, horizon: 0 };
  s.fog = { density: 0.05, start: 7 };
  s.key = { at: [0, 2.1, -8.5], to: [0, 0.2, 1.6], color: lin(0xffa890, 5), inner: 14, outer: 24, soft: 2.2 };
  s.rims = [{ dir: norm([-0.35, 0.35, -0.85]), color: lin(0xff9a80, 2.4) }, { dir: norm([0.4, 0.3, -0.85]), color: lin(0xff7a62, 2) }];
  s.floor!.pale = lin(0x5a403e);
  s.floor!.deep = lin(0x0e0809);
  s.floor!.mirror = 0.2;
  s.floor!.glint = 0;
  // A little light from the front: he is dark, not a hole in the picture.
  s.ambient = { sky: lin(0x8a6a6c, 0.34), ground: lin(0x3a2426, 0.16) };
  s.studio = lin(0xffc0b0, 0.5);
  s.lens.raysFrom = [0, 0.5, -30];
  s.lens.vignette = 0.95;
  s.camera.fov = 30;
  s.camera.blur = 0.12;
  k.dust([0xffc8b0], { count: 26, at: [0, 0.7, 0.8], box: [1.8, 0.8, 1.2], light: 1.2 });
  fx.sfx('stage-blast', { gain: 1 });
  fx.sfx('sub-drop', { gain: 0.8 });
  fx.audio.duck(0.5, 200);
  k.hit(1);
  void k.veil(0xffffff, 1, 420);
  const words = (async () => {
    await k.wait(820);
    await k.card({ chapter: 'THE END', title: pick(['THE SUN SETS ON A KING', 'IT IS OVER.', 'THE LAST LIGHT']), line: c.facts.san }, { style: 'trailer', hold: 1250, accent: 0xff9a80, y: k.tall ? 0.82 : 0.87 });
  })();
  await k.run(2800, (_, t) => {
    // The blast is over in half a second; what is left glows, then goes out.
    const blast = Math.exp(-t * 9);
    const day = blast + 0.42 * (1 - soft(t, 0.34, 1.12));
    s.sky.light = 0.03 + 0.95 * day;
    s.sky.a = lin(0x6a3a3a, 0.1 + 0.5 * day);
    s.key.color = lin(0xffa890, 4.6 * day + 0.12);
    s.rims[0].color = lin(0xff9a80, 4.5 * day + 0.5);
    s.rims[1].color = lin(0xff7a62, 4 * day + 0.4);
    s.lens.rays = 0.5 * day;
    // The cloud goes on growing.
    s.sky.size = mix(0.34, 0.5, E.outCubic(t));
    s.camera.orbit([0, mix(0.6, 0.54, t), 0], mix(4, -4, t), mix(-3, 1.5, t), mix(2.75, 3.5, E.outSine(t)) * (k.tall ? 1.25 : 1));
    // He holds, then he sways.
    a.turn = euler(0, 0, deg(-3 * soft(t, 0.5, 1)));
  });
  await words;
  fx.audio.unduck(800);
  await k.fade(0, 1, 260);
}

/** For the timelines: `BOLT` and `SHAFT` belong to the second part. */
export const RIBBON_KINDS = { BOLT, SHAFT };
