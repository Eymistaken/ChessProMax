import { Container, Graphics, PerspectiveMesh, Rectangle, RenderTexture, Sprite, Text, TextStyle, Texture, type Filter } from 'pixi.js';
import { GlowFilter, type GlitchFilter, type RGBSplitFilter, type ZoomBlurFilter, type ShockwaveFilter, type BulgePinchFilter, type GodrayFilter, type AdvancedBloomFilter, type TwistFilter, type MotionBlurFilter, type PixelateFilter } from 'pixi-filters';
import type { ColorMatrixFilter } from 'pixi.js';
import type { CamPose, Stage } from '../render/stage.ts';
import type { BoardView, PieceView } from '../render/board.ts';
import type { AudioEngine, PlayOpts } from '../audio/audio.ts';
import type { FxToggles } from '../core/settings.ts';
import type { Classification, PieceType } from '../analysis/types.ts';
import { clock, E, momentum, rand, pick, chance, lerp, type Ease } from './tween.ts';
import { FilterBank, nightFilter, pieceLightFilter, uniforms, type FilterName } from './filters.ts';
import { Particles, Shards } from './particles.ts';
import { beamTexture, holeTexture, laserTexture, radialTexture, vignetteTexture } from '../render/textures.ts';
import { EyeRig } from './eyes.ts';
import { Fragments, SolidPiece, type SolidPose } from './solid.ts';
import { axisAngle, norm } from './solid3d/math.ts';
import { Studio, type Shot } from './solid3d/studio.ts';
import { C, CLASS_COLOR, CLASS_SYMBOL } from './palette.ts';

export type Pt = { x: number; y: number };

export type CaptionStyle =
  | 'slam'
  | 'trailer'
  | 'stack'
  | 'glitch'
  | 'type'
  | 'stamp'
  | 'split'
  | 'subtitle'
  | 'outline'
  | 'pop'
  | 'impact'
  | 'whisper'
  | 'words';

export interface CaptionOpts {
  color?: number;
  accent?: number;
  hold?: number;
  /** Relative size multiplier. */
  size?: number;
  x?: number;
  y?: number;
  sub?: string;
  rotation?: number;
  sfx?: boolean;
  font?: 'anton' | 'bebas' | 'cinzel' | 'oswald' | 'mono';
}

export type GradeName =
  | 'mono'
  | 'noir'
  | 'redkeep'
  | 'goldkeep'
  | 'tealkeep'
  | 'sepia'
  | 'cold'
  | 'warm'
  | 'tealorange'
  | 'bleach'
  | 'negative'
  | 'vintage'
  | 'night'
  | 'technicolor'
  | 'polaroid'
  | 'kodachrome'
  | 'lsd'
  | 'blood'
  | 'toxic'
  | 'dream'
  | 'duoRed'
  | 'duoCyan'
  | 'duoViolet'
  | 'duoGold'
  | 'duoBlue'
  | 'duoNoir'
  | 'ink';

/** A story card: optional chapter kicker, a huge title and a second line. */
export interface CardText {
  chapter?: string;
  title: string;
  line?: string;
  sub?: string;
}

export type CardStyle = 'trailer' | 'slam' | 'manga' | 'neon' | 'noir';

export interface StoryCardOpts {
  x?: number;
  y?: number;
  align?: 'center' | 'left' | 'right';
  hold?: number;
  color?: number;
  accent?: number;
  size?: number;
  sfx?: boolean;
}

/** A lit square that waits for a piece (see Fx.lamp). */
export interface Lamp {
  /** Brightness: 0 off, about 0.5 waiting, 1 lit, more for a blow. */
  to(level: number, ms: number, ease?: Ease): Promise<void>;
  color(c: number): void;
  /** The piece has landed: the light goes under the pieces, so the one on it stays readable. */
  sink(): void;
  off(ms?: number): void;
}

/** How a piece goes to pieces (see `crumble`). */
interface Crumble {
  power: number;
  /** Where the blow goes (a unit vector as on the screen). */
  dir: Pt;
  /** Cut in two along this line instead of broken into many (radians, y up). */
  cut?: number;
  up?: number;
  spin?: number;
  /** Height the blow comes from: under the piece (it bursts upward) or above it (it is pressed flat). */
  from?: number;
  gravity?: number;
  drag?: number;
  /** What glows in the breaks. */
  core?: number;
  coreLight?: number;
  heat?: number;
  life?: number;
  /** Reach of the picture, in sizes of the piece. */
  span?: number;
}

/** Fragments of a broken piece, by quality. */
const CRUMBS = [10, 18, 28] as const;
export const crumbsOf = (type: PieceType, quality: number): number => Math.round(CRUMBS[quality as 0 | 1 | 2] * (type === 'p' ? 0.6 : 1));

/** Shells of light around a bolt: width in squares, strength, white or in its color. */
const BOLT_SHELLS: readonly [number, number, boolean][] = [[0.62, 0.05, false], [0.38, 0.08, false], [0.22, 0.14, false], [0.13, 0.28, false], [0.075, 0.6, false], [0.036, 1, true]];

/** The way a bolt takes: halved again and again, each middle pushed aside by less. */
function boltPath(a: Pt, b: Pt, rough: number, steps = 5): Pt[] {
  let path: Pt[] = [a, b];
  let push = Math.hypot(b.x - a.x, b.y - a.y) * rough;
  for (let s = 0; s < steps; s++) {
    const next: Pt[] = [path[0]];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1], q = path[i];
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const off = (Math.random() * 2 - 1) * push;
      next.push({ x: (p.x + q.x) / 2 - ((q.y - p.y) / l) * off, y: (p.y + q.y) / 2 + ((q.x - p.x) / l) * off }, q);
    }
    path = next;
    push *= 0.54;
  }
  return path;
}

/** 3D tilt of the whole board plane (the world rendered into a texture). */
export interface TiltPose {
  rx: number;
  ry: number;
  rz: number;
  zoom: number;
  /** Pivot (world / rest-screen coordinates). */
  px: number;
  py: number;
  /** Where the pivot lands on screen. */
  tx: number;
  ty: number;
}

const DUO: Record<string, [number[], number[], number[], number]> = {
  duoRed: [[0.02, 0.0, 0.0], [0.62, 0.02, 0.03], [1.0, 0.58, 0.52], 1.3],
  duoCyan: [[0.0, 0.03, 0.05], [0.05, 0.45, 0.55], [0.75, 1.0, 1.0], 1.25],
  duoViolet: [[0.03, 0.0, 0.06], [0.45, 0.12, 0.62], [1.0, 0.7, 0.95], 1.2],
  duoGold: [[0.04, 0.02, 0.0], [0.6, 0.38, 0.06], [1.0, 0.92, 0.65], 1.2],
  duoBlue: [[0.0, 0.01, 0.06], [0.12, 0.2, 0.5], [0.8, 0.9, 1.0], 1.2],
  duoNoir: [[0.0, 0.0, 0.0], [0.32, 0.32, 0.33], [0.95, 0.95, 0.93], 1.5],
};

const FONTS: Record<NonNullable<CaptionOpts['font']>, string> = {
  anton: 'Anton, Impact, sans-serif',
  bebas: '"Bebas Neue", Anton, sans-serif',
  cinzel: 'Cinzel, serif',
  oswald: '"Oswald Variable", Oswald, sans-serif',
  mono: '"JetBrains Mono", monospace',
};

/**
 * The effect toolkit: every primitive used by sequences. All durations are on
 * the shared fx clock (slow-mo aware, skippable). Each primitive cleans up
 * after itself; `reset()` is the safety net.
 */
export class Fx {
  stage: Stage;
  board: BoardView;
  audio: AudioEngine;
  bank: FilterBank;
  wp: Particles;
  sp: Particles;
  shards: Shards;
  /** 0..1 global effect intensity. */
  I = 0.7;
  /** 0..1 frequency knob (used by the director). */
  F = 0.6;
  on: FxToggles = {
    camera: true,
    shake: true,
    flashes: true,
    glitch: true,
    particles: true,
    captions: true,
    slowmo: true,
    colorGrade: true,
    letterbox: true,
    lights: true,
  };
  safe = false;
  quality: 0 | 1 | 2 = 2;
  captionLang: 'tr' | 'en' | 'mix' = 'mix';

  private flashG = new Graphics();
  private flashLight = new Sprite(radialTexture(256, 0, 1.2));
  private letterTop = new Graphics();
  private letterBot = new Graphics();
  private letterAmt = 0;
  /** Where the bars are going (0 out, 1 in), and the run that takes them there. */
  private letterGoal = 0;
  private letterRun: Promise<void> = Promise.resolve();
  private vignette: Sprite;
  /** The vignette is the stronger of a level that stays and a pulse that passes. */
  private vigBase = 0;
  private vigPulse = 0;
  /** The running animation (its clock group) of everything only one animation may drive at a time. */
  private channels = new Map<string, number>();
  /** A cinematic is on: the picture floats a little (see Camera.life). */
  alive = false;
  /** The same for a whole reel of scenes, also between them. */
  floating = false;
  /** How long the current full-screen cutaway has been on (ms). */
  private cutT = 0;
  /** Texts that are on their way out (they go at once when the picture cuts). */
  private leaving = new Set<() => void>();
  private captionLayer = new Container();
  private bgTextLayer = new Container();
  badgeLayer = new Container();
  private worldTop = new Container();
  private worldUnder = new Container();
  /** Full-screen cutaway shots live here (above the board, below captions). */
  cutLayer = new Container();
  /** Scenes of the 3D stage, under the cutaways: they have a camera of their own, so nothing else moves them. */
  private shotLayer = new Container();
  private shots = new Set<Shot>();
  /** Solids and 3D scenes. */
  readonly studio: Studio;
  /** Called when a full-screen shot starts/ends (the HUD hides). */
  onShot: ((on: boolean) => void) | null = null;
  /**
   * Called when an effect hits a point on the board (world coordinates), with
   * a strength from about 0.3 (a landing) to 2 (a shockwave). The seasonal
   * snow uses it to blow the flakes and the lying snow away.
   */
  onImpulse: ((p: Pt, strength: number, radiusSq: number) => void) | null = null;
  /**
   * Called when a hot effect shows on the board (sparks, embers, a glow, light
   * rays, a light pillar, a lit square, a laser, lightning) at a world point,
   * with a power of about 0.5 to 1.5 and a reach in squares; a laser passes
   * the far end of its line as `to`. The seasonal snow melts there.
   */
  onHeat: ((p: Pt, power: number, radiusSq: number, to?: Pt) => void) | null = null;
  private tiltHolder = new Container();
  private tiltRT: RenderTexture | null = null;
  private tiltMesh: PerspectiveMesh | null = null;
  tiltPose: TiltPose = { rx: 0, ry: 0, rz: 0, zoom: 1, px: 0, py: 0, tx: 0, ty: 0 };
  private tiltOn = false;
  private spot: Sprite;
  /** Darkness over the board and its pieces, under every light and the piece in the air. */
  private dimmer: Sprite;
  /** Lit squares and lanes: above the darkness. */
  private lightLayer = new Container();
  /** A piece in the air: above everything on the board. */
  private airLayer = new Container();
  private cleanups = new Set<() => void>();
  private pieceGlows = new Map<PieceView, GlowFilter>();

  constructor(stage: Stage, board: BoardView, audio: AudioEngine) {
    this.stage = stage;
    this.board = board;
    this.audio = audio;
    this.bank = new FilterBank(stage);
    this.wp = new Particles(stage.overFx);
    this.shards = new Shards(stage.overFx);
    stage.overFx.addChild(this.worldTop);
    stage.underFx.addChild(this.worldUnder);
    this.spot = new Sprite(holeTexture(512, 0.16, 0.5));
    this.spot.anchor.set(0.5);
    this.spot.alpha = 0;
    this.spot.visible = false;
    stage.overFx.addChildAt(this.spot, 0);
    this.dimmer = new Sprite(Texture.WHITE);
    this.dimmer.anchor.set(0.5);
    this.dimmer.tint = 0x04050a;
    this.dimmer.alpha = 0;
    this.dimmer.visible = false;
    stage.overFx.addChildAt(this.dimmer, 0);
    stage.overFx.addChildAt(this.lightLayer, 2);
    stage.bg.addChild(this.bgTextLayer);
    stage.overFx.addChild(this.airLayer, this.badgeLayer);
    this.vignette = new Sprite(vignetteTexture());
    this.vignette.alpha = 0;
    stage.scene.addChildAt(this.cutLayer, stage.scene.getChildIndex(stage.screenFx));
    stage.scene.addChildAt(this.shotLayer, stage.scene.getChildIndex(this.cutLayer));
    this.studio = new Studio(stage, board);
    this.studio.crumbs = (type) => crumbsOf(type, this.quality);
    stage.screenFx.addChild(this.vignette);
    this.sp = new Particles(stage.screenFx);
    // Captions sit above the post-processing (a color grade turned a title blue,
    // a blur smeared it), under the letterbox bars and the flash.
    this.flashLight.anchor.set(0.5);
    this.flashLight.blendMode = 'add';
    this.flashLight.visible = false;
    stage.top.addChild(this.captionLayer, this.letterTop, this.letterBot, this.flashG, this.flashLight);
    stage.onResize(() => this.layoutScreen());
    this.layoutScreen();
  }

  // ------------------------------------------------------------------
  // Frame update
  // ------------------------------------------------------------------

  private dustAcc = 0;

  update(): void {
    const dt = clock.lastScaledDt;
    // Ambient dust motes drifting through the light.
    if (this.on.particles && this.quality >= 1) {
      this.dustAcc += clock.lastRealDt;
      if (this.dustAcc > 260) {
        this.dustAcc = 0;
        const L = this.stage.layout;
        this.sp.emit({ shape: 'dot', x: Math.random() * L.w, y: L.h * (0.2 + Math.random() * 0.8), count: 1, speed: [6, 22], angle: -Math.PI / 2, cone: 1.2, life: [4000, 7000], size: [0.05, 0.12], endSize: 1, colors: [0xffe2b8, 0xece4d4], alpha: 0.22, endAlpha: 0, fadeIn: 0.3, drag: 0.1, wobble: 14 });
      }
    }
    this.wp.update(dt);
    this.sp.update(dt);
    this.shards.update(dt);
    this.breathe();
    this.bank.update(clock.time, clock.lastRealDt);
    this.updateTilt();
    this.follow();
    for (const s of this.shots) s.frame(dt);
  }

  /**
   * Opens a scene of the 3D stage over the board (null: this device has none, or
   * it was turned off). It is drawn every frame until it is closed.
   */
  shot3d(): Shot | null {
    const s = this.studio.open(() => this.quality);
    if (!s) return null;
    // Nobody has to look at a scene that is not there: the rest of it is skipped.
    s.onBroken = () => (clock.skipping = true);
    s.density = s.scene.motes.density = this.on.particles ? (this.quality === 0 ? 0.35 : this.quality === 1 ? 0.7 : 1) : 0;
    s.show(this.shotLayer);
    this.shots.add(s);
    const close = () => {
      if (!this.shots.delete(s)) return;
      this.cleanups.delete(close);
      end();
    };
    const end = s.close.bind(s);
    s.close = close;
    this.cleanups.add(close);
    return s;
  }

  /**
   * Keeps a held picture alive. Scenes hold for a caption or a beat, and a frame
   * where nothing moves reads as the game hanging: during a cinematic the camera
   * floats a little, and a full-screen cutaway pushes in slowly for as long as it
   * is on (from nothing, so it starts exactly where the scene put it).
   */
  private breathe(): void {
    const calm = this.on.camera ? (this.safe ? 0.4 : 1) : 0;
    // Small scenes only while they hold a close-up; a board at rest stays still.
    const close = this.stage.camera.offRest(this.stage.layout) > 0.15;
    this.stage.camera.life = this.alive || this.floating || close ? calm * (0.5 + 0.5 * this.I) : 0;
    const c = this.cutLayer;
    if (!c.children.length || calm === 0) {
      if (this.cutT > 0) {
        this.cutT = 0;
        c.scale.set(1);
        c.position.set(0, 0);
      }
      return;
    }
    this.cutT += clock.lastRealDt;
    const k = 1 - Math.exp(-this.cutT / 2600);
    const s = 1 + 0.045 * calm * k;
    const sway = this.W * 0.004 * calm * k;
    const t = this.cutT / 1000;
    c.scale.set(s);
    c.position.set((this.W / 2) * (1 - s) + sway * Math.sin(t * 0.9), (this.H / 2) * (1 - s) + sway * Math.sin(t * 1.2 + 0.6));
  }

  private cold: (() => void)[] | null = null;
  private warmT = 0;
  private warmN = 0;

  /** Called while nothing plays: gets one more shader ready every now and then (see FilterBank.warmSteps). */
  warmUp(dtMs: number): void {
    this.warmT += dtMs;
    this.cold ??= this.bank.warmSteps();
    // The 3D stage hands its shaders to the driver, which compiles them on the side: that can go quickly.
    const quick = this.warmN++ % 3 !== 0;
    if (this.warmT < (this.cold.length && !quick ? 140 : 70)) return;
    this.warmT = 0;
    try {
      if (quick || !this.cold.length) this.studio.warm();
      else this.cold.shift()!();
    } catch (err) {
      console.debug('[fx] warm-up', err);
    }
  }

  /** Starts an animation on a channel and returns its group; the one running there stops where it is. */
  private take(channel: string): number {
    const old = this.channels.get(channel);
    if (old) clock.cancelGroup(old);
    const group = clock.newGroup();
    this.channels.set(channel, group);
    return group;
  }

  private owns(channel: string, group: number): boolean {
    return this.channels.get(channel) === group;
  }

  get sq(): number {
    return this.stage.layout.sq;
  }

  get W(): number {
    return this.stage.layout.w;
  }

  get H(): number {
    return this.stage.layout.h;
  }

  /** Effect magnitude helper: scales a value by intensity. */
  m(v: number, floor = 0.25): number {
    return v * (floor + (1 - floor) * this.I);
  }

  center(sq: string): Pt {
    return this.stage.squareCenter(sq);
  }

  toScreen(p: Pt): Pt {
    return this.stage.worldToScreen(p.x, p.y);
  }

  private layoutScreen(): void {
    const L = this.stage.layout;
    this.vignette.width = L.w;
    this.vignette.height = L.h;
    this.wp.unit = L.sq / 64;
    this.sp.unit = Math.min(L.w, L.h) / 600;
    this.drawLetterbox();
  }

  // ------------------------------------------------------------------
  // Camera
  // ------------------------------------------------------------------

