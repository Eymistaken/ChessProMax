import type { Color, DramaReport, MoveFacts, MoveVerdict, PieceType } from '../analysis/types.ts';
import type { AppliedMove, GameResult } from '../core/game.ts';
import type { BoardView } from '../render/board.ts';
import type { Mood } from '../audio/audio.ts';
import type { Fx } from './kit.ts';
import { clock, chance, pick } from './tween.ts';
import { C, type SchemeName } from './palette.ts';
import { caption as captionLine } from './captions.ts';
import {
  approach,
  chooseApproach,
  impact,
  motifReveal,
  preRoll,
  checkmateFinale,
  drawFinale,
  timeoutFinale,
  resignFinale,
  celebrate,
  verdictReveal,
  verdictIsBig,
  introSequence,
  type MoveScene,
} from './sequences.ts';

export interface MovePlay {
  facts: MoveFacts;
  drama: DramaReport;
  applied: AppliedMove;
  replay?: boolean;
  forceLevel?: number;
}

const SIDE_SCHEMES: [SchemeName, SchemeName][] = [
  ['gold', 'violet'],
  ['ice', 'fire'],
  ['teal', 'blood'],
  ['gold', 'fire'],
  ['ice', 'violet'],
  ['teal', 'fire'],
  ['mono', 'blood'],
];

/**
 * Decides how cinematic each moment is and runs the sequences.
 */
export class Director {
  fx: Fx;
  board: BoardView;
  busy = false;
  onBusy: ((busy: boolean, heavy: boolean) => void) | null = null;
  tension = 0;
  private levels: number[] = [];
  private sides: Record<Color, SchemeName> = { w: 'gold', b: 'violet' };
  private badgeRemover: (() => void) | null = null;
  private moveCounter = 0;
  private lowTimeAnnounced: Record<Color, boolean> = { w: false, b: false };
  musicOn = true;

  constructor(fx: Fx, board: BoardView) {
    this.fx = fx;
    this.board = board;
  }

  newGame(): void {
    const pair = pick(SIDE_SCHEMES);
    this.sides = chance(0.5) ? { w: pair[0], b: pair[1] } : { w: pair[0], b: pair[1] };
    this.levels = [];
    this.tension = 0;
    this.lowTimeAnnounced = { w: false, b: false };
    this.clearBadge();
  }

  private setBusy(b: boolean, heavy = true): void {
    if (this.busy === b) return;
    this.busy = b;
    if (!b) clock.skipping = false;
    this.onBusy?.(b, heavy);
  }

  /** Tap-to-skip: fast-forward the running sequence. */
  skip(): void {
    if (this.busy) clock.skipping = true;
  }

  clearBadge(): void {
    this.badgeRemover?.();
    this.badgeRemover = null;
  }

  computeLevel(d: DramaReport, facts: MoveFacts): number {
    if (facts.isMate) return 5;
    if (this.fx.I < 0.04) return 0;
    const F = this.fx.F;
    const score = d.score + (F - 0.5) * 36;
    let lv = score < 16 ? 0 : score < 32 ? 1 : score < 50 ? 2 : score < 66 ? 3 : score < 82 ? 4 : 5;
    const recentBig = this.levels.slice(-3).filter((l) => l >= 3).length;
    if (lv >= 3 && recentBig >= 2 && d.score < 85) lv -= 1;
    if (F < 0.15 && lv > 0 && d.score < 70) lv = Math.max(0, lv - 1);
    return Math.max(0, Math.min(5, lv));
  }

  private schemeFor(p: MovePlay): SchemeName {
    const m = p.facts.motifs.map((x) => x.type);
    if (m.includes('royal-fork') || m.includes('family-fork')) return pick(['fire', 'violet', 'toxic'] as SchemeName[]);
    if (p.facts.isCheck) return chance(0.6) ? 'blood' : this.sides[p.facts.color];
    if (p.facts.promotion) return 'gold';
    if (p.facts.isCastle) return 'ice';
    if (m.includes('sacrifice')) return chance(0.5) ? 'gold' : 'blood';
    return chance(0.75) ? this.sides[p.facts.color] : pick(['fire', 'gold', 'teal', 'violet', 'ice', 'mono'] as SchemeName[]);
  }

