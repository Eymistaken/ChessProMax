import type { Classification, PositionEval } from '../analysis/types.ts';
import { formatLine, formatScore } from '../analysis/lines.ts';
import { t } from '../core/i18n.ts';
import { CLASS_COLOR, CLASS_SYMBOL, hex } from '../fx/palette.ts';
import { h, clear } from './dom.ts';

/** What the analysis box shows for the position on the board. */
export interface AnalysisState {
  fen: string;
  /** Latest engine snapshot for `fen` (null while the engine starts). */
  ev: PositionEval | null;
  /** The move the game continued with from here, if any. */
  played?: { label: string; uci: string; cls?: Classification };
  /** The game is over on the board: no lines to show. */
  terminal?: 'checkmate' | 'stalemate' | 'insufficient' | null;
  /** The engine could not be started. */
  failed?: boolean;
  /** A side line the player is trying on the board (from the game's position `fen`). */
  variation?: {
    fen: string;
    moves: string[];
    /** Moves of the line shown on the board. */
    cursor: number;
    onJump: (i: number) => void;
    onBack: () => void;
  };
  /** Plays a line's first move on the board (the lines are clickable when set). */
  onLine?: (uci: string) => void;
}

/** Lines shown (Stockfish's two best continuations). */
const LINES = 2;

/**
 * Stockfish's two best lines for the position on the board, each with its
 * evaluation (White's point of view, like lichess), plus the move the game
 * actually continued with.
 */
export class AnalysisView {
  el: HTMLElement;
  private meta: HTMLElement;
  private rows: { el: HTMLElement; score: HTMLElement; pv: HTMLElement }[] = [];
  private note: HTMLElement;
  private varEl: HTMLElement;
  private hint: HTMLElement;
  private state: AnalysisState | null = null;

  constructor(extraClass = '') {
    this.meta = h('span', { class: 'an-meta' });
    for (let i = 0; i < LINES; i++) {
      const score = h('b', { class: 'an-score' });
      const pv = h('span', { class: 'an-pv' });
      const el = h('div', { class: `an-line an-line-${i + 1}` }, score, pv);
      // A click on a line plays its first move on the board.
      el.addEventListener('click', () => {
        const st = this.state;
        const line = st?.ev && st.ev.fen === st.fen ? st.ev.lines[i] : null;
        if (st?.onLine && line?.uci) st.onLine(line.uci);
      });
      this.rows.push({ el, score, pv });
    }
    this.note = h('div', { class: 'an-note' });
    this.varEl = h('div', { class: 'an-var' });
    this.hint = h('div', { class: 'an-hint' }, t('anTryHint'));
    this.el = h(
      'section',
      { class: `analysis ${extraClass}`.trim(), 'aria-live': 'polite' },
      h('header', { class: 'an-head' }, h('span', { class: 'label an-title' }, t('analysisTitle')), this.meta),
      h('div', { class: 'an-lines' }, this.rows.map((r) => r.el)),
      this.varEl,
      this.note,
      this.hint,
    );
  }

  set(s: AnalysisState): void {
    this.state = s;
    this.el.classList.toggle('an-clickable', !!s.onLine);
    this.paintVariation(s);
    const ev = s.ev && s.ev.fen === s.fen ? s.ev : null;
    const lines = ev?.lines ?? [];
    this.meta.textContent = ev && ev.depth > 0 ? t('anDepth', { d: ev.depth }) : '';
    this.el.classList.toggle('an-busy', !ev && !s.terminal && !s.failed);
    this.rows.forEach((r, i) => {
      const line = lines[i];
      clear(r.pv);
      r.el.classList.toggle('empty', !line);
      r.el.classList.remove('black');
      if (!line) {
        r.score.textContent = '';
        if (i === 0) {
          const msg = s.terminal === 'checkmate' ? t('anMate')
            : s.terminal === 'stalemate' ? t('anStalemate')
            : s.terminal === 'insufficient' ? t('anInsufficient')
            : s.failed ? t('engineOff')
            : t('anThinking');
          r.pv.appendChild(h('span', { class: 'an-msg' }, msg));
        }
        return;
      }
      r.score.textContent = formatScore(line.score);
      const blackAhead = 'mate' in line.score ? line.score.mate < 0 : line.score.cp < 0;
      r.el.classList.toggle('black', blackAhead);
      for (const tok of formatLine(s.fen, line.pv, 14)) {
        r.pv.appendChild(tok.kind === 'num' ? h('i', {}, tok.text) : h('span', { class: 'an-mv' }, tok.text));
        r.pv.appendChild(document.createTextNode(' '));
      }
    });
    clear(this.note);
    const p = s.played;
    if (p) {
      this.note.appendChild(h('span', { class: 'an-note-k' }, t('anPlayed')));
      this.note.appendChild(h('b', {}, p.label));
      const c = p.cls;
      if (c && c !== 'good' && CLASS_SYMBOL[c]) {
        this.note.appendChild(h('i', { class: 'cls', style: `--c:${hex(CLASS_COLOR[c])}` }, CLASS_SYMBOL[c]));
      }
      if (lines[0] && lines[0].uci === p.uci) this.note.appendChild(h('span', { class: 'an-best' }, t('anBest')));
    }
    this.note.style.display = p ? '' : 'none';
    this.hint.style.display = s.onLine && !s.variation && !s.terminal ? '' : 'none';
  }

  /** The side line being tried: its moves (click to jump) and the way back to the game. */
  private paintVariation(s: AnalysisState): void {
    const v = s.variation;
    clear(this.varEl);
    this.varEl.style.display = v ? '' : 'none';
    if (!v) return;
    const head = h(
      'div',
      { class: 'an-var-head' },
      h('span', { class: 'an-note-k' }, t('anVariation')),
      h('button', { class: 'an-back', onclick: () => v.onBack() }, t('anBack')),
    );
    const moves = h('div', { class: 'an-var-moves' });
    let i = 0;
    for (const tok of formatLine(v.fen, v.moves, 200)) {
      if (tok.kind === 'num') {
        moves.appendChild(h('i', {}, tok.text));
      } else {
        const idx = ++i;
        const b = h('button', { class: 'an-var-mv' + (idx === v.cursor ? ' on' : idx > v.cursor ? ' ahead' : ''), onclick: () => v.onJump(idx) }, tok.text);
        moves.appendChild(b);
      }
      moves.appendChild(document.createTextNode(' '));
    }
    this.varEl.append(head, moves);
  }
}
