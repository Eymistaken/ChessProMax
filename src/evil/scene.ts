/**
 * Everything of Evil Gotham's that is not in the HUD: the darkness around
 * the board, the laser beams from his eyes to the squares, the red frames on
 * squares, the scares and the last picture.
 *
 * Plain DOM over the canvas, and nothing at all in other games: `enter()`
 * builds it, `leave()` removes it. With "photosensitive safe" on (or reduced
 * motion in the system settings) nothing flashes, shakes or jumps: pictures
 * fade in and the sounds are quieter.
 */

import { h } from '../ui/dom.ts';
import { audio, type LoopHandle } from '../audio/audio.ts';
import type { Stage } from '../render/stage.ts';
import type { Scare } from './brain.ts';
import { ART } from './panel.ts';

type Pt = { x: number; y: number };

const SCENES = ['scream', 'shadow', 'glass', 'king', 'eye'] as const;

/** Darkness at the middle of the board, at its corners and around it, for each level. */
const DARK: [number, number, number][] = [
  [0, 0.06, 0.62],
  [0.02, 0.22, 0.86],
  [0.06, 0.38, 0.96],
  [0.1, 0.5, 1],
];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class EvilScene {
  private root: HTMLElement | null = null;
  private darkEl!: HTMLElement;
  private behind!: HTMLElement;
  private marks!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private black!: HTMLElement;
  private scareEl!: HTMLElement;
  private cardEl!: HTMLElement;
  private pics = new Map<string, HTMLImageElement>();
  private level = 0;
  private cur: [number, number, number] = [0, 0, 0];
  private darkRaf = 0;
  private hum: LoopHandle | null = null;
  private offResize: (() => void) | null = null;
  private marked: { el: HTMLElement; sq: string }[] = [];
  private beams: { from: Pt[]; to: Pt; until: number; born: number; power: number }[] = [];
  private beamRaf = 0;
  /** Bumped by leave(): scares still running stop drawing. */
  private life = 0;

  constructor(private stage: Stage) {}

  get safe(): boolean {
    return document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Loads the big pictures, so a scare is never late. */
  preload(): void {
    for (const s of SCENES) {
      if (this.pics.has(s)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.draggable = false;
      img.alt = '';
      img.src = `${ART}${s}.webp`;
      this.pics.set(s, img);
      void img.decode?.().catch(() => {});
    }
    audio.preload(['evil-laser', 'evil-blast', 'evil-scare', 'evil-hit', 'evil-lights', 'evil-hum']);
  }

  get active(): boolean {
    return !!this.root;
  }

  enter(): void {
    if (this.root) return;
    this.preload();
    this.darkEl = h('div', { class: 'ev-dark' });
    this.behind = h('div', { class: 'ev-behind' });
    this.marks = h('div', { class: 'ev-marks' });
    this.canvas = h('canvas', { class: 'ev-beams' }) as HTMLCanvasElement;
    this.black = h('div', { class: 'ev-black' });
    this.scareEl = h('div', { class: 'ev-scare' });
    this.cardEl = h('div', { class: 'ev-card' });
    this.root = h('div', { class: 'evil-scene', 'aria-hidden': 'true' }, this.darkEl, this.behind, this.marks, this.canvas, this.black, this.scareEl, this.cardEl);
    document.body.appendChild(this.root);
    this.offResize = this.stage.onResize(() => {
      this.paintDark();
      this.placeMarks();
      this.fitCanvas();
    });
    this.fitCanvas();
    this.cur = [0, 0, 0];
    this.paintDark();
  }

  leave(): void {
    this.life++;
    this.stopHum(300);
    cancelAnimationFrame(this.darkRaf);
    cancelAnimationFrame(this.beamRaf);
    this.beams = [];
    this.marked = [];
    this.offResize?.();
    this.offResize = null;
    this.root?.remove();
    this.root = null;
    this.level = 0;
  }

  // ------------------------------------------------------------------
  // The dark and the room tone
  // ------------------------------------------------------------------

  startHum(): void {
    if (!this.hum && this.root) this.hum = audio.loop('evil-hum', this.humGain());
  }

  stopHum(fadeMs = 600): void {
    this.hum?.stop(fadeMs);
    this.hum = null;
  }

  private humGain(): number {
    return [0.18, 0.3, 0.5, 0.75][this.level];
  }

  /** 0 the void, 1 dim, 2 dark, 3 only the board is left. */
  dark(level: number, o: { flicker?: boolean; instant?: boolean } = {}): void {
    if (!this.root) return;
    const to = Math.max(0, Math.min(3, Math.round(level)));
    const deeper = to > this.level;
    this.level = to;
    this.root.dataset.level = String(to);
    this.hum?.level(this.humGain(), 1500);
    if (deeper && o.flicker && !this.safe) {
      audio.play('evil-lights', { gain: 0.55 });
      this.darkEl.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }, { opacity: 0.5 }, { opacity: 1 }, { opacity: 0.1 }, { opacity: 1 }], { duration: 520, easing: 'steps(6, end)' });
    }
    const from = [...this.cur] as [number, number, number];
    const target = DARK[to];
    const dur = o.instant ? 0 : 1200;
    const start = performance.now();
    cancelAnimationFrame(this.darkRaf);
    const step = () => {
      const k = dur ? Math.min(1, (performance.now() - start) / dur) : 1;
      this.cur = from.map((v, i) => v + (target[i] - v) * k) as [number, number, number];
      this.paintDark();
      if (k < 1) this.darkRaf = requestAnimationFrame(step);
    };
    step();
  }

  /** The light that is left sits on the board. */
  private paintDark(): void {
    if (!this.root) return;
    const L = this.stage.physLayout;
    const [c, e, o] = this.cur;
    const cx = L.boardX + L.boardSize / 2;
    const cy = L.boardY + L.boardSize / 2;
    const r = L.boardSize;
    this.darkEl.style.background = `radial-gradient(circle at ${cx}px ${cy}px, rgba(0,0,0,${c.toFixed(3)}) 0, rgba(0,0,0,${(c + (e - c) * 0.35).toFixed(3)}) ${Math.round(r * 0.42)}px, rgba(0,0,0,${e.toFixed(3)}) ${Math.round(r * 0.71)}px, rgba(0,0,0,${o.toFixed(3)}) ${Math.round(r * 0.98)}px)`;
  }

  /** All black at once (0 alpha: back at once). */
  cutBlack(on: boolean): void {
    if (!this.root) return;
    this.black.style.transition = this.safe ? 'opacity 0.35s' : 'none';
    this.black.style.opacity = on ? '1' : '0';
  }

  // ------------------------------------------------------------------
  // Squares
  // ------------------------------------------------------------------

  /** The middle of a square on the screen (client px). */
  squarePoint(sq: string): Pt {
    const s = this.stage;
    const w = s.squareCenter(sq);
    const p = s.worldToScreen(w.x, w.y);
    return s.toClient(p.x, p.y);
  }

  mark(sq: string): void {
    if (!this.root) return;
    this.unmark();
    const el = h('i', { class: 'ev-mark' });
    this.marks.appendChild(el);
    this.marked.push({ el, sq });
    this.placeMarks();
  }

  unmark(): void {
    for (const m of this.marked) m.el.remove();
    this.marked = [];
  }

  private placeMarks(): void {
    const s = this.stage.layout.sq;
    for (const m of this.marked) {
      const p = this.squarePoint(m.sq);
      Object.assign(m.el.style, { width: `${s}px`, height: `${s}px`, transform: `translate(${p.x - s / 2}px, ${p.y - s / 2}px)` });
    }
  }

  // ------------------------------------------------------------------
  // The laser
  // ------------------------------------------------------------------

  private fitCanvas(): void {
    if (!this.root) return;
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  /** Two beams at once onto a point; they are gone again after `ms`. */
  beam(from: Pt[], to: Pt, ms: number, power = 1): void {
    if (!this.root) return;
    const now = performance.now();
    this.beams.push({ from, to, born: now, until: now + ms, power });
    if (this.beams.length === 1) this.drawBeams();
  }

  private drawBeams = (): void => {
    if (!this.root) return;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const now = performance.now();
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.beams = this.beams.filter((b) => b.until > now);
    if (!this.beams.length) return;
    const u = Math.max(3, this.stage.layout.sq * 0.06);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const b of this.beams) {
      const w = u * b.power * (this.safe ? 1 : 0.85 + Math.random() * 0.35);
      for (const f of b.from) {
        for (const [color, width] of [
          ['rgba(255,20,10,0.16)', w * 7],
          ['rgba(255,30,18,0.5)', w * 3],
          ['rgba(255,70,50,0.95)', w * 1.5],
          ['rgba(255,240,235,1)', w * 0.6],
        ] as const) {
          g.strokeStyle = color;
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(f.x, f.y);
          g.lineTo(b.to.x, b.to.y);
          g.stroke();
        }
        this.glow(g, f, w * 7);
      }
      this.glow(g, b.to, w * 15);
    }
    g.globalCompositeOperation = 'source-over';
    this.beamRaf = requestAnimationFrame(this.drawBeams);
  };

  private glow(g: CanvasRenderingContext2D, p: Pt, r: number): void {
    const grad = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    grad.addColorStop(0, 'rgba(255,235,225,0.95)');
    grad.addColorStop(0.2, 'rgba(255,60,40,0.75)');
    grad.addColorStop(1, 'rgba(255,20,10,0)');
    g.fillStyle = grad;
    g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
  }

  /** Where the beams start when his face is not on the screen: over the board. */
  fallbackEyes(): Pt[] {
    const L = this.stage.physLayout;
    const cx = L.boardX + L.boardSize / 2;
    const y = Math.max(-20, L.boardY - L.sq * 1.4);
    return [
      { x: cx - L.sq * 0.4, y },
      { x: cx + L.sq * 0.4, y },
    ];
  }

  // ------------------------------------------------------------------
  // Scares
  // ------------------------------------------------------------------

  private picture(name: string): HTMLImageElement {
    this.preload();
    return this.pics.get(name)!.cloneNode() as HTMLImageElement;
  }

  async scare(kind: Scare): Promise<void> {
    if (!this.root) return;
    if (kind === 'eye') return void this.eye();
    if (kind === 'peek') return void this.peek();
    if (this.safe) return this.softScare(kind);
    const life = this.life;
    const alive = () => life === this.life && !!this.root;
    const box = this.scareEl;
    const img = this.picture(kind);
    box.className = `ev-scare on ${kind}`;
    try {
      if (kind === 'scream') {
        // Black for a moment, then all of it at once.
        audio.play('evil-lights', { gain: 0.5 });
        await sleep(420);
        if (!alive()) return;
        box.replaceChildren(img);
        audio.play('evil-scare', { gain: 0.5 });
        img.animate([{ transform: 'scale(0.82)' }, { transform: 'scale(1.18)', offset: 0.16 }, { transform: 'scale(1.32)' }], { duration: 760, easing: 'cubic-bezier(0.1, 0.9, 0.2, 1)', fill: 'forwards' });
        box.animate(shakeFrames(18), { duration: 700 });
        await sleep(740);
      } else if (kind === 'shadow') {
        // The light goes, and each time it is back someone stands closer.
        audio.play('evil-lights', { gain: 0.6 });
        await sleep(650);
        box.replaceChildren(img);
        for (const [scale, y, light] of [[0.42, 12, 0.55], [0.72, 8, 0.75]] as const) {
          if (!alive()) return;
          img.style.transform = `translateY(${y}%) scale(${scale})`;
          img.style.opacity = String(light);
          await sleep(620);
          img.style.opacity = '0';
          audio.play('evil-lights', { gain: 0.45 });
          await sleep(420);
        }
        if (!alive()) return;
        img.style.opacity = '1';
        img.style.transform = 'translateY(6%) scale(1.5)';
        audio.play('evil-scare', { gain: 0.4 });
        box.animate(shakeFrames(12), { duration: 520 });
        await sleep(560);
      } else {
        // He is on the other side of the screen.
        box.replaceChildren(img);
        img.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 0.75, transform: 'scale(1)' }], { duration: 900, easing: 'ease-in', fill: 'forwards' });
        await sleep(980);
        if (!alive()) return;
        audio.play('evil-blast', { gain: 0.6 });
        img.animate([{ opacity: 1, transform: 'scale(1.16)' }, { opacity: 1, transform: 'scale(1.1)' }], { duration: 480, fill: 'forwards' });
        box.animate(shakeFrames(22), { duration: 420 });
        await sleep(620);
      }
      if (!alive()) return;
      box.replaceChildren();
      await sleep(kind === 'glass' ? 160 : 300);
    } finally {
      if (alive()) {
        box.className = 'ev-scare';
        box.replaceChildren();
      }
    }
  }

  /** The same pictures without the jump: they fade in and out. */
  private async softScare(kind: Scare): Promise<void> {
    const life = this.life;
    const img = this.picture(kind);
    this.scareEl.className = `ev-scare on soft ${kind}`;
    this.scareEl.replaceChildren(img);
    const a = this.scareEl.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0.85, offset: 0.65 }, { opacity: 0 }], { duration: 2400, easing: 'ease-in-out' });
    audio.play('evil-hum', { gain: 0.5 });
    await a.finished.catch(() => {});
    if (life !== this.life || !this.root) return;
    this.scareEl.className = 'ev-scare';
    this.scareEl.replaceChildren();
  }

  /** One eye opens behind the board while he asks something. */
  private eye(): void {
    const img = this.picture('eye');
    img.className = 'ev-eye-pic';
    this.behind.appendChild(img);
    img.animate([{ opacity: 0 }, { opacity: 0.5, offset: 0.25 }, { opacity: 0.42, offset: 0.7 }, { opacity: 0 }], { duration: 5200, easing: 'ease-in-out' }).finished.then(() => img.remove(), () => img.remove());
  }

  /** Someone leans in from the edge of the screen, and is gone again. */
  private peek(): void {
    const img = this.picture('shadow');
    img.className = 'ev-peek';
    this.behind.appendChild(img);
    img
      .animate([{ transform: 'translateX(-62%)', opacity: 0 }, { transform: 'translateX(-46%)', opacity: 0.9, offset: 0.35 }, { transform: 'translateX(-44%)', opacity: 0.9, offset: 0.9 }, { transform: 'translateX(-44%)', opacity: 0 }], { duration: 3600, easing: 'ease-out' })
      .finished.then(() => img.remove(), () => img.remove());
  }

  // ------------------------------------------------------------------
  // The last picture
  // ------------------------------------------------------------------

  /** A picture, his last words and the count. Resolves with a tap or after a while. */
  async card(pic: 'king' | 'shadow' | 'defeat', words: string, stats: string[], hint: string): Promise<void> {
    if (!this.root) return;
    const life = this.life;
    const img = pic === 'defeat' ? (h('img', { src: `${ART}defeat.webp`, alt: '', draggable: 'false' }) as HTMLImageElement) : this.picture(pic);
    this.cardEl.className = `ev-card on ${pic}`;
    this.cardEl.replaceChildren(img, h('div', { class: 'ev-card-text' }, h('p', { class: 'ev-words' }, words.replace(/[~*]/g, '').replace(/\s+/g, ' ').trim()), h('ul', {}, stats.map((s) => h('li', {}, s))), h('small', {}, hint)));
    let tapped!: () => void;
    const tap = new Promise<void>((r) => (tapped = r));
    const armed = window.setTimeout(() => this.cardEl.addEventListener('click', tapped, { once: true }), 700);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') tapped();
    };
    window.addEventListener('keydown', key);
    await Promise.race([tap, sleep(9000)]);
    window.clearTimeout(armed);
    window.removeEventListener('keydown', key);
    if (life !== this.life || !this.root) return;
    await this.cardEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' }).finished.catch(() => {});
    if (life !== this.life || !this.root) return;
    this.cardEl.className = 'ev-card';
    this.cardEl.replaceChildren();
    for (const a of this.cardEl.getAnimations()) a.cancel();
  }
}

function shakeFrames(px: number): Keyframe[] {
  const n = 14;
  return Array.from({ length: n + 1 }, (_, i) => {
    const k = 1 - i / n;
    return { transform: `translate(${((Math.random() * 2 - 1) * px * k).toFixed(1)}px, ${((Math.random() * 2 - 1) * px * k).toFixed(1)}px)` };
  });
}
