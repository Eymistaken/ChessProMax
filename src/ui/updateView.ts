/**
 * What the updater (src/core/updater.ts) has to say, as the title screen's
 * card and Settings → Updates show it: a line of text, the download bar, the
 * Auto Blocker reminder on Samsung phones and the one button that moves the
 * update on.
 */
import { updater, type UpdateState } from '../core/updater.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { h } from './dom.ts';

export function percent(progress: number): string {
  const pct = Math.round(progress * 100);
  return settings.get().lang === 'tr' ? `%${pct}` : `${pct}%`;
}

function message(s: UpdateState): string {
  switch (s.phase) {
    case 'available':
      if (s.note === 'permission') return t('updPermissionDenied');
      return s.flavor === 'android' ? t('updAvailableAndroid') : t('updAvailable');
    case 'downloading': {
      if (s.waiting) return t('updWaiting');
      const head = s.progress == null ? `${t('updDownloading')}…` : `${t('updDownloading')} · ${percent(s.progress)}`;
      return s.flavor === 'android' ? `${head}. ${t('updBackground')}` : head;
    }
    case 'downloaded':
      if (s.note === 'permission') return t('updPermissionDenied');
      if (s.note === 'aborted') return t('updAborted');
      if (s.note === 'blocked') return t('updBlocked');
      return t('updDownloaded');
    case 'permission':
      return t('updPermission');
    case 'installing':
      return t('updInstalling');
    case 'ready':
      return s.flavor === 'installer' ? t('updReadyInstaller') : t('updReady');
    case 'error':
      if (s.error === 'storage') return t('updStorage');
      return `${t('updFailed')} ${t('updManual')}`;
    default:
      return '';
  }
}

function action(s: UpdateState): string | null {
  switch (s.phase) {
    case 'available':
      return t('updNow');
    case 'downloaded':
      return t('updContinue');
    case 'ready':
      return t('updRestart');
    case 'error':
      return t('updRetry');
    default:
      return null;
  }
}

/**
 * The Auto Blocker reminder. When the phone says it is on, always; when the
 * phone keeps that to itself, before the update and after an install that did
 * not go through.
 */
function blocker(s: UpdateState): HTMLElement | null {
  const text = s.autoBlocker === 'on' ? t('updBlockerOn') : s.autoBlocker === 'unknown' ? t('updBlockerMaybe') : null;
  if (!text || s.phase === 'idle' || s.phase === 'installing') return null;
  const open = () => {
    audio.ui('ui-click');
    void updater.openAutoBlocker();
  };
  return h(
    'div',
    { class: 'uc-warn' + (s.autoBlocker === 'on' ? ' on' : '') },
    h('p', {}, text),
    h('button', { class: 'btn ghost small', onclick: open }, t('updBlockerOpen')),
  );
}

/** Everything between the version line and the end of the card; null when there is no update. */
export function updateBody(s: UpdateState): HTMLElement | null {
  if (s.phase === 'idle') return null;
  const label = action(s);
  const busy = s.phase === 'downloading' || s.phase === 'installing';
  const known = s.phase === 'downloading' && s.progress != null;
  const act = () => {
    audio.unlock();
    audio.ui('ui-confirm');
    void updater.act();
  };
  return h(
    'div',
    { class: 'uc-body' },
    h('p', { class: 'uc-text' + (s.phase === 'error' ? ' err' : '') }, message(s)),
    busy ? h('div', { class: 'uc-bar' + (known ? '' : ' indeterminate') + (s.waiting ? ' waiting' : '') }, h('i', { style: `width:${known ? Math.round(s.progress! * 100) : 30}%` })) : null,
    blocker(s),
    label ? h('button', { class: 'btn primary uc-btn', onclick: act }, label) : null,
  );
}
