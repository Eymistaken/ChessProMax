/**
 * Chat with the opponent in a Lichess game: the lines of the game's player
 * room, a few ready phrases and a text field. Opens as a drawer beside the
 * board (a sheet from the bottom on phones).
 */

import { h, icon } from './dom.ts';
import { lt } from '../online/strings.ts';
import { audio } from '../audio/audio.ts';

export interface ChatLine {
  user: string;
  text: string;
  mine: boolean;
  /** A message from Lichess itself (offers, takebacks…). */
  system?: boolean;
}

export class ChatPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private input: HTMLInputElement;
  private titleEl: HTMLElement;
  private lines: ChatLine[] = [];
  private unread = 0;
  /** Lines sent from here, shown before Lichess echoes them back. */
  private echoes: { text: string; at: number }[] = [];
  private opened = false;

  constructor(
    private send: (text: string) => void,
    private onUnread: (n: number) => void,
    parent: HTMLElement = document.body,
  ) {
    this.list = h('div', { class: 'lx-chat-list', role: 'log', 'aria-live': 'polite' });
    this.input = h('input', { type: 'text', maxlength: '140', placeholder: lt('chatPlaceholder'), 'aria-label': lt('chatPlaceholder'), enterkeyhint: 'send' }) as HTMLInputElement;
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.submit(this.input.value);
      if (e.key === 'Escape') this.close();
    });
    this.titleEl = h('h2', {}, lt('chat'));
    const phrases = [lt('chatHello'), lt('chatGl'), lt('chatGg'), lt('chatThanks')];
    this.el = h(
      'div',
      { class: 'lx-chat-wrap', onclick: (e: MouseEvent) => e.target === this.el && this.close() },
      h(
        'section',
        { class: 'lx-chat', role: 'dialog', 'aria-label': lt('chat') },
        h('header', { class: 'lx-chat-head' }, icon('chat', 18), this.titleEl, h('button', { class: 'icon-btn', onclick: () => this.close(), 'aria-label': lt('later') }, icon('close'))),
        this.list,
        h('div', { class: 'lx-chat-quick' }, ...phrases.map((p) => h('button', { class: 'lx-chip', onclick: () => this.submit(p) }, p))),
        h('div', { class: 'lx-chat-form' }, this.input, h('button', { class: 'btn primary', onclick: () => this.submit(this.input.value) }, lt('chatSend'))),
      ),
    );
    parent.appendChild(this.el);
    this.paint();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** A new game: empty log, the opponent's name on top. */
  reset(opponent: string): void {
    this.lines = [];
    this.echoes = [];
    this.setUnread(0);
    this.titleEl.textContent = opponent ? `${lt('chat')} · ${opponent}` : lt('chat');
    this.close();
    this.paint();
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    audio.ui('ui-open');
    this.el.classList.add('open');
    this.setUnread(0);
    this.paint();
    // Phones: no keyboard popping up by itself; a click on the field brings it.
    if (matchMedia('(hover: hover)').matches) window.setTimeout(() => this.input.focus(), 60);
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.el.classList.remove('open');
    this.input.blur();
  }

  toggle(): void {
    if (this.opened) this.close();
    else this.open();
  }

  /** A line from Lichess (the opponent's, Lichess's own, or the echo of the player's). */
  add(line: ChatLine): void {
    if (line.mine) {
      const now = Date.now();
      this.echoes = this.echoes.filter((e) => now - e.at < 15_000);
      const i = this.echoes.findIndex((e) => e.text === line.text);
      if (i >= 0) {
        this.echoes.splice(i, 1);
        return;
      }
    }
    this.lines.push(line);
    if (this.lines.length > 200) this.lines.shift();
    if (!this.opened && !line.mine && !line.system) {
      this.setUnread(this.unread + 1);
      audio.ui('ui-click');
    }
    this.paint();
  }

  private submit(raw: string): void {
    const text = raw.trim().slice(0, 140);
    if (!text) return;
    this.input.value = '';
    this.echoes.push({ text, at: Date.now() });
    this.lines.push({ user: lt('youLabel'), text, mine: true });
    this.paint();
    this.send(text);
  }

  private setUnread(n: number): void {
    this.unread = n;
    this.onUnread(n);
  }

  private paint(): void {
    if (!this.lines.length) {
      this.list.replaceChildren(h('p', { class: 'lx-chat-empty' }, lt('chatEmpty')));
      return;
    }
    this.list.replaceChildren(
      ...this.lines.map((l) =>
        h('p', { class: 'lx-chat-line' + (l.mine ? ' mine' : '') + (l.system ? ' system' : '') }, l.system ? null : h('b', {}, l.user), h('span', {}, l.text)),
      ),
    );
    this.list.scrollTop = this.list.scrollHeight;
  }
}
