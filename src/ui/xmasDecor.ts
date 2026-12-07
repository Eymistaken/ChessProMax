/**
 * New Year decorations of the title screen, painted once with canvas 2D: a
 * pine garland swagged along the top of the screen, a string of mini lights
 * under the title and a Santa hat on the P of PRO. src/styles/xmas.css shows
 * them through custom properties set on <html>:
 *
 *   --garland, --garland-still            the garland (twinkling / still)
 *   --xmas-lights, --xmas-lights-still    the light string under the title
 *   --santa-hat                           the hat
 *   --xmas-decor                          set (to "") once all of it is ready
 *
 * The bitmaps are drawn at two or three times their CSS size so they stay
 * sharp on high-density screens. The glow of each light is a small SVG laid
 * over the bitmap (screen-blended in the CSS) whose halos twinkle with SMIL;
 * the still variants are the same SVG without the animation, for html.calm.
 * Everything is procedural: no image files, no third-party art.
 */

type Ctx = CanvasRenderingContext2D;
type RGB = readonly [number, number, number];

const PROPS = ['--garland', '--garland-still', '--xmas-lights', '--xmas-lights-still', '--santa-hat', '--xmas-decor'];

interface Images {
  garland: string;
  garlandStill: string;
  lights: string;
  lightsStill: string;
  hat: string;
}

let images: Images | null = null;
let building = false;
let wanted = false;

/**
 * Shows (on = true) or removes the title-screen decorations. Cheap to call
 * repeatedly: the images are drawn on the first call and kept for the session.
 */
export function applyXmasDecor(on: boolean): void {
  wanted = on;
  if (!on) {
    const style = document.documentElement.style;
    for (const p of PROPS) style.removeProperty(p);
    return;
  }
  if (images) {
    show(images);
    return;
  }
  if (building) return;
  building = true;
  build().then(
    (imgs) => {
      images = imgs;
      if (wanted) show(imgs);
    },
    (err) => console.warn('[xmas] decorations could not be drawn', err),
  );
}

function show(i: Images): void {
  const style = document.documentElement.style;
  style.setProperty('--garland', i.garland);
  style.setProperty('--garland-still', i.garlandStill);
  style.setProperty('--xmas-lights', i.lights);
  style.setProperty('--xmas-lights-still', i.lightsStill);
  style.setProperty('--santa-hat', i.hat);
  style.setProperty('--xmas-decor', '""');
}

async function build(): Promise<Images> {
  // 2x on ordinary screens (the downscale smooths the needles), 3x on dense ones.
  const S = Math.min(3, Math.max(2, Math.ceil((window.devicePixelRatio || 1) - 0.2)));
  // Each image in its own task so the title screen never stalls on one long frame.
  await nextTask();
  const garland = drawGarland(S);
  const garlandPng = await toUrl(garland.canvas);
  await nextTask();
  const lights = drawLights(Math.max(3, S));
  const lightsPng = await toUrl(lights.canvas);
  await nextTask();
  const hatPng = await toUrl(drawHat());
  return {
    garland: `${svgUrl(glowSvg(GW, GH, garland.glows, 17, true, true))}, url("${garlandPng}")`,
    garlandStill: `${svgUrl(glowSvg(GW, GH, garland.glows, 17, false, true))}, url("${garlandPng}")`,
    lights: `${svgUrl(glowSvg(LW, LH, lights.glows, 23, true, false))}, url("${lightsPng}")`,
    lightsStill: `${svgUrl(glowSvg(LW, LH, lights.glows, 23, false, false))}, url("${lightsPng}")`,
    hat: `url("${hatPng}")`,
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return [c, c.getContext('2d')!];
}

function toUrl(c: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) => {
    if (typeof c.toBlob !== 'function') {
      resolve(c.toDataURL('image/png'));
      return;
    }
    c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : c.toDataURL('image/png')), 'image/png');
  });
}

