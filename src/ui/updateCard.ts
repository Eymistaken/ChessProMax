/**
 * Update card on the title screen (top right): shows what the updater
 * (src/core/updater.ts) is doing and offers the one button that moves it on.
 * Hidden while there is nothing to say. The close button folds it into a
 * small tag in the same corner, which opens it again; the card also opens on
 * its own when the next step needs the player.
 */
import { updater, type UpdatePhase, type UpdateState } from '../core/updater.ts';
import { platform } from '../core/platform.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { h, icon } from './dom.ts';
import { toast } from './overlays.ts';
import { percent, updateBody } from './updateView.ts';

/** Steps where the update waits for the player. */
const NEEDS_PLAYER: UpdatePhase[] = ['available', 'permission', 'downloaded', 'ready', 'error'];

/** Adds the card to the title screen and keeps it in step with the updater. */
export function mountUpdateCard(home: HTMLElement): void {
  const card = h('aside', { class: 'update-card', 'aria-live': 'polite' });
  home.appendChild(card);
  /** Step the player folded the card at, or null while it is open. */
  let foldedAt: string | null = null;

  const render = (s: UpdateState) => {
    const key = `${s.version}:${s.phase}`;
    card.classList.toggle('on', s.phase !== 'idle');
    if (s.phase === 'idle') return;
    if (foldedAt !== null && foldedAt !== key && NEEDS_PLAYER.includes(s.phase)) foldedAt = null;
    card.classList.toggle('folded', foldedAt !== null);
    const fold = (on: boolean) => {
      audio.ui(on ? 'ui-close' : 'ui-open');
      foldedAt = on ? key : null;
      render(updater.state);
    };
    if (foldedAt !== null) {
      const detail = s.phase === 'downloading' && s.progress != null ? percent(s.progress) : s.version;
      card.replaceChildren(h('button', { class: 'uc-tag', onclick: () => fold(false) }, h('span', {}, t('updKicker')), h('b', {}, detail)));
      return;
    }
    card.replaceChildren(
      h(
        'div',
        { class: 'uc-inner' },
        h('div', { class: 'uc-head' }, h('span', { class: 'uc-kicker' }, t('updKicker')), h('button', { class: 'uc-close', 'aria-label': t('updDismiss'), onclick: () => fold(true) }, icon('close', 16))),
        h('div', { class: 'uc-title', lang: 'en' }, `ChessProMax ${s.version}`),
        updateBody(s),
      ),
    );
  };

  updater.onChange(render);
  settings.onChange((_, changed) => {
    if (changed.includes('lang')) render(updater.state);
  });
  render(updater.state);

  if (updater.updatedFrom && platform !== 'web') {
    window.setTimeout(() => toast(t('updDone', { v: __APP_VERSION__ }), 3200), 1200);
  }
}
