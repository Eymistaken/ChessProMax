import { settings, type FxPreset, type Opponent } from '../core/settings.ts';
import { BOT_LEVELS } from '../analysis/bot.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import { TIME_CONTROLS, makeTimeControl, type TimeControl, type SavedGame, type OpponentSpec } from '../core/game.ts';
import { h, icon } from './dom.ts';
import { renderChampionPicker, type ChampionPick } from './champions.ts';
import { CHAMPIONSHIP_POSITIONS, loadProgress } from '../core/championship.ts';
import { mountUpdateCard } from './updateCard.ts';
import { season } from '../core/season.ts';
import { ART as EVIL_ART } from '../evil/panel.ts';

export interface MenuHandlers {
  resume(): void;
  start(opts: { tc: TimeControl | null; names: { w: string; b: string }; opponent: OpponentSpec }): void;
  /** Play a World Championship position against Stockfish. */
  champion(pick: ChampionPick): void;
  settings(): void;
  credits(): void;
  quit(): void;
  /** Lichess: play online, invites, TV (the page opens in the composer). */
  lichess(): void;
  /** Something else takes the composer (the Lichess page lets go of it). */
  composerTaken(): void;
}

function tcLabel(tc: TimeControl | null): string {
  if (!tc) return t('untimed');
  return `${tc.initialMs / 60000}+${tc.incrementMs / 1000}`;
}

/** Move number of a saved game's latest move (games from a position start at its number). */
export function savedMoveNo(saved: SavedGame): number {
  const last = saved.plies[saved.plies.length - 1];
  const fen = last ? last.fenBefore : saved.startFen;
  return Math.max(1, Number(fen?.split(' ')[5]) || Math.ceil(saved.plies.length / 2));
}

/** Title screen with an editorial numbered menu and the new-game composer. */
export class Menu {
  el: HTMLElement;
  private composer: HTMLElement;
  private list: HTMLElement;
  private kicker: HTMLElement;
  private footLink: HTMLElement;
  private selectedTc: string;
  private custom = { min: 7, inc: 4 };

  constructor(parent: HTMLElement, private hnd: MenuHandlers) {
    this.selectedTc = settings.get().lastTimeControl || '5+3';
    this.list = h('nav', { class: 'menu-list' });
    this.composer = h('div', { class: 'composer' });
    this.kicker = h('div', { class: 'brand-kicker' }, t(season.xmas ? 'appTaglineXmas' : 'appTagline'));
    this.footLink = h('button', { class: 'linklike', onclick: () => hnd.credits() }, t('credits'));
    this.el = h(
      'div',
      { class: 'home' },
      h(
        'div',
        { class: 'home-left' },
        h(
          'header',
          { class: 'brand' },
          this.kicker,
          h('h1', { class: 'brand-title' }, h('span', { class: 'b1' }, 'CHESS'), h('span', { class: 'b2' }, h('em', {}, 'PRO'), 'MAX')),
          h('div', { class: 'brand-rule' }),
        ),
        this.list,
        h('footer', { class: 'home-foot', lang: 'en' }, `v${__APP_VERSION__.split('.').slice(0, 2).join('.')} · Stockfish 19 · `, this.footLink),
      ),
      this.composer,
    );
    // After the composer, so CSS can hide the card while the composer is open.
    mountUpdateCard(this.el);
    parent.appendChild(this.el);
  }

  show(saved: SavedGame | null): void {
    this.el.classList.remove('hidden');
    // The interface language may have changed since the menu was built.
    this.kicker.textContent = t(season.xmas ? 'appTaglineXmas' : 'appTagline');
    this.footLink.textContent = t('credits');
    this.renderList(saved);
    requestAnimationFrame(() => this.el.classList.add('in'));
  }

  hide(): void {
    this.el.classList.remove('in');
    this.el.classList.add('hidden');
  }