  async playMove(p: MovePlay): Promise<number> {
    const { fx, board } = this;
    const { applied, facts } = p;
    this.moveCounter++;
    this.clearBadge();
    const from = applied.ply.from;
    const to = applied.ply.to;
    const view = board.pieceAt(from);
    if (!view) {
      // Board out of sync: nothing to animate.
      return 0;
    }
    const capSq = applied.epCaptureSquare ?? (facts.captured ? to : null);
    const captured = capSq ? board.detach(capSq) : undefined;
    const rook = applied.rookMove ? board.pieceAt(applied.rookMove.from) : undefined;
    const level = p.forceLevel ?? this.computeLevel(p.drama, facts);
    this.levels.push(level);
    if (this.levels.length > 12) this.levels.shift();
    const scene: MoveScene = {
      fx,
      board,
      facts,
      drama: p.drama,
      applied,
      view,
      captured,
      rook,
      from: fx.center(from),
      to: fx.center(to),
      level,
      scheme: this.schemeFor(p),
      mover: facts.color,
      replay: !!p.replay,
    };
    const blocking = level >= 2 || facts.isMate || !!facts.promotion;
    if (blocking) this.setBusy(true, level >= 3 || facts.isMate);
    board.setSelection(null);
    board.setHover(null);
    try {
      await preRoll(scene);
      await approach(scene, chooseApproach(scene));
      board.setLastMove([from, to]);
      await impact(scene);
      if (facts.isMate) await checkmateFinale(scene);
      else await motifReveal(scene);
      if (facts.promotion && !view.destroyed && view.type !== facts.promotion) board.promote(view, facts.promotion as PieceType);
      if (!facts.isMate) await fx.settle(level >= 3 ? 420 : 260);
    } catch (err) {
      console.error('[director] sequence failed', err);
      fx.reset();
    } finally {
      clock.timeScale = 1;
      if (!facts.isMate) this.setBusy(false);
    }
    this.updateTension(p.drama, facts);
    return level;
  }

  /** Engine verdict arrived for a move. `latest` = no newer move since. */
  async playVerdict(v: MoveVerdict, facts: MoveFacts, latest: boolean, mode: 'live' | 'end' | 'off'): Promise<void> {
    if (!latest || v.basis === 'none') return;
    const fx = this.fx;
    // Opening names are information, not judgement: show them in every mode.
    if (v.opening && v.openingNew && fx.I > 0.04) {
      const [family, variation] = v.opening.name.split(':').map((x) => x.trim());
      void fx.caption((v.openingNew === 'family' ? family : variation || family).toUpperCase(), 'subtitle', {
        color: C.bone,
        accent: C.gold,
        hold: 1500,
        sub: v.openingNew === 'family' ? `${v.opening.eco}${variation ? ' · ' + variation : ''}` : `${v.opening.eco} · ${family}`,
        size: 1,
      });
    }
    if (mode !== 'live') return;
    const view = this.board.pieceAt(facts.to);
    if (['brilliant', 'great', 'best', 'blunder', 'mistake', 'inaccuracy', 'miss', 'book', 'excellent'].includes(v.classification)) {
      this.clearBadge();
      this.badgeRemover = fx.badge(facts.to, v.classification);
      if (v.classification !== 'book' && v.classification !== 'excellent') fx.sfx('notify', { gain: 0.25, bus: 'ui' });
    }
    const cls = v.classification;
    const comeback = v.winBefore <= 30 && v.winAfter >= 62 && ['best', 'great', 'brilliant', 'excellent'].includes(cls);
    if (comeback && cls !== 'brilliant' && fx.I > 0.04 && fx.F >= 0.3) {
      this.setBusy(true);
      try {
        fx.sfx('braam', { gain: 0.7 });
        void fx.grade('tealorange', 1400, 0.9);
        void fx.focus(fx.center(facts.to), 1.3, 400);
        await fx.caption(captionLine('comeback', fx.captionLang), pick(['trailer', 'stack', 'split'] as const), { color: C.bone, accent: C.gold, hold: 600 });
        await fx.settle(320);
      } finally {
        clock.timeScale = 1;
        this.setBusy(false);
      }
    }
    if (!verdictIsBig(v)) return;
    const F = fx.F;
    if ((cls === 'mistake' || cls === 'miss') && F < 0.45) return;
    if (cls === 'great' && F < 0.3) return;
    if (fx.I < 0.04) return;
    this.setBusy(true);
    try {
      await verdictReveal({
        fx,
        board: this.board,
        verdict: v,
        facts,
        view,
        at: fx.center(facts.to),
        scheme: this.sides[facts.color],
        level: 4,
      });
      await fx.settle(360);
    } catch (err) {
      console.error('[director] verdict failed', err);
      fx.reset();
    } finally {
      clock.timeScale = 1;
      this.setBusy(false);
    }
  }

