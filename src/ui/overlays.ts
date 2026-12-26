import type { Color, PieceType } from '../analysis/types.ts';
import { settings } from '../core/settings.ts';
import { shownPieceSet } from '../core/season.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { h, icon } from './dom.ts';
import { pieceUrl } from '../render/board.ts';

const layer = () => document.getElementById('screens')!;

export interface DialogButton {
  label: string;
  value: string;
  kind?: 'primary' | 'danger' | 'ghost';
}

/**
 * Modal question with buttons. Resolves with the chosen value. `facing`
 * names the player who answers it: in face-to-face play the dialog turns
 * toward that side of the table.
 */
export function ask(title: string, body: string, buttons: DialogButton[], facing?: 'w' | 'b'): Promise<string> {
  return new Promise((resolve) => {
    audio.ui('ui-open');
    const done = (v: string) => {
      audio.ui(v === 'cancel' ? 'ui-close' : 'ui-confirm');
      el.classList.add('out');
      setTimeout(() => el.remove(), 180);
      resolve(v);
    };
    const el = h(
      'div',
      { class: 'modal-wrap' + (facing ? ` face-${facing}` : '') },
      h(
        'div',
        { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('div', { class: 'modal-title' }, title),
        body ? h('p', { class: 'modal-body' }, body) : null,
        h(
          'div',
          { class: 'modal-actions' },
          buttons.map((b) => h('button', { class: `btn ${b.kind ?? ''}`, onclick: () => done(b.value) }, b.label)),
        ),
      ),
    );
    layer().appendChild(el);
  });
}

/** Promotion picker anchored near the target square. */
export function pickPromotion(color: Color, screenX: number, screenY: number, sq: number): Promise<PieceType | null> {
  return new Promise((resolve) => {
    const set = shownPieceSet(settings.get());
    const base = import.meta.env.BASE_URL || './';
    // The picker opens a moment after the pawn lands and ignores taps for a
    // moment after that, so the finger that dropped the pawn cannot pick a
    // piece by accident.
    let ready = false;
    const choose = (p: PieceType | null) => {
      if (!ready) return;
      el.remove();
      resolve(p);
    };
    // Four buttons plus padding must fit the screen width (phones).
    const fit = Math.floor((window.innerWidth - 24 - 60) / 4);
    const size = Math.max(52, Math.min(Math.max(64, Math.min(120, sq * 1.05)), fit));
    const opts: PieceType[] = ['q', 'n', 'r', 'b'];
    const box = h(
      'div',
      { class: 'promo', style: `--s:${size}px` },
      h('div', { class: 'promo-title' }, t('promotion')),
      h(
        'div',
        { class: 'promo-row' },
        opts.map((p) =>
          h(
            'button',
            { class: 'promo-btn', onclick: () => choose(p), 'aria-label': p },
            h('img', { src: pieceUrl(set, `${color}${p.toUpperCase()}`), alt: p, draggable: 'false' }),
          ),
        ),
      ),
      h('button', { class: 'promo-cancel', onclick: () => choose(null), 'aria-label': t('cancel') }, icon('close', 20)),
    );
    const el = h('div', { class: 'promo-wrap', onclick: (e: MouseEvent) => e.target === el && choose(null) }, box);
    const w = size * 4 + 60;
    const left = Math.min(window.innerWidth - w - 12, Math.max(12, screenX - w / 2));
    const top = Math.min(window.innerHeight - size - 90, Math.max(12, screenY - size / 2 - 40));
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    window.setTimeout(() => {
      layer().appendChild(el);
      audio.ui('ui-open');
      window.setTimeout(() => {
        ready = true;
        el.classList.add('ready');
      }, 450);
    }, 350);
  });
}

/** Full-screen "tap to continue" curtain (resume / pause). */
export function curtain(title: string, hint: string, extra?: { label: string; onClick: () => void }): Promise<void> {
  return new Promise((resolve) => {
    const go = () => {
      audio.unlock();
      audio.ui('ui-confirm');
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
      resolve();
    };
    const el = h(
      'div',
      { class: 'curtain', onclick: (e: MouseEvent) => (e.target as HTMLElement).closest('.curtain-extra') ? null : go() },
      h(
        'div',
        { class: 'curtain-inner' },
        h('div', { class: 'curtain-kicker' }, t('paused')),
        h('div', { class: 'curtain-title' }, title),
        h('div', { class: 'curtain-hint' }, hint),
        h('div', { class: 'curtain-tap' }, icon('play', 28), h('span', {}, t('tapToContinue'))),
        extra ? h('button', { class: 'btn ghost curtain-extra', onclick: (e: MouseEvent) => { e.stopPropagation(); el.remove(); extra.onClick(); } }, extra.label) : null,
      ),
    );
    layer().appendChild(el);
  });
}

let toastTimer: number | null = null;
export function toast(text: string, ms = 1800): void {
  let el = document.querySelector('.toast') as HTMLElement | null;
  if (!el) {
    el = h('div', { class: 'toast' });
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('on');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('on'), ms);
}

/** Small "skip" pill shown while a cinematic blocks input. */
export class SkipPill {
  el: HTMLElement;
  constructor(onSkip: () => void) {
    this.el = h('button', { class: 'skip-pill', onclick: onSkip }, icon('skip', 16), h('span', {}, t('skip')));
    document.body.appendChild(this.el);
  }
  show(on: boolean): void {
    this.el.classList.toggle('on', on);
  }
}