  /** Move the camera so `p` drifts toward the screen center, zoomed. */
  focus(p: Pt, zoom: number, dur: number, ease: Ease = E.outExpo, opts: { rot?: number; frac?: number } = {}): Promise<void> {
    const cam = this.stage.camera;
    const L = this.stage.layout;
    const rest = cam.rest(L);
    if (!this.on.camera) {
      zoom = 1 + Math.min(0.04, (zoom - 1) * 0.3);
      opts = { ...opts, rot: 0, frac: 0.15 };
    }
    const z = 1 + (zoom - 1) * (0.35 + 0.65 * this.I);
    const frac = opts.frac ?? Math.min(1, 0.75 + (z - 1) * 0.8);
    const f = this.frame(lerp(rest.cx, p.x, frac), lerp(rest.cy, p.y, frac), z);
    // Find the action fast: a slow drift toward it means the moment is over
    // before the camera gets there.
    dur = Math.min(dur, 520);
    return this.camMove({ cx: f.cx, cy: f.cy, zoom: z, rot: (opts.rot ?? 0) * this.I }, dur, ease);
  }

  /** Where the last blow landed (the way out of the board leads through it). */
  private hitAt: Pt | null = null;

  /** Group of the running camera move (0: none). */
  private camGroup = 0;

  /**
   * The camera's speed for the move that takes over, in the time that move runs
   * in (slow motion). Whips are faster than anything worth carrying on, and
   * while skipping the speed means nothing.
   */
  private takeOverSpeed(): Record<string, number> {
    if (clock.skipping) return {};
    const v = this.stage.camera.velocity();
    const slow = 1 / Math.max(0.5, clock.timeScale);
    const cap = (x: number, most: number) => Math.max(-most, Math.min(most, x * slow));
    const pan = this.stage.layout.boardSize * 0.002;
    return { cx: cap(v.cx, pan), cy: cap(v.cy, pan), zoom: cap(v.zoom, 0.003), rot: cap(v.rot, 0.0005) };
  }

  /**
   * Starts a camera move that replaces any move still running. Two moves at
   * once both write the camera every frame; when the newer one ended first,
   * the older one pulled the camera back toward its own, stale target.
   *
   * It takes over at the speed the camera has (momentum), so one move flows
   * into the next instead of stopping dead and starting again.
   */
  camMove(target: Partial<CamPose> & { offX?: number; offY?: number }, dur: number, ease: Ease, lead = 0): Promise<void> {
    const cam = this.stage.camera;
    const keys = (Object.keys(target) as (keyof typeof target)[]).filter((k) => target[k] !== undefined);
    let from: number[] | null = null;
    let speed: number[] = [];
    const span = Math.min(dur, 340);
    return this.camAnim(dur, (k, raw) => {
      if (!from) {
        const v = this.takeOverSpeed();
        from = keys.map((key) => cam[key]);
        speed = keys.map((key) => v[key] ?? 0);
      }
      const m = momentum(raw * dur, span);
      keys.forEach((key, i) => {
        const at = lerp(from![i], target[key]!, k) + speed[i] * m;
        // Speed carried over from a pull-back must not shrink the board below its size.
        cam[key] = key === 'zoom' ? Math.max(at, Math.min(1, from![i], target[key]!)) : at;
      });
    }, ease, lead);
  }

  /**
   * A shot that does not stop when it has arrived: it goes on pushing in, slowly,
   * until something else takes the camera. A held picture always moves a little.
   */
  async camPush(target: Partial<CamPose> & { zoom: number }, dur: number, ease: Ease, push = 0.055, hold = 1800): Promise<void> {
    await this.camMove(target, dur, ease);
    if (this.camGroup || clock.skipping) return;
    void this.camMove({ ...target, zoom: target.zoom * (1 + this.m(push, 0.4)), rot: (target.rot ?? this.stage.camera.rot) * 0.6 }, hold, E.outQuad);
  }

  /** Cancels the running camera move (it resolves) and returns the group for the next one. */
  private takeCamera(): number {
    if (this.camGroup) clock.cancelGroup(this.camGroup);
    this.camGroup = clock.newGroup();
    return this.camGroup;
  }

  /**
   * A hand-written camera move (fn writes stage.camera every frame). Like
   * focus/camTo/camReset it replaces any camera move still running, and the
   * next one replaces it.
   */
  camAnim(dur: number, fn: (k: number, raw: number) => void, ease: Ease = E.linear, lead = 0): Promise<void> {
    const group = this.takeCamera();
    return clock.anim(dur, (k, raw) => {
      if (raw >= 1 && this.camGroup === group) this.camGroup = 0;
      fn(k, raw);
    }, ease, { group, lead });
  }

  /** Keep a zoomed view on the board (no empty margins), like a cropped edit. */
  frame(cx: number, cy: number, z: number): { cx: number; cy: number } {
    if (z <= 1.001) return { cx, cy };
    const L = this.stage.layout;
    const m = L.sq * 0.45;
    // The bars may come in during a shot: leave room so an edge rank can still
    // sit inside the visible band instead of under a bar.
    const my = m + this.letterboxBar() / z;
    const axis = (c: number, view: number, a0: number, a1: number) =>
      a1 - a0 <= view ? (a0 + a1) / 2 : Math.max(a0 + view / 2, Math.min(a1 - view / 2, c));
    return {
      cx: axis(cx, L.w / z, L.boardX - m, L.boardX + L.boardSize + m),
      cy: axis(cy, L.h / z, L.boardY - my, L.boardY + L.boardSize + my),
    };
  }

  camTo(t: { cx?: number; cy?: number; zoom?: number; rot?: number }, dur: number, ease: Ease = E.inOutCubic): Promise<void> {
    const target: Partial<CamPose> = {};
    if (t.zoom !== undefined && t.zoom > 1 && t.cx !== undefined && t.cy !== undefined) {
      const f = this.frame(t.cx, t.cy, t.zoom);
      t = { ...t, cx: f.cx, cy: f.cy };
    }
    if (t.cx !== undefined) target.cx = t.cx;
    if (t.cy !== undefined) target.cy = t.cy;
    if (t.zoom !== undefined) target.zoom = this.on.camera ? t.zoom : 1;
    if (t.rot !== undefined) target.rot = this.on.camera ? t.rot : 0;
    return this.camMove(target, dur, ease);
  }

  camReset(dur = 420, ease: Ease = E.inOutCubic, lead = 0): Promise<void> {
    const r = this.stage.camera.rest(this.stage.layout);
    return this.camMove({ cx: r.cx, cy: r.cy, zoom: 1, rot: 0, offX: 0, offY: 0 }, dur, ease, lead);
  }

  /** Quick zoom pulse (beat bump). */
  bump(amount = 0.05, dur = 220): Promise<void> {
    if (!this.on.camera) return Promise.resolve();
    const cam = this.stage.camera;
    const a = this.m(amount);
    return clock.anim(dur, (k, raw) => {
      cam.pulse = 1 + a * Math.sin(Math.PI * raw) * (1 - raw * 0.3);
    }, E.linear).then(() => {
      cam.pulse = 1;
    });
  }

  /** The board comes back a little too close and sinks into place. */
  arrive(amount = 0.06, dur = 420): Promise<void> {
    if (!this.on.camera) return Promise.resolve();
    const cam = this.stage.camera;
    const a = this.m(amount);
    return clock.anim(dur, (k) => {
      cam.pulse = 1 + a * (1 - k);
    }, E.outCubic).then(() => {
      cam.pulse = 1;
    });
  }

  /**
   * Out of the board into another picture: the camera rushes at the last hit
   * while its light grows until it fills the frame. The cut goes under the light.
   */
  async dive(dur = 150, color = 0xffffff): Promise<void> {
    if (this.safe || clock.skipping || !this.on.flashes) return;
    const cam = this.stage.camera;
    const at = this.toScreen(this.hitAt ?? this.stage.boardCenter());
    const light = new Sprite(radialTexture(256, 0, 1));
    light.anchor.set(0.5);
    light.position.set(at.x, at.y);
    light.blendMode = 'add';
    light.tint = color;
    light.alpha = 0;
    this.stage.screenFx.addChild(light);
    const gone = () => {
      if (!light.destroyed) light.destroy();
    };
    this.cleanups.add(gone);
    const reach = Math.max(this.W, this.H);
    const a = this.on.camera ? this.m(0.32) : 0;
    await clock.anim(dur, (k, raw) => {
      cam.pulse = 1 + a * k;
      if (light.destroyed) return;
      light.width = light.height = reach * (0.25 + 2.6 * k);
      light.alpha = Math.min(1, raw * 1.25) * this.m(0.95, 0.5);
    }, E.inCubic);
    cam.pulse = 1;
    this.cleanups.delete(gone);
    gone();
  }

  shake(trauma: number): void {
    if (trauma >= 0.3) this.onImpulse?.(this.stage.boardCenter(), trauma * 0.6, 0);
    if (!this.on.shake) return;
    this.stage.camera.addTrauma(this.m(trauma, 0.3) * (this.safe ? 0.4 : 1));
  }

  kick(dx: number, dy: number): void {
    if (!this.on.shake) return;
    const s = this.m(1, 0.3) * (this.safe ? 0.4 : 1);
    this.stage.camera.kick(dx * s, dy * s);
  }

  /** Whip pan: fast offset with motion blur, then return. */
  async whip(dx: number, dy: number, dur = 260): Promise<void> {
    if (!this.on.camera) return;
    const cam = this.stage.camera;
    const mb = this.on.glitch ? this.bank.acquire<MotionBlurFilter>('motionBlur') : null;
    await clock.anim(dur, (k, raw) => {
      const s = Math.sin(Math.PI * raw);
      cam.offX = dx * s * this.I;
      cam.offY = dy * s * this.I;
      if (mb) mb.velocity = { x: dx * 0.12 * s, y: dy * 0.12 * s };
    }, E.linear);
    cam.offX = cam.offY = 0;
    if (mb) {
      mb.velocity = { x: 0, y: 0 };
      this.bank.release('motionBlur');
    }
  }

  /** Slow rotation drift (dutch angle) in radians. */
  dutch(angle: number, dur: number, ease: Ease = E.outCubic): Promise<void> {
    if (!this.on.camera) return Promise.resolve();
    return clock.tween(this.stage.camera, { rot: angle * this.I }, dur, ease);
  }

  // ------------------------------------------------------------------
  // Time
  // ------------------------------------------------------------------

  slowmo(scale: number, rampMs = 120): Promise<void> {
    if (!this.on.slowmo) return Promise.resolve();
    const target = lerp(1, scale, 0.5 + 0.5 * this.I);
    return clock.tween(clock, { timeScale: target }, rampMs, E.outCubic, { scaled: false, group: this.take('time') });
  }

  speed(scale: number, rampMs = 160): Promise<void> {
    return clock.tween(clock, { timeScale: scale }, rampMs, E.inOutCubic, { scaled: false, group: this.take('time') });
  }

  hitStop(ms: number): void {
    if (!this.on.slowmo) return;
    clock.hitStop(this.m(ms, 0.4));
  }

  wait(ms: number, scaled = true): Promise<void> {
    return clock.wait(ms, scaled);
  }

  // ------------------------------------------------------------------
  // Screen overlays
  // ------------------------------------------------------------------

  async flash(color = 0xffffff, alpha = 0.8, dur = 180, ease: Ease = E.outQuad): Promise<void> {
    if (!this.on.flashes) alpha *= 0.25;
    if (this.safe) alpha = Math.min(alpha, 0.22);
    const a = this.m(alpha, 0.35);
    const g = this.flashG;
    const L = this.stage.layout;
    const light = this.flashLight;
    light.tint = color;
    light.position.set(L.w / 2, L.h / 2);
    light.width = light.height = Math.hypot(L.w, L.h) * 1.25;
    // Light dies away from the edges in: a flat veil over a dark picture is only gray.
    const bright = Math.max((color >> 16) & 255, (color >> 8) & 255, color & 255) / 255;
    await clock.anim(dur, (k) => {
      g.clear();
      const v = a * (1 - k);
      if (v > 0.003) g.rect(0, 0, L.w, L.h).fill({ color, alpha: v * (1 - 0.7 * bright * (1 - v)) });
      light.visible = v > 0.003;
      light.alpha = v * 0.6 * bright * (1 - v * 0.5);
    }, ease, { scaled: false });
    g.clear();
    light.visible = false;
  }

  /** Strobe: a few rapid flashes (disabled in safe mode). */
  async strobe(color = 0xffffff, count = 3, gap = 70): Promise<void> {
    if (this.safe || !this.on.flashes) return this.flash(color, 0.3, 200);
    for (let i = 0; i < count; i++) {
      void this.flash(color, 0.55, gap * 0.9, E.linear);
      await clock.wait(gap, false);
    }
  }

  letterbox(on: boolean, dur = 380): Promise<void> {
    const to = on && this.on.letterbox ? 1 : 0;
    // Already there, or on the way: the scenes that ask again share that run.
    if (this.letterGoal === to) return this.letterRun;
    this.letterGoal = to;
    const from = this.letterAmt;
    // Bars that are only part of the way need only part of the time.
    return (this.letterRun = clock.anim(dur * Math.max(0.4, Math.abs(to - from)), (k) => {
      this.letterAmt = from + (to - from) * k;
      this.drawLetterbox();
    }, E.inOutCubic, { scaled: false, group: this.take('letterbox') }));
  }

  /**
   * Height of one cinematic bar when fully in. Bars frame the shot; they must
   * never hide the action. Landscape screens get a thin 2.39:1 hint (at most
   * 7% of the height); portrait phones only cover the space above and below
   * the board (HUD rows), never the board itself, so the edit stays full size.
   */
  letterboxBar(): number {
    const L = this.stage.layout;
    if (L.w >= L.h) return Math.max(0, Math.min((L.h - L.w / 2.39) / 2, L.h * 0.07));
    const above = L.boardY;
    const below = L.h - (L.boardY + L.boardSize);
    return Math.max(0, Math.min(L.h * 0.07, above * 0.85, below * 0.85));
  }

  private drawLetterbox(): void {
    const L = this.stage.layout;
    const barH = this.letterAmt * this.letterboxBar();
    this.letterTop.clear();
    this.letterBot.clear();
    if (barH < 0.5) return;
    this.letterTop.rect(0, 0, L.w, barH).fill(0x000000);
    this.letterBot.rect(0, L.h - barH, L.w, barH).fill(0x000000);
  }

  vignettePulse(amount: number, dur: number, color = 0x000000): Promise<void> {
    this.vignette.tint = color;
    const a = this.m(amount, 0.4);
    const from = this.vigPulse;
    return clock.anim(dur, (_k, raw) => {
      this.vigPulse = a * Math.sin(Math.PI * raw) + from * (1 - raw);
      this.drawVignette();
    }, E.linear, { group: this.take('pulse') });
  }

  private drawVignette(): void {
    this.vignette.alpha = Math.max(this.vigBase, this.vigPulse);
  }

  vignetteTo(amount: number, dur: number, color = 0x000000): Promise<void> {
    // Going out it keeps its color (a red one turned black before it faded).
    if (amount > 0) this.vignette.tint = color;
    const from = this.vigBase;
    return clock.anim(dur, (k) => {
      this.vigBase = lerp(from, amount, k);
      this.drawVignette();
    }, E.inOutCubic, { group: this.take('vignette') });
  }

  /** Darken everything except a circle around p (world space). */
  async spotlight(p: Pt, dur: number, darkness = 0.82, radiusSq = 1.6): Promise<void> {
    if (!this.on.lights) return;
    const on = this.spotlightOn(p, darkness, radiusSq, Math.min(240, dur * 0.3));
    const mine = this.channels.get('spot')!;
    await on;
    await clock.wait(dur * 0.45);
    // Another scene has the light by now: it is not ours to turn off.
    if (this.owns('spot', mine)) await this.spotlightOff(Math.min(320, dur * 0.3));
  }

  spotlightOn(p: Pt, darkness = 0.8, radiusSq = 1.6, dur = 220): Promise<void> {
    if (!this.on.lights) return Promise.resolve();
    const s = this.spot;
    // A light that is on already moves over to the new place.
    if (!s.visible || s.alpha < 0.05) s.position.set(p.x, p.y);
    s.visible = true;
    this.sizeSpot(radiusSq);
    return clock.tween(s, { alpha: this.m(darkness, 0.5), x: p.x, y: p.y }, dur, E.outCubic, { group: this.take('spot') });
  }

  /**
   * Sizes the spotlight's dark sprite: lit out to half a radius, fully dark
   * from about two radii, and large enough (32 squares) that its edge never
   * shows on screen, even with the light in a corner of a zoomed or tilted board.
   */
  private sizeSpot(radiusSq: number): void {
    const N = 32;
    const r = Math.max(0.2, radiusSq);
    this.spot.texture = holeTexture(512, +(r / N).toFixed(3), +((3.125 * r) / N).toFixed(3));
    this.spot.width = this.spot.height = this.sq * N;
  }

  spotlightOff(dur = 300): Promise<void> {
    const group = this.take('spot');
    return clock.tween(this.spot, { alpha: 0 }, dur, E.inOutCubic, { group }).then(() => {
      if (this.owns('spot', group)) this.spot.visible = false;
    });
  }

  // ------------------------------------------------------------------
  // Filters
  // ------------------------------------------------------------------

