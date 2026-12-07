/**
 * Glowing eyes. Every piece type gets one or two "eyes" in a spot that reads
 * as a face (the knight's eye, the holes or lobes of the king's crown, the
 * body of the queen's crown, the rook's windows, either side of the bishop's
 * cross, the pawn's head), measured per piece set. When they ignite, a round
 * glint with a soft halo and a small star flare sits in each eye, and the
 * same colored light falls onto the piece around them (pieceLightFilter), so
 * the glow lights the surface instead of floating on top of it.
 */
import { Container, Sprite, type Filter } from 'pixi.js';
import type { PieceType } from '../analysis/types.ts';
import { pieceLightFilter, uniforms } from './filters.ts';
import { laserTexture, pieceSideOf, radialTexture } from '../render/textures.ts';

/** Eye centers as fractions of the sprite box (x from the left, y from the top). */
export type Eye = [number, number];

const DEFAULT_EYES: Record<PieceType, Eye[]> = {
  k: [[0.36, 0.5], [0.64, 0.5]],
  q: [[0.41, 0.52], [0.59, 0.52]],
  r: [[0.41, 0.43], [0.59, 0.43]],
  b: [[0.42, 0.45], [0.58, 0.45]],
  n: [[0.32, 0.35]],
  p: [[0.46, 0.28], [0.54, 0.28]],
};

/**
 * Per-set positions, read off each set's artwork (white pieces; black ones
 * share the shapes). A set whose black pieces are drawn differently adds a
 * "<set>:b" entry for them.
 */
const SET_EYES: Record<string, Partial<Record<PieceType, Eye[]>>> = {
  cburnett: {
    k: [[0.32, 0.48], [0.68, 0.48]],
    q: [[0.41, 0.5], [0.59, 0.5]],
    r: [[0.41, 0.43], [0.59, 0.43]],
    b: [[0.41, 0.46], [0.59, 0.46]],
    n: [[0.318, 0.34]],
    p: [[0.455, 0.27], [0.545, 0.27]],
  },
  merida: {
    k: [[0.31, 0.48], [0.69, 0.48]],
    q: [[0.41, 0.5], [0.59, 0.5]],
    r: [[0.41, 0.45], [0.59, 0.45]],
    b: [[0.41, 0.49], [0.59, 0.49]],
    n: [[0.3, 0.37]],
    p: [[0.455, 0.25], [0.545, 0.25]],
  },
  chessnut: {
    k: [[0.39, 0.5], [0.61, 0.5]],
    q: [[0.42, 0.56], [0.58, 0.56]],
    r: [[0.41, 0.41], [0.59, 0.41]],
    b: [[0.42, 0.47], [0.58, 0.47]],
    n: [[0.31, 0.47]],
    p: [[0.46, 0.32], [0.56, 0.32]],
  },
  fantasy: {
    k: [[0.35, 0.54], [0.61, 0.54]],
    q: [[0.41, 0.6], [0.59, 0.6]],
    r: [[0.43, 0.43], [0.62, 0.43]],
    b: [[0.36, 0.56], [0.48, 0.56]],
    n: [[0.35, 0.36]],
    p: [[0.47, 0.36], [0.55, 0.36]],
  },
  spatial: {
    k: [[0.355, 0.53], [0.62, 0.53]],
    q: [[0.41, 0.63], [0.59, 0.63]],
    r: [[0.36, 0.24], [0.64, 0.24]],
    b: [[0.4, 0.55], [0.56, 0.52]],
    n: [[0.38, 0.33]],
    p: [[0.445, 0.4], [0.535, 0.4]],
  },
  celtic: {
    k: [[0.4, 0.47], [0.6, 0.47]],
    q: [[0.42, 0.5], [0.58, 0.5]],
    r: [[0.41, 0.39], [0.59, 0.39]],
    b: [[0.38, 0.41], [0.52, 0.41]],
    n: [[0.34, 0.33]],
    p: [[0.44, 0.32], [0.52, 0.32]],
  },
  firi: {
    k: [[0.47, 0.53], [0.57, 0.53]],
    q: [[0.41, 0.62], [0.59, 0.62]],
    r: [[0.43, 0.45], [0.57, 0.45]],
    b: [[0.42, 0.37], [0.58, 0.37]],
    n: [[0.355, 0.43]],
    p: [[0.46, 0.39], [0.54, 0.39]],
  },
  rhosgfx: {
    k: [[0.4, 0.5], [0.6, 0.5]],
    q: [[0.41, 0.46], [0.59, 0.46]],
    r: [[0.41, 0.48], [0.59, 0.48]],
    b: [[0.42, 0.37], [0.58, 0.37]],
    n: [[0.425, 0.355]],
    p: [[0.45, 0.42], [0.55, 0.42]],
  },
  // Christmas pixel art: white is the Ice Kingdom (King Frost, Snow Queen, ice
  // obelisk, icicle mage, ice horse, snowman) ...
  xmas: {
    k: [[0.462, 0.343], [0.564, 0.343]],
    q: [[0.487, 0.394], [0.538, 0.394]],
    r: [[0.462, 0.446], [0.538, 0.446]],
    b: [[0.449, 0.471], [0.5, 0.471]],
    n: [[0.449, 0.42]],
    p: [[0.449, 0.523], [0.526, 0.523]],
  },
  // ... and black is Santa and friends (Santa, angel, chimney, elf, reindeer,
  // gingerbread man), with faces in other places.
  'xmas:b': {
    k: [[0.462, 0.369], [0.564, 0.369]],
    q: [[0.487, 0.317], [0.538, 0.317]],
    r: [[0.449, 0.471], [0.551, 0.471]],
    b: [[0.397, 0.471], [0.449, 0.471]],
    n: [[0.5, 0.42]],
    p: [[0.462, 0.42], [0.564, 0.42]],
  },
};

