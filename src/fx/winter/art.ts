/**
 * Procedural art for the New Year season: snowflake atlas, the winter night
 * backdrop, string-light bulbs, holly, and the snow caps that sit on top of
 * each piece's silhouette. Everything is drawn with canvas 2D and cached.
 */
import { Rectangle, Texture } from 'pixi.js';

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

/** A glass string-light bulb (white, tinted per bulb), base up. */
export function bulbTexture(): Texture {
  return canvasTex('xmas-bulb', 48, 72, (ctx) => {
    // Cap.
    ctx.fillStyle = '#5b5f66';
    ctx.fillRect(17, 2, 14, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(19, 3, 3, 11);
    // Glass body (white so tint gives the color).
    const g = ctx.createRadialGradient(20, 32, 2, 24, 40, 24);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.5, '#f2f2f2');
    g.addColorStop(1, '#bdbdbd');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(17, 14);
    ctx.bezierCurveTo(6, 30, 8, 60, 24, 70);
    ctx.bezierCurveTo(40, 60, 42, 30, 31, 14);
    ctx.closePath();
    ctx.fill();
    // Highlight.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(18, 32, 3, 9, 0.2, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** A holly sprig: three glossy leaves and a cluster of berries. */
export function hollyTexture(): Texture {
  return canvasTex('xmas-holly', 256, 256, (ctx) => {
    ctx.translate(128, 128);
    const leaf = (rot: number, len: number) => {
      ctx.save();
      ctx.rotate(rot);
      const w = len * 0.36;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      // Spiky edges: alternate points along both sides.
      const n = 4;
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 0.5);
        ctx.quadraticCurveTo(w * 0.35, -len * (t - 0.12), w * (i % 2 ? 1 : 0.7) * Math.sin(Math.PI * t), -len * t);
      }
      ctx.lineTo(0, -len);
      for (let i = n; i >= 1; i--) {
        const t = i / (n + 0.5);
        ctx.lineTo(-w * (i % 2 ? 1 : 0.7) * Math.sin(Math.PI * t), -len * t);
        ctx.quadraticCurveTo(-w * 0.35, -len * (t - 0.12), -w * 0.2 * Math.sin(Math.PI * Math.max(0, t - 0.2)), -len * Math.max(0, t - 0.2));
      }
      ctx.closePath();
      const g = ctx.createLinearGradient(-w, -len, w, 0);
      g.addColorStop(0, '#2f8a3c');
      g.addColorStop(0.5, '#176128');
      g.addColorStop(1, '#0c3d18');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,30,8,0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Midrib and a gloss.
      ctx.strokeStyle = 'rgba(190,240,170,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(0, -len * 0.92);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.ellipse(w * 0.25, -len * 0.55, w * 0.18, len * 0.22, 0.2, 0, Math.PI * 2);
      ctx.fill();
      // A little snow on the leaf.
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(-w * 0.15, -len * 0.7, w * 0.3, len * 0.07, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    leaf(-2.2, 110);
    leaf(-0.9, 118);
    leaf(0.35, 104);
    const berry = (x: number, y: number, r: number) => {
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, '#ff8a80');
      g.addColorStop(0.35, '#e0151b');
      g.addColorStop(1, '#6e0306');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(x - r * 0.35, y - r * 0.38, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    };
    berry(-8, -6, 17);
    berry(16, -2, 15);
    berry(2, 14, 16);
  });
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