  private renderList(saved: SavedGame | null): void {
    const items: { action: string; label: string; meta?: string; fn: () => void; primary?: boolean }[] = [];
    if (saved && !saved.result && saved.plies.length > 0) {
      const n = savedMoveNo(saved);
      const who = saved.names.w || t('white');
      const who2 = saved.names.b || t('black');
      items.push({ action: 'resume', label: t('continue'), meta: `${tcLabel(saved.tc)} · ${t('moveN', { n })} · ${who} ${t('vs')} ${who2}`, fn: () => this.hnd.resume(), primary: true });
    }
    items.push({ action: 'new', label: t('newGame'), fn: () => this.openComposer() });
    items.push({ action: 'lichess', label: 'Lichess', meta: this.lichessMeta.text, fn: () => this.hnd.lichess() });
    items.push({ action: 'champions', label: t('champMode'), meta: t('champMenuMeta'), fn: () => this.openChampions() });
    items.push({ action: 'settings', label: t('settings'), fn: () => this.hnd.settings() });
    items.push({ action: 'credits', label: t('credits'), fn: () => this.hnd.credits() });
    items.push({ action: 'quit', label: t('quit'), fn: () => this.hnd.quit() });
    this.list.replaceChildren(
      ...items.map((it, i) =>
        h(
          'button',
          {
            class: 'menu-item' + (it.primary ? ' primary' : ''),
            'data-action': it.action,
            style: `--i:${i}`,
            onclick: () => {
              audio.unlock();
              audio.ui('ui-click');
              it.fn();
            },
            onpointerenter: () => audio.ui('ui-hover'),
          },
          h('span', { class: 'mi-num' }, String(i + 1).padStart(2, '0')),
          h('span', { class: 'mi-label' }, it.label),
          it.meta ? h('span', { class: 'mi-meta' }, it.meta) : null,
          it.action === 'lichess' && this.lichessMeta.badge ? h('b', { class: 'mi-badge' }, String(this.lichessMeta.badge)) : null,
        ),
      ),
    );
    // Progress on the championship positions, once it is loaded.
    void loadProgress().then((p) => {
      const meta = this.list.querySelector<HTMLElement>('[data-action="champions"] .mi-meta');
      const done = CHAMPIONSHIP_POSITIONS.filter((x) => p.solved[x.id]).length;
      if (meta && done > 0) meta.textContent = `${t('champMenuMeta')} · ${done}/${CHAMPIONSHIP_POSITIONS.length}`;
    });
  }

  private lichessMeta: { text: string; badge: number } = { text: '', badge: 0 };

  /** The Lichess item's line (account, invites waiting). */
  setLichessMeta(text: string, badge: number): void {
    this.lichessMeta = { text, badge };
    const item = this.list.querySelector<HTMLElement>('[data-action="lichess"]');
    if (!item) return;
    let meta = item.querySelector<HTMLElement>('.mi-meta');
    if (!meta) item.appendChild((meta = h('span', { class: 'mi-meta' })));
    meta.textContent = text;
    let b = item.querySelector<HTMLElement>('.mi-badge');
    if (badge && !b) item.appendChild((b = h('b', { class: 'mi-badge' })));
    if (b) {
      if (badge) b.textContent = String(badge);
      else b.remove();
    }
  }

  /** The composer panel (the Lichess page renders into it). */
  get composerEl(): HTMLElement {
    return this.composer;
  }

  /** World Championship positions: pick one, a Stockfish level and a clock. */
  private openChampions(): void {
    this.hnd.composerTaken();
    renderChampionPicker(
      this.composer,
      () => this.composer.classList.remove('open'),
      (pick) => this.hnd.champion(pick),
    );
    requestAnimationFrame(() => this.composer.classList.add('open'));
  }

