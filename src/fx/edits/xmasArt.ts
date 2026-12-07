/**
 * Procedural art for the New Year set pieces: gift box and bow, glass snow
 * globe and its wooden base, snowflake crystals, glass baubles, a curled
 * ribbon streamer, and the reindeer team with its sleigh (a silhouette for
 * the flight across the moon). Everything is drawn once with canvas 2D and
 * cached; nothing is loaded from files.
 */
import { Texture } from 'pixi.js';

const cache = new Map<string, Texture>();

function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const hit = cache.get(key);
  if (hit && !hit.destroyed) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const t = Texture.from(c);
  cache.set(key, t);
  return t;
}

/** Seeded random for stable procedural art. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const css = (c: number): string => '#' + c.toString(16).padStart(6, '0');

/** Darker or lighter shade of a color (k < 1 darkens, k > 1 lightens toward white). */
export function shade(c: number, k: number): number {
  const ch = (s: number) => {
    const v = (c >> s) & 255;
    return Math.round(k <= 1 ? v * k : v + (255 - v) * Math.min(1, k - 1));
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

// ---------------------------------------------------------------------
// Gift box
// ---------------------------------------------------------------------

/** Proportions of the box body texture (the lid is drawn separately). */
export const GIFT_BODY = { w: 256, h: 210 } as const;
export const GIFT_LID = { w: 288, h: 70 } as const;

/** Box body: wrapping paper with a pattern, a vertical ribbon band, soft shading. */
export function giftBodyTexture(paper: number, ribbon: number, pattern: 'stripes' | 'dots' | 'stars'): Texture {
  const { w, h } = GIFT_BODY;
  return canvasTex(`gift-body-${paper}-${ribbon}-${pattern}`, w, h, (ctx) => {
    ctx.fillStyle = css(paper);
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    const light = css(shade(paper, 1.35));
    if (pattern === 'stripes') {
      ctx.strokeStyle = light;
      ctx.lineWidth = 14;
      for (let x = -h; x < w + h; x += 38) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + h, 0);
        ctx.stroke();
      }
    } else if (pattern === 'dots') {
      ctx.fillStyle = light;
      for (let y = 14; y < h; y += 30)
        for (let x = (y / 30) % 2 ? 30 : 14; x < w; x += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fill();
        }
    } else {
      ctx.fillStyle = light;
      const R = rng(5);
      for (let i = 0; i < 26; i++) star(ctx, R() * w, R() * h, 7 + R() * 5, 5, 0.45);
    }
    ctx.restore();
    // Shading: lit from the upper left, a darker right flank.
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.12)');
    g.addColorStop(0.55, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const v = ctx.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(0,0,0,0.35)');
    v.addColorStop(0.12, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
    ribbonBand(ctx, w / 2 - 20, 0, 40, h, ribbon, true);
  });
}

/** Lid: a little wider than the box, with the ribbon band across it. */
export function giftLidTexture(paper: number, ribbon: number): Texture {
  const { w, h } = GIFT_LID;
  return canvasTex(`gift-lid-${paper}-${ribbon}`, w, h, (ctx) => {
    ctx.fillStyle = css(shade(paper, 1.08));
    roundRect(ctx, 0, 6, w, h - 6, 6);
    ctx.fill();
    const g = ctx.createLinearGradient(0, 6, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = g;
    roundRect(ctx, 0, 6, w, h - 6, 6);
    ctx.fill();
    ribbonBand(ctx, w / 2 - 22, 6, 44, h - 6, ribbon, true);
  });
}

/** The bow on the lid: two loops, a knot and two tails. */
export function bowTexture(ribbon: number): Texture {
  const w = 256;
  const h = 170;
  return canvasTex(`gift-bow-${ribbon}`, w, h, (ctx) => {
    const base = css(ribbon);
    const deep = css(shade(ribbon, 0.55));
    const hi = css(shade(ribbon, 1.45));
    const cx = w / 2;
    const cy = h * 0.62;
    // Tails.
    for (const s of [-1, 1]) {
      ctx.fillStyle = deep;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + s * 48, h - 4);
      ctx.lineTo(cx + s * 30, h - 18);
      ctx.lineTo(cx + s * 16, h - 2);
      ctx.closePath();
      ctx.fill();
    }
    // Loops.
    for (const s of [-1, 1]) {
      const g = ctx.createLinearGradient(cx, cy, cx + s * 120, cy - 60);
      g.addColorStop(0, deep);
      g.addColorStop(0.5, base);
      g.addColorStop(1, hi);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.bezierCurveTo(cx + s * 40, cy - 110, cx + s * 130, cy - 70, cx + s * 112, cy - 18);
      ctx.bezierCurveTo(cx + s * 100, cy + 12, cx + s * 40, cy + 8, cx, cy);
      ctx.fill();
      // Inner fold of the loop.
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.moveTo(cx + s * 8, cy - 4);
      ctx.bezierCurveTo(cx + s * 40, cy - 70, cx + s * 90, cy - 50, cx + s * 86, cy - 22);
      ctx.bezierCurveTo(cx + s * 70, cy - 8, cx + s * 40, cy - 4, cx + s * 8, cy - 4);
      ctx.fill();
    }
    // Knot.
    const k = ctx.createRadialGradient(cx - 6, cy - 8, 2, cx, cy, 24);
    k.addColorStop(0, hi);
    k.addColorStop(1, deep);
    ctx.fillStyle = k;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 2, 22, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function ribbonBand(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ribbon: number, vertical: boolean): void {
  const g = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, css(shade(ribbon, 0.6)));
  g.addColorStop(0.35, css(shade(ribbon, 1.3)));
  g.addColorStop(0.65, css(ribbon));
  g.addColorStop(1, css(shade(ribbon, 0.55)));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, points: number, inner: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const rr = i % 2 === 0 ? r : r * inner;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------
// Snow, glitter, ribbons
// ---------------------------------------------------------------------

/** A six-armed snow crystal (white, tint it). */
export function snowflakeTexture(seed = 1): Texture {
  const s = 128;
  return canvasTex(`flake-${seed}`, s, s, (ctx) => {
    const R = rng(seed * 31 + 7);
    const c = s / 2;
    ctx.translate(c, c);
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(200,235,255,0.9)';
    ctx.shadowBlur = 6;
    const len = c * 0.86;
    const twigs = [0.35 + R() * 0.1, 0.58 + R() * 0.1, 0.78 + R() * 0.06];
    const twigLen = twigs.map(() => 0.18 + R() * 0.16);
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -len);
      ctx.stroke();
      ctx.lineWidth = 4;
      twigs.forEach((t, j) => {
        const y = -len * t;
        const l = len * twigLen[j] * (1 - t * 0.4);
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(sgn * l * 0.87, y - l * 0.5);
          ctx.stroke();
        }
      });
      ctx.restore();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** A curled paper streamer (white, tint it). */
export function streamerTexture(): Texture {
  return canvasTex('streamer', 160, 48, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let x = 6; x <= 154; x += 2) {
      const y = 24 + Math.sin(x / 13) * 14;
      if (x === 6) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });
}

/** A glass bauble with a metal cap (drawn in its own color). */
export function baubleTexture(color: number): Texture {
  const w = 128;
  const h = 148;
  return canvasTex(`bauble-${color}`, w, h, (ctx) => {
    const cx = w / 2;
    const cy = h - 62;
    const r = 58;
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.08, cx, cy, r);
    g.addColorStop(0, css(shade(color, 1.7)));
    g.addColorStop(0.35, css(color));
    g.addColorStop(1, css(shade(color, 0.3)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    // Window reflection.
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.38, cy - r * 0.42, r * 0.16, r * 0.09, -0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.arc(cx + r * 0.3, cy + r * 0.45, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // Cap and loop.
    const cap = ctx.createLinearGradient(cx - 16, 0, cx + 16, 0);
    cap.addColorStop(0, '#8a6a2a');
    cap.addColorStop(0.5, '#f7e2a0');
    cap.addColorStop(1, '#7a5a20');
    ctx.fillStyle = cap;
    ctx.fillRect(cx - 15, cy - r - 12, 30, 16);
    ctx.strokeStyle = '#d9bb6a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy - r - 18, 8, 0, Math.PI * 2);
    ctx.stroke();
  });
}

// ---------------------------------------------------------------------
// Snow globe
// ---------------------------------------------------------------------

/** The glass of a snow globe: a cold rim, a window highlight, a faint reflection (transparent middle). */
export function globeGlassTexture(): Texture {
  const s = 512;
  return canvasTex('globe-glass', s, s, (ctx) => {
    const c = s / 2;
    const r = c - 4;
    const rimG = ctx.createRadialGradient(c, c, r * 0.6, c, c, r);
    rimG.addColorStop(0, 'rgba(200,230,255,0)');
    rimG.addColorStop(0.8, 'rgba(200,230,255,0.1)');
    rimG.addColorStop(0.97, 'rgba(225,242,255,0.55)');
    rimG.addColorStop(1, 'rgba(255,255,255,0.85)');
    ctx.fillStyle = rimG;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
    // Big window highlight upper left.
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.clip();
    const hl = ctx.createLinearGradient(c - r, c - r, c, c);
    hl.addColorStop(0, 'rgba(255,255,255,0.65)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = hl;
    ctx.lineWidth = r * 0.09;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(c, c, r * 0.8, Math.PI * 1.05, Math.PI * 1.45);
    ctx.stroke();
    ctx.lineWidth = r * 0.035;
    ctx.beginPath();
    ctx.arc(c, c, r * 0.8, Math.PI * 1.52, Math.PI * 1.6);
    ctx.stroke();
    // Soft lower reflection.
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = r * 0.05;
    ctx.beginPath();
    ctx.arc(c, c, r * 0.86, Math.PI * 0.15, Math.PI * 0.55);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(c - r * 0.42, c - r * 0.5, r * 0.035, 0, Math.PI * 2);
    ctx.fill();
  });
}

export const GLOBE_BASE = { w: 512, h: 220 } as const;

/** The wooden base of a snow globe, with a gold band and a brass plaque. */
export function globeBaseTexture(): Texture {
  const { w, h } = GLOBE_BASE;
  return canvasTex('globe-base', w, h, (ctx) => {
    const top = 14;
    ctx.beginPath();
    ctx.moveTo(w * 0.16, top);
    ctx.lineTo(w * 0.84, top);
    ctx.bezierCurveTo(w * 0.9, h * 0.45, w * 0.97, h * 0.7, w, h - 12);
    ctx.lineTo(0, h - 12);
    ctx.bezierCurveTo(w * 0.03, h * 0.7, w * 0.1, h * 0.45, w * 0.16, top);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#2a1308');
    g.addColorStop(0.3, '#7a3e1a');
    g.addColorStop(0.5, '#9a5428');
    g.addColorStop(0.75, '#5c2c10');
    g.addColorStop(1, '#1e0d05');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Grain.
    const R = rng(3);
    ctx.strokeStyle = 'rgba(30,12,4,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const y = top + R() * (h - top);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + (R() - 0.5) * 14, w * 0.7, y + (R() - 0.5) * 14, w, y + (R() - 0.5) * 10);
      ctx.stroke();
    }
    // Gold band.
    const band = ctx.createLinearGradient(0, top, 0, top + 26);
    band.addColorStop(0, '#fff0b0');
    band.addColorStop(0.5, '#d9a63a');
    band.addColorStop(1, '#7a5212');
    ctx.fillStyle = band;
    ctx.fillRect(0, top, w, 24);
    ctx.restore();
    // Plaque.
    const pl = ctx.createLinearGradient(0, h * 0.5, 0, h * 0.78);
    pl.addColorStop(0, '#f3d98a');
    pl.addColorStop(1, '#8a6420');
    ctx.fillStyle = pl;
    roundRect(ctx, w * 0.38, h * 0.48, w * 0.24, h * 0.24, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,10,0.6)';
    ctx.lineWidth = 2;
    roundRect(ctx, w * 0.395, h * 0.5, w * 0.21, h * 0.2, 6);
    ctx.stroke();
    // Shadow under it.
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(w / 2, h - 8, w * 0.5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

// ---------------------------------------------------------------------
// The reindeer team (silhouette)
// ---------------------------------------------------------------------

export const TEAM = {
  w: 1024,
  h: 300,
  /** Where the passenger sits in the sleigh (fraction of the texture): the base of the piece. */
  seatU: 0.12,
  seatV: 0.7,
  /** Height of the sleigh tub in texture pixels (the passenger is sized against it). */
  tub: 120,
} as const;

function reindeer(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, phase: 0 | 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Body, rising a little toward the chest.
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.5, s * 0.19, -0.08, 0, Math.PI * 2);
  ctx.fill();
  // Neck and head.
  ctx.beginPath();
  ctx.moveTo(s * 0.28, -s * 0.12);
  ctx.quadraticCurveTo(s * 0.5, -s * 0.3, s * 0.58, -s * 0.48);
  ctx.lineTo(s * 0.72, -s * 0.44);
  ctx.quadraticCurveTo(s * 0.6, -s * 0.18, s * 0.46, s * 0.06);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(s * 0.68, -s * 0.5, s * 0.13, s * 0.075, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(s * 0.8, -s * 0.45, s * 0.08, s * 0.05, 0.45, 0, Math.PI * 2);
  ctx.fill();
  // Ear.
  ctx.beginPath();
  ctx.moveTo(s * 0.6, -s * 0.56);
  ctx.lineTo(s * 0.52, -s * 0.66);
  ctx.lineTo(s * 0.64, -s * 0.6);
  ctx.fill();
  // Antlers: a main beam bending back with tines.
  ctx.lineWidth = s * 0.035;
  for (const off of [0, -s * 0.06]) {
    ctx.beginPath();
    ctx.moveTo(s * 0.64 + off, -s * 0.56);
    ctx.quadraticCurveTo(s * 0.62 + off, -s * 0.82, s * 0.44 + off, -s * 0.94);
    ctx.stroke();
    for (const [t, dx, dy] of [[0.35, 0.1, -0.1], [0.65, 0.06, -0.14], [0.9, -0.06, -0.1]] as const) {
      const bx = s * 0.64 + off + (s * 0.44 - s * 0.64) * t;
      const by = -s * 0.56 + (-s * 0.94 + s * 0.56) * t;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + s * dx, by + s * dy);
      ctx.stroke();
    }
  }
  // Tail.
  ctx.beginPath();
  ctx.ellipse(-s * 0.5, -s * 0.12, s * 0.07, s * 0.035, -0.6, 0, Math.PI * 2);
  ctx.fill();
  // Legs: the flying gallop (front legs tucked forward, hind legs stretched back) and the gathered beat.
  ctx.lineWidth = s * 0.06;
  const leg = (hx: number, hy: number, kx: number, ky: number, fx: number, fy: number) => {
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kx, ky);
    ctx.lineTo(fx, fy);
    ctx.stroke();
  };
  if (phase === 0) {
    leg(s * 0.3, s * 0.08, s * 0.52, s * 0.22, s * 0.5, s * 0.38);
    leg(s * 0.22, s * 0.1, s * 0.46, s * 0.3, s * 0.4, s * 0.44);
    leg(-s * 0.32, s * 0.06, -s * 0.56, s * 0.2, -s * 0.78, s * 0.24);
    leg(-s * 0.26, s * 0.1, -s * 0.48, s * 0.28, -s * 0.7, s * 0.34);
  } else {
    leg(s * 0.3, s * 0.08, s * 0.36, s * 0.3, s * 0.24, s * 0.44);
    leg(s * 0.22, s * 0.1, s * 0.28, s * 0.32, s * 0.14, s * 0.42);
    leg(-s * 0.32, s * 0.06, -s * 0.22, s * 0.28, -s * 0.34, s * 0.44);
    leg(-s * 0.26, s * 0.1, -s * 0.12, s * 0.3, -s * 0.22, s * 0.46);
  }
  ctx.restore();
}

/**
 * Sleigh and three reindeer flying to the right, as one silhouette. Two
 * frames of the gallop (the reindeer alternate, so the team never moves in
 * lockstep). The sleigh is open: the passenger is a separate sprite.
 */
export function teamTexture(frame: 0 | 1): Texture {
  const { w, h } = TEAM;
  return canvasTex(`team-${frame}`, w, h, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Sleigh tub: high back, curling front.
    const bx = w * 0.02;
    const by = h * 0.7;
    ctx.beginPath();
    ctx.moveTo(bx, by - 150);
    ctx.quadraticCurveTo(bx - 14, by - 170, bx + 8, by - 176);
    ctx.quadraticCurveTo(bx + 34, by - 150, bx + 40, by - 100);
    ctx.lineTo(bx + 190, by - 92);
    ctx.quadraticCurveTo(bx + 240, by - 96, bx + 250, by - 128);
    ctx.quadraticCurveTo(bx + 262, by - 152, bx + 284, by - 136);
    ctx.quadraticCurveTo(bx + 290, by - 112, bx + 268, by - 92);
    ctx.quadraticCurveTo(bx + 240, by - 10, bx + 180, by);
    ctx.lineTo(bx + 30, by);
    ctx.quadraticCurveTo(bx, by - 40, bx, by - 150);
    ctx.closePath();
    ctx.fill();
    // Runner with a front curl.
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(bx - 10, by + 34);
    ctx.lineTo(bx + 250, by + 34);
    ctx.quadraticCurveTo(bx + 310, by + 34, bx + 316, by + 2);
    ctx.quadraticCurveTo(bx + 318, by - 22, bx + 296, by - 20);
    ctx.quadraticCurveTo(bx + 282, by - 14, bx + 292, by - 2);
    ctx.stroke();
    ctx.lineWidth = 7;
    for (const sx of [50, 140, 220]) {
      ctx.beginPath();
      ctx.moveTo(bx + sx, by - 2);
      ctx.lineTo(bx + sx - 6, by + 34);
      ctx.stroke();
    }
    // Reins to the team.
    ctx.lineWidth = 3;
    const deer = [
      { x: w * 0.42, y: h * 0.6 },
      { x: w * 0.63, y: h * 0.52 },
      { x: w * 0.84, y: h * 0.44 },
    ];
    ctx.beginPath();
    ctx.moveTo(bx + 270, by - 100);
    ctx.quadraticCurveTo((bx + 270 + deer[2].x) / 2, by - 40, deer[2].x + 30, deer[2].y - 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx + 270, by - 90);
    ctx.quadraticCurveTo((bx + 270 + deer[0].x) / 2, by - 20, deer[0].x + 30, deer[0].y - 14);
    ctx.stroke();
    deer.forEach((d, i) => reindeer(ctx, d.x, d.y, 150, ((i + frame) % 2) as 0 | 1));
  });
}

// ---------------------------------------------------------------------
// Frost
// ---------------------------------------------------------------------

export interface FrostSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0..1: when this segment appears as the frost creeps in. */
  at: number;
  width: number;
}

/**
 * Ice crystals growing in from the edges of a w x h screen: branching
 * fern-like needles. Each segment carries the moment it appears.
 */
export function frostSegments(w: number, h: number, seeds: number, depth: number, seed = Math.floor(Math.random() * 1e6)): FrostSeg[] {
  const R = rng(seed);
  const out: FrostSeg[] = [];
  const grow = (x: number, y: number, ang: number, len: number, t0: number, gen: number, width: number) => {
    let px = x;
    let py = y;
    const steps = 6 + Math.floor(R() * 4);
    const step = len / steps;
    for (let i = 0; i < steps; i++) {
      ang += (R() - 0.5) * 0.25;
      const nx = px + Math.cos(ang) * step;
      const ny = py + Math.sin(ang) * step;
      const at = Math.min(1, t0 + (i / steps) * (0.5 / (gen + 1)));
      out.push({ x0: px, y0: py, x1: nx, y1: ny, at, width: width * (1 - i / (steps * 1.6)) });
      if (gen < 2 && R() < 0.55) {
        const side = R() < 0.5 ? -1 : 1;
        grow(nx, ny, ang + side * (Math.PI / 3), len * (0.32 + R() * 0.2), at, gen + 1, width * 0.6);
      }
      px = nx;
      py = ny;
    }
  };
  for (let i = 0; i < seeds; i++) {
    const edge = i % 4;
    const u = R();
    let x = 0;
    let y = 0;
    let ang = 0;
    if (edge === 0) [x, y, ang] = [u * w, 0, Math.PI / 2];
    else if (edge === 1) [x, y, ang] = [w, u * h, Math.PI];
    else if (edge === 2) [x, y, ang] = [u * w, h, -Math.PI / 2];
    else [x, y, ang] = [0, u * h, 0];
    ang += (R() - 0.5) * 0.9;
    grow(x, y, ang, depth * (0.55 + R() * 0.6), R() * 0.25, 0, Math.max(1.5, depth * 0.012));
  }
  return out;
}
