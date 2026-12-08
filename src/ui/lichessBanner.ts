/**
 * Invites and game starts that arrive while the player is elsewhere in the
 * game (the menu, a local game, the review): a card slides in at the top with
 * the answers right there. Several invites stack; each closes when it is
 * answered, withdrawn or dismissed.
 */

import { h, icon } from './dom.ts';
import { audio } from '../audio/audio.ts';
import { lichess } from '../online/session.ts';
import { lt } from '../online/strings.ts';
import { challengeCard } from './lichessLobby.ts';
import type { ChallengeJson, EventGame } from '../online/lichess.ts';

export class LichessBanner {
  readonly el: HTMLElement = h('div', { class: 'lx-banners', 'aria-live': 'polite' });
  private cards = new Map<string, HTMLElement>();
  /** Invites the player waved away (they stay in the lobby's list). */
  private dismissed = new Set<string>();

  constructor(
    private hnd: { play(gameId: string): void; quiet(): boolean },
    parent: HTMLElement = document.body,
  ) {
    parent.appendChild(this.el);
    lichess.onIncoming((c) => this.invite(c));
    lichess.on(() => this.sync());
  }

  private invite(c: ChallengeJson): void {
    if (this.hnd.quiet() || this.dismissed.has(c.id) || this.cards.has(c.id)) return;
    audio.ui('ui-open');
    const card = h(
      'div',
      { class: 'lx-banner', 'data-id': c.id },
      h('div', { class: 'lx-banner-head' }, h('span', { class: 'lx-logo', 'aria-hidden': 'true' }, '♞'), h('span', {}, 'Lichess'), h('button', { class: 'icon-btn', 'aria-label': lt('later'), onclick: () => this.dismiss(c.id) }, icon('close', 16))),
      challengeCard(c, () => this.hnd.play(c.id), true),
    );
    this.add(c.id, card);
  }

  /** A game that started without being opened here (accepted on another device, a correspondence game…). */
  gameStarted(g: EventGame): void {
    const id = `game:${g.gameId}`;
    if (this.hnd.quiet() || this.cards.has(id)) return;
    const opp = g.opponent ? (g.opponent.ai ? `Stockfish ${g.opponent.ai}` : g.opponent.username) : '?';
    audio.ui('ui-open');
    const card = h(
      'div',
      { class: 'lx-banner lx-banner-game', 'data-id': id },
      h('div', { class: 'lx-banner-head' }, h('span', { class: 'lx-logo', 'aria-hidden': 'true' }, '♞'), h('span', {}, 'Lichess'), h('button', { class: 'icon-btn', 'aria-label': lt('later'), onclick: () => this.drop(id) }, icon('close', 16))),
      h(
        'div',
        { class: 'lx-banner-body' },
        h('p', {}, lt('gameStarted', { name: opp })),
        h('button', { class: 'btn primary', 'data-action': 'open-game', onclick: () => { this.drop(id); this.hnd.play(g.gameId); } }, lt('open')),
      ),
    );
    this.add(id, card);
    window.setTimeout(() => this.drop(id), 20_000);
  }

  private add(id: string, card: HTMLElement): void {
    this.cards.set(id, card);
    this.el.prepend(card);
    requestAnimationFrame(() => card.classList.add('in'));
    // Keep the stack short: the lobby has the full list.
    const extra = [...this.cards.keys()].filter((k) => !k.startsWith('game:')).slice(3);
    for (const k of extra) this.drop(k);
  }

  private dismiss(id: string): void {
    audio.ui('ui-close');
    this.dismissed.add(id);
    this.drop(id);
  }

  private drop(id: string): void {
    const card = this.cards.get(id);
    if (!card) return;
    this.cards.delete(id);
    card.classList.remove('in');
    card.classList.add('out');
    window.setTimeout(() => card.remove(), 320);
  }

  /** Invites that were answered, withdrawn or accepted elsewhere go away. */
  private sync(): void {
    const open = new Set(lichess.incoming.map((c) => c.id));
    for (const id of [...this.cards.keys()]) if (!id.startsWith('game:') && !open.has(id)) this.drop(id);
  }

  /** Hides every card (the lobby's invite list is on screen, or a game opened). */
  clear(): void {
    for (const id of [...this.cards.keys()]) this.drop(id);
  }
}
