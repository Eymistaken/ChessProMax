import { Graphics } from 'pixi.js';
import type { PieceType } from '../analysis/types.ts';

/**
 * Movement sigils: each piece's way of moving drawn as a bold arrow glyph,
 * like the "chaos star" over a queen or the L-pinwheel behind a knight in
 * chess edits. Drawn centered at (0, 0), roughly `size` across.
 */

export type SigilStyle = 'black' | 'white' | 'neon';

interface Pen {
  fill: number;
  stroke: number;
  outline: number;
}

const PENS: Record<SigilStyle, Pen> = {
  black: { fill: 0x0a0908, stroke: 0x0a0908, outline: 0 },
  white: { fill: 0xffffff, stroke: 0x0a0908, outline: 1 },
  neon: { fill: 0xffffff, stroke: 0xffffff, outline: 0 },
};

/** Polyline path with an arrowhead at its last point. */
function arrowPath(g: Graphics, pts: [number, number][], w: number, head: number, pen: Pen, pass: 'outline' | 'fill'): void {
  const n = pts.length;
  const [ax, ay] = pts[n - 2];
  const [bx, by] = pts[n - 1];
  const ang = Math.atan2(by - ay, bx - ax);
  // Shorten the last segment so the shaft ends inside the head.
  const shaft = pts.map((p) => [...p] as [number, number]);
  shaft[n - 1] = [bx - Math.cos(ang) * head * 0.8, by - Math.sin(ang) * head * 0.8];
  const headPts = [
    bx,
    by,
    bx - Math.cos(ang) * head + Math.cos(ang + Math.PI / 2) * head * 0.72,
    by - Math.sin(ang) * head + Math.sin(ang + Math.PI / 2) * head * 0.72,
    bx - Math.cos(ang) * head + Math.cos(ang - Math.PI / 2) * head * 0.72,
    by - Math.sin(ang) * head + Math.sin(ang - Math.PI / 2) * head * 0.72,
  ];
  const line = (width: number, color: number, cap: 'butt' | 'square') => {
    g.moveTo(shaft[0][0], shaft[0][1]);
    for (let i = 1; i < shaft.length; i++) g.lineTo(shaft[i][0], shaft[i][1]);
    g.stroke({ width, color, cap, join: 'miter' });
  };
  if (pass === 'outline') {
    if (!pen.outline) return;
    // Square cap: the outline also closes the tail end of the shaft (a butt cap
    // left the pawn's tail open, the fill ending flush with its outline).
    line(w + w * 0.5, pen.stroke, 'square');
    g.poly(headPts).stroke({ width: w * 0.5, color: pen.stroke, join: 'miter' });
    return;
  }
  line(w, pen.fill, 'butt');
  g.poly(headPts).fill(pen.fill);
}

function hub(g: Graphics, r: number, pen: Pen, shape: 'square' | 'diamond' | 'circle', pass: 'outline' | 'fill'): void {
  const draw = () => {
    if (shape === 'square') g.rect(-r, -r, r * 2, r * 2);
    else if (shape === 'diamond') g.poly([0, -r * 1.3, r * 1.3, 0, 0, r * 1.3, -r * 1.3, 0]);
    else g.circle(0, 0, r);
  };
  if (pass === 'outline') {
    if (!pen.outline) return;
    draw();
    g.stroke({ width: r * 0.6, color: pen.stroke });
    return;
  }
  draw();
  g.fill(pen.fill);
}

export function makeSigil(type: PieceType, size: number, style: SigilStyle = 'white'): Graphics {
  const g = new Graphics();
  const pen = PENS[style];
  const R = size / 2;
  const w = size * 0.075;
  const head = size * 0.17;
  const dir = (a: number, len: number): [number, number] => [Math.cos(a) * len, Math.sin(a) * len];
  for (const pass of ['outline', 'fill'] as const) {
    const arrowPathP = (gg: Graphics, pts: [number, number][], ww: number, hh: number, pp: Pen) => arrowPath(gg, pts, ww, hh, pp, pass);
    const hubP = (gg: Graphics, r: number, pp: Pen, shape: 'square' | 'diamond' | 'circle') => hub(gg, r, pp, shape, pass);
    switch (type) {
      case 'q':
      case 'k': {
        // Queen: the eight-direction "chaos star". King: the same, one step
        // long. The king's heads are smaller so the eight of them stay apart
        // (at the queen's head size they merged into a snowflake blob).
        const len = type === 'q' ? R : R * 0.74;
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 4;
          arrowPathP(g, [dir(a, R * 0.12), dir(a, len)], type === 'q' ? w : w * 0.85, type === 'q' ? head : head * 0.6, pen);
        }
        hubP(g, R * (type === 'q' ? 0.13 : 0.2), pen, type === 'q' ? 'circle' : 'square');
        break;
      }
      case 'r': {
        for (let i = 0; i < 4; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 2;
          arrowPathP(g, [dir(a, R * 0.16), dir(a, R)], w * 1.15, head, pen);
        }
        // A clear square boss (just wider than the arms it left notches where they met).
        hubP(g, R * 0.22, pen, 'square');
        break;
      }
      case 'b': {
        for (let i = 0; i < 4; i++) {
          const a = -Math.PI / 4 + (i * Math.PI) / 2;
          arrowPathP(g, [dir(a, R * 0.16), dir(a, R)], w * 1.1, head, pen);
        }
        hubP(g, R * 0.14, pen, 'diamond');
        break;
      }
      case 'n': {
        // All eight L-moves: two squares out, then one to either side. The
        // shape is mirror-symmetric (a cross with T-shaped ends).
        const u = R * 0.44;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          const rot = (x: number, y: number): [number, number] => [
            x * Math.cos(a) - y * Math.sin(a),
            x * Math.sin(a) + y * Math.cos(a),
          ];
          arrowPathP(g, [rot(0, -u * 0.38), rot(0, -u * 2)], w * 1.05, head * 0.01 + 0.001, pen);
          arrowPathP(g, [rot(0, -u * 2), rot(u * 1.05, -u * 2)], w * 1.05, head * 0.85, pen);
          arrowPathP(g, [rot(0, -u * 2), rot(-u * 1.05, -u * 2)], w * 1.05, head * 0.85, pen);
        }
        hubP(g, R * 0.15, pen, 'square');
        break;
      }
      case 'p': {
        arrowPathP(g, [[0, R * 0.75], [0, -R]], w * 1.2, head * 1.1, pen);
        arrowPathP(g, [[-R * 0.08, R * 0.1], [-R * 0.62, -R * 0.45]], w * 0.75, head * 0.7, pen);
        arrowPathP(g, [[R * 0.08, R * 0.1], [R * 0.62, -R * 0.45]], w * 0.75, head * 0.7, pen);
        break;
      }
    }
  }
  return g;
}
