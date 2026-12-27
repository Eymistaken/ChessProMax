/**
 * Runs the Evil Gotham opponent: the brain (evil/brain.ts) decides, this
 * plays it out with his face and bubble (evil/panel.ts), the dark, the laser
 * and the scares (evil/scene.ts), on the game the app holds (EvilHost).
 *
 * Two kinds of scripts run here. Before his move the game waits for him (his
 * clock is held). In the player's time nothing blocks: the player may move
 * right over a question, and he will remember it.
 */

import { Chess } from 'chess.js';
import type { Color, EngineLine, PieceType } from '../analysis/types.ts';
import type { Game, PlyRecord } from '../core/game.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { audio } from '../audio/audio.ts';
import type { BoardView, PieceView } from '../render/board.ts';
import type { Stage } from '../render/stage.ts';
import type { Fx } from '../fx/kit.ts';
import { clock, E } from '../fx/tween.ts';
import { trOpening } from '../gpt/lines.ts';
import { EvilBrain, restoreEvil, type Answer, type Beat, type LaserPlan, type Moment, type Question, type Show } from './brain.ts';
import { hitFx, LASER_RED } from './laser.ts';
import { answerLabel, pieceLabel, speak, type Face, type Lang, type LineKey } from './lines.ts';
import { memory, newGame } from './memory.ts';
import { EvilPanel } from './panel.ts';
import { mateFor, sameAgain } from './rules.ts';
import { EvilScene } from './scene.ts';

/** What the mode needs from the app. */
export interface EvilHost {
  stage: Stage;
  board(): BoardView;
  fx(): Fx;
  /** The game is on the screen and still running. */
  live(g: Game): boolean;
  /** It is on the screen (over or not). */
  shown(g: Game): boolean;
  /** Something else has the board: an animation, a dialog, a pause. */
  busy(g: Game): boolean;
  /** The game stands still: paused, or a dialog is open. */
  held(g: Game): boolean;
  /** Runs after everything queued on the board. */
  queue(fn: () => Promise<void>): Promise<void>;
  /** The dark world on or off (season, music, backdrop). */
  world(on: boolean): void;
  thinking(on: boolean): void;
  /** Slams the eval bar his way. */
  slam(): void;
  lines(g: Game, o: { multiPv: number }): Promise<EngineLine[] | null>;
  move(m: { from: string; to: string; promotion?: PieceType }): Promise<void>;
  /** Writes a laser move into the game; `shoot` is its animation. */
  laser(g: Game, plan: LaserPlan, shoot: () => Promise<void>): Promise<void>;
  /** Takes the last ply back and shows the board as it was. */
  undo(g: Game): void;
  /** Brings the board back to the game's position. */
  restore(g: Game): void;
  clearBadge(): void;
  /** His scene has the board: no browsing, no premoves, nothing in hand until he gives it back. */
  take(on: boolean): void;
  /** Paints the board from the game: pieces, last move, check, badge, premove. */
  repaint(g: Game): void;
  persist(): void;
}

type Alive = () => boolean;

/** One shot of a salvo: the square, and what is different on the board once it hits. */
interface Shot {
  sq: string;
  hit?: () => void;
}

/** From one shot of a salvo to the next (ms). The meme fires twelve a second. */
const RATE = 78;

const now = (): [number, number] => [new Date().getHours(), new Date().getMinutes()];

export class EvilMode {
  readonly panel = new EvilPanel();
  readonly scene: EvilScene;
  private brain: EvilBrain | null = null;
  private game: Game | null = null;
  /** Bumped by every new game. */
  private epoch = 0;
  /** Bumped whenever a script in the player's time must end. */
  private run = 0;
  private turning = false;
  private retry = { ply: -1, n: 0 };
  /** The player's ply he has already answered to. */
  private seen: PlyRecord | null = null;
  private greeting: Promise<void> | null = null;
  private open: Question | null = null;
  private quit = false;
  /** How often his mouth was something else for a moment in this game. */
  private glimpses = 0;

  constructor(private host: EvilHost) {
    this.scene = new EvilScene(host.stage);
    this.panel.onShout = () => {
      audio.play('evil-hit', { gain: this.scene.safe ? 0.25 : 0.6 });
      if (!this.scene.safe) host.fx().shake(0.22);
    };
    this.panel.onFace = (f) => this.scene.faceSound(f);
  }

  /** The current game has him in it. */
  get on(): boolean {
    return !!this.brain;
  }

  /** A new game with him, or one without (null). */
  setup(g: Game | null): void {
    this.epoch++;
    this.run++;
    this.turning = false;
    this.greeting = null;
    this.open = null;
    this.seen = null;
    this.quit = false;
    this.glimpses = 0;
    this.retry = { ply: -1, n: 0 };
    this.panel.reset();
    this.game = g;
    if (!g) {
      this.brain = null;
      this.panel.show(false);
      return;
    }
    this.brain = new EvilBrain(restoreEvil(g.evilState));
    g.evilState = this.brain.state;
    this.panel.load();
    this.scene.preload();
  }

