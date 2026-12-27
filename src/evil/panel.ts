/**
 * Evil Gotham's place in the HUD: his face in the dark, one white speech
 * bubble and the player's answers as buttons. There is no log on purpose:
 * he says one thing at a time and it is gone when he says the next.
 *
 * It shares the class of the ChatGPT chat, so it gets the same place in every
 * layout (side panel, dock, bubble over the board); styles/evil.css does the rest.
 */

import { h } from '../ui/dom.ts';
import { audio } from '../audio/audio.ts';
import type { Delivery, Face, Spoken } from './lines.ts';

export const ART = (import.meta.env?.BASE_URL || './') + 'assets/evil/';
/** The picture of a face. Go through this and not a file name: a face that is gone then fails the type check. */
export const portrait = (f: Face): string => `${ART}${f}.webp`;
export const FACES: Face[] = ['idle', 'stare', 'smile', 'grin', 'beam', 'gape', 'lamps', 'mad', 'teacher', 'broken'];

/** The face he waits with at each level of darkness. Nothing announces the change. */
export const RESTING: Face[] = ['idle', 'stare', 'smile', 'grin'];

/** Characters per second and the length of a `~` pause (ms) for each way of talking. */
const PACE: Record<Delivery, { cps: number; pause: number }> = {
  calm: { cps: 21, pause: 560 },
  question: { cps: 46, pause: 300 },
  shout: { cps: 0, pause: 380 },
  disgust: { cps: 27, pause: 640 },
  sarcasm: { cps: 24, pause: 480 },
};

export interface Choice {
  id: string;
  label: string;
}

type Pt = { x: number; y: number };

/** Where the eyes are in every portrait, as fractions of the image. */
const EYES: Pt[] = [
  { x: 0.3965, y: 0.378 },
  { x: 0.6035, y: 0.378 },
];

/** Splits a line into parts between pauses; `em` marks the words he leans on. */
export function parseSpeech(text: string): { ch: string; em: boolean }[][] {
  const parts: { ch: string; em: boolean }[][] = [];
  for (const raw of text.split('~')) {
    const part: { ch: string; em: boolean }[] = [];
    let em = false;
    for (const ch of raw.trim()) {
      if (ch === '*') em = !em;
      else part.push({ ch, em });
    }
    if (part.length) parts.push(part);
  }
  return parts;
}

export class EvilPanel {
  readonly el: HTMLElement;
  private faceEl: HTMLElement;
  private imgs = new Map<Face, HTMLImageElement>();
  private bubble: HTMLElement;
  private over: HTMLElement;
  private text: HTMLElement;
  private answers: HTMLElement;
  private patience: HTMLElement;
  private pending: ((id: string | undefined) => void) | null = null;
  private token = 0;
  private rush = false;
  /** A sentence is still coming out. */
  private talking = false;
  private idleTimer = 0;
  /** Called when a shouted part appears. */
  onShout: (() => void) | null = null;
  /** Called when his face changes. */
  onFace: ((f: Face) => void) | null = null;
  /** The face he waits with (see RESTING). */
  private rest: Face = 'idle';
  private other = h('img', { class: 'ev-other', alt: '', draggable: 'false', decoding: 'async' }) as HTMLImageElement;
  /** 1 = normal, 2 = twice as fast (short clocks). */
  speed = 1;

  constructor() {
    this.faceEl = h('div', { class: 'ev-face', 'aria-hidden': 'true' });
    for (const f of FACES) {
      const img = h('img', { alt: '', draggable: 'false', decoding: 'async' }) as HTMLImageElement;
      this.imgs.set(f, img);
      this.faceEl.appendChild(img);
    }
    this.faceEl.append(this.other, h('i', { class: 'ev-eye ev-eye-l' }), h('i', { class: 'ev-eye ev-eye-r' }));
    this.over = h('div', { class: 'ev-over' });
    this.text = h('p', { class: 'ev-text' });
    this.patience = h('div', { class: 'ev-patience' }, h('i', {}));
    this.bubble = h('div', { class: 'ev-bubble empty' }, this.over, this.text, this.patience);
    this.answers = h('div', { class: 'ev-answers', role: 'group' });
    this.el = h('section', { class: 'gpt-chat evil-chat hidden', 'aria-label': 'Evil Gotham' }, this.faceEl, h('div', { class: 'ev-talk', role: 'log', 'aria-live': 'polite' }, this.bubble), this.answers);
    this.setFace('idle');
    // A tap finishes the sentence (and brings the phone bubble back).
    this.el.addEventListener('pointerdown', () => {
      this.rush = true;
      this.wake();
    });
  }