function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Seeded random (mulberry32) so the art is the same on every start. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function rgba(c: RGB, a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

/** A color ramp through several stops, sampled into n CSS colors. */
function ramp(stops: RGB[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    out.push(rgba(mix(stops[k], stops[k + 1], t - k), 1));
  }
  return out;
}

/**
 * Draws through draw() so that only a blurred copy of it lands on the
 * canvas, in the given color (the shape is moved off the canvas and its
 * shadow moved back; unlike ctx.filter this works in every WebView).
 * blur is in the current user units.
 */
function blurred(ctx: Ctx, blur: number, color: string, draw: () => void): void {
  ctx.save();
  const m = ctx.getTransform();
  const off = ctx.canvas.width + ctx.canvas.height + 512;
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e - off, m.f);
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * Math.hypot(m.a, m.b);
  ctx.shadowOffsetX = off;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Light glow (SVG, layered over the bitmaps)                          */
/* ------------------------------------------------------------------ */

interface Glow {
  x: number;
  y: number;
  /** Halo radius. */
  r: number;
  color: RGB;
  /** Hot core of the bulb (an ellipse along the bulb), its half-length. */
  core: number;
  /** Bulb direction in degrees (0 = hanging straight down). */
  deg: number;
  /** Lowest opacity of the twinkle. */
  low: number;
}

const f2 = (v: number): string => (Math.round(v * 100) / 100).toString();

function glowSvg(w: number, h: number, glows: Glow[], seed: number, animate: boolean, wrap: boolean): string {
  const R = rng(seed);
  const ids = new Map<string, string>();
  let defs = '';
  let body = '';
  for (const g of glows) {
    const key = g.color.join(',');
    let id = ids.get(key);
    if (!id) {
      id = `g${ids.size}`;
      ids.set(key, id);
      const c = `rgb(${key})`;
      defs +=
        `<radialGradient id="${id}">` +
        `<stop offset="0" stop-color="${c}" stop-opacity=".85"/>` +
        `<stop offset=".18" stop-color="${c}" stop-opacity=".42"/>` +
        `<stop offset=".5" stop-color="${c}" stop-opacity=".12"/>` +
        `<stop offset="1" stop-color="${c}" stop-opacity="0"/>` +
        `</radialGradient>`;
    }
    const offs = [0];
    if (wrap && g.x - g.r < 0) offs.push(w);
    if (wrap && g.x + g.r > w) offs.push(-w);
    const core = rgba(mix(g.color, [255, 255, 255], 0.72), 1);
    let shapes = '';
    for (const o of offs) {
      const x = f2(g.x + o);
      const y = f2(g.y);
      shapes += `<circle cx="${x}" cy="${y}" r="${f2(g.r)}" fill="url(#${id})"/>`;
      shapes += `<ellipse cx="${x}" cy="${y}" rx="${f2(g.core * 0.5)}" ry="${f2(g.core)}" transform="rotate(${f2(g.deg)} ${x} ${y})" fill="${core}" opacity=".7"/>`;
    }
    // Each bulb on its own slow, eased cycle, so no two twinkle together.
    const dur = 1.9 + R() * 2.6;
    const anim = animate
      ? `<animate attributeName="opacity" values="1;${f2(g.low)};1" keyTimes="0;.5;1" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" dur="${f2(dur)}s" begin="-${f2(R() * dur)}s" repeatCount="indefinite"/>`
      : '';
    body += `<g opacity="${animate ? 1 : f2(0.55 + g.low * 0.45)}">${anim}${shapes}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;
}

/* ------------------------------------------------------------------ */
/* Mini light bulbs (garland and the string under the title)           */
/* ------------------------------------------------------------------ */

interface BulbColor {
  glass: RGB;
  core: RGB;
  dark: RGB;
}

const WARM: BulbColor = { glass: [255, 190, 98], core: [255, 247, 226], dark: [150, 82, 18] };
const STRING_COLORS: BulbColor[] = [
  { glass: [255, 44, 40], core: [255, 214, 196], dark: [112, 0, 6] },
  { glass: [36, 214, 98], core: [214, 255, 222], dark: [0, 74, 28] },
  { glass: [255, 168, 28], core: [255, 240, 204], dark: [130, 62, 0] },
  { glass: [64, 134, 255], core: [214, 230, 255], dark: [8, 28, 124] },
];

/** The glass of a mini bulb, socket end at y = 3, tip at y = 10.3 (local units). */
const MINI_GLASS = 'M -0.95 3 C -1.95 4 -1.95 6.2 -1.4 7.8 C -1 9 -0.45 10 0 10.3 C 0.45 10 1 9 1.4 7.8 C 1.95 6.2 1.95 4 0.95 3 Z';

/**
 * A lit mini light: green plastic socket, colored glass lit from the
 * filament inside, a bright tip and a specular streak. (x, y) is where the
 * socket meets the wire; ang tilts the bulb from hanging straight down.
 */
function miniBulb(ctx: Ctx, x: number, y: number, ang: number, c: BulbColor, k: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(k, k);
  // Socket, slightly tapered, with two molded ridges.
  const sg = ctx.createLinearGradient(-1.25, 0, 1.25, 0);
  sg.addColorStop(0, '#06110a');
  sg.addColorStop(0.32, '#2f5c3a');
  sg.addColorStop(0.55, '#173522');
  sg.addColorStop(1, '#040b06');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(-1.25, -0.2);
  ctx.lineTo(1.25, -0.2);
  ctx.lineTo(1.05, 3.3);
  ctx.lineTo(-1.05, 3.3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(-1.2, 0.95, 2.4, 0.26);
  ctx.fillRect(-1.15, 2.05, 2.3, 0.26);
  // Glass: saturated at the edges, nearly white where the filament burns.
  const glass = new Path2D(MINI_GLASS);
  const gg = ctx.createLinearGradient(-1.9, 0, 1.9, 0);
  gg.addColorStop(0, rgba(c.dark, 0.95));
  gg.addColorStop(0.28, rgba(c.glass, 1));
  gg.addColorStop(0.52, rgba(mix(c.glass, c.core, 0.5), 1));
  gg.addColorStop(0.78, rgba(c.glass, 1));
  gg.addColorStop(1, rgba(c.dark, 0.95));
  ctx.fillStyle = gg;
  ctx.fill(glass);
  ctx.save();
  ctx.clip(glass);
  const fg = ctx.createRadialGradient(0, 6.2, 0, 0, 6.2, 2.5);
  fg.addColorStop(0, rgba(c.core, 0.95));
  fg.addColorStop(0.5, rgba(c.core, 0.45));
  fg.addColorStop(1, rgba(c.core, 0));
  ctx.fillStyle = fg;
  ctx.fillRect(-2, 3, 4, 7.5);
  const tg = ctx.createRadialGradient(0, 9.7, 0, 0, 9.7, 1.2);
  tg.addColorStop(0, rgba(c.core, 0.8));
  tg.addColorStop(1, rgba(c.core, 0));
  ctx.fillStyle = tg;
  ctx.fillRect(-2, 8, 4, 2.5);
  const ng = ctx.createLinearGradient(0, 3, 0, 4.8);
  ng.addColorStop(0, rgba(c.dark, 0.6));
  ng.addColorStop(1, rgba(c.dark, 0));
  ctx.fillStyle = ng;
  ctx.fillRect(-2, 3, 4, 2);
  ctx.restore();
  // Specular streak and a glint.
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth = 0.32;
  ctx.beginPath();
  ctx.moveTo(-1.02, 4.3);
  ctx.quadraticCurveTo(-1.45, 6, -0.98, 7.7);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(0.8, 4.3, 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Garland                                                             */
/* ------------------------------------------------------------------ */

/** Tile size in CSS px at the design height (the CSS scales it to the strip's height). */
const GW = 780;
const GH = 64;
/** Three swags per tile, so the repeat is not obvious. */
const SWAG = GW / 3;
const HOOK_Y = 4;
const SAG = 19;

function swagU(x: number): number {
  return (((x % SWAG) + SWAG) % SWAG) / SWAG;
}

function ropeY(x: number): number {
  return HOOK_Y + SAG * Math.sin(Math.PI * swagU(x));
}

function ropeAngle(x: number): number {
  return Math.atan(((SAG * Math.PI) / SWAG) * Math.cos(Math.PI * swagU(x)));
}

interface NeedleLayer {
  /** Colors from shaded to lit. */
  colors: string[];
  width: number;
  len: [number, number];
  /** How far from the rope's center line twigs start. */
  spread: number;
  /** Twigs per CSS px of garland. */
  density: number;
  /** Brightness offset of the layer. */
  base: number;
}

// Deep core to the light new-growth tips of a fir garland.
const NEEDLE_LAYERS: NeedleLayer[] = [
  { colors: ramp([[2, 9, 5], [10, 30, 17]], 5), width: 0.85, len: [5, 8.5], spread: 3, density: 0.7, base: 0.5 },
  { colors: ramp([[8, 28, 16], [26, 72, 42]], 5), width: 0.75, len: [6.5, 10], spread: 4.4, density: 1.0, base: 0.5 },
  { colors: ramp([[20, 56, 34], [36, 96, 58], [56, 122, 78]], 6), width: 0.66, len: [7.5, 11.5], spread: 5.2, density: 0.95, base: 0.5 },
  { colors: ramp([[40, 96, 62], [70, 136, 92], [128, 180, 136]], 6), width: 0.56, len: [6.5, 10.5], spread: 5.6, density: 0.62, base: 0.48 },
];

/** Generates one layer of twigs as needle strokes, batched per color. */
function needleLayer(L: NeedleLayer, R: () => number, all: boolean): Path2D[] {
  const paths = L.colors.map(() => new Path2D());
  const n = L.colors.length;
  const count = Math.round(L.density * GW);
  const seg = (x1: number, y1: number, x2: number, y2: number, lum: number, offs: number[]) => {
    const p = paths[Math.max(0, Math.min(n - 1, Math.floor(lum * n)))];
    for (const o of offs) {
      p.moveTo(x1 + o, y1);
      p.lineTo(x2 + o, y2);
    }
  };
  for (let i = 0; i < count; i++) {
    const x0 = R() * GW;
    const yc = ropeY(x0);
    const v = R() + R() - 1;
    const y0 = yc + v * L.spread;
    let ang: number;
    if (all) {
      ang = R() * Math.PI * 2;
    } else {
      // Twigs fan out from the rope, above and below, leaning every way.
      const side = v >= 0 ? 1 : -1;
      ang = ropeAngle(x0) + (side * Math.PI) / 2 + (R() - 0.5) * 2.5;
    }
    const len = L.len[0] + R() * (L.len[1] - L.len[0]);
    // Twigs near the tile's edges are drawn on both sides so the tile repeats seamlessly.
    const offs = [0];
    if (x0 < 16) offs.push(GW);
    if (x0 > GW - 16) offs.push(-GW);
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const droop = 0.14 * len;
    const steps = Math.max(4, Math.floor(len / 0.72));
    // The stem (three segments along its droop), darker than its needles.
    for (let s = 0; s < 3; s++) {
      const a = s / 3;
      const b = (s + 1) / 3;
      seg(x0 + dx * len * a, y0 + dy * len * a + droop * a * a, x0 + dx * len * b, y0 + dy * len * b + droop * b * b, L.base - 0.3, offs);
    }
    let px = x0;
    let py = y0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const qx = x0 + dx * len * t;
      const qy = y0 + dy * len * t + droop * t * t;
      let tx = dx * len;
      let ty = dy * len + 2 * droop * t;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const sa = Math.atan2(ty, tx);
      for (let k = -1; k <= 1; k += 2) {
        const a = sa + k * (0.62 + R() * 0.5);
        const nl = (2 + R() * 1.5) * (1 - 0.3 * t);
        const ex = qx + Math.cos(a) * nl;
        const ey = qy + Math.sin(a) * nl;
        // Lit from above: needles pointing up and the top of the garland are brighter.
        const lum = L.base + 0.2 * -Math.sin(a) + 0.22 * Math.max(-1, Math.min(1, (ropeY(qx) - ey) / 9)) + (R() - 0.5) * 0.38;
        seg(qx, qy, ex, ey, lum, offs);
      }
      px = qx;
      py = qy;
    }
    // A short leading needle at the tip.
    const ta = Math.atan2(dy * len + 2 * droop, dx * len);
    seg(px, py, px + Math.cos(ta) * 1.6, py + Math.sin(ta) * 1.6, L.base + 0.2 + (R() - 0.5) * 0.3, offs);
  }
  return paths;
}

function strokeLayer(ctx: Ctx, L: NeedleLayer, paths: Path2D[]): void {
  ctx.lineCap = 'round';
  ctx.lineWidth = L.width;
  paths.forEach((p, i) => {
    ctx.strokeStyle = L.colors[i];
    ctx.stroke(p);
  });
}

interface BaubleColor {
  hi: string;
  mid: string;
  dark: string;
  deep: string;
  rim: string;
}

const RED_BALL: BaubleColor = { hi: '#ff9286', mid: '#d0121d', dark: '#76030b', deep: '#260003', rim: 'rgba(255,128,112,0.55)' };
const GOLD_BALL: BaubleColor = { hi: '#fff4c8', mid: '#d9a930', dark: '#7a560c', deep: '#271901', rim: 'rgba(255,226,150,0.6)' };
const SILVER_BALL: BaubleColor = { hi: '#ffffff', mid: '#c3cad6', dark: '#59626f', deep: '#191c22', rim: 'rgba(226,236,255,0.6)' };

/**
 * A glass bauble hanging from (ax, ay) by a fine wire: a ridged gold cap,
 * the garland mirrored dark in its top, a window highlight, bounce light on
 * the lower rim and a warm glint from a nearby light.
 */
function bauble(ctx: Ctx, ax: number, ay: number, x: number, y: number, r: number, c: BaubleColor): void {
  const capW = r * 0.5;
  const capH = r * 0.36;
  const capTop = y - r - capH * 0.55;
  ctx.save();
  ctx.lineCap = 'round';
  // Hanger: a thin gold wire with a loop through the cap.
  ctx.strokeStyle = 'rgba(205,176,98,0.95)';
  ctx.lineWidth = 0.32;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(x, capTop - r * 0.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, capTop - r * 0.1, r * 0.11, r * 0.15, 0, 0, Math.PI * 2);
  ctx.stroke();
  // The glass ball.
  const body = new Path2D();
  body.arc(x, y, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.04, x - r * 0.08, y - r * 0.08, r * 1.12);
  g.addColorStop(0, c.hi);
  g.addColorStop(0.26, c.mid);
  g.addColorStop(0.74, c.dark);
  g.addColorStop(1, c.deep);
  ctx.fillStyle = g;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  // The dark garland above, mirrored in the top of the ball.
  const e = ctx.createLinearGradient(0, y - r, 0, y - r * 0.3);
  e.addColorStop(0, 'rgba(4,22,10,0.75)');
  e.addColorStop(1, 'rgba(4,22,10,0)');
  ctx.fillStyle = e;
  ctx.fillRect(x - r, y - r, r * 2, r);
  // Bounce light on the lower rim.
  blurred(ctx, r * 0.18, c.rim, () => {
    ctx.lineWidth = r * 0.16;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.9, Math.PI * 0.12, Math.PI * 0.78);
    ctx.stroke();
  });
  // Shade under the cap.
  const cs = ctx.createRadialGradient(x, y - r, 0, x, y - r, r * 0.55);
  cs.addColorStop(0, 'rgba(0,0,0,0.5)');
  cs.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cs;
  ctx.fillRect(x - r, y - r, r * 2, r);
  ctx.restore();
  // Window highlight, a crisp specular point and a warm glint.
  ctx.save();
  ctx.translate(x - r * 0.4, y - r * 0.42);
  ctx.rotate(-0.7);
  ctx.scale(1, 0.58);
  const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.32);
  hg.addColorStop(0, 'rgba(255,255,255,0.85)');
  hg.addColorStop(0.5, 'rgba(255,255,255,0.32)');
  hg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(x - r * 0.45, y - r * 0.47, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,226,168,0.85)';
  ctx.beginPath();
  ctx.arc(x + r * 0.5, y - r * 0.1, r * 0.055, 0, Math.PI * 2);
  ctx.fill();
  // The cap: brushed gold with vertical ridges.
  const cg = ctx.createLinearGradient(x - capW / 2, 0, x + capW / 2, 0);
  cg.addColorStop(0, '#4d390c');
  cg.addColorStop(0.32, '#f2d98c');
  cg.addColorStop(0.55, '#b88f2c');
  cg.addColorStop(1, '#33240a');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.rect(x - capW / 2, capTop, capW, capH);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,26,4,0.45)';
  ctx.lineWidth = r * 0.03;
  for (let i = 1; i < 6; i++) {
    const cx = x - capW / 2 + (capW * i) / 6;
    ctx.beginPath();
    ctx.moveTo(cx, capTop + capH * 0.12);
    ctx.lineTo(cx, capTop + capH * 0.95);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,240,190,0.55)';
  ctx.fillRect(x - capW / 2, capTop + capH - r * 0.05, capW, r * 0.05);
  ctx.restore();
}

/** A spruce cone hanging from (x, y): rows of woody scales, lit from the upper left. */
function pineCone(ctx: Ctx, x: number, y: number, ang: number, len: number, R: () => number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const w = len * 0.4;
  // Dark body behind the scales.
  ctx.fillStyle = '#1a0d05';
  ctx.beginPath();
  ctx.ellipse(0, len * 0.52, w * 0.46, len * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const rows = 8;
  for (let r = rows - 1; r >= 0; r--) {
    const t = (r + 0.5) / rows;
    const ry = len * (0.08 + t * 0.86);
    const rw = w * Math.sin(Math.PI * (0.2 + 0.75 * t)) * 0.95;
    const sh = (len / rows) * 1.5;
    for (let j = -2; j <= 2; j++) {
      const u = (j + (r % 2) * 0.5) / 2.4;
      if (Math.abs(u) > 0.95) continue;
      const sx = u * rw * 0.55;
      const sw = (rw / 2.4) * Math.cos((u * Math.PI) / 2.2) * 1.1;
      const g = ctx.createLinearGradient(0, ry - sh * 0.5, 0, ry + sh * 0.5);
      const lit = 0.75 + 0.25 * -u + (R() - 0.5) * 0.15;
      g.addColorStop(0, '#2a1608');
      g.addColorStop(0.55, rgba(mix([92, 52, 22], [150, 96, 50], clamp01(lit - 0.4)), 1));
      g.addColorStop(1, rgba(mix([150, 98, 52], [204, 150, 92], clamp01(lit - 0.4)), 1));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(sx, ry, Math.max(0.3, sw), sh * 0.5, u * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Stalk.
  ctx.strokeStyle = '#3a2410';
  ctx.lineWidth = len * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.06);
  ctx.lineTo(0, len * 0.08);
  ctx.stroke();
  ctx.restore();
}

function drawGarland(S: number): { canvas: HTMLCanvasElement; glows: Glow[] } {
  const R = rng(1225);
  const [src, ctx] = makeCanvas(GW * S, GH * S);
  ctx.scale(S, S);
  const layers = NEEDLE_LAYERS.map((L, i) => needleLayer(L, R, i === 0));

  // Where the decorations go, per swag: [position in the swag, radius, drop below the needles, color].
  const balls: [number, number, number, BaubleColor][][] = [
    [[0.4, 7.6, 2.5, RED_BALL], [0.7, 5.2, 1, GOLD_BALL]],
    [[0.28, 5, 1.5, RED_BALL], [0.56, 7, 3, SILVER_BALL]],
    [[0.36, 7.2, 2, GOLD_BALL], [0.66, 5.4, 1, RED_BALL]],
  ];
  const lights: { x: number; y: number; ang: number }[] = [];
  for (let s = 0; s < 3; s++) {
    for (let i = 0; i < 6; i++) {
      const x = (s + (i + 0.5) / 6 + (R() - 0.5) * 0.08) * SWAG;
      lights.push({ x, y: ropeY(x) + (R() - 0.5) * 11, ang: (R() - 0.5) * 2.4 });
    }
  }

  strokeLayer(ctx, NEEDLE_LAYERS[0], layers[0]);
  strokeLayer(ctx, NEEDLE_LAYERS[1], layers[1]);

  // The light string's wire, weaving through the branches.
  ctx.strokeStyle = '#0c1b10';
  ctx.lineWidth = 0.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const pts = [...lights.map((l) => [l.x - GW, l.y]), ...lights.map((l) => [l.x, l.y]), ...lights.map((l) => [l.x + GW, l.y])];
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 2.5, x1, y1);
  }
  ctx.stroke();

  strokeLayer(ctx, NEEDLE_LAYERS[2], layers[2]);

  // Cones at the hooks, nestled in the middle layer.
  // (Seeded per hook, so the copies at the two ends of the tile match.)
  for (let s = 0; s <= 3; s++) {
    const hx = s * SWAG;
    pineCone(ctx, hx - 3, HOOK_Y + 7, 0.42, 12, rng(31 + (s % 3)));
    pineCone(ctx, hx + 3.5, HOOK_Y + 8, -0.3, 13.5, rng(41 + (s % 3)));
  }
  // Baubles hang from the underside of the garland; the tips layer covers their caps.
  for (let s = 0; s < 3; s++) {
    for (const [u, r, drop, col] of balls[s]) {
      const x = (s + u) * SWAG;
      const ay = ropeY(x) + 3;
      const y = ropeY(x) + 8 + r * 1.25 + drop;
      bauble(ctx, x, ay, x + (R() - 0.5) * 1.2, y, r, col);
    }
  }
  const glows: Glow[] = [];
  for (const l of lights) {
    for (const o of [0, GW, -GW]) {
      if (o !== 0 && Math.abs(l.x + o - GW / 2) > GW / 2 + 8) continue;
      miniBulb(ctx, l.x + o, l.y, l.ang, WARM, 0.72);
    }
    const gx = l.x - Math.sin(l.ang) * 6.6 * 0.72;
    const gy = l.y + Math.cos(l.ang) * 6.6 * 0.72;
    glows.push({ x: gx, y: gy, r: 11, color: [255, 196, 120], core: 1.5, deg: (l.ang * 180) / Math.PI, low: 0.5 });
  }

  strokeLayer(ctx, NEEDLE_LAYERS[3], layers[3]);

  // Warm light from the bulbs spilling onto the needles around them.
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (const g of glows) {
    for (const o of [0, GW, -GW]) {
      const lg = ctx.createRadialGradient(g.x + o, g.y, 0, g.x + o, g.y, 10);
      lg.addColorStop(0, 'rgba(255,196,110,0.5)');
      lg.addColorStop(0.4, 'rgba(255,170,80,0.18)');
      lg.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(g.x + o - 10, g.y - 10, 20, 20);
    }
  }
  // A little cool skylight on top, a little shade underneath.
  const sh = ctx.createLinearGradient(0, 0, 0, GH * 0.7);
  sh.addColorStop(0, 'rgba(190,220,255,0.08)');
  sh.addColorStop(0.55, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,6,2,0.25)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, 0, GW, GH);
  ctx.restore();

  // Final tile with a soft shadow, wrapped so it also repeats seamlessly.
  const [out, octx] = makeCanvas(GW * S, GH * S);
  octx.shadowColor = 'rgba(0,0,0,0.55)';
  octx.shadowBlur = 4 * S;
  octx.shadowOffsetY = 3 * S;
  for (const o of [-GW * S, 0, GW * S]) octx.drawImage(src, o, 0);
  return { canvas: out, glows };
}

/* ------------------------------------------------------------------ */
/* The string of lights under the title                                */
/* ------------------------------------------------------------------ */

/** Size of .brand-rule::before in CSS px; the rule itself spans x 8..204. */
const LW = 212;
const LH = 38;
const L_LEFT = 8;
const L_SPAN = 98;

function wireY(x: number): number {
  const u = ((((x - L_LEFT) % L_SPAN) + L_SPAN) % L_SPAN) / L_SPAN;
  return 10.5 + 3.4 * Math.sin(Math.PI * u);
}

function drawLights(S: number): { canvas: HTMLCanvasElement; glows: Glow[] } {
  const R = rng(77);
  const [c, ctx] = makeCanvas(LW * S, LH * S);
  ctx.scale(S, S);
  // The wire: two twisted strands, sagging between three hooks, fading out at both ends.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#122418';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let x = 2; x <= LW - 2; x += 0.5) {
    if (x === 2) ctx.moveTo(x, wireY(x));
    else ctx.lineTo(x, wireY(x));
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(110,152,120,0.6)';
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  for (let x = 3; x <= LW - 3; x += 1.6) {
    const y = wireY(x);
    ctx.moveTo(x - 0.3, y - 0.42);
    ctx.lineTo(x + 0.3, y + 0.32);
  }
  ctx.stroke();
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, LW, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(14 / LW, 'rgba(0,0,0,1)');
  fade.addColorStop(1 - 14 / LW, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, LW, LH);
  ctx.globalCompositeOperation = 'source-over';
  // Nine bulbs, each clipped on at its own angle.
  const glows: Glow[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const x = L_LEFT + (196 * (i + 0.5)) / n;
    const y = wireY(x) + 0.2;
    const ang = (R() - 0.5) * 0.95;
    const col = STRING_COLORS[i % STRING_COLORS.length];
    miniBulb(ctx, x, y, ang, col, 1);
    glows.push({
      x: x - Math.sin(ang) * 6.6,
      y: y + Math.cos(ang) * 6.6,
      r: 10,
      color: col.glass,
      core: 1.9,
      deg: (ang * 180) / Math.PI,
      low: 0.38,
    });
  }
  return { canvas: c, glows };
}

/* ------------------------------------------------------------------ */
/* Santa hat                                                           */
/* ------------------------------------------------------------------ */

/** Design units (the CSS box is 100:84); drawn at HAT_K pixels per unit. */
const HAT_W = 100;
const HAT_H = 84;
const HAT_K = 5;

interface Strand {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  lum: number;
  pass: number;
}

// Plush white fur, from the cool shadow deep in the pile to sunlit tips.
const FUR = ramp([[118, 128, 150], [176, 186, 204], [228, 233, 241], [255, 255, 255]], 10);

/** Draws fur strands in three depth passes, each batched by brightness. */
function drawStrands(ctx: Ctx, strands: Strand[], width: number): void {
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  for (let pass = 0; pass < 3; pass++) {
    const paths = FUR.map(() => new Path2D());
    for (const s of strands) {
      if (s.pass !== pass) continue;
      const p = paths[Math.max(0, Math.min(FUR.length - 1, Math.floor(s.lum * FUR.length)))];
      p.moveTo(s.x0, s.y0);
      p.quadraticCurveTo(s.cx, s.cy, s.x1, s.y1);
    }
    paths.forEach((p, i) => {
      ctx.strokeStyle = FUR[i];
      ctx.stroke(p);
    });
  }
}

/** A tuft of strands starting near (x, y), pointing along ang. */
function tuft(out: Strand[], R: () => number, x: number, y: number, ang: number, len: number, lum: number, pass: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = ang + (R() - 0.5) * 0.65;
    const l = len * (0.6 + R() * 0.55);
    const x0 = x + (R() - 0.5) * 1.5;
    const y0 = y + (R() - 0.5) * 1.5;
    const x1 = x0 + Math.cos(a) * l;
    const y1 = y0 + Math.sin(a) * l;
    const curl = (R() - 0.5) * 0.9 * l;
    out.push({
      x0,
      y0,
      cx: (x0 + x1) / 2 - Math.sin(a) * curl,
      cy: (y0 + y1) / 2 + Math.cos(a) * curl,
      x1,
      y1,
      lum: clamp01(lum + (R() - 0.5) * 0.14 + (i === 0 ? 0.06 : 0)),
      pass,
    });
  }
}

function brimCenter(s: number): [number, number] {
  return [12 + 63 * s, 64.6 - 1.2 * s + 2.4 * Math.sin(Math.PI * s)];
}

function drawBrim(R: () => number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(HAT_W * HAT_K, HAT_H * HAT_K);
  ctx.scale(HAT_K, HAT_K);
  const TH = 6.8;
  const center = new Path2D();
  for (let s = 0; s <= 1.0001; s += 0.05) {
    const [x, y] = brimCenter(s);
    if (s === 0) center.moveTo(x, y);
    else center.lineTo(x, y);
  }
  // A soft white pile under the strands.
  blurred(ctx, 1.4, 'rgba(214,221,232,1)', () => {
    ctx.lineWidth = TH * 1.75;
    ctx.stroke(center);
  });
  const strands: Strand[] = [];
  const capS = TH / 63;
  for (let i = 0; i < 520; i++) {
    const s = -capS + R() * (1 + 2 * capS);
    // Past either end the band is rounded off.
    const over = s < 0 ? -s / capS : s > 1 ? (s - 1) / capS : 0;
    const v = (R() * 2 - 1) * Math.sqrt(Math.max(0, 1 - over * over));
    const sc = Math.max(0, Math.min(1, s));
    const [cx, cy] = brimCenter(sc);
    const dx = 63;
    const dy = -1.2 + 2.4 * Math.PI * Math.cos(Math.PI * sc);
    const dl = Math.hypot(dx, dy);
    const tx = dx / dl;
    const ty = dy / dl;
    const ex = (s - sc) * 63;
    const x = cx + tx * ex - ty * v * TH * 0.85;
    const y = cy + ty * ex + tx * v * TH * 0.85;
    // Outward from the band's axis (or from the end's center), fluffed up at random.
    const ox = -ty * v + tx * Math.sign(s - sc) * over * 1.5;
    const oy = tx * v + ty * Math.sign(s - sc) * over * 1.5;
    const edge = Math.max(Math.abs(v), over);
    // On the front of the pile the strands face the viewer: short, every way.
    const front = edge < 0.3;
    const ang = front || R() < 0.22 ? R() * Math.PI * 2 : Math.atan2(oy, ox) + (R() - 0.5) * 1.5;
    const len = (front ? 1.4 : 2) + R() * 1.5 + edge * 1.2;
    const lum = 0.8 - 0.17 * v - 0.12 * (s - 0.5) - (v > 0 ? 0.2 * v * v : 0) + (R() - 0.5) * 0.14;
    const pass = edge > 0.72 ? 0 : edge > 0.38 ? 1 : 2;
    tuft(strands, R, x, y, ang, len, lum, pass, 8);
  }
  drawStrands(ctx, strands, 0.3);
  // Shade: the underside and the right end turn away from the light.
  ctx.globalCompositeOperation = 'source-atop';
  const vg = ctx.createLinearGradient(0, 57, 0, 74);
  vg.addColorStop(0, 'rgba(255,255,255,0.12)');
  vg.addColorStop(0.45, 'rgba(255,255,255,0)');
  vg.addColorStop(1, 'rgba(58,72,98,0.4)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, HAT_W, HAT_H);
  const hg = ctx.createLinearGradient(44, 0, 84, 0);
  hg.addColorStop(0, 'rgba(58,72,98,0)');
  hg.addColorStop(1, 'rgba(58,72,98,0.28)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, HAT_W, HAT_H);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

const POM_X = 86.5;
const POM_Y = 34;
const POM_R = 8.4;

function drawPompom(R: () => number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(HAT_W * HAT_K, HAT_H * HAT_K);
  ctx.scale(HAT_K, HAT_K);
  blurred(ctx, 1, 'rgba(214,221,232,1)', () => {
    ctx.beginPath();
    ctx.arc(POM_X, POM_Y, POM_R * 0.86, 0, Math.PI * 2);
    ctx.fill();
  });
  const strands: Strand[] = [];
  for (let i = 0; i < 300; i++) {
    const rr = Math.sqrt(R()) * 0.9;
    const phi = R() * Math.PI * 2;
    const x = POM_X + Math.cos(phi) * rr * POM_R;
    const y = POM_Y + Math.sin(phi) * rr * POM_R;
    const front = rr < 0.35;
    const ang = front ? R() * Math.PI * 2 : phi + (R() - 0.5) * 1.5;
    const len = (front ? 1.3 : 1.8) + R() * 1.4 + rr * 1.3;
    // Lit from the upper left, darker toward the rim like any ball.
    const lum = 0.86 - 0.22 * ((Math.cos(phi) + Math.sin(phi)) / 1.414) * rr - 0.22 * rr * rr + (R() - 0.5) * 0.12;
    const pass = rr > 0.7 ? 0 : rr > 0.4 ? 1 : 2;
    tuft(strands, R, x, y, ang, len, lum, pass, 8);
  }
  drawStrands(ctx, strands, 0.3);
  ctx.globalCompositeOperation = 'source-atop';
  const g = ctx.createRadialGradient(POM_X - 2.8, POM_Y - 3, 0, POM_X - 1, POM_Y - 1, POM_R * 1.55);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(52,64,90,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, HAT_W, HAT_H);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

function crease(ctx: Ctx, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number, dark: string, light: string): void {
  const p = new Path2D();
  p.moveTo(x0, y0);
  p.quadraticCurveTo(cx, cy, x1, y1);
  blurred(ctx, w * 0.9, dark, () => {
    ctx.lineWidth = w;
    ctx.stroke(p);
  });
  // The ridge beside the fold catches the light (on the upper-left side).
  blurred(ctx, w * 0.7, light, () => {
    ctx.translate(-w * 0.85, -w * 0.25);
    ctx.lineWidth = w * 0.6;
    ctx.stroke(p);
  });
}

/**
 * A Santa hat in red velvet: the crown flops over to the right onto a fur
 * pompom, soft folds run up the cone, the velvet's sheen lights its outline,
 * and a plush fur band sits at the bottom.
 */
function drawHat(): HTMLCanvasElement {
  const R = rng(1912);
  const [c, ctx] = makeCanvas(HAT_W * HAT_K, HAT_H * HAT_K);
  ctx.scale(HAT_K, HAT_K);
  const body = new Path2D('M 15 64 C 16 47 23 30 38 18 C 50 9 66 5 78 10 C 86 14 91 22 90 31 L 82 33 C 80 27 75 23 69 24 C 64 26 62 35 63 45 C 64 52 66 58 68 64 Z');
  const base = ctx.createLinearGradient(16, 26, 74, 54);
  base.addColorStop(0, '#de2430');
  base.addColorStop(0.45, '#b3111c');
  base.addColorStop(1, '#640510');
  ctx.fillStyle = base;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  // The crown catches the light.
  const hl = ctx.createRadialGradient(39, 22, 0, 39, 22, 25);
  hl.addColorStop(0, 'rgba(255,118,108,0.42)');
  hl.addColorStop(1, 'rgba(255,118,108,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(0, 0, HAT_W, HAT_H);
  // Folds running up the cone and where the tip bends over.
  crease(ctx, 26, 64, 27, 44, 41, 21, 2.4, 'rgba(58,0,6,0.5)', 'rgba(255,128,118,0.26)');
  crease(ctx, 47, 64, 49, 44, 58, 17, 2.2, 'rgba(58,0,6,0.42)', 'rgba(255,128,118,0.22)');
  crease(ctx, 59, 10, 70, 13, 77, 23, 2.6, 'rgba(48,0,5,0.55)', 'rgba(255,140,128,0.25)');
  // The underside of the flopped tip and the far side of the cone are in shadow.
  blurred(ctx, 3.5, 'rgba(34,0,3,0.62)', () => {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(84, 34);
    ctx.quadraticCurveTo(74, 21, 64, 30);
    ctx.stroke();
  });
  blurred(ctx, 3.5, 'rgba(38,0,4,0.48)', () => {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(64, 34);
    ctx.quadraticCurveTo(63, 52, 69, 66);
    ctx.stroke();
  });
  // Velvet: a sheen along the whole outline.
  blurred(ctx, 2.2, 'rgba(255,150,140,0.34)', () => {
    ctx.lineWidth = 3;
    ctx.stroke(body);
  });
  // Shade cast by the fur band and the pompom.
  const ao = ctx.createLinearGradient(0, 64, 0, 52);
  ao.addColorStop(0, 'rgba(30,0,4,0.62)');
  ao.addColorStop(1, 'rgba(30,0,4,0)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, 50, HAT_W, 16);
  const ps = ctx.createRadialGradient(83, 30, 0, 83, 30, 12);
  ps.addColorStop(0, 'rgba(28,0,3,0.6)');
  ps.addColorStop(1, 'rgba(28,0,3,0)');
  ctx.fillStyle = ps;
  ctx.fillRect(68, 16, 30, 30);
  // The velvet's fine pile.
  const dark = new Path2D();
  const light = new Path2D();
  for (let i = 0; i < 2600; i++) {
    const x = 12 + R() * 80;
    const y = 3 + R() * 63;
    (R() < 0.5 ? dark : light).rect(x, y, 0.32, 0.32);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.fill(dark);
  ctx.fillStyle = 'rgba(255,168,158,0.07)';
  ctx.fill(light);
  ctx.restore();
  // Fur band and pompom, each with a soft contact shadow.
  const brim = drawBrim(R);
  const pom = drawPompom(R);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = 'rgba(30,0,4,0.35)';
  ctx.shadowBlur = 1.6 * HAT_K;
  ctx.shadowOffsetY = 0.7 * HAT_K;
  ctx.drawImage(brim, 0, 0);
  ctx.shadowColor = 'rgba(30,0,4,0.4)';
  ctx.shadowOffsetX = 0.5 * HAT_K;
  ctx.drawImage(pom, 0, 0);
  ctx.restore();
  return c;
}
