/**
 * Lichess API client: OAuth login (PKCE, no app registration), JSON requests
 * and NDJSON streams. Everything the game uses goes through here: the Board
 * API (playing with a normal account), challenges, seeks, the player's
 * friends, and Lichess TV.
 *
 * The token lives in the app's own storage (a file in the app data folder on
 * desktop and Android, the browser's storage on the website) and is only ever
 * sent to lichess.org.
 */

import { invokeApp, loadJSON, saveJSON } from '../core/storage.ts';
import { platform } from '../core/platform.ts';
import { base64Url, randomToken, sha256 } from './sha256.ts';

/** Where the API lives. Development builds can point it at a local stand-in (tests). */
export const LICHESS = ((): string => {
  if (import.meta.env.DEV) {
    try {
      const o = localStorage.getItem('chesspromax:lichess-host');
      if (o) return o.replace(/\/+$/, '');
    } catch {
      /* no storage */
    }
  }
  return 'https://lichess.org';
})();

export const CLIENT_ID = 'chesspromax';
export const SCOPES = ['board:play', 'challenge:read', 'challenge:write', 'follow:read'];

const AUTH_KEY = 'lichess-auth';
const PKCE_KEY = 'chesspromax:lichess-pkce';

export interface LichessAuth {
  token: string;
  /** Lowercase user id. */
  id: string;
  username: string;
  /** ms since epoch, or null when the token does not expire. */
  expiresAt: number | null;
}

export class LichessError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = 'LichessError';
  }
}

// ------------------------------------------------------------------
// Types (the parts of Lichess's JSON the game reads)
// ------------------------------------------------------------------

export type Speed = 'ultraBullet' | 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence';

export interface PerfStat {
  rating: number;
  games?: number;
  prov?: boolean;
}

export interface Account {
  id: string;
  username: string;
  title?: string;
  patron?: boolean;
  perfs?: Partial<Record<Speed, PerfStat>>;
}

export interface LightUser {
  id: string;
  name: string;
  title?: string;
  rating?: number;
  provisional?: boolean;
  online?: boolean;
}

export interface ChallengeJson {
  id: string;
  url: string;
  status: 'created' | 'offline' | 'canceled' | 'declined' | 'accepted';
  challenger: LightUser | null;
  destUser: LightUser | null;
  variant: { key: string; name: string };
  rated: boolean;
  speed: Speed;
  timeControl: { type: 'clock'; limit: number; increment: number; show?: string } | { type: 'correspondence'; daysPerTurn: number } | { type: 'unlimited' };
  color: 'white' | 'black' | 'random';
  finalColor?: 'white' | 'black';
  perf?: { icon?: string; name: string };
  direction?: 'in' | 'out';
  initialFen?: string;
  rematchOf?: string;
  declineReason?: string;
  declineReasonKey?: string;
}

export interface EventGame {
  gameId: string;
  fullId?: string;
  color: 'white' | 'black';
  fen?: string;
  hasMoved?: boolean;
  isMyTurn?: boolean;
  lastMove?: string;
  opponent?: { id: string | null; username: string; rating?: number; ai?: number };
  perf?: string;
  rated?: boolean;
  secondsLeft?: number;
  source?: string;
  speed?: Speed;
  variant?: { key: string; name: string };
  status?: { id: number; name: string } | string;
  winner?: 'white' | 'black';
  compat?: { bot: boolean; board: boolean };
}

export type LichessEvent =
  | { type: 'gameStart'; game: EventGame }
  | { type: 'gameFinish'; game: EventGame }
  | { type: 'challenge'; challenge: ChallengeJson; compat?: { bot: boolean; board: boolean } }
  | { type: 'challengeCanceled'; challenge: ChallengeJson }
  | { type: 'challengeDeclined'; challenge: ChallengeJson };

export type GameStatus =
  | 'created'
  | 'started'
  | 'aborted'
  | 'mate'
  | 'resign'
  | 'stalemate'
  | 'timeout'
  | 'draw'
  | 'outoftime'
  | 'cheat'
  | 'noStart'
  | 'unknownFinish'
  | 'insufficientMaterialClaim'
  | 'variantEnd';

