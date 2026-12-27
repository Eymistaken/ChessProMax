/**
 * Evil Gotham's mind: what he makes of the player's move, how angry he is,
 * what he asks and what every answer costs. Stockfish plays his chess at
 * full strength (analysis/bot.ts); nothing here weakens it.
 *
 * Plain rules, no rendering: the brain returns scripts of `Beat`s and
 * evil/mode.ts plays them. Everything random goes through `rng`, so the
 * tests can pin it down.
 *
 * How he behaves:
 * - Two gears. He is ice cold until something sets him off, explodes at once,
 *   and is cold again the moment after. Right answers never calm him.
 * - The worse the game goes for the player, the darker it gets (`doom`).
 * - He takes terrible moves back himself, a few times per game. The same move
 *   played again stands.
 * - When the player gets ahead he stops playing fair: his laser spends his
 *   turn on removing a piece, or on putting one of his own back.
 * - Scares are rare and far apart, so they keep working. Nothing announces
 *   them, or he announces something else.
 * - He does not talk more the longer it goes on, but he says something else
 *   each time. His most famous line comes once per game at most.
 * - "What piece is this?" is for somebody who just played terribly, and even
 *   then rarely. Once in a while that is not enough for him: he wipes the board
 *   clean, asks from the very beginning, and puts everything back.
 */

import { Chess } from 'chess.js';
import type { Classification, Color, PieceType } from '../analysis/types.ts';
import { buildFen, fenOk, isAttacked, attackersOf, kingAttacked, other, parseFen, SQUARES, VALUE, type Position } from '../gpt/position.ts';
import type { AnswerKey, Face, Line, LineKey } from './lines.ts';
import { heardTalk, memory, sawScare } from './memory.ts';
import { TALKS, type Said, type Slot, type TalkAsk, type Text } from './talks.ts';

/**
 * The loud ones. His mouth, over in a second: maw (out of nowhere), bait (the
 * light goes out, nothing happens, it is back, and then), dark (two eyes far
 * away, and then) and glass (he looks in from the other side of the screen,
 * and then). And he himself: lunge (he stands there, smiles and comes), steps
 * (closer each time the light is back) and pane (he hits the glass).
 */
export const LOUD = ['maw', 'bait', 'dark', 'glass', 'lunge', 'steps', 'pane'] as const;
export type Loud = (typeof LOUD)[number];

/** Quiet: eye (while he asks something) and peek (someone in the dark corner). */
export type Scare = Loud | 'eye' | 'peek';

/** What some of them were called in games saved by older versions. */
const OLD_SCARES: Record<string, Scare> = { scream: 'lunge', shadow: 'steps' };

export type QuestionId =
  | 'elo'
  | 'goodbad'
  | 'goodbad2'
  | 'moves'
  | 'whybad'
  | 'rush'
  | 'erase'
  | 'who'
  | 'castle'
  | 'opening'
  | 'piece'
  | 'square'
  | 'square2'
  | 'threat'
  | 'matein'
  | 'upset'
  | 'care'
  | 'say1'
  | 'say2'
  | 'say3'
  | 'say4'
  | 'continue'
  | 'closer'
  | 'stare'
  | 'win'
  | 'win2'
  /** One of the conversations in evil/talks.ts. */
  | 'talk'
  | 'whyplay'
  | 'shade'
  | 'left'
  | 'favorite'
  | 'choose'
  | 'blink'
  | 'tiny'
  | 'scared'
  /** On the empty board (see Show). */
  | 'madpiece'
  | 'madpiece2'
  | 'madreach'
  | 'madsquare'
  | 'madcount';

/** A button: a fixed answer, or text from the board (a square, a piece, an opening, a number). */
export interface Answer {
  id: string;
  key?: AnswerKey;
  text?: string;
  /** A piece name ("q"), written out in the interface language. */
  piece?: PieceType;
  /** An opening name, translated where the game has a translation. */
  opening?: string;
  /** Its own words, in both languages. */
  label?: Text;
}

export interface Question {
  id: QuestionId;
  line: Line;
  /** Square framed in red while he waits. */
  mark?: string;
  answers: Answer[];
  /** Id of the right answer, where there is one. */
  right?: string;
  /** How long he waits before he shouts (ms). */
  patience: number;
  /** What the follow-up needs. */
  data?: Record<string, string | number>;
  /** id 'talk': the question, with what he says to each answer. */
  talk?: TalkAsk;
  /** He does not ask a second time. */
  once?: boolean;
}

/** One question on the empty board, and the piece he shows for it. */
export interface Show {
  sq: string;
  piece?: { type: PieceType; color: Color };
  q: Question;
}

export type Beat =
  | { do: 'say'; line: Line }
  | { do: 'ask'; q: Question }
  | { do: 'wait'; ms: number }
  | { do: 'face'; face: Face }
  | { do: 'mark'; sq: string }
  | { do: 'unmark' }
  /** 0 the void, 1 dim, 2 dark, 3 only the board is left. */
  | { do: 'dark'; level: number }
  /** Somebody whispers. */
  | { do: 'murmur' }
  /** The music stops. */
  | { do: 'hush' }
  | { do: 'scare'; kind: Scare }
  /** He loses his mind: the board is wiped, starting at `sq`, he asks, and it all comes back. */
  | { do: 'mad'; sq: string; shows: Show[] };

export interface LaserPlan {
  kind: 'erase' | 'place';
  sq: string;
  piece: PieceType;
  color: Color;
  san: string;
  fenAfter: string;
  why: 'ahead' | 'check' | 'punish' | 'return';
}

export interface EvilState {
  v: 1;
  /** 0..100. */
  anger: number;
  /** How often the player set him off (shown in the review). */
  angered: number;
  /** 0 even, 1 slipping, 2 losing, 3 lost. */
  doom: number;
  /** Moves he took back: position and move. */
  undone: string[];
  lasers: number;
  lastLaser: number;
  scares: Scare[];
  lastScare: number;
  /** Ply of his last words. */
  lastTalk: number;
  asked: Partial<Record<QuestionId, number>>;
  /** Mates he let go. */
  spared: number;
  /** Good moves of the player in a row. */
  streak: number;
  /** The player moved instead of answering. */
  ignored: boolean;
  idles: number;
  denied: number;
  /** Conversations he has had in this game. */
  talks: string[];
  /** Lines that must not come back in the same game, and how often they came. */
  said: Partial<Record<LineKey, number>>;
  /** The piece the player likes best. He will remember it. */
  favorite?: PieceType;
  /** Bad moves of the player in a row. */
  bad: number;
  /** How often he has wiped the board. */
  mad: number;
}

export const MAX_TAKEBACKS = 4;
export const MAX_LASERS = 4;
export const MAX_SCARES = 5;
export const MAX_SPARED = 2;
/** Plies between two loud scares, at least. */
export const SCARE_GAP = 10;
export const MAX_MAD = 1;
/** How likely he loses his mind over a blunder, and over the third bad move in a row. */
export const MAD = { blunder: 0.1, run: 0.2 };
/** How likely a bad move gets "what piece is this?" or "what square is this?" instead of a remark. */
export const QUIZ = 0.17;

export function freshState(): EvilState {
  return { v: 1, anger: 8, angered: 0, doom: 0, undone: [], lasers: 0, lastLaser: -99, scares: [], lastScare: -99, lastTalk: -99, asked: {}, spared: 0, streak: 0, ignored: false, idles: 0, denied: 0, talks: [], said: {}, bad: 0, mad: 0 };
}

