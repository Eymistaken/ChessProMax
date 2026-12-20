/**
 * The Lichess page inside the menu's composer: sign in, challenge a friend
 * (with the people you follow one tap away), look for a random opponent,
 * answer invites, go back to games in progress, and Lichess TV.
 */

import { settings } from '../core/settings.ts';
import { audio } from '../audio/audio.ts';
import { h, icon } from './dom.ts';
import { toast } from './overlays.ts';
import { miniBoard } from './champions.ts';
import { lichess } from '../online/session.ts';
import {
  api,
  beginLogin,
  cancelLogin,
  loginWaiting,
  challengeClock,
  openChallenge,
  openSeek,
  personalTokenUrl,
  playable,
  signIn,
  signOut,
  LichessError,
  LICHESS,
  type ChallengeJson,
  type LoginReturn,
  type EventGame,
  type LightUser,
  type StreamHandle,
  type TvChannelJson,
} from '../online/lichess.ts';
import { declineText, lt } from '../online/strings.ts';
import { openExternal, copyText } from './external.ts';

export type LobbyTab = 'play' | 'invites' | 'games' | 'tv';

export interface LobbyHandlers {
  /** Open a Lichess game of this player on the board. */
  play(gameId: string): void;
  /** Watch a Lichess TV channel. */
  watch(channel: string): void;
  close(): void;
}

/** A clock offered for invites and seeks. */
interface ClockOpt {
  id: string;
  label: string;
  limit?: number;
  inc?: number;
  days?: number;
}

const clk = (m: number, i: number): ClockOpt => ({ id: `${m}+${i}`, label: `${m}+${i}`, limit: m * 60, inc: i });

const FRIEND_GROUPS: { key: string; label: () => string; opts: ClockOpt[] }[] = [
  { key: 'blitz', label: () => 'Blitz', opts: [clk(3, 0), clk(3, 2), clk(5, 0), clk(5, 3)] },
  { key: 'rapid', label: () => (settings.get().lang === 'en' ? 'Rapid' : 'Hızlı'), opts: [clk(10, 0), clk(10, 5), clk(15, 10)] },
  { key: 'classical', label: () => (settings.get().lang === 'en' ? 'Classical' : 'Klasik'), opts: [clk(30, 0), clk(30, 20)] },
  {
    key: 'slow',
    label: () => '∞',
    opts: [
      { id: 'unlimited', label: '∞' },
      { id: 'd1', label: '1', days: 1 },
      { id: 'd3', label: '3', days: 3 },
      { id: 'd7', label: '7', days: 7 },
    ],
  },
];

const SEEK_GROUPS: { key: string; label: () => string; opts: ClockOpt[] }[] = [FRIEND_GROUPS[1], FRIEND_GROUPS[2]];

function findClock(id: string, groups = FRIEND_GROUPS): ClockOpt | undefined {
  for (const g of groups) for (const o of g.opts) if (o.id === id) return o;
  return undefined;
}

function clockText(o: ClockOpt): string {
  if (o.days) return lt('days', { n: o.days });
  if (o.id === 'unlimited') return lt('untimed');
  return o.label;
}

/** TV channels of standard chess, in the order they are offered. */
/** Standard-chess channels (the computer channel can show a variant, so it is left out). */
const TV_CHANNELS = ['best', 'blitz', 'rapid', 'classical', 'bullet', 'ultraBullet', 'bot'];

/** "GM Name (2500)". */
function userText(u: LightUser | null | undefined): string {
  if (!u) return '?';
  const t = u.title ? `${u.title} ` : '';
  const r = u.rating ? ` (${u.rating}${u.provisional ? '?' : ''})` : '';
  return `${t}${u.name}${r}`;
}

type Pending =
  | { kind: 'challenge'; handle: StreamHandle; name: string; id: string | null; url: string | null; label: string }
  | { kind: 'seek'; handle: StreamHandle; label: string; started: number };

export class LichessLobby {
  private tab: LobbyTab = 'play';
  private open = false;
  private unsub: (() => void)[] = [];
  private pending: Pending | null = null;
  private panel: HTMLElement = h('div', { class: 'lx-panel' });
  private tabsEl: HTMLElement = h('div', { class: 'lx-tabs', role: 'tablist' });
  private statusEl: HTMLElement = h('div', { class: 'lx-status' });
  private following: { list: (LightUser & { playing?: boolean })[]; at: number } | null = null;
  private tvCache: { data: Record<string, TvChannelJson>; at: number } | null = null;
  private seekTimer = 0;
  private renderedSignedIn = false;
  /** The Lichess sign-in page opened in the browser (desktop), for opening again or copying. */
  private loginUrl: string | null = null;

