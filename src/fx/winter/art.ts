/**
 * Procedural art for the New Year season: snowflake atlas, the winter night
 * backdrop, C9 glass bulbs for the frame lights, holly with fir sprigs, and
 * the snow caps that sit on top of each piece's silhouette. Everything is
 * drawn with canvas 2D and cached.
 */
import { CanvasSource, Rectangle, Texture } from 'pixi.js';

const cache = new Map<string, Texture>();

function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const hit = cache.get(key);
  if (hit && !hit.destroyed) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = Texture.from(c);
  cache.set(key, t);
  return t;
}

/** Seeded random for stable procedural art. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export type FlakeShape = 'dot' | 'crystal' | 'bokeh' | 'glint' | 'puff';

export interface FlakeAtlas {
  source: Texture;
  frames: Record<FlakeShape, Texture>;
}

let atlas: FlakeAtlas | null = null;

/** All snow shapes in one texture (a ParticleContainer needs a single source). */
export function flakeAtlas(): FlakeAtlas {
  if (atlas) return atlas;
  const cell = 64;
  const shapes: FlakeShape[] = ['dot', 'crystal', 'bokeh', 'glint', 'puff'];
  const c = document.createElement('canvas');
  c.width = cell * shapes.length;
  c.height = cell;
  const ctx = c.getContext('2d')!;
  shapes.forEach((shape, i) => {
    const cx = i * cell + cell / 2;
    const cy = cell / 2;
    ctx.save();
    switch (shape) {
      case 'dot': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 12);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'crystal': {
        // A six-armed dendrite with side branches and a soft core.
        ctx.translate(cx, cy);
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          ctx.save();
          ctx.rotate((k / 6) * Math.PI * 2);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -26);
          ctx.stroke();
          ctx.lineWidth = 1.8;
          for (const [y, l] of [[-10, 7], [-17, 6], [-22, 4]] as const) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(-l, y - l * 0.8);
            ctx.moveTo(0, y);
            ctx.lineTo(l, y - l * 0.8);
            ctx.stroke();
          }
          ctx.restore();
        }
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 9);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'bokeh': {
        // An out-of-focus flake near the lens: flat disc, brighter rim.
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 30);
        g.addColorStop(0, 'rgba(255,255,255,0.42)');
        g.addColorStop(0.78, 'rgba(255,255,255,0.5)');
        g.addColorStop(0.9, 'rgba(255,255,255,0.75)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 30, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'glint': {
        // A four-point sparkle (sun on snow crystals).
        ctx.translate(cx, cy);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 28);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const r = k % 2 === 0 ? 28 : 3;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'puff': {
        // Powder snow kicked up: a lumpy soft cloud.
        const R = rng(11);
        for (let k = 0; k < 9; k++) {
          const ox = cx + (R() - 0.5) * 26;
          const oy = cy + (R() - 0.5) * 26;
          const rr = 10 + R() * 9;
          const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, rr);
          g.addColorStop(0, 'rgba(255,255,255,0.55)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(ox - rr, oy - rr, rr * 2, rr * 2);
        }
        break;
      }
    }
    ctx.restore();
  });
  const source = Texture.from(c);
  const frames = {} as Record<FlakeShape, Texture>;
  shapes.forEach((s, i) => {
    frames[s] = new Texture({ source: source.source, frame: new Rectangle(i * cell, 0, cell, cell) });
  });
  atlas = { source, frames };
  return atlas;
}