  private openComposer(): void {
    this.hnd.composerTaken();
    const s = settings.get();
    const names = { w: s.names.w, b: s.names.b };
    const groups: { key: 'bullet' | 'blitz' | 'rapid' | 'classical'; label: string }[] = [
      { key: 'bullet', label: t('bullet') },
      { key: 'blitz', label: t('blitz') },
      { key: 'rapid', label: t('rapid') },
      { key: 'classical', label: t('classical') },
    ];
    const chips: HTMLElement[] = [];
    const chip = (id: string, label: string, sub?: string) => {
      const b = h('button', { class: 'tc-chip', onclick: () => { audio.ui('ui-click'); this.selectedTc = id; paint(); } }, h('b', {}, label), sub ? h('small', {}, sub) : null);
      (b as any)._id = id;
      chips.push(b);
      return b;
    };
    const customMin = h('input', { type: 'number', min: '0.5', max: '180', step: '0.5', inputmode: 'decimal', value: String(this.custom.min) }) as HTMLInputElement;
    const customInc = h('input', { type: 'number', min: '0', max: '60', step: '1', inputmode: 'numeric', value: String(this.custom.inc) }) as HTMLInputElement;
    customMin.addEventListener('input', () => (this.custom.min = Math.max(0.5, Number(customMin.value) || 5)));
    customInc.addEventListener('input', () => (this.custom.inc = Math.max(0, Number(customInc.value) || 0)));
    const customBox = h('div', { class: 'custom-tc' }, h('label', {}, t('minutes'), customMin), h('label', {}, t('increment'), customInc));
    const paint = () => {
      chips.forEach((c) => c.classList.toggle('on', (c as any)._id === this.selectedTc));
      customBox.classList.toggle('on', this.selectedTc === 'custom');
    };
    const presetCard = (id: Exclude<FxPreset, 'custom'>, title: string, desc: string, glyph: string) => {
      const b = h(
        'button',
        { class: 'preset-card' + (settings.get().fxPreset === id ? ' on' : ''), 'data-p': id, onclick: () => { audio.ui('ui-toggle'); settings.applyPreset(id); presets.forEach((p) => p.classList.toggle('on', p.dataset.p === id)); } },
        h('span', { class: 'pc-glyph' }, glyph),
        h('b', {}, title),
        h('small', {}, desc),
      );
      return b;
    };
    const presets = [
      presetCard('clean', t('presetClean'), t('presetCleanDesc'), 'I'),
      presetCard('cinematic', t('presetCinematic'), t('presetCinematicDesc'), 'II'),
      presetCard('chaos', t('presetChaos'), t('presetChaosDesc'), 'III'),
    ];
    // Opponent: a second person on this device, Stockfish, or one of the parodies (a group of their own: just for fun).
    let opp: Opponent = s.opponent;
    let level = Math.max(1, Math.min(8, s.aiLevel || 3));
    let side: 'w' | 'b' | 'random' = s.aiSide;
    const oppCard = (id: Opponent, title: string, desc: string, glyph: string) =>
      h(
        'button',
        { class: 'preset-card opp-card', 'data-o': id, onclick: () => { audio.ui('ui-toggle'); opp = id; paintOpp(); } },
        h('span', { class: 'pc-glyph' }, glyph),
        h('b', {}, title),
        h('small', {}, desc),
      );
    const evilCard = oppCard('evil', t('evilCard'), t('evilCardDesc'), '');
    evilCard.querySelector('.pc-glyph')!.appendChild(h('img', { src: `${EVIL_ART}angry.webp`, alt: '', draggable: 'false' }));
    const normalCards = [oppCard('human', t('twoPlayers'), t('twoPlayersDesc'), '♟♙'), oppCard('ai', t('vsComputer'), t('vsComputerDesc'), '♞')];
    const funCards = [oppCard('gpt', t('gptCard'), t('gptCardDesc'), '?!'), evilCard];
    const oppCards = [...normalCards, ...funCards];
    const levelBtns = BOT_LEVELS.map((L) => {
      const b = h('button', { class: 'tc-chip lvl-chip', onclick: () => { audio.ui('ui-click'); level = L.level; paintOpp(); } }, h('b', {}, String(L.level)), h('small', {}, `~${L.elo}`));
      (b as any)._lv = L.level;
      return b;
    });
    const sideBtns = (
      [
        ['w', t('white')],
        ['random', t('randomSide')],
        ['b', t('black')],
      ] as const
    ).map(([v, label]) => {
      const b = h('button', { class: 'seg-btn', onclick: () => { audio.ui('ui-click'); side = v; paintOpp(); } }, label);
      (b as any)._v = v;
      return b;
    });
    const levelLabel = h('div', { class: 'ng-sub' }, t('aiLevel'));
    const levelRow = h('div', { class: 'tc-row lvl-row' }, levelBtns);
    // The ChatGPT mode is a joke and says so up front.
    const gptNote = h('div', { class: 'gpt-menu-note', role: 'note' }, h('b', {}, t('gptNoteTitle')), h('p', {}, t('gptNote')));
    // So is this one, and it can startle: the warning comes with the switch that turns the scares off.
    let scares = s.evilScares;
    const scareBtns = ([[true, t('evilScaresOn')], [false, t('evilScaresOff')]] as const).map(([v, label]) => {
      const b = h('button', { class: 'seg-btn', onclick: () => { audio.ui('ui-click'); scares = v; settings.update({ evilScares: v }); paintOpp(); } }, label);
      (b as any)._v = v;
      return b;
    });
    const evilNote = h(
      'div',
      { class: 'gpt-menu-note evil-menu-note', role: 'note' },
      h('b', {}, t('evilNoteTitle')),
      h('p', {}, t('evilNote')),
      h('div', { class: 'evil-scares' }, h('span', {}, t('evilScares')), h('div', { class: 'seg' }, scareBtns)),
    );
    const aiBox = h(
      'div',
      { class: 'ai-box' },
      levelLabel,
      levelRow,
      gptNote,
      evilNote,
      h('div', { class: 'ng-sub' }, t('playAs')),
      h('div', { class: 'seg' }, sideBtns),
    );
    const wIn = h('input', { type: 'text', maxlength: '18', placeholder: t('whiteName'), value: names.w, autocomplete: 'off', enterkeyhint: 'next', 'aria-label': t('whiteName') }) as HTMLInputElement;
    const bIn = h('input', { type: 'text', maxlength: '18', placeholder: t('blackName'), value: names.b, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': t('blackName') }) as HTMLInputElement;
    const youIn = h('input', { type: 'text', maxlength: '18', placeholder: t('yourName'), value: names.w, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': t('yourName') }) as HTMLInputElement;
    const namesHuman = h('div', { class: 'names' }, h('span', { class: 'chip-w name-chip' }), wIn, h('span', { class: 'chip-b name-chip' }), bIn);
    const namesAi = h('div', { class: 'names names-ai' }, h('span', { class: 'chip-w name-chip' }), youIn);
    const namesLabel = h('div', { class: 'ng-label' });
    const paintOpp = () => {
      oppCards.forEach((c) => c.classList.toggle('on', c.dataset.o === opp));
      levelBtns.forEach((b) => b.classList.toggle('on', (b as any)._lv === level));
      sideBtns.forEach((b) => b.classList.toggle('on', (b as any)._v === side));
      scareBtns.forEach((b) => b.classList.toggle('on', (b as any)._v === scares));
      const computer = opp !== 'human';
      aiBox.style.display = computer ? '' : 'none';
      levelLabel.style.display = levelRow.style.display = opp === 'ai' ? '' : 'none';
      gptNote.style.display = opp === 'gpt' ? '' : 'none';
      evilNote.style.display = opp === 'evil' ? '' : 'none';
      namesHuman.style.display = computer ? 'none' : '';
      namesAi.style.display = computer ? '' : 'none';
      namesLabel.textContent = computer ? t('yourName') : `${t('white')} ${t('vs')} ${t('black')}`;
    };
    const start = () => {
      let tc: TimeControl | null = null;
      if (this.selectedTc === 'custom') tc = makeTimeControl(this.custom.min, this.custom.inc, 'custom');
      else if (this.selectedTc !== 'untimed') tc = TIME_CONTROLS.find((x) => x.id === this.selectedTc) ?? null;
      audio.ui('ui-confirm');
      if (opp !== 'human') {
        const you = youIn.value.trim();
        const humanColor = side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side;
        const color = humanColor === 'w' ? 'b' : 'w';
        if (opp === 'gpt') {
          settings.update({ names: { ...settings.get().names, w: you }, lastTimeControl: this.selectedTc, opponent: 'gpt', aiSide: side });
          this.hnd.start({ tc, names: { w: you, b: you }, opponent: { kind: 'ai', level: 3, color, persona: 'gpt' } });
          return;
        }
        if (opp === 'evil') {
          settings.update({ names: { ...settings.get().names, w: you }, lastTimeControl: this.selectedTc, opponent: 'evil', aiSide: side });
          this.hnd.start({ tc, names: { w: you, b: you }, opponent: { kind: 'ai', level: 8, color, persona: 'evil' } });
          return;
        }
        settings.update({ names: { ...settings.get().names, w: you }, lastTimeControl: this.selectedTc, opponent: 'ai', aiLevel: level, aiSide: side });
        this.hnd.start({ tc, names: { w: you, b: you }, opponent: { kind: 'ai', level, color } });
        return;
      }
      const nm = { w: wIn.value.trim(), b: bIn.value.trim() };
      settings.update({ names: nm, lastTimeControl: this.selectedTc, opponent: 'human' });
      this.hnd.start({ tc, names: nm, opponent: { kind: 'human' } });
    };
    this.composer.replaceChildren(
      h(
        'div',
        { class: 'composer-inner' },
        h('header', { class: 'composer-head' }, h('h2', {}, t('newGame')), h('button', { class: 'icon-btn', onclick: () => { audio.ui('ui-close'); this.composer.classList.remove('open'); }, 'aria-label': t('close') }, icon('close'))),
        // Body and foot are `display: contents` on desktop; on phones the body scrolls under a fixed start button.
        h('div', { class: 'composer-body' },
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('opponent')), 
          h('div', { class: 'ng-sub opp-group' }, t('oppNormal')), h('div', { class: 'presets opp-cards' }, normalCards),
          h('div', { class: 'ng-sub opp-group' }, t('oppFun')), h('div', { class: 'presets opp-cards' }, funCards),
          aiBox),
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('timeControl')),
          h('div', { class: 'tc-groups' },
            groups.map((g) => h('div', { class: 'tc-group' }, h('span', { class: 'tc-group-label' }, g.label), h('div', { class: 'tc-row' }, TIME_CONTROLS.filter((x) => x.family === g.key).map((x) => chip(x.id, x.id))))),
            h('div', { class: 'tc-group' }, h('span', { class: 'tc-group-label' }, '∞'), h('div', { class: 'tc-row' }, chip('untimed', t('untimed')), chip('custom', t('custom')))),
          ),
          customBox,
        ),
        h('div', { class: 'ng-block' }, namesLabel, namesHuman, namesAi),
        h('div', { class: 'ng-block' }, h('div', { class: 'ng-label' }, t('fxMode')), h('div', { class: 'presets' }, presets)),
        ),
        h('div', { class: 'composer-foot' }, h('button', { class: 'btn primary big start-btn', onclick: start }, t('start'), icon('play', 20))),
      ),
    );
    paint();
    paintOpp();
    requestAnimationFrame(() => this.composer.classList.add('open'));
  }
}

