/**
 * Stagecraft for scenes on the 3D stage: the pieces of the moment as solids,
 * the real position to walk through, eyes, sparks, petals, blows, and the way in
 * and out of the board. A scene written with it plays its flat version on a
 * device without the stage.
 */
import type { Color, PieceType } from '../../analysis/types.ts';
import type { CardStyle, CardText, Fx, Pt } from '../kit.ts';
import { eyePoints } from '../eyes.ts';
import { cut, pieceSetOf } from '../shots.ts';
import { chance, clock, E, pick, rand, type Ease } from '../tween.ts';
import * as Air from '../solid3d/air.ts';
import { add, axisAngle, deg, euler, lin, norm, qmul, rotate, scale, slerp, sub, type Quat, type Vec3 } from '../solid3d/math.ts';
import type { Body } from '../solid3d/model.ts';
import type { Actor, Debris, Glow, Lamp, Ring, Scene } from '../solid3d/scene.ts';
import type { Shot } from '../solid3d/studio.ts';
import { fitCard } from './craft.ts';
import type { EditCtx } from './types.ts';

export { add, axisAngle, deg, euler, lin, norm, qmul, rotate, scale, slerp, sub };
export type { Quat, Vec3, Actor, Glow, Scene };
export const { DUST, STREAK, SMOKE, GLINT, PETAL, SPLINTER, GLOW, BOLT, BEAM, SHAFT, BLADE, Bolt } = Air;

