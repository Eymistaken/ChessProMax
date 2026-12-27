/**
 * Everything of Evil Gotham's that is not in the HUD: the darkness around
 * the board, the laser beams from his eyes to the squares, the red frames on
 * squares, the scares and the last picture. The sound of the room is here too:
 * his music, a hum, and something that moves in the dark now and then.
 *
 * Plain DOM over the canvas, and nothing at all in other games: `enter()`
 * builds it, `leave()` removes it. With "photosensitive safe" on (or reduced
 * motion in the system settings) nothing flashes, shakes or jumps: pictures
 * fade in and the sounds are quieter.
 */

import { h } from '../ui/dom.ts';
import { settings } from '../core/settings.ts';
import { audio, type LoopHandle, type Mood } from '../audio/audio.ts';
import type { Stage } from '../render/stage.ts';
import type { Loud, Scare } from './brain.ts';
import type { Face } from './lines.ts';
import { ART, portrait } from './panel.ts';

type Pt = { x: number; y: number };

const SCENES = ['maw', 'maw2', 'throat', 'lunge', 'dark', 'glass', 'king', 'eye', 'hand'] as const;
const SOUNDS = ['laser', 'blast', 'bam', 'ring', 'scare', 'behind', 'pane', 'hit', 'lights', 'hum', 'sting', 'whisper', 'breath', 'creak', 'teeth', 'crack', 'glass', 'riser', 'heart'].map((s) => `evil-${s}`);

/** His music at each level of darkness. */
const MOODS: Mood[] = ['calm', 'tense', 'intense', 'epic'];

/** What can be heard in the room at each level, and how many seconds apart (from, to). */
const ROOM: { sounds: string[]; every: [number, number]; gain: number }[] = [
  { sounds: ['evil-creak'], every: [55, 100], gain: 0.4 },
  { sounds: ['evil-creak', 'evil-creak', 'evil-whisper'], every: [38, 80], gain: 0.55 },
  { sounds: ['evil-creak', 'evil-whisper', 'evil-breath'], every: [26, 58], gain: 0.7 },
  { sounds: ['evil-whisper', 'evil-breath', 'evil-heart', 'evil-whisper', 'evil-teeth'], every: [18, 42], gain: 0.8 },
];

/** Some faces are heard when they appear, but not every time. */
const FACE_SOUND: Partial<Record<Face, { cat: string; gain: number; chance: number }>> = {
  beam: { cat: 'evil-teeth', gain: 0.6, chance: 0.75 },
  stare: { cat: 'evil-crack', gain: 0.4, chance: 0.3 },
  broken: { cat: 'evil-crack', gain: 0.9, chance: 1 },
};

/** How long the room rings on after the scream stops (scripts/assets/evil_audio.py): the picture goes with the scream. */
const BAM_TAIL = 550;
/** The view falls down his throat at the end. */
const SWALLOW = 330;

