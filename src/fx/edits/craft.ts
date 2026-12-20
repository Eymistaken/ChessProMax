/**
 * Stagecraft shared by the edit set pieces: procedural textures (moon,
 * clouds, flowers), lightning, sliced sprites, board snapshots, beat timing.
 */
import { Container, Graphics, RenderTexture, Sprite, Texture } from 'pixi.js';
import type { CardStyle, CardText, Fx, Pt } from '../kit.ts';
import { clock, E, rand } from '../tween.ts';
import { radialTexture } from '../../render/textures.ts';

export { cutRoot, fullRect, heroSprite, cut, jitter, cardPos, showCard, pieceSetOf } from '../shots.ts';

/** True on portrait screens (a phone held upright): lay subjects out vertically. */
export function isPortrait(fx: Fx): boolean {
  return fx.H > fx.W * 1.05;
}

/**
 * Size unit for cutaway subjects. On landscape screens it is the screen
 * height (what the set pieces were designed with); on a portrait phone it is
 * bounded by the width, so a subject sized by it never spills off a 393 px
 * wide screen or ends up off-center.
 */
export function heroUnit(fx: Fx): number {
  return Math.min(fx.H, fx.W * 1.15);
}

/**
 * Camera target (world point and zoom) that keeps every point of `pts` in
 * view with `pad` squares of margin, zoomed in at most to `maxZoom`. Leaves
 * room for the letterbox bars. Pass the result to `fx.focus(p, zoom, dur,
 * ease, { frac: 1 })`.
 */
export function frameOn(fx: Fx, pts: Pt[], maxZoom: number, pad = 0.8): { p: Pt; zoom: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const m = fx.sq * pad;
  const w = x1 - x0 + m * 2;
  const h = y1 - y0 + m * 2;
  const bar = fx.letterboxBar();
  const zoom = Math.max(1, Math.min(maxZoom, fx.W / w, (fx.H - bar * 2) / h));
  return { p: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, zoom };
}

/**
 * A story card made to fit a narrow screen: a long title is broken onto two
 * lines at the space nearest its middle (storyCard shrinks a title to fit the
 * width, so one long line on a 393 px phone would end up tiny). storyCard now
 * measures its text itself, so `size` is always 1; it stays for the callers
 * that pass it on. Use as `fx.storyCard(f.card, style, { ..., size: f.size })`.
 */