export function eyePoints(set: string, type: PieceType, side?: 'w' | 'b'): Eye[] {
  return (side === 'b' ? SET_EYES[`${set}:b`]?.[type] : undefined) ?? SET_EYES[set]?.[type] ?? DEFAULT_EYES[type];
}

/** One eye glint: white-hot core, colored halo, a short four-point star (no long streak). */
export function makeGlint(color: number, size: number): Container {
  const g = new Container();
  const halo = new Sprite(radialTexture(128, 0, 2.2));
  halo.anchor.set(0.5);
  halo.blendMode = 'add';
  halo.tint = color;
  halo.width = halo.height = size * 3.4;
  halo.label = 'halo';
  const bloom = new Sprite(radialTexture(128, 0, 1.4));
  bloom.anchor.set(0.5);
  bloom.blendMode = 'add';
  bloom.tint = color;
  bloom.alpha = 0.35;
  bloom.width = bloom.height = size * 7;
  bloom.label = 'bloom';
  const star = new Container();
  star.label = 'star';
  for (let i = 0; i < 4; i++) {
    const s = new Sprite(laserTexture());
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.tint = i % 2 === 0 ? 0xffffff : color;
    const long = i < 2;
    s.width = size * (long ? 2.9 : 1.7);
    s.height = size * (long ? 0.2 : 0.14);
    s.alpha = long ? 0.55 : 0.32;
    s.rotation = (i * Math.PI) / 2 + (long ? 0 : Math.PI / 4);
    star.addChild(s);
  }
  const core = new Sprite(radialTexture(64, 0.3, 1));
  core.anchor.set(0.5);
  core.blendMode = 'add';
  core.tint = 0xffffff;
  core.width = core.height = size;
  core.label = 'core';
  g.addChild(bloom, halo, star, core);
  return g;
}

/**
 * Eyes and eye-light for one sprite. Call update() every frame with the
 * intensity (0 = off, 1 = full); the glints follow the sprite wherever it is
 * (scaled, mirrored, rotated) and the light rides along.
 */
export class EyeRig {
  readonly glints: Container[] = [];
  readonly light: Filter;
  private eyes: Eye[];
  private seed = Math.random() * 10;