  /** Loads the portraits (once), so a face never pops in late. */
  load(): void {
    for (const [f, img] of this.imgs) if (!img.src) img.src = portrait(f);
    if (!this.other.src) this.other.src = `${ART}other.webp`;
  }

  show(on: boolean): void {
    if (on) this.load();
    this.el.classList.toggle('hidden', !on);
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden') && this.el.isConnected;
  }

  reset(): void {
    this.cancel();
    this.say(null);
    this.rest = 'idle';
    this.relax();
    this.charge(false);
    this.el.classList.remove('idle', 'asking');
  }

  /** Stops talking; an open question resolves with undefined. */
  cancel(): void {
    this.token++;
    // Cut off in the middle: half a sentence does not stay.
    if (this.talking) this.bubble.classList.add('empty');
    this.talking = false;
    this.resolve(undefined);
    this.answers.replaceChildren();
    this.bubble.classList.remove('waiting');
    this.scheduleIdle();
  }

  /** Sets how bad his resting face is; it shows at once when he is not saying anything. */
  settle(level: number): void {
    const was = this.rest;
    this.rest = RESTING[Math.max(0, Math.min(RESTING.length - 1, level))];
    if (this.el.dataset.face === was && !this.talking) this.relax();
  }

  /** Back to the face he waits with. */
  relax(): void {
    this.setFace(this.rest);
  }

  /** While the player looks at the board: one step worse than his resting face. */
  creep(): void {
    this.setFace(RESTING[RESTING.indexOf(this.rest) + 1] ?? 'beam');
  }

  setFace(f: Face): void {
    if (this.el.dataset.face !== f) this.onFace?.(f);
    this.el.dataset.face = f;
    for (const [k, img] of this.imgs) img.classList.toggle('on', k === f);
  }

  /** For a moment there is something else where his mouth was. Nobody mentions it. */
  glimpse(ms: number): void {
    this.faceEl.classList.add('other');
    window.setTimeout(() => this.faceEl.classList.remove('other'), ms);
  }

  /** The eyes light up (just before a shot). */
  charge(on: boolean): void {
    this.faceEl.classList.toggle('charged', on);
  }

  /** The eyes on the screen (client px), or null while the portrait is not on it. */
  eyes(): [Pt, Pt] | null {
    if (!this.visible || this.el.closest('.cut, .hidden, .an-on')) return null;
    const r = this.faceEl.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    // The portrait is square and fills the box's height.
    const s = Math.min(r.width, r.height);
    const x = r.left + (r.width - s) / 2;
    const y = r.top + (r.height - s) / 2;
    return EYES.map((e) => ({ x: x + e.x * s, y: y + e.y * s })) as [Pt, Pt];
  }

