import { settings, type Settings, type FxToggles, type FxPreset } from '../core/settings.ts';
import { t, type TKey } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { BOARD_THEMES } from '../render/board.ts';
import { h, icon } from './dom.ts';
import { toggleFullscreen } from '../core/storage.ts';

function hex(n: number): string {
  return '#' + n.toString(16).padStart(6, '0');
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
    body.replaceChildren(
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
        segmented<Settings['judge']>(t('sJudge'), [['light', t('sJudgeLight')], ['balanced', t('sJudgeBalanced')], ['strong', t('sJudgeStrong')], ['deep', t('sJudgeDeep')]], () => s().judge, (v) => settings.update({ judge: v })),
        h('p', { class: 'set-note' }, t('sJudgeDesc')),
        toggle(t('sEvalBar'), () => s().showEvalBar, (v) => settings.update({ showEvalBar: v })),
        toggle(t('sPauseClock'), () => s().pauseClockDuringFx, (v) => settings.update({ pauseClockDuringFx: v })),
        toggle(t('sAutoQueen'), () => s().autoQueen, (v) => settings.update({ autoQueen: v })),
        toggle(t('sPremove'), () => s().premove, (v) => settings.update({ premove: v }), t('sPremoveDesc')),
        toggle(t('sCoords'), () => s().coordinates, (v) => settings.update({ coordinates: v })),
        toggle(t('sDots'), () => s().legalDots, (v) => settings.update({ legalDots: v })),
      ),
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
                class: 'piece-set' + (s().pieceSet === p.id ? ' on' : ''),
                title: p.name,
                onclick: () => {
                  audio.ui('ui-click');
                  settings.update({ pieceSet: p.id });
                  render();
                },
              },
              h('img', { src: `${import.meta.env.BASE_URL || './'}assets/pieces/${p.id}/wN.svg`, alt: '' }),
              h('img', { src: `${import.meta.env.BASE_URL || './'}assets/pieces/${p.id}/bQ.svg`, alt: '' }),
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
    );
  };
  render();
  const unsub = settings.onChange(() => {});
  document.getElementById('screens')!.appendChild(wrap);
}