  private get lang(): Lang {
    return settings.get().lang;
  }

  /** The name the player typed in, or '' ("You" is only the app's stand-in): then he uses no name at all. */
  private name(g: Game): string {
    const n = g.names[g.aiColor === 'w' ? 'b' : 'w'].trim();
    return /^(sen|you)$/i.test(n) ? '' : n;
  }

  private get scares(): boolean {
    return settings.get().evilScares;
  }

  /** A pause that stands still while the game does. */
  private async sleep(ms: number, alive: Alive): Promise<void> {
    let left = ms;
    let last = performance.now();
    while (left > 0 && alive()) {
      await new Promise((r) => setTimeout(r, Math.min(60, Math.max(4, left))));
      const now = performance.now();
      if (!this.game || !this.host.held(this.game)) left -= now - last;
      last = now;
    }
  }

  /** Waits until nothing else moves on the board. */
  private async free(g: Game, alive: Alive): Promise<boolean> {
    while (alive() && this.host.busy(g)) await new Promise((r) => setTimeout(r, 70));
    return alive();
  }

  // ------------------------------------------------------------------
  // He appears
  // ------------------------------------------------------------------

  /**
   * The start: the game looks as always, then the music dies, the light goes
   * out, and when it is back he sits there.
   */
  async intro(g: Game, again: boolean): Promise<void> {
    const epoch = this.epoch;
    const alive = () => epoch === this.epoch && this.host.live(g);
    const skip = () => (this.quit = true);
    window.addEventListener('pointerdown', skip);
    const wait = async (ms: number) => {
      const end = performance.now() + ms;
      while (performance.now() < end && alive() && !this.quit) await new Promise((r) => setTimeout(r, 40));
    };
    this.quit = false;
    try {
      this.scene.enter();
      await wait(again ? 500 : 1300);
      if (!alive()) return;
      audio.play('evil-lights', { gain: 0.8 });
      this.scene.cutBlack(true);
      if (this.scene.safe) await wait(360);
      this.host.world(true);
      this.panel.show(false);
      await wait(again ? 500 : 1500);
      if (!alive()) return;
      this.appear();
      this.host.slam();
      this.scene.cutBlack(false);
      await wait(again ? 200 : 500);
    } finally {
      window.removeEventListener('pointerdown', skip);
      this.quit = false;
      if (epoch === this.epoch && this.scene.active) this.scene.cutBlack(false);
    }
  }

  /** The dark world with him in it, at once (a saved game, the way back from the highlights). */
  appear(): void {
    if (!this.brain) return;
    this.scene.enter();
    this.host.world(true);
    this.panel.show(true);
    this.scene.dark(this.brain.darkness, { instant: true });
    this.panel.settle(this.brain.darkness);
    if (!this.game?.result) this.scene.startSound();
  }

  /** The light goes down with the game, and his face with the light. */
  private darken(level: number): void {
    this.scene.dark(level, { flicker: true });
    this.panel.settle(level);
  }

  /** A saved game goes on (the sound could not start before the first tap). */
  resume(g: Game): void {
    this.scene.stopHum(0);
    this.scene.startSound(true);
    this.greet(g, 'resume');
  }

  /** The way out: the lights are on again. */
  disappear(): void {
    this.run++;
    this.scene.leave();
    this.host.world(false);
  }

  /** His first words (he asks, but the player may simply move). */
  greet(g: Game, how: 'first' | 'again' | 'resume'): void {
    const brain = this.brain;
    if (!brain) return;
    // He remembers whoever has been here before, also from another day.
    const known = memory().games > 0;
    if (how !== 'resume') newGame();
    const beats = brain.greet(this.name(g), how === 'first' && known ? 'again' : how, { fen: g.fen, me: g.aiColor!, time: now() });
    g.holdClock();
    const p = this.playerTime(g, beats, { greeting: true });
    this.greeting = p;
    void p.finally(() => {
      g.releaseClock();
      if (this.greeting === p) this.greeting = null;
      this.host.persist();
    });
  }

  // ------------------------------------------------------------------
  // Scripts
  // ------------------------------------------------------------------

  private async play(beats: Beat[], alive: Alive): Promise<void> {
    try {
      await this.playBeats([...beats], alive);
    } finally {
      this.scene.hush(false);
    }
  }