  /**
   * He says it: slowly, with his pauses, or all at once when he shouts.
   * Resolves once it is out and had time to be read. `null` empties the
   * bubble. `over` keeps the question he is shouting about above the line.
   */
  async say(s: Spoken | null, o: { hold?: number; over?: string } = {}): Promise<void> {
    const token = ++this.token;
    this.bubble.classList.remove('shake', 'waiting');
    if (!s) {
      this.text.replaceChildren();
      this.over.textContent = '';
      this.bubble.classList.add('empty');
      this.scheduleIdle();
      return;
    }
    this.wake();
    this.rush = false;
    this.talking = true;
    const pace = PACE[s.delivery];
    const parts = parseSpeech(s.text);
    const reduced = document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const spans: HTMLElement[][] = parts.map((p) => p.map(({ ch, em }) => h('span', em ? { class: 'em' } : {}, ch)));
    const shout = s.delivery === 'shout';
    if (shout) {
      // A breath of silence makes it land.
      this.bubble.classList.add('empty');
      await this.pause(150, token);
      if (token !== this.token) return;
    }
    this.over.textContent = (o.over ?? '').replace(/[~*]/g, '').replace(/\s+/g, ' ').trim();
    this.bubble.dataset.d = s.delivery;
    this.setFace(s.face === 'idle' ? this.rest : s.face);
    this.text.replaceChildren(...spans.flatMap((p, i) => (i ? [document.createTextNode(' '), ...p] : p)));
    this.text.setAttribute('aria-label', parts.map((p) => p.map((c) => c.ch).join('')).join(' '));
    this.bubble.classList.remove('empty');
    for (let i = 0; i < spans.length; i++) {
      if (i > 0) await this.pause(pace.pause, token);
      if (token !== this.token) return;
      if (shout) {
        for (const e of spans[i]) e.classList.add('on');
        this.bubble.classList.remove('shake');
        void this.bubble.offsetWidth;
        if (!reduced) this.bubble.classList.add('shake');
        this.onShout?.();
        await this.pause(260, token);
      } else if (reduced) {
        for (const e of spans[i]) e.classList.add('on');
      } else {
        // Revealed by the clock, a few characters per frame when it runs behind.
        const start = performance.now();
        let done = 0;
        while (done < spans[i].length) {
          const upTo = this.rush ? spans[i].length : Math.min(spans[i].length, 1 + Math.floor(((performance.now() - start) / 1000) * pace.cps * this.speed));
          for (; done < upTo; done++) spans[i][done].classList.add('on');
          if (done < spans[i].length) await new Promise((r) => setTimeout(r, 24));
          if (token !== this.token) return;
        }
      }
    }
    this.talking = false;
    const hold = o.hold ?? Math.min(1900, 520 + s.text.length * 14);
    this.rush = false;
    if (hold) await this.pause(hold / this.speed, token);
    if (token === this.token) this.scheduleIdle();
  }

  /** A pause that a tap cuts short. */
  private async pause(ms: number, token: number): Promise<void> {
    const end = performance.now() + ms / this.speed;
    while (performance.now() < end && token === this.token && !this.rush) await new Promise((r) => setTimeout(r, Math.min(40, Math.max(4, end - performance.now()))));
  }

  /** The answer buttons. Resolves with the id pressed, or undefined when canceled. */
  ask(choices: Choice[], q: string, patienceMs: number): Promise<string | undefined> {
    this.resolve(undefined);
    this.wake();
    this.el.classList.add('asking');
    this.answers.dataset.q = q;
    this.wait(patienceMs);
    const btns = choices.map((c) => {
      const b = h('button', { class: 'ev-btn', type: 'button' }, c.label) as HTMLButtonElement;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.pending) return;
        audio.ui('ui-click');
        b.classList.add('picked');
        for (const x of btns) x.disabled = true;
        const left = [...btns];
        window.setTimeout(() => left.forEach((x) => x.remove()), 420);
        this.resolve(c.id);
      });
      return b;
    });
    this.answers.replaceChildren(...btns);
    return new Promise((res) => (this.pending = res));
  }

  /** The thin line under the question runs out with his patience. */
  wait(ms: number): void {
    this.bubble.classList.remove('waiting');
    if (ms <= 0) return;
    this.bubble.style.setProperty('--wait', `${Math.round(ms)}ms`);
    void this.bubble.offsetWidth;
    this.bubble.classList.add('waiting');
  }

  /** The buttons go (he gave up waiting). */
  closeAnswers(): void {
    this.resolve(undefined);
    this.answers.replaceChildren();
    this.bubble.classList.remove('waiting');
  }

  private resolve(id: string | undefined): void {
    const p = this.pending;
    this.pending = null;
    this.el.classList.remove('asking');
    this.bubble.classList.remove('waiting');
    p?.(id);
  }

  wake(): void {
    window.clearTimeout(this.idleTimer);
    this.el.classList.remove('idle');
  }

  /** Where the panel floats over the board (small screens) it fades when nothing is going on. */
  private scheduleIdle(): void {
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      if (!this.pending) this.el.classList.add('idle');
    }, this.bubble.classList.contains('empty') ? 350 : 4200);
  }
}