/** The state from a saved game (anything unknown falls back to a fresh one). */
export function restoreEvil(raw: unknown): EvilState {
  const f = freshState();
  if (!raw || typeof raw !== 'object' || (raw as EvilState).v !== 1) return f;
  const s = { ...f, ...(raw as EvilState) };
  return { ...s, undone: [...(s.undone ?? [])], scares: (s.scares ?? []).map((k) => OLD_SCARES[k] ?? k), asked: { ...(s.asked ?? {}) }, talks: [...(s.talks ?? [])], said: { ...(s.said ?? {}) } };
}

/** What the review shows about a finished game. */
export function evilStats(raw: unknown): { angered: number; undone: number } {
  const s = restoreEvil(raw);
  return { angered: s.angered, undone: s.undone.length };
}

/** The player's move, as he sees it (evil to move). */
export interface Moment {
  fenBefore: string;
  fen: string;
  /** Plies played, this move included. */
  ply: number;
  me: Color;
  name: string;
  san: string;
  uci: string;
  piece: PieceType;
  to: string;
  captured?: PieceType;
  castled: boolean;
  check: boolean;
  cls: Classification | null;
  /** The player's chances before and after the move, 0..100 (null without the engine). */
  winBefore: number | null;
  winAfter: number | null;
  /** He has a forced mate in this many moves. */
  mateIn: number | null;
  /** Opening family reached so far. */
  opening?: string;
  /** The same piece was moved for at least the third time in the opening. */
  sameAgain?: boolean;
  /** Loud scares are allowed. */
  scares: boolean;
  /** Local time (hours, minutes). */
  time?: [number, number];
}

export interface Reaction {
  move: 'play' | 'takeback' | 'laser';
  laser?: LaserPlan;
  /** Before his move (or before the laser). */
  before: Beat[];
  /** After the takeback or the laser. */
  after: Beat[];
}

/** His own move, just played (the player to move). */
export interface OwnMove {
  fen: string;
  ply: number;
  me: Color;
  name: string;
  san: string;
  piece: PieceType;
  captured?: PieceType;
  to?: string;
  check: boolean;
  mateIn: number | null;
  spared: boolean;
  scares: boolean;
  /** Local time (hours, minutes). */
  time?: [number, number];
}

const say = (key: LineKey, vars?: Line['vars']): Beat => ({ do: 'say', line: vars ? { key, vars } : { key } });
const wait = (ms: number): Beat => ({ do: 'wait', ms });
const speak = (said: readonly Said[], vars?: Line['vars']): Beat[] => said.map((x) => ({ do: 'say', line: vars ? { said: x, vars } : { said: x } }));

/** Piece counts at the start, without the king. */
const FULL = 15;

const GOOD = new Set<Classification>(['best', 'great', 'brilliant', 'excellent']);
const BAD = new Set<Classification>(['blunder', 'mistake', 'miss']);

/** Where he shows things on the empty board: away from the edges, where nothing covers them. */
const MIDDLE = SQUARES.filter((sq) => 'cdef'.includes(sq[0]) && '3456'.includes(sq[1]));

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const OPENINGS = ['Sicilian Defense', 'French Defense', 'Caro-Kann Defense', 'Italian Game', 'Ruy Lopez', 'London System', "Queen's Gambit", 'English Opening', 'Scandinavian Defense', "King's Indian Defense", 'Bongcloud Attack'];