  private async playBeats(list: Beat[], alive: Alive): Promise<void> {
    const brain = this.brain;
    while (list.length && alive() && brain) {
      const b = list.shift()!;
      switch (b.do) {
        case 'wait':
          await this.sleep(b.ms / this.panel.speed, alive);
          break;
        case 'face':
          this.panel.setFace(b.face);
          break;
        case 'dark':
          this.darken(b.level);
          break;
        case 'mark':
          this.scene.mark(b.sq);
          break;
        case 'unmark':
          this.scene.unmark();
          break;
        case 'hush':
          this.scene.hush(true);
          break;
        case 'murmur':
          this.scene.murmur();
          break;
        case 'scare':
          await this.scene.scare(b.kind);
          break;
        case 'mad':
          if (this.game) await this.madness(this.game, b.sq, b.shows, alive);
          break;
        case 'say':
          if (b.line.key === 'behindYou') this.scene.murmur();
          await this.panel.say(speak(b.line, this.lang), { hold: list[0]?.do === 'wait' || list[0]?.do === 'ask' ? 420 : undefined });
          break;
        case 'ask': {
          const a = await this.ask(b.q, alive);
          if (a === undefined || !alive()) return;
          list.unshift(...brain.answered(b.q, a));
          this.darken(brain.darkness);
          this.host.persist();
          break;
        }
      }
    }
  }

  private label(a: Answer): string {
    const lang = this.lang;
    if (a.label) return a.label[lang === 'tr' ? 0 : 1];
    if (a.key) return answerLabel(a.key, lang);
    if (a.opening) return trOpening(a.opening, lang);
    if (a.piece) return a.text ? `${pieceLabel(a.piece, lang)} · ${a.text}` : pieceLabel(a.piece, lang);
    return a.text ?? a.id;
  }

  /** The answer's id, null when he waited in vain, undefined when the game moved on. */
  private async ask(q: Question, alive: Alive): Promise<string | null | undefined> {
    const panel = this.panel;
    const line = speak(q.line, this.lang);
    this.open = q;
    if (q.mark) {
      this.shootAt(q.mark, 90, 0.7);
      this.scene.mark(q.mark);
    }
    try {
      if (q.id === 'closer') audio.play('evil-breath', { gain: 0.9 });
      await panel.say(line, { hold: 60 });
      if (!alive()) return undefined;
      const picked = panel.ask(q.answers.map((a) => ({ id: a.id, label: this.label(a) })), q.id, q.patience);
      const LATE = Symbol('late');
      const first = await Promise.race([picked, this.sleep(q.patience, alive).then(() => LATE)]);
      if (!alive()) return undefined;
      if (typeof first === 'string') return this.settle(first, alive);
      // Some questions he does not have to repeat.
      if (first === LATE && q.id !== 'closer' && !q.once) {
        const second = 3800;
        panel.wait(second);
        void panel.say(speak({ key: 'answerNow' }, this.lang), { hold: 0, over: line.text }).then(() => alive() && this.open === q && panel.wait(second));
        const again = await Promise.race([picked, this.sleep(second, alive).then(() => LATE)]);
        if (!alive()) return undefined;
        if (typeof again === 'string') return this.settle(again, alive);
      }
      return null;
    } finally {
      if (this.open === q) this.open = null;
      if (q.mark) this.scene.unmark();
      if (alive()) panel.closeAnswers();
    }
  }

  /** The chosen answer stays in view for a moment. */
  private async settle(a: string, alive: Alive): Promise<string | undefined> {
    this.open = null;
    this.panel.relax();
    await this.sleep(380, alive);
    return alive() ? a : undefined;
  }

  /** A script while the player thinks. Ends when the player moves; then he waits, and gets impatient. */
  private async playerTime(g: Game, beats: Beat[], o: { greeting?: boolean } = {}): Promise<void> {
    const run = ++this.run;
    this.panel.cancel();
    const ply = g.plies.length;
    const alive = () => this.run === run && this.host.live(g) && g.plies.length === ply;
    this.panel.speed = this.hurry(g, g.turn) ? 1.6 : 1;
    if (!(await this.free(g, alive))) return;
    if (!o.greeting && g.turn === g.aiColor) return;
    await this.play(beats, alive);
    if (!alive() || g.turn === g.aiColor) return;
    // Not awaited by the greeting: the clocks start now.
    void this.impatience(g, alive);
  }

  private async impatience(g: Game, alive: Alive): Promise<void> {
    const base = g.isTimed && g.tc ? Math.max(12_000, Math.min(45_000, g.tc.initialMs / 14)) : 45_000;
    for (let step = 0; step < 3; step++) {
      const ms = base * (step === 0 ? 1 : 1.3);
      // The player looks at the board for a while. When they look back, his face is a little different.
      await this.sleep(ms * 0.6, alive);
      if (alive() && !this.open) {
        this.panel.creep();
        void this.glimpse(alive);
      }
      await this.sleep(ms * 0.4, alive);
      if (!alive() || !(await this.free(g, alive)) || !this.brain) return;
      await this.play(this.brain.idle({ step, ply: g.plies.length, timed: g.isTimed, scares: this.scares, fen: g.fen, me: g.aiColor!, name: this.name(g), time: now() }), alive);
    }
  }

