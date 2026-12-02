import type { Color } from '../analysis/types.ts';
import { BOT_LEVELS } from '../analysis/bot.ts';
import {
  CHAMPIONSHIP_POSITIONS, championOf, evalLabel, loadProgress, positionSubtitle, positionTitle, type ChampionshipPosition,
} from '../core/championship.ts';
import { makeTimeControl, type TimeControl } from '../core/game.ts';
import { t, colorName } from '../core/i18n.ts';
import { settings } from '../core/settings.ts';
import { audio } from '../audio/audio.ts';
import { themeById } from '../render/board.ts';
import { hex } from '../fx/palette.ts';
import { h, icon } from './dom.ts';

export interface ChampionPick {
  position: ChampionshipPosition;
  level: number;
  tc: TimeControl | null;
}

/** Time controls offered for a position (a won position is played out, not raced). */
const CHAMP_TCS: { id: string; min: number; inc: number }[] = [
  { id: '3+2', min: 3, inc: 2 },
  { id: '5+3', min: 5, inc: 3 },
  { id: '10+5', min: 10, inc: 5 },
  { id: '15+10', min: 15, inc: 10 },
];

export function champTimeControl(id: string): TimeControl | null {
  const tc = CHAMP_TCS.find((x) => x.id === id);
  return tc ? makeTimeControl(tc.min, tc.inc) : null;
}

/**
 * A small static board drawn from a FEN: a checkered square in the current
 * board theme with the piece set's images, seen from `orientation`'s side.
 */
export function miniBoard(fen: string, orientation: Color, cls = ''): HTMLElement {
  const s = settings.get();
  const theme = themeById(s.boardTheme);
  const base = import.meta.env.BASE_URL || './';
  const el = h('div', {
    class: `mini-board ${cls}`.trim(),
    style: `--mb-light:${hex(theme.light)};--mb-dark:${hex(theme.dark)}`,
    'aria-hidden': 'true',
  });
  const rows = (fen.split(' ')[0] ?? '').split('/');
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        f += Number(ch);
        continue;
      }
      const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
      const x = orientation === 'w' ? f : 7 - f;
      const y = orientation === 'w' ? r : 7 - r;
      el.appendChild(
        h('img', {
          src: `${base}assets/pieces/${s.pieceSet}/${color}${ch.toUpperCase()}.svg`,
          alt: '',
          draggable: 'false',
          loading: 'lazy',
          style: `left:${x * 12.5}%;top:${y * 12.5}%`,
        }),
      );
      f++;
    }
  });
  return el;
}

function difficultyEl(d: 1 | 2 | 3): HTMLElement {
  const label = d === 1 ? t('champEasy') : d === 2 ? t('champMedium') : t('champHard');
  return h(
    'span',
    { class: `ch-diff d${d}`, title: label },
    h('i', { class: 'on' }),
    h('i', { class: d >= 2 ? 'on' : '' }),
    h('i', { class: d >= 3 ? 'on' : '' }),
    h('span', {}, label),
  );
}

/**
 * The "Champions" page inside the menu's composer: Stockfish level, time
 * control and the list of positions (each with a board preview, who you play,
 * how hard it is and whether you have won it already).
 */