  private updateTension(d: DramaReport, facts: MoveFacts): void {
    const s = d.score / 100;
    this.tension = this.tension * 0.72 + s * 0.28;
    let t = this.tension;
    if (facts.phase === 'endgame') t += 0.08;
    if (facts.isCheck) t += 0.06;
    this.pickMusic(t, d.score >= 80);
  }

  pickMusic(t: number, urgent = false): void {
    if (!this.musicOn) return;
    const mood: Mood = t < 0.2 ? 'calm' : t < 0.38 ? 'tense' : t < 0.58 ? 'intense' : 'epic';
    this.fx.audio.music.play(mood, { minHoldMs: urgent ? 6000 : 28000, fadeMs: urgent ? 1200 : 3500 });
  }

  /** Called once per second while a player is low on time. */
  lowTimePulse(color: Color, msLeft: number): void {
    const fx = this.fx;
    if (!this.lowTimeAnnounced[color]) {
      this.lowTimeAnnounced[color] = true;
      fx.sfx('low-time', { gain: 0.8 });
      if (!this.busy) void fx.caption(captionLine('lowTime', fx.captionLang), 'whisper', { color: C.red, hold: 700, size: 0.9, y: color === 'w' ? fx.H * 0.84 : fx.H * 0.16 });
      this.pickMusic(0.7, true);
    }
    fx.sfx(msLeft < 10_000 ? 'heartbeat' : 'tick', { gain: msLeft < 10_000 ? 0.7 : 0.35 });
    void fx.vignettePulse(msLeft < 10_000 ? 0.55 : 0.3, 700, 0x5a0000);
  }

  resetLowTime(color: Color): void {
    this.lowTimeAnnounced[color] = false;
  }

  async playIntro(names: { w: string; b: string }, subtitle: string): Promise<void> {
    if (this.fx.I < 0.04) return;
    this.setBusy(true);
    try {
      await introSequence(this.fx, names, subtitle);
      await this.fx.settle(300);
    } catch (err) {
      console.error(err);
      this.fx.reset();
    } finally {
      this.setBusy(false);
    }
    this.pickMusic(0.05);
  }

  /** Non-checkmate endings (checkmate plays inside playMove). */
  async playEnd(result: GameResult, kingSq: (c: Color) => string | null): Promise<void> {
    const fx = this.fx;
    this.setBusy(true);
    try {
      if (result.reason === 'checkmate') {
        // Finale already played with the mating move.
      } else if (result.reason === 'timeout' && result.winner) {
        const loser: Color = result.winner === 'w' ? 'b' : 'w';
        const ks = kingSq(loser);
        await timeoutFinale(fx, ks ? fx.center(ks) : null);
      } else if (result.reason === 'resign' && result.winner) {
        const loser: Color = result.winner === 'w' ? 'b' : 'w';
        const ks = kingSq(loser);
        await resignFinale(fx, ks ? fx.center(ks) : null, ks ? this.board.pieceAt(ks) : undefined);
      } else {
        await drawFinale(fx, result.reason);
      }
      if (result.winner) {
        celebrate(fx, result.winner === 'w' ? C.bone : C.gold);
        fx.sfx('game-end-win', { gain: 0.8 });
        fx.sfx('crowd', { gain: 0.5, delay: 200 });
      } else fx.sfx('game-end-draw', { gain: 0.8 });
      fx.audio.music.play(result.winner ? 'victory' : 'calm', { force: true, fadeMs: 1500 });
      await fx.wait(900);
      await fx.settle(600);
    } catch (err) {
      console.error(err);
      fx.reset();
    } finally {
      clock.timeScale = 1;
      this.setBusy(false);
    }
  }
}