/** Winter night behind the board: deep blue, a cold moonlit haze, pines on the horizon. */
export function winterBackdrop(): Texture {
  return canvasTex('winter-backdrop', 1024, 1024, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 1024);
    sky.addColorStop(0, '#060a16');
    sky.addColorStop(0.55, '#0b1426');
    sky.addColorStop(1, '#101a2c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1024, 1024);
    const haze = ctx.createRadialGradient(512, 430, 30, 512, 500, 700);
    haze.addColorStop(0, 'rgba(70,96,140,0.5)');
    haze.addColorStop(0.5, 'rgba(26,40,66,0.45)');
    haze.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, 1024, 1024);
    // Faint stars in the upper sky.
    const R = rng(29);
    for (let i = 0; i < 140; i++) {
      const x = R() * 1024;
      const y = R() * 560;
      const a = 0.15 + R() * 0.45;
      ctx.fillStyle = `rgba(220,232,255,${a.toFixed(2)})`;
      ctx.fillRect(x, y, R() < 0.12 ? 2 : 1, R() < 0.12 ? 2 : 1);
    }
    // Two rows of pines on snowy hills, far (lighter) and near (darker).
    const hills = (base: number, amp: number, fill: string, snow: string, pines: number, ph: number, seed: number) => {
      const P = rng(seed);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, 1024);
      for (let x = 0; x <= 1024; x += 16) ctx.lineTo(x, base - Math.sin(x / 170 + ph) * amp - Math.sin(x / 61 + ph * 2) * amp * 0.25);
      ctx.lineTo(1024, 1024);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < pines; i++) {
        const x = P() * 1024;
        const gy = base - Math.sin(x / 170 + ph) * amp - Math.sin(x / 61 + ph * 2) * amp * 0.25;
        const hgt = 34 + P() * 60;
        const w = hgt * 0.42;
        ctx.fillStyle = fill;
        for (let tier = 0; tier < 3; tier++) {
          const ty = gy - hgt * (0.25 + tier * 0.28);
          const tw = w * (1 - tier * 0.25);
          ctx.beginPath();
          ctx.moveTo(x, ty - hgt * 0.34);
          ctx.lineTo(x + tw / 2, ty + hgt * 0.1);
          ctx.lineTo(x - tw / 2, ty + hgt * 0.1);
          ctx.closePath();
          ctx.fill();
          // Snow lying on each tier.
          ctx.fillStyle = snow;
          ctx.beginPath();
          ctx.moveTo(x, ty - hgt * 0.34);
          ctx.lineTo(x + tw * 0.22, ty - hgt * 0.12);
          ctx.lineTo(x - tw * 0.22, ty - hgt * 0.12);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = fill;
        }
        ctx.fillRect(x - 2, gy - hgt * 0.1, 4, hgt * 0.12);
      }
      // Snow catching the light along the hill crest.
      ctx.strokeStyle = snow;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= 1024; x += 16) {
        const y = base - Math.sin(x / 170 + ph) * amp - Math.sin(x / 61 + ph * 2) * amp * 0.25;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    hills(860, 22, '#0d1626', 'rgba(150,175,215,0.16)', 26, 0.4, 3);
    hills(940, 30, '#080d18', 'rgba(170,195,235,0.2)', 18, 2.2, 5);
    // Darken the very edges so the board stays the brightest thing.
    const vig = ctx.createRadialGradient(512, 512, 300, 512, 512, 760);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 1024, 1024);
  });
}

type RGB = readonly [number, number, number];