  constructor(
    private host: HTMLElement,
    private hnd: LobbyHandlers,
  ) {}

  get isOpen(): boolean {
    return this.open;
  }

  show(tab?: LobbyTab): void {
    void lichess.start();
    if (tab) this.tab = tab;
    else if (!this.open) this.tab = lichess.signedIn && lichess.incoming.length ? 'invites' : this.tab;
    this.open = true;
    this.unsub.forEach((u) => u());
    this.unsub = [lichess.on(() => this.onSession())];
    this.host.replaceChildren(
      h(
        'div',
        { class: 'composer-inner lx' },
        h(
          'header',
          { class: 'composer-head lx-head' },
          h('h2', {}, h('span', { class: 'lx-logo', 'aria-hidden': 'true' }, '♞'), 'Lichess'),
          this.statusEl,
          h('button', { class: 'icon-btn', onclick: () => this.closeLobby(), 'aria-label': lt('later') }, icon('close')),
        ),
        h('div', { class: 'composer-body' }, this.tabsEl, this.panel),
      ),
    );
    this.renderTabs();
    this.renderStatus();
    this.renderPanel();
    if (lichess.signedIn) {
      void lichess.refreshPlaying();
      void lichess.refreshChallenges();
    }
    requestAnimationFrame(() => this.host.classList.add('open'));
  }

  /** Hides the page (an open invite or search keeps going until the player stops it). */
  hide(): void {
    this.open = false;
    this.unsub.forEach((u) => u());
    this.unsub = [];
    window.clearInterval(this.seekTimer);
  }

  private closeLobby(): void {
    audio.ui('ui-close');
    this.stopPending(true);
    this.hide();
    this.hnd.close();
  }

  /** A game opened (from here or elsewhere): stop searching, forget the invite. */
  gameOpened(): void {
    this.stopPending(false);
    this.hide();
  }

  private onSession(): void {
    if (!this.open) return;
    this.renderTabs();
    this.renderStatus();
    if (lichess.signedIn !== this.renderedSignedIn && this.tab !== 'tv') this.renderPanel();
    else if (this.tab === 'invites' || this.tab === 'games') this.renderPanel();
    else if (this.tab === 'play') this.refreshAccountBox();
  }

  private renderStatus(): void {
    const s = lichess.link;
    this.statusEl.className = `lx-status link-${lichess.signedIn ? s : 'off'}`;
    this.statusEl.replaceChildren(
      lichess.signedIn
        ? h('span', {}, h('i', { class: 'lx-dot' }), s === 'online' ? lichess.auth?.username ?? '' : s === 'retrying' ? lt('linkRetrying') : lt('linkConnecting'))
        : '',
    );
  }

  private renderTabs(): void {
    const tabs: { id: LobbyTab; label: string; badge?: number }[] = [
      { id: 'play', label: lt('tabPlay') },
      { id: 'invites', label: lt('tabInvites'), badge: lichess.signedIn ? lichess.incoming.length : 0 },
      { id: 'games', label: lt('tabGames'), badge: lichess.signedIn ? lichess.playing.filter((g) => g.isMyTurn).length : 0 },
      { id: 'tv', label: lt('tabTv') },
    ];
    this.tabsEl.replaceChildren(
      ...tabs.map((x) =>
        h(
          'button',
          {
            class: 'lx-tab' + (this.tab === x.id ? ' on' : ''),
            role: 'tab',
            'aria-selected': this.tab === x.id ? 'true' : 'false',
            'data-tab': x.id,
            onclick: () => {
              if (this.tab === x.id) return;
              audio.ui('ui-click');
              this.tab = x.id;
              this.renderTabs();
              this.renderPanel();
            },
          },
          x.label,
          x.badge ? h('b', { class: 'lx-badge' }, String(x.badge)) : null,
        ),
      ),
    );
  }

  private renderPanel(): void {
    window.clearInterval(this.seekTimer);
    const p = this.panel;
    p.scrollTop = 0;
    if (this.tab === 'tv') return void this.renderTv();
    this.renderedSignedIn = lichess.signedIn;
    if (!lichess.signedIn) return void p.replaceChildren(loginWaiting() ? this.browserView() : this.signInView());
    if (this.tab === 'play') return void p.replaceChildren(this.accountBox(), this.pending ? this.pendingView() : this.playView());
    if (this.tab === 'invites') return void p.replaceChildren(this.invitesView());
    if (this.tab === 'games') return void p.replaceChildren(this.gamesView());
  }

  // ------------------------------------------------------------------
  // Sign in
  // ------------------------------------------------------------------