export function openCredits(): void {
  audio.ui('ui-open');
  const m = audio.manifest;
  const groups: Record<string, typeof m.credits> = {};
  for (const c of m.credits ?? []) (groups[c.what.split(':')[0]] ??= []).push(c);
  const wrap = h(
    'div',
    { class: 'drawer-wrap', onclick: (e: MouseEvent) => e.target === wrap && close() },
    h(
      'div',
      { class: 'drawer credits' },
      h('header', { class: 'drawer-head' }, h('h2', {}, t('creditsTitle')), h('button', { class: 'icon-btn', onclick: () => close(), 'aria-label': t('close') }, icon('close'))),
      h(
        'div',
        { class: 'drawer-body' },
        h('p', { class: 'credits-intro' }, t('creditsIntro')),
        h('section', { class: 'set-section' }, h('h3', {}, 'Engine'), h('p', { class: 'credit' }, h('b', {}, 'Stockfish 19 (lite NNUE, WASM)'), ' — The Stockfish developers, GPL-3.0. stockfish.js by Nathan Rugg.')),
        h('section', { class: 'set-section' }, h('h3', {}, 'Libraries'), h('p', { class: 'credit' }, 'chess.js (BSD-2-Clause), PixiJS & pixi-filters (MIT), Tauri (MIT/Apache-2.0), Fontsource fonts: Anton, Bebas Neue, Cinzel, Oswald, Inter Tight, JetBrains Mono (SIL OFL 1.1). Opening names: lichess-org/chess-openings (CC0). Champions positions: public game scores of World Championship games.')),
        h('section', { class: 'set-section' }, h('h3', {}, t('sPieces')), (m.pieces ?? []).map((p) => h('p', { class: 'credit' }, h('b', {}, p.name), ` — ${p.author ?? ''} · ${p.license ?? ''}`))),
        Object.entries(groups).map(([k, list]) =>
          h('section', { class: 'set-section' }, h('h3', {}, k), list.map((c) => h('p', { class: 'credit' }, h('b', {}, c.what), ` — ${c.author} · ${c.license}`, c.source ? h('small', {}, c.source) : null))),
        ),
      ),
    ),
  );
  const close = () => {
    audio.ui('ui-close');
    wrap.classList.add('out');
    setTimeout(() => wrap.remove(), 220);
  };
  document.getElementById('screens')!.appendChild(wrap);
}
