/**
 * New Year dressing around the board: a string of lights hung along the
 * frame (twinkling, chasing or breathing in turns), holly on two corners,
 * and out-of-focus colored lights drifting far behind the board.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import type { Stage } from '../../render/stage.ts';
import { radialTexture } from '../../render/textures.ts';
import { bulbTexture, hollyTexture } from './art.ts';

const BULB_COLORS = [0xff3b30, 0xffc93c, 0x34c759, 0x3d8bff, 0xff6fcf, 0xfff1c9];

interface Bulb {
  bulb: Sprite;
  glow: Sprite | null;
  color: number;
  /** Position along the whole string (0..1) for the chase. */
  at: number;
  phase: number;
  rate: number;
}

type Pattern = 'twinkle' | 'chase' | 'breathe' | 'alternate';

export class Garland {
  root = new Container();
  private wire = new Graphics();
  private glowLayer = new Container();
  private bulbLayer = new Container();
  private bulbs: Bulb[] = [];
  private holly: Sprite[] = [];
  private t = 0;
  private pattern: Pattern = 'twinkle';
  private patternT = 0;
  private quality: 0 | 1 | 2 = 2;
  /** Slow, steady lights for photosensitive players. */
  gentle = false;

  constructor(private stage: Stage) {
    this.glowLayer.blendMode = 'add';
    this.root.addChild(this.glowLayer, this.wire, this.bulbLayer);
  }

  setQuality(q: 0 | 1 | 2): void {
    this.quality = q;
    this.layout();
  }

  /** Rebuilds the string for the board's current size and place. */
  layout(): void {
    const L = this.stage.layout;
    this.wire.clear();
    this.glowLayer.removeChildren().forEach((c) => c.destroy());
    this.bulbLayer.removeChildren().forEach((c) => c.destroy());
    for (const h of this.holly) h.destroy();
    this.holly = [];
    this.bulbs = [];
    if (!L) return;
    const sq = L.sq;
    const x0 = L.boardX;
    const y0 = L.boardY;
    const x1 = L.boardX + L.boardSize;
    const y1 = L.boardY + L.boardSize;
    const sag = sq * 0.08;
    const wireW = Math.max(1, sq * 0.018);
    // Corners in order, the string running clockwise from the top-left; outward normals per side.
    const sides: { a: [number, number]; b: [number, number]; n: [number, number] }[] = [
      { a: [x0, y0], b: [x1, y0], n: [0, -1] },
      { a: [x1, y0], b: [x1, y1], n: [1, 0] },
      { a: [x1, y1], b: [x0, y1], n: [0, 1] },
      { a: [x0, y1], b: [x0, y0], n: [-1, 0] },
    ];
    const bulbTex = bulbTexture();
    const glowTex = radialTexture(128, 0, 1.6);
    const per = 8;
    const total = per * 4;
    let idx = 0;
    sides.forEach((side) => {
      const [ax, ay] = side.a;
      const [bx, by] = side.b;
      const [nx, ny] = side.n;
      for (let i = 0; i < per; i++) {
        const t0 = i / per;
        const t1 = (i + 1) / per;
        const px0 = ax + (bx - ax) * t0;
        const py0 = ay + (by - ay) * t0;
        const px1 = ax + (bx - ax) * t1;
        const py1 = ay + (by - ay) * t1;
        // The wire droops outward between two hooks on the frame.
        const mx = (px0 + px1) / 2 + nx * sag;
        const my = (py0 + py1) / 2 + ny * sag;
        this.wire.moveTo(px0, py0).quadraticCurveTo((px0 + px1) / 2 + nx * sag * 2, (py0 + py1) / 2 + ny * sag * 2, px1, py1);
        // A bulb hangs from the lowest point of each loop, pointing away from the board.
        const b = new Sprite(bulbTex);
        b.anchor.set(0.5, 0.06);
        const hgt = sq * 0.17;
        b.scale.set(hgt / bulbTex.height);
        b.position.set(mx, my);
        b.rotation = Math.atan2(ny, nx) - Math.PI / 2;
        const color = BULB_COLORS[idx % BULB_COLORS.length];
        b.tint = color;
        this.bulbLayer.addChild(b);
        let glow: Sprite | null = null;
        if (this.quality >= 1) {
          glow = new Sprite(glowTex);
          glow.anchor.set(0.5);
          glow.tint = color;
          glow.width = glow.height = sq * (this.quality === 2 ? 0.72 : 0.55);
          glow.position.set(mx + nx * hgt * 0.55, my + ny * hgt * 0.55);
          this.glowLayer.addChild(glow);
        }
        this.bulbs.push({ bulb: b, glow, color, at: idx / total, phase: Math.random() * Math.PI * 2, rate: 0.6 + Math.random() * 1.4 });
        idx++;
      }
    });
    this.wire.stroke({ color: 0x0e2a14, width: wireW, alpha: 0.95 });
    // Holly on the top-left and bottom-right corners, leaves fanned outward.
    const hollyTex = hollyTexture();
    const hs = sq * 0.66;
    for (const [cx, cy, rot] of [
      [x0 - sq * 0.06, y0 - sq * 0.06, -Math.PI / 4],
      [x1 + sq * 0.06, y1 + sq * 0.06, (Math.PI * 3) / 4],
    ] as const) {
      const h = new Sprite(hollyTex);
      h.anchor.set(0.5);
      h.width = h.height = hs;
      h.position.set(cx, cy);
      h.rotation = rot;
      this.bulbLayer.addChild(h);
      this.holly.push(h);
    }
  }

