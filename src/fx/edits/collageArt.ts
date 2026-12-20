import { Container, MeshSimple, Texture } from 'pixi.js';
import { canvasTex, heroSprite, rng } from './craft.ts';

const TAU = Math.PI * 2;
const frames = {
  eye: [0, 0, 628, 584],
  hand: [640, 214, 612, 210],
  knight: [0, 690, 628, 480],
  king: [646, 610, 588, 624],
} as const;
let paper: HTMLImageElement;
let earth: Texture;
let loading: Promise<void> | undefined;

export function loadCollage() {
  const load = async (name: string) => {
    const img = new Image();
    img.src = (import.meta.env.BASE_URL || './') + 'assets/collage/' + name;
    await img.decode();
    return img;
  };
  return loading ??= Promise.all([load('paper.webp'), load('earth.png')]).then(([sheet, map]) => {
    paper = sheet;
    earth = Texture.from(map);
  }).catch((err) => {
    loading = undefined;
    console.warn('Collage artwork unavailable', err);
  });
}

export function hasCollage() {
  return !!paper && !!earth;
}

/** Lay down a keyline following the torn edge, including the gaps between fingers. */
export function print(frame: keyof typeof frames) {
  const [x, y, w, h] = frames[frame];
  return canvasTex('paper-' + frame, w, h, (ctx) => {
    if (frame !== 'eye') {
      for (let i = 0; i < 12; i++) {
        const a = TAU * i / 12;
        ctx.drawImage(paper, x, y, w, h, 4 * Math.cos(a), 4 * Math.sin(a), w, h);
      }
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = '#f8f5ed';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(paper, x, y, w, h, 0, 0, w, h);
  });
}

/** Radius halves with each revolution. All the ticks share one continuous ribbon. */
export function spiralClock() {
  return canvasTex('spiral-clock', 1280, 1280, (ctx) => {
    const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    ctx.translate(640, 640);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const radius = (turn: number) => 620 * 2 ** -turn;
    const edge = (turn: number, fraction: number) => {
      const r = radius(turn) * fraction;
      ctx.lineTo(r * Math.sin(turn * TAU), -r * Math.cos(turn * TAU));
    };
    for (const [outer, inner, color] of [[1, 0.57, '#e9e7df'], [0.985, 0.976, '#111'], [0.906, 0.901, '#111'], [0.6, 0.585, '#111']] as const) {
      ctx.beginPath();
      for (let i = 0; i <= 1800; i++) edge(i / 300, outer);
      for (let i = 1800; i >= 0; i--) edge(i / 300, inner);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    for (let i = 0; i < 360; i++) {
      const t = (i + 2.5) / 60;
      const r = radius(t);
      ctx.save();
      ctx.rotate(t * TAU);
      ctx.fillRect(-0.003 * r, -0.964 * r, 0.006 * r, (i % 5 ? 0.024 : 0.054) * r);
      ctx.translate(0, -0.755 * r);
      ctx.rotate(0.11);
      if (i % 5 === 0) {
        ctx.font = 'bold ' + (0.31 * r) + 'px "Times New Roman", serif';
        ctx.fillText(roman[i / 5 % 12], 0, 0.017 * r, r * 0.32);
      }
      ctx.restore();
    }
    const random = rng(1972);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = '#11111122';
    for (let i = 0; i < 26000; i++) ctx.fillRect(random() * 1280 - 640, random() * 1280 - 640, random() * 2, 1);
  });
}

/** Orthographic globe. Longitudes slide under a stationary band of twilight. */
export function globe(parent: Container) {
  const ball = parent.addChild(new Container());
  const steps = 48;
  const pos: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let j = 0; j <= steps; j++) {
    const lat = Math.PI * (j / steps - 0.5);
    for (let i = 0; i <= steps; i++) {
      const lon = Math.PI * (i / steps - 0.5);
      pos.push(Math.cos(lat) * Math.sin(lon), Math.sin(lat));
      uv.push(0.25 + i / steps * 0.5, j / steps);
      const n = j * (steps + 1) + i;
      if (i && j) indices.push(n - steps - 2, n - steps - 1, n, n - steps - 2, n, n - 1);
    }
  }
  const uvs = new Float32Array(uv);
  const mesh = ball.addChild(new MeshSimple({ texture: earth, vertices: new Float32Array(pos), uvs, indices: new Uint32Array(indices) }));
  mesh.autoUpdate = false;
  mesh.rotation = -0.32;
  const light = canvasTex('earth-light', 512, 512, (ctx) => {
    const g = ctx.createRadialGradient(166, 156, 35, 256, 256, 256);
    g.addColorStop(0, '#fefff622');
    g.addColorStop(0.48, '#0b173000');
    g.addColorStop(0.85, '#060b1a83');
    g.addColorStop(0.97, '#030712de');
    g.addColorStop(1, '#9ddfffcc');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(256, 256, 256, 0, TAU);
    ctx.fill();
  });
  ball.addChild(heroSprite(light, 2));
  return (t: number, x: number, y: number, radius: number) => {
    ball.position.set(x, y);
    ball.scale.set(radius);
    for (let i = 0; i < uvs.length; i += 2) uvs[i] = uv[i] - 0.105 + 0.23 * t;
    mesh.geometry.getBuffer('aUV').update();
  };
}
