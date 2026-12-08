/**
 * The signed-in Lichess session: the account, the event stream (incoming
 * challenges, games starting and finishing) and the list of games in
 * progress. One per app; the lobby, the challenge banner and the game read
 * from it and listen to its changes.
 */

import {
  api,
  currentAuth,
  loadAuth,
  onAuthChange,
  stream,
  LichessError,
  type Account,
  type ChallengeJson,
  type EventGame,
  type LichessAuth,
  type LichessEvent,
  type StreamHandle,
} from './lichess.ts';

export type Link = 'off' | 'connecting' | 'online' | 'retrying';

type Listener = () => void;
type GameListener = (g: EventGame) => void;

class LichessSession {
  account: Account | null = null;
  link: Link = 'off';
  /** Challenges sent to this player and still open. */
  incoming: ChallengeJson[] = [];
  /** Games in progress (from the event stream and /api/account/playing). */
  playing: EventGame[] = [];
  /** Last outgoing challenge Lichess reported as declined (id → reason key). */
  declined = new Map<string, { reason: string; key: string }>();

  private events: StreamHandle | null = null;
  /** When the event stream last opened (it first replays the games in progress). */
  private openedAt = 0;
  private retryTimer = 0;
  private retryMs = 2000;
  private started = false;
  private listeners = new Set<Listener>();
  private startListeners = new Set<GameListener>();
  private finishListeners = new Set<GameListener>();
  private incomingListeners = new Set<(c: ChallengeJson) => void>();
  private declineListeners = new Set<(c: ChallengeJson) => void>();
  /** Game ids (or 'seek') the player is waiting to start; their gameStart joins the game. */
  private expected = new Set<string>();

  get auth(): LichessAuth | null {
    return currentAuth();
  }

  get signedIn(): boolean {
    return !!currentAuth();
  }

  get me(): string {
    return currentAuth()?.id ?? '';
  }

  /** Loads the saved token and connects. Safe to call more than once. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await loadAuth();
    onAuthChange((a) => {
      if (a) this.connect();
      else this.disconnect();
      this.emit();
    });
    if (currentAuth()) this.connect();
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onGameStart(fn: GameListener): () => void {
    this.startListeners.add(fn);
    return () => this.startListeners.delete(fn);
  }

  onGameFinish(fn: GameListener): () => void {
    this.finishListeners.add(fn);
    return () => this.finishListeners.delete(fn);
  }

  onIncoming(fn: (c: ChallengeJson) => void): () => void {
    this.incomingListeners.add(fn);
    return () => this.incomingListeners.delete(fn);
  }

  onDeclined(fn: (c: ChallengeJson) => void): () => void {
    this.declineListeners.add(fn);
    return () => this.declineListeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** The event stream opened moments ago: a gameStart now is a game already in progress. */
  get justConnected(): boolean {
    return Date.now() - this.openedAt < 4000;
  }

  /** The next gameStart for this id ('seek' = any game from a seek) joins the game. */
  expect(id: string): void {
    this.expected.add(id);
  }

  unexpect(id: string): void {
    this.expected.delete(id);
  }

  /** Whether a starting game is one the player asked for here (and should open at once). */
  claim(g: EventGame): boolean {
    if (this.expected.delete(g.gameId)) return true;
    if (this.expected.has('seek') && (g.source === 'lobby' || g.source === 'pool')) {
      this.expected.delete('seek');
      return true;
    }
    return false;
  }

  connect(): void {
    if (!currentAuth()) return;
    this.disconnect(false);
    this.link = 'connecting';
    this.emit();
    void this.refreshAccount();
    void this.refreshPlaying();
    let opened = false;
    const h = stream<LichessEvent>('/api/stream/event', (ev) => this.onEvent(ev), {
      stallMs: 30_000,
      onOpen: () => {
        opened = true;
        if (this.events !== h) return;
        this.openedAt = Date.now();
        this.link = 'online';
        this.retryMs = 2000;
        this.emit();
        // Challenges that arrived while the link was down.
        void this.refreshChallenges();
      },
    });
    this.events = h;
    h.done
      .then(() => {
        if (this.events === h) this.scheduleRetry(opened ? 2000 : this.retryMs);
      })
      .catch((err: unknown) => {
        if (this.events !== h) return;
        const e = err as LichessError;
        if (e?.status === 401) return; // the token is gone: signed out
        this.scheduleRetry(e?.status === 429 ? 61_000 : opened ? 2000 : this.retryMs);
      });
  }

  private scheduleRetry(ms: number): void {
    this.events = null;
    if (!currentAuth()) return;
    this.link = 'retrying';
    this.emit();
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.connect(), ms);
    this.retryMs = Math.min(60_000, Math.round(this.retryMs * 1.8));
  }

  disconnect(clear = true): void {
    window.clearTimeout(this.retryTimer);
    this.events?.close();
    this.events = null;
    if (clear) {
      this.link = 'off';
      this.account = null;
      this.incoming = [];
      this.playing = [];
      this.expected.clear();
      this.emit();
    }
  }

  async refreshAccount(): Promise<void> {
    try {
      this.account = await api.account();
      this.emit();
    } catch {
      /* keep the old one */
    }
  }

  async refreshPlaying(): Promise<void> {
    try {
      const r = await api.playing();
      this.playing = (r.nowPlaying ?? []).filter((g) => !g.variant || g.variant.key === 'standard' || g.variant.key === 'fromPosition');
      this.emit();
    } catch {
      /* offline */
    }
  }

  async refreshChallenges(): Promise<void> {
    try {
      const r = await api.challenges();
      this.incoming = (r.in ?? []).filter((c) => c.status === 'created' || c.status === 'offline');
      this.emit();
    } catch {
      /* offline */
    }
  }

  private onEvent(ev: LichessEvent): void {
    if (this.link !== 'online') {
      this.link = 'online';
      this.retryMs = 2000;
    }
    switch (ev.type) {
      case 'challenge': {
        const c = ev.challenge;
        const toMe = c.destUser?.id === this.me && c.challenger?.id !== this.me;
        if (toMe && !this.incoming.some((x) => x.id === c.id)) {
          this.incoming = [c, ...this.incoming];
          for (const fn of this.incomingListeners) fn(c);
        }
        break;
      }
      case 'challengeCanceled':
        this.incoming = this.incoming.filter((x) => x.id !== ev.challenge.id);
        break;
      case 'challengeDeclined': {
        const c = ev.challenge;
        this.incoming = this.incoming.filter((x) => x.id !== c.id);
        if (c.challenger?.id === this.me) {
          this.declined.set(c.id, { reason: c.declineReason ?? '', key: c.declineReasonKey ?? 'generic' });
          for (const fn of this.declineListeners) fn(c);
        }
        break;
      }
      case 'gameStart': {
        const g = ev.game;
        this.incoming = this.incoming.filter((x) => x.id !== g.gameId);
        this.playing = [g, ...this.playing.filter((x) => x.gameId !== g.gameId)];
        for (const fn of this.startListeners) fn(g);
        break;
      }
      case 'gameFinish': {
        const g = ev.game;
        this.playing = this.playing.filter((x) => x.gameId !== g.gameId);
        for (const fn of this.finishListeners) fn(g);
        break;
      }
    }
    this.emit();
  }

  /** Drops a challenge from the incoming list (accepted or declined here). */
  forget(id: string): void {
    this.incoming = this.incoming.filter((x) => x.id !== id);
    this.emit();
  }
}

export const lichess = new LichessSession();
