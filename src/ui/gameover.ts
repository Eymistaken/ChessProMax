import type { Classification, Color } from '../analysis/types.ts';
import type { Game, PlyRecord } from '../core/game.ts';
import { t, type TKey } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { CLASS_COLOR, CLASS_SYMBOL, hex } from '../fx/palette.ts';
import { h, icon } from './dom.ts';
import { toast } from './overlays.ts';
import { championById, championOf, playedLine, positionSubtitle, positionTitle } from '../core/championship.ts';
import { miniBoard } from './champions.ts';
import { lt } from '../online/strings.ts';
import { evilStats } from '../evil/brain.ts';

export interface ReviewHandlers {
  highlights(): void;
  /** Close the review and analyze the game on the board with Stockfish's lines. */
  analyze(): void;
  rematch(): void;
  /** Championship games: the next position. */
  next(): void;
  home(): void;
  /** Lichess games: the game on lichess.org. */
  lichess(): void;
}

const SHOWN: Classification[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

const CLASS_LABEL: Record<'tr' | 'en', Record<Classification, string>> = {
  tr: { brilliant: 'Muhteşem', great: 'Harika', best: 'En iyi', excellent: 'Mükemmel', good: 'İyi', book: 'Kitap', inaccuracy: 'Kusurlu', mistake: 'Hata', blunder: 'Büyük hata', miss: 'Kaçırılan', forced: 'Zorunlu' },
  en: { brilliant: 'Brilliant', great: 'Great', best: 'Best', excellent: 'Excellent', good: 'Good', book: 'Book', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder', miss: 'Miss', forced: 'Forced' },
};

/** Lichess-style blend: mean of move accuracies and their harmonic mean. */
export function accuracyFor(plies: PlyRecord[], color: Color): number | null {
  const acc = plies.filter((p) => p.color === color && p.verdict).map((p) => Math.max(0, Math.min(100, p.verdict!.accuracy)));
  if (!acc.length) return null;
  const mean = acc.reduce((a, b) => a + b, 0) / acc.length;
  const harm = acc.length / acc.reduce((a, b) => a + 1 / Math.max(1, b), 0);
  return Math.round(((mean + harm) / 2) * 10) / 10;
}

function graph(plies: PlyRecord[]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 400 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'review-graph');
  const pts: [number, number][] = [[0, 50]];
  plies.forEach((p, i) => {
    if (!p.verdict) return;
    const w = p.color === 'w' ? p.verdict.winAfter : 100 - p.verdict.winAfter;
    pts.push([((i + 1) / Math.max(1, plies.length)) * 400, 100 - w]);
  });
  const mid = document.createElementNS(ns, 'line');
  mid.setAttribute('x1', '0');
  mid.setAttribute('x2', '400');
  mid.setAttribute('y1', '50');
  mid.setAttribute('y2', '50');
  mid.setAttribute('class', 'rg-mid');
  const area = document.createElementNS(ns, 'polygon');
  area.setAttribute('points', `0,100 ${pts.map((p) => p.join(',')).join(' ')} ${pts[pts.length - 1][0]},100`);
  area.setAttribute('class', 'rg-area');
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
  line.setAttribute('class', 'rg-line');
  svg.append(area, mid, line);
  plies.forEach((p, i) => {
    const c = p.classification;
    if (!c || !['brilliant', 'great', 'blunder', 'mistake', 'miss'].includes(c) || !p.verdict) return;
    const w = p.color === 'w' ? p.verdict.winAfter : 100 - p.verdict.winAfter;
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', String(((i + 1) / Math.max(1, plies.length)) * 400));
    dot.setAttribute('cy', String(100 - w));
    dot.setAttribute('r', '3.2');
    dot.setAttribute('fill', hex(CLASS_COLOR[c]));
    dot.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(dot);
  });
  return svg;
}

export class Review {
  el: HTMLElement | null = null;

  constructor(private hnd: ReviewHandlers) {}

  open(game: Game, lang: 'tr' | 'en', pending: number): void {
    this.close();
    audio.ui('ui-open');
    const r = game.result!;
    const champ = championById(game.challenge);
    const human: Color | null = game.aiColor ? (game.aiColor === 'w' ? 'b' : 'w') : null;
    const won = !!champ && !!human && r.winner === human;
    const title = won ? t('champWon') : r.winner === 'w' ? t('whiteWins') : r.winner === 'b' ? t('blackWins') : t('drawResult');
    const reason = t(`reason_${r.reason}` as TKey);
    const online = game.opponent.kind === 'lichess';
    // Championship position: what it was, how it went, and how the champion won it for real.
    const champBox = champ
      ? h(
          'section',
          { class: 'rv-champ' + (won ? ' won' : '') },
          miniBoard(champ.fen, champ.winner, 'rv-champ-board'),
          h(
            'div',
            { class: 'rv-champ-text' },
            h('div', { class: 'rv-champ-kicker' }, positionSubtitle(champ, lang)),
            h('b', { class: 'rv-champ-title' }, positionTitle(champ).toUpperCase()),
            h('p', { class: 'rv-champ-line' }, won ? t('champWinLine', { level: game.opponent.kind === 'ai' ? game.opponent.level : 8 }) : t('champFailLine')),
            h('p', { class: 'rv-champ-hist' }, t('champHistory', { name: championOf(champ), n: champ.lastMove })),
            h('p', { class: 'rv-champ-moves' }, playedLine(champ, 12)),
          ),
        )
      : null;
    const col = (c: Color) => {
      const acc = accuracyFor(game.plies, c);
      const counts = new Map<Classification, number>();
      for (const p of game.plies) if (p.color === c && p.classification) counts.set(p.classification, (counts.get(p.classification) ?? 0) + 1);
      // The ChatGPT opponent's rule-breaking moves get a line of their own.
      const gptSide = game.opponent.kind === 'ai' && game.opponent.persona === 'gpt' && game.opponent.color === c;
      const illegal = game.plies.filter((p) => p.color === c && p.gpt?.illegal).length;
      // Evil Gotham's column counts his shots, the player's what they put him through.
      const evil = game.opponent.kind === 'ai' && game.opponent.persona === 'evil' ? evilStats(game.evilState) : null;
      const evilRow = (label: string, n: number, glyph: string) =>
        h('li', { class: 'rv-illegal' + (n ? '' : ' zero') }, h('i', { class: 'cls', style: '--c:#ff3b2f' }, glyph), h('span', {}, label), h('b', {}, String(n)));
      const evilRows = !evil ? null : game.aiColor === c ? [evilRow(t('evilLaserCount'), illegal, '⌖')] : [evilRow(t('evilAngeredCount'), evil.angered, '!'), evilRow(t('evilUndoneCount'), evil.undone, '↺')];
      return h(
        'div',
        { class: `rv-col rv-${c}` },
        h('div', { class: 'rv-name' }, h('span', { class: `card-chip chip-${c}` }), game.names[c] || (c === 'w' ? t('white') : t('black'))),
        h('div', { class: 'rv-acc' }, h('b', {}, acc === null ? '—' : acc.toFixed(1)), h('span', {}, t('accuracy'))),
        h(
          'ul',
          { class: 'rv-counts' },
          SHOWN.map((k) =>
            h(
              'li',
              { class: (counts.get(k) ?? 0) ? '' : 'zero' },
              h('i', { class: 'cls', style: `--c:${hex(CLASS_COLOR[k])}` }, CLASS_SYMBOL[k]),
              h('span', {}, CLASS_LABEL[lang][k]),
              h('b', {}, String(counts.get(k) ?? 0)),
            ),
          ),
          gptSide
            ? h('li', { class: 'rv-illegal' + (illegal ? '' : ' zero') }, h('i', { class: 'cls', style: '--c:#ff3b2f' }, '✗'), h('span', {}, t('gptIllegalCount')), h('b', {}, String(illegal)))
            : null,
          evilRows,
        ),
      );
    };
    const pgn = () => {
      const text = game.pgn();
      navigator.clipboard?.writeText(text).then(() => toast(t('copied'))).catch(() => toast(text.slice(0, 80) + '…'));
    };
    this.el = h(
      'div',
      { class: 'review-wrap' },
      h(
        'div',
        { class: 'review', role: 'dialog', 'aria-modal': 'true' },
        // `display: contents` on desktop; on phones the body scrolls above a fixed action bar.
        h(
          'div',
          { class: 'rv-body' },
          h('header', { class: 'rv-head' }, h('div', { class: 'rv-kicker' }, `${champ ? t('champMode') : online ? 'Lichess' : t('review')} · ${reason}`), h('h2', { class: 'rv-title' }, title)),
          pending > 0 ? h('div', { class: 'rv-pending' }, t('analyzing'), ` (${pending})`) : null,
          champBox,
          h('div', { class: 'rv-cols' }, col('w'), col('b')),
          graph(game.plies),
        ),
        h(
          'div',
          { class: 'rv-actions' + (champ ? ' rv-actions-champ' : '') },
          champ
            ? [
                won
                  ? h('button', { class: 'btn primary', 'data-action': 'next', onclick: () => this.hnd.next() }, icon('next', 18), t('champNext'))
                  : h('button', { class: 'btn primary', 'data-action': 'rematch', onclick: () => this.hnd.rematch() }, icon('rematch', 18), t('champRetry')),
                h('button', { class: 'btn', 'data-action': 'analyze', onclick: () => this.hnd.analyze() }, icon('lines', 18), t('analysis')),
                won
                  ? h('button', { class: 'btn', 'data-action': 'rematch', onclick: () => this.hnd.rematch() }, icon('rematch', 18), t('champRetry'))
                  : h('button', { class: 'btn', 'data-action': 'next', onclick: () => this.hnd.next() }, icon('next', 18), t('champNext')),
                h('button', { class: 'btn ghost', onclick: () => this.hnd.highlights() }, icon('film', 18), t('highlights')),
              ]
            : [
                h('button', { class: 'btn primary', onclick: () => this.hnd.highlights() }, icon('film', 18), t('highlights')),
                h('button', { class: 'btn', 'data-action': 'analyze', onclick: () => this.hnd.analyze() }, icon('lines', 18), t('analysis')),
                h('button', { class: 'btn', 'data-action': 'rematch', onclick: () => this.hnd.rematch() }, icon('rematch', 18), t('rematch')),
              ],
          online ? h('button', { class: 'btn ghost', 'data-action': 'lichess', onclick: () => this.hnd.lichess() }, icon('external', 18), lt('openOnLichess')) : null,
          h('button', { class: 'btn ghost', onclick: pgn }, icon('copy', 18), t('copyPgn')),
          h('button', { class: 'btn ghost', onclick: () => this.hnd.home() }, icon('home', 18), t('home')),
        ),
      ),
    );
    document.getElementById('screens')!.appendChild(this.el);
    requestAnimationFrame(() => this.el?.classList.add('in'));
  }

  close(): void {
    if (this.el) {
      const el = this.el;
      el.classList.remove('in');
      setTimeout(() => el.remove(), 250);
      this.el = null;
    }
  }

  get isOpen(): boolean {
    return !!this.el;
  }
}