  /** Late in a lost game, while the player looks at the board: for a blink of an eye that is not his mouth. */
  private async glimpse(alive: Alive): Promise<void> {
    if (!this.scares || this.scene.safe || !this.brain || this.brain.darkness < 2 || this.glimpses >= 2 || Math.random() < 0.4) return;
    this.glimpses++;
    await this.sleep(1500 + Math.random() * 6000, alive);
    if (alive() && !this.open) this.panel.glimpse(70);
  }

  private hurry(g: Game, c: Color): boolean {
    return g.isTimed && g.timeLeft(c) < 40_000;
  }

  /** The player moved: whatever he was saying in their time is cut off. */
  playerMoved(): void {
    if (this.open) this.brain?.ignoredQuestion(this.open);
    this.open = null;
    this.run++;
    this.panel.cancel();
    // What he said last is over with the move: silence until he has something new to say.
    void this.panel.say(null);
    this.panel.relax();
    this.scene.unmark();
  }

  /** A takeback or a draw offer: refused. */
  denied(g: Game, what: 'takeback' | 'draw'): void {
    if (this.brain) void this.playerTime(g, this.brain.denied(what));
  }

  // ------------------------------------------------------------------
  // His turn
  // ------------------------------------------------------------------

  async turn(g: Game): Promise<void> {
    const brain = this.brain;
    if (!brain || this.turning) return;
    const epoch = this.epoch;
    this.turning = true;
    try {
      await this.turnInner(g, brain);
    } catch (err) {
      console.error('[evil]', err);
    } finally {
      if (this.epoch === epoch) {
        this.turning = false;
        this.host.thinking(false);
      }
    }
    // A turn that ended without a move is picked up again, a few times at most.
    if (this.epoch !== epoch || !this.host.live(g) || g.aiColor !== g.turn) return;
    const ply = g.plies.length;
    this.retry = this.retry.ply === ply ? { ply, n: this.retry.n + 1 } : { ply, n: 0 };
    if (this.retry.n < 4) window.setTimeout(() => this.epoch === epoch && this.host.live(g) && g.aiColor === g.turn && void this.turn(g), 350);
  }

  private async turnInner(g: Game, brain: EvilBrain): Promise<void> {
    const me = g.aiColor!;
    const ply = g.plies.length;
    const epoch = this.epoch;
    const alive = () => epoch === this.epoch && this.host.live(g) && g.plies.length === ply && g.aiColor === g.turn;
    if (this.greeting) await this.greeting;
    if (!(await this.free(g, alive))) return;
    this.run++;
    this.panel.speed = this.hurry(g, me) ? 1.8 : 1;
    const started = performance.now();
    this.host.thinking(true);
    const early = ply < 8;
    const last = g.plies[ply - 1];
    const known = mateFor(last?.verdict?.evalAfter, me);
    const search = this.host.lines(g, { multiPv: early || known !== null ? 4 : 1 });

    if (last && last.color !== me && this.seen !== last) {
      this.seen = last;
      const r = brain.react(this.moment(g, last, me));
      this.host.persist();
      g.holdClock();
      try {
        await this.play(r.before, alive);
        if (!alive()) return;
        if (r.move === 'takeback') {
          await this.takeBack(g, last, alive);
          if (epoch !== this.epoch || !this.host.live(g)) return;
          this.host.persist();
          void this.playerTime(g, r.after);
          return;
        }
        if (r.move === 'laser' && r.laser) {
          await this.laserMove(g, r.laser);
          this.host.persist();
          if (epoch === this.epoch && this.host.live(g)) void this.playerTime(g, r.after);
          return;
        }
      } finally {
        g.releaseClock();
      }
    }

    const lines = await search;
    if (!alive()) return;
    const pick = this.choose(brain, g, lines, early);
    // Never at once: he lets the player look at their move first.
    await this.sleep(Math.max(0, (this.hurry(g, me) ? 150 : 700) - (performance.now() - started)), alive);
    if (!(await this.free(g, alive))) return;
    const m = pick?.move ?? fallbackMove(g.fen);
    if (!m) return;
    await this.host.move(m);
    const own = g.plies[ply];
    if (epoch !== this.epoch || !own || !this.host.live(g)) return;
    const mateIn = pick?.mate ? pick.mate - 1 : null;
    const beats = brain.afterMove({
      fen: g.fen,
      ply: g.plies.length,
      me,
      name: this.name(g),
      san: own.san,
      piece: own.piece,
      captured: own.captured,
      check: own.san.includes('+'),
      mateIn: mateIn || null,
      spared: !!pick?.spared,
      to: own.to,
      scares: this.scares,
      time: now(),
    });
    this.darken(brain.darkness);
    this.host.persist();
    void this.playerTime(g, beats);
  }