  update(dtMs: number): void {
    if (!this.bulbs.length) return;
    const dt = dtMs / 1000;
    this.t += dt;
    this.patternT -= dt;
    if (this.patternT <= 0) {
      this.patternT = 9 + Math.random() * 7;
      const pool: Pattern[] = this.gentle ? ['breathe'] : ['twinkle', 'chase', 'breathe', 'alternate'];
      let next = pool[Math.floor(Math.random() * pool.length)];
      if (next === this.pattern && pool.length > 1) next = pool[(pool.indexOf(next) + 1) % pool.length];
      this.pattern = next;
    }
    // Low quality: steady lights, no animation.
    if (this.quality === 0) {
      for (const b of this.bulbs) b.bulb.alpha = 1;
      return;
    }
    const t = this.t;
    for (let i = 0; i < this.bulbs.length; i++) {
      const b = this.bulbs[i];
      let k: number;
      switch (this.gentle ? 'breathe' : this.pattern) {
        case 'twinkle':
          k = 0.55 + 0.45 * Math.max(0, Math.sin(t * b.rate * 2 + b.phase));
          break;
        case 'chase': {
          const w = (b.at * 6 - t * 0.9) % 1;
          const f = w < 0 ? w + 1 : w;
          k = 0.45 + 0.55 * Math.pow(Math.max(0, Math.cos(f * Math.PI * 2)), 3);
          break;
        }
        case 'alternate':
          k = (i % 2 === 0) === Math.sin(t * 1.6) > 0 ? 1 : 0.45;
          break;
        default:
          k = 0.7 + 0.3 * Math.sin(t * (this.gentle ? 0.6 : 1.1) + b.at * Math.PI * 2);
      }
      if (this.gentle) k = 0.65 + (k - 0.65) * 0.5;
      // Unlit glass is darker and slightly gray.
      const dim = 0.35 + 0.65 * k;
      b.bulb.alpha = 0.75 + 0.25 * k;
      b.bulb.tint = mul(b.color, dim);
      if (b.glow) b.glow.alpha = 0.08 + 0.34 * k * k;
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

function mul(c: number, k: number): number {
  const r = Math.round(((c >> 16) & 255) * k);
  const g = Math.round(((c >> 8) & 255) * k);
  const b = Math.round((c & 255) * k);
  return (r << 16) | (g << 8) | b;
}

/** Big soft colored lights far behind the board (city lights through falling snow). */
export class BokehLights {
  root = new Container();
  private lights: { s: Sprite; x: number; y: number; r: number; ph: number; sp: number; base: number }[] = [];
  private t = 0;

  constructor(private stage: Stage) {
    this.root.blendMode = 'add';
  }

  setQuality(q: 0 | 1 | 2): void {
    this.root.removeChildren().forEach((c) => c.destroy());
    this.lights = [];
    const n = q === 2 ? 16 : q === 1 ? 9 : 0;
    const tex = radialTexture(128, 0.55, 1.2);
    const cols = [0xffb347, 0xff5e57, 0x6fd39a, 0x7fb0ff, 0xffe3a3, 0xff8fd0];
    for (let i = 0; i < n; i++) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.tint = cols[i % cols.length];
      this.root.addChild(s);
      this.lights.push({ s, x: Math.random(), y: 0.45 + Math.random() * 0.55, r: 0.04 + Math.random() * 0.07, ph: Math.random() * 6, sp: 0.004 + Math.random() * 0.01, base: 0.05 + Math.random() * 0.08 });
    }
  }

  update(dtMs: number): void {
    const L = this.stage.layout;
    if (!L || !this.lights.length) return;
    this.t += dtMs / 1000;
    const M = Math.max(L.w, L.h);
    for (const l of this.lights) {
      l.x = (l.x + l.sp * dtMs / 1000 + 1) % 1.2;
      l.s.position.set((l.x - 0.1) * L.w, l.y * L.h + Math.sin(this.t * 0.2 + l.ph) * L.h * 0.02);
      l.s.width = l.s.height = l.r * M;
      l.s.alpha = l.base * (0.75 + 0.25 * Math.sin(this.t * 0.7 + l.ph));
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
