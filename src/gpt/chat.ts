/**
 * The chat with the ChatGPT opponent: its replies stream in word by word,
 * the player's moves show as their messages, and a meter shows how full its
 * "context window" is. When it objects to a move, the answer buttons sit
 * under its message.
 *
 * Desktop: a block in the side panel, under the opponent's card. Phones and
 * tablets: a bubble over the top of the board that fades when idle.
 */

import { h } from '../ui/dom.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';

export interface ChatButton {
  label: string;
  value: string;
  kind?: 'primary' | 'ghost';
}

type Kind = 'gpt' | 'you' | 'note';

const MAX_MESSAGES = 40;

export class GptChat {
  readonly el: HTMLElement;
  private log: HTMLElement;
  private meter: HTMLElement;
  private meterVal: HTMLElement;
  private actions: HTMLElement;
  private typingEl: HTMLElement | null = null;
  private pending: ((v: string | null) => void) | null = null;
  private token = 0;
  private idleTimer = 0;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    this.meter = h('i', { class: 'gpt-meter-fill' });
    this.meterVal = h('span', { class: 'gpt-meter-val' }, '0%');
    this.log = h('div', { class: 'gpt-log', role: 'log', 'aria-live': 'polite' });
    this.actions = h('div', { class: 'gpt-actions' });
    this.el = h(
      'section',
      { class: 'gpt-chat hidden', 'aria-label': 'ChatGPT' },
      h(
        'header',
        { class: 'gpt-head' },
        h('span', { class: 'gpt-avatar', 'aria-hidden': 'true' }, '?!'),
        h('span', { class: 'gpt-title' }, h('b', {}, 'ChatGPT'), h('small', { class: 'gpt-sub' }, t('gptSub'))),
        h('span', { class: 'gpt-meter', title: t('gptContextHint') }, h('span', { class: 'gpt-meter-label' }, t('gptContext')), h('span', { class: 'gpt-meter-bar' }, this.meter), this.meterVal),
      ),
      this.log,
      this.actions,
    );
    // A tap on the phone bubble brings it back while it fades.
    this.el.addEventListener('pointerdown', () => this.wake());
  }

  /** Put the chat into a container (the HUD panel). */
  mount(parent: HTMLElement, before?: Node | null): void {
    if (this.el.parentElement === parent && (!before || this.el.nextSibling === before)) return;
    parent.insertBefore(this.el, before ?? null);
  }

  show(on: boolean): void {
    this.el.classList.toggle('hidden', !on);
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  /** New game (or none): empty log, no buttons, any open question answered with null. */
  reset(): void {
    this.token++;
    this.resolve(null);
    this.log.replaceChildren();
    this.actions.replaceChildren();
    this.typingEl = null;
    this.setContext(0);
    this.el.classList.remove('idle', 'asking');
  }

  /** Re-reads the labels (the interface language changed). */
  relabel(): void {
    this.el.querySelector('.gpt-sub')!.textContent = t('gptSub');
    this.el.querySelector('.gpt-meter-label')!.textContent = t('gptContext');
    this.el.querySelector('.gpt-meter')!.setAttribute('title', t('gptContextHint'));
  }

  setContext(frac: number): void {
    const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
    this.meter.style.width = `${pct}%`;
    this.meterVal.textContent = `${pct}%`;
    this.el.classList.toggle('ctx-high', pct >= 75);
  }

  /** The "thinking" dots at the end of the log. */
  typing(on: boolean): void {
    if (on) {
      if (this.typingEl) return;
      this.typingEl = h('div', { class: 'gpt-msg gpt-typing', 'aria-label': t('gptThinking') }, h('span', {}), h('span', {}), h('span', {}));
      this.log.appendChild(this.typingEl);
      this.wake();
      this.scroll();
    } else if (this.typingEl) {
      this.typingEl.remove();
      this.typingEl = null;
    }
  }

  /** One of the player's moves, as their message. */
  user(text: string): void {
    this.push('you', text);
  }

  /** A note from the game itself (not the model). */
  note(text: string): void {
    this.push('note', text);
  }

  /**
   * Its message, streamed in. Resolves when the whole text is on screen (at
   * once if the chat is reset meanwhile). `thoughtMs` adds the "Thought for
   * N s" line above it.
   */
  async say(text: string, o: { thoughtMs?: number; fast?: boolean } = {}): Promise<void> {
    if (!text) return;
    this.typing(false);
    const token = this.token;
    const msg = this.push('gpt', '', o.thoughtMs && o.thoughtMs >= 1500 ? t('gptThought', { s: Math.round(o.thoughtMs / 1000) }) : undefined);
    const body = msg.querySelector('.gpt-text') as HTMLElement;
    if (this.reduced || !this.visible) {
      body.textContent = text;
      return;
    }
    msg.classList.add('streaming');
    // Model-style streaming: a few characters at a time, at an uneven pace.
    let i = 0;
    const step = o.fast ? 6 : 3;
    while (i < text.length) {
      if (token !== this.token) return;
      const n = Math.max(1, Math.round(step * (0.5 + Math.random())));
      i = Math.min(text.length, i + n);
      body.textContent = text.slice(0, i);
      this.scroll();
      if (i % 24 < n) audio.play('ui-hover', { gain: 0.12, rate: 1.6 + Math.random() * 0.4, bus: 'ui' });
      await new Promise((r) => setTimeout(r, (o.fast ? 12 : 22) + Math.random() * 18));
    }
    msg.classList.remove('streaming');
    this.scheduleIdle();
  }

  /** Buttons under its last message; resolves with the chosen value (null if the game moved on). */
  ask(buttons: ChatButton[]): Promise<string | null> {
    this.resolve(null);
    this.wake();
    this.el.classList.add('asking');
    this.actions.replaceChildren(
      ...buttons.map((b) =>
        h(
          'button',
          {
            class: `gpt-btn ${b.kind ?? 'ghost'}`,
            onclick: () => {
              audio.ui('ui-click');
              this.resolve(b.value);
            },
          },
          b.label,
        ),
      ),
    );
    return new Promise((res) => (this.pending = res));
  }

  private resolve(v: string | null): void {
    const p = this.pending;
    this.pending = null;
    this.actions.replaceChildren();
    this.el.classList.remove('asking');
    if (p) p(v);
  }

  private push(kind: Kind, text: string, thought?: string): HTMLElement {
    const msg = h(
      'div',
      { class: `gpt-msg gpt-${kind}` },
      thought ? h('small', { class: 'gpt-thought' }, thought) : null,
      kind === 'you' ? h('span', { class: 'gpt-who' }, t('gptYou')) : null,
      h('span', { class: 'gpt-text' }, text),
    );
    if (this.typingEl) this.log.insertBefore(msg, this.typingEl);
    else this.log.appendChild(msg);
    while (this.log.children.length > MAX_MESSAGES) this.log.firstElementChild!.remove();
    this.wake();
    this.scroll();
    if (kind !== 'gpt') this.scheduleIdle();
    return msg;
  }

  private scroll(): void {
    this.log.scrollTop = this.log.scrollHeight;
  }

  private wake(): void {
    window.clearTimeout(this.idleTimer);
    this.el.classList.remove('idle');
  }

  /** The phone bubble fades a few seconds after the last message. */
  private scheduleIdle(): void {
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      if (!this.pending && !this.typingEl) this.el.classList.add('idle');
    }, 6500);
  }
}