export interface GameStateJson {
  type: 'gameState';
  /** Space-separated UCI moves from the initial position. */
  moves: string;
  /** Remaining time in ms. */
  wtime: number;
  btime: number;
  winc: number;
  binc: number;
  status: GameStatus;
  winner?: 'white' | 'black';
  wdraw?: boolean;
  bdraw?: boolean;
  wtakeback?: boolean;
  btakeback?: boolean;
}

export interface GamePlayerJson {
  id?: string;
  name?: string;
  title?: string | null;
  rating?: number;
  provisional?: boolean;
  aiLevel?: number;
}

export interface GameFullJson {
  type: 'gameFull';
  id: string;
  rated: boolean;
  variant: { key: string; name: string; short?: string };
  /** Milliseconds. Null for correspondence and unlimited games. */
  clock: { initial: number; increment: number } | null;
  speed: Speed;
  perf?: { name: string };
  createdAt?: number;
  white: GamePlayerJson;
  black: GamePlayerJson;
  initialFen: string;
  state: GameStateJson;
  daysPerTurn?: number;
}

export interface ChatLineJson {
  type: 'chatLine';
  room: 'player' | 'spectator';
  username: string;
  text: string;
}

export interface OpponentGoneJson {
  type: 'opponentGone';
  gone: boolean;
  claimWinInSeconds?: number;
}

export type GameStreamMessage = GameFullJson | GameStateJson | ChatLineJson | OpponentGoneJson;

export interface TvPlayer {
  color: 'white' | 'black';
  user?: { name: string; title?: string; id: string };
  ai?: number;
  rating?: number;
  seconds?: number;
}

export type TvMessage =
  | { t: 'featured'; d: { id: string; orientation: 'white' | 'black'; players: TvPlayer[]; fen: string } }
  | { t: 'fen'; d: { fen: string; lm?: string; wc?: number; bc?: number } };

export interface ExportedGame {
  id: string;
  rated?: boolean;
  variant?: string;
  speed?: Speed;
  status?: GameStatus | string;
  winner?: 'white' | 'black';
  /** SAN moves separated by spaces. */
  moves?: string;
  initialFen?: string;
  /** Seconds. */
  clock?: { initial: number; increment: number; totalTime?: number };
  /** Hundredths of a second left after every move (on request). */
  clocks?: number[];
  /** When the last move was played (ms since 1970). */
  lastMoveAt?: number;
  players?: { white?: { user?: LightUser; rating?: number; aiLevel?: number }; black?: { user?: LightUser; rating?: number; aiLevel?: number } };
}

export interface TvChannelJson {
  user: { id: string; name: string; title?: string };
  rating?: number;
  gameId: string;
  color?: 'white' | 'black';
}

// ------------------------------------------------------------------
// Auth state
// ------------------------------------------------------------------

let auth: LichessAuth | null = null;
let authLoaded = false;
const authListeners = new Set<(a: LichessAuth | null) => void>();

export async function loadAuth(): Promise<LichessAuth | null> {
  if (authLoaded) return auth;
  authLoaded = true;
  const saved = await loadJSON<LichessAuth>(AUTH_KEY);
  if (saved && typeof saved.token === 'string' && saved.token && (!saved.expiresAt || saved.expiresAt > Date.now() + 60_000)) auth = saved;
  return auth;
}

export function currentAuth(): LichessAuth | null {
  return auth;
}

export function onAuthChange(fn: (a: LichessAuth | null) => void): () => void {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

function setAuth(a: LichessAuth | null): void {
  auth = a;
  authLoaded = true;
  void saveJSON(AUTH_KEY, a);
  for (const fn of authListeners) fn(a);
}

/** The URL Lichess sends the browser back to: this page, without query or hash. */
export function redirectUri(): string {
  // `location.origin` is "null" for custom schemes (tauri://localhost): build it by hand.
  const path = location.pathname || '/';
  return `${location.protocol}//${location.host}${path}`;
}

export type LoginReturn = { kind: 'none' } | { kind: 'ok'; auth: LichessAuth } | { kind: 'denied' } | { kind: 'error'; message: string };

interface Pkce {
  verifier: string;
  state: string;
  challenge: string;
}

async function makePkce(): Promise<Pkce> {
  const verifier = randomToken(64);
  const state = randomToken(24);
  return { verifier, state, challenge: base64Url(await sha256(verifier)) };
}

function authorizeUrl(p: Pkce, redirect: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirect,
    code_challenge_method: 'S256',
    code_challenge: p.challenge,
    scope: SCOPES.join(' '),
    state: p.state,
  });
  return `${LICHESS}/oauth?${q.toString()}`;
}

