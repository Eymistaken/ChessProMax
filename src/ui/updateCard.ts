/**
 * Update card on the title screen (top right): shows what the updater
 * (src/core/updater.ts) is doing and offers the one button that moves it on:
 * Update, Restart or Try again. Hidden while there is nothing to say; the
 * close button hides it until the next step.
 */
import { updater, type UpdateState } from '../core/updater.ts';
import { platform } from '../core/platform.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { h, icon } from './dom.ts';
import { toast } from './overlays.ts';

function message(s: UpdateState): string {
  switch (s.phase) {
    case 'available':
      return s.flavor === 'android' ? t('updAvailableAndroid') : t('updAvailable');
    case 'downloading': {
      if (s.progress == null) return `${t('updDownloading')}…`;
      const pct = Math.round(s.progress * 100);
      return `${t('updDownloading')} · ${settings.get().lang === 'tr' ? `%${pct}` : `${pct}%`}`;
    }
    case 'permission':
      return t('updPermission');
    case 'installing':
      return t('updInstalling');
    case 'ready':
      return s.flavor === 'installer' ? t('updReadyInstaller') : t('updReady');
    case 'error':
      if (s.error === 'aborted') return t('updAborted');
      if (s.error === 'permission') return t('updPermissionDenied');
      return `${t('updFailed')} ${t('updManual')}`;
    default:
      return '';
  }
}

function action(s: UpdateState): string | null {
  switch (s.phase) {
    case 'available':
      return t('updNow');
    case 'ready':
      return t('updRestart');
    case 'error':
      return t('updRetry');
    default:
      return null;
  }
}

/** Adds the card to the title screen and keeps it in step with the updater. */
export function mountUpdateCard(home: HTMLElement): void {
  const card = h('aside', { class: 'update-card', 'aria-live': 'polite' });
  home.appendChild(card);
  /** Phase the player hid the card in; it comes back on the next phase. */
  let hiddenAt = '';

  const render = (s: UpdateState) => {
    const key = `${s.version}:${s.phase}`;
    const show = s.phase !== 'idle' && hiddenAt !== key;
    card.classList.toggle('on', show);
    if (!show) return;
    const label = action(s);
    const busy = s.phase === 'downloading' || s.phase === 'installing';
    const close = () => {
      audio.ui('ui-close');
      hiddenAt = key;
      render(updater.state);
    };
    const act = () => {
      audio.unlock();
      audio.ui('ui-confirm');
      void updater.act();
    };
    // One wrapper, so the optional rows can simply be left out (h() skips null).
    card.replaceChildren(
      h(
        'div',
        { class: 'uc-inner' },
        h('div', { class: 'uc-head' }, h('span', { class: 'uc-kicker' }, t('updKicker')), h('button', { class: 'uc-close', 'aria-label': t('updDismiss'), onclick: close }, icon('close', 16))),
        h('div', { class: 'uc-title', lang: 'en' }, `ChessProMax ${s.version}`),
        h('p', { class: 'uc-text' + (s.phase === 'error' ? ' err' : '') }, message(s)),
        busy ? h('div', { class: 'uc-bar' + (s.progress == null ? ' indeterminate' : '') }, h('i', { style: `width:${Math.round((s.progress ?? 0.3) * 100)}%` })) : null,
        label ? h('button', { class: 'btn primary uc-btn', onclick: act }, label) : null,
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
