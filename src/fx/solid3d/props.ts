/**
 * Things on the 3D stage that are no chess pieces: drawn once on a canvas, then
 * made solid the same way as the pieces (outline, relief, walls).
 */
export const PROPS = ['wall'] as const;
export type PropName = (typeof PROPS)[number];

const SIZE = 512;

/** The same marks every time. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A castle wall with battlements, as wide as its picture and a little less than half as high. */
function wall(g: CanvasRenderingContext2D): void {
  const r = dice(7);
  const top = 290, tooth = 44, n = 7;
  const w = SIZE / (n * 2 - 1);
  g.beginPath();
  g.moveTo(0, SIZE);
  g.lineTo(0, top - tooth);
  for (let i = 0; i < n; i++) {
    const x = i * 2 * w;
    g.lineTo(x, top - tooth);
    g.lineTo(x + w, top - tooth);
    if (i === n - 1) break;
    g.lineTo(x + w, top);
    g.lineTo(x + 2 * w, top);
  }
  g.lineTo(SIZE, SIZE);
  g.closePath();
  g.save();
  g.clip();
  g.fillStyle = '#2c2a2b';
  g.fillRect(0, 0, SIZE, SIZE);
  const rows = 12, h = (SIZE - top + tooth) / rows;
  for (let y = 0; y < rows; y++) {
    let x = y % 2 ? -26 : 0;
    while (x < SIZE) {
      const l = 40 + r() * 26;
      const k = 0.72 + r() * 0.36;
      g.fillStyle = `rgb(${Math.round(150 * k)},${Math.round(146 * k)},${Math.round(142 * k)})`;
      const yy = top - tooth + y * h;
      g.beginPath();
      g.roundRect(x + 1.8, yy + 1.8, l - 3.6, h - 3.6, 4);
      g.fill();
      // A few stones are chipped.
      if (r() < 0.22) {
        g.fillStyle = 'rgba(30,28,30,.4)';
        g.beginPath();
        g.arc(x + r() * l, yy + (r() < 0.5 ? 2 : h - 3), 3 + r() * 5, 0, 7);
        g.fill();
      }
      x += l;
    }
  }
  // Darker toward the ground, worn at the top.
  const shade = g.createLinearGradient(0, top - tooth, 0, SIZE);
  shade.addColorStop(0, 'rgba(255,250,240,.12)');
  shade.addColorStop(0.35, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.42)');
  g.fillStyle = shade;
  g.fillRect(0, 0, SIZE, SIZE);
  g.restore();
}

const DRAW: Record<PropName, (g: CanvasRenderingContext2D) => void> = { wall };

export function drawProp(name: PropName): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  DRAW[name](c.getContext('2d')!);
  return c;
}
