import { settings, type Settings, type FxToggles, type FxPreset } from '../core/settings.ts';
import { t, type TKey } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { BOARD_THEMES, pieceUrl } from '../render/board.ts';
import { h, icon } from './dom.ts';
import { toggleFullscreen } from '../core/storage.ts';
import { platform } from '../core/platform.ts';
import { calendarSeason } from '../core/season.ts';
import { updater } from '../core/updater.ts';
import { updateBody } from './updateView.ts';
import {
  ENGINE_MODELS,
  canDownloadEngines,
  deleteEngine,
  downloadEngine,
  engineModel,
  installedEngines,
  type EngineId,
  type EngineModel,
} from '../analysis/engines.ts';

/** Downloads keep running (and keep their progress) while the drawer is closed. */
type DownloadState = { loaded: number; total: number; ctrl: AbortController; saving?: boolean; error?: string };
const downloads = new Map<EngineId, DownloadState>();
const dlListeners = new Set<() => void>();
const notifyDl = () => dlListeners.forEach((f) => f());

function mb(bytes: number): string {
  return bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** Short label for the model pickers. */
function shortName(m: EngineModel): string {
  return m.name.replace('Stockfish ', '');
}

function startDownload(id: EngineId, then?: () => void): void {
  if (downloads.get(id) && !downloads.get(id)!.error) return;
  const ctrl = new AbortController();
  const m = engineModel(id);
  const st: DownloadState = { loaded: 0, total: m.bytes, ctrl };
  downloads.set(id, st);
  notifyDl();
  let last = 0;
  downloadEngine(id, (p) => {
    st.loaded = p.loaded;
    st.total = p.total;
    const phaseChanged = !!p.saving !== !!st.saving;
    st.saving = p.saving;
    const now = performance.now();
    if (phaseChanged || now - last > 120) {
      last = now;
      notifyDl();
    }
  }, ctrl.signal)
    .then(() => {
      downloads.delete(id);
      notifyDl();
      then?.();
    })
    .catch((err: unknown) => {
      if ((err as Error)?.name === 'AbortError') downloads.delete(id);
      else st.error = String((err as Error)?.message ?? err);
      notifyDl();
    });
}

/**
 * Engine settings: the models (built in, downloadable), and for the opponent
 * and for analysis each its own model and depth. Picking a model that is not
 * on the device downloads it first and switches when it is ready.
 */
function engineSection(): HTMLElement {
  const s = () => settings.get();
  const root = h('div', { class: 'eng' });
  let have = new Set<EngineId>(['sf19-lite']);
  const pickModel = (key: 'engineOpponent' | 'engineAnalysis', id: EngineId) => {
    audio.ui('ui-click');
    if (have.has(id)) settings.update({ [key]: id } as Partial<Settings>);
    else if (canDownloadEngines()) startDownload(id, () => settings.update({ [key]: id } as Partial<Settings>));
    paint();
  };
  const modelSeg = (label: string, key: 'engineOpponent' | 'engineAnalysis') => {
    const btns = ENGINE_MODELS.map((m) => {
      const on = s()[key] === m.id;
      const busy = downloads.has(m.id) && !downloads.get(m.id)!.error;
      return h(
        'button',
        { class: 'seg-btn' + (on ? ' on' : '') + (have.has(m.id) ? '' : ' eng-missing') + (busy ? ' eng-busy' : ''), title: m.name, onclick: () => pickModel(key, m.id) },
        shortName(m),
      );
    });
    return h('div', { class: 'set-row set-seg' }, h('span', { class: 'set-label' }, label), h('div', { class: 'seg' }, btns));
  };
  const seg = <T extends string | number>(label: string, options: [T, string][], get: () => T, set: (v: T) => void, desc?: string) =>
    h(
      'div',
      { class: 'set-row set-seg' },
      h('span', { class: 'set-label' }, label, desc ? h('small', {}, desc) : null),
      h('div', { class: 'seg' }, options.map(([v, l]) => h('button', { class: 'seg-btn' + (get() === v ? ' on' : ''), onclick: () => { audio.ui('ui-click'); set(v); paint(); } }, l))),
    );
  const modelRow = (m: EngineModel) => {
    const dl = downloads.get(m.id);
    const used = s().engineOpponent === m.id || s().engineAnalysis === m.id;
    let action: HTMLElement;
    if (m.bundled) action = h('span', { class: 'eng-tag' }, t('sEngBuiltIn'));
    else if (dl && !dl.error) {
      const pct = dl.total ? Math.floor((dl.loaded / dl.total) * 100) : 0;
      action = h(
        'div',
        { class: 'eng-dl' },
        // While saving, the label takes the bar's place so the row stays as wide as before.
        dl.saving ? null : h('div', { class: 'eng-bar' }, h('i', { style: `width:${pct}%` })),
        h('span', { class: 'eng-pct' }, dl.saving ? `${t('sEngSaving')} ${pct}%` : `${pct}%`),
        h('button', { class: 'btn ghost small', onclick: () => dl.ctrl.abort() }, t('sEngCancel')),
      );
    } else if (have.has(m.id)) {
      action = h(
        'div',
        { class: 'eng-dl' },
        h('span', { class: 'eng-tag ok' }, t('sEngInstalled')),
        h('button', {
          class: 'btn ghost small',
          onclick: () => {
            audio.ui('ui-click');
            const patch: Partial<Settings> = {};
            if (s().engineOpponent === m.id) patch.engineOpponent = 'sf19-lite';
            if (s().engineAnalysis === m.id) patch.engineAnalysis = 'sf19-lite';
            if (Object.keys(patch).length) settings.update(patch);
            void deleteEngine(m.id).then(refresh);
          },
        }, t('sEngDelete')),
      );
    } else {
      action = h('button', { class: 'btn small', disabled: !canDownloadEngines(), onclick: () => { audio.ui('ui-click'); startDownload(m.id); } }, `${t('sEngDownload')} · ${mb(m.bytes)}`);
    }
    return h(
      'div',
      { class: 'eng-row' + (used ? ' used' : '') },
      h('div', { class: 'eng-name' }, h('b', {}, m.name), used ? h('em', {}, t('sEngInUse')) : null, h('small', {}, m.kind === 'lite' ? t('sEngLite') : t('sEngFull')), dl?.error ? h('small', { class: 'eng-err' }, t('sEngFailed', { e: dl.error })) : null),
      action,
    );
  };
  const paint = () => {
    const kids: (HTMLElement | null)[] = [
      h('p', { class: 'set-note' }, t('sEngineDesc')),
      h('div', { class: 'eng-list' }, ENGINE_MODELS.map(modelRow)),
      canDownloadEngines() ? null : h('p', { class: 'set-note' }, t('sEngNoStore')),
      modelSeg(t('sEngineOpp'), 'engineOpponent'),
      seg<number>(t('sBotDepth'), [[0, t('sBotDepthAuto')], [8, '8'], [12, '12'], [16, '16'], [20, '20'], [26, '26']], () => s().botDepth, (v) => settings.update({ botDepth: v }), t('sBotDepthDesc')),
      modelSeg(t('sEngineAn'), 'engineAnalysis'),
      seg<Settings['judge']>(t('sAnDepth'), [['light', t('sJudgeLight')], ['balanced', t('sJudgeBalanced')], ['strong', t('sJudgeStrong')], ['deep', t('sJudgeDeep')]], () => s().judge, (v) => settings.update({ judge: v }), t('sAnDepthDesc')),
      h('p', { class: 'set-note eng-src' }, t('sEngSource')),
    ];
    root.replaceChildren(...kids.filter((k): k is HTMLElement => !!k));
  };
  const refresh = () =>
    void installedEngines()
      .then((set) => {
        have = set;
        paint();
      })
      .catch(() => paint());
  // Repaint on download progress while the section is on screen.
  let active = '';
  const onDl = () => {
    if (!root.isConnected) {
      dlListeners.delete(onDl);
      return;
    }
    // Progress only repaints; a download that started, ended or failed re-reads what is stored.
    const now = [...downloads.entries()].map(([id, d]) => id + (d.error ? '!' : '')).join(',');
    if (now !== active) {
      active = now;
      refresh();
    } else paint();
  };
  dlListeners.add(onDl);
  paint();
  refresh();
  return root;
}

function hex(n: number): string {
  return '#' + n.toString(16).padStart(6, '0');
}

/**
 * The installed version, a look for a newer one and, when there is one, the
 * same text and button as the card on the title screen.
 */
function updateSection(): HTMLElement {
  const root = h('div', { class: 'upd' });
  const paint = () => {
    const s = updater.state;
    const body = updateBody(s);
    const checking = s.check === 'checking';
    const result = s.check === 'failed' ? t('updCheckFailed') : s.check === 'current' ? t('updCurrent') : '';
    const look = () => {
      audio.ui('ui-click');
      void updater.check();
    };
    // While an update is on its way there is nothing to look for.
    const canLook = s.phase === 'idle' || s.phase === 'available' || s.phase === 'downloaded' || s.phase === 'error';
    root.replaceChildren(
      h(
        'div',
        { class: 'set-row upd-now' },
        h('span', { class: 'set-label' }, `${t('updInstalled')} ${__APP_VERSION__}`, result ? h('small', { 'aria-live': 'polite' }, result) : null),
        canLook ? h('button', { class: 'btn ghost small', disabled: checking, onclick: look }, checking ? t('updChecking') : t('updCheck')) : null,
      ),
      ...(body ? [h('div', { class: 'upd-new' }, h('b', { lang: 'en' }, `ChessProMax ${s.version}`), body)] : []),
    );
  };
  const off = updater.onChange(() => (root.isConnected ? paint() : off()));
  paint();
  return root;
}

/** Slide-in settings drawer. Changes apply live. */
export function openSettings(onClose?: () => void): void {
  const existing = document.querySelector('.drawer-wrap');
  if (existing) return;
  audio.ui('ui-open');
  const s = () => settings.get();
  const body = h('div', { class: 'drawer-body' });
  const wrap = h(
    'div',
    { class: 'drawer-wrap', onclick: (e: MouseEvent) => e.target === wrap && close() },
    h(
      'div',
      { class: 'drawer', role: 'dialog', 'aria-modal': 'true' },
      h('header', { class: 'drawer-head' }, h('h2', {}, t('settings')), h('button', { class: 'icon-btn', onclick: () => close(), 'aria-label': t('close') }, icon('close'))),
      body,
    ),
  );
  const close = () => {
    audio.ui('ui-close');
    wrap.classList.add('out');
    setTimeout(() => wrap.remove(), 220);
    unsub();
    onClose?.();
  };

  const section = (title: string, ...rows: (HTMLElement | null)[]) =>
    h('section', { class: 'set-section' }, h('h3', {}, title), ...rows);

  const toggle = (label: string, get: () => boolean, set: (v: boolean) => void, desc?: string) => {
    const input = h('input', { type: 'checkbox', role: 'switch' }) as HTMLInputElement;
    input.checked = get();
    input.addEventListener('change', () => {
      audio.ui('ui-toggle');
      set(input.checked);
    });
    return h('label', { class: 'set-row' }, h('span', { class: 'set-label' }, label, desc ? h('small', {}, desc) : null), h('span', { class: 'switch' }, input, h('i')));
  };

  const slider = (label: string, get: () => number, set: (v: number) => void) => {
    const out = h('output', {}, String(Math.round(get() * 100)));
    const input = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(get() * 100)) }) as HTMLInputElement;
    const paint = () => input.style.setProperty('--v', `${input.value}%`);
    paint();
    input.addEventListener('input', () => {
      out.textContent = input.value;
      paint();
      set(Number(input.value) / 100);
    });
    return h('label', { class: 'set-row set-slider' }, h('span', { class: 'set-label' }, label), input, out);
  };

  const segmented = <T extends string>(label: string, options: [T, string][], get: () => T, set: (v: T) => void) => {
    const btns = options.map(([v, l]) => {
      const b = h('button', { class: 'seg-btn', onclick: () => { audio.ui('ui-click'); set(v); refresh(); } }, l);
      (b as any)._v = v;
      return b;
    });
    const refresh = () => btns.forEach((b) => b.classList.toggle('on', (b as any)._v === get()));
    refresh();
    return h('div', { class: 'set-row set-seg' }, label ? h('span', { class: 'set-label' }, label) : null, h('div', { class: 'seg' }, btns));
  };

  const fxToggle = (key: keyof FxToggles, label: TKey) =>
    toggle(t(label), () => s().fx[key], (v) => settings.update({ fx: { ...s().fx, [key]: v }, fxPreset: 'custom' }));

  const render = () => {
    // The website is always current. With an update waiting, it comes first.
    const updateWaiting = updater.state.phase !== 'idle';
    const updates =
      platform === 'web'
        ? null
        : section(
            t('sUpdates'),
            updateSection(),
            platform === 'desktop' ? toggle(t('sAutoUpdate'), () => s().autoUpdate, (v) => settings.update({ autoUpdate: v }), t('sAutoUpdateDesc')) : null,
          );
    body.replaceChildren(
      ...(updates && updateWaiting ? [updates] : []),
      // Only while the season runs, and first: the New Year mode can be turned off (and back on).
      ...(calendarSeason()
        ? [
            h(
              'section',
              { class: 'set-section set-holiday' },
              h('h3', {}, t('sHolidaySection')),
              toggle(t('sHoliday'), () => s().holiday !== 'off', (v) => settings.update({ holiday: v ? 'auto' : 'off' }), t('sHolidayDesc')),
            ),
          ]
        : []),
      section(
        t('sFx'),
        segmented<FxPreset>('', [['clean', t('presetClean')], ['cinematic', t('presetCinematic')], ['chaos', t('presetChaos')], ['custom', t('presetCustom')]], () => s().fxPreset, (v) => {
          settings.applyPreset(v);
          render();
        }),
        slider(t('sIntensity'), () => s().fxIntensity, (v) => settings.update({ fxIntensity: v, fxPreset: 'custom' })),
        slider(t('sFrequency'), () => s().fxFrequency, (v) => settings.update({ fxFrequency: v, fxPreset: 'custom' })),
        h(
          'div',
          { class: 'set-grid' },
          fxToggle('camera', 'sCamera'),
          fxToggle('shake', 'sShake'),
          fxToggle('flashes', 'sFlashes'),
          fxToggle('glitch', 'sGlitch'),
          fxToggle('particles', 'sParticles'),
          fxToggle('captions', 'sCaptions'),
          fxToggle('slowmo', 'sSlowmo'),
          fxToggle('colorGrade', 'sColorGrade'),
          fxToggle('letterbox', 'sLetterbox'),
          fxToggle('lights', 'sLights'),
        ),
        toggle(t('sSafe'), () => s().photosensitiveSafe, (v) => settings.update({ photosensitiveSafe: v }), t('sSafeDesc')),
      ),
      section(
        t('sAudio'),
        slider(t('sMaster'), () => s().masterVolume, (v) => settings.update({ masterVolume: v })),
        slider(t('sMusic'), () => s().musicVolume, (v) => settings.update({ musicVolume: v })),
        slider(t('sSfx'), () => s().sfxVolume, (v) => settings.update({ sfxVolume: v })),
        slider(t('sUi'), () => s().uiVolume, (v) => settings.update({ uiVolume: v })),
      ),
      section(
        t('sGame'),
        segmented<Settings['verdicts']>(t('sVerdicts'), [['live', t('sVerdictLive')], ['end', t('sVerdictEnd')], ['off', t('sVerdictOff')]], () => s().verdicts, (v) => settings.update({ verdicts: v })),
        segmented<Settings['faceToFace']>(t('sFaceToFace'), [['auto', t('sAuto')], ['on', t('sOn')], ['off', t('sOff')]], () => s().faceToFace, (v) => settings.update({ faceToFace: v })),
        h('p', { class: 'set-note' }, t('sFaceToFaceDesc')),
        toggle(t('sEvalBar'), () => s().showEvalBar, (v) => settings.update({ showEvalBar: v })),
        toggle(t('sPauseClock'), () => s().pauseClockDuringFx, (v) => settings.update({ pauseClockDuringFx: v })),
        toggle(t('sAutoQueen'), () => s().autoQueen, (v) => settings.update({ autoQueen: v })),
        toggle(t('sPremove'), () => s().premove, (v) => settings.update({ premove: v }), t('sPremoveDesc')),
        toggle(t('sCoords'), () => s().coordinates, (v) => settings.update({ coordinates: v })),
        toggle(t('sDots'), () => s().legalDots, (v) => settings.update({ legalDots: v })),
      ),
      section(t('sEngine'), engineSection()),
      section(
        t('sLook'),
        h('div', { class: 'set-row set-col' }, h('span', { class: 'set-label' }, t('sBoard')), h(
          'div',
          { class: 'swatches' },
          BOARD_THEMES.map((th) =>
            h(
              'button',
              {
                class: 'swatch' + (s().boardTheme === th.id ? ' on' : ''),
                title: th.name[s().lang],
                style: `--l:${hex(th.light)};--d:${hex(th.dark)}`,
                onclick: () => {
                  audio.ui('ui-click');
                  settings.update({ boardTheme: th.id });
                  render();
                },
              },
              h('i'),
              h('span', {}, th.name[s().lang]),
            ),
          ),
        )),
        h('div', { class: 'set-row set-col' }, h('span', { class: 'set-label' }, t('sPieces')), h(
          'div',
          { class: 'piece-sets' },
          (audio.manifest.pieces.length ? audio.manifest.pieces : [{ id: 'cburnett', name: 'CBurnett' }]).map((p) =>
            h(
              'button',
              {
                class: 'piece-set' + (s().pieceSet === p.id ? ' on' : '') + ((p as { season?: string }).season ? ' seasonal' : ''),
                title: p.name,
                onclick: () => {
                  audio.ui('ui-click');
                  settings.update({ pieceSet: p.id });
                  render();
                },
              },
              h('img', { src: pieceUrl(p.id, 'wN'), alt: '' }),
              h('img', { src: pieceUrl(p.id, 'bQ'), alt: '' }),
              h('span', {}, p.name),
            ),
          ),
        )),
        segmented<Settings['captionLang']>(t('sCaptionLang'), [['tr', 'Türkçe'], ['en', 'English'], ['mix', t('sMix')]], () => s().captionLang, (v) => settings.update({ captionLang: v })),
        segmented<Settings['lang']>(t('sUiLang'), [['tr', 'Türkçe'], ['en', 'English']], () => s().lang, (v) => {
          settings.update({ lang: v });
          render();
        }),
        segmented<Settings['quality']>(t('sQuality'), [['auto', t('sAuto')], ['low', t('sLow')], ['medium', t('sMedium')], ['high', t('sHigh')]], () => s().quality, (v) => settings.update({ quality: v })),
        h('button', { class: 'btn ghost wide', 'data-action': 'fullscreen', onclick: () => void toggleFullscreen().then((on) => settings.update({ fullscreen: on })) }, icon('full', 18), t('fullscreen')),
      ),
      ...(updates && !updateWaiting ? [updates] : []),
    );
  };
  render();
  const unsub = settings.onChange(() => {});
  document.getElementById('screens')!.appendChild(wrap);
}