  private hold<T extends Filter>(name: FilterName, fn: (f: T) => Promise<void>): Promise<void> {
    const f = this.bank.acquire<T>(name);
    if (!f) return Promise.resolve();
    const gen = this.bank.generation(name);
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        // Dropped meanwhile (reset, endDistortions): a newer hold is not ours to end.
        if (this.bank.generation(name) === gen) this.bank.release(name);
      }
    };
    this.cleanups.add(release);
    return fn(f).finally(() => {
      release();
      this.cleanups.delete(release);
    });
  }

  /** Ends the board distortions still running (ripple, bulge, twist), e.g. before a cutaway. */
  endDistortions(): void {
    for (const n of ['shockwave', 'jolt', 'bulge', 'twist'] as const) this.bank.drop(n);
  }

  rgbSplit(amount = 10, dur = 300): Promise<void> {
    if (!this.on.glitch) return Promise.resolve();
    const a = this.m(amount);
    return this.hold<RGBSplitFilter>('rgbSplit', (f) =>
      clock.anim(dur, (k) => {
        const v = a * (1 - k);
        const ang = Math.random() * Math.PI * 2;
        f.red = { x: Math.cos(ang) * v, y: Math.sin(ang) * v * 0.4 };
        f.green = { x: 0, y: 0 };
        f.blue = { x: -Math.cos(ang) * v, y: -Math.sin(ang) * v * 0.4 };
      }, E.outQuad),
    );
  }

  glitch(dur = 280, amount = 1): Promise<void> {
    if (!this.on.glitch) return Promise.resolve();
    const a = this.m(amount) * (this.safe ? 0.4 : 1);
    return this.hold<GlitchFilter>('glitch', async (f) => {
      f.offset = 60 * a;
      f.slices = 10;
      let acc = 0;
      await clock.anim(dur, (k) => {
        acc++;
        if (acc % 2 === 0) {
          f.seed = Math.random();
          f.shuffle();
          f.refresh();
        }
        f.offset = 70 * a * (1 - k * 0.7);
        f.red = { x: rand(-6, 6) * a, y: 0 };
        f.blue = { x: rand(-6, 6) * a, y: 0 };
      }, E.linear, { scaled: false });
    });
  }

  vhs(dur = 600, amount = 1): Promise<void> {
    if (!this.on.glitch) return Promise.resolve();
    return this.hold('vhs', (f) =>
      clock.anim(dur, (k, raw) => {
        uniforms(f).uAmount = this.m(amount) * Math.sin(Math.PI * Math.min(1, raw * 1.4));
      }, E.linear),
    );
  }

  // The distortions follow their point on screen while the camera moves
  // (read once, they drifted off the hit when the camera moved during it).
  zoomBlur(p: Pt, strength = 0.25, dur = 320): Promise<void> {
    return this.hold<ZoomBlurFilter>('zoomBlur', (f) => {
      f.innerRadius = this.sq * 0.6;
      return clock.anim(dur, (k) => {
        const s = this.toScreen(p);
        f.center = { x: s.x, y: s.y };
        f.strength = this.m(strength) * (1 - k);
      }, E.outQuad);
    });
  }

  shockwave(p: Pt, opts: { amplitude?: number; wavelength?: number; speed?: number; dur?: number; brightness?: number } = {}): Promise<void> {
    const dur = opts.dur ?? 700;
    this.onImpulse?.(p, 2, 1.4);
    return this.hold<ShockwaveFilter>('shockwave', (f) => {
      const s0 = this.toScreen(p);
      f.center = { x: s0.x, y: s0.y };
      // Sized to the board (a fixed 28 px crushed a phone's small squares).
      f.amplitude = this.m(opts.amplitude ?? this.sq * 0.33);
      f.wavelength = opts.wavelength ?? this.sq * 2.2;
      f.speed = opts.speed ?? this.sq * 14;
      f.brightness = opts.brightness ?? 1.15;
      f.radius = -1;
      return clock.anim(dur, (k) => {
        const s = this.toScreen(p);
        f.center = { x: s.x, y: s.y };
        f.time = (k * dur) / 1000;
      }, E.linear);
    });
  }

  bulge(p: Pt, strength = 0.35, dur = 300, radiusSq = 2.4): Promise<void> {
    return this.hold<BulgePinchFilter>('bulge', (f) => {
      f.radius = this.sq * radiusSq;
      return clock.anim(dur, (k, raw) => {
        const s = this.toScreen(p);
        f.center = { x: s.x / this.W, y: s.y / this.H };
        f.strength = this.m(strength) * Math.sin(Math.PI * raw);
      }, E.linear);
    });
  }

  twist(p: Pt, angle = 2, dur = 500, radiusSq = 3): Promise<void> {
    return this.hold<TwistFilter>('twist', (f) => {
      f.radius = this.sq * radiusSq;
      return clock.anim(dur, (k, raw) => {
        const s = this.toScreen(p);
        f.offset = { x: s.x, y: s.y };
        f.angle = this.m(angle) * Math.sin(Math.PI * raw);
      }, E.linear);
    });
  }

  godrays(p: Pt | null, dur = 1200, alpha = 0.6, angle = 30): Promise<void> {
    if (!this.on.lights) return Promise.resolve();
    return this.hold<GodrayFilter>('godray', (f) => {
      if (p) {
        const s = this.toScreen(p);
        f.parallel = false;
        f.center = { x: s.x, y: s.y - this.H * 0.6 };
      } else {
        f.parallel = true;
        f.angle = angle;
      }
      return clock.anim(dur, (k, raw) => {
        f.alpha = this.m(alpha) * Math.sin(Math.PI * raw);
      }, E.linear);
    });
  }

  bloom(scale = 1.2, dur = 600): Promise<void> {
    if (!this.on.lights) return Promise.resolve();
    return this.hold<AdvancedBloomFilter>('bloom', (f) =>
      clock.anim(dur, (k, raw) => {
        f.bloomScale = this.m(scale) * Math.sin(Math.PI * raw);
        f.brightness = 1 + 0.15 * Math.sin(Math.PI * raw);
      }, E.linear),
    );
  }

  pixelate(dur = 220, size = 14): Promise<void> {
    if (!this.on.glitch) return Promise.resolve();
    return this.hold<PixelateFilter>('pixelate', (f) =>
      clock.anim(dur, (k) => {
        const v = Math.max(1, Math.round(size * (1 - k)));
        f.size = [v, v];
      }, E.outQuad, { scaled: false }),
    );
  }

  /**
   * Anime impact frames: a few frames of hard black/white. The last one is
   * always the white one, so it runs into the light of the hit instead of
   * going black in between and flashing once more.
   */
  async impactFrames(frames = 3, tint = 0xffffff): Promise<void> {
    if (this.safe || !this.on.flashes) return;
    await this.hold('impact', async (f) => {
      const u = uniforms(f);
      u.uTint = new Float32Array([((tint >> 16) & 255) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255]);
      for (let i = 0; i < frames; i++) {
        u.uMix = 1;
        u.uInvert = (frames - 1 - i) % 2;
        u.uThreshold = rand(0.35, 0.55);
        await clock.wait(45, false);
      }
      u.uMix = 0;
    });
  }

  speedLines(p: Pt, dur = 600, color = 0xffffff, amount = 0.85): Promise<void> {
    const s = this.toScreen(p);
    return this.hold('speedLines', (f) => {
      const u = uniforms(f);
      u.uCenter = new Float32Array([s.x / this.W, s.y / this.H]);
      u.uAspect = this.W / this.H;
      u.uColor = new Float32Array([((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255]);
      u.uInner = 0.12;
      return clock.anim(dur, (k, raw) => {
        u.uAmount = this.m(amount) * Math.min(1, Math.sin(Math.PI * raw) * 1.6);
      }, E.linear);
    });
  }

  lens(amount = 0.06, dur = 500, p?: Pt): Promise<void> {
    const s = p ? this.toScreen(p) : { x: this.W / 2, y: this.H / 2 };
    return this.hold('lens', (f) => {
      const u = uniforms(f);
      u.uCenter = new Float32Array([s.x / this.W, s.y / this.H]);
      return clock.anim(dur, (k, raw) => {
        const v = Math.sin(Math.PI * raw);
        u.uAmount = this.m(amount) * v;
        u.uVignette = 0.6 * v * this.I;
      }, E.linear);
    });
  }

  /** Apply a color grade: fade in, hold, fade out. */
  async grade(name: GradeName, dur = 900, amount = 1, fadeIn = 140, fadeOut = 260): Promise<void> {
    if (!this.on.colorGrade) return;
    const strength = Math.min(1, amount * (0.55 + 0.45 * this.I));
    const hold = Math.max(0, dur - fadeIn - fadeOut);
    const run = (setter: (v: number) => void) =>
      clock
        .anim(fadeIn, (k) => setter(k * strength), E.outCubic)
        .then(() => clock.wait(hold))
        .then(() => clock.anim(fadeOut, (k) => setter((1 - k) * strength), E.inOutCubic));
    if (name in DUO) {
      const [c0, c1, c2, con] = DUO[name];
      return this.hold('duotone', (f) => {
        const u = uniforms(f);
        u.uC0 = new Float32Array(c0);
        u.uC1 = new Float32Array(c1);
        u.uC2 = new Float32Array(c2);
        u.uContrast = con;
        return run((v) => (u.uAmount = v));
      });
    }
    if (name === 'ink') {
      return this.hold('ink', (f) => {
        const u = uniforms(f);
        u.uLevels = 3;
        return run((v) => (u.uAmount = v));
      });
    }
    if (name === 'redkeep' || name === 'goldkeep' || name === 'tealkeep') {
      const hue = name === 'redkeep' ? 0.0 : name === 'goldkeep' ? 0.11 : 0.48;
      return this.hold('selective', (f) => {
        const u = uniforms(f);
        u.uHue = hue;
        u.uRange = name === 'redkeep' ? 0.07 : 0.09;
        return run((v) => (u.uAmount = v));
      });
    }
    if (name === 'tealorange' || name === 'cold' || name === 'warm' || name === 'blood' || name === 'toxic' || name === 'dream') {
      const tones: Record<string, [number[], number[], number, number]> = {
        tealorange: [[0.1, 0.45, 0.5], [1.0, 0.62, 0.3], 1.15, 1.1],
        cold: [[0.15, 0.3, 0.6], [0.75, 0.9, 1.0], 1.1, 0.7],
        warm: [[0.45, 0.25, 0.1], [1.0, 0.8, 0.55], 1.08, 1.05],
        blood: [[0.22, 0.0, 0.0], [1.0, 0.62, 0.52], 1.32, 0.62],
        toxic: [[0.05, 0.3, 0.1], [0.7, 1.0, 0.45], 1.2, 0.9],
        dream: [[0.35, 0.2, 0.55], [1.0, 0.8, 0.95], 0.95, 0.9],
      };
      const [sh, hi, con, sat] = tones[name];
      return this.hold('splitTone', (f) => {
        const u = uniforms(f);
        u.uShadow = new Float32Array(sh);
        u.uHighlight = new Float32Array(hi);
        u.uContrast = con;
        u.uSaturation = sat;
        return run((v) => (u.uAmount = v));
      });
    }
    return this.hold<ColorMatrixFilter>('grade', (f) => {
      f.reset();
      switch (name) {
        case 'mono':
          f.desaturate();
          break;
        case 'noir':
          f.desaturate();
          f.contrast(0.6, true);
          break;
        case 'sepia':
          f.sepia(false);
          break;
        case 'bleach':
          f.saturate(-0.6, false);
          f.contrast(0.4, true);
          break;
        case 'negative':
          f.negative(false);
          break;
        case 'vintage':
          f.vintage(false);
          break;
        case 'night':
          f.night(0.4, false);
          break;
        case 'technicolor':
          f.technicolor(false);
          break;
        case 'polaroid':
          f.polaroid(false);
          break;
        case 'kodachrome':
          f.kodachrome(false);
          break;
        case 'lsd':
          f.lsd(false);
          break;
        default:
          f.desaturate();
      }
      f.alpha = 0;
      return run((v) => (f.alpha = v));
    });
  }

  crt(dur = 800): Promise<void> {
    return this.hold('crt', () => clock.wait(dur));
  }

  oldFilm(dur = 1200): Promise<void> {
    return this.hold('oldFilm', () => clock.wait(dur));
  }

  halftone(dur = 500): Promise<void> {
    return this.hold('dot', () => clock.wait(dur));
  }

  sketch(dur = 500): Promise<void> {
    return this.hold('crossHatch', () => clock.wait(dur));
  }

  // ------------------------------------------------------------------
  // World effects
  // ------------------------------------------------------------------

  burst(
    p: Pt,
    kind: 'sparks' | 'embers' | 'dust' | 'stars' | 'smoke' | 'glow' | 'debris' | 'confetti' | 'rays' | 'ring' | 'magic' | 'electric',
    colors: readonly number[] = [0xffffff],
    power = 1,
  ): void {
    if (kind === 'dust' || kind === 'debris') this.onImpulse?.(p, 0.3 + power * 0.3, 0.32 + Math.min(0.2, power * 0.1));
    if (!this.on.particles) return;
    if (kind === 'sparks' || kind === 'embers' || kind === 'glow' || kind === 'rays' || kind === 'electric') this.onHeat?.(p, power, 0.5 + Math.min(0.4, power * 0.2));
    const P = this.wp;
    const pw = power * (0.4 + 0.6 * this.I);
    const cols = [...colors];
    switch (kind) {
      case 'sparks':
        P.emit({ shape: 'spark', x: p.x, y: p.y, count: 34 * pw, speed: [260, 900], life: [260, 620], size: [0.35, 0.8], endSize: 0.3, colors: cols, drag: 3.2, align: true, stretch: 1.5, gravity: 500 });
        break;
      case 'embers':
        P.emit({ shape: 'ember', x: p.x, y: p.y, count: 26 * pw, spread: 22, speed: [20, 90], angle: -Math.PI / 2, cone: 1.2, life: [900, 1800], size: [0.12, 0.3], endSize: 0.4, colors: cols, drag: 0.6, gravity: -60, wobble: 40, fadeIn: 0.15 });
        break;
      case 'dust':
        P.emit({ shape: 'smoke', x: p.x, y: p.y + this.sq * 0.25, count: 14 * pw, spread: 12, speed: [60, 220], angle: 0, cone: Math.PI * 2, life: [380, 760], size: [0.5, 0.9], endSize: 1.8, colors: cols.length ? cols : [0xd8c7a8], drag: 4, alpha: 0.55, additive: false });
        break;
      case 'stars':
        P.emit({ shape: 'star', x: p.x, y: p.y, count: 18 * pw, spread: 10, speed: [120, 520], life: [500, 1100], size: [0.25, 0.6], endSize: 0, colors: cols, drag: 2.5, spin: 6 });
        break;
      case 'smoke':
        P.emit({ shape: 'smoke', x: p.x, y: p.y, count: 18 * pw, spread: 20, speed: [20, 120], angle: -Math.PI / 2, cone: 1.6, life: [800, 1600], size: [0.7, 1.2], endSize: 2.6, colors: cols.length ? cols : [0x3a3633], drag: 1.4, alpha: 0.5, additive: false, fadeIn: 0.1 });
        break;
      case 'glow':
        P.emit({ shape: 'glow', x: p.x, y: p.y, count: 6 * pw, spread: 6, speed: [0, 40], life: [300, 600], size: [1.6, 2.6], endSize: 1.6, colors: cols, drag: 3, alpha: 0.8 });
        break;
      case 'debris':
        P.emit({ shape: 'shard', x: p.x, y: p.y, count: 22 * pw, spread: 10, speed: [200, 700], life: [500, 1000], size: [0.12, 0.32], endSize: 0.6, colors: cols, drag: 1.2, gravity: 1600, spin: 14, additive: false });
        break;
      case 'confetti':
        P.emit({ shape: 'square', x: p.x, y: p.y, count: 60 * pw, spread: 30, speed: [300, 900], angle: -Math.PI / 2, cone: 2.2, life: [1400, 2600], size: [0.14, 0.26], endSize: 1, colors: cols, drag: 1.6, gravity: 500, spin: 12, additive: false, wobble: 80 });
        break;
      case 'rays':
        P.emit({ shape: 'streak', x: p.x, y: p.y, count: 20 * pw, speed: [500, 1400], life: [220, 420], size: [0.6, 1.4], endSize: 0.2, colors: cols, drag: 2.2, align: true, stretch: 2.5 });
        break;
      case 'ring':
        P.emit({ shape: 'ring', x: p.x, y: p.y, count: 1, speed: [0, 0], life: [420, 420], size: [0.4, 0.4], endSize: 9, colors: cols, alpha: 0.9 });
        break;
      case 'magic':
        P.emit({ shape: 'dot', x: p.x, y: p.y, count: 40 * pw, spread: 30, speed: [30, 260], life: [600, 1400], size: [0.08, 0.22], endSize: 0, colors: cols, drag: 1.2, gravity: -120, wobble: 120, fadeIn: 0.1 });
        P.emit({ shape: 'star', x: p.x, y: p.y, count: 8 * pw, spread: 20, speed: [40, 200], life: [600, 1200], size: [0.2, 0.45], endSize: 0, colors: cols, drag: 2, spin: 5 });
        break;
      case 'electric':
        P.emit({ shape: 'spark', x: p.x, y: p.y, count: 26 * pw, speed: [400, 1200], life: [120, 280], size: [0.3, 0.7], endSize: 0.2, colors: cols, drag: 6, align: true, stretch: 3 });
        break;
    }
  }

  /** Expanding ring in world space. */
  ring(p: Pt, color = 0xffffff, maxSq = 3, dur = 500, width = 0.12): Promise<void> {
    this.onImpulse?.(p, Math.min(1.6, 0.4 + maxSq * 0.25), Math.min(0.9, 0.3 + maxSq * 0.12));
    const g = new Graphics();
    g.blendMode = 'add';
    this.worldTop.addChild(g);
    return clock.anim(dur, (k) => {
      g.clear();
      const r = this.sq * (0.3 + maxSq * k);
      g.circle(p.x, p.y, r).stroke({ color, alpha: (1 - k) * 0.9, width: this.sq * width * (1 - k * 0.6) });
    }, E.outCubic).then(() => g.destroy());
  }

  squareFlash(sq: string, color = 0xffffff, dur = 320, alpha = 0.7): Promise<void> {
    const p = this.center(sq);
    const g = new Graphics();
    this.worldUnder.addChild(g);
    const s = this.sq;
    return clock.anim(dur, (k) => {
      g.clear();
      g.rect(p.x - s / 2, p.y - s / 2, s, s).fill({ color, alpha: alpha * (1 - k) });
    }, E.outQuad).then(() => g.destroy());
  }

  /** Persistent square tint (returns a remover). */
  markSquare(sq: string, color: number, alpha = 0.45): () => Promise<void> {
    const p = this.center(sq);
    const g = new Graphics();
    this.worldUnder.addChild(g);
    const s = this.sq;
    let t = 0;
    const tick = this.stage.onTick((dt) => {
      t += dt;
      g.clear();
      g.rect(p.x - s / 2, p.y - s / 2, s, s).fill({ color, alpha: alpha * (0.75 + 0.25 * Math.sin(t / 120)) });
    });
    const remove = () => {
      tick();
      return clock.tween(g, { alpha: 0 }, 220).then(() => g.destroy());
    };
    this.cleanups.add(() => {
      tick();
      if (!g.destroyed) g.destroy();
    });
    return remove;
  }

  /** Specular light sweep across the board surface. */
  async sweep(color = 0xffffff, dur = 650, alpha = 0.5): Promise<void> {
    if (!this.on.lights) return;
    const L = this.stage.layout;
    const mask = new Graphics().rect(L.boardX, L.boardY, L.boardSize, L.boardSize).fill(0xffffff);
    const s = new Sprite(laserTexture());
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.tint = color;
    s.rotation = Math.PI / 2 + 0.5;
    s.width = L.boardSize * 2;
    s.height = L.sq * 2.2;
    s.mask = mask;
    this.worldTop.addChild(mask, s);
    await clock.anim(dur, (k) => {
      s.position.set(L.boardX - L.boardSize * 0.5 + k * L.boardSize * 2, L.boardY + L.boardSize / 2);
      s.alpha = this.m(alpha, 0.4) * Math.sin(Math.PI * k);
    }, E.inOutSine);
    s.destroy();
    mask.destroy();
  }

  /** Vertical light pillar dropping onto a point. */
  async pillar(p: Pt, color = 0xfff2c8, dur = 900, widthSq = 1.2): Promise<void> {
    if (!this.on.lights) return;
    this.onHeat?.(p, 1.1, widthSq * 0.7);
    const s = new Sprite(beamTexture());
    s.anchor.set(0.5, 1);
    s.blendMode = 'add';
    s.tint = color;
    s.position.set(p.x, p.y + this.sq * 0.4);
    s.height = this.H * 1.6;
    s.width = 0;
    this.worldTop.addChild(s);
    const w = this.sq * widthSq;
    await clock.anim(dur, (k, raw) => {
      const env = raw < 0.15 ? E.outExpo(raw / 0.15) : 1 - E.inCubic((raw - 0.15) / 0.85);
      s.width = w * (0.4 + 0.6 * env) * (1 + Math.sin(raw * 40) * 0.04);
      s.alpha = env * this.m(1, 0.5);
    }, E.linear);
    s.destroy();
  }

  /** Laser beam from a to b (world). Draws in, holds, fades. */
  async beam(a: Pt, b: Pt, color = 0xff3b2f, dur = 700, thickSq = 0.22): Promise<void> {
    this.onHeat?.(a, 0.6 + thickSq * 2, 0.2 + thickSq, b);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const outer = new Sprite(laserTexture());
    const core = new Sprite(laserTexture());
    for (const s of [outer, core]) {
      s.anchor.set(0, 0.5);
      s.position.set(a.x, a.y);
      s.rotation = ang;
      s.blendMode = 'add';
      this.worldTop.addChild(s);
    }
    outer.tint = color;
    core.tint = 0xffffff;
    const th = this.sq * thickSq;
    await clock.anim(dur, (k, raw) => {
      const draw = E.outExpo(Math.min(1, raw / 0.25));
      const fade = raw > 0.7 ? 1 - (raw - 0.7) / 0.3 : 1;
      outer.width = core.width = len * draw;
      outer.height = th * (1 + Math.sin(raw * 50) * 0.08) * 2.2;
      core.height = th * 0.5;
      outer.alpha = fade * 0.9;
      core.alpha = fade;
    }, E.linear);
    outer.destroy();
    core.destroy();
  }

  /** Chess arrow (lichess style), world space. */
  async arrow(a: Pt, b: Pt, color = 0x15781b, dur = 900, alpha = 0.85): Promise<void> {
    const g = new Graphics();
    this.worldTop.addChild(g);
    const s = this.sq;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const head = s * 0.42;
    const w = s * 0.16;
    await clock.anim(dur, (k, raw) => {
      const draw = E.outCubic(Math.min(1, raw / 0.3));
      const fade = raw > 0.75 ? 1 - (raw - 0.75) / 0.25 : 1;
      const L = Math.max(0.001, len * draw - head * 0.6);
      g.clear();
      g.position.set(a.x, a.y);
      g.rotation = ang;
      g.rect(0, -w / 2, L, w).fill({ color, alpha: alpha * fade });
      g.poly([L, -head * 0.62, L + head, 0, L, head * 0.62]).fill({ color, alpha: alpha * fade });
    }, E.linear);
    g.destroy();
  }

  /** Wobbly marker stroke along points, drawn on over time (coach's pen). */
  private async marker(pts: Pt[], color: number, dur: number, head: boolean): Promise<void> {
    const g = new Graphics();
    this.worldTop.addChild(g);
    const untrack = this.track(() => !g.destroyed && g.destroy());
    const s = this.sq;
    // Resample with a little wobble that stays fixed for the stroke.
    const path: Pt[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const n = Math.max(4, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (s * 0.18)));
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      const nl = Math.hypot(nx, ny) || 1;
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const w = (Math.random() - 0.5) * s * 0.05;
        path.push({ x: a.x + (b.x - a.x) * t + (nx / nl) * w, y: a.y + (b.y - a.y) * t + (ny / nl) * w });
      }
    }
    path.push(pts[pts.length - 1]);
    const lens = [0];
    for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
    const total = lens[lens.length - 1];
    this.sfx('swoosh', { gain: 0.25, rate: 1.6 });
    await clock.anim(dur, (k, raw) => {
      if (g.destroyed) return;
      const drawK = E.outCubic(Math.min(1, raw / 0.35));
      const fade = raw > 0.8 ? 1 - (raw - 0.8) / 0.2 : 1;
      const upto = total * drawK;
      g.clear();
      g.moveTo(path[0].x, path[0].y);
      let last = path[0];
      let prev = path[0];
      for (let i = 1; i < path.length; i++) {
        if (lens[i] > upto) {
          const t = (upto - lens[i - 1]) / Math.max(0.001, lens[i] - lens[i - 1]);
          last = { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t };
          prev = path[i - 1];
          g.lineTo(last.x, last.y);
          break;
        }
        prev = path[i - 1];
        last = path[i];
        g.lineTo(last.x, last.y);
      }
      g.stroke({ color, width: s * 0.16, alpha: 0.85 * fade, cap: 'round', join: 'round' });
      if (head && drawK > 0.97) {
        const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
        const h = s * 0.42;
        g.poly([
          last.x + Math.cos(ang) * h * 0.35, last.y + Math.sin(ang) * h * 0.35,
          last.x - Math.cos(ang - 0.55) * h, last.y - Math.sin(ang - 0.55) * h,
          last.x - Math.cos(ang + 0.55) * h, last.y - Math.sin(ang + 0.55) * h,
        ]).fill({ color, alpha: 0.85 * fade });
      }
    }, E.linear);
    untrack();
    if (!g.destroyed) g.destroy();
  }

  /** Hand-drawn arrow between squares (L-shaped for a knight). */
  markerArrow(fromSq: string, toSq: string, color = 0xf03a3a, dur = 1200, knight = false): Promise<void> {
    const a = this.center(fromSq);
    const b = this.center(toSq);
    let pts: Pt[] = [a, b];
    if (knight) {
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      pts = dx > dy ? [a, { x: b.x, y: a.y }, b] : [a, { x: a.x, y: b.y }, b];
    }
    return this.marker(pts, color, dur, true);
  }

  /** Hand-drawn circle around a square, overshooting the close. */
  markerCircle(sq: string, color = 0xf03a3a, dur = 1200): Promise<void> {
    const c = this.center(sq);
    const r = this.sq * 0.56;
    const pts: Pt[] = [];
    const start = rand(0, Math.PI * 2);
    for (let i = 0; i <= 28; i++) {
      const a = start + (i / 28) * Math.PI * 2 * 1.06;
      const rr = r * (1 + Math.sin(i * 0.9) * 0.04);
      pts.push({ x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr * 0.92 });
    }
    return this.marker(pts, color, dur, false);
  }

  /** Jagged lightning bolt between two points. */
  async lightning(a: Pt, b: Pt, color = 0x9fe6ff, dur = 260): Promise<void> {
    this.onHeat?.(b, 1.3, 0.7);
    if (!this.on.lights) return;
    const S = this.sq;
    const g = new Graphics();
    g.blendMode = 'add';
    this.worldTop.addChild(g);
    const long = Math.max(dur, 260) + 160;
    // The stroke, a second one down almost the same way, and what is left of it in the air.
    const strokes = this.safe ? [0] : [0, 95];
    const main = boltPath(a, b, 0.13);
    const draw = (again: boolean) => {
      g.clear();
      const path = again ? main.map((p, i) => (i && i < main.length - 1 ? { x: p.x + rand(-0.05, 0.05) * S, y: p.y + rand(-0.05, 0.05) * S } : p)) : main;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const way = Math.atan2(b.y - a.y, b.x - a.x);
      const twigs = Array.from({ length: 3 + Math.round(len / S / 2) }, () => {
        const at = path[Math.floor(rand(0.12, 0.86) * path.length)];
        const w = way + rand(0.35, 1) * (Math.random() < 0.5 ? -1 : 1), l = Math.min(len * 0.4, S * rand(0.5, 1.5));
        return boltPath(at, { x: at.x + Math.cos(w) * l, y: at.y + Math.sin(w) * l }, 0.2, 3);
      });
      // Light around it in thin shells, then the white core.
      for (const [w, alpha, white] of BOLT_SHELLS) {
        g.poly(path.flatMap((p) => [p.x, p.y]), false).stroke({ color: white ? 0xffffff : color, width: S * w, alpha, join: 'round', cap: 'round' });
        for (const t of twigs) g.poly(t.flatMap((p) => [p.x, p.y]), false).stroke({ color: white ? 0xffffff : color, width: S * w * 0.45, alpha: alpha * 0.8, join: 'round', cap: 'round' });
      }
    };
    let n = 0;
    await clock.anim(long, (_, raw) => {
      if (g.destroyed) return;
      const ms = raw * long;
      if (n < strokes.length && ms >= strokes[n]) draw(n++ > 0);
      const since = ms - strokes[Math.max(0, n - 1)];
      g.alpha = Math.min(1, 1.15 * Math.exp(-since / (n === strokes.length ? 110 : 45))) * (1 - raw * raw);
    }, E.linear);
    if (!g.destroyed) g.destroy();
  }

  /** Ghost copies trailing a piece while it moves. Returns a stop function. */
  trail(view: PieceView, color = 0xffffff, every = 24, life = 260, alpha = 0.45): () => void {
    let stopped = false;
    const tex = view.sprite.texture;
    const spawn = () => {
      if (stopped || view.destroyed) return;
      const g = new Sprite(tex);
      g.anchor.set(0.5);
      g.position.set(view.x, view.y + view.sprite.y);
      g.scale.copyFrom(view.sprite.scale);
      g.tint = color;
      g.alpha = alpha;
      g.blendMode = 'add';
      this.stage.pieceLayer.addChild(g);
      g.zIndex = 40;
      void clock.anim(life, (k) => {
        g.alpha = alpha * (1 - k);
      }, E.linear).then(() => g.destroy());
    };
    let acc = 0;
    const off = this.stage.onTick(() => {
      acc += clock.lastScaledDt;
      while (acc >= every) {
        acc -= every;
        spawn();
      }
    });
    const stop = () => {
      stopped = true;
      off();
    };
    this.cleanups.add(stop);
    return stop;
  }

  /** Colored glow around a piece. Returns remover. */
  aura(view: PieceView, color = 0x1fc7b6, strength = 3, embers = true): () => void {
    if (view.destroyed) return () => {};
    // The square under the piece becomes the light source; the outline glow only supports it.
    const lampOff = this.squareLight(view, color, { intensity: Math.min(1.2, 0.55 + strength * 0.18) });
    strength *= 0.55;
    let glow = this.pieceGlows.get(view);
    if (!glow) {
      glow = new GlowFilter({ distance: 10, outerStrength: 0, innerStrength: 0, color, quality: 0.25 });
      this.pieceGlows.set(view, glow);
      view.sprite.filters = [...((view.sprite.filters as Filter[] | null) ?? []), glow];
    }
    glow.color = color;
    const g = glow;
    void clock.tween(g, { outerStrength: this.m(strength, 0.4) }, 220);
    let t = 0;
    let acc = 0;
    const off = this.stage.onTick((dt) => {
      if (view.destroyed) return;
      t += dt;
      g.outerStrength = this.m(strength, 0.4) * (0.75 + 0.25 * Math.sin(t / 140));
      if (embers && this.on.particles) {
        acc += dt;
        if (acc > 90) {
          acc = 0;
          this.wp.emit({ shape: 'ember', x: view.x, y: view.y, count: 2, spread: this.sq / (this.wp.unit * 3), speed: [20, 70], angle: -Math.PI / 2, cone: 0.8, life: [600, 1100], size: [0.08, 0.2], colors: [color, 0xffffff], gravity: -80, wobble: 30, fadeIn: 0.2 });
        }
      }
    });
    const remove = () => {
      off();
      lampOff();
      this.cleanups.delete(remove);
      if (view.destroyed) return;
      void clock.tween(g, { outerStrength: 0 }, 260).then(() => {
        if (!view.destroyed && this.pieceGlows.get(view) === g) {
          const rest = ((view.sprite.filters as Filter[] | null) ?? []).filter((f) => f !== g);
          view.sprite.filters = rest.length ? rest : null;
          this.pieceGlows.delete(view);
        }
      });
    };
    this.cleanups.add(remove);
    return remove;
  }

  /**
   * The square under a piece becomes a lamp (the look of the reference edits):
   * an emitter plate, colored spill over about 1.5 squares of board, a faint
   * column of light with dust, and the light rising onto the piece's body
   * from its base (pieceLightFilter). Returns a stopper that fades it out.
   */
  squareLight(view: PieceView, color: number, opts: { intensity?: number; holdMs?: number; column?: boolean } = {}): () => void {
    if (view.destroyed || !this.on.lights) return () => {};
    const S = this.sq;
    const peak = opts.intensity ?? 1;
    this.onHeat?.({ x: view.x, y: view.y }, 0.8 * peak, 0.8);
    const white = (c: number, k: number) => {
      const r = (c >> 16) & 255;
      const g = (c >> 8) & 255;
      const b = c & 255;
      return (Math.round(r + (255 - r) * k) << 16) | (Math.round(g + (255 - g) * k) << 8) | Math.round(b + (255 - b) * k);
    };
    const plate = new Graphics().roundRect(-S * 0.49, -S * 0.49, S * 0.98, S * 0.98, S * 0.06).fill(white(color, 0.45));
    plate.blendMode = 'add';
    const spill = new Sprite(radialTexture(128, 0, 1.6));
    spill.anchor.set(0.5);
    spill.tint = color;
    spill.blendMode = 'add';
    spill.width = spill.height = S * 3.2;
    const column = new Sprite(beamTexture());
    column.anchor.set(0.5, 1);
    column.tint = color;
    column.blendMode = 'add';
    column.width = S * 0.9;
    column.height = S * 2.2;
    column.visible = opts.column !== false;
    this.worldUnder.addChild(spill, plate);
    this.worldTop.addChild(column);
    const light = pieceLightFilter();
    const u = uniforms(light);
    u.uColor = new Float32Array([((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255]);
    u.uSpec = 0.6;
    view.sprite.filters = [light, ...((view.sprite.filters as Filter[] | null) ?? [])];
    let level = 0;
    let target = peak;
    let t = 0;
    let dustAcc = 0;
    let dead = false;
    const place = () => {
      plate.position.set(view.x, view.y);
      spill.position.set(view.x, view.y);
      column.position.set(view.x, view.y + S * 0.45);
    };
    const finish = () => {
      if (dead) return;
      dead = true;
      off();
      for (const d of [plate, spill, column]) if (!d.destroyed) d.destroy();
      if (!view.destroyed) {
        const rest = ((view.sprite.filters as Filter[] | null) ?? []).filter((f) => f !== light);
        view.sprite.filters = rest.length ? rest : null;
      }
      this.cleanups.delete(finish);
    };
    const off = this.stage.onTick((dt) => {
      if (dead) return;
      if (view.destroyed) return finish();
      t += dt;
      // On in ~90 ms with a small overshoot, off over ~350 ms, a slow breath in between.
      if (target > 0) level = Math.min(target * 1.25, level + (dt / 90) * peak * 1.25);
      else level = Math.max(0, level - (dt / 350) * peak);
      if (target > 0 && t > 110) level += (target - level) * Math.min(1, dt / 120);
      const breath = target > 0 ? 0.92 + 0.08 * Math.sin(t / 200) : 1;
      const k = level * breath;
      place();
      plate.alpha = 0.55 * k;
      spill.alpha = 0.7 * k;
      column.alpha = 0.16 * k;
      // The lamp sits at the piece's base, a little in front of the board.
      const tex = view.sprite.texture;
      const base = view.sprite.toGlobal({ x: 0, y: (0.5 - view.sprite.anchor.y + 0.5) * tex.height * 0.9 });
      const top = view.sprite.toGlobal({ x: 0, y: -view.sprite.anchor.y * tex.height });
      const px = Math.hypot(base.x - top.x, base.y - top.y);
      u.uLight = new Float32Array([base.x, base.y]);
      u.uTwo = 0;
      u.uRadius = Math.max(6, px * 0.55);
      u.uHeight = Math.max(4, px * 0.18);
      u.uBevel = Math.max(1.5, px * 0.03);
      u.uIntensity = Math.min(1.2, k * 0.95);
      if (this.on.particles && k > 0.3) {
        dustAcc += dt;
        if (dustAcc > 120) {
          dustAcc = 0;
          this.wp.emit({ shape: 'dot', x: view.x, y: view.y + S * 0.3, count: 1, spread: S * 0.35 / Math.max(0.01, this.wp.unit * 3), speed: [15, 40], angle: -Math.PI / 2, cone: 0.4, life: [700, 1300], size: [0.04, 0.1], endSize: 0, colors: [color, 0xffffff], alpha: 0.8, fadeIn: 0.2, wobble: 10 });
        }
      }
      if (target === 0 && level <= 0.001) finish();
    });
    this.cleanups.add(finish);
    const stop = () => {
      target = 0;
    };
    if (opts.holdMs !== undefined) setTimeout(stop, opts.holdMs);
    return stop;
  }

  /**
   * The piece's eyes ignite on the board: glints in its eye sockets and the
   * same colored light falling on its body. Returns a stopper (fades out).
   */
  /** Finishers of the eye lights still on. */
  private eyeRigs = new Set<() => void>();

  /** Switches every eye light off at once (a set piece must not inherit a reveal's tint). */
  endEyeGlows(): void {
    for (const f of [...this.eyeRigs]) f();
  }

  eyeGlow(view: PieceView, color: number, opts: { intensity?: number; rampMs?: number; holdMs?: number } = {}): () => void {
    if (view.destroyed || !this.on.lights) return () => {};
    const rig = new EyeRig(this.worldTop, view.sprite, this.board.textures?.set ?? 'cburnett', view.type, color, this.sq * 0.085, { first: true, radius: 1.15 });
    const peak = opts.intensity ?? 1;
    const ramp = opts.rampMs ?? 140;
    let level = 0;
    let target = peak;
    let t = 0;
    let dead = false;
    const off = this.stage.onTick((dt) => {
      if (view.destroyed || dead) return;
      t += dt;
      const step = dt / Math.max(16, target > level ? ramp : 320);
      level = target > level ? Math.min(target, level + step * peak) : Math.max(target, level - step * peak);
      rig.update(level, t / 1000);
      if (target === 0 && level <= 0.001) finish();
    });
    const finish = () => {
      if (dead) return;
      dead = true;
      off();
      rig.destroy();
      this.cleanups.delete(finish);
      this.eyeRigs.delete(finish);
    };
    this.cleanups.add(finish);
    this.eyeRigs.add(finish);
    const stop = () => {
      target = 0;
    };
    if (opts.holdMs !== undefined) setTimeout(stop, opts.holdMs);
    return stop;
  }

  /**
   * A captured piece breaks for real: its solid falls apart over the board. The
   * view is used up. False where there is no 3D stage (nothing happened then).
   */
  private crumble(view: PieceView, o: Crumble): boolean {
    const painter = this.studio.painter;
    if (!this.on.particles || !painter?.prepared || view.destroyed) return false;
    const model = this.studio.solid(view.color, view.type);
    if (!model) return false;
    const q = this.quality;
    let f: Fragments;
    try {
      const cut = o.cut === undefined ? null : model.cleft(o.cut);
      f = new Fragments(painter, model, cut ?? model.shattered(crumbsOf(view.type, q)), view.baseSize, { span: o.span ?? 2.7, density: this.stage.app.renderer.resolution * 1.3, maxPx: q === 0 ? 448 : q === 1 ? 768 : 1152, soft: q === 0 ? 1 : q === 1 ? 4 : 7 });
      if (cut) {
        // Two halves: they slide along the cut, fall apart and lie down.
        const [x, y] = cut.along;
        f.debris.scatter((c) => {
          const side = c.x * -y + c.y * x > ((model.box.left + model.box.right) * -y + (model.box.top + model.box.foot) * x) / 2 ? 1 : -1;
          const v = o.power * rand(0.85, 1.15);
          return { v: [(-y * 0.8 + x * 0.65) * side * v + o.dir.x * v * 0.5, (x * 0.8 + y * 0.65) * side * v - o.dir.y * v * 0.5, v * 1.3], axis: [x, y, 0.15 * side], w: -side * rand(4.5, 6.5) };
        });
      } else f.debris.burst([-o.dir.x * 0.34, o.dir.y * 0.34, o.from ?? -0.22], o.power, { up: o.up ?? 1, spin: o.spin ?? 9, along: [o.dir.x * 0.7, -o.dir.y * 0.7, 0] });
      f.debris.gravity = o.gravity ?? 9;
      f.debris.drag = o.drag ?? 0.9;
    } catch (err) {
      console.debug('[fx] crumble', err);
      return false;
    }
    f.position.set(view.x, view.y + view.sprite.y);
    // Over the other pieces, under the one that did it.
    f.zIndex = 45;
    this.stage.pieceLayer.addChild(f);
    view.destroy({ children: true });
    const end = () => {
      this.cleanups.delete(end);
      f.destroy();
    };
    this.cleanups.add(end);
    const life = o.life ?? 1250;
    let last = 0;
    void clock.anim(life, (_, raw) => {
      if (f.destroyed) return;
      const t = (raw * life) / 1000;
      const dt = Math.min(0.05, Math.max(0, t - last));
      last = t;
      const hot = Math.exp(-t * 4.5);
      f.step(dt, { flat: Math.max(0, 1 - t * 16), light: 1 + 0.5 * hot, core: o.core ?? 0x8d8478, coreLight: (o.coreLight ?? 0.5) * (0.25 + 0.75 * hot), heat: o.core ?? 0xffffff, heatK: (o.heat ?? 0) * Math.exp(-t * 11) });
      f.alpha = 1 - Math.pow(Math.max(0, (raw - 0.62) / 0.38), 1.6);
    }, E.linear).then(end);
    return true;
  }

  /** Shatter a captured piece into fragments. `hot`: it bursts from inside. */
  shatter(view: PieceView, power = 1, dir: Pt = { x: 0, y: 0 }, hot?: number): void {
    if (view.destroyed) return;
    const l = Math.hypot(dir.x, dir.y) || 1;
    if (this.crumble(view, { power: this.m(1.7 + power * 1.3, 0.6), up: hot === undefined ? 1.15 : 1.5, dir: { x: dir.x / l, y: dir.y / l }, core: hot, coreLight: hot === undefined ? undefined : 3.4, heat: hot === undefined ? 0 : 0.9 })) return;
    const size = view.baseSize * (view.sprite.scale.x / (view.baseSize / view.sprite.texture.width));
    if (this.on.particles) {
      this.shards.shatter(view.sprite.texture, view.x, view.y + view.sprite.y, size, {
        grid: this.quality === 0 ? 3 : this.quality === 1 ? 4 : 5,
        power: this.m(power, 0.5),
        dirX: dir.x,
        dirY: dir.y,
      });
    }
    view.destroy({ children: true });
  }

  /** Thanos-snap style dissolve into colored dust. */
  async disintegrate(view: PieceView, drift: Pt = { x: 1, y: -0.6 }, dur = 900): Promise<void> {
    if (view.destroyed) return;
    const cv = this.board.canvasFor(view.color, view.type);
    if (cv && this.on.particles) {
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      const data = ctx?.getImageData(0, 0, cv.width, cv.height).data;
      if (data) {
        const step = Math.max(2, Math.floor(cv.width / (this.quality === 0 ? 18 : this.quality === 1 ? 26 : 34)));
        const scale = view.baseSize / cv.width;
        for (let y = 0; y < cv.height; y += step) {
          for (let x = 0; x < cv.width; x += step) {
            const i = (y * cv.width + x) * 4;
            if (data[i + 3] < 140) continue;
            const col = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
            const wx = view.x + (x - cv.width / 2) * scale;
            const wy = view.y + (y - cv.height / 2) * scale;
            const delay = (x / cv.width) * 0.6;
            this.wp.emit({
              shape: 'square',
              x: wx,
              y: wy,
              count: 1,
              speed: [40 + delay * 200, 160 + delay * 380],
              angle: Math.atan2(drift.y, drift.x),
              cone: 1.1,
              life: [500 + delay * 500, 900 + delay * 700],
              size: [0.07, 0.11],
              endSize: 0.2,
              colors: [col],
              drag: 0.8,
              gravity: -40,
              wobble: 60,
              additive: false,
            });
          }
        }
      }
    }
    if (await this.consume(view, 0xa8dcff, Math.min(dur, 620))) return;
    await clock.anim(Math.min(dur, 420), (k) => {
      if (!view.destroyed) view.alpha = 1 - k;
    }, E.inQuad);
    if (!view.destroyed) view.destroy({ children: true });
  }

  /** Cuts a captured piece in two along a line (radians, as on the screen). */
  slice(view: PieceView, angle: number, dir: Pt = { x: 0, y: 0 }): void {
    if (view.destroyed) return;
    const l = Math.hypot(dir.x, dir.y) || 1;
    if (this.crumble(view, { cut: -angle, power: this.m(1.75, 0.6), dir: { x: dir.x / l, y: dir.y / l }, gravity: 7, core: 0xffffff, coreLight: 2.2, life: 1350 })) return;
    if (this.on.particles) this.shards.shatter(view.sprite.texture, view.x, view.y, view.baseSize, { grid: 2, power: 0.6, dirX: Math.sin(angle), dirY: -Math.cos(angle), life: 700 });
    view.destroy({ children: true });
  }

  /** Knock a captured piece off the board, spinning out of frame. */
  async knockOut(view: PieceView, dir: Pt, dur = 700): Promise<void> {
    if (view.destroyed) return;
    if (this.studio.painter?.handy && this.studio.ready) {
      // A solid thing, hit hard: it tumbles over the other pieces and off the board.
      const { piece, done } = this.solid(view);
      const l = Math.hypot(dir.x, dir.y) || 1;
      const dx = dir.x / l, dy = dir.y / l;
      const S = view.baseSize;
      const x0 = view.x, y0 = view.y;
      const axis = norm([-dy + rand(-0.3, 0.3), -dx + rand(-0.3, 0.3), rand(-0.35, 0.35)]);
      const spin = rand(9, 13);
      const long = Math.max(dur, 820);
      await clock.anim(long, (_, raw) => {
        if (piece.destroyed) return;
        const t = (raw * long) / 1000;
        // Up toward the viewer and down again beside the board.
        const h = 5.4 * t - 6.2 * t * t;
        const at = { x: x0 + dx * S * 8.5 * t, y: y0 + dy * S * 8.5 * t };
        const pose: SolidPose = { x: at.x, y: at.y - Math.max(-0.4, h) * S * 0.3, scale: Math.max(0.35, 1 + 0.5 * h), ry: 0, rx: 0, rz: 0, turn: axisAngle(axis, spin * t) };
        piece.pose(pose, 1);
        piece.cast(pose, at.x, at.y, Math.max(0, h), 0.55);
        piece.alpha = piece.shadow.alpha = 1 - Math.max(0, raw - 0.72) / 0.28;
      }, E.linear);
      done();
      if (!view.destroyed) view.destroy({ children: true });
      return;
    }
    view.zIndex = 60;
    const vx = dir.x * this.sq * 14;
    const vy = dir.y * this.sq * 14 - this.sq * 6;
    const x0 = view.x;
    const y0 = view.y;
    const spin = (Math.random() < 0.5 ? -1 : 1) * rand(8, 16);
    await clock.anim(dur, (k, raw) => {
      if (view.destroyed) return;
      const t = raw * (dur / 1000);
      view.position.set(x0 + vx * t, y0 + vy * t + 0.5 * this.sq * 40 * t * t);
      view.rotation = spin * t;
      view.alpha = 1 - Math.max(0, raw - 0.6) / 0.4;
    }, E.linear);
    if (!view.destroyed) view.destroy({ children: true });
  }

  /** Crush: squash flat and vanish. */
  async crush(view: PieceView, dur = 260): Promise<void> {
    if (view.destroyed) return;
    // Pressed into the board from above: it goes to pieces that slide out on all sides.
    if (this.crumble(view, { power: this.m(3.1, 0.6), up: 0.55, from: 0.03, dir: { x: 0, y: 0 }, drag: 2.4, spin: 6, gravity: 9, life: 1200 })) return;
    const sx = view.sprite.scale.x;
    const sy = view.sprite.scale.y;
    await clock.anim(dur, (k) => {
      if (view.destroyed) return;
      view.sprite.scale.set(sx * (1 + k * 0.6), sy * (1 - k * 0.95));
      view.sprite.y = view.baseSize * 0.35 * k;
      view.alpha = 1 - k * k;
    }, E.inQuad);
    if (!view.destroyed) view.destroy({ children: true });
  }

  /** Burn: tint to ember, rise, fade. */
  async burn(view: PieceView, dur = 700): Promise<void> {
    if (view.destroyed) return;
    this.burst({ x: view.x, y: view.y }, 'embers', [0xff7a2a, 0xffc04d, 0xff3b2f], 1.4);
    this.burst({ x: view.x, y: view.y }, 'smoke', [], 0.8);
    if (await this.consume(view, 0xff6a1e, dur + 150)) return;
    await clock.anim(dur, (k) => {
      if (view.destroyed) return;
      const r = 255;
      const g = Math.round(255 - 180 * k);
      const b = Math.round(255 - 240 * k);
      view.sprite.tint = (r << 16) | (g << 8) | b;
      view.alpha = 1 - k;
      view.sprite.y = -view.baseSize * 0.2 * k;
    }, E.inQuad);
    if (!view.destroyed) view.destroy({ children: true });
  }

  /** Fire eats a piece from its edges in, with a glowing brink. False where there is no 3D stage. */
  private async consume(view: PieceView, color: number, dur: number): Promise<boolean> {
    if (!this.studio.painter?.handy || !this.studio.ready || view.destroyed) return false;
    const { piece, done } = this.solid(view, { low: true });
    piece.burnColor = color;
    piece.edge = color;
    const x = view.x, y = view.y, S = view.baseSize;
    const lean = rand(-0.25, 0.25);
    await clock.anim(dur, (k, raw) => {
      if (piece.destroyed) return;
      piece.burn = 0.02 + 0.98 * k;
      const pose: SolidPose = { x, y: y - S * 0.12 * raw, scale: 1 + 0.06 * raw, ry: lean * raw, rx: 0.12 * raw, rz: 0 };
      piece.pose(pose, 1);
      piece.cast(pose, x, y, 0.12 * raw, 0.5 * (1 - k));
    }, E.inOutSine);
    done();
    if (!view.destroyed) view.destroy({ children: true });
    return true;
  }

  /** Squash & stretch landing. */
  async land(view: PieceView, amount = 0.25, dur = 220): Promise<void> {
    if (view.destroyed) return;
    const base = view.baseSize / view.sprite.texture.width;
    const a = this.m(amount, 0.4);
    await clock.anim(dur, (k, raw) => {
      if (view.destroyed) return;
      const s = Math.sin(raw * Math.PI * 2.2) * Math.exp(-raw * 4) * a;
      view.sprite.scale.set(base * (1 + s), base * (1 - s));
    }, E.linear);
    if (!view.destroyed) view.sprite.scale.set(base);
  }

  /** Pulse a piece (scale throb). */
  async throb(view: PieceView, amount = 0.18, dur = 360, times = 1): Promise<void> {
    if (view.destroyed) return;
    const base = view.baseSize / view.sprite.texture.width;
    await clock.anim(dur, (k, raw) => {
      if (view.destroyed) return;
      view.sprite.scale.set(base * (1 + amount * Math.abs(Math.sin(raw * Math.PI * times))));
    }, E.linear);
    if (!view.destroyed) view.sprite.scale.set(base);
  }

  /** Tint flash on a piece. */
  async pieceFlash(view: PieceView, color: number, dur = 300): Promise<void> {
    if (view.destroyed) return;
    const g = new Sprite(view.sprite.texture);
    g.anchor.set(0.5);
    g.scale.copyFrom(view.sprite.scale);
    g.tint = color;
    g.blendMode = 'add';
    view.addChild(g);
    await clock.anim(dur, (k) => {
      g.alpha = 1 - k;
    }, E.outQuad);
    g.destroy();
  }

  // ------------------------------------------------------------------
  // The blow: dark before it, light in a single frame, then it dies away
  // ------------------------------------------------------------------

  /**
   * Darkens the board and its pieces to `amount` (0..1); lights and a piece in
   * the air stay bright. Everything a blow does shows against this. From about
   * one half on it is night: the board also loses its color and its focus.
   */
  dim(amount: number, dur: number, ease: Ease = E.inOutQuad): Promise<void> {
    const goal = this.on.lights ? this.m(amount, 0.62) * (this.safe ? 0.5 : 1) : 0;
    if (!this.dimmer.visible && goal <= 0) return Promise.resolve();
    if (dur <= 0) {
      this.take('dim');
      this.darken(goal);
      return Promise.resolve();
    }
    const from = this.dimmed;
    return clock.anim(dur, (k) => this.darken(from + (goal - from) * k), ease, { group: this.take('dim') });
  }

  /** How dark the board is right now (0 = not at all). */
  get dimmed(): number {
    return this.dimmer.visible ? this.dimmer.alpha : 0;
  }

  private night: Filter | null = null;
  private pool: { at: () => Pt; color: number; power: number } | null = null;

  private darken(v: number): void {
    const d = this.dimmer;
    const L = this.stage.layout;
    d.alpha = v;
    d.visible = v > 0.002;
    d.position.set(L.w / 2, L.h / 2);
    d.width = L.w * 4;
    d.height = L.h * 4;
    const deep = this.quality >= 1 && this.on.colorGrade ? Math.max(0, Math.min(1, (v - 0.42) / 0.26)) : 0;
    const ground = this.stage.ground;
    if (deep <= 0) {
      if (ground.filters?.length) ground.filters = null;
      return;
    }
    if (!this.night) {
      this.night = nightFilter();
      this.night.resolution = 'inherit';
    }
    if (!ground.filters?.length) {
      ground.filterArea = new Rectangle(-L.w * 2, -L.h * 2, L.w * 5, L.h * 5);
      ground.filters = [this.night];
    }
    const u = uniforms(this.night);
    u.uAmount = deep;
    u.uKeep = 0.9;
    u.uBlur = Math.max(1.5, Math.min(L.w, L.h) * (this.quality === 2 ? 0.0044 : 0.0036)) * (this.on.camera ? 1 : 0.4);
  }

  /**
   * The light that a piece in the air throws on the dark board under it. It
   * follows `at` until it is given another one (null: gone).
   */
  poolOf(at: (() => Pt) | null, color = 0xffffff, power = 1): void {
    this.pool = at ? { at, color, power } : null;
  }

  private follow(): void {
    if (!this.night || !this.stage.ground.filters?.length) return;
    const u = uniforms(this.night);
    const p = this.pool;
    u.uUnit = this.sq * this.stage.camera.zoom;
    u.uPool = p ? p.power : 0;
    if (!p) return;
    const s = this.toScreen(p.at());
    u.uAt = new Float32Array([s.x, s.y]);
    u.uColor = new Float32Array([((p.color >> 16) & 255) / 255, ((p.color >> 8) & 255) / 255, (p.color & 255) / 255]);
  }

  /**
   * A square lit from below, with its light spilling over the neighbors. It
   * lights up before anything arrives there, so the eye is already waiting.
   */
  lamp(sq: string | Pt, color: number): Lamp {
    const p = typeof sq === 'string' ? this.center(sq) : sq;
    const S = this.sq;
    const spill = new Sprite(radialTexture(128, 0, 1.6));
    spill.anchor.set(0.5);
    spill.position.set(p.x, p.y);
    const plate = new Graphics().rect(-S / 2, -S / 2, S, S).fill(0xffffff);
    plate.position.set(p.x, p.y);
    const core = new Sprite(radialTexture(128, 0, 1.2));
    core.anchor.set(0.5);
    core.position.set(p.x, p.y);
    core.width = core.height = S * 1.15;
    const parts = [spill, plate, core];
    for (const d of parts) {
      d.blendMode = 'add';
      d.tint = color;
      d.alpha = 0;
    }
    const gain = this.on.lights ? this.m(1, 0.6) * (this.safe ? 0.6 : 1) : 0;
    this.lightLayer.addChild(...parts);
    let level = 0;
    let group = 0;
    let dead = false;
    let sunk = false;
    const draw = () => {
      if (dead) return;
      const k = level * gain;
      if (sunk) {
        spill.width = spill.height = S * (2.6 + level * 1.2);
        spill.alpha = Math.min(1, 0.4 * k);
        plate.alpha = Math.min(0.9, 0.95 * k);
        core.alpha = Math.min(1, 0.25 * k);
        return;
      }
      spill.width = spill.height = S * (2.7 + Math.min(2.4, level * 1.5));
      spill.alpha = Math.min(1, 0.62 * k);
      plate.alpha = Math.min(1, 0.5 * k);
      core.alpha = Math.min(1, 0.45 * k);
    };
    const end = () => {
      if (dead) return;
      dead = true;
      if (group) clock.cancelGroup(group);
      for (const d of parts) if (!d.destroyed) d.destroy();
      this.cleanups.delete(end);
    };
    this.cleanups.add(end);
    let leaving = false;
    const glide = (goal: number, ms: number, ease: Ease = E.outCubic) => {
      if (dead) return Promise.resolve();
      if (group) clock.cancelGroup(group);
      group = clock.newGroup();
      const from = level;
      return clock.anim(ms, (k) => {
        level = from + (goal - from) * k;
        draw();
      }, ease, { group });
    };
    return {
      // A step of its old timeline that comes late (a skipped scene) does not light it again.
      to: (goal, ms, ease) => (leaving ? Promise.resolve() : glide(goal, ms, ease)),
      color: (c) => {
        if (!dead) for (const d of parts) d.tint = c;
      },
      sink: () => {
        if (dead || sunk) return;
        sunk = true;
        plate.blendMode = 'normal';
        this.worldUnder.addChild(...parts);
        draw();
      },
      off: (ms = 420) => {
        leaving = true;
        const mine = glide(0, ms, E.outQuad);
        const g = group;
        void mine.then(() => g === group && end());
      },
    };
  }

  /** Colored light floods the whole board from a point and dies away. */
  wash(p: Pt, color: number, alpha = 0.5, dur = 520): Promise<void> {
    if (!this.on.lights || !this.on.flashes) alpha *= 0.35;
    const S = this.sq;
    const flood = new Sprite(radialTexture(256, 0, 1));
    flood.anchor.set(0.5);
    flood.position.set(p.x, p.y);
    flood.width = flood.height = S * 19;
    const near = new Sprite(radialTexture(256, 0, 1.6));
    near.anchor.set(0.5);
    near.position.set(p.x, p.y);
    near.width = near.height = S * 6;
    for (const d of [flood, near]) {
      d.blendMode = 'add';
      d.tint = color;
    }
    // The bright core lies under the pieces: whoever landed there stays readable.
    this.lightLayer.addChild(flood);
    this.worldUnder.addChild(near);
    const a = this.m(alpha, 0.4) * (this.safe ? 0.4 : 1);
    // Safe mode: it swells up instead of being there in one frame.
    const rise = this.safe ? 0.3 : 0;
    return clock.anim(dur, (_k, raw) => {
      const k = raw < rise ? raw / rise : Math.pow(1 - (raw - rise) / (1 - rise), 2.2);
      flood.alpha = a * k;
      near.alpha = Math.min(1, a * 1.3 * k * k);
    }, E.linear).then(() => {
      if (!flood.destroyed) flood.destroy();
      if (!near.destroyed) near.destroy();
    });
  }

  /** The board takes a blow: it quivers like jelly around the hit and bulges for a moment. */
  jolt(p: Pt, power = 1, dur = 460): Promise<void> {
    if (!this.on.shake) return Promise.resolve();
    const a = this.m(power, 0.4) * (this.safe ? 0.35 : 1);
    this.onImpulse?.(p, 1.2 * power, 1.2);
    return this.hold('jolt', (f) => {
      const u = uniforms(f);
      return clock.anim(dur, (_k, raw) => {
        const s = this.toScreen(p);
        const zoom = this.stage.camera.zoom;
        u.uHit = new Float32Array([s.x, s.y]);
        u.uUnit = this.sq * zoom;
        const die = Math.pow(1 - raw, 2);
        u.uWave = 0.13 * a * die;
        u.uPhase = (raw * dur) / 42;
        // Out in two frames, back in with one small swing.
        u.uPunch = 0.15 * a * Math.exp(-raw * 7) * Math.cos(raw * 11);
        u.uSplit = this.on.glitch ? 0.05 * a * Math.pow(1 - raw, 4) : 0;
      }, E.linear);
    });
  }

  /**
   * The moment a piece hits the board: the darkness is gone and the light is
   * there in the very same frame, then both die away together.
   */
  strike(p: Pt, color: number, power = 1): void {
    this.hitAt = { x: p.x, y: p.y };
    // Not all the way at once: the rest of the board follows while the light dies away.
    this.poolOf(null);
    if (this.safe || !this.dimmed) void this.dim(0, 260, E.outQuad);
    else {
      this.darken(Math.min(this.dimmed, 0.2));
      void this.dim(0, 620, E.inOutSine);
    }
    void this.wash(p, color, 0.16 + 0.12 * power, 380 + 160 * power);
    void this.jolt(p, power, 360 + 120 * power);
    if (this.on.particles) {
      const n = Math.round(10 + 14 * power);
      this.wp.emit({ shape: 'spark', x: p.x, y: p.y, count: n, spread: 0.3, speed: [120, 620], life: [260, 760], size: [0.12, 0.34], endSize: 0, colors: [0xffffff, color], drag: 4.2, align: true, stretch: 2.4 });
    }
  }

  /**
   * A lane of light between two squares (the line of a check): a filled strip
   * with bright edges that shoots out of `a`, stands, and dies away.
   */
  async lane(a: Pt, b: Pt, color = 0xff2e2e, dur = 620, widthSq = 0.82): Promise<void> {
    if (!this.on.lights) return;
    this.onHeat?.(a, 0.9, 0.5, b);
    const S = this.sq;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    // From the edge of the first square to the far edge of the last.
    const len = Math.hypot(b.x - a.x, b.y - a.y) + S * 0.5;
    const w = S * widthSq;
    const g = new Graphics();
    g.blendMode = 'add';
    g.position.set(a.x, a.y);
    g.rotation = ang;
    const haze = new Sprite(laserTexture());
    haze.anchor.set(0, 0.5);
    haze.position.set(a.x, a.y);
    haze.rotation = ang;
    haze.blendMode = 'add';
    haze.tint = color;
    haze.height = S * 2.1;
    // The strip itself is painted on the squares, under the pieces it runs past.
    const paint = new Graphics();
    paint.position.set(a.x, a.y);
    paint.rotation = ang;
    this.worldUnder.addChild(paint);
    this.lightLayer.addChild(haze, g);
    const gain = this.m(1, 0.55);
    await clock.anim(dur, (_k, raw) => {
      const out = E.outExpo(Math.min(1, raw / 0.24));
      const fade = Math.pow(1 - Math.max(0, (raw - 0.2) / 0.8), 1.7);
      const l = len * out;
      g.clear();
      paint.clear().rect(0, -w / 2, l, w).fill({ color, alpha: 0.72 * fade * gain });
      g.rect(0, -w / 2, l, S * 0.035).fill({ color: 0xffffff, alpha: 0.5 * fade * gain });
      g.rect(0, w / 2 - S * 0.035, l, S * 0.035).fill({ color: 0xffffff, alpha: 0.5 * fade * gain });
      // The head of the light runs ahead of the strip.
      if (raw < 0.24) g.rect(Math.max(0, l - S * 0.5), -w / 2, S * 0.5, w).fill({ color: 0xffffff, alpha: 0.55 * (1 - raw / 0.24) * gain });
      haze.width = l;
      haze.alpha = 0.34 * fade * gain;
    }, E.linear);
    if (!g.destroyed) g.destroy();
    if (!paint.destroyed) paint.destroy();
    if (!haze.destroyed) haze.destroy();
  }

  /** A piece is struck by something it did not expect: thrown back, then it rocks to rest. */
  async recoil(view: PieceView, from: Pt, amount = 1, dur = 720): Promise<void> {
    if (view.destroyed) return;
    const s = view.sprite;
    const dir = Math.sign(view.x - from.x) || (view.x > this.stage.layout.boardX + this.stage.layout.boardSize / 2 ? -1 : 1);
    const a = this.m(0.3 * amount, 0.4) * (this.safe ? 0.5 : 1);
    const push = this.sq * 0.09 * amount;
    await clock.anim(dur, (_k, raw) => {
      if (view.destroyed) return;
      // Two frames out, a damped swing back.
      const t = raw < 0.07 ? E.outQuad(raw / 0.07) : Math.exp(-(raw - 0.07) * 4.6) * Math.cos((raw - 0.07) * 13);
      const end = 1 - Math.max(0, (raw - 0.85) / 0.15);
      s.rotation = dir * a * t * end;
      s.x = dir * push * t * end;
    }, E.linear);
    if (view.destroyed) return;
    s.rotation = 0;
    s.x = 0;
  }

  /** A piece that came down askew rocks upright on its square. */
  async upright(view: PieceView, from: number, dur = 460): Promise<void> {
    if (view.destroyed || Math.abs(from) < 0.01) return;
    const s = view.sprite;
    s.rotation = from;
    await clock.anim(dur, (_k, raw) => {
      if (!view.destroyed) s.rotation = from * Math.exp(-raw * 4.2) * Math.cos(raw * 9.4) * (1 - raw * raw);
    }, E.linear);
    if (!view.destroyed) s.rotation = 0;
  }

  /** Sparks drawn in from around a point: something is about to happen there. */
  gather(p: Pt, colors: readonly number[], dur = 420, radiusSq = 2.6): Promise<void> {
    if (!this.on.particles) return Promise.resolve();
    const S = this.sq;
    const n = this.quality === 0 ? 14 : 30;
    const g = new Graphics();
    g.blendMode = 'add';
    this.lightLayer.addChild(g);
    const motes = Array.from({ length: n }, (_, i) => ({ a: rand(0, Math.PI * 2), r: S * radiusSq * rand(0.45, 1), t: rand(0, 0.35), turn: rand(0.5, 1.3), c: colors[i % colors.length], w: S * rand(0.02, 0.05) }));
    return clock.anim(dur, (_k, raw) => {
      g.clear();
      for (const m of motes) {
        const t = Math.max(0, Math.min(1, (raw - m.t) / (1 - m.t)));
        if (t <= 0 || t >= 1) continue;
        const at = (q: number) => {
          const r = m.r * (1 - E.inQuad(q));
          const a = m.a + m.turn * q;
          return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
        };
        const head = at(t);
        const tail = at(Math.max(0, t - 0.1));
        g.moveTo(tail.x, tail.y).lineTo(head.x, head.y).stroke({ color: m.c, width: m.w * (0.6 + t), alpha: Math.min(1, t * 3), cap: 'round' });
      }
    }, E.linear).then(() => {
      if (!g.destroyed) g.destroy();
    });
  }

  /**
   * Dotted squares run outward from a threatened square, one ring after the
   * other, and dissolve (the danger spreads over the board).
   */
  async danger(p: Pt, color = 0xff3b3b, dur = 780, rings = 3): Promise<void> {
    if (!this.on.lights) return;
    const L = this.stage.layout;
    const S = this.sq;
    const g = new Graphics();
    this.worldUnder.addChild(g);
    const col = Math.round((p.x - L.boardX) / S - 0.5);
    const row = Math.round((p.y - L.boardY) / S - 0.5);
    const dots = 4;
    await clock.anim(dur, (_k, raw) => {
      g.clear();
      for (let dy = -rings; dy <= rings; dy++) {
        for (let dx = -rings; dx <= rings; dx++) {
          const c = col + dx, r = row + dy;
          if (c < 0 || c > 7 || r < 0 || r > 7) continue;
          const ring = Math.max(Math.abs(dx), Math.abs(dy));
          const t = (raw - ring * 0.13) / (1 - rings * 0.13);
          if (t <= 0 || t >= 1) continue;
          const up = Math.min(1, t / 0.18);
          const down = 1 - Math.max(0, (t - 0.3) / 0.7);
          const size = (S / dots) * 0.46 * (1 - ring * 0.12) * (0.45 + 0.55 * up) * (0.35 + 0.65 * down);
          for (let i = 0; i < dots * dots; i++) {
            const x = L.boardX + (c + ((i % dots) + 0.5) / dots) * S;
            const y = L.boardY + (r + (Math.floor(i / dots) + 0.5) / dots) * S;
            g.circle(x, y, size);
          }
          g.fill({ color, alpha: this.m(0.62, 0.5) * up * down * (1 - ring * 0.24) });
        }
      }
    }, E.linear);
    if (!g.destroyed) g.destroy();
  }

  /**
   * Shows a piece above the dark and the lamps (its shape stays readable on a lit
   * square). The copy follows the piece, whatever happens to it.
   */
  raise(view: PieceView): () => void {
    const copy = new Sprite(view.sprite.texture);
    copy.anchor.copyFrom(view.sprite.anchor);
    const follow = () => {
      if (view.destroyed) {
        copy.visible = false;
        return;
      }
      const v = view.sprite;
      copy.texture = v.texture;
      copy.position.set(view.x + v.x * view.scale.x, view.y + v.y * view.scale.y);
      copy.rotation = view.rotation + v.rotation;
      copy.scale.set(view.scale.x * v.scale.x, view.scale.y * v.scale.y);
      copy.alpha = view.alpha * v.alpha;
      copy.visible = view.visible;
    };
    follow();
    copy.onRender = follow;
    this.airLayer.addChildAt(copy, 0);
    const down = () => {
      this.cleanups.delete(down);
      if (!copy.destroyed) copy.destroy();
    };
    this.cleanups.add(down);
    return down;
  }

  /**
   * Lifts a piece off the board as a solid object (see SolidPiece). The piece on
   * the board hides until `done` is called.
   */
  solid(view: PieceView, opts: { thickness?: number; low?: boolean } = {}): { piece: SolidPiece; done: () => void } {
    const model = this.studio.solid(view.color, view.type);
    const piece = new SolidPiece(this.board.texHi(view.color, view.type), view.baseSize, {
      painter: model ? this.studio.painter : null,
      model,
      density: this.stage.app.renderer.resolution * 1.5,
      maxPx: this.quality === 0 ? 384 : this.quality === 1 ? 704 : 1088,
      blur: this.quality === 0 ? 1 : this.quality === 1 ? 4 : 8,
      ...opts,
    });
    if (opts.low) {
      // Among the pieces on the board: under the one that takes it.
      piece.zIndex = 45;
      piece.shadow.zIndex = 44;
      this.stage.pieceLayer.addChild(piece.shadow, piece);
    } else this.airLayer.addChild(piece.shadow, piece);
    view.visible = false;
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      this.cleanups.delete(done);
      if (!view.destroyed) view.visible = true;
      if (!piece.destroyed) piece.destroy();
    };
    this.cleanups.add(done);
    return { piece, done };
  }

  // ------------------------------------------------------------------
  // Typography
  // ------------------------------------------------------------------

  private textStyle(font: CaptionOpts['font'], size: number, color: number, opts: Partial<TextStyle> = {}): TextStyle {
    return new TextStyle({
      fontFamily: FONTS[font ?? 'anton'],
      fontSize: Math.round(size),
      fill: color,
      align: 'center',
      fontWeight: font === 'cinzel' ? '900' : 'normal',
      ...opts,
    } as any);
  }

  /** Scales a text's font (and letter spacing) down until it is at most maxW wide; returns the factor. */
  private shrinkToFit(t: Text, maxW: number): number {
    const w = t.width;
    if (!(w > maxW) || w <= 0) return 1;
    const k = maxW / w;
    t.style.fontSize = Number(t.style.fontSize) * k;
    t.style.letterSpacing = t.style.letterSpacing * k;
    return k;
  }

  /** Fit text width to a fraction of the screen. */
  private fitSize(text: string, base: number, maxW: number, ratio = 0.56): number {
    const longest = Math.max(...text.split('\n').map((l) => l.length), 1);
    return Math.min(base, maxW / (longest * ratio));
  }

  /**
   * Runs a text and resolves when it starts to leave, so whatever follows
   * begins under its exit. (Waiting for the last of the fade left a beat where
   * nothing happened between a caption and the next scene.)
   */
  private handOver(run: (out: () => void) => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => void run(resolve).then(resolve, reject));
  }

  /** Holds a text on screen, coming slowly closer the whole time. */
  private holdText(layer: Container, ms: number, perMs = 0.00005): Promise<void> {
    const sx = layer.scale.x;
    const sy = layer.scale.y;
    const grow = Math.min(0.07, ms * perMs);
    return clock.anim(ms, (k) => {
      if (!layer.destroyed) layer.scale.set(sx * (1 + grow * k), sy * (1 + grow * k));
    }, E.linear);
  }

  /** The picture cuts: the texts that were fading out go with it. */
  cutTexts(): void {
    for (const kill of [...this.leaving]) kill();
  }

  caption(text: string, style: CaptionStyle = 'slam', o: CaptionOpts = {}): Promise<void> {
    return this.handOver((out) => this.runCaption(text, style, o, out));
  }

  /**
   * Where words have to end: above the skip button on a narrow screen, where it
   * sits under the captions, and on a wide one only when they reach over to it.
   */
  private wordsEnd(right = 0): number {
    const L = this.stage.layout;
    const pill = document.querySelector('.skip-pill.on')?.getBoundingClientRect();
    if (!pill || pill.height <= 0 || pill.top <= L.h / 2) return L.h;
    return L.w <= L.h || right > pill.left - 12 ? pill.top - 6 : L.h;
  }

  private async runCaption(text: string, style: CaptionStyle, o: CaptionOpts, handOver: () => void): Promise<void> {
    if (!this.on.captions || !text) return;
    const L = this.stage.layout;
    const color = o.color ?? C.bone;
    const accent = o.accent ?? C.red;
    const x = o.x ?? L.w / 2;
    const S = Math.min(L.w, L.h);
    const sizeMul = o.size ?? 1;
    const y = Math.min(o.y ?? L.h / 2, this.wordsEnd() - S * 0.085 * sizeMul);
    const hold = o.hold ?? 700;
    // Widest a caption may be at its widest moment: inside the screen around x.
    const room = Math.max(L.w * 0.3, Math.min(L.w * 0.92, 2 * Math.min(x, L.w - x) * 0.96));
    const layer = new Container();
    layer.position.set(x, y);
    layer.rotation = o.rotation ?? 0;
    this.captionLayer.addChild(layer);
    const kill = () => {
      if (!layer.destroyed) layer.destroy({ children: true });
    };
    this.cleanups.add(kill);
    const out = () => {
      this.leaving.add(kill);
      handOver();
    };
    try {
      switch (style) {
        case 'slam':
        case 'impact': {
          const fs = this.fitSize(text, S * 0.2 * sizeMul, L.w * 0.86);
          const t = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, color, { stroke: { color: 0x000000, width: fs * 0.08, join: 'round' }, dropShadow: { color: 0x000000, alpha: 0.7, blur: fs * 0.12, distance: 0, angle: 0 }, letterSpacing: fs * 0.02 }) });
          t.anchor.set(0.5);
          const k = this.shrinkToFit(t, room / 1.06);
          layer.addChild(t);
          if (style === 'impact') {
            const back = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs * k, accent) });
            back.anchor.set(0.5);
            back.position.set(fs * k * 0.06, fs * k * 0.06);
            layer.addChildAt(back, 0);
          }
          layer.scale.set(2.8);
          layer.alpha = 0;
          await clock.anim(130, (k) => {
            layer.scale.set(2.8 - 1.8 * k);
            layer.alpha = k;
          }, E.inQuad);
          this.shake(0.45);
          this.kick(0, this.sq * 0.25);
          if (o.sfx !== false) this.sfx('impact', { gain: 0.8 });
          await clock.anim(hold, (k) => layer.scale.set(1 + k * 0.06), E.linear);
          out();
          await clock.anim(200, (k) => {
            layer.alpha = 1 - k;
            layer.scale.set(1.06 + k * 0.2);
          }, E.inQuad);
          break;
        }
        case 'pop': {
          const fs = this.fitSize(text, S * 0.11 * sizeMul, L.w * 0.8);
          const t = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, color, { stroke: { color: 0x000000, width: fs * 0.1, join: 'round' } }) });
          t.anchor.set(0.5);
          this.shrinkToFit(t, room);
          layer.addChild(t);
          layer.scale.set(0);
          await clock.tween(layer, { 'scale.x': 1, 'scale.y': 1 }, 260, E.outBack);
          await this.holdText(layer, hold);
          out();
          await clock.tween(layer, { alpha: 0, y: y - fs * 0.6 }, 240, E.inQuad);
          break;
        }
        case 'trailer': {
          let fs = this.fitSize(text, S * 0.09 * sizeMul, L.w * 0.9, 0.85);
          // Outlined and shadowed: thin Cinzel did not read over a light board.
          const t = new Text({ text, style: this.textStyle('cinzel', fs, color, { letterSpacing: fs * 0.31, stroke: { color: 0x000000, width: fs * 0.05, join: 'round' }, dropShadow: { color: 0x000000, alpha: 0.8, blur: fs * 0.15, distance: 0, angle: 0 } } as any) });
          t.anchor.set(0.5);
          // Measured with the spacing it has once fully faded in.
          fs *= this.shrinkToFit(t, room);
          // The tracking-in starts wide, but not wider than the screen.
          t.style.letterSpacing = 0;
          const bare = t.width;
          const glyphs = Math.max(1, [...text].length);
          const from = Math.max(0.12, Math.min(0.5, (room - bare) / (glyphs * fs)));
          t.style.letterSpacing = fs * from;
          const glow = new Text({ text, style: this.textStyle('cinzel', fs, accent, { letterSpacing: fs * from }) });
          glow.anchor.set(0.5);
          glow.blendMode = 'add';
          glow.alpha = 0;
          layer.addChild(glow, t);
          let sub: Text | null = null;
          if (o.sub) {
            sub = new Text({ text: o.sub, style: this.textStyle('oswald', fs * 0.28, color, { letterSpacing: fs * 0.12 }) });
            sub.anchor.set(0.5);
            sub.y = fs * 0.85;
            sub.alpha = 0;
            layer.addChild(sub);
          }
          layer.alpha = 0;
          const total = hold + 900;
          if (o.sfx !== false) this.sfx(chance(0.5) ? 'braam' : 'boom', { gain: 0.7 });
          await clock.anim(total, (k, raw) => {
            if (layer.destroyed) return;
            if (raw > 0.82) out();
            const ls = fs * (from - (from - 0.12) * E.outCubic(raw));
            t.style.letterSpacing = ls;
            glow.style.letterSpacing = ls;
            const a = raw < 0.2 ? raw / 0.2 : raw > 0.82 ? 1 - (raw - 0.82) / 0.18 : 1;
            layer.alpha = a;
            glow.alpha = 0.35 * a * (0.8 + 0.2 * Math.sin(raw * 30));
            glow.scale.set(1.02 + raw * 0.02);
            if (sub) sub.alpha = Math.max(0, a - 0.2);
          }, E.linear);
          break;
        }
        case 'stack': {
          const fs = this.fitSize(text, S * 0.15 * sizeMul, L.w * 0.8);
          const copies: Text[] = [];
          for (let i = -3; i <= 3; i++) {
            const solid = i === 0;
            const t = new Text({
              text,
              style: this.textStyle(o.font ?? 'anton', fs, solid ? color : 0x000000, solid
                ? { stroke: { color: 0x000000, width: fs * 0.06 } }
                : { fill: 0x000000, stroke: { color: i % 2 ? accent : color, width: Math.max(2, fs * 0.025) } }),
            });
            t.anchor.set(0.5);
            if (!solid) t.alpha = 0.0;
            (t as any)._i = i;
            copies.push(t);
          }
          const solidCopy = copies.find((t) => (t as any)._i === 0)!;
          const fit = this.shrinkToFit(solidCopy, room);
          if (fit < 1) for (const t of copies) if (t !== solidCopy) t.style.fontSize = solidCopy.style.fontSize;
          copies.sort((a, b) => Math.abs((b as any)._i) - Math.abs((a as any)._i)).forEach((t) => layer.addChild(t));
          if (o.sfx !== false) this.sfx('swoosh', { gain: 0.7 });
          await clock.anim(hold + 500, (k, raw) => {
            if (raw > 0.82) out();
            layer.scale.set(1 + raw * 0.05);
            const spread = E.outExpo(Math.min(1, raw / 0.3)) * fs * fit * 0.82;
            for (const t of copies) {
              const i = (t as any)._i as number;
              t.y = i * spread;
              if (i !== 0) t.alpha = (0.9 - Math.abs(i) * 0.22) * (raw > 0.8 ? 1 - (raw - 0.8) / 0.2 : 1);
            }
            layer.alpha = raw > 0.85 ? 1 - (raw - 0.85) / 0.15 : 1;
          }, E.linear);
          break;
        }
        case 'glitch': {
          const fs = this.fitSize(text, S * 0.16 * sizeMul, L.w * 0.85);
          const mk = (c: number) => {
            const t = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, c) });
            t.anchor.set(0.5);
            return t;
          };
          const r = mk(0xff2a4d);
          const b = mk(0x2ae8ff);
          const m = mk(color);
          if (this.shrinkToFit(m, room) < 1) r.style.fontSize = b.style.fontSize = m.style.fontSize;
          r.blendMode = b.blendMode = 'add';
          layer.addChild(r, b, m);
          if (o.sfx !== false) this.sfx('glitch', { gain: 0.8 });
          await clock.repeat(40, hold + 300, () => {
            const j = fs * 0.05;
            r.position.set(rand(-j, j) - j * 0.6, rand(-j, j) * 0.3);
            b.position.set(rand(-j, j) + j * 0.6, rand(-j, j) * 0.3);
            m.position.set(chance(0.2) ? rand(-j, j) * 2 : 0, 0);
            layer.alpha = chance(0.08) ? 0.2 : 1;
            layer.scale.x = chance(0.1) ? rand(0.95, 1.08) : 1;
          }, false);
          out();
          await clock.anim(120, (k) => (layer.alpha = 1 - k), E.linear);
          break;
        }
        case 'type': {
          const fs = this.fitSize(text, S * 0.065 * sizeMul, L.w * 0.86, 0.62);
          // Outlined: plain light text vanished on light squares.
          const t = new Text({ text: text + '▌', style: this.textStyle('mono', fs, color, { fontWeight: '700', stroke: { color: 0x000000, width: fs * 0.14, join: 'round' }, dropShadow: { color: 0x000000, alpha: 0.7, blur: fs * 0.18, distance: 0, angle: 0 } } as any) });
          t.anchor.set(0.5);
          this.shrinkToFit(t, room);
          t.text = '';
          layer.addChild(t);
          const chars = [...text];
          for (let i = 1; i <= chars.length; i++) {
            t.text = chars.slice(0, i).join('') + (i < chars.length ? '▌' : '');
            if (o.sfx !== false && chars[i - 1] !== ' ') this.sfx('tick', { gain: 0.25, rate: rand(1.4, 1.9) });
            await clock.wait(38);
          }
          await this.holdText(layer, hold);
          out();
          await clock.anim(160, (k) => (layer.alpha = 1 - k), E.linear);
          break;
        }
        case 'stamp': {
          const fs = this.fitSize(text, S * 0.13 * sizeMul, L.w * 0.7);
          const t = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, accent, { letterSpacing: fs * 0.04 }) });
          t.anchor.set(0.5);
          const fit = this.shrinkToFit(t, room * 0.8);
          const box = new Graphics();
          const pad = fs * fit * 0.22;
          box.roundRect(-t.width / 2 - pad, -t.height / 2 - pad * 0.6, t.width + pad * 2, t.height + pad * 1.2, fs * fit * 0.08).stroke({ color: accent, width: fs * fit * 0.07 });
          layer.addChild(box, t);
          layer.rotation = o.rotation ?? rand(-0.22, -0.08);
          layer.scale.set(1.9);
          layer.alpha = 0;
          await clock.anim(110, (k) => {
            layer.scale.set(1.9 - 0.9 * k);
            layer.alpha = k;
          }, E.inQuad);
          if (o.sfx !== false) this.sfx('slam', { gain: 0.9 });
          this.shake(0.35);
          await this.holdText(layer, hold);
          out();
          await clock.anim(220, (k) => (layer.alpha = 1 - k), E.inQuad);
          break;
        }
        case 'split': {
          let fs = this.fitSize(text, S * 0.17 * sizeMul, L.w * 0.86);
          const probe = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, color) });
          if (probe.width > room) fs *= room / probe.width;
          probe.destroy();
          const st = this.textStyle(o.font ?? 'anton', fs, color, { stroke: { color: 0x000000, width: fs * 0.07, join: 'round' } });
          const letters: Text[] = [];
          let total = 0;
          for (const ch of text) {
            const t = new Text({ text: ch, style: st });
            t.anchor.set(0.5);
            letters.push(t);
            total += ch === ' ' ? fs * 0.3 : t.width * 0.98;
          }
          let cx = -total / 2;
          letters.forEach((t, i) => {
            const w = t.text === ' ' ? fs * 0.3 : t.width * 0.98;
            const tx = cx + w / 2;
            cx += w;
            layer.addChild(t);
            const ang = rand(0, Math.PI * 2);
            const d = S * rand(0.5, 1);
            t.position.set(tx + Math.cos(ang) * d, Math.sin(ang) * d);
            t.rotation = rand(-2, 2);
            t.alpha = 0;
            void clock.anim(260, (k) => {
              t.position.set(lerp(tx + Math.cos(ang) * d, tx, k), lerp(Math.sin(ang) * d, 0, k));
              t.rotation *= 1 - k;
              t.alpha = k;
            }, E.outExpo, { delay: i * 28 });
          });
          if (o.sfx !== false) this.sfx('whoosh', { gain: 0.7 });
          await clock.wait(260 + letters.length * 28);
          this.shake(0.3);
          await this.holdText(layer, hold);
          out();
          const held = layer.scale.x;
          await clock.anim(200, (k) => {
            layer.alpha = 1 - k;
            layer.scale.set(held + k * 0.15);
          }, E.inQuad);
          break;
        }
        case 'subtitle': {
          const fs = Math.max(14, S * 0.034 * sizeMul);
          const t = new Text({ text, style: this.textStyle('oswald', fs, color, { letterSpacing: fs * 0.12, fontWeight: '600' } as any) });
          t.anchor.set(0.5);
          let sub: Text | null = null;
          if (o.sub) {
            sub = new Text({ text: o.sub, style: this.textStyle('oswald', fs * 0.62, accent, { letterSpacing: fs * 0.3 }) });
            sub.anchor.set(0.5);
            sub.y = -fs * 1.0;
            this.shrinkToFit(sub, room - fs * 2.4);
          }
          this.shrinkToFit(t, room - fs * 2.4);
          const bar = new Graphics();
          const w = Math.max(t.width, sub?.width ?? 0) + fs * 2.4;
          bar.rect(-w / 2, -fs * (sub ? 1.6 : 0.85), w, fs * (sub ? 2.5 : 1.7)).fill({ color: 0x000000, alpha: 0.62 });
          bar.rect(-w / 2, -fs * (sub ? 1.6 : 0.85), fs * 0.18, fs * (sub ? 2.5 : 1.7)).fill(accent);
          layer.addChild(bar, t);
          if (sub) layer.addChild(sub);
          layer.y = o.y ?? L.h * 0.84;
          layer.alpha = 0;
          await clock.anim(260, (k) => {
            layer.alpha = k;
            layer.x = (o.x ?? L.w / 2) - (1 - k) * fs * 2;
          }, E.outCubic);
          // The strip slides on a little instead of standing still.
          await clock.anim(hold, (k) => (layer.x = (o.x ?? L.w / 2) + k * fs * 0.5), E.linear);
          out();
          await clock.anim(300, (k) => (layer.alpha = 1 - k), E.inCubic);
          break;
        }
        case 'outline': {
          // Giant outlined word behind the board (background typography).
          const fs = this.fitSize(text, S * 0.42 * sizeMul, L.w * 1.1);
          const t = new Text({ text, style: this.textStyle(o.font ?? 'anton', fs, 0x000000, { fill: 0x000000, stroke: { color: accent, width: Math.max(2, fs * 0.012) } } as any) });
          t.anchor.set(0.5);
          t.alpha = 0;
          layer.removeFromParent();
          this.bgTextLayer.addChild(layer);
          layer.addChild(t);
          await clock.anim(hold + 900, (k, raw) => {
            if (raw > 0.75) out();
            t.alpha = (raw < 0.2 ? raw / 0.2 : raw > 0.75 ? 1 - (raw - 0.75) / 0.25 : 1) * 0.55;
            layer.scale.set(1 + raw * 0.12);
          }, E.linear);
          break;
        }
        case 'words': {
          // Word-by-word kinetic caption, the last word highlighted.
          const words = text.split(/\s+/).filter(Boolean);
          const fs = Math.min(S * 0.17 * sizeMul, (L.w * 0.86) / Math.max(4, Math.max(...words.map((w) => w.length)) * 0.56));
          for (let i = 0; i < words.length; i++) {
            const last = i === words.length - 1;
            const t = new Text({ text: words[i], style: this.textStyle('anton', fs, last ? 0xffe600 : color, { stroke: { color: 0x000000, width: fs * 0.09, join: 'round' } }) });
            t.anchor.set(0.5);
            t.rotation = rand(-0.035, 0.035);
            layer.removeChildren().forEach((c) => c.destroy());
            layer.addChild(t);
            if (o.sfx !== false) this.sfx(last ? 'impact' : 'tick', { gain: last ? 0.8 : 0.35, rate: last ? 1 : 1.6 });
            await clock.anim(160, (k) => {
              if (t.destroyed) return;
              t.scale.set(0.6 + 0.52 * E.outBack(k));
              t.y = 20 * (1 - k);
            }, E.linear);
            if (last) this.shake(0.35);
            await this.holdText(t, last ? hold : 230);
          }
          out();
          await clock.anim(160, (k) => (layer.alpha = 1 - k), E.inQuad);
          break;
        }
        case 'whisper': {
          let fs = Math.max(14, S * 0.04 * sizeMul);
          const t = new Text({ text, style: this.textStyle('oswald', fs, color, { letterSpacing: fs * 0.45, fontWeight: '300', dropShadow: { color: 0x000000, alpha: 0.9, blur: fs * 0.3, distance: 0, angle: 0 } } as any) });
          t.anchor.set(0.5);
          fs *= this.shrinkToFit(t, room);
          layer.addChild(t);
          layer.alpha = 0;
          await clock.anim(hold + 700, (k, raw) => {
            if (layer.destroyed) return;
            if (raw > 0.78) out();
            layer.alpha = raw < 0.25 ? raw / 0.25 : raw > 0.75 ? 1 - (raw - 0.75) / 0.25 : 1;
            t.style.letterSpacing = fs * (0.45 - 0.2 * raw);
          }, E.linear);
          break;
        }
      }
    } finally {
      this.cleanups.delete(kill);
      this.leaving.delete(kill);
      kill();
    }
  }

  /** Big counter, e.g. "MATE IN 3". */
  async counter(label: string, n: number, color = C.gold): Promise<void> {
    if (!this.on.captions) return;
    const L = this.stage.layout;
    const S = Math.min(L.w, L.h);
    const layer = new Container();
    layer.position.set(L.w / 2, L.h / 2);
    this.captionLayer.addChild(layer);
    const big = new Text({ text: '0', style: this.textStyle('anton', S * 0.34, color, { stroke: { color: 0x000000, width: S * 0.02 } }) });
    big.anchor.set(0.5);
    const lab = new Text({ text: label, style: this.textStyle('oswald', S * 0.05, C.bone, { letterSpacing: S * 0.02 }) });
    lab.anchor.set(0.5);
    lab.y = -S * 0.21;
    layer.addChild(big, lab);
    const kill = () => !layer.destroyed && layer.destroy({ children: true });
    this.cleanups.add(kill);
    for (let i = 1; i <= n; i++) {
      big.text = String(i);
      layer.scale.set(1.35);
      void clock.tween(layer, { 'scale.x': 1, 'scale.y': 1 }, 160, E.outCubic);
      this.sfx('tick', { gain: 0.6, rate: 0.8 + i * 0.08 });
      await clock.wait(Math.max(90, 260 - n * 20));
    }
    this.shake(0.4);
    this.sfx('impact', { gain: 0.8 });
    await this.holdText(layer, 600);
    await clock.tween(layer, { alpha: 0 }, 220);
    this.cleanups.delete(kill);
    kill();
  }

  // ------------------------------------------------------------------
  // Classification badges
  // ------------------------------------------------------------------

  private badgeGraphic(cls: Classification, r: number): Container {
    const c = new Container();
    const color = CLASS_COLOR[cls];
    const g = new Graphics();
    g.circle(0, r * 0.08, r).fill({ color: 0x000000, alpha: 0.35 });
    g.circle(0, 0, r).fill(color).stroke({ color: 0xffffff, width: r * 0.12, alpha: 0.95 });
    c.addChild(g);
    const icon = new Graphics();
    const s = r * 0.55;
    switch (cls) {
      case 'best': {
        const pts: number[] = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rr = i % 2 === 0 ? s : s * 0.45;
          pts.push(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        icon.poly(pts).fill(0xffffff);
        break;
      }
      case 'excellent':
      case 'good':
        icon.moveTo(-s * 0.55, 0).lineTo(-s * 0.12, s * 0.45).lineTo(s * 0.6, -s * 0.45).stroke({ color: 0xffffff, width: r * 0.22, cap: 'round', join: 'round' });
        break;
      case 'book':
        icon.rect(-s * 0.7, -s * 0.5, s * 0.62, s).fill(0xffffff);
        icon.rect(s * 0.08, -s * 0.5, s * 0.62, s).fill(0xffffff);
        break;
      case 'miss':
        icon.moveTo(-s * 0.45, -s * 0.45).lineTo(s * 0.45, s * 0.45).moveTo(s * 0.45, -s * 0.45).lineTo(-s * 0.45, s * 0.45).stroke({ color: 0xffffff, width: r * 0.22, cap: 'round' });
        break;
      case 'forced':
        icon.moveTo(-s * 0.55, 0).lineTo(s * 0.45, 0).stroke({ color: 0xffffff, width: r * 0.2, cap: 'round' });
        icon.poly([s * 0.15, -s * 0.38, s * 0.65, 0, s * 0.15, s * 0.38]).fill(0xffffff);
        break;
      default: {
        const t = new Text({ text: CLASS_SYMBOL[cls], style: this.textStyle('anton', r * 1.15, 0xffffff) });
        t.anchor.set(0.5, 0.52);
        c.addChild(t);
      }
    }
    c.addChild(icon);
    return c;
  }

  /**
   * Small badge pinned to the top-right corner of a square. Returns remover.
   * `still`: it was there already (the board turned under it), so it does not
   * pop in; the remover's `now` takes it off without a fade for the same reason.
   */
  badge(sq: string, cls: Classification, still = false): (now?: boolean) => void {
    const p = this.center(sq);
    const r = this.sq * 0.2;
    const b = this.badgeGraphic(cls, r);
    b.position.set(p.x + this.sq * 0.38, p.y - this.sq * 0.38);
    this.badgeLayer.addChild(b);
    // A thin ring runs out of the badge when it comes and when it goes.
    const ripple = (from: number, to: number, ms: number) => {
      const g = new Graphics();
      g.position.copyFrom(b.position);
      this.badgeLayer.addChildAt(g, 0);
      void clock.anim(ms, (k) => {
        if (g.destroyed) return;
        g.clear();
        g.circle(0, 0, r * (from + (to - from) * k)).stroke({ color: CLASS_COLOR[cls], width: r * 0.16 * (1 - 0.7 * k), alpha: 0.85 * (1 - k) });
      }, E.outCubic, { scaled: false }).then(() => !g.destroyed && g.destroy());
    };
    if (!still) {
      b.scale.set(0);
      void clock.tween(b, { 'scale.x': 1, 'scale.y': 1 }, 300, E.outBack, { scaled: false });
      ripple(0.8, 2.6, 380);
    }
    return (now = false) => {
      if (b.destroyed) return;
      if (now) return b.destroy({ children: true });
      ripple(1, 1.9, 260);
      void clock.tween(b, { 'scale.x': 0, 'scale.y': 0 }, 150, E.inQuad, { scaled: false }).then(() => !b.destroyed && b.destroy({ children: true }));
    };
  }

  clearBadges(): void {
    this.badgeLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  /** Huge center-screen badge slam. */
  bigBadge(cls: Classification, label: string, hold = 700): Promise<void> {
    return this.handOver((out) => this.runBigBadge(cls, label, hold, out));
  }

  private async runBigBadge(cls: Classification, label: string, hold: number, out: () => void): Promise<void> {
    const L = this.stage.layout;
    const S = Math.min(L.w, L.h);
    const layer = new Container();
    layer.position.set(L.w / 2, L.h / 2);
    const b = this.badgeGraphic(cls, S * 0.11);
    const t = new Text({ text: label, style: this.textStyle('anton', S * 0.085, 0xffffff, { stroke: { color: 0x000000, width: S * 0.012, join: 'round' }, letterSpacing: S * 0.006 }) });
    t.anchor.set(0.5, 0);
    t.y = S * 0.14;
    layer.addChild(b);
    if (this.on.captions) layer.addChild(t);
    this.captionLayer.addChild(layer);
    const kill = () => !layer.destroyed && layer.destroy({ children: true });
    this.cleanups.add(kill);
    layer.scale.set(3);
    layer.alpha = 0;
    await clock.anim(150, (k) => {
      layer.scale.set(3 - 2 * k);
      layer.alpha = k;
    }, E.inQuad);
    this.shake(0.5);
    await clock.anim(hold, (k) => {
      layer.scale.set(1 + 0.05 * k);
      b.rotation = Math.sin(k * Math.PI * 2) * 0.05;
    }, E.linear);
    out();
    await clock.anim(220, (k) => {
      layer.alpha = 1 - k;
      layer.scale.set(1.05 - 0.3 * k);
    }, E.inQuad);
    this.cleanups.delete(kill);
    kill();
  }

  // ------------------------------------------------------------------
  // Audio helpers
  // ------------------------------------------------------------------

  sfx(cat: string, opts: PlayOpts = {}): void {
    this.audio.play(cat, opts);
  }

  /** Sound that follows time scale (pitched down in slow-mo). */
  sfxScaled(cat: string, opts: PlayOpts = {}): void {
    this.audio.play(cat, { ...opts, rate: (opts.rate ?? 1) * Math.max(0.5, clock.timeScale) });
  }

  pick<T>(arr: readonly T[]): T {
    return pick(arr);
  }

  // ------------------------------------------------------------------
  // Safety net
  // ------------------------------------------------------------------

  /**
   * Restore everything to rest (called after every sequence). It takes only as
   * long as there is something to bring back: `dur` from a full punch-in, less
   * from a small one, nothing when the picture is at rest. `lead`: resolves
   * this much before the camera is home, for a next step that may begin under
   * its last, slowest stretch.
   */
  async settle(dur = 380, lead = 0): Promise<void> {
    const ps: Promise<void>[] = [];
    const off = this.stage.camera.offRest(this.stage.layout);
    if (this.camGroup || off > 0) {
      const d = dur * (0.55 + 0.45 * off);
      ps.push(this.camReset(d, E.inOutCubic, Math.min(lead, d * 0.3)));
    }
    if (this.tiltOn) ps.push(this.tiltOut(dur + 80));
    if (clock.timeScale !== 1) ps.push(this.speed(1, 160));
    if (this.letterGoal > 0) ps.push(this.letterbox(false, 320));
    if (this.spot.visible) ps.push(this.spotlightOff(240));
    if (this.dimmer.visible && this.dimmer.alpha > 0) ps.push(this.dim(0, 260));
    if (this.vigBase > 0.01) ps.push(this.vignetteTo(0, 260));
    await Promise.all(ps);
  }

  /** Hard reset (skip / new game / errors). */
  reset(): void {
    for (const c of [...this.cleanups]) {
      try {
        c();
      } catch {
        /* ignore */
      }
    }
    this.cleanups.clear();
    this.leaving.clear();
    // Nothing that was on its way may write over the reset.
    for (const group of this.channels.values()) clock.cancelGroup(group);
    this.channels.clear();
    if (this.camGroup) clock.cancelGroup(this.camGroup);
    this.camGroup = 0;
    this.bank.releaseAll();
    clock.timeScale = 1;
    this.letterAmt = 0;
    this.letterGoal = 0;
    this.letterRun = Promise.resolve();
    this.drawLetterbox();
    this.flashG.clear();
    this.flashLight.visible = false;
    this.spot.visible = false;
    this.spot.alpha = 0;
    this.poolOf(null);
    this.darken(0);
    this.vigBase = this.vigPulse = 0;
    this.drawVignette();
    this.captionLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.bgTextLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.worldTop.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.lightLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.airLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.worldUnder.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const [v] of this.pieceGlows) if (!v.destroyed) v.sprite.filters = null;
    this.pieceGlows.clear();
    this.cutLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.cutLayer.alpha = 1;
    this.tiltOff();
    this.stage.camera.snapToRest(this.stage.layout);
  }

  // ------------------------------------------------------------------
  // Cleanup registry for external shot modules
  // ------------------------------------------------------------------

  track(fn: () => void): () => void {
    this.cleanups.add(fn);
    return () => this.cleanups.delete(fn);
  }

  // ------------------------------------------------------------------
  // 3D tilt: the board plane leans back in perspective
  // ------------------------------------------------------------------

  private restPose(): TiltPose {
    const L = this.stage.layout;
    return { rx: 0, ry: 0, rz: 0, zoom: 1, px: L.w / 2, py: L.h / 2, tx: L.w / 2, ty: L.h / 2 };
  }

  get tilted(): boolean {
    return this.tiltOn;
  }

  private tiltActivate(): void {
    if (this.tiltOn) return;
    const L = this.stage.layout;
    const r = this.stage.app.renderer;
    const res = Math.min(r.resolution, this.quality === 2 ? 1.5 : 1) * (this.quality === 0 ? 0.7 : 1);
    if (!this.tiltRT || this.tiltRT.width !== L.w || this.tiltRT.height !== L.h) {
      this.tiltRT?.destroy(true);
      this.tiltRT = RenderTexture.create({ width: L.w, height: L.h, resolution: res, antialias: true });
      this.tiltMesh?.destroy();
      this.tiltMesh = new PerspectiveMesh({ texture: this.tiltRT, verticesX: 14, verticesY: 14 });
    }
    const scene = this.stage.scene;
    const idx = scene.getChildIndex(this.stage.world);
    scene.removeChild(this.stage.world);
    this.tiltHolder.addChild(this.stage.world);
    scene.addChildAt(this.tiltMesh!, idx);
    this.tiltPose = this.restPose();
    this.tiltOn = true;
    this.updateTilt();
  }

  private tiltOff(): void {
    if (!this.tiltOn) return;
    const scene = this.stage.scene;
    const mesh = this.tiltMesh!;
    const idx = scene.getChildIndex(mesh);
    scene.removeChild(mesh);
    this.tiltHolder.removeChild(this.stage.world);
    scene.addChildAt(this.stage.world, idx);
    this.tiltOn = false;
    this.tiltPose = this.restPose();
  }

  private updateTilt(): void {
    if (!this.tiltOn || !this.tiltRT || !this.tiltMesh) return;
    this.stage.app.renderer.render({ container: this.tiltHolder, target: this.tiltRT, clear: true, clearColor: [0, 0, 0, 0] });
    const L = this.stage.layout;
    const t = this.tiltPose;
    const f = Math.max(L.w, L.h) * 1.25;
    const cx = Math.cos(t.rx), sx = Math.sin(t.rx);
    const cy = Math.cos(t.ry), sy = Math.sin(t.ry);
    const cz = Math.cos(t.rz), sz = Math.sin(t.rz);
    const out: number[] = [];
    for (const [x, y] of [[0, 0], [L.w, 0], [L.w, L.h], [0, L.h]]) {
      const X = x - t.px;
      const Y = y - t.py;
      const x1 = X * cz - Y * sz;
      const y1 = X * sz + Y * cz;
      const y2 = y1 * cx;
      const z2 = -y1 * sx;
      const x3 = x1 * cy + z2 * sy;
      const z3 = -x1 * sy + z2 * cy;
      const k = f / Math.max(f * 0.2, f + z3);
      out.push(t.tx + x3 * k * t.zoom, t.ty + y2 * k * t.zoom);
    }
    this.tiltMesh.setCorners(out[0], out[1], out[2], out[3], out[4], out[5], out[6], out[7]);
  }

  /** Lean the board back in 3D around a focus point. */
  async tiltIn(pose: Partial<TiltPose> & { focus?: Pt; at?: { x: number; y: number } }, dur = 600, ease: Ease = E.inOutCubic): Promise<void> {
    if (!this.on.camera) return;
    if (!this.tiltOn) this.tiltActivate();
    const L = this.stage.layout;
    const focus = pose.focus ?? { x: L.w / 2, y: L.h / 2 };
    const at = pose.at ?? { x: L.w / 2, y: L.h / 2 };
    const amt = 0.55 + 0.45 * this.I;
    const target: Record<string, number> = {
      rx: (pose.rx ?? 0.7) * amt,
      ry: (pose.ry ?? 0) * amt,
      rz: (pose.rz ?? 0) * amt,
      zoom: 1 + ((pose.zoom ?? 1.3) - 1) * amt,
      px: focus.x,
      py: focus.y,
      tx: at.x,
      ty: at.y,
    };
    // Move the pivot instantly to the focus while keeping the image still.
    if (Math.abs(this.tiltPose.rx) < 0.001 && Math.abs(this.tiltPose.rz) < 0.001 && Math.abs(this.tiltPose.zoom - 1) < 0.001) {
      this.tiltPose.px = this.tiltPose.tx = focus.x;
      this.tiltPose.py = this.tiltPose.ty = focus.y;
    }
    await clock.tween(this.tiltPose, target, dur, ease, { group: this.take('tilt') });
  }

  async tiltOut(dur = 450, ease: Ease = E.inOutCubic): Promise<void> {
    if (!this.tiltOn) return;
    const p = this.tiltPose;
    const group = this.take('tilt');
    await clock.tween(p, { rx: 0, ry: 0, rz: 0, zoom: 1, tx: p.px, ty: p.py }, dur, ease, { group });
    // A scene leaned the board again meanwhile: it stays in 3D.
    if (this.owns('tilt', group)) this.tiltOff();
  }

  // ------------------------------------------------------------------
  // Story cards (chapter / title / line)
  // ------------------------------------------------------------------

  storyCard(card: CardText, style: CardStyle = 'trailer', o: StoryCardOpts = {}): Promise<void> {
    return this.handOver((out) => this.runStoryCard(card, style, o, out));
  }

  private async runStoryCard(card: CardText, style: CardStyle, o: StoryCardOpts, handOver: () => void): Promise<void> {
    if (!this.on.captions || !card.title) return;
    const L = this.stage.layout;
    const S = Math.min(L.w, L.h) * (o.size ?? 1);
    // A portrait phone has no room for a card on one side: it is centered.
    const portrait = L.h > L.w * 1.05;
    const align = portrait ? 'center' : (o.align ?? 'center');
    const color = o.color ?? (style === 'manga' ? 0x0a0908 : C.bone);
    const accent = o.accent ?? (style === 'neon' ? C.cyan : style === 'manga' ? C.red : C.gold);
    const layer = new Container();
    layer.position.set(portrait || o.x === undefined ? L.w / 2 : o.x, o.y ?? L.h / 2);
    this.captionLayer.addChild(layer);
    const kill = () => !layer.destroyed && layer.destroy({ children: true });
    this.cleanups.add(kill);
    const anchorX = align === 'center' ? 0.5 : align === 'left' ? 0 : 1;
    const maxW = L.w * (align === 'center' ? (portrait ? 0.9 : 0.88) : 0.5);
    const titleFont: CaptionOpts['font'] = style === 'trailer' || style === 'noir' ? 'cinzel' : style === 'neon' ? 'bebas' : 'anton';
    const ratio = titleFont === 'cinzel' ? 0.78 : 0.56;
    let titleSize = this.fitSize(card.title, S * (style === 'trailer' || style === 'noir' ? 0.1 : 0.15), maxW, ratio);
    const strokeCol = style === 'manga' ? 0xffffff : 0x000000;
    const title = new Text({
      text: card.title,
      style: this.textStyle(titleFont, titleSize, color, {
        letterSpacing: titleSize * (style === 'trailer' ? 0.12 : 0.03),
        stroke: style === 'neon' ? undefined : { color: strokeCol, width: titleSize * (style === 'manga' ? 0.1 : 0.05), join: 'round' },
        dropShadow: style === 'neon' ? { color: accent, alpha: 0.9, blur: titleSize * 0.25, distance: 0, angle: 0 } : { color: 0x000000, alpha: 0.55, blur: titleSize * 0.15, distance: 0, angle: 0 },
        align: align === 'center' ? 'center' : align,
      } as any),
    });
    title.anchor.set(anchorX, 0.5);
    // The estimate above ignores letter spacing (wide in the Cinzel styles):
    // measure the title as it settles and shrink it to fit.
    if (style !== 'slam' && style !== 'manga') title.style.letterSpacing = titleSize * 0.12;
    titleSize *= this.shrinkToFit(title, maxW);
    // The tracking-in starts wide; not so wide that the title leaves the screen.
    const glyphs = Math.max(1, card.title.length);
    title.style.letterSpacing = 0;
    const bare = title.width;
    const trackFrom = Math.max(0.12, Math.min(0.45, (L.w * 0.98 - bare) / (glyphs * titleSize)));
    title.style.letterSpacing = titleSize * (style === 'trailer' ? 0.12 : 0.03);
    layer.addChild(title);
    let chapter: Text | null = null;
    if (card.chapter) {
      chapter = new Text({ text: card.chapter, style: this.textStyle('oswald', Math.max(13, S * 0.03), accent, { letterSpacing: S * 0.012, fontWeight: '600' } as any) });
      chapter.anchor.set(anchorX, 1);
      chapter.y = -title.height * 0.58;
      layer.addChild(chapter);
    }
    let line: Text | null = null;
    if (card.line) {
      const ls = this.fitSize(card.line, Math.max(14, S * 0.036), maxW, 0.5);
      line = new Text({ text: card.line, style: this.textStyle('oswald', ls, color, { letterSpacing: ls * 0.18, fontWeight: '500' } as any) });
      line.anchor.set(anchorX, 0);
      this.shrinkToFit(line, maxW);
      line.y = title.height * 0.56;
      layer.addChild(line);
    }
    let sub: Text | null = null;
    if (card.sub) {
      sub = new Text({ text: card.sub, style: this.textStyle('oswald', Math.max(12, S * 0.024), style === 'manga' ? 0x333333 : C.bone, { letterSpacing: S * 0.004, fontWeight: '300' } as any) });
      sub.anchor.set(anchorX, 0);
      this.shrinkToFit(sub, maxW);
      sub.y = title.height * 0.56 + (line ? line.height * 1.35 : 0);
      sub.alpha = 0.8;
      layer.addChild(sub);
    }
    const hold = o.hold ?? 900;
    const grow = Math.max(0.035, Math.min(0.07, hold * 0.00005));
    // The whole card stays on the screen, also when it has grown to its largest.
    const box = layer.getLocalBounds();
    const most = 1 + grow * 1.5;
    const end = Math.min(this.wordsEnd(layer.x + box.right * most), L.h - S * 0.035);
    layer.y = Math.min(layer.y, end - box.bottom * most);
    try {
      for (const t of [chapter, title, line, sub]) if (t) t.alpha = 0;
      if (chapter) void clock.anim(260, (k) => { if (!chapter!.destroyed) { chapter!.alpha = k; chapter!.style.letterSpacing = S * (0.03 - 0.018 * k); } }, E.outCubic);
      if (o.sfx !== false) this.sfx(style === 'manga' ? 'impact' : style === 'neon' ? 'zap' : 'boom', { gain: 0.6 });
      if (style === 'slam' || style === 'manga') {
        await clock.anim(140, (k) => {
          if (layer.destroyed) return;
          title.alpha = k;
          title.scale.set(2.4 - 1.4 * k);
        }, E.inQuad, { delay: chapter ? 120 : 0 });
        this.shake(0.45);
        this.kick(0, this.sq * 0.2);
      } else {
        await clock.anim(420, (k) => {
          if (layer.destroyed) return;
          title.alpha = k;
          title.style.letterSpacing = titleSize * (trackFrom - (trackFrom - 0.12) * E.outCubic(k));
        }, E.linear, { delay: chapter ? 140 : 0 });
      }
      if (line) void clock.anim(300, (k) => { if (!line!.destroyed) { line!.alpha = k; line!.x = (1 - k) * -S * 0.02; } }, E.outCubic);
      if (sub) void clock.anim(300, (k) => { if (!sub!.destroyed) sub!.alpha = 0.8 * k; }, E.outCubic, { delay: 160 });
      await clock.anim(hold, (k) => {
        if (!layer.destroyed) layer.scale.set(1 + grow * k);
      }, E.linear);
      this.leaving.add(kill);
      handOver();
      await clock.anim(260, (k) => {
        if (layer.destroyed) return;
        layer.alpha = 1 - k;
        layer.scale.set(1 + grow * (1 + k * 0.5));
      }, E.inQuad);
    } finally {
      this.cleanups.delete(kill);
      this.leaving.delete(kill);
      kill();
    }
  }
}
