/**
 * The live connection to one Lichess game (Board API): streams the game's
 * state and sends this player's moves and offers. Reconnects by itself; every
 * (re)connection starts with the full game, so the board can always resync.
 */

import { api, stream, LichessError, type ChatLineJson, type GameFullJson, type GameStateJson, type OpponentGoneJson, type StreamHandle } from './lichess.ts';

export interface GameLinkHandlers {
  full(g: GameFullJson): void;
  state(s: GameStateJson): void;
  chat(c: ChatLineJson): void;
  gone(o: OpponentGoneJson): void;
  /** 'live' once the stream is open, 'lost' while it reconnects. */
  link(state: 'live' | 'lost'): void;
}

const FINISHED = new Set(['aborted', 'mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat', 'noStart', 'unknownFinish', 'variantEnd', 'insufficientMaterialClaim']);

export function isFinished(status: string): boolean {
  return FINISHED.has(status);
}

export class GameLink {
  private s: StreamHandle | null = null;
  private closed = false;
  private over = false;
  private retryMs = 1000;
  private timer = 0;

  constructor(
    readonly gameId: string,
    private h: GameLinkHandlers,
  ) {}

  open(): void {
    if (this.closed) return;
    const s = stream<GameFullJson | GameStateJson | ChatLineJson | OpponentGoneJson>(
      `/api/board/game/stream/${this.gameId}`,
      (m) => {
        if (this.s !== s) return;
        this.retryMs = 1000;
        switch (m.type) {
          case 'gameFull':
            if (isFinished(m.state.status)) this.over = true;
            this.h.full(m);
            break;
          case 'gameState':
            if (isFinished(m.status)) this.over = true;
            this.h.state(m);
            break;
          case 'chatLine':
            this.h.chat(m);
            break;
          case 'opponentGone':
            this.h.gone(m);
            break;
        }
      },
      { stallMs: 25_000, onOpen: () => this.s === s && this.h.link('live') },
    );
    this.s = s;
    s.done
      .then(() => this.retry(s))
      .catch((err: unknown) => {
        const e = err as LichessError;
        // Not this player's game (or it does not exist): nothing to reconnect to.
        if (e?.status === 404 || e?.status === 401 || e?.status === 403) {
          this.closed = true;
          return;
        }
        this.retry(s, e?.status === 429 ? 61_000 : undefined);
      });
  }

  private retry(s: StreamHandle, ms?: number): void {
    if (this.s !== s || this.closed || this.over) return;
    this.s = null;
    this.h.link('lost');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.open(), ms ?? this.retryMs);
    this.retryMs = Math.min(15_000, this.retryMs * 2);
  }

  /** Reconnects now: the stream starts again with the whole game (resync after a refused move). */
  refresh(): void {
    if (this.closed) return;
    window.clearTimeout(this.timer);
    const old = this.s;
    this.s = null;
    old?.close();
    this.over = false;
    this.open();
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.timer);
    this.s?.close();
    this.s = null;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  /** Sends a move (UCI). Retries a network failure once; resolves false when Lichess refused it. */
  async move(uci: string, offeringDraw = false): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await api.move(this.gameId, uci, offeringDraw);
        return true;
      } catch (err) {
        const e = err as LichessError;
        if (e instanceof LichessError && e.status >= 400 && e.status < 500 && e.status !== 429) {
          console.warn('[lichess] move refused', uci, e.message);
          return false;
        }
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    return false;
  }
}

/** Lichess sends castling as king-to-square in standard games; accept king-takes-rook too. */
export function normalizeUci(uci: string, kingSquares: { w: string | null; b: string | null }): string {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  if (from === 'e1' && kingSquares.w === 'e1') {
    if (to === 'h1') return 'e1g1';
    if (to === 'a1') return 'e1c1';
  }
  if (from === 'e8' && kingSquares.b === 'e8') {
    if (to === 'h8') return 'e8g8';
    if (to === 'a8') return 'e8c8';
  }
  return uci;
}

/** The moves of a game state as a list. */
export function movesOf(moves: string): string[] {
  return moves.trim() ? moves.trim().split(/\s+/) : [];
}