export function fitCard(fx: Fx, card: CardText, _style?: CardStyle, _align?: 'left' | 'right' | 'center'): { card: CardText; size: number } {
  const title = card.title;
  if (!(fx.W < 600 || isPortrait(fx)) || title.includes('\n') || title.length <= 14) return { card, size: 1 };
  const mid = title.length / 2;
  let best = -1;
  for (let i = 0; i < title.length; i++) if (title[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return { card: best > 0 ? { ...card, title: `${title.slice(0, best)}\n${title.slice(best + 1)}` } : card, size: 1 };
}

const texCache = new Map<string, Texture>();

export function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const hit = texCache.get(key);
  if (hit && !hit.destroyed) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const t = Texture.from(c);
  texCache.set(key, t);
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

/** A full moon: limb darkening, maria and craters. */
export function moonTexture(size = 512, tint = '#dfe6f2'): Texture {
  return canvasTex(`moon-${size}-${tint}`, size, size, (ctx) => {
    const r = size / 2;
    const R = rng(7);
    const g = ctx.createRadialGradient(r * 0.85, r * 0.8, r * 0.1, r, r, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.6, tint);
    g.addColorStop(1, '#8e98ab');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(r, r, r * 0.98, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r * 0.98, 0, Math.PI * 2);
    ctx.clip();
    // Maria: big soft dark patches.
    for (let i = 0; i < 9; i++) {
      const x = r + (R() - 0.5) * r * 1.2;
      const y = r + (R() - 0.5) * r * 1.2;
      const rr = r * (0.12 + R() * 0.28);
      const m = ctx.createRadialGradient(x, y, 0, x, y, rr);
      m.addColorStop(0, 'rgba(80,90,110,0.35)');
      m.addColorStop(1, 'rgba(80,90,110,0)');
      ctx.fillStyle = m;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    // Craters.
    for (let i = 0; i < 46; i++) {
      const x = R() * size;
      const y = R() * size;
      const rr = r * (0.01 + R() * 0.05);
      ctx.fillStyle = 'rgba(70,78,96,0.28)';
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = Math.max(1, rr * 0.25);
      ctx.beginPath();
      ctx.arc(x - rr * 0.15, y - rr * 0.15, rr, Math.PI * 0.9, Math.PI * 1.7);
      ctx.stroke();
    }
    // Limb darkening.
    const l = ctx.createRadialGradient(r, r, r * 0.55, r, r, r);
    l.addColorStop(0, 'rgba(0,0,0,0)');
    l.addColorStop(1, 'rgba(10,14,30,0.55)');
    ctx.fillStyle = l;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  });
}

/** Soft cloud puff (white, alpha). */
export function cloudTexture(size = 256, seed = 3): Texture {
  return canvasTex(`cloud-${size}-${seed}`, size, size / 2, (ctx) => {
    const R = rng(seed);
    for (let i = 0; i < 22; i++) {
      const x = size * (0.15 + R() * 0.7);
      const y = (size / 2) * (0.35 + R() * 0.4);
      const rr = size * (0.06 + R() * 0.12);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, 'rgba(255,255,255,0.35)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  });
}

/** Each petal hinges at the center. Light follows the pleats from the
 * dark throat out to a translucent scalloped edge. Shared with loose petals. */
export function petalTexture(color = '#ff398c', deep = '#570126'): Texture {
  return canvasTex(`silk-${color}-${deep}`, 512, 384, ctx => {
    const R = rng(37);
    ctx.translate(0, 192);
    const path = new Path2D();
    path.moveTo(0, 0);
    path.bezierCurveTo(100, -30, 345, -240, 456, -122);
    path.bezierCurveTo(500, -75, 447, -60, 491, -29);
    path.bezierCurveTo(518, -5, 456, 22, 477, 58);
    path.bezierCurveTo(490, 91, 432, 161, 352, 137);
    path.bezierCurveTo(234, 128, 118, 32, 0, 0);
    const pigment = ctx.createLinearGradient(0, 10, 490, -30);
    for (const [stop, ink] of [[0, '#210617'], [0.31, deep], [0.72, color], [0.97, color], [1, '#ffcfdf']] as const)
      pigment.addColorStop(stop, ink);
    ctx.fillStyle = pigment;
    ctx.shadowColor = '#180411ba';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 10;
    ctx.fill(path);
    ctx.shadowColor = 'transparent';
    ctx.clip(path);
    // Radial fibers bow out with the surface, with a softer shadow in each fold.
    for (let i = -160; i <= 160; i++) {
      const y = i * 1.35;
      const light = Math.sin(i / 12) * 0.15 + Math.cos(i / 4.5) * 0.04 - i / 500;
      ctx.strokeStyle = light > 0 ? '#ffedea' : '#23021e';
      ctx.globalAlpha = Math.abs(light) * (0.22 + R() * 0.58);
      ctx.lineWidth = 1 + R() * 2;
      ctx.beginPath();
      ctx.moveTo(20, y * 0.04);
      ctx.bezierCurveTo(170, y * 0.2, 354, y * 1.1 - 22, 515, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const shade = ctx.createLinearGradient(0, -148, 0, 150);
    shade.addColorStop(0, '#fff1deac');
    shade.addColorStop(0.35, '#ffceef00');
    shade.addColorStop(0.84, '#1e001e77');
    shade.addColorStop(1, '#ffd1eb88');
    ctx.fillStyle = shade;
    ctx.fillRect(0, -192, 512, 384);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fff3dc91';
    ctx.stroke(path);
  });
}

function pollenTexture(): Texture {
  return canvasTex('pollen', 256, 256, ctx => {
    const R = rng(72);
    ctx.translate(128, 128);
    const base = ctx.createRadialGradient(-18, -25, 0, 0, 0, 120);
    base.addColorStop(0, '#fff0a0');
    base.addColorStop(0.6, '#ffad0e');
    base.addColorStop(1, '#521020');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(0, 0, 110, 0, 2 * Math.PI);
    ctx.fill();
    for (let i = 500; i >= 0; i--) {
      const a = i * 2.39996;
      const r = Math.sqrt(i / 500) * 115;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      for (const side of [1, -1]) {
        ctx.fillStyle = side > 0 ? '#7a2803' : R() < 0.35 ? '#fff7bf' : '#ffcb44';
        ctx.beginPath();
        ctx.arc(x, y + side * 2, 3 + R() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

/** Diameter is in parent coordinates. Two staggered whorls unfold separately. */
export function blossom(diameter: number, color = '#ff237a', deep = '#68032d') {
  const root = new Container();
  const tex = petalTexture(color, deep);
  const petals = Array.from({ length: 17 }, (_, i) => {
    const sprite = root.addChild(new Sprite(tex));
    sprite.anchor.set(0, 0.5);
    const inner = i >= 9;
    const angle = inner ? (i - 8.6) * Math.PI / 4 : i * Math.PI * 2 / 9;
    const scale = (diameter / tex.width) * (inner ? 0.37 : 0.5) * (1 + 0.035 * Math.sin(i * 18));
    if (!inner) sprite.tint = 0xcfabc7;
    return { sprite, angle, scale, delay: (inner ? 0.19 : 0) + (1 + Math.sin(i * 8)) * 0.08 };
  });
  const core = root.addChild(new Sprite(pollenTexture()));
  core.anchor.set(0.5);
  function open(t: number) {
    for (const { sprite, angle, scale, delay } of petals) {
      const k = E.inOutSine(Math.min(1, Math.max(0, (t - delay) / 0.65)));
      sprite.rotation = angle + (1 - k) * 0.48;
      sprite.scale.set(scale * (0.1 + 0.9 * k), scale * (0.14 + 0.96 * Math.sqrt(k)));
    }
    core.scale.set((diameter * 0.2 / core.texture.width) * E.inOutCubic(t));
  }
  open(0);
  return { root, open };
}

/** Draws a jagged lightning bolt from a to b into g (with optional branches). */
export function lightningPath(g: Graphics, a: Pt, b: Pt, color: number, width: number, jag = 0.18, branches = 2): void {
  const pts: Pt[] = [a];
  const n = 9;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const off = (Math.random() - 0.5) * len * jag;
    pts.push({ x: a.x + dx * t + nx * off, y: a.y + dy * t + ny * off });
  }
  pts.push(b);
  const stroke = (p: Pt[], w: number, alpha: number) => {
    g.moveTo(p[0].x, p[0].y);
    for (const q of p.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ color, width: w, alpha, cap: 'round', join: 'round' });
  };
  stroke(pts, width * 3.2, 0.25);
  stroke(pts, width, 1);
  for (let k = 0; k < branches; k++) {
    const i = 2 + Math.floor(Math.random() * (n - 4));
    const s = pts[i];
    const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.6;
    const bl = len * rand(0.12, 0.28);
    stroke([s, { x: s.x + Math.cos(ang) * bl * 0.5 + (Math.random() - 0.5) * 10, y: s.y + Math.sin(ang) * bl * 0.5 }, { x: s.x + Math.cos(ang) * bl, y: s.y + Math.sin(ang) * bl }], width * 0.6, 0.8);
  }
}

/** Electric arcs crawling around a rectangle (a piece's silhouette box). */
export function arcAround(g: Graphics, cx: number, cy: number, rx: number, ry: number, color: number, width: number): void {
  const a0 = Math.random() * Math.PI * 2;
  const a1 = a0 + rand(0.6, 1.4);
  const p = (a: number, j: number): Pt => ({ x: cx + Math.cos(a) * rx * (1 + j), y: cy + Math.sin(a) * ry * (1 + j) });
  const steps = 7;
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) pts.push(p(a0 + ((a1 - a0) * i) / steps, (Math.random() - 0.5) * 0.18));
  g.moveTo(pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
  g.stroke({ color, width, alpha: 0.95, cap: 'round', join: 'round' });
}

/**
 * Two halves of a sprite split along a line through its center at `angle`.
 * Returns a container holding both (each masked) and the halves to animate.
 */
export function sliceSprite(tex: Texture, height: number, angle: number): { root: Container; a: Container; b: Container } {
  const root = new Container();
  const mk = (side: 1 | -1) => {
    const holder = new Container();
    const s = new Sprite(tex);
    s.anchor.set(0.5);
    s.scale.set(height / tex.height);
    const m = new Graphics();
    const R = height * 2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    // Half-plane on one side of the cut line.
    const nx = -sa * side;
    const ny = ca * side;
    m.poly([-ca * R, -sa * R, ca * R, sa * R, ca * R + nx * R, sa * R + ny * R, -ca * R + nx * R, -sa * R + ny * R]).fill(0xffffff);
    holder.addChild(s, m);
    s.mask = m;
    root.addChild(holder);
    return holder;
  };
  return { root, a: mk(1), b: mk(-1) };
}

/** Snapshot of the board world as the camera sees it right now. */
export function grabWorld(fx: Fx): Sprite {
  const L = fx.stage.layout;
  const r = fx.stage.app.renderer;
  const rt = RenderTexture.create({ width: L.w, height: L.h, resolution: Math.min(r.resolution, 1.5) });
  r.render({ container: fx.stage.world, target: rt, clear: true, clearColor: [0, 0, 0, 0] });
  const s = new Sprite(rt);
  (s as any)._rt = rt;
  return s;
}

export function destroyGrab(s: Sprite): void {
  const rt = (s as any)._rt as RenderTexture | undefined;
  if (!s.destroyed) s.destroy();
  rt?.destroy(true);
}

/** A soft round light sprite. */
export function glowSprite(color: number, size: number, alpha = 1, falloff = 2): Sprite {
  const s = new Sprite(radialTexture(128, 0, falloff));
  s.anchor.set(0.5);
  s.blendMode = 'add';
  s.tint = color;
  s.alpha = alpha;
  s.width = s.height = size;
  return s;
}

/** Fire `fn(i)` on `n` beats of `bpm`, starting now; resolves after the last. */
export async function onBeats(n: number, bpm: number, fn: (i: number) => void): Promise<void> {
  const period = 60000 / bpm;
  for (let i = 0; i < n; i++) {
    fn(i);
    await clock.wait(period);
  }
}

/** Tween a value on the fx clock. */
export function tweenVal(dur: number, fn: (k: number, raw: number) => void, ease = E.outCubic): Promise<void> {
  return clock.anim(dur, fn, ease);
}

/** Squares on the straight path between two squares (exclusive of both), for line pieces. */
export function lineBetween(a: string, b: string): string[] {
  const f0 = a.charCodeAt(0) - 97;
  const r0 = a.charCodeAt(1) - 49;
  const f1 = b.charCodeAt(0) - 97;
  const r1 = b.charCodeAt(1) - 49;
  const df = Math.sign(f1 - f0);
  const dr = Math.sign(r1 - r0);
  const straight = f0 === f1 || r0 === r1 || Math.abs(f1 - f0) === Math.abs(r1 - r0);
  if (!straight) return [];
  const out: string[] = [];
  let f = f0 + df;
  let r = r0 + dr;
  while (f !== f1 || r !== r1) {
    out.push(String.fromCharCode(97 + f) + String(r + 1));
    f += df;
    r += dr;
    if (out.length > 8) break;
  }
  return out;
}

/** Squares around a king square (on the board). */
export function kingRing(sq: string): string[] {
  const f0 = sq.charCodeAt(0) - 97;
  const r0 = sq.charCodeAt(1) - 49;
  const out: string[] = [];
  for (let df = -1; df <= 1; df++)
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const f = f0 + df;
      const r = r0 + dr;
      if (f >= 0 && f < 8 && r >= 0 && r < 8) out.push(String.fromCharCode(97 + f) + String(r + 1));
    }
  return out;
}