async function exchangeCode(code: string, verifier: string, redirect: string): Promise<LoginReturn> {
  try {
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: CLIENT_ID });
    const res = await fetch(`${LICHESS}/api/token`, { method: 'POST', body, headers: { Accept: 'application/json' } });
    const json = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string; error_description?: string } | null;
    if (!res.ok || !json?.access_token) return { kind: 'error', message: json?.error_description || json?.error || `HTTP ${res.status}` };
    const a = await signIn(json.access_token, json.expires_in ? Date.now() + json.expires_in * 1000 : null);
    return { kind: 'ok', auth: a };
  } catch (err) {
    return { kind: 'error', message: String((err as Error)?.message ?? err) };
  }
}

/** Reads Lichess's answer (`code` and `state`, or `error`) and finishes the login. */
async function finishLogin(params: URLSearchParams, p: { verifier: string; state: string }, redirect: string): Promise<LoginReturn> {
  const code = params.get('code');
  if (params.get('state') !== p.state) return { kind: 'error', message: 'state mismatch' };
  if (params.get('error') || !code) return { kind: 'denied' };
  return exchangeCode(code, p.verifier, redirect);
}

let browserLogin: AbortController | null = null;

/** True while the app waits for the player to finish in the browser. */
export function loginWaiting(): boolean {
  return !!browserLogin;
}

/** Stops waiting for the system browser. */
export function cancelLogin(): void {
  browserLogin?.abort();
  browserLogin = null;
  void invokeApp('oauth_cancel').catch(() => {});
}

/**
 * Starts the login.
 *  - Desktop app and passwordless Android login: Lichess opens in the player's browser (where they are
 *    probably signed in already); the app listens on 127.0.0.1 for the
 *    browser's return and resolves when the login is done.
 *  - Website and regular Android login: the page itself goes to Lichess and comes back
 *    with a one-time code (`completeLogin` at startup); the promise never
 *    resolves.
 */
export async function beginLogin(openBrowser: (url: string) => Promise<boolean>, passwordless = false): Promise<LoginReturn> {
  const p = await makePkce();
  if (platform === 'desktop' || (platform === 'android' && passwordless)) {
    if (browserLogin) return { kind: 'none' };
    const ctl = new AbortController();
    browserLogin = ctl;
    try {
      const port = await invokeApp<number>('oauth_listen');
      if (ctl.signal.aborted) return { kind: 'none' };
      const redirect = `http://127.0.0.1:${port}/`;
      await openBrowser(authorizeUrl(p, redirect));
      const until = Date.now() + 10 * 60_000;
      while (!ctl.signal.aborted && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 500));
        if (ctl.signal.aborted) break;
        const q = await invokeApp<string | null>('oauth_poll');
        if (q != null && !ctl.signal.aborted) return await finishLogin(new URLSearchParams(q), p, redirect);
      }
      return ctl.signal.aborted ? { kind: 'none' } : { kind: 'error', message: 'timeout' };
    } finally {
      if (browserLogin === ctl) browserLogin = null;
    }
  }
  const redirect = redirectUri();
  try {
    localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier: p.verifier, state: p.state, redirect, at: Date.now() }));
  } catch {
    throw new LichessError(0, 'storage unavailable');
  }
  location.assign(authorizeUrl(p, redirect));
  return new Promise<LoginReturn>(() => {});
}

/**
 * Called once at startup: when Lichess just sent the page back with a code,
 * trades it for a token. The address bar is cleaned up either way.
 */