export function renderChampionPicker(host: HTMLElement, close: () => void, start: (pick: ChampionPick) => void): void {
  const s = settings.get();
  const lang = s.lang;
  let selected = CHAMPIONSHIP_POSITIONS.find((p) => p.id === s.lastChampion) ?? CHAMPIONSHIP_POSITIONS[0];
  let level = Math.max(1, Math.min(8, s.aiLevel || 3));
  let tcId = CHAMP_TCS.some((x) => x.id === s.champTc) ? s.champTc : 'untimed';
  let solved: Record<string, number> = {};

  const progressEl = h('span', { class: 'ch-progress' });
  const levelBtns = BOT_LEVELS.map((L) => {
    const b = h('button', { class: 'tc-chip lvl-chip', onclick: () => { audio.ui('ui-click'); level = L.level; paint(); } }, h('b', {}, String(L.level)), h('small', {}, `~${L.elo}`));
    (b as any)._lv = L.level;
    return b;
  });
  const tcBtns = [{ id: 'untimed', label: t('untimed') }, ...CHAMP_TCS.map((x) => ({ id: x.id, label: x.id }))].map((x) => {
    const b = h('button', { class: 'tc-chip', onclick: () => { audio.ui('ui-click'); tcId = x.id; paint(); } }, h('b', {}, x.label));
    (b as any)._tc = x.id;
    return b;
  });

  const cards = CHAMPIONSHIP_POSITIONS.map((p, i) => {
    const solvedMark = h('span', { class: 'ch-solved' });
    const card = h(
      'button',
      {
        class: 'ch-card',
        'data-id': p.id,
        style: `--i:${Math.min(i, 12)}`,
        onclick: () => {
          audio.ui('ui-toggle');
          selected = p;
          paint();
        },
        ondblclick: () => go(),
      },
      miniBoard(p.fen, p.winner, 'ch-thumb'),
      h(
        'span',
        { class: 'ch-text' },
        h('span', { class: 'ch-year' }, positionSubtitle(p, lang)),
        // Names are uppercased here (not by CSS) so Turkish casing does not turn Steinitz into STEİNİTZ.
        h('b', { class: 'ch-title' }, positionTitle(p).toUpperCase()),
        h(
          'span',
          { class: 'ch-tags' },
          h('span', { class: `ch-side side-${p.winner}` }, h('i', { class: `card-chip chip-${p.winner}` }), t('champPlayAs', { name: championOf(p).toUpperCase(), color: colorName(p.winner) })),
          difficultyEl(p.difficulty),
        ),
        h('span', { class: 'ch-note' }, p.note[lang]),
        h('span', { class: 'ch-eval' }, t('champEval', { v: evalLabel(p) })),
      ),
      solvedMark,
    );
    (card as any)._p = p;
    (card as any)._mark = solvedMark;
    return card;
  });

  const startLabel = h('span', {});
  const go = () => {
    audio.ui('ui-confirm');
    settings.update({ aiLevel: level, champTc: tcId, lastChampion: selected.id });
    start({ position: selected, level, tc: champTimeControl(tcId) });
  };

  const paint = () => {
    levelBtns.forEach((b) => b.classList.toggle('on', (b as any)._lv === level));
    tcBtns.forEach((b) => b.classList.toggle('on', (b as any)._tc === tcId));
    for (const c of cards) {
      const p = (c as any)._p as ChampionshipPosition;
      c.classList.toggle('on', p === selected);
      c.setAttribute('aria-pressed', String(p === selected));
      const lv = solved[p.id];
      const mark = (c as any)._mark as HTMLElement;
      mark.textContent = lv ? `✓ ${lv}` : '';
      mark.title = lv ? t('champSolvedAt', { n: lv }) : '';
      c.classList.toggle('solved', !!lv);
    }
    const done = CHAMPIONSHIP_POSITIONS.filter((p) => solved[p.id]).length;
    progressEl.textContent = t('champProgress', { n: done, total: CHAMPIONSHIP_POSITIONS.length });
    startLabel.textContent = `${t('champStart')} · ${positionTitle(selected).toUpperCase()}`;
  };

  const list = h('div', { class: 'ch-list', role: 'list' }, cards);
  host.replaceChildren(
    h(
      'div',
      { class: 'composer-inner champ' },
      h('header', { class: 'composer-head' }, h('h2', {}, t('champMode')), h('button', { class: 'icon-btn', onclick: () => { audio.ui('ui-close'); close(); }, 'aria-label': t('close') }, icon('close'))),
      h(
        'div',
        { class: 'composer-body' },
        h('div', { class: 'ng-block ch-intro' }, h('p', {}, t('champIntro')), progressEl),
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('champOpponent')), h('div', { class: 'tc-row lvl-row' }, levelBtns)),
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('timeControl')), h('div', { class: 'tc-row ch-tc-row' }, tcBtns)),
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('champPositions')), list),
      ),
      h('div', { class: 'composer-foot' }, h('button', { class: 'btn primary big start-btn', onclick: go }, startLabel, icon('play', 20))),
    ),
  );
  paint();
  // Bring the selected position into view inside the list.
  requestAnimationFrame(() => {
    const on = list.querySelector<HTMLElement>('.ch-card.on');
    if (!on) return;
    // Only the list's own scroll (desktop): on phones the page keeps the level and clock in view first.
    if (list.scrollHeight <= list.clientHeight + 4) return;
    const box = list.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom) list.scrollTop += r.top - box.top - 8;
  });
  void loadProgress().then((p) => {
    solved = { ...p.solved };
    paint();
  });
}