/** The picture that stands for each loud scare, also when it only fades in and out. */
const PICTURE = { maw: 'maw', bait: 'maw', dark: 'dark', glass: 'glass', lunge: 'lunge', steps: 'dark', pane: 'glass' } as const satisfies Record<Loud, (typeof SCENES)[number]>;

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
  private roomTimer = 0;
  private scaring = false;
  private hushed = false;
  private lastBam = -1;
  private lastFaceSound = 0;
  private offResize: (() => void) | null = null;
  private marked: { el: HTMLElement; sq: string }[] = [];
  private held: HTMLElement[] = [];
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
    audio.preload(SOUNDS);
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
      this.placeHands();
      this.fitCanvas();
    });
    this.fitCanvas();
    this.cur = [0, 0, 0];
    this.paintDark();
  }

  leave(): void {
    this.life++;
    this.stopHum(300);
    if (this.scaring || this.hushed) audio.unduck(300);
    this.hushed = false;
    cancelAnimationFrame(this.darkRaf);
    cancelAnimationFrame(this.beamRaf);
    this.beams = [];
    this.marked = [];
    this.held = [];
    this.offResize?.();
    this.offResize = null;
    this.root?.remove();
    this.root = null;
    this.level = 0;
  }

  // ------------------------------------------------------------------
  // The dark and the room tone
  // ------------------------------------------------------------------

  /** The hum, his music and the noises in the dark. `again` starts the music even if it seems to be running. */
  startSound(again = false): void {
    if (!this.root) return;
    if (!this.hum) this.hum = audio.loop('evil-hum', this.humGain());
    this.tune({ force: again, fadeMs: 4500 });
    this.listen();
  }

  /** The hum and the noises stop; the music is on its own. */
  stopHum(fadeMs = 600): void {
    this.hum?.stop(fadeMs);
    this.hum = null;
    window.clearTimeout(this.roomTimer);
  }

  private tune(o: { force?: boolean; fadeMs?: number; minHoldMs?: number; mood?: Mood } = {}): void {
    if (settings.get().musicVolume > 0.01) audio.music.play(o.mood ?? MOODS[this.level], o);
  }

  /** After the end: a song for children, from far away. */
  lullaby(): void {
    if (this.root) this.tune({ mood: 'calm', force: true, fadeMs: 3000 });
  }

  /** The next noise in the dark: somewhere to the left or the right, never at a regular time. */
  private listen(): void {
    window.clearTimeout(this.roomTimer);
    const [lo, hi] = ROOM[this.level].every;
    this.roomTimer = window.setTimeout(() => {
      if (!this.hum) return;
      const { sounds, gain } = ROOM[this.level];
      if (!audio.background && !this.scaring) this.aside(sounds[Math.floor(Math.random() * sounds.length)], gain * (this.safe ? 0.5 : 1));
      this.listen();
    }, (lo + Math.random() * (hi - lo)) * 1000);
  }

  private aside(cat: string, gain: number): void {
    audio.play(cat, { gain, pan: (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.45), rate: 0.9 + Math.random() * 0.12 });
  }

  /** A whisper at one ear. */
  murmur(): void {
    if (this.root) this.aside('evil-whisper', this.safe ? 0.4 : 0.9);
  }

  /** Teeth, or a crack in the neck, as his face changes. */
  faceSound(f: Face): void {
    const o = FACE_SOUND[f];
    const now = performance.now();
    if (!this.root || !o || this.scaring || now - this.lastFaceSound < (f === 'broken' ? 0 : 22_000) || Math.random() > o.chance) return;
    this.lastFaceSound = now;
    audio.play(o.cat, { gain: o.gain * (this.safe ? 0.5 : 1) });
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
    if (this.hum) {
      this.hum.level(this.humGain(), 1500);
      // Deeper at once; back up only after a while, so the music does not swing with every move.
      this.tune({ fadeMs: deeper ? 2600 : 6000, minHoldMs: deeper ? 8000 : 40_000 });
    }
    if (deeper && o.flicker && !this.safe) {
      audio.play('evil-lights', { gain: 0.55 });
      if (to >= 2) audio.play('evil-sting', { gain: 0.6, delay: 260 });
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

  /** Somebody behind the board holds on to it: long fingers over its edges. */
  hands(on: boolean): void {
    if (!this.root || on === !!this.held.length) return;
    if (!on) {
      for (const el of this.held.splice(0)) {
        const a = el.firstElementChild!.animate([{}, { transform: 'translateY(-105%)' }], { duration: this.safe ? 500 : 130, easing: 'ease-in', fill: 'forwards' });
        void a.finished.then(() => el.remove(), () => el.remove());
      }
      return;
    }
    audio.play('evil-creak', { gain: this.safe ? 0.4 : 0.9 });
    this.held = [0, 1].map((i) => {
      const img = this.picture('hand');
      // One finger settles after the other: the hand sinks in, stops, and takes a better hold.
      img.animate([{ transform: 'translateY(-105%)' }, { transform: 'translateY(-30%)', offset: 0.45, easing: 'ease-in-out' }, { transform: 'translateY(-34%)', offset: 0.6 }, { transform: 'translateY(0)' }], { duration: this.safe ? 1400 : 620, delay: i * 140, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'backwards' });
      img.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-3.5%)' }], { duration: 2300 + i * 500, delay: 900, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out', composite: 'add' });
      const el = h('div', { class: `ev-hand ${i ? 'r' : 'l'}` }, img);
      this.marks.appendChild(el);
      return el;
    });
    this.placeHands();
  }

  /** At the sides of the board where there is room beside it, over its top edge where there is none. */
  private placeHands(): void {
    if (!this.held.length) return;
    const L = this.stage.physLayout;
    const B = L.boardSize;
    const s = Math.round(B * 0.27);
    const over = L.boardX < B * 0.12;
    this.held.forEach((el, i) => {
      const x = over ? L.boardX + B * (i ? 0.78 : 0.22) : L.boardX + (i ? B : 0);
      const y = over ? L.boardY : L.boardY + B * 0.3;
      Object.assign(el.style, { width: `${s}px`, height: `${s}px`, transform: `translate(${x - s / 2}px, ${y}px) rotate(${over ? 0 : i ? 90 : -90}deg)${i ? ' scaleX(-1)' : ''}` });
    });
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

  /** The music stops. Whatever comes next, it is quiet until then. */
  hush(on: boolean): void {
    if (on === this.hushed || this.scaring) return;
    this.hushed = on;
    if (on) audio.duck(1, 1400);
    else audio.unduck(2500);
  }

  /**
   * Two kinds of loud ones. Four end with his mouth, at full size in a single
   * frame. What differs is what comes before: nothing at all (maw), a light
   * that goes out for nothing (bait), two eyes at the end of the room (dark) or
   * his face against the glass (glass). None of it says when. In the other
   * three (lunge, steps, pane) he comes for the player himself: approach().
   */
  async scare(kind: Scare): Promise<void> {
    if (!this.root) return;
    if (kind === 'eye') return void this.eye();
    if (kind === 'peek') return void this.peek();
    if (this.safe) return this.softScare(kind);
    const life = this.life;
    const alive = () => life === this.life && !!this.root;
    const box = this.scareEl;
    this.scaring = true;
    this.hushed = false;
    try {
      if (kind === 'lunge' || kind === 'steps' || kind === 'pane') return await this.approach(kind, alive);
      const pics = await this.arm();
      if (!alive()) return;
      if (kind === 'bait') {
        audio.duck(1, 90);
        audio.play('evil-lights', { gain: 0.6 });
        box.classList.add('black');
        await sleep(520 + Math.random() * 500);
        if (!alive()) return;
        // The light is back. That was all.
        box.classList.remove('black');
        await sleep(900 + Math.random() * 2300);
      } else if (kind === 'dark') {
        audio.duck(1, 90);
        audio.play('evil-lights', { gain: 0.6 });
        box.classList.add('black');
        await sleep(700 + Math.random() * 500);
        if (!alive()) return;
        const far = this.picture('dark');
        far.className = 'far';
        box.appendChild(far);
        audio.play('evil-breath', { gain: 0.55, pan: Math.random() < 0.5 ? -0.6 : 0.6 });
        await sleep(1100 + Math.random() * 900);
        // He is not there anymore.
        far.remove();
        await sleep(350 + Math.random() * 1500);
      } else if (kind === 'glass') {
        audio.duck(1, 90);
        const face = this.picture('glass');
        face.className = 'behind-glass';
        box.appendChild(face);
        audio.play('evil-glass', { gain: 0.7 });
        await sleep(650 + Math.random() * 350);
        face.remove();
        await sleep(500 + Math.random() * 1700);
      }
      if (!alive()) return;
      await this.bam(pics, alive);
    } finally {
      this.scaring = false;
      // The music finds its way back slowly.
      audio.unduck(6000);
      if (alive()) {
        box.className = 'ev-scare';
        box.replaceChildren();
      }
    }
  }

  /** He is there, and the player sees him come. */
  private async approach(kind: 'lunge' | 'steps' | 'pane', alive: () => boolean): Promise<void> {
    const box = this.scareEl;
    const img = this.picture(PICTURE[kind]);
    void img.decode().catch(() => {});
    box.className = `ev-scare on ${kind}`;
    box.replaceChildren();
    // Nothing is as loud as the music stopping.
    audio.duck(1, 90);
    if (kind === 'lunge') {
      // Black. Then he stands there and does nothing, for a while that is never the same.
      audio.play('evil-lights', { gain: 0.5 });
      await sleep(650);
      if (!alive()) return;
      const still = this.portrait('stare');
      still.className = 'stands';
      box.replaceChildren(still);
      await sleep(1100 + Math.random() * 1100);
      if (!alive()) return;
      // He smiles.
      const smile = this.portrait('beam');
      smile.className = 'stands';
      box.replaceChildren(smile);
      audio.play('evil-teeth', { gain: 0.5 });
      await sleep(620);
      if (!alive()) return;
      box.replaceChildren(img);
      audio.play('evil-scare', { gain: 1 });
      audio.play('evil-hit', { gain: 0.6 });
      img.animate([{ transform: 'scale(0.6)' }, { transform: 'scale(1.18)', offset: 0.13 }, { transform: 'scale(1.36)' }], { duration: 860, easing: 'cubic-bezier(0.1, 0.9, 0.2, 1)', fill: 'forwards' });
      box.animate(shakeFrames(18, 14, 0, 0), { duration: 800 });
      await sleep(840);
    } else if (kind === 'steps') {
      // The light goes, and each time it is back someone stands closer.
      audio.play('evil-lights', { gain: 0.6 });
      await sleep(650);
      if (!alive()) return;
      box.replaceChildren(img);
      for (const [scale, y, light, pan] of [[0.34, 12, 0.6, -0.7], [0.66, 8, 0.8, 0.7]] as const) {
        img.style.transform = `translateY(${y}%) scale(${scale})`;
        img.style.opacity = String(light);
        audio.play('evil-creak', { gain: 0.55, pan });
        await sleep(780);
        if (!alive()) return;
        img.style.opacity = '0';
        audio.play('evil-lights', { gain: 0.4 });
        await sleep(560);
        if (!alive()) return;
      }
      // Now he is right behind the glass, and only breathes.
      audio.play('evil-breath', { gain: 0.9 });
      await sleep(900 + Math.random() * 500);
      if (!alive()) return;
      img.style.opacity = '1';
      img.style.transform = 'translateY(6%) scale(1.6)';
      audio.play('evil-behind', { gain: 0.95 });
      box.animate(shakeFrames(12, 14, 0, 0), { duration: 620 });
      await sleep(700);
    } else {
      // He is on the other side of the screen, until he hits it.
      box.replaceChildren(img);
      audio.play('evil-glass', { gain: 0.8 });
      img.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 0.8, transform: 'scale(1)' }], { duration: 1900, easing: 'ease-in', fill: 'forwards' });
      await sleep(2300);
      if (!alive()) return;
      audio.play('evil-pane', { gain: 1 });
      img.animate([{ opacity: 1, transform: 'scale(1.18)' }, { opacity: 1, transform: 'scale(1.1)' }], { duration: 480, fill: 'forwards' });
      box.animate(shakeFrames(22, 14, 0, 0), { duration: 420 });
      await sleep(900);
    }
    if (!alive()) return;
    box.replaceChildren();
    await sleep(kind === 'pane' ? 160 : 300);
  }

  /**
   * The pictures are on the screen before the jump, as good as invisible:
   * decoded and uploaded, so that it takes one frame and not a few.
   */
  private async arm(): Promise<HTMLImageElement[]> {
    const pics = (['maw', 'maw2', 'throat'] as const).map((n) => {
      const img = this.picture(n);
      img.className = `jump ${n}`;
      return img;
    });
    this.scareEl.className = 'ev-scare on armed';
    this.scareEl.replaceChildren(h('div', { class: 'jaw' }, pics[0], pics[1]), pics[2]);
    await Promise.race([Promise.all(pics.map((p) => p.decode().catch(() => {}))), sleep(500)]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return pics;
  }

  /** BAM. */
  private async bam([maw, maw2, throat]: HTMLImageElement[], alive: () => boolean): Promise<void> {
    const box = this.scareEl;
    const jaw = maw.parentElement!;
    const takes = audio.lengths('evil-bam');
    let take = Math.floor(Math.random() * Math.max(1, takes.length));
    if (takes.length > 1 && take === this.lastBam) take = (take + 1) % takes.length;
    this.lastBam = take;
    const scream = Math.max(900, (takes[take] || 2050) - BAM_TAIL);
    const hold = scream - SWALLOW;
    audio.duck(1, 20);
    audio.play('evil-bam', { variant: take, jitter: 0 });
    maw.style.opacity = '1';
    box.className = 'ev-scare on bam';
    const start = performance.now();
    jaw.animate([{ transform: 'scale(0.92)', easing: 'cubic-bezier(0.05, 0.9, 0.2, 1)' }, { transform: 'scale(1.2)', offset: 75 / scream, easing: 'linear' }, { transform: 'scale(1.42)', offset: hold / scream, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' }, { transform: 'scale(4)' }], { duration: scream, fill: 'forwards' });
    box.animate(shakeFrames(38, Math.round(scream / 36), 0.55), { duration: scream });
    // The jaws work: two pictures, never in an even rhythm.
    let wide = false;
    while (performance.now() - start < hold && alive()) {
      await sleep(Math.min(55 + Math.random() * 75, Math.max(1, hold - (performance.now() - start))));
      wide = !wide;
      maw2.style.opacity = wide ? '1' : '0';
    }
    if (!alive()) return;
    // The teeth fill the screen: nothing of him is left at the edges.
    throat.style.opacity = '1';
    jaw.style.visibility = 'hidden';
    throat.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(3.6)' }], { duration: SWALLOW, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' });
    await sleep(Math.max(0, scream - (performance.now() - start)));
    if (!alive()) return;
    // Nothing. Only the ears still ring. Then the light is on, and he sits there as if nothing had happened.
    box.className = 'ev-scare on black';
    box.replaceChildren();
    audio.play('evil-ring', { variant: take, jitter: 0 });
    await sleep(850 + Math.random() * 900);
  }

  /** One of his portraits, as a new element. */
  private portrait(f: Face): HTMLImageElement {
    return h('img', { src: portrait(f), alt: '', draggable: 'false' }) as HTMLImageElement;
  }

  /** The same pictures without the jump: they fade in and out. */
  private async softScare(kind: Loud): Promise<void> {
    const life = this.life;
    this.hush(false);
    const img = this.picture(PICTURE[kind]);
    this.scareEl.className = 'ev-scare on soft';
    this.scareEl.replaceChildren(img);
    const a = this.scareEl.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0.85, offset: 0.65 }, { opacity: 0 }], { duration: 2400, easing: 'ease-in-out' });
    audio.play('evil-breath', { gain: 0.4 });
    await a.finished.catch(() => {});
    if (life !== this.life || !this.root) return;
    this.scareEl.className = 'ev-scare';
    this.scareEl.replaceChildren();
  }

  /** One eye opens behind the board while he asks something. */
  private eye(): void {
    const img = this.picture('eye');
    img.className = 'ev-eye-pic';
    audio.play('evil-heart', { gain: this.safe ? 0.35 : 0.7, jitter: 0 });
    this.behind.appendChild(img);
    img.animate([{ opacity: 0 }, { opacity: 0.5, offset: 0.25 }, { opacity: 0.42, offset: 0.7 }, { opacity: 0 }], { duration: 5200, easing: 'ease-in-out' }).finished.then(() => img.remove(), () => img.remove());
  }

  /** Someone leans in from the edge of the screen, and is gone again. */
  private peek(): void {
    const img = this.picture('dark');
    img.className = 'ev-peek';
    audio.play('evil-breath', { gain: this.safe ? 0.35 : 0.7, pan: -0.85 });
    this.behind.appendChild(img);
    img
      .animate([{ transform: 'translateX(-62%)', opacity: 0 }, { transform: 'translateX(-46%)', opacity: 0.9, offset: 0.35 }, { transform: 'translateX(-44%)', opacity: 0.9, offset: 0.9 }, { transform: 'translateX(-44%)', opacity: 0 }], { duration: 3600, easing: 'ease-out' })
      .finished.then(() => img.remove(), () => img.remove());
  }

  // ------------------------------------------------------------------
  // The last picture
  // ------------------------------------------------------------------

  /** A picture, his last words and the count. Resolves with a tap or after a while. */
  async card(pic: 'king' | 'dark' | 'broken', words: string, stats: string[], hint: string): Promise<void> {
    if (!this.root) return;
    const life = this.life;
    const img = pic === 'broken' ? this.portrait(pic) : this.picture(pic);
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

/** `rest` is how much of the shaking is left at the end. */
function shakeFrames(px: number, n = 14, rest = 0, turn = px / 16): Keyframe[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const k = 1 - (1 - rest) * (i / n);
    const by = (v: number) => ((Math.random() * 2 - 1) * v * k).toFixed(1);
    return { transform: `translate(${by(px)}px, ${by(px)}px) rotate(${by(turn)}deg)` };
  });
}