export async function completeLogin(): Promise<LoginReturn> {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(location.search);
  } catch {
    return { kind: 'none' };
  }
  if (!params.get('code') && !params.get('error')) return { kind: 'none' };
  let stored: { verifier: string; state: string; redirect: string; at: number } | null = null;
  try {
    stored = JSON.parse(localStorage.getItem(PKCE_KEY) ?? 'null');
    localStorage.removeItem(PKCE_KEY);
  } catch {
    stored = null;
  }
  try {
    history.replaceState(null, '', location.pathname || '/');
  } catch {
    /* ignore */
  }
  if (!stored || stored.state !== params.get('state')) return params.get('error') ? { kind: 'denied' } : { kind: 'none' };
  return finishLogin(params, stored, stored.redirect);
}

/** Uses a token (from the login, or a personal token pasted by the player). */
export async function signIn(token: string, expiresAt: number | null = null): Promise<LichessAuth> {
  const res = await fetch(`${LICHESS}/api/account`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!res.ok) throw new LichessError(res.status, res.status === 401 ? 'invalid token' : `HTTP ${res.status}`);
  const acc = (await res.json()) as Account;
  const a: LichessAuth = { token, id: acc.id, username: acc.username, expiresAt };
  setAuth(a);
  return a;
}

/** Signs out: forgets the token here and asks Lichess to revoke it. */
export async function signOut(): Promise<void> {
  const a = auth;
  setAuth(null);
  if (!a) return;
  try {
    await fetch(`${LICHESS}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${a.token}` } });
  } catch {
    /* offline: the token stays valid on Lichess until it expires */
  }
}

/** Lichess page that creates a personal token with the scopes the game needs (fallback login). */
export function personalTokenUrl(): string {
  const q = SCOPES.map((s) => `scopes[]=${encodeURIComponent(s)}`).join('&');
  return `${LICHESS}/account/oauth/token/create?${q}&description=${encodeURIComponent('ChessProMax')}`;
}

// ------------------------------------------------------------------
// Requests
// ------------------------------------------------------------------

interface CallOpts {
  method?: 'GET' | 'POST' | 'DELETE';
  form?: Record<string, string | number | boolean | undefined | null>;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Send the token (default true when signed in). */
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: CallOpts['query']): string {
  const url = path.startsWith('http') ? path : `${LICHESS}${path}`;
  if (!query) return url;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `${url}${url.includes('?') ? '&' : '?'}${s}` : url;
}

function formBody(form?: CallOpts['form']): URLSearchParams | undefined {
  if (!form) return undefined;
  const b = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) if (v !== undefined && v !== null && v !== '') b.set(k, String(v));
  return b;
}

function headers(o: CallOpts, accept: string): Record<string, string> {
  const h: Record<string, string> = { Accept: accept };
  if (o.auth !== false && auth) h.Authorization = `Bearer ${auth.token}`;
  return h;
}

