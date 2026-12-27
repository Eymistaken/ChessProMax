import type { Color, PieceType, PositionEval, Score } from '../analysis/types.ts';
import type { Game, PlyRecord } from '../core/game.ts';
import type { Layout } from '../render/stage.ts';
import { settings } from '../core/settings.ts';
import { shownPieceSet } from '../core/season.ts';
import { lt } from '../online/strings.ts';
import { t } from '../core/i18n.ts';
import { h, clear, icon, fmtClock } from './dom.ts';
import { CLASS_COLOR, CLASS_SYMBOL, hex } from '../fx/palette.ts';
import { AnalysisView, type AnalysisState } from './analysisView.ts';
import { pieceUrl } from '../render/board.ts';

const ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Below this dock height (px) the stack layout shows a one-line move rail instead of a list. */
const RAIL_MAX = 96;
/** Portrait analysis: from this dock height on, the lines sit above a move rail; below it they replace the rail. */
const ANALYSIS_SPLIT = 120;

/** Where the move list starts: the full-move number and whether Black moves first (games from a position). */
export interface MoveStart {
  moveNo: number;
  blackFirst: boolean;
}

/** Move numbering of a game that starts from `fen`. */
export function moveStartOf(fen: string): MoveStart {
  const parts = fen.trim().split(/\s+/);
  return { moveNo: Math.max(1, Number(parts[5]) || 1), blackFirst: parts[1] === 'b' };
}

export type NavStep = 'first' | 'prev' | 'next' | 'last';

export interface HudActions {
  /** Browse the move history (only the board view changes, never the game). */
  nav(step: NavStep): void;
  /** Show the position after `ply` plies (0 = start). */
  jump(ply: number): void;
  /** Reopen the game review once the game is over. */
  review(): void;
  takeback(): void;
  draw(): void;
  resign(): void;
  settings(): void;
  menu(): void;
  fullscreen(): void;
  pause(): void;
  /** Lichess game: the chat with the opponent. */
  chat(): void;
  /** Lichess TV: the channel list. */
  channels(): void;
  /** Lichess game or TV: the game on lichess.org. */
  lichess(): void;
}

/** Local game, a Lichess game, or Lichess TV (only watching). */
export type HudMode = 'local' | 'online' | 'tv';