  constructor(
    private parent: Container,
    private hero: Sprite,
    set: string,
    type: PieceType,
    private color: number,
    /** Glint core size in parent pixels. */
    private size: number,
    /** first: light before the sprite's other filters (under an outline glow). */
    opts: { ambient?: number; radius?: number; first?: boolean } = {},
  ) {
    this.eyes = eyePoints(set, type, pieceSideOf(hero.texture));
    for (let i = 0; i < this.eyes.length; i++) {
      const g = makeGlint(color, size);
      g.alpha = 0;
      this.glints.push(g);
      parent.addChild(g);
    }
    this.light = pieceLightFilter();
    const u = uniforms(this.light);
    u.uColor = new Float32Array([((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255]);
    u.uAmbient = opts.ambient ?? 0;
    (this as any)._radiusK = opts.radius ?? 1;
    const prev = (hero.filters as Filter[] | null) ?? [];
    hero.filters = opts.first ? [this.light, ...prev] : [...prev, this.light];
  }

  /** Global position of eye `i`. */
  eyeGlobal(i: number): { x: number; y: number } {
    const [ex, ey] = this.eyes[i];
    const t = this.hero.texture;
    const ax = this.hero.anchor.x;
    const ay = this.hero.anchor.y;
    return this.hero.toGlobal({ x: (ex - ax) * t.width, y: (ey - ay) * t.height });
  }

  update(intensity: number, timeSec: number): void {
    if (this.hero.destroyed) return;
    const flicker = 1 + Math.sin(timeSec * 23 + this.seed) * 0.06 + Math.sin(timeSec * 7.1 + this.seed * 2) * 0.05;
    const k = Math.max(0, intensity) * flicker;
    // Sprite height in global pixels (whatever the scale, mirroring or camera zoom).
    const t = this.hero.texture;
    const top = this.hero.toGlobal({ x: 0, y: -this.hero.anchor.y * t.height });
    const bot = this.hero.toGlobal({ x: 0, y: (1 - this.hero.anchor.y) * t.height });
    const heroPx = Math.hypot(bot.x - top.x, bot.y - top.y);
    // A glint never outgrows the face it sits in: callers size it from the
    // screen height, which on a portrait phone is large next to a hero sized
    // to the narrow width (the eyes turned into headlights).
    const wt = this.parent.worldTransform;
    const scale = Math.hypot(wt.a, wt.b) || 1;
    const fit = Math.min(1, (heroPx * 0.075) / Math.max(1e-3, this.size * scale));
    const lamps: { x: number; y: number }[] = [];
    this.glints.forEach((g, i) => {
      const p = this.eyeGlobal(i);
      lamps.push(p);
      const local = this.parent.toLocal(p);
      g.position.set(local.x, local.y);
      g.alpha = Math.min(1, k);
      g.scale.set((0.75 + 0.35 * Math.min(1.3, k)) * fit);
      const star = g.getChildByLabel('star');
      if (star) star.rotation = Math.sin(timeSec * 0.9 + i) * 0.18;
    });
    const u = uniforms(this.light);
    // A lamp in each eye, hanging a little in front of the surface (uHeight).
    if (lamps.length) {
      u.uLight = new Float32Array([lamps[0].x, lamps[0].y]);
      const l2 = lamps[1] ?? lamps[0];
      u.uLight2 = new Float32Array([l2.x, l2.y]);
      u.uTwo = lamps.length > 1 ? 1 : 0;
    }
    u.uRadius = Math.max(6, heroPx * 0.17 * ((this as any)._radiusK ?? 1));
    u.uHeight = Math.max(5, heroPx * 0.07);
    u.uBevel = Math.max(2, heroPx * 0.03);
    u.uIntensity = Math.min(1.3, k);
  }

  destroy(): void {
    for (const g of this.glints) if (!g.destroyed) g.destroy({ children: true });
    this.glints.length = 0;
    if (this.hero.destroyed) return;
    const rest = ((this.hero.filters as Filter[] | null) ?? []).filter((f) => f !== this.light);
    this.hero.filters = rest.length ? rest : null;
  }
}
