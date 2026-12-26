/**
 * The strip over the board during a Lichess game or Lichess TV: the
 * connection, the opponent's offers (draw, takeback) with their answers, the
 * player's own offer waiting, the opponent leaving (with "claim the win"),
 * and on TV the live badge with the channel.
 */

import { h, icon } from './dom.ts';
import { lt } from '../online/strings.ts';
import { audio } from '../audio/audio.ts';

type Offer = 'draw' | 'takeback';

interface BarState {
  link: 'live' | 'lost' | 'off';
  tv: { channel: string; lost: boolean; delayed?: boolean } | null;
  offers: Partial<Record<Offer, (yes: boolean) => void>>;
  pending: Offer | null;
  gone: { claimAt: number | null; claim: () => void } | null;
  /** Threefold repetition or fifty moves on the board: the draw can be claimed. */
  claimDraw: (() => void) | null;
  /** TV: cinematic or plain view, and the switch between them. */
  tvView: { plain: boolean; set: (plain: boolean) => void } | null;
  /** TV: who has been thinking since when, so a quiet board does not look frozen. */
  thinking: { name: string; since: number } | null;
}

/** Nobody is said to be thinking before this (ms). */
const THINK_AFTER = 5000;

export class OnlineBar {
  readonly el: HTMLElement = h('div', { class: 'lx-bar', role: 'status', 'aria-live': 'polite' });
  private s: BarState = { link: 'off', tv: null, offers: {}, pending: null, gone: null, claimDraw: null, tvView: null, thinking: null };
  private timer = 0;
  private thinkEl = h('span', { class: 'lx-think', 'aria-hidden': 'true' });
  private thinkTimer = 0;

  constructor(parent: HTMLElement = document.body) {
    parent.appendChild(this.el);
  }

  /** Clears everything (a new game, or back to the menu). */
  reset(): void {
    this.s = { link: 'off', tv: null, offers: {}, pending: null, gone: null, claimDraw: null, tvView: null, thinking: null };
    this.tickThinking();
    this.render();
  }

  setLink(link: BarState['link']): void {
    if (this.s.link === link) return;
    this.s.link = link;
    this.render();
  }

  setTv(tv: BarState['tv']): void {
    this.s.tv = tv;
    this.render();
  }

  /** TV: shows which view is on (cinematic or plain) with a switch to the other. */
  setTvView(view: BarState['tvView']): void {
    this.s.tvView = view;
    this.render();
  }

  /** TV: the player to move, and since when (Date.now()). Null when nobody is. */
  setThinking(t: BarState['thinking']): void {
    this.s.thinking = t;
    this.tickThinking();
  }