  private signInView(): HTMLElement {
    const tokenIn = h('input', { type: 'password', placeholder: lt('tokenPlaceholder'), autocomplete: 'off', spellcheck: 'false', 'aria-label': lt('tokenLogin') }) as HTMLInputElement;
    const tokenBox = h(
      'div',
      { class: 'lx-token' },
      h('p', {}, lt('tokenHint')),
      h(
        'div',
        { class: 'lx-row' },
        h('button', { class: 'btn ghost', onclick: () => openExternal(personalTokenUrl()) }, lt('tokenLink')),
        h('button', { class: 'btn ghost', onclick: () => void copyText(personalTokenUrl()).then(() => toast(lt('linkCopied'))) }, icon('copy', 16), lt('copyLink')),
      ),
      h(
        'div',
        { class: 'lx-row lx-token-row' },
        tokenIn,
        h(
          'button',
          {
            class: 'btn',
            onclick: async () => {
              const v = tokenIn.value.trim();
              if (!v) return;
              try {
                await signIn(v);
                audio.ui('ui-confirm');
                toast(lt('signedIn', { name: lichess.auth?.username ?? '' }));
              } catch {
                toast(lt('tokenBad'));
              }
            },
          },
          lt('tokenGo'),
        ),
      ),
    );
    tokenBox.hidden = true;
    const emailSteps = h(
      'div', { class: 'lx-email-steps' },
      h('p', { class: 'lx-hint' }, lt('emailHelp')),
      h('button', { class: 'btn ghost', onclick: () => void openExternal(`${LICHESS}/auth/magic-link`) }, lt('emailOpen')),
      h('button', { class: 'btn primary', onclick: () => void this.startLogin(true) }, lt('emailContinue')),
    );
    emailSteps.hidden = true;
    const emailButton = h('button', {
      class: 'btn ghost lx-email', 'aria-expanded': 'false',
      onclick: () => {
        emailSteps.hidden = !emailSteps.hidden;
        emailButton.setAttribute('aria-expanded', String(!emailSteps.hidden));
        if (!emailSteps.hidden) {
          tokenBox.hidden = true;
          emailSteps.scrollIntoView({ block: 'nearest' });
        }
      },
    }, lt('emailLogin'));
    return h(
      'div',
      { class: 'lx-signin' },
      h('div', { class: 'lx-hero' }, h('div', { class: 'lx-hero-glyph', 'aria-hidden': 'true' }, '♞'), h('h3', {}, lt('signInTitle')), h('p', {}, lt('signInBody'))),
      h(
        'button',
        {
          class: 'btn primary big lx-signin-btn',
          onclick: () => {
            audio.ui('ui-confirm');
            void this.startLogin();
          },
        },
        lt('signIn'),
      ),
      h('p', { class: 'lx-hint' }, lt('signInHint')),
      emailButton, emailSteps,
      h('button', { class: 'linklike lx-token-toggle', onclick: () => (tokenBox.hidden = !tokenBox.hidden) }, lt('tokenLogin')),
      tokenBox,
      h('p', { class: 'lx-fair' }, lt('fairPlay')),
    );
  }

  private async startLogin(passwordless = false): Promise<void> {
    let r: LoginReturn;
    try {
      r = await beginLogin(async (url) => {
        this.loginUrl = url;
        if (this.open && this.tab !== 'tv') this.renderPanel();
        return openExternal(url);
      }, passwordless);
    } catch {
      r = { kind: 'error', message: lt('offline') };
    }
    this.loginUrl = null;
    if (r.kind === 'ok') {
      audio.ui('ui-confirm');
      toast(lt('signedIn', { name: r.auth.username }));
    } else if (r.kind === 'denied') toast(lt('signInDenied'));
    else if (r.kind === 'error') toast(r.message === 'timeout' ? lt('signInTimeout') : lt('signInFailed', { msg: r.message }), 3600);
    if (this.open && this.tab !== 'tv') this.renderPanel();
  }

  /** System browser: Lichess is open in the browser; waiting for the player to come back. */
  private browserView(): HTMLElement {
    const url = this.loginUrl;
    return h(
      'div',
      { class: 'lx-signin lx-browser' },
      h('div', { class: 'lx-hero' }, h('div', { class: 'lx-spinner', 'aria-hidden': 'true' }), h('h3', {}, lt('browserTitle')), h('p', {}, lt('browserBody'))),
      url
        ? h(
            'div',
            { class: 'lx-row' },
            h('button', { class: 'btn ghost', onclick: () => void openExternal(url) }, lt('browserAgain')),
            h('button', { class: 'btn ghost', onclick: () => void copyText(url).then((ok) => toast(ok ? lt('linkCopied') : url)) }, icon('copy', 16), lt('copyLink')),
          )
        : null,
      h(
        'button',
        {
          class: 'btn ghost lx-cancel',
          onclick: () => {
            audio.ui('ui-close');
            cancelLogin();
            this.renderPanel();
          },
        },
        lt('cancel'),
      ),
    );
  }