async function fail(res: Response): Promise<never> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const msg = (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`;
  if (res.status === 401 && auth) setAuth(null);
  throw new LichessError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg), body);
}

export async function call<T = unknown>(path: string, o: CallOpts = {}): Promise<T> {
  const res = await fetch(buildUrl(path, o.query), {
    method: o.method ?? (o.form ? 'POST' : 'GET'),
    headers: headers(o, 'application/json'),
    body: formBody(o.form),
    signal: o.signal,
  });
  if (!res.ok) return fail(res);
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

export interface StreamHandle {
  close(): void;
  /** Resolves when the server ends the stream or close() is called; rejects on errors. */
  done: Promise<void>;
}

/**
 * Reads an NDJSON stream line by line. Lichess sends an empty line every few
 * seconds to keep a quiet stream alive: a stream silent for `stallMs` is
 * treated as broken (the caller reconnects).
 */
export function stream<T = unknown>(path: string, onMessage: (msg: T) => void, o: CallOpts & { stallMs?: number; firstMessageMs?: number; onOpen?: () => void } = {}): StreamHandle {
  const ctrl = new AbortController();
  let closed = false;
  if (o.signal) o.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  const stallMs = o.stallMs ?? 25_000;
  let watchdog = 0;
  let stalled = false;
  const feed = (ms = stallMs) => {
    window.clearTimeout(watchdog);
    if (ms > 0)
      watchdog = window.setTimeout(() => {
        stalled = true;
        ctrl.abort();
      }, ms);
  };
  const done = (async () => {
    feed(o.firstMessageMs);
    try {
      const res = await fetch(buildUrl(path, o.query), {
        method: o.method ?? (o.form ? 'POST' : 'GET'),
        headers: headers(o, 'application/x-ndjson'),
        body: formBody(o.form),
        signal: ctrl.signal,
      });
      if (!res.ok) await fail(res);
      if (!closed) o.onOpen?.();
      if (!res.body) {
        // Old web views without streaming bodies: read it whole.
        const text = await res.text();
        for (const line of text.split('\n')) if (line.trim()) onMessage(JSON.parse(line) as T);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let received = false;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        if (received || !o.firstMessageMs) feed();
        buf += dec.decode(value, { stream: true });
        let nl = buf.indexOf('\n');
        while (nl >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line) {
            let msg: T | null = null;
            try {
              msg = JSON.parse(line) as T;
            } catch {
              console.warn('[lichess] bad line', line.slice(0, 120));
            }
            if (msg !== null && !closed) {
              if (!received) feed();
              received = true;
              onMessage(msg);
            }
          }
          nl = buf.indexOf('\n');
        }
      }
      const rest = buf.trim();
      if (rest && !closed) onMessage(JSON.parse(rest) as T);
    } catch (err) {
      if (closed) return;
      if (stalled) throw new LichessError(0, 'stream stalled');
      throw err;
    } finally {
      window.clearTimeout(watchdog);
    }
  })();
  return {
    close: () => {
      closed = true;
      window.clearTimeout(watchdog);
      ctrl.abort();
    },
    done,
  };
}

// ------------------------------------------------------------------
// Account and social
// ------------------------------------------------------------------

export const api = {
  account: () => call<Account>('/api/account'),
  playing: () => call<{ nowPlaying: EventGame[] }>('/api/account/playing', { query: { nb: 30 } }),
  /** Usernames starting with `term` (at least 3 letters). */
  autocomplete: (term: string, signal?: AbortSignal) =>
    call<{ result: LightUser[] }>('/api/player/autocomplete', { query: { term, object: true, friend: true }, signal, auth: true }),
  usersStatus: (ids: string[]) => call<{ id: string; name: string; title?: string; online?: boolean; playing?: boolean; playingId?: string }[]>('/api/users/status', { query: { ids: ids.join(',') }, auth: false }),
  user: (username: string) => call<Account & { online?: boolean; disabled?: boolean; tosViolation?: boolean }>(`/api/user/${encodeURIComponent(username)}`, { auth: false }),
  /** Players the signed-in user follows (NDJSON, read whole). */
  following: async (): Promise<Account[]> => {
    const out: Account[] = [];
    await stream<Account>('/api/rel/following', (u) => out.push(u), { stallMs: 20_000 }).done;
    return out;
  },

  // Challenges
  challenges: () => call<{ in: ChallengeJson[]; out: ChallengeJson[] }>('/api/challenge'),
  acceptChallenge: (id: string) => call(`/api/challenge/${id}/accept`, { method: 'POST' }),
  declineChallenge: (id: string, reason?: string) => call(`/api/challenge/${id}/decline`, { method: 'POST', form: { reason } }),
  cancelChallenge: (id: string) => call(`/api/challenge/${id}/cancel`, { method: 'POST' }),

  // Board API: one game
  move: (gameId: string, uci: string, offeringDraw = false) =>
    call<{ ok: boolean }>(`/api/board/game/${gameId}/move/${uci}`, { method: 'POST', query: offeringDraw ? { offeringDraw: true } : undefined }),
  abort: (gameId: string) => call(`/api/board/game/${gameId}/abort`, { method: 'POST' }),
  resign: (gameId: string) => call(`/api/board/game/${gameId}/resign`, { method: 'POST' }),
  draw: (gameId: string, yes: boolean) => call(`/api/board/game/${gameId}/draw/${yes ? 'yes' : 'no'}`, { method: 'POST' }),
  takeback: (gameId: string, yes: boolean) => call(`/api/board/game/${gameId}/takeback/${yes ? 'yes' : 'no'}`, { method: 'POST' }),
  claimVictory: (gameId: string) => call(`/api/board/game/${gameId}/claim-victory`, { method: 'POST' }),
  claimDraw: (gameId: string) => call(`/api/board/game/${gameId}/claim-draw`, { method: 'POST' }),
  chat: (gameId: string, text: string) => call(`/api/board/game/${gameId}/chat`, { method: 'POST', form: { room: 'player', text } }),

  // TV
  tvChannels: (signal?: AbortSignal) => call<Record<string, TvChannelJson>>('/api/tv/channels', { auth: false, signal }),
  /** A game's moves (SAN) and players; for a game in progress the last plies may be missing. */
  exportGame: (gameId: string, signal?: AbortSignal) =>
    call<ExportedGame>(`/game/export/${gameId}`, { query: { moves: true, tags: false, clocks: true, evals: false, opening: false }, auth: false, signal }),
};

export interface ChallengeOptions {
  username: string;
  rated: boolean;
  /** Seconds; with `increment`. Omit both (and days) for an unlimited game. */
  limit?: number;
  increment?: number;
  days?: number;
  color: 'random' | 'white' | 'black';
  fen?: string;
}

/**
 * Challenges a player and keeps the challenge open while waiting (a real-time
 * challenge would otherwise expire after 20 seconds). `onDone` gets
 * 'accepted', 'declined' or 'canceled' when the other side answers.
 */
export function openChallenge(o: ChallengeOptions, onChallenge: (c: ChallengeJson) => void, onDone: (how: string) => void): StreamHandle {
  return stream<{ challenge?: ChallengeJson; done?: string; id?: string }>(
    `/api/challenge/${encodeURIComponent(o.username)}`,
    (m) => {
      if (m.done) onDone(m.done);
      else if (m.challenge) onChallenge(m.challenge);
      else if (m.id) onChallenge(m as unknown as ChallengeJson);
    },
    {
      method: 'POST',
      form: {
        rated: o.rated,
        'clock.limit': o.limit,
        'clock.increment': o.limit !== undefined ? (o.increment ?? 0) : undefined,
        days: o.days,
        color: o.color,
        variant: o.fen ? 'fromPosition' : 'standard',
        fen: o.fen,
        keepAliveStream: true,
      },
      stallMs: 0,
    },
  );
}

export interface SeekOptions {
  rated: boolean;
  /** Minutes. */
  time: number;
  /** Seconds. */
  increment: number;
  color?: 'random' | 'white' | 'black';
}

/** Looks for a random opponent; the seek lasts as long as the stream stays open. */
export function openSeek(o: SeekOptions): StreamHandle {
  return stream(
    '/api/board/seek',
    () => {},
    { method: 'POST', form: { rated: o.rated, time: o.time, increment: o.increment, color: o.color && o.color !== 'random' ? o.color : undefined, variant: 'standard' }, stallMs: 0 },
  );
}

/** Speed category Lichess gives a clock (estimated duration = limit + 40 × increment). */
export function speedOf(limitSec: number, incSec: number): Speed {
  const est = limitSec + 40 * incSec;
  if (est < 30) return 'ultraBullet';
  if (est < 180) return 'bullet';
  if (est < 480) return 'blitz';
  if (est < 1500) return 'rapid';
  return 'classical';
}

/** Human-readable clock of a challenge ("5+3", "∞", "3 days"). */
export function challengeClock(c: ChallengeJson, daysLabel: (n: number) => string, unlimited: string): string {
  const tc = c.timeControl;
  if (tc.type === 'clock') {
    const m = tc.limit / 60;
    return tc.show ?? `${Number.isInteger(m) ? m : m.toFixed(1)}+${tc.increment}`;
  }
  if (tc.type === 'correspondence') return daysLabel(tc.daysPerTurn);
  return unlimited;
}

/** Whether ChessProMax can play this challenge (standard chess, a speed the Board API allows for direct challenges). */
export function playable(c: Pick<ChallengeJson, 'variant' | 'speed'>): { ok: true } | { ok: false; reason: 'variant' | 'tooFast' } {
  if (c.variant.key !== 'standard' && c.variant.key !== 'fromPosition') return { ok: false, reason: 'variant' };
  if (c.speed === 'bullet' || c.speed === 'ultraBullet') return { ok: false, reason: 'tooFast' };
  return { ok: true };
}

/** "startpos" or a FEN, as a full FEN. */
export function fullFen(initial: string | undefined): string | undefined {
  if (!initial || initial === 'startpos') return undefined;
  return initial;
}