/** Pieces of `color` that can be taken for a profit, the most valuable first. */
export function hanging(fen: string, color: Color): { sq: string; type: PieceType; gain: number }[] {
  const { board } = parseFen(fen);
  const by = other(color);
  const out: { sq: string; type: PieceType; gain: number }[] = [];
  for (const [sq, p] of board) {
    if (p.color !== color || p.type === 'k') continue;
    const att = attackersOf(board, sq, by);
    if (!att.length) continue;
    const cheapest = Math.min(...att.map((a) => VALUE[board.get(a)!.type] || 99));
    const guarded = attackersOf(board, sq, color).length > 0;
    const gain = guarded ? VALUE[p.type] - cheapest : VALUE[p.type];
    if (gain > 0) out.push({ sq, type: p.type, gain });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

/** The position after his laser spent the turn; null when the rules could not go on from there. */
function afterLaser(pos: Position, me: Color): string | null {
  const next: Position = { ...pos, turn: other(me), ep: '-', half: 0, full: pos.full + (me === 'b' ? 1 : 0) };
  if (kingAttacked(next.board, me)) return null;
  const fen = buildFen(next);
  if (!fenOk(fen)) return null;
  try {
    const c = new Chess(fen);
    // The laser never ends the game by itself.
    if (c.isGameOver()) return null;
  } catch {
    return null;
  }
  return fen;
}

/** The questions on the empty board. */
const LESSON = { madpiece: 'madPiece', madpiece2: 'madPiece2', madreach: 'madReach', madsquare: 'madSquare', madcount: 'madCount' } as const satisfies Partial<Record<QuestionId, LineKey>>;

const LETTER: Record<PieceType, string> = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };

/** His laser removes one of the player's pieces instead of a move. `order` lists the squares to try. */
export function planErase(fen: string, me: Color, order: string[], why: LaserPlan['why']): LaserPlan | null {
  for (const sq of order) {
    const pos = parseFen(fen);
    const p = pos.board.get(sq);
    if (!p || p.color === me || p.type === 'k') continue;
    pos.board.delete(sq);
    const fenAfter = afterLaser(pos, me);
    if (fenAfter) return { kind: 'erase', sq, piece: p.type, color: p.color, san: `✕${LETTER[p.type]}${sq}`, fenAfter, why };
  }
  return null;
}

/** His laser puts one of his lost pieces back, on a safe square near home. */
export function planPlace(fen: string, me: Color, type: PieceType): LaserPlan | null {
  const home = me === 'w' ? ['1', '2', '3'] : ['8', '7', '6'];
  const files: Partial<Record<PieceType, string>> = { q: 'dcebfagh', r: 'adhfecbg', b: 'cfdebgah', n: 'bgcfdeah' };
  for (const r of home) {
    for (const f of files[type] ?? 'dcebfagh') {
      const pos = parseFen(fen);
      const sq = f + r;
      if (pos.board.has(sq) || isAttacked(pos.board, sq, other(me))) continue;
      pos.board.set(sq, { type, color: me });
      const fenAfter = afterLaser(pos, me);
      if (fenAfter) return { kind: 'place', sq, piece: type, color: me, san: `✚${LETTER[type]}${sq}`, fenAfter, why: 'return' };
    }
  }
  return null;
}

/** The player's pieces, the most valuable first. */
function byValue(fen: string, color: Color): string[] {
  return [...parseFen(fen).board].filter(([, p]) => p.color === color && p.type !== 'k').sort((a, b) => VALUE[b[1].type] - VALUE[a[1].type]).map(([sq]) => sq);
}

function materialEdge(fen: string, color: Color): number {
  let d = 0;
  for (const p of parseFen(fen).board.values()) d += (p.color === color ? 1 : -1) * VALUE[p.type];
  return d;
}

export class EvilBrain {
  state: EvilState;
  private rng: () => number;

  constructor(state: EvilState = freshState(), rng: () => number = Math.random) {
    this.state = state;
    this.rng = rng;
  }

  private chance(p: number): boolean {
    return this.rng() < p;
  }

  private pick<T>(arr: readonly T[]): T {
    return arr[Math.min(arr.length - 1, Math.floor(this.rng() * arr.length))];
  }

  private shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(this.rng() * (i + 1)));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** The player did something he will remember. */
  provoke(amount: number): void {
    const s = this.state;
    s.anger = Math.max(0, Math.min(100, s.anger + amount));
    if (amount >= 10) s.angered++;
  }

  /** After an outburst he is cold again. */
  private vent(): void {
    this.state.anger = Math.max(12, this.state.anger - 16);
  }

  private asked(id: QuestionId): number {
    return this.state.asked[id] ?? 0;
  }

  /** How dark it is: the state of the game, pushed on by his anger. */
  get darkness(): number {
    const s = this.state;
    return Math.max(s.doom, s.anger >= 75 ? 2 : s.anger >= 45 ? 1 : 0);
  }

  private doomOf(m: { winAfter: number | null; mateIn: number | null; fen: string; me: Color; ply: number }): number {
    if (m.mateIn !== null) return 3;
    const win = m.winAfter ?? 50 + 6 * materialEdge(m.fen, other(m.me));
    if (win < 4) return 3;
    if (win < 14) return 2;
    if (win < 34) return 1;
    return 0;
  }

  // ------------------------------------------------------------------
  // The start
  // ------------------------------------------------------------------

  greet(name: string, how: 'first' | 'again' | 'resume', o: { fen?: string; me?: Color; time?: [number, number] } = {}): Beat[] {
    const s = this.state;
    if (how === 'resume') return [wait(500), say('introResume')];
    const beats: Beat[] = [wait(900), say(how === 'again' ? 'introAgain' : 'intro', { name })];
    // The first time he wants to know who he is dealing with; after that it is something else, or nothing.
    if (how === 'again' && this.chance(0.6)) beats.push(...this.talk('greet', { fen: o.fen ?? START_FEN, me: o.me ?? 'b', ply: 0, name, time: o.time }));
    else if (how === 'first' || this.chance(0.3)) {
      beats.push(wait(350), this.ask({ id: 'elo', line: { key: 'askElo' }, answers: [{ id: 'low', key: 'elo800' }, { id: 'mid', key: 'elo1500' }, { id: 'high', key: 'elo2000' }, { id: 'dunno', key: 'dunno' }], patience: 9000 }));
    }
    s.lastTalk = 0;
    return beats;
  }

  /** Has he said this line in this game? Counts it as said now. */
  private once(key: LineKey): boolean {
    const n = this.state.said[key] ?? 0;
    this.state.said[key] = n + 1;
    return n === 0;
  }

  /**
   * One of the conversations that fit here, or nothing. Not one of this game's
   * again, and out of the rest one of those the player heard longest ago.
   */
  private talk(at: Slot, o: { fen: string; me: Color; ply: number; name?: string; san?: string; to?: string; time?: [number, number] }): Beat[] {
    const s = this.state;
    const board = parseFen(o.fen).board;
    const own = [...board].filter(([, p]) => p.color !== o.me && p.type !== 'k');
    const [hour, minute] = o.time ?? [12, 0];
    const games = Math.max(1, memory().games);
    const facts = { ply: o.ply, doom: s.doom, games, hour, undone: s.undone.length, left: own.length, lost: Math.max(0, FULL - own.length), queen: own.some(([, p]) => p.type === 'q') };
    const fits = TALKS.filter((t) => {
      if (!t.at.includes(at) || s.talks.includes(t.id) || (t.when && !t.when(facts))) return false;
      if (t.ask.text[0].includes('{san}') && !o.san) return false;
      return t.mark !== 'pawn' || own.some(([, p]) => p.type === 'p');
    });
    if (!fits.length) return [];
    const heard = memory().talks;
    const age = (id: string) => heard.indexOf(id);
    // Never heard is -1 and goes first.
    fits.sort((a, b) => age(a.id) - age(b.id));
    const fresh = fits.filter((t) => age(t.id) < 0);
    const t = this.pick(fresh.length ? fresh : fits.slice(0, Math.ceil(fits.length / 3)));
    s.talks.push(t.id);
    heardTalk(t.id);
    const vars = { name: o.name ?? '', san: o.san ?? '', games, clock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
    const mark = t.mark === 'pawn' ? this.pick(own.filter(([, p]) => p.type === 'p'))[0] : t.mark === 'last' ? o.to : undefined;
    const beats: Beat[] = [wait(350)];
    if (t.murmur) beats.push({ do: 'murmur' }, wait(1500));
    beats.push(this.talkAsk(t.ask, vars, mark));
    return beats;
  }

  private talkAsk(a: TalkAsk, vars: Line['vars'], mark?: string): Beat {
    return this.ask({ id: 'talk', line: { said: a, vars }, answers: a.answers.map((r, i) => ({ id: String(i), label: r.label })), patience: a.patience ?? 9000, talk: a, ...(mark ? { mark } : {}) });
  }

  private ask(q: Question): Beat {
    this.state.asked[q.id] = this.asked(q.id) + 1;
    return { do: 'ask', q };
  }

  // ------------------------------------------------------------------
  // The player moved
  // ------------------------------------------------------------------

  react(m: Moment): Reaction {
    const s = this.state;
    const out: Reaction = { move: 'play', before: [], after: [] };
    const B = out.before;
    const player = other(m.me);
    const was = s.doom;
    s.doom = this.doomOf(m);
    const quiet = m.ply - s.lastTalk;
    const spoke = () => (s.lastTalk = m.ply);
    const good = !!m.cls && GOOD.has(m.cls);
    s.streak = good ? s.streak + 1 : m.cls === 'book' || m.cls === 'forced' ? s.streak : 0;
    // An inaccuracy is not good enough to forgive the ones before it.
    s.bad = m.cls && BAD.has(m.cls) ? s.bad + 1 : good || m.cls === 'good' || m.cls === 'book' ? 0 : s.bad;

    const key = `${m.fenBefore}|${m.uci}`;
    const again = s.undone.includes(key);
    const ignored = s.ignored;
    s.ignored = false;

    // The move he already took back once: now it stands.
    if (again) {
      this.provoke(16);
      B.push(wait(700), say('sameMove'), wait(500), say('liveWithIt'));
      this.vent();
      spoke();
      return this.darken(out);
    }

    if (ignored) {
      this.provoke(10);
      B.push(say('ignored'));
      spoke();
    }

    const free = m.ply - s.lastLaser >= 8 && s.lasers < MAX_LASERS;
    const winning = m.winAfter !== null ? m.winAfter >= 80 : materialEdge(m.fen, player) >= 5;

    // The player's queen capture that he did not want.
    if (m.captured === 'q' && free && m.ply >= 8 && winning && !kingAttacked(parseFen(m.fen).board, m.me)) {
      const plan = planPlace(m.fen, m.me, 'q');
      if (plan) return this.useLaser(out, m, plan);
    }
    // Ahead of him: he stops playing fair.
    if (free && m.ply >= 10 && winning) {
      const inCheck = kingAttacked(parseFen(m.fen).board, m.me);
      const plan = planErase(m.fen, m.me, inCheck ? [m.to, ...byValue(m.fen, player)] : byValue(m.fen, player), inCheck ? 'check' : 'ahead');
      if (plan) return this.useLaser(out, m, plan);
    }

    if (m.cls === 'blunder') return this.onBlunder(out, m);
    if (m.cls === 'mistake' || m.cls === 'miss') return this.onMistake(out, m, quiet);
    if (m.cls === 'inaccuracy') this.provoke(4);

    // The game slips away: he says so once per step.
    if (s.doom > was) {
      const line: LineKey = s.doom === 3 ? 'lost' : s.doom === 2 ? 'losing' : 'slipping';
      B.push({ do: 'dark', level: this.darkness });
      if (s.doom === 3 && this.mayScare(m)) B.push(wait(500), this.scare(m, LOUD), wait(700));
      B.push(say(line, { name: m.name }));
      spoke();
      return out;
    }

    // Too good: he wants to know who is helping.
    if (s.streak >= 4 && m.ply >= 14 && !this.asked('who')) {
      B.push({ do: 'scare', kind: 'eye' }, this.ask({ id: 'who', line: { key: 'askWho' }, answers: [{ id: 'me', key: 'foundIt' }, { id: 'nobody', key: 'nobody' }, { id: 'engine', key: 'engine' }], patience: 9000 }));
      s.streak = 0;
      spoke();
      return this.darken(out);
    }
    if (m.cls === 'brilliant') {
      B.push(say('noBang'));
      spoke();
      return this.darken(out);
    }
    if (s.undone.some((u) => u.startsWith(`${m.fenBefore}|`)) && this.chance(0.45)) {
      B.push(say('retryFine'));
      spoke();
      return this.darken(out);
    }

    if (quiet >= 4) {
      const remark = this.remark(m);
      if (remark) {
        B.push(remark);
        spoke();
      } else if (good && m.ply > 12 && this.chance(0.24)) {
        const talk = this.chance(0.5) ? this.talk('good', { ...m, fen: m.fen }) : [];
        B.push(...(talk.length ? talk : [say('luck')]));
        spoke();
      }
    }
    return this.darken(out);
  }

  private darken(r: Reaction): Reaction {
    r.before.unshift({ do: 'dark', level: this.darkness });
    return r;
  }

  /** What the move itself is worth a word for. */
  private remark(m: Moment): Beat | null {
    if (m.castled) {
      if (!this.asked('castle') && this.chance(0.5)) return this.ask({ id: 'castle', line: { key: 'askCastle' }, answers: [{ id: 'king', key: 'king' }, { id: 'me', key: 'me' }], patience: 8000 });
      return say('castle');
    }
    if (m.check && this.chance(0.7)) return say('gotCheck');
    if (m.captured && VALUE[m.captured] >= 3 && this.chance(0.4)) return say('gotTaken');
    if (m.piece === 'q' && m.ply <= 8 && !m.captured) return say('earlyQueen');
    if (m.sameAgain && m.piece !== 'p' && this.chance(0.7)) return say('samePiece', { piece: m.piece });
    const player = other(m.me);
    if (m.piece === 'p' && m.uci.startsWith(player === 'w' ? 'f2' : 'f7') && m.ply <= 24 && this.chance(0.6)) return say('doorOff');
    if (m.opening && m.ply >= 5 && m.ply <= 16 && !this.asked('opening') && this.chance(0.6)) return this.askOpening(m.opening);
    return null;
  }

  private askOpening(name: string): Beat {
    const decoys = this.shuffle(OPENINGS.filter((o) => o !== name)).slice(0, 2);
    const answers = this.shuffle([name, ...decoys]).map((o) => ({ id: o, opening: o }));
    return this.ask({ id: 'opening', line: { key: 'askOpening' }, answers, right: name, patience: 9000, data: { opening: name } });
  }

  private goodBad(m: { san: string }): Beat {
    return this.ask({ id: 'goodbad', line: { key: 'askGoodBad', vars: { san: m.san } }, answers: [{ id: 'good', key: 'good' }, { id: 'bad', key: 'bad' }, { id: 'dunno', key: 'dunno' }], patience: 6500 });
  }

  private useLaser(out: Reaction, m: Moment, plan: LaserPlan): Reaction {
    const s = this.state;
    s.lasers++;
    s.lastLaser = m.ply;
    s.lastTalk = m.ply;
    this.provoke(12);
    out.move = 'laser';
    out.laser = plan;
    // Silence first: the shot is all the louder for it.
    out.before.push(wait(450));
    if (plan.why === 'return') out.after.push(wait(900), say('placed', { piece: plan.piece }));
    else if (plan.why === 'check') out.after.push(wait(500), say('noCheck'));
    else if (!this.asked('erase')) {
      out.after.push(wait(1500), this.ask({ id: 'erase', line: { key: 'askErase', vars: { piece: plan.piece, name: m.name } }, answers: [{ id: 'dunno', key: 'dunno' }, { id: 'moves', key: 'myMoves' }, { id: 'cheat', key: 'cheater' }], patience: 9000 }));
    } else out.after.push(wait(900), say(plan.why === 'ahead' ? 'wasAhead' : 'willPay'));
    return this.darken(out);
  }

  private onBlunder(out: Reaction, m: Moment): Reaction {
    const s = this.state;
    const B = out.before;
    const first = s.undone.length === 0;
    this.provoke(m.piece === 'q' ? 24 : 18);
    const quietBefore = m.ply - s.lastTalk;
    s.lastTalk = m.ply;
    const hot = s.anger >= 50;

    if (!first && this.losesIt(m)) return this.goMad(out, m);

    // He takes it back: nearly always the first time, less and less after that.
    const mayUndo = s.doom < 3 && s.undone.length < MAX_TAKEBACKS;
    if (mayUndo && (first || this.chance(0.55))) {
      s.undone.push(`${m.fenBefore}|${m.uci}`);
      out.move = 'takeback';
      B.push(wait(600));
      if (first || (this.asked('goodbad') < 2 && this.chance(0.35))) B.push(this.goodBad(m));
      else if (hot) B.push(say('whatWasThat'));
      if (!first && this.mayScare(m) && this.chance(0.35)) out.after.push(wait(300), this.scare(m, LOUD), wait(500));
      out.after.push(say(hot && !first ? 'takeBackAngry' : 'takeBack'));
      if (hot) this.vent();
      // The game itself goes back to where it was.
      return this.darken(out);
    }

    // A piece of the player's pays for it.
    if (s.anger >= 55 && s.lasers < MAX_LASERS && m.ply - s.lastLaser >= 8 && s.doom < 3 && this.chance(0.4)) {
      const player = other(m.me);
      const minor = byValue(m.fen, player).filter((sq) => sq !== m.to).reverse();
      const plan = planErase(m.fen, m.me, minor, 'punish');
      if (plan) return this.useLaser(out, m, plan);
    }

    B.push(wait(700));
    if (this.mayScare(m) && this.chance(0.5)) {
      B.push(this.scare(m, LOUD), wait(600), say('willPay'));
    } else if (s.anger >= 70) {
      B.push(say('tirade'), wait(500), say('willPay'));
      this.vent();
    } else if (m.piece === 'q' || hanging(m.fen, other(m.me))[0]?.type === 'q') {
      B.push(say('hungQueen'));
    } else if (quietBefore >= 2 && this.chance(0.75)) {
      const quiz = this.quiz(m);
      B.push(...(quiz.length ? quiz : this.question(m)));
    } else {
      B.push(say('whatWasThat'), wait(400), say('willPay'));
    }
    return this.darken(out);
  }

  /** About a bad move that stays on the board. The same question does not come back all the time. */
  private question(m: Moment): Beat[] {
    if (!this.asked('goodbad')) return [this.goodBad(m)];
    if (this.chance(0.62)) {
      const talk = this.talk('mistake', m);
      if (talk.length) return talk;
    }
    return this.asked('goodbad') < 3 ? [this.goodBad(m)] : [say('poor', { san: m.san })];
  }

  private onMistake(out: Reaction, m: Moment, quiet: number): Reaction {
    const s = this.state;
    const B = out.before;
    this.provoke(m.cls === 'miss' ? 8 : 11);
    if (this.losesIt(m)) return this.goMad(out, m);
    const quiz = quiet >= 2 ? this.quiz(m) : [];
    if (quiz.length) {
      s.lastTalk = m.ply;
      B.push(wait(500), ...quiz);
    } else if (quiet >= 2 || this.chance(0.4)) {
      s.lastTalk = m.ply;
      B.push(wait(500));
      if (m.cls === 'miss' && this.chance(0.6)) B.push(say('missed'));
      else if (quiet >= 4 && this.chance(0.55)) {
        if (!this.asked('whybad') && this.asked('goodbad') && this.chance(0.5)) B.push(this.ask({ id: 'whybad', line: { key: 'askWhyBad' }, answers: [{ id: 'king', key: 'whyKing' }, { id: 'well', key: 'whyWell' }, { id: 'rush', key: 'whyRush' }], patience: 8000, mark: m.to }));
        else B.push(...this.question(m));
      } else B.push(say('poor', { san: m.san }));
    }
    return this.darken(out);
  }

  // ------------------------------------------------------------------
  // The drill
  // ------------------------------------------------------------------

  /** After a terrible move, now and then: does the player even know what is standing there? */
  private quiz(m: Moment): Beat[] {
    const open = (['piece', 'square'] as const).filter((id) => this.asked(id) < (id === 'piece' ? 2 : 1));
    if (!open.length || !this.chance(QUIZ)) return [];
    // The very piece or the very square of that move.
    return [this.pick(open) === 'piece' ? this.askPiece(m.fen, m.me, m.to) : this.askSquare('square', undefined, m.to)];
  }

  /** Never with a scare close by: this is a scene of its own. And not when he is about to win on the spot. */
  private losesIt(m: Moment): boolean {
    const s = this.state;
    if (s.mad >= MAX_MAD || m.ply < 10 || m.mateIn !== null || m.ply - s.lastScare < 4) return false;
    const p = Math.max(m.cls === 'blunder' ? MAD.blunder : 0, s.bad >= 3 ? MAD.run : 0);
    return p > 0 && this.chance(p);
  }

  private goMad(out: Reaction, m: Moment): Reaction {
    const s = this.state;
    s.mad++;
    s.lastTalk = s.lastScare = m.ply;
    this.vent();
    out.before.push(wait(500), { do: 'mad', sq: m.to, shows: this.lesson(m) });
    return this.darken(out);
  }

  /** From the very beginning: a piece or two, and then not even that. */
  private lesson(m: Moment): Show[] {
    const player = other(m.me);
    const spots = this.shuffle([...MIDDLE]);
    const patience = 3800;
    const all: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
    const name = (id: 'madpiece' | 'madpiece2', type: PieceType, color: Color): Show => {
      const answers = this.shuffle([type, ...this.shuffle(all.filter((t) => t !== type)).slice(0, 2)]).map((t) => ({ id: t, piece: t }));
      return { sq: spots.pop()!, piece: { type, color }, q: this.ofLesson(id, answers, type, patience) };
    };
    // The piece of that move comes first.
    const shows = [name('madpiece', m.piece, player)];
    if (this.chance(0.5)) shows.push(name('madpiece2', this.pick(all.filter((t) => t !== m.piece)), this.pick(['w', 'b'] as const)));
    else {
      const type = this.pick(['n', 'b', 'r', 'q'] as const);
      const sq = spots.pop()!;
      const board: Position['board'] = new Map([[sq, { type, color: player }]]);
      const [yes, no] = [true, false].map((want) => this.shuffle(SQUARES.filter((x) => x !== sq && isAttacked(board, x, player) === want)));
      const answers = this.shuffle([yes[0], no[0], no[1]]).map((x) => ({ id: x, text: x }));
      shows.push({ sq, piece: { type, color: player }, q: this.ofLesson('madreach', answers, yes[0], patience + 1500) });
    }
    if (this.chance(0.7)) {
      const sq = spots.pop()!;
      shows.push({ sq, q: { ...this.ofLesson('madsquare', this.squareAnswers(sq), sq, patience), mark: sq } });
    } else shows.push({ sq: spots.pop()!, q: this.ofLesson('madcount', this.shuffle(['32', '64', '100']).map((x) => ({ id: x, text: x })), '64', patience) });
    return shows;
  }

  private ofLesson(id: keyof typeof LESSON, answers: Answer[], right: string, patience: number): Question {
    this.state.asked[id] = this.asked(id) + 1;
    return { id, line: { key: LESSON[id] }, answers, right, patience, once: true };
  }

  /** What he makes of the lesson, just before everything comes back. */
  lessonOver(right: number, all: number): Beat[] {
    return [say(right === all ? 'madKnows' : 'madFails')];
  }

  private askPiece(fen: string, me: Color, prefer?: string): Beat {
    const board = parseFen(fen).board;
    const player = other(me);
    const own = [...board].filter(([, p]) => p.color === player && p.type !== 'k');
    const sq = prefer && board.get(prefer)?.color === player && board.get(prefer)?.type !== 'k' ? prefer : (hanging(fen, player)[0]?.sq ?? this.pick(own)?.[0] ?? this.pick([...board.keys()]));
    const type = board.get(sq)!.type;
    const others = this.shuffle((['p', 'n', 'b', 'r', 'q'] as PieceType[]).filter((t) => t !== type)).slice(0, 2);
    const answers = this.shuffle([type, ...others]).map((t) => ({ id: t, piece: t }));
    return this.ask({ id: 'piece', line: { key: 'askPiece' }, mark: sq, answers, right: type, patience: 6000, data: { piece: type } });
  }

  /** The square and two close calls: a neighbor and the mirror image. */
  private squareAnswers(sq: string): Answer[] {
    const f = sq.charCodeAt(0);
    const r = Number(sq[1]);
    const near = String.fromCharCode(f < 104 ? f + 1 : f - 1) + r;
    const mirror = String.fromCharCode(97 + 104 - f) + (9 - r);
    return this.shuffle([...new Set([sq, near, mirror])]).map((s) => ({ id: s, text: s }));
  }

  private askSquare(id: 'square' | 'square2', not?: string, prefer?: string): Beat {
    const sq = prefer ?? this.pick(SQUARES.filter((s) => s !== not));
    const answers = this.squareAnswers(sq);
    return this.ask({ id, line: { key: id === 'square' ? 'askSquare' : 'askSquare2' }, mark: sq, answers, right: sq, patience: 6000, data: { sq } });
  }

  // ------------------------------------------------------------------
  // Answers. None of them helps.
  // ------------------------------------------------------------------

  /** `a` is null when the player let him wait until he gave up. */
  answered(q: Question, a: string | null): Beat[] {
    const s = this.state;
    if (a === null) {
      this.provoke(6);
      if (q.id in LESSON) return [say('madSilent')];
      if (q.id === 'goodbad' || q.id === 'goodbad2' || q.id === 'moves') return [say('iAnswered')];
      if (q.id === 'win' || q.id === 'win2') return [say('winBad')];
      if (q.id === 'upset' || q.id === 'care') return [say('upsetIcy')];
      if (q.id === 'closer') return this.closer(false);
      if (q.id === 'blink' || q.id === 'tiny' || q.id === 'scared') return this.trap(q.id, null);
      if (q.talk?.late) return speak(q.talk.late, q.line.vars);
      return [say('silent')];
    }
    const right = q.right !== undefined && a === q.right;
    switch (q.id) {
      case 'madpiece':
      case 'madpiece2':
      case 'madreach':
      case 'madsquare':
      case 'madcount':
        // Right: the next one, at once.
        if (right) return [];
        this.provoke(4);
        return [say('madWrong')];
      case 'elo':
        return [say(a === 'low' ? 'eloLow' : a === 'mid' ? 'eloMid' : a === 'high' ? 'eloHigh' : 'eloDunno')];
      case 'goodbad':
      case 'goodbad2':
      case 'moves':
        if (a === 'dunno') {
          this.provoke(6);
          return [say('sureYouDo'), wait(700), this.ask({ id: 'goodbad2', line: { key: 'askGoodBadAgain' }, answers: [{ id: 'good', key: q.id === 'moves' ? 'goodMany' : 'good' }, { id: 'bad', key: q.id === 'moves' ? 'badMany' : 'badQuiet' }], patience: 4500 })];
        }
        if (a === 'bad') return this.saidBad();
        this.provoke(8);
        return [say(this.chance(0.5) ? 'martin' : 'separate')];
      case 'whybad':
        if (a === 'well') {
          this.vent();
          return [say('tedTalk')];
        }
        if (a === 'rush') return [this.ask({ id: 'rush', line: { key: 'askRush' }, answers: [{ id: 'rushing', key: 'rushing' }, { id: 'dragging', key: 'dragging' }], patience: 6000 })];
        return [say('whyWeak')];
      case 'rush':
        this.vent();
        return [say(a === 'rushing' ? 'rushed' : 'dragging')];
      case 'whyplay':
        if (a === 'purpose') {
          this.provoke(6);
          return [wait(400), say('sabotage')];
        }
        return [say(a === 'unseen' ? 'playUnseen' : 'playHope')];
      case 'talk': {
        const r = q.talk?.answers[Number(a)];
        if (!r) return [say('silent')];
        if (r.anger) this.provoke(r.anger);
        return [...speak(r.then, q.line.vars), ...(r.next ? [wait(300), this.talkAsk(r.next, q.line.vars)] : [])];
      }
      case 'shade':
        return [say(right ? 'shadeRight' : 'shadeWrong')];
      case 'left':
        return [say(right ? 'leftRight' : 'leftWrong', q.data)];
      case 'favorite':
        s.favorite = a as PieceType;
        return q.data?.[a] ? [{ do: 'mark', sq: String(q.data[a]) }, say('favoriteOn'), wait(700), { do: 'unmark' }] : [say('favoriteGone')];
      case 'choose':
        return [{ do: 'mark', sq: a }, say('chooseBoth'), wait(700), { do: 'unmark' }];
      case 'blink':
      case 'tiny':
      case 'scared':
        return this.trap(q.id, a);
      case 'erase':
        if (a === 'cheat') return [say('myBoard')];
        if (a === 'dunno') return [say('sureYouDo'), wait(900), this.askMoves()];
        return [wait(300), this.askMoves()];
      case 'who':
        return [say(a === 'me' ? 'whoMe' : a === 'nobody' ? 'whoNobody' : 'whoEngine')];
      case 'castle':
        return [say(a === 'king' ? 'castleKing' : 'castleMe')];
      case 'opening':
        if (!right) this.provoke(6);
        return [say(right ? 'openingRight' : 'openingWrong', q.data)];
      case 'piece':
        if (right) this.vent();
        else this.provoke(8);
        return [say(right ? 'pieceRight' : 'pieceWrong', q.data)];
      case 'square':
        if (!right) return [say('squareWrong', q.data)];
        return [this.askSquare('square2', String(q.data?.sq ?? ''))];
      case 'square2':
        return [say(right ? 'squareRight' : 'squareWrong', q.data)];
      case 'threat':
        return right ? [say('threatRight')] : [{ do: 'mark', sq: q.right! }, say('threatWrong'), wait(700), { do: 'unmark' }];
      case 'matein':
        return [say(right ? 'mateInRight' : 'mateInWrong', q.data)];
      case 'upset':
        if (a === 'yes') return this.sayIt();
        return [wait(700), this.ask({ id: 'care', line: { key: 'upsetNo' }, answers: [{ id: 'care', key: 'iCare' }, { id: 'dots', key: 'dots' }], patience: 6000 })];
      case 'care':
        // He does not wait for this one.
        this.vent();
        return [say('upsetUltimatum'), wait(650), say('upsetIcy'), wait(500), ...this.sayIt()];
      case 'say1':
        return [this.ask({ id: 'say2', line: { key: 'upsetAll' }, answers: [{ id: 'x', key: 'upset2' }], patience: 6000 })];
      case 'say2':
        return [this.ask({ id: 'say3', line: { key: 'upsetLouder' }, answers: [{ id: 'x', key: 'upset3' }], patience: 5000 })];
      case 'say3':
        return [this.ask({ id: 'say4', line: { key: 'upsetLoudest' }, answers: [{ id: 'x', key: 'upset4' }], patience: 5000 })];
      case 'say4':
        s.anger = Math.min(s.anger, 20);
        return [wait(1500), say('upsetEnd')];
      case 'continue':
        return [say(a === 'yes' ? 'continueYes' : 'continueNo')];
      case 'closer':
        return this.closer(a === 'yes');
      case 'stare':
        return [say(a === 'think' ? 'stareThink' : 'starePray')];
      case 'win':
        // He heard it. He asks again.
        return a === 'bad' ? [wait(900), say('winBad')] : [wait(1300), this.ask({ id: 'win2', line: { key: 'answerNow' }, answers: [{ id: 'bad', key: 'badQuiet' }], patience: 6000 })];
      case 'win2':
        return [wait(900), say('winBad')];
    }
  }

  /**
   * "Bad move." The first time in a game that is all he wanted to hear, and
   * it is the only time he says that line. After that he has other answers.
   */
  private saidBad(): Beat[] {
    this.vent();
    if (this.once('knowDifference')) return this.chance(0.7) ? [wait(250), say('knowDifference'), wait(500), say('sabotage')] : [wait(250), say('knowDifference')];
    if (!this.asked('whyplay')) return [wait(300), this.ask({ id: 'whyplay', line: { key: 'askWhyPlay' }, answers: [{ id: 'unseen', key: 'unseen' }, { id: 'hoping', key: 'hoping' }, { id: 'purpose', key: 'purposely' }], patience: 7000 })];
    return [wait(250), say('badAgain')];
  }

  private askMoves(): Beat {
    return this.ask({ id: 'moves', line: { key: 'askMoves' }, answers: [{ id: 'good', key: 'goodMany' }, { id: 'bad', key: 'badMany' }], patience: 6500 });
  }

  private sayIt(): Beat[] {
    return [this.ask({ id: 'say1', line: { key: 'upsetSay' }, answers: [{ id: 'x', key: 'upset1' }], patience: 6000 })];
  }

  private closer(came: boolean): Beat[] {
    const kind = this.pickScare(came ? ['maw', 'lunge'] : ['glass', 'pane']);
    return came ? [{ do: 'hush' }, wait(this.lull()), { do: 'scare', kind }, ...this.aftermath()] : [say('closerNo'), wait(1300), { do: 'scare', kind }, ...this.aftermath(800)];
  }

  /** Half of the time he does not say a word about it, and that is worse. */
  private aftermath(ms = 900): Beat[] {
    return this.chance(0.45) ? [wait(ms), say('afterScare')] : [wait(ms)];
  }

  /** The silence before it. Never the same length, so nobody can count along. */
  private lull(): number {
    return 1100 + this.rng() * 3200;
  }

  /** One more after the king is gone. Not every time, or it would be no surprise. */
  lastJump(allowed: boolean): boolean {
    return allowed && this.chance(0.65);
  }

  /** Questions that only keep the player's eyes on the screen until it is time. */
  private trap(id: 'blink' | 'tiny' | 'scared', a: string | null): Beat[] {
    const jump: Beat[] = [{ do: 'hush' }, wait(this.lull()), { do: 'scare', kind: this.pickScare(['maw']) }, ...this.aftermath()];
    if (id === 'blink') return [say(a === 'yes' ? 'blinked' : 'noBlink'), ...jump];
    if (id === 'tiny') return [say('tinyLook'), ...jump];
    return [say(a === 'yes' ? 'wasScared' : 'notScared'), ...jump];
  }

  /** A trap he has not used in this game, or nothing. */
  private setTrap(o: OwnMove): Beat[] {
    const s = this.state;
    const open = (['closer', 'blink', 'tiny', 'count'] as const).filter((k) => (k === 'count' ? !s.said.countUp : !this.asked(k)));
    if (!open.length) return [];
    s.lastScare = o.ply;
    const yesNo = (yes: AnswerKey, no: AnswerKey): Answer[] => [{ id: 'yes', key: yes }, { id: 'no', key: no }];
    switch (this.pick(open)) {
      case 'closer':
        return [wait(700), this.ask({ id: 'closer', line: { key: 'askCloser' }, answers: yesNo('closer', 'no'), patience: 9000 })];
      case 'blink':
        return [wait(700), this.ask({ id: 'blink', line: { key: 'askBlink' }, answers: yesNo('did', 'didNot'), patience: 5000 })];
      case 'tiny': {
        const free = SQUARES.filter((sq) => !parseFen(o.fen).board.has(sq));
        return [wait(500), this.ask({ id: 'tiny', line: { key: 'askTiny' }, mark: this.pick(free), answers: yesNo('seeIt', 'seeNot'), patience: 8000 })];
      }
      case 'count':
        this.once('countUp');
        // He never gets to three.
        return [wait(600), say('countUp'), wait(300 + this.rng() * 500), { do: 'scare', kind: this.pickScare(['maw']) }, ...this.aftermath()];
    }
  }

  // ------------------------------------------------------------------
  // Scares
  // ------------------------------------------------------------------

  private loud(): number {
    return this.state.scares.filter((x) => x !== 'eye' && x !== 'peek').length;
  }

  private mayScare(m: { ply: number; scares: boolean }): boolean {
    const s = this.state;
    return m.scares && m.ply >= 8 && this.loud() < MAX_SCARES && m.ply - s.lastScare >= SCARE_GAP;
  }

  private scare(m: { ply: number }, kinds: readonly Loud[]): Beat {
    this.state.lastScare = m.ply;
    return { do: 'scare', kind: this.pickScare(kinds) };
  }

  /**
   * One he has not used in this game, and out of those one of the ones the
   * player saw longest ago. So all of them get their turn. Only his mouth may
   * come back.
   */
  private pickScare(kinds: readonly Loud[]): Loud {
    const used = this.state.scares;
    const fresh = kinds.filter((k) => !used.includes(k));
    const open: Loud[] = fresh.length ? [...fresh] : ['maw'];
    const seen = memory().scares;
    const never = open.filter((k) => !seen.includes(k));
    open.sort((a, b) => seen.indexOf(a) - seen.indexOf(b));
    const kind = this.pick(never.length ? never : open.slice(0, Math.ceil(open.length / 2)));
    used.push(kind);
    sawScare(kind);
    return kind;
  }

  // ------------------------------------------------------------------
  // After his own move (the player to move: nothing here blocks the board)
  // ------------------------------------------------------------------

  afterMove(o: OwnMove): Beat[] {
    const s = this.state;
    const quiet = o.ply - s.lastTalk;
    const spoke = () => (s.lastTalk = o.ply);
    if (o.mateIn !== null) s.doom = 3;
    if (o.spared) {
      spoke();
      return [wait(400), say('spare')];
    }
    // He spoke a moment ago: the silence does the work.
    if (quiet < 2) return [];
    if (o.captured && o.captured === s.favorite) {
      // He asked for a reason.
      s.favorite = undefined;
      spoke();
      return [wait(500), say('tookFavorite', { piece: o.captured })];
    }
    if (o.captured === 'q') {
      spoke();
      return [wait(400), say('tookQueen')];
    }
    if (o.mateIn !== null && o.mateIn >= 2 && !this.asked('matein')) {
      spoke();
      const n = o.mateIn;
      const wrong = this.shuffle([n + 1, n + 2, n > 2 ? n - 1 : n + 3]).slice(0, 2);
      const answers = [n, ...wrong].sort((a, b) => a - b).map((x) => ({ id: String(x), text: String(x) }));
      return [wait(500), this.ask({ id: 'matein', line: { key: 'askMateIn' }, answers, right: String(n), patience: 9000, data: { n } })];
    }
    if (o.check && this.chance(0.6)) {
      spoke();
      return [say('giveCheck')];
    }
    if (s.doom >= 2 && !this.asked('upset') && quiet >= 4 && this.chance(0.4)) {
      spoke();
      return [wait(500), say('singleTear'), wait(300), say('rainbow'), wait(600), this.ask({ id: 'upset', line: { key: 'askUpset' }, answers: [{ id: 'yes', key: 'yes' }, { id: 'no', key: 'noQuiet' }], patience: 8000 })];
    }
    if (s.doom >= 1 && quiet >= 4 && this.mayScare(o) && this.chance(0.2)) {
      const trap = this.setTrap(o);
      if (trap.length) {
        spoke();
        return trap;
      }
    }
    // Out of nowhere, without a word before or after it.
    if (s.doom >= 1 && this.mayScare(o) && this.chance(0.05)) return [wait(this.lull()), this.scare(o, ['maw'])];
    const loose = hanging(o.fen, other(o.me));
    if (quiet >= 4 && loose.length && loose[0].gain >= 3 && this.asked('threat') < 2 && this.chance(0.45)) {
      spoke();
      return [wait(300), this.askThreat(o.fen, o.me, loose[0].sq)];
    }
    if (o.captured && VALUE[o.captured] >= 3 && quiet >= 4 && this.chance(0.45)) {
      spoke();
      const talk = this.chance(0.45) ? this.talk('took', o) : [];
      return talk.length ? talk : [say('tookPiece')];
    }
    if (s.doom === 3 && quiet >= 6 && this.asked('continue') < 2 && this.chance(0.35)) {
      spoke();
      return [wait(600), this.ask({ id: 'continue', line: { key: 'askContinue' }, answers: [{ id: 'yes', key: 'yes' }, { id: 'no', key: 'no' }], patience: 9000 })];
    }
    if (quiet >= 8 && this.chance(0.55)) {
      spoke();
      return this.smallTalk(o);
    }
    return [];
  }

  /** Nothing has happened for a while. A remark, a conversation or a bit of drill, whatever has not come up yet. */
  private smallTalk(o: OwnMove): Beat[] {
    const drill = this.chance(0.5) ? this.drill(o) : [];
    if (drill.length) return drill;
    const last = this.chance(0.6) ? this.talk('mine', { ...o, san: undefined }) : [];
    return last.length ? last : [say('cold')];
  }

  /** Questions about the board. */
  private drill(o: OwnMove): Beat[] {
    const board = parseFen(o.fen).board;
    const own = [...board].filter(([, p]) => p.color !== o.me && p.type !== 'k');
    const open = (['shade', 'left', 'favorite', 'choose'] as const).filter((id) => {
      if (this.asked(id)) return false;
      if (id === 'left') return own.length <= 11 && own.length >= 3;
      if (id === 'choose') return own.filter(([, p]) => p.type !== 'p').length >= 2;
      return true;
    });
    if (!open.length) return [];
    const id = this.pick(open);
    if (id === 'shade') {
      const sq = this.pick(SQUARES);
      const light = (sq.charCodeAt(0) - 97 + Number(sq[1])) % 2 === 0;
      return [wait(300), this.ask({ id, line: { key: 'askShade', vars: { sq } }, answers: [{ id: 'light', key: 'light' }, { id: 'dark', key: 'dark' }], right: light ? 'light' : 'dark', patience: 7000 })];
    }
    if (id === 'left') {
      const n = own.length;
      const answers = this.shuffle([n, n + 1, n - 1]).map((x) => ({ id: String(x), text: String(x) }));
      return [wait(300), this.ask({ id, line: { key: 'askLeft' }, answers, right: String(n), patience: 9000, data: { left: n, less: n - 1 } })];
    }
    if (id === 'favorite') {
      const data: Record<string, string> = {};
      for (const [sq, p] of own) data[p.type] = sq;
      return [wait(300), this.ask({ id, line: { key: 'askFavorite' }, answers: (['n', 'b', 'r', 'q'] as PieceType[]).map((t) => ({ id: t, piece: t })), patience: 9000, data })];
    }
    const two = this.shuffle(own.filter(([, p]) => p.type !== 'p')).slice(0, 2);
    return [wait(300), this.ask({ id, line: { key: 'askChoose' }, answers: two.map(([sq, p]) => ({ id: sq, text: sq, piece: p.type })), patience: 9000 })];
  }

  private askThreat(fen: string, me: Color, sq: string): Beat {
    const board = parseFen(fen).board;
    const player = other(me);
    const type = board.get(sq)!.type;
    // The piece itself, and two of the player's others that are standing safe.
    const rest = [...board].filter(([s, p]) => p.color === player && s !== sq && p.type !== 'k' && !attackersOf(board, s, me).length);
    const picks = this.shuffle(rest).slice(0, 2);
    const answers = this.shuffle([[sq, { type }] as const, ...picks.map(([s, p]) => [s, { type: p.type }] as const)]).map(([s, p]) => ({ id: s, text: s, piece: p.type }));
    return this.ask({ id: 'threat', line: { key: 'askThreat' }, answers, right: sq, patience: 9000 });
  }

  /**
   * With a mate on the board he may play another move that also mates, to
   * watch. `mates` holds the mate distances of the engine's lines, best first
   * (null: that line is no mate for him). Returns the line to play.
   */
  chooseLine(mates: (number | null)[]): { index: number; spared: boolean } {
    const s = this.state;
    if (mates.length < 2 || mates[0] === null || s.spared >= MAX_SPARED || !this.chance(0.5)) return { index: 0, spared: false };
    const alt = mates.findIndex((n, i) => i > 0 && n !== null && n > mates[0]! && n <= 8);
    if (alt < 0) return { index: 0, spared: false };
    s.spared++;
    return { index: alt, spared: true };
  }

  // ------------------------------------------------------------------
  // The player's side of the clock
  // ------------------------------------------------------------------

  /** The player has been thinking for a while. `step` counts the times this turn. */
  idle(i: { step: number; ply: number; timed: boolean; scares: boolean; fen?: string; me?: Color; name?: string; time?: [number, number] }): Beat[] {
    const s = this.state;
    if (s.idles >= 9) return [];
    s.idles++;
    s.lastTalk = i.ply;
    this.provoke(3);
    const talk = () => (i.fen && i.me ? this.talk('idle', { ...i, fen: i.fen, me: i.me }) : []);
    if (i.step === 0) {
      const t = this.chance(0.45) ? talk() : [];
      if (t.length) return t;
      if (this.asked('stare') < 1 && this.chance(0.5)) return [this.ask({ id: 'stare', line: { key: 'askStare' }, answers: [{ id: 'think', key: 'thinking' }, { id: 'pray', key: 'praying' }], patience: 8000 })];
      return [say(i.timed && this.chance(0.6) ? 'clockRuns' : 'waiting')];
    }
    if (i.step === 1) {
      if (s.doom >= 1 && i.scares && s.scares.filter((x) => x === 'peek').length < 2) {
        s.scares.push('peek');
        return [{ do: 'scare', kind: 'peek' }, wait(600), say('behindYou')];
      }
      const t = this.chance(0.5) ? talk() : [];
      return t.length ? t : [say('waiting')];
    }
    // Long gone from the screen, perhaps. That is when it works best.
    if (s.doom >= 1 && this.mayScare(i)) return [say('behindYou'), wait(this.lull()), this.scare(i, ['maw']), ...this.aftermath()];
    return [say('behindYou')];
  }

  /** The player moved while he was waiting for an answer. */
  ignoredQuestion(q: Question): void {
    // The quiet ones he lets go.
    if (!['elo', 'closer', 'continue', 'talk', 'favorite', 'choose', 'blink', 'tiny', 'scared'].includes(q.id)) this.state.ignored = true;
  }

  denied(what: 'takeback' | 'draw'): Beat[] {
    this.state.denied++;
    this.provoke(10);
    return [say(what === 'takeback' ? 'noTakeback' : 'noDraw')];
  }

  // ------------------------------------------------------------------
  // The end
  // ------------------------------------------------------------------

  /** His last words. `playerWon` is rare; he does not take it well. */
  ending(e: { reason: string; playerWon: boolean; draw: boolean; name: string }): Beat[] {
    if (e.playerWon) {
      return [wait(1200), this.ask({ id: 'win', line: { key: 'askWin' }, answers: [{ id: 'good', key: 'good' }, { id: 'dots', key: 'dots' }, { id: 'bad', key: 'bad' }], patience: 8000 })];
    }
    if (e.draw) return e.reason === 'stalemate' ? [say('endStalemate'), wait(500), say('endRook')] : [say('endDraw')];
    if (e.reason === 'timeout') return [say('endTime'), wait(500), say('endMate', { name: e.name })];
    if (e.reason === 'resign') return [say('endResign'), wait(500), say('endMate', { name: e.name })];
    return [say('endMate', { name: e.name })];
  }
}
