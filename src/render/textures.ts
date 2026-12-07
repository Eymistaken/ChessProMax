import { Rectangle, Texture } from 'pixi.js';

/**
 * Which side each loaded piece image belongs to, keyed by its texture source.
 * Lets code that only holds a sprite (the eye rigs) tell a white piece from a
 * black one in sets where the two sides are drawn differently.
 */
const PIECE_SIDE = new WeakMap<object, 'w' | 'b'>();

export function tagPieceSide(tex: Texture, side: 'w' | 'b'): void {
  PIECE_SIDE.set(tex.source, side);
}

export function pieceSideOf(tex: Texture): 'w' | 'b' | undefined {
  return PIECE_SIDE.get(tex.source);
}

/** Procedurally generated textures (canvas 2D -> Pixi texture). */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

const cache = new Map<string, Texture>();

function cached(key: string, make: () => Texture): Texture {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}

/** White radial gradient, alpha 1 at center fading to 0 at edge. */
export function radialTexture(size = 256, inner = 0, falloff = 1.6): Texture {
  return cached(`radial-${size}-${inner}-${falloff}`, () => {
    const [c, ctx] = canvas(size, size);
    const img = ctx.createImageData(size, size);
    const r = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r;
        let a = d <= inner ? 1 : Math.max(0, 1 - (d - inner) / (1 - inner));
        a = Math.pow(a, falloff);
        const i = (y * size + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    return Texture.from(c);
  });
}

/** Dark overlay with a transparent hole in the middle (spotlight / vignette). */
export function holeTexture(size = 512, hole = 0.18, soft = 0.5): Texture {
  return cached(`hole-${size}-${hole}-${soft}`, () => {
    const [c, ctx] = canvas(size, size);
    const g = ctx.createRadialGradient(size / 2, size / 2, size * hole * 0.5, size / 2, size / 2, size * (hole + soft) * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return Texture.from(c);
  });
}

/** Screen vignette: transparent center, dark corners. */
export function vignetteTexture(): Texture {
  return cached('vignette', () => {
    const w = 512;
    const h = 512;
    const [c, ctx] = canvas(w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return Texture.from(c);
  });
}

/** Vertical gradient strip: opaque at top fading to transparent at bottom. */
export function beamTexture(): Texture {
  return cached('beam', () => {
    const [c, ctx] = canvas(128, 512);
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.15, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.85, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 512);
    // Soft horizontal falloff.
    const id = ctx.getImageData(0, 0, 128, 512);
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 128; x++) {
        const k = 1 - Math.pow(Math.abs(x - 63.5) / 64, 1.6);
        const i = (y * 128 + x) * 4 + 3;
        id.data[i] = Math.round(id.data[i] * Math.max(0, k));
      }
    }
    ctx.putImageData(id, 0, 0);
    return Texture.from(c);
  });
}

/** Horizontal soft line: bright core, soft edges (for laser beams). */
export function laserTexture(): Texture {
  return cached('laser', () => {
    const [c, ctx] = canvas(64, 64);
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return Texture.from(c);
  });
}

/** Film-grain noise tile. */
export function noiseTexture(size = 256): Texture {
  return cached(`noise-${size}`, () => {
    const [c, ctx] = canvas(size, size);
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = Math.random() * 255;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return Texture.from(c);
  });
}

/** Background gradient (warm black with a dim center glow). */
export function backdropTexture(): Texture {
  return cached('backdrop', () => {
    const [c, ctx] = canvas(1024, 1024);
    ctx.fillStyle = '#0a0908';
    ctx.fillRect(0, 0, 1024, 1024);
    const g = ctx.createRadialGradient(512, 470, 40, 512, 512, 720);
    g.addColorStop(0, 'rgba(70,52,34,0.55)');
    g.addColorStop(0.45, 'rgba(28,22,17,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
    return Texture.from(c);
  });
}

export type ParticleShape = 'dot' | 'glow' | 'spark' | 'shard' | 'star' | 'ring' | 'smoke' | 'square' | 'streak' | 'ember';

/**
 * All particle shapes in one atlas so every particle can live in one
 * ParticleContainer (they must share a texture source).
 */
export interface ParticleAtlas {
  source: Texture;
  frames: Record<ParticleShape, Texture>;
}

let atlas: ParticleAtlas | null = null;

export function particleAtlas(): ParticleAtlas {
  if (atlas) return atlas;
  const cell = 64;
  const shapes: ParticleShape[] = ['dot', 'glow', 'spark', 'shard', 'star', 'ring', 'smoke', 'square', 'streak', 'ember'];
  const [c, ctx] = canvas(cell * shapes.length, cell);
  shapes.forEach((shape, i) => {
    const x0 = i * cell;
    const cx = x0 + cell / 2;
    const cy = cell / 2;
    ctx.save();
    switch (shape) {
      case 'dot': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.6, 'rgba(255,255,255,0.9)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 14, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'glow': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 31);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x0, 0, cell, cell);
        break;
      }
      case 'spark': {
        const g = ctx.createLinearGradient(x0 + 4, cy, x0 + cell - 4, cy);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.7, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0.2)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0 + 4, cy);
        ctx.lineTo(x0 + cell - 8, cy - 3);
        ctx.lineTo(x0 + cell - 2, cy);
        ctx.lineTo(x0 + cell - 8, cy + 3);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'shard': {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 22);
        ctx.lineTo(cx + 14, cy + 6);
        ctx.lineTo(cx - 10, cy + 20);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'star': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 30);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const rr = k % 2 === 0 ? 30 : 5;
          ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'ring': {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'smoke': {
        for (let k = 0; k < 7; k++) {
          const ox = cx + (Math.random() - 0.5) * 22;
          const oy = cy + (Math.random() - 0.5) * 22;
          const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, 18);
          g.addColorStop(0, 'rgba(255,255,255,0.35)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x0, 0, cell, cell);
        }
        break;
      }
      case 'square': {
        ctx.fillStyle = '#fff';
        ctx.fillRect(cx - 10, cy - 10, 20, 20);
        break;
      }
      case 'streak': {
        const g = ctx.createLinearGradient(x0, cy, x0 + cell, cy);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x0, cy - 1.5, cell, 3);
        break;
      }
      case 'ember': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 8);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
    }
    ctx.restore();
  });
  const source = Texture.from(c);
  const frames = {} as Record<ParticleShape, Texture>;
  shapes.forEach((shape, i) => {
    frames[shape] = new Texture({ source: source.source, frame: new Rectangle(i * cell, 0, cell, cell) });
  });
  atlas = { source, frames };
  return atlas;
}
