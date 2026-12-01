import type { Color, PieceType, PositionEval, Score } from '../analysis/types.ts';
import type { Game, PlyRecord } from '../core/game.ts';
import type { Layout } from '../render/stage.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { h, clear, icon, fmtClock } from './dom.ts';
import { CLASS_COLOR, CLASS_SYMBOL, hex } from '../fx/palette.ts';

const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];

export interface HudActions {
  takeback(): void;
  draw(): void;
  resign(): void;
  settings(): void;
  menu(): void;
  fullscreen(): void;
  pause(): void;
}

function scoreLabel(s: Score | undefined): string {
  if (!s) return '0.0';
  if ('mate' in s) return (s.mate > 0 ? '' : '-') + 'M' + Math.abs(s.mate);
  const v = s.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

class PlayerCard {
  el: HTMLElement;
  private nameEl: HTMLElement;
  private clockEl: HTMLElement;
  private capEl: HTMLElement;
  private matEl: HTMLElement;
  private lastClock = '';
  private lastCaps = '';

  constructor(public color: Color) {
    this.nameEl = h('span', { class: 'card-name' });
    this.clockEl = h('div', { class: 'card-clock' }, '');
    this.capEl = h('div', { class: 'card-caps' });
    this.matEl = h('span', { class: 'card-mat' });
    this.el = h(
      'section',
      { class: `card card-${color}`, 'data-color': color },
      h('div', { class: 'card-row' }, h('span', { class: `card-chip chip-${color}` }), this.nameEl, this.matEl),
      h('div', { class: 'card-row card-row-bottom' }, this.capEl, this.clockEl),
    );
  }

  setName(name: string): void {
    this.nameEl.textContent = name;
  }

  setClock(ms: number, active: boolean, low: boolean, timed: boolean): void {
    this.el.toggleAttribute('data-active', active);
    this.el.toggleAttribute('data-low', low && timed);
    this.clockEl.style.display = timed ? '' : 'none';
    const txt = fmtClock(ms);
    if (txt !== this.lastClock) {
      this.lastClock = txt;
      this.clockEl.textContent = txt;
    }
  }

  setCaptures(caps: PieceType[], diff: number): void {
    const set = settings.get().pieceSet;
    const opp: Color = this.color === 'w' ? 'b' : 'w';
    const sorted = [...caps].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    const key = set + sorted.join('') + diff;
    if (key === this.lastCaps) return;
    this.lastCaps = key;
    clear(this.capEl);
    const base = import.meta.env.BASE_URL || './';
    let prev = '';
    for (const p of sorted) {
      const img = h('img', { src: `${base}assets/pieces/${set}/${opp}${p.toUpperCase()}.svg`, alt: p, draggable: 'false' });
      if (p !== prev && prev) img.classList.add('gap');
      prev = p;
      this.capEl.appendChild(img);
    }
    this.matEl.textContent = diff > 0 ? `+${diff}` : '';
  }
}

/**
 * In-game DOM overlay: clocks, captured pieces, eval bar, move list, tension
 * graph and the action bar. Positioned around the Pixi board.
 */
export class Hud {
  root: HTMLElement;
  private cards: Record<Color, PlayerCard> = { w: new PlayerCard('w'), b: new PlayerCard('b') };
  private evalBar: HTMLElement;
  private evalFill: HTMLElement;
  private evalLabel: HTMLElement;
  private movesEl: HTMLElement;
  private tensionSvg: SVGSVGElement;
  private tensionVal: HTMLElement;
  private panel: HTMLElement;
  private actions: HTMLElement;
  private status: HTMLElement;
  private moveCount = -1;
  private lastEval = 50;

  constructor(parent: HTMLElement, private act: HudActions) {
    this.evalFill = h('div', { class: 'eval-fill' });
    this.evalLabel = h('div', { class: 'eval-label' }, '0.0');
    this.evalBar = h('div', { class: 'evalbar', title: t('evalLabel') }, this.evalFill, this.evalLabel);
    this.movesEl = h('div', { class: 'moves', role: 'list' });
    this.tensionSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.tensionSvg.setAttribute('class', 'tension-graph');
    this.tensionSvg.setAttribute('viewBox', '0 0 200 40');
    this.tensionSvg.setAttribute('preserveAspectRatio', 'none');
    this.tensionVal = h('span', { class: 'tension-val' }, '0');
    const btn = (name: string, label: string, fn: () => void, cls = '') =>
      h('button', { class: `act ${cls}`, onclick: fn, 'aria-label': label, title: label }, icon(name, 20), h('span', {}, label));
    this.actions = h(
      'div',
      { class: 'actions' },
      btn('undo', t('takeback'), () => act.takeback()),
      btn('draw', t('offerDraw'), () => act.draw()),
      btn('flag', t('resign'), () => act.resign(), 'act-danger'),
      btn('pause', t('pause'), () => act.pause()),
      btn('gear', t('settings'), () => act.settings()),
      btn('full', t('fullscreen'), () => act.fullscreen()),
      btn('home', t('menu'), () => act.menu()),
    );
    this.status = h('div', { class: 'engine-status' });
    this.panel = h(
      'aside',
      { class: 'panel' },
      this.cards.b.el,
      h(
        'div',
        { class: 'panel-mid' },
        h('div', { class: 'tension' }, h('div', { class: 'tension-head' }, h('span', { class: 'label' }, t('tension')), this.tensionVal), this.tensionSvg),
        h('div', { class: 'moves-wrap' }, h('div', { class: 'label' }, t('moves')), this.movesEl),
        this.actions,
      ),
      this.cards.w.el,
    );
    this.root = h('div', { class: 'hud' }, this.evalBar, this.panel, this.status);
    parent.appendChild(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  /** Hide the HUD completely during full-screen shots. */
  cut(on: boolean): void {
    this.root.classList.toggle('cut', on);
  }

  /** Fade the HUD during cinematics (0..1 visibility). */
  dim(on: boolean): void {
    this.root.classList.toggle('dimmed', on);
  }

  layout(L: Layout): void {
    const s = this.root.style;
    s.setProperty('--bx', `${L.boardX}px`);
    s.setProperty('--by', `${L.boardY}px`);
    s.setProperty('--bs', `${L.boardSize}px`);
    s.setProperty('--px', `${L.panelX}px`);
    s.setProperty('--pw', `${L.panelW}px`);
    s.setProperty('--ex', `${L.evalX}px`);
    s.setProperty('--ew', `${L.evalW}px`);
    s.setProperty('--sq', `${L.sq}px`);
    this.root.classList.toggle('portrait', L.portrait);
    this.evalBar.style.display = L.evalW > 0 ? '' : 'none';
  }

  setNames(names: { w: string; b: string }): void {
    this.cards.w.setName(names.w || t('white'));
    this.cards.b.setName(names.b || t('black'));
  }

  setStatus(text: string): void {
    this.status.textContent = text;
    this.status.classList.toggle('on', !!text);
  }

  updateClocks(game: Game, now = performance.now()): void {
    const timed = game.isTimed;
    for (const c of ['w', 'b'] as Color[]) {
      const ms = game.timeLeft(c, now);
      const lowLine = game.tc ? Math.min(30_000, Math.max(10_000, game.tc.initialMs * 0.1)) : 0;
      this.cards[c].setClock(ms, !game.isOver && game.turn === c, ms <= lowLine, timed);
    }
  }

  updateMaterial(game: Game): void {
    const caps = game.captures();
    const m = game.material();
    const sum = (arr: PieceType[]) => arr.reduce((a, p) => a + VALUE[p], 0);
    void sum;
    const diff = m.w - m.b;
    this.cards.w.setCaptures(caps.w, diff);
    this.cards.b.setCaptures(caps.b, -diff);
  }

  setEval(ev: PositionEval | null): void {
    if (!ev) return;
    const best = ev.lines[0];
    this.lastEval = ev.whiteWin;
    this.evalFill.style.height = `${Math.max(2, Math.min(98, ev.whiteWin))}%`;
    this.evalLabel.textContent = scoreLabel(best?.score);
    this.evalBar.classList.toggle('black-ahead', ev.whiteWin < 50);
  }

  /** Big swing: the bar shakes, the number scrambles, the fill snaps with overshoot. */
  evalSlam(whiteWin: number, label: string, kind: 'blunder' | 'brilliant' | 'swing'): void {
    const bar = this.evalBar;
    bar.classList.remove('slam-blunder', 'slam-brilliant', 'slam-swing');
    void bar.offsetWidth;
    bar.classList.add(`slam-${kind}`);
    const start = performance.now();
    const scramble = () => {
      const t = performance.now() - start;
      if (t < 260) {
        this.evalLabel.textContent = (Math.random() < 0.5 ? '+' : '-') + (Math.random() * 9.9).toFixed(1);
        requestAnimationFrame(scramble);
      } else {
        this.evalLabel.textContent = label;
      }
    };
    scramble();
    this.evalFill.classList.add('elastic');
    this.evalFill.style.height = `${Math.max(2, Math.min(98, whiteWin))}%`;
    this.lastEval = whiteWin;
    this.evalBar.classList.toggle('black-ahead', whiteWin < 50);
    window.setTimeout(() => {
      this.evalFill.classList.remove('elastic');
      bar.classList.remove(`slam-${kind}`);
    }, 900);
  }

  setEvalFinal(winner: Color | null): void {
    this.evalFill.style.height = winner === 'w' ? '100%' : winner === 'b' ? '0%' : '50%';
    this.evalLabel.textContent = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '½';
  }

  resetEval(): void {
    this.evalFill.style.height = '50%';
    this.evalLabel.textContent = '0.0';
  }

  updateMoves(plies: PlyRecord[], showVerdicts: boolean): void {
    const rows = Math.ceil(plies.length / 2);
    clear(this.movesEl);
    for (let r = 0; r < rows; r++) {
      const row = h('div', { class: 'move-row' }, h('span', { class: 'move-num' }, `${r + 1}.`));
      for (let k = 0; k < 2; k++) {
        const p = plies[r * 2 + k];
        if (!p) {
          row.appendChild(h('span', { class: 'move' }));
          continue;
        }
        const cell = h('span', { class: 'move' + (r * 2 + k === plies.length - 1 ? ' last' : '') }, p.san);
        if (showVerdicts && p.classification && p.classification !== 'good') {
          const c = p.classification;
          cell.appendChild(h('i', { class: `cls cls-${c}`, style: `--c:${hex(CLASS_COLOR[c])}`, title: c }, CLASS_SYMBOL[c]));
        }
        row.appendChild(cell);
      }
      this.movesEl.appendChild(row);
    }
    if (plies.length !== this.moveCount) {
      this.moveCount = plies.length;
      this.movesEl.scrollTop = this.movesEl.scrollHeight;
    }
  }

  updateTension(plies: PlyRecord[]): void {
    const vals = plies.map((p) => p.drama ?? 0).slice(-40);
    const svg = this.tensionSvg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (!vals.length) {
      this.tensionVal.textContent = '0';
      return;
    }
    const n = Math.max(2, vals.length);
    const pts = vals.map((v, i) => `${(i / (n - 1)) * 200},${40 - (v / 100) * 36 - 2}`);
    const ns = 'http://www.w3.org/2000/svg';
    const area = document.createElementNS(ns, 'polygon');
    area.setAttribute('points', `0,40 ${pts.join(' ')} ${((vals.length - 1) / (n - 1)) * 200},40`);
    area.setAttribute('class', 'tg-area');
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts.join(' '));
    line.setAttribute('class', 'tg-line');
    svg.append(area, line);
    const last = vals[vals.length - 1];
    this.tensionVal.textContent = String(Math.round(last));
    this.tensionVal.classList.toggle('hot', last >= 66);
  }

  get evalWhite(): number {
    return this.lastEval;
  }
}