function scoreLabel(s: Score | undefined): string {
  if (!s) return '0.0';
  if ('mate' in s) return (s.mate > 0 ? '' : '-') + 'M' + Math.abs(s.mate);
  const v = s.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

function tensionSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tension-graph');
  svg.setAttribute('viewBox', '0 0 200 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  return svg;
}

/** Draws the drama curve of the last 40 plies into `svg` and the latest value into `valEl`. */
function drawTension(svg: SVGSVGElement, valEl: HTMLElement, plies: PlyRecord[]): void {
  const vals = plies.map((p) => p.drama ?? 0).slice(-40);
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  if (!vals.length) {
    valEl.textContent = '0';
    valEl.classList.remove('hot');
    return;
  }
  const n = Math.max(2, vals.length);
  const pts = vals.map((v, i) => `${(i / (n - 1)) * 200},${40 - (v / 100) * 36 - 2}`);
  const area = document.createElementNS(SVG_NS, 'polygon');
  area.setAttribute('points', `0,40 ${pts.join(' ')} ${((vals.length - 1) / (n - 1)) * 200},40`);
  area.setAttribute('class', 'tg-area');
  const line = document.createElementNS(SVG_NS, 'polyline');
  line.setAttribute('points', pts.join(' '));
  line.setAttribute('class', 'tg-line');
  svg.append(area, line);
  const last = vals[vals.length - 1];
  valEl.textContent = String(Math.round(last));
  valEl.classList.toggle('hot', last >= 66);
}

/**
 * Renders the move list as numbered rows (white move, black move). `cursor` is
 * the index of the ply the board shows (the last one when live). A game from a
 * position starts at that position's move number, with an empty White cell
 * when Black moves first.
 */
function renderMoves(el: HTMLElement, plies: PlyRecord[], showVerdicts: boolean, cursor: number, start: MoveStart = { moveNo: 1, blackFirst: false }): void {
  const shift = start.blackFirst ? 1 : 0;
  const rows = Math.ceil((plies.length + shift) / 2);
  clear(el);
  el.classList.toggle('browsing', cursor < plies.length - 1);
  for (let r = 0; r < rows; r++) {
    const row = h('div', { class: 'move-row' }, h('span', { class: 'move-num' }, `${start.moveNo + r}.`));
    for (let k = 0; k < 2; k++) {
      const i = r * 2 + k - shift;
      const p = i >= 0 ? plies[i] : undefined;
      if (!p) {
        row.appendChild(h('span', { class: 'move' + (i < 0 ? ' move-skip' : '') }, i < 0 ? '…' : ''));
        continue;
      }
      const illegal = !!p.gpt?.illegal;
      const claim = p.gpt?.claim === 'check' || p.gpt?.claim === 'mate';
      const mateClaim = p.gpt?.claim === 'mate';
      const cell = h(
        'span',
        {
          class: 'move' + (i === cursor ? ' last' : '') + (i > cursor ? ' ahead' : '') + (illegal ? ' gpt-illegal' : '') + (claim ? ' gpt-claim' : ''),
          'data-ply': i,
          role: 'button',
          title: illegal ? t('gptIllegal') : mateClaim ? t('gptClaimMate') : claim ? t('gptClaim') : undefined,
        },
        // What it claimed: "+" for a check that was not there, "#" for a mate that was not.
        mateClaim ? p.san.replace(/[+#]$/, '') + '#' : p.san + (claim && !/[+#]$/.test(p.san) ? '+' : ''),
      );
      if (showVerdicts && p.classification && p.classification !== 'good') {
        const c = p.classification;
        cell.appendChild(h('i', { class: `cls cls-${c}`, style: `--c:${hex(CLASS_COLOR[c])}`, title: c }, CLASS_SYMBOL[c]));
      }
      row.appendChild(cell);
    }
    el.appendChild(row);
  }
}

/** Keeps the latest move in view, both for vertical lists and the horizontal rail. */
function scrollToEnd(el: HTMLElement): void {
  el.scrollTop = el.scrollHeight;
  el.scrollLeft = el.scrollWidth;
}

/** Scrolls the highlighted move into view inside its list only (never the page). */
function scrollToCursor(el: HTMLElement): void {
  const cur = el.querySelector<HTMLElement>('.move.last');
  if (!cur) return;
  const box = el.getBoundingClientRect();
  const r = cur.getBoundingClientRect();
  if (r.top < box.top) el.scrollTop -= box.top - r.top + 4;
  else if (r.bottom > box.bottom) el.scrollTop += r.bottom - box.bottom + 4;
  if (r.left < box.left) el.scrollLeft -= box.left - r.left + 8;
  else if (r.right > box.right) el.scrollLeft += r.right - box.right + 8;
}

/** ⏮ ◀ ▶ ⏭ under a move list. */
class MoveNav {
  el: HTMLElement;
  private btns: Record<NavStep, HTMLButtonElement>;

  constructor(go: (s: NavStep) => void, labels: Record<NavStep, string>) {
    const b = (step: NavStep) =>
      h('button', { class: `nav-btn nav-${step}`, 'data-nav': step, onclick: () => go(step), 'aria-label': labels[step], title: labels[step] }, icon(step, 18));
    this.btns = { first: b('first'), prev: b('prev'), next: b('next'), last: b('last') };
    this.el = h('div', { class: 'move-nav', role: 'toolbar' }, this.btns.first, this.btns.prev, this.btns.next, this.btns.last);
  }

  /** `at` = plies shown on the board, `total` = plies played. */
  set(at: number, total: number): void {
    this.btns.first.disabled = this.btns.prev.disabled = at <= 0;
    this.btns.next.disabled = this.btns.last.disabled = at >= total;
    this.el.classList.toggle('behind', at < total);
  }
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

  setThinking(on: boolean): void {
    this.el.toggleAttribute('data-thinking', on);
  }

  setClock(ms: number, active: boolean, low: boolean, timed: boolean): void {
    this.el.toggleAttribute('data-active', active);
    this.el.toggleAttribute('data-low', low && timed);
    this.el.toggleAttribute('data-untimed', !timed);
    this.clockEl.style.display = timed ? '' : 'none';
    const txt = fmtClock(ms);
    if (txt !== this.lastClock) {
      this.lastClock = txt;
      this.clockEl.textContent = txt;
    }
  }

  setCaptures(caps: PieceType[], diff: number): void {
    const set = shownPieceSet(settings.get());
    const opp: Color = this.color === 'w' ? 'b' : 'w';
    const sorted = [...caps].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    const key = set + sorted.join('') + diff;
    if (key === this.lastCaps) return;
    this.lastCaps = key;
    clear(this.capEl);
    const base = import.meta.env.BASE_URL || './';
    let prev = '';
    for (const p of sorted) {
      const img = h('img', { src: pieceUrl(set, `${opp}${p.toUpperCase()}`), alt: p, draggable: 'false' });
      if (p !== prev && prev) img.classList.add('gap');
      prev = p;
      this.capEl.appendChild(img);
    }
    this.matEl.textContent = diff > 0 ? `+${diff}` : '';
  }
}

/**
 * In-game DOM overlay: clocks, captured pieces, eval bar, move list, tension
 * graph and the actions. Positioned around the Pixi board from the stage layout:
 * a side panel on desktop, strips plus a bottom toolbar on phones, columns on
 * phones in landscape (see `LayoutKind`).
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
  private sheet: HTMLElement;
  private panelMid: HTMLElement;
  private sheetMoves: HTMLElement;
  private sheetTension: SVGSVGElement;
  private sheetTensionVal: HTMLElement;
  private sheetEval: HTMLElement;
  private moveCount = -1;
  private lastEval = 50;
  private plies: PlyRecord[] = [];
  private showVerdicts = false;
  /** Plies shown on the board while browsing the history (null = live). */
  private viewPly: number | null = null;
  private nav: MoveNav;
  private sheetNav: MoveNav;
  private lastLayout: Layout | null = null;
  private visible = false;
  private chatBtn!: HTMLElement;
  private resignLabel: HTMLElement | null = null;
  /** Stockfish's lines for the shown position of a finished game (panel and phone sheet). */
  private anPanel = new AnalysisView();
  private anSheet = new AnalysisView('sheet-analysis');
  private analysisOn = false;
  private start: MoveStart = { moveNo: 1, blackFirst: false };

  constructor(parent: HTMLElement, private act: HudActions) {
    this.evalFill = h('div', { class: 'eval-fill' });
    this.evalLabel = h('div', { class: 'eval-label' }, '0.0');
    this.evalBar = h('div', { class: 'evalbar', title: t('evalLabel') }, this.evalFill, this.evalLabel);
    const jump = (e: MouseEvent) => {
      const cell = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-ply]');
      if (cell) act.jump(Number(cell.dataset.ply) + 1);
    };
    const navLabels: Record<NavStep, string> = { first: t('navFirst'), prev: t('navPrev'), next: t('navNext'), last: t('navLast') };
    this.nav = new MoveNav((s) => act.nav(s), navLabels);
    this.sheetNav = new MoveNav((s) => act.nav(s), navLabels);
    this.movesEl = h('div', { class: 'moves', role: 'list', 'data-empty': t('noMoves'), onclick: jump });
    this.tensionSvg = tensionSvg();
    this.tensionVal = h('span', { class: 'tension-val' }, '0');
    const btn = (name: string, label: string, action: string, fn: () => void, cls = '') =>
      h('button', { class: `act ${cls}`, 'data-action': action, onclick: fn, 'aria-label': label, title: label }, icon(name, 20), h('span', {}, label));
    this.actions = h(
      'div',
      { class: 'actions' },
      h(
        'div',
        { class: 'act-group act-main' },
        btn('undo', t('takeback'), 'takeback', () => act.takeback()),
        btn('draw', t('offerDraw'), 'draw', () => act.draw()),
        btn('flag', t('resign'), 'resign', () => act.resign(), 'act-danger'),
        btn('pause', t('pause'), 'pause', () => act.pause()),
        (this.chatBtn = btn('chat', lt('chat'), 'chat', () => act.chat(), 'act-online')),
        btn('tv', lt('tvChannels'), 'channels', () => act.channels(), 'act-tv'),
        btn('external', 'Lichess', 'lichess', () => act.lichess(), 'act-tv'),
        btn('review', t('review'), 'review', () => act.review(), 'act-review'),
      ),
      h(
        'div',
        { class: 'act-group act-aux' },
        btn('gear', t('settings'), 'settings', () => act.settings()),
        btn('full', t('fullscreen'), 'fullscreen', () => act.fullscreen()),
        btn('home', t('menu'), 'menu', () => act.menu()),
      ),
      btn('more', t('gameMenu'), 'more', () => this.toggleSheet(), 'act-more'),
    );
    this.status = h('div', { class: 'engine-status' });
    this.panelMid = h(
        'div',
        { class: 'panel-mid' },
        h('div', { class: 'tension' }, h('div', { class: 'tension-head' }, h('span', { class: 'label' }, t('tension')), this.tensionVal), this.tensionSvg),
        this.anPanel.el,
        h('div', { class: 'moves-wrap' }, h('div', { class: 'label' }, t('moves')), this.movesEl, this.nav.el),
        this.actions,
      );
    this.panel = h('aside', { class: 'panel' }, this.cards.b.el, this.panelMid, this.cards.w.el);

    // Phone sheet: full move list, tension and the secondary actions.
    this.sheetMoves = h('div', { class: 'moves sheet-moves', role: 'list', 'data-empty': t('noMoves'), onclick: jump });
    this.sheetTension = tensionSvg();
    this.sheetTensionVal = h('span', { class: 'tension-val' }, '0');
    this.sheetEval = h('span', { class: 'sheet-eval' }, '0.0');
    const sheetBtn = (name: string, label: string, action: string, fn: () => void) =>
      h('button', { class: 'sheet-act', 'data-action': action, onclick: () => { this.closeSheet(); fn(); } }, icon(name, 20), h('span', {}, label));
    this.sheet = h(
      'div',
      { class: 'sheet-wrap', onclick: (e: MouseEvent) => e.target === this.sheet && this.closeSheet() },
      h(
        'div',
        { class: 'sheet', role: 'dialog', 'aria-label': t('gameMenu') },
        h(
          'header',
          { class: 'sheet-head' },
          h('span', { class: 'sheet-grip', 'aria-hidden': 'true' }),
          h('h2', {}, t('gameMenu')),
          h('button', { class: 'icon-btn sheet-close', onclick: () => this.closeSheet(), 'aria-label': t('close') }, icon('close')),
        ),
        h(
          'div',
          { class: 'sheet-body' },
          h(
            'div',
            { class: 'sheet-stats' },
            h('div', { class: 'tension' }, h('div', { class: 'tension-head' }, h('span', { class: 'label' }, t('tension')), this.sheetTensionVal), this.sheetTension),
            h('div', { class: 'sheet-evalbox' }, h('span', { class: 'label' }, t('evalLabel')), this.sheetEval),
          ),
          this.anSheet.el,
          h('div', { class: 'label sheet-label' }, t('moves')),
          this.sheetMoves,
        ),
        this.sheetNav.el,
        h(
          'div',
          { class: 'sheet-actions' },
          h('button', { class: 'sheet-act act-lichess', 'data-action': 'lichess', onclick: () => { this.closeSheet(); act.lichess(); } }, icon('external', 20), h('span', {}, lt('openOnLichess'))),
          sheetBtn('gear', t('settings'), 'settings', () => act.settings()),
          sheetBtn('full', t('fullscreen'), 'fullscreen', () => act.fullscreen()),
          sheetBtn('home', t('home'), 'menu', () => act.menu()),
        ),
      ),
    );
    this.root = h('div', { class: 'hud' }, this.evalBar, this.panel, this.status, this.sheet);
    parent.appendChild(this.root);
  }

  /** Puts an extra block (the ChatGPT chat) at the top of the panel, under the opponent's card. */
  attachChat(el: HTMLElement | null, on: boolean): void {
    if (el && el.parentElement !== this.panelMid) this.panelMid.insertBefore(el, this.panelMid.firstChild);
    this.root.classList.toggle('gpt-on', on);
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.classList.toggle('hidden', !on);
    if (!on) this.closeSheet();
    this.syncBottomInset();
  }

  /** Hide the HUD completely during full-screen shots. */
  cut(on: boolean): void {
    this.root.classList.toggle('cut', on);
    if (on) this.closeSheet();
  }

  /** Fade the HUD during cinematics (0..1 visibility). */
  dim(on: boolean): void {
    this.root.classList.toggle('dimmed', on);
  }

  layout(L: Layout): void {
    this.lastLayout = L;
    const s = this.root.style;
    const px = (k: string, v: number) => s.setProperty(k, `${Math.round(v * 100) / 100}px`);
    px('--bx', L.boardX);
    px('--by', L.boardY);
    px('--bs', L.boardSize);
    px('--px', L.panelX);
    px('--pw', L.panelW);
    px('--py', L.panelY);
    px('--ph', L.panelH);
    px('--ex', L.evalX);
    px('--ew', L.evalW);
    px('--ey', L.evalY);
    px('--eh', L.evalH);
    px('--sq', L.sq);
    px('--gap', L.gap);
    px('--cardh', L.cardH);
    px('--barh', L.barH);
    px('--dy', L.dockY);
    px('--dh', L.dockH);
    px('--cx', L.colX);
    px('--cw', L.colW);
    const stack = L.kind === 'stack';
    const cl = this.root.classList;
    cl.toggle('kind-side', L.kind === 'side');
    cl.toggle('kind-stack', stack);
    cl.toggle('kind-flank', L.kind === 'flank');
    cl.toggle('compact', stack && L.compact);
    // Portrait in analysis: the engine lines take the dock and the moves become a one-line rail.
    const anRail = this.analysisOn && stack;
    cl.toggle('rail', stack && L.dockH > 0 && (L.dockH < RAIL_MAX || anRail));
    cl.toggle('an-split', anRail && L.dockH >= ANALYSIS_SPLIT);
    cl.toggle('nodock', stack && L.dockH <= 0);
    cl.toggle('portrait', L.portrait);
    this.evalBar.classList.toggle('horizontal', stack);
    this.evalBar.style.display = L.evalW > 0 && L.evalH > 0 ? '' : 'none';
    if (!(stack && L.compact)) this.closeSheet();
    this.syncBottomInset();
    scrollToEnd(this.movesEl);
  }

  /**
   * Publishes the height covered by the bottom toolbar as `--hud-bottom` on <html>,
   * so floating bits (skip pill, engine status) stay above it.
   */
  private syncBottomInset(): void {
    const L = this.lastLayout;
    const covered = this.visible && L && L.kind === 'stack' && L.compact ? L.barH + L.safe.b : 0;
    document.documentElement.style.setProperty('--hud-bottom', `${covered}px`);
  }

  private toggleSheet(): void {
    if (this.sheet.classList.contains('open')) this.closeSheet();
    else this.openSheet();
  }

  private openSheet(): void {
    renderMoves(this.sheetMoves, this.plies, this.showVerdicts, this.cursor, this.start);
    this.sheetNav.set(this.viewPly ?? this.plies.length, this.plies.length);
    drawTension(this.sheetTension, this.sheetTensionVal, this.plies);
    this.sheetEval.textContent = this.evalLabel.textContent;
    this.sheet.classList.add('open');
    this.root.classList.add('sheet-open');
    window.addEventListener('keydown', this.onSheetKey, true);
    requestAnimationFrame(() => (this.viewPly === null ? scrollToEnd(this.sheetMoves) : scrollToCursor(this.sheetMoves)));
  }

  /** Index of the highlighted ply in the move list. */
  private get cursor(): number {
    return (this.viewPly ?? this.plies.length) - 1;
  }

  /** Closes the phone sheet; returns whether it was open (for a back-button handler). */
  closeSheet(): boolean {
    if (!this.sheet?.classList.contains('open')) return false;
    this.sheet.classList.remove('open');
    this.root.classList.remove('sheet-open');
    window.removeEventListener('keydown', this.onSheetKey, true);
    return true;
  }

  private onSheetKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    this.closeSheet();
  };

  private get sheetOpen(): boolean {
    return this.sheet.classList.contains('open');
  }

  /** Move numbering for the game on screen (a game from a position starts at its move number). */
  setStart(fen: string): void {
    this.start = moveStartOf(fen);
  }

  /**
   * Stockfish's lines for the position on the board of a finished game, or
   * null to hide them. The layout makes room for them while they show.
   */
  setAnalysis(state: AnalysisState | null): void {
    const on = !!state;
    if (state) {
      this.anPanel.set(state);
      this.anSheet.set(state);
    }
    if (on === this.analysisOn) return;
    this.analysisOn = on;
    this.root.classList.toggle('an-on', on);
    if (this.lastLayout) this.layout(this.lastLayout);
  }

  setNames(names: { w: string; b: string }): void {
    this.cards.w.setName(names.w || t('white'));
    this.cards.b.setName(names.b || t('black'));
  }

  /**
   * - flipped: Black's strip at the bottom (playing Black against the computer);
   * - faceToFace: Black's strip always reads upright for the player across the table;
   * - facingBlack: the toolbar and dialogs face Black (Black to move, face-to-face).
   */
  setOrientation(o: { flipped: boolean; faceToFace: boolean; facingBlack: boolean }): void {
    const cl = this.root.classList;
    cl.toggle('flip', o.flipped);
    cl.toggle('ftf', o.faceToFace);
    cl.toggle('facing-b', o.facingBlack);
  }

  /** The board is turning to the other player: the buttons fade out until they face them. */
  setTurning(on: boolean): void {
    this.root.classList.toggle('turning', on);
  }

  /** The computer is thinking (a pulsing dot on its strip). */
  setThinking(color: Color | null): void {
    this.cards.w.setThinking(color === 'w');
    this.cards.b.setThinking(color === 'b');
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
    const m = game.material();
    this.setMaterial(game.captures(), m.w - m.b);
  }

  /** Captured pieces per side and White's material lead (also for a position in the history). */
  setMaterial(caps: { w: PieceType[]; b: PieceType[] }, diff: number): void {
    this.cards.w.setCaptures(caps.w, diff);
    this.cards.b.setCaptures(caps.b, -diff);
  }

  /** Local game, Lichess game or Lichess TV: which game actions show. */
  setMode(mode: HudMode): void {
    const cl = this.root.classList;
    cl.toggle('mode-online', mode === 'online');
    cl.toggle('mode-tv', mode === 'tv');
    if (mode !== 'online') this.setChatUnread(0);
  }

  /** Unread chat lines (a dot on the chat button). */
  setChatUnread(n: number): void {
    this.chatBtn.classList.toggle('unread', n > 0);
    this.chatBtn.dataset.unread = n > 9 ? '9+' : String(n);
  }

  /** Online: before the second move "resign" aborts the game instead. */
  setResignLabel(text: string): void {
    const b = this.actions.querySelector<HTMLElement>('.act[data-action="resign"]');
    const span = b?.querySelector('span');
    if (!b || !span) return;
    span.textContent = text;
    b.title = text;
    b.setAttribute('aria-label', text);
  }

  /** The game is over: the game actions make way for a review button. */
  setOver(on: boolean): void {
    this.root.classList.toggle('over', on);
  }

  /**
   * Which position the board shows: `null` for the live one, otherwise the
   * number of plies (0 = start). Highlights that move and updates the arrows.
   */
  setView(ply: number | null): void {
    this.viewPly = ply;
    this.root.classList.toggle('browsing', ply !== null);
    this.paintCursor(this.movesEl);
    if (this.sheetOpen) this.paintCursor(this.sheetMoves);
    this.nav.set(ply ?? this.plies.length, this.plies.length);
    this.sheetNav.set(ply ?? this.plies.length, this.plies.length);
  }

  private paintCursor(el: HTMLElement): void {
    const cur = this.cursor;
    el.classList.toggle('browsing', cur < this.plies.length - 1);
    el.querySelectorAll<HTMLElement>('[data-ply]').forEach((c) => {
      const i = Number(c.dataset.ply);
      c.classList.toggle('last', i === cur);
      c.classList.toggle('ahead', i > cur);
    });
    if (this.viewPly === null) scrollToEnd(el);
    else scrollToCursor(el);
  }

  private setFill(pct: number | string): void {
    this.evalBar.style.setProperty('--ev', typeof pct === 'number' ? `${pct}%` : pct);
  }

  setEval(ev: PositionEval | null): void {
    if (!ev) return;
    const best = ev.lines[0];
    this.lastEval = ev.whiteWin;
    this.setFill(Math.max(2, Math.min(98, ev.whiteWin)));
    this.evalLabel.textContent = scoreLabel(best?.score);
    this.evalBar.classList.toggle('black-ahead', ev.whiteWin < 50);
    if (this.sheetOpen) this.sheetEval.textContent = this.evalLabel.textContent;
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
    this.setFill(Math.max(2, Math.min(98, whiteWin)));
    this.lastEval = whiteWin;
    this.evalBar.classList.toggle('black-ahead', whiteWin < 50);
    window.setTimeout(() => {
      this.evalFill.classList.remove('elastic');
      bar.classList.remove(`slam-${kind}`);
    }, 900);
  }

  /** Shows a given evaluation (White's win% and a label), e.g. for a position in the analysis. */
  showEvalAt(whiteWin: number, label: string): void {
    this.lastEval = whiteWin;
    this.setFill(Math.max(0, Math.min(100, whiteWin)));
    this.evalLabel.textContent = label;
    this.evalBar.classList.toggle('black-ahead', whiteWin < 50);
    if (this.sheetOpen) this.sheetEval.textContent = label;
  }

  setEvalFinal(winner: Color | null): void {
    this.closeSheet();
    this.setFill(winner === 'w' ? '100%' : winner === 'b' ? '0%' : '50%');
    this.evalLabel.textContent = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '½';
  }

  resetEval(): void {
    this.setFill('50%');
    this.evalLabel.textContent = '0.0';
  }

  updateMoves(plies: PlyRecord[], showVerdicts: boolean): void {
    this.plies = plies;
    this.showVerdicts = showVerdicts;
    // Late verdict badges widen the rail; keep following the latest move unless the player scrolled back.
    const m = this.movesEl;
    const atEnd = m.scrollLeft + m.clientWidth >= m.scrollWidth - 8 && m.scrollTop + m.clientHeight >= m.scrollHeight - 8;
    if (this.viewPly !== null && this.viewPly >= plies.length) this.viewPly = null;
    const top = m.scrollTop;
    const left = m.scrollLeft;
    renderMoves(m, plies, showVerdicts, this.cursor, this.start);
    this.nav.set(this.viewPly ?? plies.length, plies.length);
    this.sheetNav.set(this.viewPly ?? plies.length, plies.length);
    if (this.viewPly !== null) {
      m.scrollTop = top;
      m.scrollLeft = left;
      scrollToCursor(m);
    } else if (atEnd) scrollToEnd(m);
    if (this.sheetOpen) {
      renderMoves(this.sheetMoves, plies, showVerdicts, this.cursor, this.start);
      if (this.viewPly === null) scrollToEnd(this.sheetMoves);
    }
    if (plies.length !== this.moveCount) {
      this.moveCount = plies.length;
      if (this.viewPly === null) scrollToEnd(this.movesEl);
    }
  }

  updateTension(plies: PlyRecord[]): void {
    drawTension(this.tensionSvg, this.tensionVal, plies);
    if (this.sheetOpen) drawTension(this.sheetTension, this.sheetTensionVal, plies);
  }

  get evalWhite(): number {
    return this.lastEval;
  }
}