  private tickThinking(): void {
    window.clearTimeout(this.thinkTimer);
    const t = this.s.thinking;
    const ms = t ? Date.now() - t.since : 0;
    const show = !!t && ms >= THINK_AFTER;
    this.thinkEl.classList.toggle('on', show);
    if (t && show) {
      const s = Math.floor(ms / 1000);
      this.thinkEl.textContent = `${lt('tvThinking', { name: t.name })} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    if (t) this.thinkTimer = window.setTimeout(() => this.tickThinking(), show ? 1000 - (ms % 1000) : THINK_AFTER - ms);
  }

  /** The opponent offers something; `answer` sends the reply. */
  offer(kind: Offer, answer: ((yes: boolean) => void) | null): void {
    const had = !!this.s.offers[kind];
    if (answer) this.s.offers[kind] = answer;
    else delete this.s.offers[kind];
    if (answer && !had) audio.ui('ui-open');
    this.render();
  }

  /** The player's own offer, waiting for the opponent. */
  setPending(kind: Offer | null): void {
    if (this.s.pending === kind) return;
    this.s.pending = kind;
    this.render();
  }

  /** The opponent left: the win can be claimed in `seconds` (0 = now); null when they are back. */
  setGone(seconds: number | null, claim: () => void): void {
    this.s.gone = seconds === null ? null : { claimAt: Date.now() + seconds * 1000, claim };
    this.render();
  }

  setClaimDraw(claim: (() => void) | null): void {
    if (!!this.s.claimDraw === !!claim) {
      this.s.claimDraw = claim;
      return;
    }
    this.s.claimDraw = claim;
    this.render();
  }

  private viewSwitch(v: NonNullable<BarState['tvView']>): HTMLElement {
    const opt = (plain: boolean, label: string) =>
      h(
        'button',
        {
          class: 'lx-view-btn' + (v.plain === plain ? ' on' : ''),
          'data-view': plain ? 'plain' : 'cinematic',
          'aria-pressed': v.plain === plain ? 'true' : 'false',
          onclick: () => {
            if (v.plain === plain) return;
            audio.ui('ui-toggle');
            v.set(plain);
          },
        },
        label,
      );
    return h('span', { class: 'lx-view', role: 'group', 'aria-label': lt('tvView') }, opt(false, lt('tvViewCinematic')), opt(true, lt('tvViewPlain')));
  }

  private render(): void {
    window.clearTimeout(this.timer);
    const s = this.s;
    const rows: HTMLElement[] = [];
    if (s.tv) {
      rows.push(
        h(
          'div',
          { class: 'lx-bar-row lx-bar-tv' + (s.tv.lost ? ' lost' : '') },
          h('span', { class: 'lx-live' }, h('i'), lt(s.tv.delayed || s.tv.lost ? 'tvDelayed' : 'tvLive')),
          h('span', {}, s.tv.lost ? lt('tvLost') : lt('tvWatching', { channel: s.tv.channel })),
          this.thinkEl,
          s.tvView ? this.viewSwitch(s.tvView) : null,
        ),
      );
    }
    if (s.link === 'lost') rows.push(h('div', { class: 'lx-bar-row lx-bar-lost' }, h('span', { class: 'lx-spin', 'aria-hidden': 'true' }), lt('reconnecting')));
    for (const kind of ['draw', 'takeback'] as Offer[]) {
      const answer = s.offers[kind];
      if (!answer) continue;
      rows.push(
        h(
          'div',
          { class: 'lx-bar-row lx-bar-offer', 'data-offer': kind },
          h('span', {}, icon(kind === 'draw' ? 'draw' : 'undo', 18), kind === 'draw' ? lt('drawOffered') : lt('takebackOffered')),
          h(
            'span',
            { class: 'lx-bar-btns' },
            h('button', { class: 'btn primary', 'data-action': `${kind}-yes`, onclick: () => { audio.ui('ui-confirm'); this.offer(kind, null); answer(true); } }, lt('acceptOffer')),
            h('button', { class: 'btn ghost', 'data-action': `${kind}-no`, onclick: () => { audio.ui('ui-close'); this.offer(kind, null); answer(false); } }, lt('declineOffer')),
          ),
        ),
      );
    }
    if (s.pending) rows.push(h('div', { class: 'lx-bar-row lx-bar-pending' }, s.pending === 'draw' ? lt('drawPending') : lt('takebackPending')));
    if (s.claimDraw) {
      const claim = s.claimDraw;
      rows.push(
        h(
          'div',
          { class: 'lx-bar-row lx-bar-claim' },
          h('span', {}, lt('claimDrawHint')),
          h('button', { class: 'btn', 'data-action': 'claim-draw', onclick: () => { this.setClaimDraw(null); claim(); } }, lt('claimDraw')),
        ),
      );
    }
    if (s.gone) {
      const g = s.gone;
      const left = g.claimAt === null ? 0 : Math.max(0, Math.ceil((g.claimAt - Date.now()) / 1000));
      rows.push(
        h(
          'div',
          { class: 'lx-bar-row lx-bar-gone' },
          h('span', {}, left > 0 ? lt('opponentGoneIn', { s: left }) : lt('opponentGone')),
          left === 0 ? h('button', { class: 'btn primary', 'data-action': 'claim-win', onclick: () => { audio.ui('ui-confirm'); g.claim(); } }, lt('claimWin')) : null,
        ),
      );
      if (left > 0) this.timer = window.setTimeout(() => this.render(), 1000);
    }
    this.el.replaceChildren(...rows);
    this.el.classList.toggle('on', rows.length > 0);
  }
}