export const unit = (x: number): number => Math.max(0, Math.min(1, x));
/** 0 before `a`, 1 after `b`. */
export const ramp = (x: number, a: number, b: number): number => unit((x - a) / (b - a));
export const soft = (x: number, a: number, b: number): number => {
  const t = ramp(x, a, b);
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
export const mixV = (a: Vec3, b: Vec3, k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
/** Through several values at even steps. */
export function along(list: readonly Vec3[], t: number): Vec3 {
  const x = unit(t) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(x));
  return list.length < 2 ? list[0] : mixV(list[i], list[i + 1], x - i);
}

/** `q`, then a turn by `angle` around an axis of the world. */
export const qturn = (q: Quat, axis: Vec3, angle: number): Quat => qmul(axisAngle(axis, angle), q);

/** Lying on the board with its face up, as seen from above. */
export const LYING: Quat = axisAngle([1, 0, 0], -Math.PI / 2);

/** A piece of the position on the 3D board. */
export interface Stander {
  sq: string;
  color: Color;
  type: PieceType;
  actor: Actor;
  /** 0 = lying as on the flat board, 1 = standing. */
  rise(k: number, yaw?: number): void;
}

/** Side of the slab the board is cut from, in squares: the board and its frame. */
const SLAB = 8.36;
/** How dark it gets behind a title at the lower edge. */
const FOOT = 0.72;

/** The board as a drawing: its squares in the colors of the theme, a dark frame, the marks of many games. */
function boardArt(light: number, dark: number): HTMLCanvasElement {
  const n = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const css = (h: number, k = 1) => `rgb(${[16, 8, 0].map((b) => Math.round(((h >> b) & 255) * k)).join(',')})`;
  g.fillStyle = css(dark, 0.3);
  g.fillRect(0, 0, n, n);
  const u = n / SLAB, m = ((SLAB - 8) / 2) * u;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      g.fillStyle = css((x + y) % 2 ? dark : light, rand(0.94, 1));
      g.fillRect(m + x * u, m + y * u, u + 0.5, u + 0.5);
    }
  }
  g.lineWidth = 1;
  for (let i = 0; i < 260; i++) {
    const x = rand(0, n), y = rand(0, n), a = rand(0, Math.PI), l = rand(8, 60);
    g.strokeStyle = `rgba(${chance(0.5) ? '255,255,255' : '0,0,0'},${rand(0.02, 0.07)})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return c;
}

/** The board as a slab of stone that breaks; pieces and lit squares ride on its fragments. */
export class Slab {
  readonly actor: Actor;
  readonly debris: Debris;
  private home: Vec3;

  constructor(actor: Actor, debris: Debris) {
    this.actor = actor;
    this.debris = debris;
    this.home = actor.at;
    // Adrift: nothing pulls at the fragments.
    debris.gravity = 0;
    debris.drag = 0.04;
    actor.debris = debris;
  }

  /** The fragment a point of the board lies on. */
  cell(x: number, z: number): number {
    return this.debris.cellAt(x / SLAB, -z / SLAB);
  }

  /** Where something that stands at `at` on the whole board is now. */
  carry(cell: number, at: Vec3, turn: Quat): { at: Vec3; turn: Quat } {
    const { p, q } = this.debris.carry(cell, [at[0] / SLAB, -at[2] / SLAB, (at[1] - this.home[1]) / SLAB]);
    // The slab lies on its back: its own up is the board's far side.
    const lay: Quat = [LYING[0], LYING[1], LYING[2], LYING[3]];
    const back: Quat = [-lay[0], -lay[1], -lay[2], lay[3]];
    return { at: add(this.actor.at, scale(rotate(lay, p), SLAB)), turn: qmul(qmul(lay, qmul(q, back)), turn) };
  }

  /** Moves fragments: offsets and turns in squares of the board, x right, y up, z toward the viewer. */
  scatter(fn: (c: { x: number; z: number; area: number; index: number }) => { at: Vec3; axis?: Vec3; angle?: number; drift?: Vec3; spin?: number } | null): void {
    const local = (v: Vec3): Vec3 => [v[0] / SLAB, -v[2] / SLAB, v[1] / SLAB];
    this.debris.scatter((c) => {
      const o = fn({ x: c.x * SLAB, z: -c.y * SLAB, area: c.area * SLAB * SLAB, index: c.index });
      if (!o) return null;
      const axis = norm(local(o.axis ?? [0, 1, 0]));
      return { p: local(o.at), q: axisAngle(axis, o.angle ?? 0), v: local(o.drift ?? [0, 0, 0]), axis, w: o.spin ?? 0 };
    });
  }

  set whole(k: number) {
    this.debris.whole = k;
    this.debris.write();
  }
}

/** A square that is lit through and through. */
export interface Tile {
  level: number;
  at(): Vec3;
}

export interface EyeLight {
  /** Every frame: how bright, and the time for its flicker. */
  set(level: number): void;
  at(): Vec3;
}

export class Cine {
  readonly c: EditCtx;
  readonly fx: Fx;
  readonly shot: Shot;
  /** Runs before every picture, on top of the scene's own timeline. */
  private each: ((dt: number, s: Scene) => void)[] = [];
  private bolts: InstanceType<typeof Bolt>[] = [];
  private blank: Body | null = null;

  constructor(c: EditCtx, shot: Shot) {
    this.c = c;
    this.fx = c.fx;
    this.shot = shot;
    this.watch();
  }

  get s(): Scene {
    return this.shot.scene;
  }

  get tall(): boolean {
    return this.shot.portrait;
  }

  /** Flashes, negatives and flicker are allowed. */
  get wild(): boolean {
    return !this.fx.safe && this.fx.on.flashes;
  }

  private watch(): void {
    this.shot.onFrame = (dt) => {
      const s = this.s;
      s.ribbons.list.length = 0;
      for (const b of this.bolts) b.update(dt, s.ribbons.list);
      for (const f of this.each) f(dt, s);
    };
  }

  /** Something that goes on by itself until the next cut. */
  always(fn: (dt: number, s: Scene) => void): void {
    this.each.push(fn);
  }

  /** A hard cut to an empty stage. */
  next(): Scene {
    this.each = [];
    this.bolts = [];
    const s = this.shot.cut();
    this.watch();
    return s;
  }

  /** Runs `fn` with 0..1 over `ms`; `raw` is the plain share of the time. */
  run(ms: number, fn: (k: number, raw: number) => void, ease: Ease = E.linear): Promise<void> {
    return clock.anim(ms, (k, raw) => {
      if (!this.shot.sprite.destroyed) fn(k, raw);
    }, ease);
  }

  wait(ms: number): Promise<void> {
    return clock.wait(ms);
  }

  // --- Who is there ---------------------------------------------------

  body(color: Color, type: PieceType): Body {
    return this.fx.studio.solid(color, type)!;
  }

  /** A piece on the stage. */
  piece(color: Color, type: PieceType, o: { size?: number; thick?: number; yaw?: number; at?: [number, number] } = {}): Actor {
    const a = this.s.add(this.body(color, type), { size: o.size ?? 1.7, thick: o.thick ?? 0.19 });
    a.turn = euler(deg(o.yaw ?? 0));
    a.stand(...(o.at ?? [0, 0]));
    // Black pieces need light to be seen at all: more relief, a little shine.
    if (color === 'b') {
      a.bump = 1.25;
      a.rough = 0.36;
    }
    return a;
  }

  /** The piece that made the move. */
  hero(o: { size?: number; thick?: number; yaw?: number; at?: [number, number] } = {}): Actor {
    return this.piece(this.c.mover, this.c.heroType, o);
  }

  get foe(): Color {
    return this.c.mover === 'w' ? 'b' : 'w';
  }

  /** The other side's king. */
  king(o: { size?: number; thick?: number; yaw?: number; at?: [number, number] } = {}): Actor {
    return this.piece(this.foe, 'k', o);
  }

  /** The piece that was taken, or the king when none was. */
  victim(o: { size?: number; thick?: number; yaw?: number; at?: [number, number] } = {}): Actor {
    return this.piece(this.foe, this.c.victimType ?? 'k', o);
  }

  // --- The real position ----------------------------------------------

  /** Middle of a square on the 3D board. */
  square(sq: string): { x: number; z: number } {
    const f = sq.charCodeAt(0) - 97, r = sq.charCodeAt(1) - 49;
    const k = this.fx.stage.flipped ? -1 : 1;
    return { x: (f - 3.5) * k, z: (3.5 - r) * k };
  }

  /** The board as it is now, with every piece on it; on a slab that breaks when one is given. */
  position(o: { standing?: boolean; size?: number; slab?: Slab; only?: (sq: string) => boolean } = {}): Map<string, Stander> {
    const s = this.s;
    const theme = this.fx.board.theme;
    s.floor = o.slab ? null : { board: true, picture: null, mirror: 0.25, rough: 0.4, pale: lin(theme.light), deep: lin(theme.dark), y: 0, flat: 0, cracks: 0, glint: 1 };
    const all = new Map<string, Stander>();
    const size = o.size ?? 0.96;
    for (const [sq, v] of this.fx.board.pieces) {
      if (o.only && !o.only(sq)) continue;
      const actor = s.add(this.body(v.color, v.type), { size, thick: 0.17 });
      const { x, z } = this.square(sq);
      const up = -actor.model.box.foot * size;
      const cell = o.slab?.cell(x, z) ?? 0;
      const st: Stander = {
        sq,
        color: v.color,
        type: v.type,
        actor,
        rise: (k, yaw = 0) => {
          actor.turn = slerp(LYING, euler(deg(yaw)), k);
          // It rears up over its foot and does not cut into the board on the way.
          actor.at = [x, mix((size * actor.thick) / 2, up, k), z + mix(0, 0.12, k)];
          if (o.slab) Object.assign(actor, o.slab.carry(cell, actor.at, actor.turn));
        },
      };
      st.rise(o.standing ? 1 : 0);
      all.set(sq, st);
    }
    return all;
  }

  /**
   * The board as a slab that is broken but still whole: every square in `own`
   * gets a fragment of its own, the rest breaks as it likes.
   */
  slab(own: readonly string[], o: { count?: number; depth?: number } = {}): Slab {
    const theme = this.fx.board.theme;
    const seeds: [number, number][] = own.map((sq) => {
      const { x, z } = this.square(sq);
      return [x, z];
    });
    const goal = o.count ?? (this.fx.quality === 0 ? 26 : 46);
    for (let tries = 0; seeds.length < goal && tries < 900; tries++) {
      const p: [number, number] = [rand(-4.15, 4.15), rand(-4.15, 4.15)];
      if (seeds.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.02 - tries * 0.0006)) seeds.push(p);
    }
    const pane = this.shot.pane(boardArt(theme.light, theme.dark), 1, 1);
    const depth = o.depth ?? 0.42;
    const a = this.s.add(pane, { size: SLAB, thick: depth / SLAB });
    a.turn = LYING;
    a.at = [0, -depth / 2, 0];
    a.bump = 0;
    a.rough = 0.46;
    a.side = 0.7;
    a.core = lin(0x1a1a22);
    return new Slab(a, this.shot.split(pane, seeds.map(([x, z]) => [x / SLAB, -z / SLAB] as const)));
  }

  /** A square of the slab that lights up. */
  tile(sq: string, color: number, slab: Slab): Tile {
    if (!this.blank) {
      // Brightest in its middle, with a fine edge of light.
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 92);
      r.addColorStop(0, '#ffffff');
      r.addColorStop(0.55, '#d8d8d8');
      r.addColorStop(1, '#8c8c8c');
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      g.strokeRect(2, 2, 124, 124);
      this.blank = this.shot.pane(c, 1, 1);
    }
    const a = this.s.add(this.blank, { size: 0.985, thick: 0.012 });
    a.flat = 1;
    a.casts = false;
    const { x, z } = this.square(sq);
    const cell = slab.cell(x, z);
    const col = lin(color);
    const glow = this.light([x, 0.5, z], color, 0, 0.95);
    const t: Tile = { level: 0, at: () => a.at };
    const place = () => {
      Object.assign(a, slab.carry(cell, [x, 0.004, z], LYING));
      a.visible = t.level > 0.01;
      a.tint = scale(col, 0.95 * t.level);
      const up = rotate(a.turn, [0, 0, 1]);
      glow.at = add(a.at, scale(up, 0.5));
      glow.color = scale(col, 0.75 * t.level);
    };
    this.always(place);
    place();
    return t;
  }

  /** The way around a square, from one side to the other, on which the fewest pieces stand in front of it. */
  clearWay(sq: string, span: number, limit = 70): [number, number] {
    const me = this.square(sq);
    const others = [...this.fx.board.pieces.keys()].filter((q) => q !== sq).map((q) => this.square(q));
    let best: [number, number] = [0, span];
    let least = Infinity;
    for (let from = -limit; from <= limit; from += 10) {
      for (const dir of [1, -1]) {
        if (Math.abs(from + dir * span) > limit + 25) continue;
        let bad = rand(0, 0.12);
        for (let i = 0; i <= 6; i++) {
          const a = deg(from + (dir * span * i) / 6);
          for (const p of others) {
            const dx = p.x - me.x, dz = p.z - me.z;
            const ahead = dx * Math.sin(a) + dz * Math.cos(a);
            const aside = Math.abs(dx * Math.cos(a) - dz * Math.sin(a));
            if (ahead > 0.3 && aside < 0.8) bad += (1 - aside / 0.8) / (0.6 + ahead);
          }
        }
        if (bad < least) (least = bad), (best = [from, from + dir * span]);
      }
    }
    return best;
  }

  /** The game's picture gives way to the scene, or comes back: both show the same thing while it happens. */
  dissolve(from: number, to: number, ms: number): Promise<void> {
    const v = this.shot.sprite;
    v.alpha = from;
    return this.run(ms, (k) => (v.alpha = mix(from, to, k)), E.inOutSine);
  }

  /** The camera exactly over the flat board as it is on the screen: from here a scene can lift off without a cut. */
  above(): void {
    const { fx, s } = this;
    const cam = s.camera;
    const px = fx.sq * fx.stage.camera.zoom;
    const mid = fx.toScreen(fx.stage.boardCenter());
    cam.fov = 11;
    const t = Math.tan(deg(cam.fov));
    const tanY = fx.W >= fx.H ? t : (t * fx.H) / fx.W;
    cam.orbit([0, 0, 0], 0, 89.9, fx.H / 2 / (tanY * px));
    cam.roll = fx.stage.camera.rot;
    cam.shift = [(mid.x / fx.W) * 2 - 1, 1 - (mid.y / fx.H) * 2];
    cam.hand = 0;
  }

  /** The colors of the flat board, no lens and no film. */
  plain(): void {
    const l = this.s.lens;
    Object.assign(l, { film: 0, bloom: 0, vignette: 0, fringe: 0, grain: 0 });
  }

  lamp(sq: string, color: number, level = 0, spill = 1): Lamp {
    const { x, z } = this.square(sq);
    return this.lampAt(x, z, color, level, spill);
  }

  lampAt(x: number, z: number, color: number, level = 0, spill = 1): Lamp {
    const l: Lamp = { x, z, color: lin(color), level, spill };
    this.s.lamps.push(l);
    return l;
  }

  // --- Light ----------------------------------------------------------

  light(at: Vec3, color: number, power: number, reach: number): Glow {
    const g: Glow = { at, color: lin(color, power), reach };
    this.s.points.push(g);
    return g;
  }

  /** The eyes of a piece catch fire: a star in each and its light on the face. */
  eyes(a: Actor, color: Color, type: PieceType, tint: number, o: { size?: number; light?: number } = {}): EyeLight {
    const spots = eyePoints(pieceSetOf(this.fx), type, color).map(([u, v]) => [u - 0.5, 0.5 - v] as const);
    const c = lin(tint);
    const size = (o.size ?? 0.3) * a.size;
    const pins = spots.map(() => {
      const p: Air.Pin = { at: [0, 0, 0], size, kind: GLINT, color: c, level: 0, turn: rand(-0.2, 0.2) };
      this.s.motes.pins.push(p);
      return p;
    });
    const glow = this.light([0, 0, 0], tint, 0, a.size * 0.26);
    const seed = rand(0, 9);
    let level = 0;
    const place = () => {
      const t = this.s.time;
      const flick = 1 + Math.sin(t * 23 + seed) * 0.05 + Math.sin(t * 7.3 + seed) * 0.05;
      spots.forEach(([x, y], i) => {
        pins[i].at = a.point(x, y, 1.35);
        pins[i].level = 1.5 * level * flick;
        pins[i].size = size * (0.75 + 0.35 * Math.min(1.4, level));
      });
      const x = spots.reduce((m, p) => m + p[0], 0) / spots.length, y = spots.reduce((m, p) => m + p[1], 0) / spots.length;
      glow.at = a.point(x, y, 4);
      glow.color = scale(c, (o.light ?? 1.6) * 0.8 * level * flick);
    };
    this.always(place);
    return {
      set: (k) => {
        level = k;
        place();
      },
      at: () => a.point(spots[0][0], spots[0][1], 1.35),
    };
  }

  flare(at: Vec3, color: number, size: number, level = 0): Air.Pin {
    const p: Air.Pin = { at, size, kind: GLINT, color: lin(color), level, turn: 0 };
    this.s.motes.pins.push(p);
    return p;
  }

  glowBall(at: Vec3, color: number, size: number, level = 0): Air.Pin {
    const p: Air.Pin = { at, size, kind: GLOW, color: lin(color), level, turn: 0 };
    this.s.motes.pins.push(p);
    return p;
  }

  ring(x: number, z: number, color: number, level = 1, radius = 0): Ring {
    const r: Ring = { x, z, radius, color: lin(color), level };
    this.s.rings.push(r);
    return r;
  }

  bolt(from: Vec3, to: Vec3, color: number, o: { width?: number; light?: number; rough?: number; branches?: number; every?: number } = {}): InstanceType<typeof Bolt> {
    const b = new Bolt(from, to, { color: lin(color), width: o.width ?? 0.035, light: o.light ?? 7, rough: o.rough, branches: o.branches, every: o.every });
    this.bolts.push(b);
    return b;
  }

  // --- Air ------------------------------------------------------------

  /** Dust that hangs in the light. */
  dust(colors: readonly number[] = [0xcfd6e6], o: { count?: number; box?: Vec3; at?: Vec3; light?: number; size?: [number, number]; rise?: number } = {}): void {
    const box = o.box ?? [3.2, 1.6, 2.2], at = o.at ?? [0, 1.2, 0.4];
    const emit = (n: number, age = 0) => this.s.motes.emit({ at, spread: box, count: n, kind: DUST, speed: [0.01, 0.09], dir: [0, 1, 0], cone: 1, life: [2.6 - age, 5], size: o.size ?? [0.006, 0.02], colors, light: o.light ?? 0.9, gravity: o.rise ?? 0.01, drag: 0.2, sway: 0.08, fadeIn: 0.3, twinkle: 0.5 });
    emit(o.count ?? 34, 1.4);
    let acc = 0;
    this.always((dt) => {
      acc += dt * (o.count ?? 34) * 0.4;
      if (acc < 1) return;
      emit(Math.floor(acc));
      acc %= 1;
    });
  }

  /** Sparks from a blow. */
  sparks(at: Vec3, colors: readonly number[], power = 1, o: { dir?: Vec3; cone?: number; light?: number } = {}): void {
    const m = this.s.motes;
    m.emit({ at, count: 46 * power, kind: STREAK, spread: 0.04, speed: [1.2, 7 * Math.sqrt(power)], dir: o.dir, cone: o.cone, life: [0.25, 0.9], size: [0.006, 0.018], colors, light: o.light ?? 7, drag: 2.6, gravity: -3.2, grow: 0.3 });
    m.emit({ at, count: 16 * power, kind: DUST, spread: 0.06, speed: [0.4, 2.4], dir: o.dir, cone: o.cone, life: [0.5, 1.6], size: [0.01, 0.026], colors, light: (o.light ?? 7) * 0.6, drag: 1.4, gravity: -1.4, twinkle: 0.7 });
  }

  smoke(at: Vec3, count: number, color: number, o: { spread?: Vec3; size?: [number, number]; cover?: number; speed?: [number, number]; rise?: number; life?: [number, number] } = {}): void {
    this.s.motes.emit({ at, count, kind: SMOKE, spread: o.spread ?? [0.4, 0.15, 0.3], speed: o.speed ?? [0.05, 0.4], life: o.life ?? [1.2, 2.6], size: o.size ?? [0.35, 0.8], grow: 2, colors: [color], light: 1, cover: o.cover ?? 0.3, drag: 1.3, gravity: o.rise ?? 0.12, spin: 0.35, fadeIn: 0.18 });
  }

  /** Petals adrift, some of them close to the lens. */
  petals(count: number, colors: readonly number[], o: { at?: Vec3; box?: Vec3; wind?: Vec3; size?: [number, number]; light?: number; life?: [number, number] } = {}): void {
    this.s.motes.emit({ at: o.at ?? [0, 1.5, 1], count, kind: PETAL, spread: o.box ?? [2.4, 1.4, 1.8], dir: o.wind ?? [-0.6, -0.35, 0.3], cone: 0.7, speed: [0.25, 0.9], life: o.life ?? [1.6, 3.4], size: o.size ?? [0.03, 0.065], colors, light: o.light ?? 0.7, cover: 1, drag: 0.25, gravity: -0.12, spin: 2.4, tumble: 5, sway: 0.5, fadeIn: 0.08 });
  }

  // --- The lens -------------------------------------------------------

  /** The picture as a photographic negative for a moment (never in safe mode). */
  async negative(ms = 70): Promise<void> {
    if (!this.wild) return;
    const s = this.s;
    s.lens.negative = 1;
    await this.wait(ms);
    s.lens.negative = 0;
  }

  /** Without color for a moment. */
  async drained(ms = 110): Promise<void> {
    if (!this.wild) return;
    const s = this.s;
    s.lens.saturation = 0;
    s.lens.contrast = 1.25;
    await this.wait(ms);
    s.lens.saturation = 1;
    s.lens.contrast = 1.06;
  }

  /** Light over the whole picture that dies away. */
  veil(color: number, from = 0.9, ms = 260): Promise<void> {
    if (!this.fx.on.flashes) return Promise.resolve();
    const s = this.s;
    const c: Vec3 = [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
    const a = from * (this.fx.safe ? 0.25 : 1);
    const rise = this.fx.safe ? 0.35 : 0;
    return this.run(this.fx.safe ? ms * 1.8 : ms, (_k, raw) => {
      s.lens.veil = [c[0], c[1], c[2], a * (raw < rise ? raw / rise : Math.pow(1 - (raw - rise) / (1 - rise), 2))];
    });
  }

  /** From black, or to black. */
  fade(from: number, to: number, ms: number): Promise<void> {
    const s = this.s;
    return this.run(ms, (k) => (s.lens.veil = [0, 0, 0, mix(from, to, k)]), E.inOutSine);
  }

  /** A blow shakes the camera (settings and safe mode decide how much). */
  hit(power: number): void {
    if (this.fx.on.shake) this.s.camera.jolt += power * (this.fx.safe ? 0.3 : 0.4 + 0.6 * this.fx.I);
  }

  /** The camera rushes at a point of the screen: blur that comes or goes. */
  rush(from: number, to: number, ms: number, at: Vec3 | null = null, ease: Ease = E.outCubic): Promise<void> {
    const s = this.s;
    if (!this.fx.on.camera) return Promise.resolve();
    return this.run(ms, (k) => {
      const p = at ? this.shot.at(at) : null;
      s.lens.rush = [p ? p.x / this.fx.W : 0.5, p ? p.y / this.fx.H : 0.5, mix(from, to, k)];
    }, ease);
  }

  /** Out of focus at first, then the picture finds itself. */
  findFocus(ms: number, from = 1.6, to = 0.35, distance?: number): Promise<void> {
    const cam = this.s.camera;
    const goal = cam.focus;
    return this.run(ms, (k) => {
      cam.blur = mix(from, to, k);
      if (distance !== undefined) cam.focus = mix(distance, goal ?? len3(sub(cam.at, cam.eye)), k);
    }, E.outCubic).then(() => {
      cam.focus = goal;
    });
  }

  // --- Words ----------------------------------------------------------

  /** A story card low in the picture: the scene is the point, the words sign it. */
  card(fallback: CardText, o: { style?: CardStyle; hold?: number; accent?: number; y?: number } = {}): Promise<void> {
    const cd = this.c.card ?? fallback;
    const fx = this.fx;
    // Whatever is behind the words, they stay readable.
    const lens = this.s.lens;
    void clock.anim(300, (e) => (lens.foot = FOOT * e));
    const words = fx.storyCard(fitCard(fx, cd).card, o.style ?? pick(['trailer', 'noir'] as const), { x: fx.W / 2, y: fx.H * (o.y ?? (this.tall ? 0.8 : 0.84)), align: 'center', hold: o.hold ?? 800, accent: o.accent ?? this.c.accent, size: this.tall ? 0.9 : 0.72, sfx: false });
    return words.then(() => void clock.anim(260, (e) => (lens.foot = FOOT * (1 - e))));
  }

  /** Where a point of the scene is on the screen. */
  screen(p: Vec3): Pt {
    return this.shot.at(p);
  }
}

const len3 = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

export interface StageOptions {
  /** How the board gives way: 'hard' (with `light`: through a light of this color), 'flash', 'glitch', or 'none' (the scene takes over by itself). */
  how?: 'hard' | 'flash' | 'glitch' | 'none';
  light?: number;
}

/** A scene for the 3D stage with a flat understudy. */
export function onStage(film: (k: Cine) => Promise<void>, flat: (c: EditCtx) => Promise<void>, o: StageOptions = {}): (c: EditCtx) => Promise<void> {
  return async (c) => {
    const shot = c.fx.shot3d();
    if (!shot) return flat(c);
    const k = new Cine(c, shot);
    try {
      if (o.how === 'none') {
        await film(k);
        // The words leave with the picture they belong to.
        c.fx.cutTexts();
        // It has not found its own way back to the board: a cut under a flash.
        if (!shot.sprite.destroyed && shot.sprite.alpha > 0.5) {
          void c.fx.flash(0xffffff, 0.75, 160);
          void c.fx.arrive();
          c.fx.sfx('reverse', { gain: 0.45, rate: 1.4, hitIn: 60 });
        }
      } else await cut(c.fx, shot.sprite, () => film(k), o.how ?? 'hard', o.light);
    } finally {
      shot.close();
    }
  };
}