const rgbaOf = (c: RGB, a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

/** Colors of the frame lights: the halo tint, and the glass unlit (deep), lit, and at its hot core. */
export interface BulbColor {
  halo: number;
  deep: RGB;
  glass: RGB;
  core: RGB;
}

export const BULB_COLORS: BulbColor[] = [
  { halo: 0xff3b30, deep: [86, 4, 8], glass: [255, 46, 38], core: [255, 222, 206] },
  { halo: 0xffc93c, deep: [98, 54, 4], glass: [255, 178, 34], core: [255, 244, 212] },
  { halo: 0x34c759, deep: [4, 58, 22], glass: [40, 214, 96], core: [218, 255, 226] },
  { halo: 0x3d8bff, deep: [8, 24, 98], glass: [64, 136, 255], core: [218, 232, 255] },
  { halo: 0xff6fcf, deep: [90, 8, 60], glass: [255, 96, 204], core: [255, 224, 246] },
  { halo: 0xfff1c9, deep: [72, 66, 56], glass: [255, 234, 186], core: [255, 252, 240] },
];

const BULB_W = 64;
const BULB_H = 128;
/** A C9 bulb's glass in its 64x128 cell: from the brass base (y 33) to the pointed tip (y 123). */
const C9_GLASS = 'M 21 33 C 12 44 8 62 12 79 C 16 96 26 112 32 123 C 38 112 48 96 52 79 C 56 62 52 44 43 33 Z';

/** The bulb unlit: wire clip, ribbed green socket, brass base, dark colored glass with its reflections. */
function drawBulbUnlit(ctx: CanvasRenderingContext2D, c: BulbColor): void {
  ctx.fillStyle = '#0a140d';
  ctx.beginPath();
  ctx.rect(25, 1, 14, 8);
  ctx.fill();
  const sg = ctx.createLinearGradient(20, 0, 44, 0);
  sg.addColorStop(0, '#050d07');
  sg.addColorStop(0.3, '#2c5a37');
  sg.addColorStop(0.52, '#1a3d26');
  sg.addColorStop(1, '#030805');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(21, 6);
  ctx.lineTo(43, 6);
  ctx.lineTo(42, 30);
  ctx.lineTo(22, 30);
  ctx.closePath();
  ctx.fill();
  for (const y of [11, 16, 21, 26]) {
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(21.5, y, 21, 1.4);
    ctx.fillStyle = 'rgba(130,180,140,0.14)';
    ctx.fillRect(21.5, y + 1.4, 21, 0.8);
  }
  const bg = ctx.createLinearGradient(22, 0, 42, 0);
  bg.addColorStop(0, '#3b2a0b');
  bg.addColorStop(0.35, '#dcc078');
  bg.addColorStop(0.6, '#8e6d22');
  bg.addColorStop(1, '#2a1d06');
  ctx.fillStyle = bg;
  ctx.fillRect(22.5, 29, 19, 6);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(22.5, 30.8, 19, 0.9);
  ctx.fillRect(22.5, 32.8, 19, 0.9);
  // Glass: thick colored glass is darker at its edges.
  const glass = new Path2D(C9_GLASS);
  const gg = ctx.createLinearGradient(8, 0, 56, 0);
  gg.addColorStop(0, rgbaOf(mixRgb(c.deep, [0, 0, 0], 0.45), 0.97));
  gg.addColorStop(0.25, rgbaOf(c.deep, 0.95));
  gg.addColorStop(0.45, rgbaOf(mixRgb(c.deep, c.glass, 0.35), 0.93));
  gg.addColorStop(0.72, rgbaOf(c.deep, 0.95));
  gg.addColorStop(1, rgbaOf(mixRgb(c.deep, [0, 0, 0], 0.5), 0.97));
  ctx.fillStyle = gg;
  ctx.fill(glass);
  ctx.save();
  ctx.clip(glass);
  const amb = ctx.createRadialGradient(30, 84, 0, 30, 84, 30);
  amb.addColorStop(0, rgbaOf(c.glass, 0.22));
  amb.addColorStop(1, rgbaOf(c.glass, 0));
  ctx.fillStyle = amb;
  ctx.fillRect(0, 30, BULB_W, 98);
  const neck = ctx.createLinearGradient(0, 33, 0, 46);
  neck.addColorStop(0, 'rgba(0,0,0,0.45)');
  neck.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = neck;
  ctx.fillRect(0, 30, BULB_W, 18);
  const tip = ctx.createRadialGradient(33, 112, 0, 33, 112, 10);
  tip.addColorStop(0, rgbaOf(mixRgb(c.glass, [255, 255, 255], 0.3), 0.25));
  tip.addColorStop(1, rgbaOf(c.glass, 0));
  ctx.fillStyle = tip;
  ctx.fillRect(18, 100, 30, 24);
  ctx.restore();
  // Reflections: a long soft streak down the left side with a crisp core, small glints.
  ctx.lineCap = 'round';
  for (const [w, a] of [
    [7, 0.07],
    [4.5, 0.12],
    [2.2, 0.32],
    [1, 0.75],
  ] as const) {
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(19, 46);
    ctx.quadraticCurveTo(12.5, 66, 19, 95);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(44.5, 58, 1.6, 5, 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.arc(35, 112, 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1.2;
  ctx.stroke(glass);
}

/** The light the bulb gives off (drawn additively over the unlit bulb): white-hot core, colored glass, bright tip. */
function drawBulbLit(ctx: CanvasRenderingContext2D, c: BulbColor): void {
  const glass = new Path2D(C9_GLASS);
  ctx.save();
  ctx.clip(glass);
  const g = ctx.createRadialGradient(32, 76, 0, 32, 76, 50);
  g.addColorStop(0, rgbaOf(c.core, 1));
  g.addColorStop(0.2, rgbaOf(mixRgb(c.glass, c.core, 0.4), 1));
  g.addColorStop(0.5, rgbaOf(c.glass, 1));
  g.addColorStop(0.8, rgbaOf(c.glass, 0.75));
  g.addColorStop(1, rgbaOf(c.glass, 0.45));
  ctx.fillStyle = g;
  ctx.fillRect(0, 30, BULB_W, 98);
  const tip = ctx.createRadialGradient(32, 113, 0, 32, 113, 12);
  tip.addColorStop(0, rgbaOf(c.core, 0.55));
  tip.addColorStop(1, rgbaOf(c.core, 0));
  ctx.fillStyle = tip;
  ctx.fillRect(16, 100, 32, 26);
  // Less light comes through the thick glass at the neck.
  ctx.globalCompositeOperation = 'destination-out';
  const neck = ctx.createLinearGradient(0, 33, 0, 50);
  neck.addColorStop(0, 'rgba(0,0,0,0.65)');
  neck.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = neck;
  ctx.fillRect(0, 30, BULB_W, 22);
  ctx.restore();
}

export interface BulbTextures {
  /** Per BULB_COLORS entry: the bulb unlit (draw normally). */
  unlit: Texture[];
  /** Per BULB_COLORS entry: the light it gives off (draw additively, alpha = brightness). */
  lit: Texture[];
}

let bulbs: BulbTextures | null = null;

/** C9 glass bulbs for the frame lights, all in one mipmapped atlas (they are drawn small). */
export function bulbTextures(): BulbTextures {
  if (bulbs && !bulbs.unlit[0].source.destroyed) return bulbs;
  const cols = 4;
  const n = BULB_COLORS.length;
  const c = document.createElement('canvas');
  // Power-of-two sides, so mipmaps are made under WebGL 1 too.
  c.width = BULB_W * cols;
  c.height = BULB_H * 2 ** Math.ceil(Math.log2(Math.ceil((n * 2) / cols)));
  const ctx = c.getContext('2d')!;
  const cell = (i: number, draw: () => void) => {
    ctx.save();
    ctx.translate((i % cols) * BULB_W, Math.floor(i / cols) * BULB_H);
    ctx.beginPath();
    ctx.rect(0, 0, BULB_W, BULB_H);
    ctx.clip();
    draw();
    ctx.restore();
  };
  BULB_COLORS.forEach((col, i) => {
    cell(i, () => drawBulbUnlit(ctx, col));
    cell(n + i, () => drawBulbLit(ctx, col));
  });
  const source = new CanvasSource({ resource: c, autoGenerateMipmaps: true });
  const frame = (i: number) => new Texture({ source, frame: new Rectangle((i % cols) * BULB_W, Math.floor(i / cols) * BULB_H, BULB_W, BULB_H) });
  bulbs = { unlit: BULB_COLORS.map((_, i) => frame(i)), lit: BULB_COLORS.map((_, i) => frame(n + i)) };
  return bulbs;
}

/** A fir sprig: a woody twig with needles in four tones, shaded ones underneath. */
function pineSprig(ctx: CanvasRenderingContext2D, R: () => number, rot: number, len: number): void {
  ctx.save();
  ctx.rotate(rot);
  ctx.lineCap = 'round';
  const bend = (R() - 0.5) * 30;
  const at = (t: number): [number, number] => [bend * t * t, -len * t];
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 5;
  ctx.strokeStyle = '#3a2816';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  for (let t = 0; t <= 1.0001; t += 0.1) {
    const [x, y] = at(t);
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowColor = 'rgba(0,0,0,0)';
  const tones = ['#071d0f', '#123a20', '#21562f', '#3a7a4a', '#5f9c68'];
  const needles: number[][] = tones.map(() => []);
  for (let t = 0.03; t < 1.02; t += 0.016) {
    const [x, y] = at(Math.min(1, t));
    const dir = Math.atan2(-len, 2 * bend * t);
    const side = R() < 0.5 ? -1 : 1;
    const a = dir + side * (0.55 + R() * 0.75);
    const nl = (24 - 9 * t) * (0.75 + R() * 0.45);
    // Needles pointing up face the light.
    const lum = 0.45 + 0.3 * -Math.sin(a) + (R() - 0.5) * 0.5;
    needles[Math.max(0, Math.min(tones.length - 1, Math.floor(lum * tones.length)))].push(x, y, x + Math.cos(a) * nl, y + Math.sin(a) * nl);
  }
  needles.forEach((list, i) => {
    ctx.strokeStyle = tones[i];
    ctx.lineWidth = i < 2 ? 2.8 : 2.2;
    ctx.beginPath();
    for (let k = 0; k < list.length; k += 4) {
      ctx.moveTo(list[k], list[k + 1]);
      ctx.lineTo(list[k + 2], list[k + 3]);
    }
    ctx.stroke();
  });
  ctx.restore();
}

/**
 * A holly leaf from the origin along rot: a spiny margin with concave
 * scallops between the spines, folded along a pale midrib (one half facing
 * the light), wavy and glossy, with fine veins and sharp yellowish spine tips.
 */
function hollyLeaf(ctx: CanvasRenderingContext2D, R: () => number, rot: number, len: number, flip: 1 | -1): void {
  ctx.save();
  ctx.rotate(rot);
  ctx.lineCap = 'round';
  // Petiole.
  ctx.strokeStyle = '#3f5c24';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(0, -16);
  ctx.stroke();
  ctx.translate(0, -12);
  const W = len * 0.22;
  const hw = (t: number) => W * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.75);
  const sides = [1, -1].map((s) => ({
    s,
    t: [0.2, 0.4, 0.6, 0.79].map((t) => t + (R() - 0.5) * 0.05 + (s < 0 ? 0.03 : 0)),
    out: [0, 1, 2, 3].map(() => W * (0.15 + R() * 0.1)),
  }));
  const spine = (sd: (typeof sides)[number], i: number): [number, number] => [sd.s * (hw(sd.t[i]) + sd.out[i]), -len * (sd.t[i] + 0.03)];
  const tipY = -len * 1.05;
  const leaf = new Path2D();
  const [rs, ls] = sides;
  leaf.moveTo(0, 0);
  let p = spine(rs, 0);
  leaf.quadraticCurveTo(hw(0.07) * 1.4, -len * 0.06, p[0], p[1]);
  for (let i = 1; i < 4; i++) {
    const m = (rs.t[i - 1] + rs.t[i]) / 2;
    p = spine(rs, i);
    leaf.quadraticCurveTo(hw(m) * 0.58, -len * m, p[0], p[1]);
  }
  leaf.quadraticCurveTo(hw(0.9) * 0.6, -len * 0.92, 0, tipY);
  p = spine(ls, 3);
  leaf.quadraticCurveTo(-hw(0.9) * 0.6, -len * 0.92, p[0], p[1]);
  for (let i = 3; i > 0; i--) {
    const m = (ls.t[i - 1] + ls.t[i]) / 2;
    p = spine(ls, i - 1);
    leaf.quadraticCurveTo(-hw(m) * 0.58, -len * m, p[0], p[1]);
  }
  leaf.quadraticCurveTo(-hw(0.07) * 1.4, -len * 0.06, 0, 0);
  leaf.closePath();
  // Shadow on whatever lies beneath.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#0e3a18';
  ctx.fill(leaf);
  ctx.restore();
  // Folded along the midrib: one half lit, the other in shade.
  const g = ctx.createLinearGradient(-W * flip, 0, W * flip, 0);
  g.addColorStop(0, '#2f7c3b');
  g.addColorStop(0.47, '#1d6530');
  g.addColorStop(0.53, '#0f4520');
  g.addColorStop(1, '#09301a');
  ctx.fillStyle = g;
  ctx.fill(leaf);
  ctx.save();
  ctx.clip(leaf);
  // Wavy blade: between the spines it bulges toward the light or dips away, in turn.
  for (const sd of sides) {
    for (let i = 0; i < 4; i++) {
      const m = i === 0 ? sd.t[0] * 0.55 : (sd.t[i - 1] + sd.t[i]) / 2;
      const x = sd.s * hw(m) * 0.62;
      const y = -len * m;
      const bulge = (i + (sd.s > 0 ? 0 : 1)) % 2 === 0;
      const bg = ctx.createRadialGradient(x, y, 0, x, y, W * 0.6);
      bg.addColorStop(0, bulge ? 'rgba(176,232,150,0.17)' : 'rgba(0,16,6,0.3)');
      bg.addColorStop(1, bulge ? 'rgba(176,232,150,0)' : 'rgba(0,16,6,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(x - W, y - W, W * 2, W * 2);
    }
  }
  // Gloss: a broad soft reflection along the lit half, and a few sharp ones.
  const lx = -flip * W * 0.36;
  for (const [w, a] of [
    [W * 0.5, 0.06],
    [W * 0.3, 0.09],
    [W * 0.12, 0.16],
  ] as const) {
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(lx * 0.7, -len * 0.14);
    ctx.quadraticCurveTo(lx * 1.25, -len * 0.5, lx * 0.55, -len * 0.86);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  for (const t of [0.3, 0.52, 0.7]) {
    ctx.beginPath();
    ctx.ellipse(lx * (1.1 - t * 0.5), -len * t, W * 0.05, W * 0.16, 0.1 * flip, 0, Math.PI * 2);
    ctx.fill();
  }
  // Veins toward the spines, then the pale midrib.
  ctx.strokeStyle = 'rgba(176,218,124,0.26)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (const sd of sides) {
    for (let i = 0; i < 4; i++) {
      const t = sd.t[i];
      ctx.moveTo(0, -len * (t - 0.08));
      ctx.quadraticCurveTo(sd.s * hw(t) * 0.4, -len * (t - 0.01), sd.s * hw(t) * 0.86, -len * (t + 0.025));
    }
  }
  ctx.stroke();
  const mg = ctx.createLinearGradient(0, 0, 0, -len);
  mg.addColorStop(0, 'rgba(196,220,128,0.85)');
  mg.addColorStop(1, 'rgba(150,190,100,0.55)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.moveTo(-1.9, 0);
  ctx.lineTo(-0.4, -len * 0.98);
  ctx.lineTo(0.4, -len * 0.98);
  ctx.lineTo(1.9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // A slightly thickened, paler margin with a dark edge.
  ctx.strokeStyle = 'rgba(150,200,100,0.34)';
  ctx.lineWidth = 2.2;
  ctx.stroke(leaf);
  ctx.strokeStyle = 'rgba(2,16,6,0.55)';
  ctx.lineWidth = 0.9;
  ctx.stroke(leaf);
  ctx.fillStyle = 'rgba(214,192,120,0.9)';
  for (const sd of sides) {
    for (let i = 0; i < 4; i++) {
      const [x, y] = spine(sd, i);
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.beginPath();
  ctx.arc(0, tipY, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A glossy holly berry: deep red, a window highlight, bounce light below, a dark blossom end. */
function hollyBerry(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = r * 0.7;
  ctx.shadowOffsetX = r * 0.12;
  ctx.shadowOffsetY = r * 0.3;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, '#ff7a6a');
  g.addColorStop(0.3, '#e0141c');
  g.addColorStop(0.75, '#9a040b');
  g.addColorStop(1, '#4a0005');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  const b = ctx.createRadialGradient(x + r * 0.25, y + r * 0.55, 0, x + r * 0.25, y + r * 0.55, r * 0.6);
  b.addColorStop(0, 'rgba(255,84,70,0.35)');
  b.addColorStop(1, 'rgba(255,84,70,0)');
  ctx.fillStyle = b;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
  const s = ctx.createRadialGradient(x - r * 0.36, y - r * 0.4, 0, x - r * 0.36, y - r * 0.4, r * 0.34);
  s.addColorStop(0, 'rgba(255,255,255,0.5)');
  s.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = s;
  ctx.fillRect(x - r, y - r, r, r);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(x - r * 0.38, y - r * 0.42, r * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(40,6,4,0.85)';
  ctx.beginPath();
  ctx.arc(x + r * 0.3, y + r * 0.32, r * 0.1, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Holly for a corner of the frame: two fir sprigs, four spiny leaves fanned
 * out from the center ("up" in the texture points away from the board) and
 * a cluster of berries. Mipmapped, since it is drawn well below its size.
 */
export function hollyTexture(): Texture {
  const key = 'xmas-holly-2';
  const hit = cache.get(key);
  if (hit && !hit.destroyed) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  const R = rng(1224);
  ctx.translate(256, 256);
  pineSprig(ctx, R, -0.95, 224);
  pineSprig(ctx, R, 1.05, 214);
  pineSprig(ctx, R, 0.06, 196);
  hollyLeaf(ctx, R, -1.6, 166, 1);
  hollyLeaf(ctx, R, 1.5, 158, -1);
  hollyLeaf(ctx, R, -0.6, 198, 1);
  hollyLeaf(ctx, R, 0.5, 190, -1);
  for (const [x, y, r] of [
    [13, -22, 19],
    [-16, -15, 20],
    [24, 3, 18],
    [-27, 9, 17],
    [-2, 6, 22],
  ] as const) {
    hollyBerry(ctx, x, y, r);
  }
  const t = new Texture({ source: new CanvasSource({ resource: c, autoGenerateMipmaps: true }) });
  cache.set(key, t);
  return t;
}

/**
 * Snow lying on top of a piece: for every column of the piece's silhouette,
 * a layer of snow that sits on the topmost surface. Flat tops (a rook's
 * battlements, a king's cross bar) hold a thick layer, steep slopes little.
 * Returns a transparent texture of the same size as the piece texture.
 */
export function snowCapCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const n = src.width;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const out = document.createElement('canvas');
  out.width = out.height = n;
  if (!sctx) return out;
  const a = sctx.getImageData(0, 0, n, n).data;
  const top = new Float32Array(n).fill(-1);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      if (a[(y * n + x) * 4 + 3] > 90) {
        top[x] = y;
        break;
      }
    }
  }
  // Smooth the contour a little so the snow line is soft.
  const sm = new Float32Array(n).fill(-1);
  const k = Math.max(1, Math.round(n / 96));
  for (let x = 0; x < n; x++) {
    if (top[x] < 0) continue;
    let s = 0;
    let c = 0;
    for (let d = -k; d <= k; d++) {
      const v = top[x + d];
      if (v !== undefined && v >= 0) {
        s += v;
        c++;
      }
    }
    sm[x] = s / c;
  }
  const ctx = out.getContext('2d')!;
  const base = n * 0.045;
  const R = rng(n);
  ctx.fillStyle = '#ffffff';
  for (let x = 0; x < n; x++) {
    const y = sm[x];
    if (y < 0) continue;
    const l = sm[x - 2] >= 0 ? sm[x - 2] : y;
    const r = sm[x + 2] >= 0 ? sm[x + 2] : y;
    const slope = Math.abs(r - l) / 4;
    const hold = Math.max(0, 1 - slope * 0.9);
    if (hold <= 0.05) continue;
    const thick = base * hold * (0.85 + R() * 0.3);
    // Most of the layer rises above the surface; a little overlaps it.
    ctx.fillRect(x, y - thick * 0.7, 1, thick);
  }
  // Soften, then shade: bright top, cool blue underside, a few sparkles.
  const soft = document.createElement('canvas');
  soft.width = soft.height = n;
  const sc = soft.getContext('2d')!;
  sc.filter = `blur(${Math.max(0.6, n / 220).toFixed(2)}px)`;
  sc.drawImage(out, 0, 0);
  sc.filter = 'none';
  // Crisp the soft edge back up a bit by drawing it twice.
  sc.drawImage(soft, 0, 0);
  sc.globalCompositeOperation = 'source-atop';
  const g = sc.createLinearGradient(0, 0, 0, n);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, '#eef4ff');
  g.addColorStop(1, '#c9d9ef');
  sc.fillStyle = g;
  sc.fillRect(0, 0, n, n);
  // Cool shadow along the lower edge of the layer.
  for (let x = 0; x < n; x++) {
    const y = sm[x];
    if (y < 0) continue;
    sc.fillStyle = 'rgba(120,150,200,0.45)';
    sc.fillRect(x, y + base * 0.12, 1, base * 0.25);
  }
  sc.fillStyle = 'rgba(255,255,255,1)';
  for (let i = 0; i < n / 10; i++) {
    const x = Math.floor(R() * n);
    const y = sm[x];
    if (y < 0) continue;
    sc.fillRect(x, y - base * 0.5 + R() * base * 0.3, Math.max(1, n / 170), Math.max(1, n / 170));
  }
  sc.globalCompositeOperation = 'source-over';
  return soft;
}

/** Smooth value noise in [0, 1] on a grid (for drift patterns in the board snow). */
export function valueNoise(w: number, h: number, scale: number, seed: number): Float32Array {
  const R = rng(seed);
  const gw = Math.ceil(w / scale) + 2;
  const gh = Math.ceil(h / scale) + 2;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = R();
  const out = new Float32Array(w * h);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    const gy = y / scale;
    const y0 = Math.floor(gy);
    const ty = sm(gy - y0);
    for (let x = 0; x < w; x++) {
      const gx = x / scale;
      const x0 = Math.floor(gx);
      const tx = sm(gx - x0);
      const a = grid[y0 * gw + x0];
      const b = grid[y0 * gw + x0 + 1];
      const c = grid[(y0 + 1) * gw + x0];
      const d = grid[(y0 + 1) * gw + x0 + 1];
      out[y * w + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}
