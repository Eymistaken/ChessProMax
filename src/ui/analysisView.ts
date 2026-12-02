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

  constructor(extraClass = '') {
    this.meta = h('span', { class: 'an-meta' });
    for (let i = 0; i < LINES; i++) {
      const score = h('b', { class: 'an-score' });
      const pv = h('span', { class: 'an-pv' });
      this.rows.push({ el: h('div', { class: `an-line an-line-${i + 1}` }, score, pv), score, pv });
    }
    this.note = h('div', { class: 'an-note' });
    this.el = h(
      'section',
      { class: `analysis ${extraClass}`.trim(), 'aria-live': 'polite' },
      h('header', { class: 'an-head' }, h('span', { class: 'label an-title' }, t('analysisTitle')), this.meta),
      h('div', { class: 'an-lines' }, this.rows.map((r) => r.el)),
      this.note,
    );
  }

  set(s: AnalysisState): void {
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
  }
}