  private accountEl: HTMLElement | null = null;

  private accountBox(): HTMLElement {
    this.accountEl = h('section', { class: 'lx-account' });
    this.refreshAccountBox();
    return this.accountEl;
  }

  private refreshAccountBox(): void {
    const el = this.accountEl;
    if (!el) return;
    const acc = lichess.account;
    const name = acc?.username ?? lichess.auth?.username ?? '';
    const perf = (k: 'blitz' | 'rapid' | 'classical', label: string) => {
      const p = acc?.perfs?.[k];
      return h('span', { class: 'lx-perf' }, h('small', {}, label), h('b', {}, p ? `${p.rating}${p.prov ? '?' : ''}` : '—'));
    };
    const en = settings.get().lang === 'en';
    el.replaceChildren(
      h('div', { class: 'lx-acc-name' }, h('small', {}, lt('signedInAs')), h('b', {}, acc?.title ? h('em', {}, acc.title + ' ') : null, name)),
      h('div', { class: 'lx-perfs' }, perf('blitz', 'Blitz'), perf('rapid', en ? 'Rapid' : 'Hızlı'), perf('classical', en ? 'Classical' : 'Klasik')),
      h(
        'button',
        {
          class: 'linklike lx-signout',
          onclick: () => {
            this.stopPending(true);
            void signOut();
          },
        },
        lt('signOut'),
      ),
    );
  }

  // ------------------------------------------------------------------
  // Play: challenge a friend, or look for a random opponent
  // ------------------------------------------------------------------