  private moment(g: Game, p: PlyRecord, me: Color): Moment {
    const v = p.verdict && p.verdict.basis !== 'none' ? p.verdict : null;
    return {
      fenBefore: p.fenBefore,
      fen: g.fen,
      ply: g.plies.length,
      me,
      name: this.name(g),
      san: p.san,
      uci: p.uci,
      piece: p.piece,
      to: p.to,
      captured: p.captured,
      castled: p.san.startsWith('O-O'),
      check: /[+#]$/.test(p.san),
      cls: v ? v.classification : null,
      winBefore: v ? v.winBefore : null,
      winAfter: v ? v.winAfter : null,
      mateIn: mateFor(v?.evalAfter, me),
      opening: v?.opening?.name.split(':')[0],
      sameAgain: sameAgain(g.plies),
      scares: this.scares,
      time: now(),
    };
  }

  /** The engine's first choice, except for some variety in the opening and a mate he lets go to watch. */
  private choose(brain: EvilBrain, g: Game, lines: EngineLine[] | null, early: boolean): { move: { from: string; to: string; promotion?: PieceType }; mate: number | null; spared: boolean } | null {
    const legal = new Chess(g.fen).moves({ verbose: true });
    const ok = (lines ?? []).filter((l) => legal.some((m) => m.from === l.uci.slice(0, 2) && m.to === l.uci.slice(2, 4)));
    if (!ok.length) return null;
    const me = g.aiColor!;
    const mates = ok.map((l) => mateFor(l.score, me));
    let i = 0;
    let spared = false;
    if (mates[0] !== null) ({ index: i, spared } = brain.chooseLine(mates));
    else if (early) {
      const cp = (l: EngineLine) => ('cp' in l.score ? (me === 'w' ? l.score.cp : -l.score.cp) : -9999);
      const close = ok.filter((l) => cp(ok[0]) - cp(l) <= 22);
      i = ok.indexOf(close[Math.floor(Math.random() * close.length)]);
    }
    const u = ok[i].uci;
    return { move: { from: u.slice(0, 2), to: u.slice(2, 4), promotion: (u[4] as PieceType | undefined) || undefined }, mate: mates[i], spared };
  }

  // ------------------------------------------------------------------
  // The laser
  // ------------------------------------------------------------------

  private shootAt(sq: string, ms: number, power: number): void {
    this.panel.wake();
    const eyes = this.panel.eyes() ?? this.scene.fallbackEyes();
    this.scene.beam(eyes, this.scene.squarePoint(sq), ms, power);
    audio.play('evil-laser', { gain: 0.45 + 0.35 * power });
  }

  /** One shot: the eyes light up, the beams hit, and `onHit` changes the board in the same frame. */
  private async shot(sq: string, power: number, onHit: () => void, face: Face = 'lamps'): Promise<void> {
    this.panel.wake();
    this.panel.setFace(face);
    this.panel.charge(true);
    await new Promise((r) => setTimeout(r, 70));
    this.shootAt(sq, power > 1 ? 220 : 90, power);
    if (power > 1) audio.play('evil-blast', { gain: this.scene.safe ? 0.25 : 0.6 });
    onHit();
    hitFx(this.host.fx(), sq, power);
    await new Promise((r) => setTimeout(r, power > 1 ? 240 : 80));
    this.panel.charge(false);
  }

  /** A salvo: one shot after the other, and the next one before the last one has faded. It gets faster. */
  private async salvo(shots: Shot[], alive: Alive, face: Face = 'lamps'): Promise<void> {
    const many = shots.length > 6;
    this.panel.wake();
    this.panel.setFace(face);
    this.panel.charge(true);
    await new Promise((r) => setTimeout(r, 70));
    const end = many ? RATE * 0.5 : RATE * 0.9;
    let at = performance.now();
    for (const [i, s] of shots.entries()) {
      // The board belongs to another game by now.
      if (!alive()) break;
      this.shootAt(s.sq, 80, many ? 0.8 : 1);
      s.hit?.();
      hitFx(this.host.fx(), s.sq, many ? 0.5 : 0.8);
      // By the clock: a slow frame does not slow him down.
      at += this.scene.safe ? 340 : RATE + (end - RATE) * (i / shots.length);
      await new Promise((r) => setTimeout(r, Math.max(0, at - performance.now())));
    }
    this.panel.charge(false);
  }

  /**
   * He burns the player's move off the board and puts everything back. Each
   * time he does it he also takes more of the other pieces off and writes them
   * back where they were, only because he can.
   */
  private async takeBack(g: Game, p: PlyRecord, alive: Alive): Promise<void> {
    const mine: Color = p.color === 'w' ? 'b' : 'w';
    const nth = this.brain?.state.undone.length ?? 1;
    await this.host.queue(async () => {
      if (!alive()) return;
      const board = this.host.board();
      this.host.clearBadge();
      const extra = this.scene.safe ? 0 : [2, 5, 9, 16][Math.min(3, nth - 1)];
      const others = [...board.pieces]
        .filter(([sq, v]) => sq !== p.to && v.color === p.color && v.type !== 'k')
        .map(([sq, v]) => ({ sq, type: v.type }))
        .sort(() => Math.random() - 0.5)
        .slice(0, extra);
      const gone = (sq: string): Shot => ({ sq, hit: () => board.detach(sq)?.destroy() });
      const back = (sq: string, color: Color, type: PieceType): Shot => ({ sq, hit: () => void (board.pieceAt(sq) ?? board.addPiece(sq, color, type)) });
      const shots: Shot[] = [gone(p.to), ...others.map((o) => gone(o.sq))];
      others.sort(() => Math.random() - 0.5);
      shots.push(...others.map((o) => back(o.sq, p.color, o.type)));
      if (p.captured) {
        const ep = p.piece === 'p' && !new Chess(p.fenBefore).get(p.to as Parameters<Chess['get']>[0]);
        shots.push(back(ep ? p.to[0] + p.from[1] : p.to, mine, p.captured));
      }
      shots.push(back(p.from, p.color, p.promotion ? 'p' : p.piece));
      await this.salvo(shots, alive);
      await new Promise((r) => setTimeout(r, 90));
    });
    if (alive()) this.host.undo(g);
  }

  /** The laser is his move: a few shots into the square, and the last one changes the board. */
  private async laserMove(g: Game, plan: LaserPlan): Promise<void> {
    await this.host.laser(g, plan, async () => {
      const board = this.host.board();
      this.scene.mark(plan.sq);
      await new Promise((r) => setTimeout(r, 160));
      if (!this.scene.safe) await this.salvo([{ sq: plan.sq }, { sq: plan.sq }, { sq: plan.sq }], () => this.host.live(g));
      await this.shot(plan.sq, plan.kind === 'erase' ? 1.9 : 1.2, () => {
        if (plan.kind === 'erase') board.detach(plan.sq)?.destroy();
        else if (!board.pieceAt(plan.sq)) board.addPiece(plan.sq, plan.color, plan.piece);
      });
      this.scene.unmark();
      this.panel.relax();
    });
  }

  // ------------------------------------------------------------------
  // He loses his mind
  // ------------------------------------------------------------------

  /**
   * He wipes the board clean, asks what a pawn is, and then everything is back
   * exactly as it was. Only the picture changes: the game (position, moves,
   * clocks) is never touched, so however the scene ends, the board is painted
   * from the game again.
   */
  private async madness(g: Game, at: string, shows: Show[], alive: Alive): Promise<void> {
    const { host, panel, scene } = this;
    const speed = panel.speed;
    let back = false;
    host.take(true);
    try {
      await host.queue(async () => {
        if (!alive()) return;
        panel.speed = Math.max(speed, 1.4);
        back = await this.lesson(g, at, shows, alive);
      });
    } finally {
      panel.speed = speed;
      scene.hush(false);
      scene.unmark();
      scene.hands(false);
      host.take(false);
      if (!back && host.shown(g)) host.repaint(g);
    }
    if (alive()) await this.playBeats([{ do: 'dark', level: this.brain?.darkness ?? 1 }, { do: 'say', line: { key: 'madBack' } }], alive);
  }

  /** True once every piece is back where it was. */
  private async lesson(g: Game, at: string, shows: Show[], alive: Alive): Promise<boolean> {
    const { host, panel, scene } = this;
    const brain = this.brain!;
    const board = host.board();
    const say = (key: LineKey) => panel.say(speak({ key }, this.lang), { hold: 60 });
    const c = host.fx().center(at);
    const far = (sq: string) => {
      const p = host.fx().center(sq);
      return Math.hypot(p.x - c.x, p.y - c.y) / host.fx().sq;
    };

    this.darken(3);
    panel.setFace('mad');
    await say('madStart');
    if (!alive()) return false;
    // From the square of that move outward, until nothing is left.
    const order = [...board.pieces.keys()].sort((a, b) => far(a) - far(b));
    host.clearBadge();
    board.setLastMove(null);
    board.setCheck(null);
    if (scene.safe) await this.fadeAll(board, 0, 900);
    else await this.salvo(order.map((sq) => ({ sq, hit: () => board.detach(sq)?.destroy({ children: true }) })), alive, 'mad');
    if (!alive()) return false;
    for (const sq of [...board.pieces.keys()]) board.detach(sq)?.destroy({ children: true });

    // Nothing. Only the hands that hold the board.
    scene.hush(true);
    await this.sleep(380, alive);
    scene.hands(true);
    await this.sleep(520, alive);
    if (!alive()) return false;
    scene.hush(false);
    await say('madClean');
    await this.sleep(160, alive);

    let right = 0;
    let silent = false;
    for (const s of shows) {
      if (!alive()) return false;
      const gone = s.piece ? this.exhibit(s.sq, s.piece.color, s.piece.type) : null;
      const a = await this.ask(s.q, alive);
      if (a === undefined || !alive()) return false;
      if (a !== null && a === s.q.right) right++;
      await this.playBeats(brain.answered(s.q, a), alive);
      if (!alive()) return false;
      gone?.();
      silent = a === null;
      if (silent) break;
      await this.sleep(gone ? 240 : 60, alive);
    }
    if (!silent) await this.playBeats(brain.lessonOver(right, shows.length), alive);
    if (!alive()) return false;

    // One blast where it all began, and the position is back.
    scene.mark(at);
    if (scene.safe) {
      scene.hands(false);
      host.repaint(g);
      for (const v of board.pieces.values()) v.alpha = 0;
      await this.fadeAll(board, 1, 900);
      return true;
    }
    panel.setFace('lamps');
    panel.charge(true);
    audio.play('reverse', { gain: 0.6, hitIn: 620 });
    void host.fx().gather(c, [0xffffff, 0xff6a4d, LASER_RED], 620, 4);
    await this.sleep(550, alive);
    if (!alive()) return false;
    await this.shot(at, 1.9, () => {
      scene.unmark();
      scene.hands(false);
      host.repaint(g);
      void host.fx().shockwave(c, { amplitude: host.fx().sq * 0.35, dur: 700 });
      void this.arrive(board, at, far);
    });
    return true;
  }

  /** The pieces come back with the wave: the nearer to the blast, the sooner. */
  private async arrive(board: BoardView, at: string, far: (sq: string) => number): Promise<void> {
    const all = [...board.pieces].map(([sq, v]) => ({ v, d: sq === at ? 0 : far(sq) }));
    const reach = Math.max(1, ...all.map((x) => x.d));
    const show = (k: number) => {
      for (const { v, d } of all) {
        if (v.destroyed) continue;
        const own = Math.max(0, Math.min(1, k * 2 - d / reach));
        v.visible = own > 0;
        v.scale.set(1 + 0.45 * (1 - E.outCubic(own)));
      }
    };
    show(0.02);
    await clock.anim(420, show, E.linear, { scaled: false });
    show(1);
  }

  private async fadeAll(board: BoardView, to: number, ms: number): Promise<void> {
    const all = [...board.pieces.values()];
    await clock.anim(ms, (k) => {
      for (const v of all) if (!v.destroyed) v.alpha = to ? k : 1 - k;
    }, E.inOutSine, { scaled: false });
  }

  /**
   * One piece for him to ask about: the beams burn it onto the empty board, and
   * it hangs over its square, turning, so it can be seen from all sides. The
   * returned function burns it away again.
   */
  private exhibit(sq: string, color: Color, type: PieceType): () => void {
    const board = this.host.board();
    const fx = this.host.fx();
    const safe = this.scene.safe;
    const view: PieceView = board.pieceAt(sq) ?? board.addPiece(sq, color, type);
    const remove = () => {
      if (board.pieceAt(sq) === view) board.detach(sq);
      if (!view.destroyed) view.destroy({ children: true });
    };
    if (safe) {
      view.alpha = 0;
      void clock.anim(420, (k) => !view.destroyed && (view.alpha = k), E.outQuad, { scaled: false });
      return () => void clock.anim(260, (k) => !view.destroyed && (view.alpha = 1 - k), E.inQuad, { scaled: false }).then(remove);
    }
    this.shootAt(sq, 90, 1);
    hitFx(fx, sq, 1);
    const lamp = fx.lamp(sq, LASER_RED);
    lamp.sink();
    void lamp.to(0.9, 90);
    const { piece, shadow, done } = fx.solid(view, { thickness: 0.14 });
    piece.edge = 0x5a1a16;
    const group = clock.newGroup();
    const p = fx.center(sq);
    const S = fx.sq;
    void clock.anim(60_000, (_k, raw) => {
      if (view.destroyed || piece.destroyed) return;
      const t = raw * 60;
      const up = E.outBack(Math.min(1, t / 0.45));
      const sway = Math.sin(t * 1.7) * 0.05;
      piece.pose({ x: p.x, y: p.y - S * (0.42 * up + sway), scale: 1 + 0.95 * up, ry: t * 1.9, rx: 0.12, rz: 0.05 * Math.sin(t * 1.1) }, 1.1);
      shadow.position.set(p.x, p.y + S * 0.3);
      shadow.width = S * 1.5;
      shadow.height = S * 0.6;
      shadow.alpha = 0.5 * Math.min(1, up);
    }, E.linear, { scaled: false, group });
    return () => {
      clock.cancelGroup(group);
      if (this.scene.active) {
        this.shootAt(sq, 80, 0.9);
        hitFx(this.host.fx(), sq, 0.9);
      }
      done();
      remove();
      lamp.off(220);
    };
  }

  // ------------------------------------------------------------------
  // The end
  // ------------------------------------------------------------------

  /** The last scene. The board shows the final position again when it resolves. */
  async finale(g: Game): Promise<void> {
    const brain = this.brain;
    const r = g.result;
    if (!brain || !r) return;
    const epoch = this.epoch;
    const alive = () => epoch === this.epoch && this.host.shown(g);
    this.run++;
    this.turning = false;
    this.host.thinking(false);
    this.scene.unmark();
    this.panel.cancel();
    this.panel.speed = 1;
    const won = r.winner === g.aiColor;
    const draw = !r.winner;
    const beats = brain.ending({ reason: r.reason, playerWon: !won && !draw, draw, name: this.name(g) });
    this.host.persist();
    const skip = () => (this.quit = true);
    try {
      if (won) {
        await this.sleep(r.reason === 'checkmate' ? 1100 : 500, alive);
        const last = beats.pop();
        await this.play(beats, alive);
        if (!alive()) return;
        this.scene.dark(3);
        this.scene.stopHum(400);
        audio.music.stop(600);
        window.addEventListener('pointerdown', skip);
        if (r.reason === 'checkmate') await this.massacre(g, alive);
        window.removeEventListener('pointerdown', skip);
        if (!alive()) return;
        this.scene.cutBlack(true);
        await this.sleep(this.scene.safe ? 500 : 700, alive);
        if (!alive()) return;
        if (r.reason === 'checkmate' && !this.quit && brain.lastJump(this.scares)) {
          // It is over, one would think.
          await this.sleep(900 + Math.random() * 2200, alive);
          if (alive()) await this.scene.scare('maw');
          await this.sleep(700, alive);
          if (!alive()) return;
        }
        this.scene.lullaby();
        const words = last?.do === 'say' ? speak(last.line, this.lang).text : '';
        await this.scene.card(r.reason === 'checkmate' ? 'king' : 'dark', words, this.count(g, brain), t('evilTap'));
      } else {
        await this.play(beats, alive);
        if (!alive()) return;
        if (!draw) {
          // He lost. The picture does not hold.
          this.panel.setFace('broken');
          audio.play('evil-lights', { gain: 0.7 });
          await this.sleep(900, alive);
          if (!alive()) return;
          this.scene.cutBlack(true);
          this.scene.lullaby();
          await this.scene.card('broken', t('evilBeaten'), this.count(g, brain), t('evilTap'));
        }
      }
    } finally {
      window.removeEventListener('pointerdown', skip);
      this.quit = false;
      this.scene.stopHum(900);
      if (alive()) {
        this.host.restore(g);
        this.scene.cutBlack(false);
        this.scene.dark(1);
      }
    }
  }

  private count(g: Game, brain: EvilBrain): string[] {
    const s = brain.state;
    const mine = g.plies.filter((p) => p.color !== g.aiColor).length;
    return [t('evilSurvived', { n: mine }), t('evilAngered', { n: s.angered }), ...(s.undone.length ? [t('evilUndone', { n: s.undone.length })] : [])];
  }

  /** Mate was not enough: every piece the player has left goes, one shot after the other. */
  private async massacre(g: Game, alive: Alive): Promise<void> {
    const board = this.host.board();
    const player: Color = g.aiColor === 'w' ? 'b' : 'w';
    const squares = [...board.pieces].filter(([, v]) => v.color === player && v.type !== 'k').map(([sq]) => sq);
    const king = g.kingSquare(player);
    this.panel.wake();
    this.panel.setFace('lamps');
    this.panel.charge(true);
    await this.sleep(350, alive);
    let at = performance.now();
    for (const [i, sq] of squares.entries()) {
      if (!alive() || this.quit) break;
      this.shootAt(sq, 70, 1);
      board.detach(sq)?.destroy();
      const fx = this.host.fx();
      fx.burst(fx.center(sq), 'sparks', [0xffffff, 0xff6a4d, 0xff2418], 0.6);
      fx.shake(0.12);
      at += this.scene.safe ? 340 : Math.max(42, RATE - i * 4);
      await this.sleep(Math.max(4, at - performance.now()), alive);
    }
    this.panel.charge(false);
    if (!alive()) return;
    if (king) this.scene.mark(king);
    this.panel.setFace('beam');
    // It builds up, stops dead, and then he shoots.
    const riser = !this.quit && !this.scene.safe;
    if (riser) audio.play('evil-riser', { gain: 0.7, jitter: 0 });
    await this.sleep(this.quit ? 200 : riser ? 3050 : 1300, alive);
    this.scene.unmark();
    if (!alive() || !king) return;
    await this.shot(king, 1.9, () => board.detach(king)?.destroy());
  }

}

/** Without the engine: a capture if there is one, any move otherwise. */
function fallbackMove(fen: string): { from: string; to: string; promotion?: PieceType } | null {
  const legal = new Chess(fen).moves({ verbose: true });
  if (!legal.length) return null;
  const takes = legal.filter((m) => m.captured);
  const m = (takes.length ? takes : legal)[Math.floor(Math.random() * (takes.length || legal.length))];
  return { from: m.from, to: m.to, promotion: m.promotion as PieceType | undefined };
}