  private playView(): HTMLElement {
    const s = settings.get();
    let tcId = findClock(s.lichessTc) ? s.lichessTc : '5+3';
    let color = s.lichessColor;
    let rated = s.lichessRated;
    let seekTc = findClock(s.lichessSeekTc, SEEK_GROUPS) ? s.lichessSeekTc : '10+0';
    let seekRated = s.lichessSeekRated;

    // Friend: username with suggestions, people you follow, clock, color, rated.
    const userIn = h('input', {
      type: 'text',
      class: 'lx-user-in',
      maxlength: '30',
      placeholder: lt('username'),
      value: s.lichessFriend,
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      enterkeyhint: 'send',
      'aria-label': lt('username'),
    }) as HTMLInputElement;
    const suggest = h('div', { class: 'lx-suggest', role: 'listbox' });
    let acCtrl: AbortController | null = null;
    let acTimer = 0;
    const pickUser = (name: string) => {
      userIn.value = name;
      suggest.replaceChildren();
      suggest.classList.remove('on');
      audio.ui('ui-click');
    };
    userIn.addEventListener('input', () => {
      window.clearTimeout(acTimer);
      const term = userIn.value.trim();
      if (term.length < 3) {
        suggest.classList.remove('on');
        return;
      }
      acTimer = window.setTimeout(async () => {
        acCtrl?.abort();
        acCtrl = new AbortController();
        try {
          const r = await api.autocomplete(term, acCtrl.signal);
          const list = (r?.result ?? []).slice(0, 6);
          suggest.replaceChildren(
            ...list.map((u) =>
              h('button', { class: 'lx-sug', role: 'option', onclick: () => pickUser(u.name) }, h('i', { class: 'lx-dot' + (u.online ? ' on' : '') }), u.title ? h('em', {}, u.title + ' ') : null, u.name),
            ),
          );
          suggest.classList.toggle('on', list.length > 0 && userIn.value.trim() === term);
        } catch {
          /* aborted or offline */
        }
      }, 220);
    });
    userIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') send();
      if (e.key === 'Escape') suggest.classList.remove('on');
    });
    userIn.addEventListener('blur', () => window.setTimeout(() => suggest.classList.remove('on'), 200));

    const followEl = h('div', { class: 'lx-follow' });
    void this.loadFollowing().then((list) => {
      if (!list.length) return;
      followEl.replaceChildren(
        h('div', { class: 'lx-sub' }, lt('following')),
        h(
          'div',
          { class: 'lx-chips' },
          list.slice(0, 14).map((u) =>
            h(
              'button',
              { class: 'lx-chip' + (u.online ? ' online' : ''), onclick: () => pickUser(u.name), title: u.playing ? lt('playingNow') : u.online ? lt('onlineNow') : '' },
              h('i', { class: 'lx-dot' + (u.online ? ' on' : '') + (u.playing ? ' busy' : '') }),
              u.title ? h('em', {}, u.title + ' ') : null,
              u.name,
            ),
          ),
        ),
      );
    });

    const chipRows = (groups: typeof FRIEND_GROUPS, get: () => string, set: (id: string) => void) => {
      const chips: HTMLButtonElement[] = [];
      const paint = () => chips.forEach((c) => c.classList.toggle('on', c.dataset.id === get()));
      const el = h(
        'div',
        { class: 'tc-groups lx-tc' },
        groups.map((g) =>
          h(
            'div',
            { class: 'tc-group' },
            h('span', { class: 'tc-group-label' }, g.key === 'slow' ? `∞ · ${lt('correspondence')}` : g.label()),
            h(
              'div',
              { class: 'tc-row' },
              g.opts.map((o) => {
                const b = h(
                  'button',
                  {
                    class: 'tc-chip',
                    'data-id': o.id,
                    title: clockText(o),
                    onclick: () => {
                      audio.ui('ui-click');
                      set(o.id);
                      paint();
                    },
                  },
                  h('b', {}, o.label),
                  o.days ? h('small', {}, lt('daysShort', { n: o.days }).replace(String(o.days), '').trim() || '') : null,
                ) as HTMLButtonElement;
                chips.push(b);
                return b;
              }),
            ),
          ),
        ),
      );
      paint();
      return el;
    };

    const seg = <T extends string | boolean>(opts: [T, string][], get: () => T, set: (v: T) => void) => {
      const btns = opts.map(([v, label]) => {
        const b = h('button', { class: 'seg-btn', onclick: () => { audio.ui('ui-click'); set(v); paint(); } }, label);
        (b as any)._v = v;
        return b;
      });
      const paint = () => btns.forEach((b) => b.classList.toggle('on', (b as any)._v === get()));
      paint();
      return h('div', { class: 'seg' }, btns);
    };

    const send = () => {
      const name = userIn.value.trim();
      if (!name) {
        toast(lt('needUser'));
        userIn.focus();
        return;
      }
      if (name.toLowerCase() === lichess.me) {
        userIn.select();
        return;
      }
      settings.update({ lichessFriend: name, lichessTc: tcId, lichessColor: color, lichessRated: rated });
      const o = findClock(tcId) ?? clk(5, 3);
      this.challenge({ username: name, clock: o, color, rated });
    };

    const seek = () => {
      settings.update({ lichessSeekTc: seekTc, lichessSeekRated: seekRated });
      const o = findClock(seekTc, SEEK_GROUPS) ?? clk(10, 0);
      this.startSeek(o, seekRated);
    };

    return h(
      'div',
      { class: 'lx-play' },
      h(
        'section',
        { class: 'lx-card lx-friend' },
        h('header', {}, h('h3', {}, lt('friendTitle')), h('p', {}, lt('friendDesc'))),
        h('div', { class: 'lx-user' }, userIn, suggest),
        followEl,
        h('div', { class: 'lx-sub' }, lt('timeControl')),
        chipRows(FRIEND_GROUPS, () => tcId, (v) => (tcId = v)),
        h(
          'div',
          { class: 'lx-opts' },
          h('div', {}, h('div', { class: 'lx-sub' }, lt('color')), seg<'white' | 'random' | 'black'>([['white', lt('white')], ['random', lt('random')], ['black', lt('black')]], () => color, (v) => (color = v))),
          h('div', {}, h('div', { class: 'lx-sub' }, lt('mode')), seg<boolean>([[false, lt('casual')], [true, lt('rated')]], () => rated, (v) => (rated = v))),
        ),
        h('button', { class: 'btn primary big lx-send', 'data-action': 'invite', onclick: send }, lt('sendInvite'), icon('play', 18)),
      ),
      h(
        'section',
        { class: 'lx-card lx-seek' },
        h('header', {}, h('h3', {}, lt('seekTitle')), h('p', {}, lt('seekDesc'))),
        chipRows(SEEK_GROUPS, () => seekTc, (v) => (seekTc = v)),
        h('div', { class: 'lx-opts' }, h('div', {}, h('div', { class: 'lx-sub' }, lt('mode')), seg<boolean>([[false, lt('casual')], [true, lt('rated')]], () => seekRated, (v) => (seekRated = v)))),
        h('button', { class: 'btn big lx-find', 'data-action': 'seek', onclick: seek }, lt('findOpponent')),
      ),
      h('p', { class: 'lx-fair' }, lt('fairPlay')),
    );
  }

  private async loadFollowing(): Promise<(LightUser & { playing?: boolean })[]> {
    if (this.following && Date.now() - this.following.at < 120_000) return this.following.list;
    try {
      const users = await api.following();
      const ids = users.map((u) => u.id).slice(0, 100);
      const status = ids.length ? await api.usersStatus(ids).catch(() => []) : [];
      const st = new Map(status.map((x) => [x.id, x]));
      const list = users
        .map((u) => ({ id: u.id, name: u.username, title: u.title, online: !!st.get(u.id)?.online, playing: !!st.get(u.id)?.playing }))
        .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
      this.following = { list, at: Date.now() };
      return list;
    } catch {
      return [];
    }
  }

  /** Sends an invite and waits for the answer (also used for rematches). */
  challenge(o: { username: string; clock: ClockOpt | { limit?: number; inc?: number; days?: number; label: string }; color: 'random' | 'white' | 'black'; rated: boolean; fen?: string }): void {
    this.stopPending(true);
    const label = `${'id' in o.clock ? clockText(o.clock as ClockOpt) : o.clock.label} · ${o.rated ? lt('ratedShort') : lt('casualShort')}`;
    const pend: Pending = { kind: 'challenge', handle: null as unknown as StreamHandle, name: o.username, id: null, url: null, label };
    const handle = openChallenge(
      { username: o.username, rated: o.rated, limit: o.clock.limit, increment: o.clock.inc, days: o.clock.days, color: o.color, fen: o.fen },
      (c) => {
        pend.id = c.id;
        pend.url = c.url ?? `${LICHESS}/${c.id}`;
        lichess.expect(c.id);
        if (this.pending === pend) this.renderPanel();
      },
      (how) => {
        if (this.pending !== pend) return;
        if (how === 'accepted') {
          // The game opens from the event stream; this is the backup.
          const id = pend.id;
          window.setTimeout(() => {
            if (id && this.pending === pend) {
              this.pending = null;
              this.hnd.play(id);
            }
          }, 1500);
          return;
        }
        this.pending = null;
        if (this.open && this.tab === 'play') this.renderPanel();
        if (how !== 'declined') return void toast(lt('inviteCanceled'), 3200);
        // The reason comes on the event stream, which can land a moment after this one.
        const say = () => {
          const d = pend.id ? lichess.declined.get(pend.id) : undefined;
          const why = d && d.key.toLowerCase() !== 'generic' ? ` ${declineText(d.key)}` : '';
          toast(`${lt('inviteDeclined', { name: pend.name })}${why}`, 3600);
        };
        if (pend.id && !lichess.declined.has(pend.id)) window.setTimeout(say, 900);
        else say();
      },
    );
    pend.handle = handle;
    this.pending = pend;
    handle.done.catch((err: unknown) => {
      if (this.pending !== pend) return;
      this.pending = null;
      const e = err as LichessError;
      const msg = e?.status === 404 ? lt('noSuchUser', { name: o.username }) : lt('inviteFailed', { msg: e?.message ?? String(err) });
      toast(msg, 3600);
      if (this.open && this.tab === 'play') this.renderPanel();
    });
    this.tab = 'play';
    if (this.open) {
      this.renderTabs();
      this.renderPanel();
    }
  }

  private startSeek(o: ClockOpt, rated: boolean): void {
    this.stopPending(true);
    lichess.expect('seek');
    const handle = openSeek({ rated, time: (o.limit ?? 600) / 60, increment: o.inc ?? 0 });
    const pend: Pending = { kind: 'seek', handle, label: `${o.label} · ${rated ? lt('ratedShort') : lt('casualShort')}`, started: Date.now() };
    this.pending = pend;
    handle.done
      .then(() => {
        // Lichess closes the seek when it pairs you (the game opens from the event stream).
        if (this.pending === pend) {
          this.pending = null;
          if (this.open && this.tab === 'play') this.renderPanel();
        }
      })
      .catch((err: unknown) => {
        if (this.pending !== pend) return;
        this.pending = null;
        lichess.unexpect('seek');
        toast(lt('seekFailed', { msg: (err as Error)?.message ?? String(err) }), 3600);
        if (this.open && this.tab === 'play') this.renderPanel();
      });
    this.renderPanel();
  }

  private stopPending(cancelRemote: boolean): void {
    const p = this.pending;
    this.pending = null;
    window.clearInterval(this.seekTimer);
    if (!p) return;
    p.handle?.close();
    if (p.kind === 'challenge' && p.id && cancelRemote) {
      lichess.unexpect(p.id);
      void api.cancelChallenge(p.id).catch(() => {});
    }
    if (p.kind === 'seek') lichess.unexpect('seek');
  }

  private pendingView(): HTMLElement {
    const p = this.pending!;
    if (p.kind === 'seek') {
      const timeEl = h('b', { class: 'lx-elapsed' }, '0:00');
      const tickTime = () => {
        const s = Math.floor((Date.now() - p.started) / 1000);
        timeEl.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };
      tickTime();
      this.seekTimer = window.setInterval(tickTime, 1000);
      return h(
        'section',
        { class: 'lx-card lx-wait' },
        h('div', { class: 'lx-spinner', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('h3', {}, lt('searching')),
        h('p', {}, lt('searchingHint', { tc: p.label.split(' · ')[0], mode: p.label.split(' · ')[1] ?? '' })),
        timeEl,
        h('button', { class: 'btn ghost', 'data-action': 'stop-seek', onclick: () => { audio.ui('ui-close'); this.stopPending(true); this.renderPanel(); } }, lt('stopSearch')),
      );
    }
    return h(
      'section',
      { class: 'lx-card lx-wait' },
      h('div', { class: 'lx-spinner', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      h('div', { class: 'lx-kicker' }, lt('inviteSent')),
      h('h3', {}, lt('waitingFor', { name: p.name })),
      h('p', { class: 'lx-wait-meta' }, p.label),
      h('p', {}, lt('waitingHint')),
      p.url
        ? h(
            'div',
            { class: 'lx-row lx-share' },
            h('code', {}, p.url.replace(/^https?:\/\//, '')),
            h('button', { class: 'btn ghost', onclick: () => void copyText(p.url!).then(() => toast(lt('linkCopied'))) }, icon('copy', 16), lt('copyLink')),
          )
        : null,
      h('button', { class: 'btn ghost', 'data-action': 'cancel-invite', onclick: () => { audio.ui('ui-close'); this.stopPending(true); this.renderPanel(); } }, lt('cancelInvite')),
    );
  }

  // ------------------------------------------------------------------
  // Invites
  // ------------------------------------------------------------------

  private invitesView(): HTMLElement {
    const list = lichess.incoming;
    if (!list.length) return h('div', { class: 'lx-empty' }, h('div', { class: 'lx-empty-glyph', 'aria-hidden': 'true' }, '✉'), h('p', {}, lt('noInvites')), h('small', {}, lt('invitesHint')));
    return h('div', { class: 'lx-list' }, list.map((c) => challengeCard(c, () => this.hnd.play(c.id))));
  }

  // ------------------------------------------------------------------
  // Games in progress
  // ------------------------------------------------------------------

  private gamesView(): HTMLElement {
    const list = lichess.playing;
    if (!list.length) return h('div', { class: 'lx-empty' }, h('div', { class: 'lx-empty-glyph', 'aria-hidden': 'true' }, '♟'), h('p', {}, lt('noGames')));
    return h(
      'div',
      { class: 'lx-list' },
      list.map((g) => gameCard(g, () => this.hnd.play(g.gameId))),
    );
  }

  // ------------------------------------------------------------------
  // TV
  // ------------------------------------------------------------------

  private async renderTv(): Promise<void> {
    const p = this.panel;
    const head = h('header', { class: 'lx-tv-head' }, h('h3', {}, lt('tvTitle')), h('p', {}, lt('tvDesc')));
    const viewBtns = ([false, true] as const).map((plain) =>
      h(
        'button',
        {
          class: 'seg-btn',
          'data-view': plain ? 'plain' : 'cinematic',
          onclick: () => {
            audio.ui('ui-click');
            settings.update({ lichessTvPlain: plain });
            paintView();
          },
        },
        plain ? lt('tvViewPlain') : lt('tvViewCinematic'),
      ),
    );
    const paintView = () => viewBtns.forEach((b) => b.classList.toggle('on', (b.dataset.view === 'plain') === settings.get().lichessTvPlain));
    paintView();
    const view = h('div', { class: 'lx-tv-view' }, h('div', { class: 'lx-sub' }, lt('tvView')), h('div', { class: 'seg' }, viewBtns));
    const grid = h('div', { class: 'lx-tv' });
    p.replaceChildren(head, view, grid);
    const paint = (data: Record<string, TvChannelJson> | null) => {
      if (!data) {
        grid.replaceChildren(h('p', { class: 'lx-empty' }, lt('tvFailed')));
        return;
      }
      const keys = TV_CHANNELS.filter((k) => k === 'best' || data[k]);
      grid.replaceChildren(
        ...keys.map((k, i) => {
          const c = data[k];
          return h(
            'button',
            { class: 'lx-tv-card', 'data-channel': k, style: `--i:${i}`, onclick: () => { audio.ui('ui-confirm'); this.hnd.watch(k); } },
            h('span', { class: 'lx-tv-live' }, h('i'), 'LIVE'),
            h('b', { class: 'lx-tv-name' }, lt(`ch_${k}` as Parameters<typeof lt>[0])),
            c ? h('span', { class: 'lx-tv-player' }, c.user.title ? h('em', {}, c.user.title + ' ') : null, c.user.name, c.rating ? h('small', {}, ` ${c.rating}`) : null) : h('span', { class: 'lx-tv-player' }, '—'),
            h('span', { class: 'lx-tv-go' }, icon('play', 16), lt('watch')),
          );
        }),
      );
    };
    if (this.tvCache && Date.now() - this.tvCache.at < 20_000) {
      paint(this.tvCache.data);
      return;
    }
    grid.replaceChildren(h('p', { class: 'lx-loading' }, lt('tvLoading')));
    try {
      const data = await api.tvChannels();
      this.tvCache = { data, at: Date.now() };
      if (this.tab === 'tv' && this.open) paint(data);
    } catch {
      if (this.tab === 'tv' && this.open) paint(null);
    }
  }
}

/** One incoming invite with its answers (lobby list and banner). */
export function challengeCard(c: ChallengeJson, opened?: () => void, compact = false): HTMLElement {
  const ok = playable(c);
  const theirColor = c.color === 'random' ? null : c.color;
  const mine = theirColor === 'white' ? lt('black') : theirColor === 'black' ? lt('white') : lt('random');
  const clock = challengeClock(c, (n) => lt('days', { n }), lt('untimed'));
  const busy = (on: boolean) => card.classList.toggle('busy', on);
  const accept = async () => {
    audio.ui('ui-confirm');
    busy(true);
    lichess.expect(c.id);
    try {
      await api.acceptChallenge(c.id);
      lichess.forget(c.id);
      // The game opens from the event stream; this is the backup.
      window.setTimeout(() => opened?.(), 1800);
    } catch (err) {
      busy(false);
      lichess.unexpect(c.id);
      toast(lt('acceptFailed', { msg: (err as Error)?.message ?? String(err) }), 3200);
      void lichess.refreshChallenges();
    }
  };
  const decline = async (reason?: string) => {
    audio.ui('ui-close');
    busy(true);
    try {
      await api.declineChallenge(c.id, reason);
    } catch {
      /* already gone */
    }
    lichess.forget(c.id);
  };
  const note = !ok.ok ? (ok.reason === 'variant' ? lt('unplayableVariant', { variant: c.variant.name }) : lt('unplayableFast')) : null;
  const card = h(
    'article',
    { class: 'lx-invite' + (compact ? ' compact' : '') + (ok.ok ? '' : ' unplayable'), 'data-id': c.id },
    h(
      'div',
      { class: 'lx-inv-main' },
      h('b', { class: 'lx-inv-name' }, userText(c.challenger)),
      h('span', { class: 'lx-inv-what' }, c.rematchOf ? lt('rematchOffer') : lt('wantsToPlay')),
      h(
        'span',
        { class: 'lx-inv-meta' },
        h('span', {}, clock),
        h('span', {}, c.rated ? lt('ratedShort') : lt('casualShort')),
        h('span', {}, `${lt('color')}: ${mine}`),
        c.variant.key === 'fromPosition' ? h('span', {}, 'FEN') : null,
      ),
      note ? h('small', { class: 'lx-inv-note' }, note) : null,
    ),
    h(
      'div',
      { class: 'lx-inv-actions' },
      ok.ok ? h('button', { class: 'btn primary', 'data-action': 'accept', onclick: () => void accept() }, lt('accept')) : null,
      h('button', { class: 'btn ghost', 'data-action': 'decline', onclick: () => void decline(ok.ok ? undefined : ok.reason === 'variant' ? 'standard' : 'tooFast') }, lt('decline')),
    ),
  );
  return card;
}

/** A game in progress, with the position and whose turn it is. */
function gameCard(g: EventGame, resume: () => void): HTMLElement {
  const color = g.color === 'black' ? 'b' : 'w';
  const opp = g.opponent;
  const oppName = opp ? (opp.ai ? `Stockfish ${opp.ai}` : `${opp.username}${opp.rating ? ` (${opp.rating})` : ''}`) : '?';
  const left = g.secondsLeft ? `${Math.floor(g.secondsLeft / 60)}:${String(g.secondsLeft % 60).padStart(2, '0')}` : '';
  return h(
    'button',
    { class: 'lx-game' + (g.isMyTurn ? ' my-turn' : ''), 'data-id': g.gameId, onclick: () => { audio.ui('ui-confirm'); resume(); } },
    g.fen ? miniBoard(g.fen, color, 'lx-game-board') : h('span', { class: 'lx-game-board' }),
    h(
      'span',
      { class: 'lx-game-text' },
      h('b', {}, `${lt('vs')} ${oppName}`),
      h('small', {}, [g.speed, g.rated ? lt('ratedShort') : lt('casualShort'), left].filter(Boolean).join(' · ')),
      h('span', { class: 'lx-turn' }, g.isMyTurn ? lt('yourTurn') : lt('theirTurn')),
    ),
    h('span', { class: 'lx-game-go' }, lt('resume'), icon('next', 16)),
  );
}
