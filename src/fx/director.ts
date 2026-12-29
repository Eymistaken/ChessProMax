import type { Color, DramaReport, MoveFacts, MoveVerdict, PieceType } from '../analysis/types.ts';
import type { AppliedMove, GameResult } from '../core/game.ts';
import type { BoardView, PieceView } from '../render/board.ts';
import type { Mood } from '../audio/audio.ts';
import type { Fx, CardText } from './kit.ts';
import { introCard, pickShot, playShot, ribbons, sacrificeMeme, type IntroInfo, type ShotContext, type ShotKind } from './shots.ts';
import { clock, chance, pick } from './tween.ts';
import { C, SCHEMES, type SchemeName } from './palette.ts';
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
  revealMateHint,
  verdictIsBig,
  introSequence,
  type Approach,
  type MoveScene,
} from './sequences.ts';
import { allSignatures, eventFor, makeCtx, novelty, pickSignature, playSignature, type EditCtx, type EditEvent, type Signature } from './edits/index.ts';
import { clockMargin, COLLAGES } from './edits/collage.ts';
import { hasCollage, loadCollage } from './edits/collageArt.ts';
import { collageCue } from './edits/cues.ts';
import { playFlourish } from './edits/flourish.ts';

/** Events whose on-board reveal (arrows to the targets, the pinned line) carries chess information. */
const TACTICAL: ReadonlySet<EditEvent> = new Set(['fork', 'royalFork', 'pin', 'skewer', 'discovered']);

/**
 * The judge's verdict on a move that is playing. When the verdict gets a scene
 * of its own, that scene follows the move's without a break: the camera, the
 * bars and the dimmed HUD stay in place instead of going home and coming back.
 */
export interface Follow {
  /** Resolves once it is known whether a scene follows. */
  ready: Promise<void>;
  /** The scene (whoever takes it plays it), null when there is none, undefined while the judge is still at work. */
  take(): (() => Promise<void>) | null | undefined;
}

export interface MovePlay {
  facts: MoveFacts;
  drama: DramaReport;
  applied: AppliedMove;
  replay?: boolean;
  forceLevel?: number;
  /** This reply takes a rook offered on the previous ply. */
  rookSacrifice?: boolean;
  /** Story card for this moment (chapter / title / line). */
  card?: CardText;
  /** First big moment of this piece: introduce it like a fighting-game character. */
  intro?: IntroInfo;
  follow?: Follow;
  /** Called when the move itself is over and a following scene is about to start. */
  onLanded?: () => void;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export function roman(n: number): string {
  return ROMAN[Math.max(0, Math.min(ROMAN.length - 1, n - 1))];
}
const PIECE_EN: Record<PieceType, string> = { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' };

/**
 * Forces the next move's cinematic (debug and the frame-capture harness only):
 * a set piece by id, a cutaway shot, the sacrifice meme or a flourish.
 */
export interface CinemaPreview {
  /** Only how the piece travels, or how big the move is played; the rest is chosen as usual. */
  approach?: Approach;
  level?: number;
  sig?: string;
  shot?: ShotKind;
  meme?: boolean;
  flourish?: boolean;
  event?: EditEvent;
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
  private heavy = false;
  onBusy: ((busy: boolean, heavy: boolean) => void) | null = null;
  tension = 0;
  private levels: number[] = [];
  private sides: Record<Color, SchemeName> = { w: 'gold', b: 'violet' };
  private badgeRemover: ((now?: boolean) => void) | null = null;
  private moveCounter = 0;
  private chapter = 0;
  private lastShotPly = -10;
  private clockShown = new Set<Color>();
  private lowTimeAnnounced: Record<Color, boolean> = { w: false, b: false };
  musicOn = true;
  /** Highest cinematic level for live moves (online games on a clock keep them short). */
  maxLevel = 5;
  /** Debug: the next move plays this cinematic (consumed by playMove). */
  preview: CinemaPreview | null = null;

  constructor(fx: Fx, board: BoardView) {
    this.fx = fx;
    this.board = board;
    void loadCollage();
  }

  newGame(): void {
    novelty.resetGame();
    const pair = pick(SIDE_SCHEMES);
    this.sides = chance(0.5) ? { w: pair[0], b: pair[1] } : { w: pair[0], b: pair[1] };
    this.levels = [];
    this.tension = 0;
    this.clockShown.clear();
    this.lowTimeAnnounced = { w: false, b: false };
    this.chapter = 0;
    this.lastShotPly = -10;
    this.clearBadge();
  }

  /** Probability of a cinematic shot for a move at this level. */
  private shotChance(level: number): number {
    const base = level >= 5 ? 0.85 : level === 4 ? 0.6 : level === 3 ? 0.32 : 0;
    return base * (0.45 + 0.55 * this.fx.F);
  }

  /** Fallback card when no story card was supplied. */
  private fallbackCard(facts: MoveFacts, key: Parameters<typeof captionLine>[0]): CardText {
    return {
      chapter: `CHAPTER ${roman(++this.chapter)}`,
      title: captionLine(key, this.fx.captionLang),
      line: `THE ${PIECE_EN[facts.promotion ?? facts.piece]} · ${facts.from.toUpperCase()} → ${facts.to.toUpperCase()}`,
    };
  }

  private cardFor(p: MovePlay, key: Parameters<typeof captionLine>[0]): CardText {
    if (p.card) return { ...p.card, chapter: p.card.chapter ?? `CHAPTER ${roman(++this.chapter)}` };
    return this.fallbackCard(p.facts, key);
  }

  /** Supplies story cards for engine verdict moments (set by the app). */
  storyProvider: ((kind: 'brilliant' | 'great' | 'blunder' | 'miss' | 'comeback', facts: MoveFacts) => CardText | null) | null = null;

  private shotContext(p: MovePlay, scene: MoveScene, card: CardText): ShotContext {
    const { board } = this;
    const f = p.facts;
    const type = (f.promotion ?? f.piece) as PieceType;
    const opp: Color = f.color === 'w' ? 'b' : 'w';
    const extras = [board.texHi(opp, 'k'), board.texHi(opp, 'q')];
    if (f.captured) extras.unshift(board.texHi(opp, f.captured as PieceType));
    let kingSq: string | undefined;
    for (const [sq, v] of board.pieces) if (v.type === 'k' && v.color === opp) kingSq = sq;
    return {
      type,
      color: f.color,
      tex: board.texHi(f.color, type),
      view: scene.view.destroyed ? undefined : scene.view,
      from: f.from,
      to: f.to,
      focusSq: f.isCheck ? kingSq : f.to,
      extras,
      card,
      accent: SCHEMES[scene.scheme][0],
      facts: f,
    };
  }

  /** Eye glint color for the moment: danger red, royal gold, cold blue. */
  private eyeFor(f: MoveFacts): number {
    const m = f.motifs.map((x) => x.type);
    if (f.isCheck || m.includes('fork') || m.includes('royal-fork') || m.includes('family-fork') || f.captured === 'q') return 0xff2a2a;
    if (m.includes('sacrifice')) return 0xffb020;
    if (f.promotion || f.piece === 'q') return 0xf5b83d;
    if (f.piece === 'k') return 0xff5a3a;
    return pick([0x7fd8ff, 0xb07bff, 0xff2a2a]);
  }

  private shotKeyFor(f: MoveFacts): Parameters<typeof captionLine>[0] {
    const m = f.motifs.map((x) => x.type);
    if (m.includes('royal-fork')) return 'royalFork';
    if (m.includes('family-fork')) return 'familyFork';
    if (m.includes('fork')) return 'fork';
    if (m.includes('double-check')) return 'doubleCheck';
    if (m.includes('discovered-check')) return 'discoveredCheck';
    if (m.includes('sacrifice')) return f.piece === 'q' ? 'queenSac' : 'sacrifice';
    if (m.includes('queen-capture')) return 'queenCapture';
    if (f.promotion) return 'promotion';
    if (f.isCheck) return 'check';
    if (f.captured) return 'bigCapture';
    return 'hype';
  }

  private editCtx(p: MovePlay, scene: MoveScene, event: EditEvent, tier: number): EditCtx {
    return makeCtx({
      fx: this.fx,
      board: this.board,
      facts: p.facts,
      event,
      tier,
      hero: scene.view.destroyed ? undefined : scene.view,
      accent: SCHEMES[scene.scheme][0],
      eye: this.eyeFor(p.facts),
      card: p.card,
      replay: p.replay,
    });
  }

  private setBusy(b: boolean, heavy = true): void {
    // A big scene can follow a small one without a break in between.
    const grows = b && heavy && !this.heavy;
    if (this.busy === b && !grows) return;
    this.busy = b;
    this.heavy = b && heavy;
    this.fx.alive = this.heavy;
    if (!b) clock.skipping = false;
    this.onBusy?.(b, heavy);
  }

  /**
   * Ends a move's cinematic: straight into the judge's scene when there is one,
   * otherwise back to rest. A verdict that comes in while the board is still on
   * its way back takes over from there.
   */
  private async finish(p: MovePlay, level: number): Promise<void> {
    const fx = this.fx;
    const ms = level >= 3 ? 420 : 260;
    let scene = this.busy ? p.follow?.take() : null;
    if (!scene) {
      // The judge is still at work on a big scene: the way home takes longer, so there is
      // still a movement for its scene to take over.
      const slow = scene === undefined && !!p.follow && this.heavy;
      // A small move ends when its landing does; there is no camera to wait for.
      const home = Promise.all([fx.settle(slow ? Math.max(ms, 680) : ms, 110), level === 1 || level === 2 ? clock.wait(200) : null]);
      if (scene === undefined && p.follow) {
        await Promise.race([home, p.follow.ready]);
        scene = p.follow.take();
        // Nothing follows: the rest of the way at the usual pace.
        if (!scene && slow) await fx.settle(ms, 110);
      }
      if (!scene) {
        await home;
        return;
      }
    }
    p.onLanded?.();
    // Skipping the move does not skip what the judge has to say about it.
    clock.skipping = false;
    await scene();
    await fx.settle(ms, 110);
  }

  /** Tap-to-skip: fast-forward the running sequence. */
  skip(): void {
    if (this.busy) clock.skipping = true;
  }

  clearBadge(): void {
    this.badgeRemover?.();
    this.badgeRemover = null;
    this.badgeInfo = null;
  }

  private badgeInfo: { sq: string; cls: MoveVerdict['classification'] } | null = null;

  /** Pins a verdict badge without any fanfare (browsing the move history). */
  pinBadge(sq: string, cls: MoveVerdict['classification']): void {
    if (this.badgeInfo?.sq === sq && this.badgeInfo.cls === cls && this.badgeRemover) return;
    this.clearBadge();
    this.badgeRemover = this.fx.badge(sq, cls);
    this.badgeInfo = { sq, cls };
  }

  /** Re-pin the current badge (after the board orientation changed). */
  refreshBadge(): void {
    const b = this.badgeInfo;
    if (!b) return;
    this.badgeRemover?.(true);
    this.badgeRemover = this.fx.badge(b.sq, b.cls, true);
    this.badgeInfo = b;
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
    // Live online games cap the cinematics (the opponent's clock keeps running); replays never are.
    const level = this.preview?.level ?? Math.min(p.replay ? 5 : this.maxLevel, p.forceLevel ?? this.computeLevel(p.drama, facts));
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
    const meme = p.rookSacrifice && captured?.type === 'r' && !this.preview && !facts.isMate &&
      fx.on.captions && fx.I > 0.2 && (p.replay || this.maxLevel >= 3) && (p.forceLevel ?? 3) >= 3;
    const blocking = meme || level >= 2 || facts.isMate || !!facts.promotion;
    if (blocking) this.setBusy(true, !!meme || level >= 3 || facts.isMate);
    // The board selection belongs to the input layer: while the computer's move
    // plays, the player may already be picking a premove.
    try {
      if (meme) {
        // The reply is committed. Keep the actual rook visible until the cut
        // returns to its square, then land the capture without a second intro.
        this.lastShotPly = facts.ply;
        await sacrificeMeme(fx, 'r', scene.to, captured);
      } else if (p.intro && level >= 3 && !p.replay && fx.I > 0.25 && !facts.isMate && chance(0.85)) {
        await introCard(fx, view, p.intro, SCHEMES[this.sides[facts.color]][0]);
        // The move follows the card at once (no second pre-roll).
        scene.introPlayed = true;
      }
      if (!meme) await preRoll(scene);
      await approach(scene, meme ? 'snap' : this.preview?.approach ?? chooseApproach(scene));
      board.setLastMove([from, to]);
      await impact(scene);
      const motifs = facts.motifs.map((m) => m.type);
      const sacrifice = motifs.includes('sacrifice') && level >= 2;
      const event = this.preview?.event ?? eventFor(facts);
      const forced = this.preview;
      this.preview = null;
      if (forced) {
        await this.playForced(forced, p, scene, event);
      } else if (facts.isMate) {
        await this.mateFinale(p, scene);
      } else if (meme) {
        if (facts.isCheck) await motifReveal(scene);
      } else if (level >= 3 && fx.I > 0.25 && facts.ply - this.lastShotPly >= 2 && chance(this.shotChance(level)) && this.trySignature(p, scene, event)) {
        this.lastShotPly = facts.ply;
        if (TACTICAL.has(event)) {
          const capOn = fx.on.captions;
          fx.on.captions = false;
          try {
            await motifReveal(scene);
          } finally {
            fx.on.captions = capOn;
          }
          await fx.settle(200);
        }
        await playSignature(this.pendingSig!, this.editCtx(p, scene, event, 3));
        this.pendingSig = null;
      } else if (level >= 3 && fx.I > 0.25 && facts.ply - this.lastShotPly >= 2 && chance(this.shotChance(level))) {
        this.lastShotPly = facts.ply;
        const capOn = fx.on.captions;
        fx.on.captions = false;
        try {
          await motifReveal(scene);
        } finally {
          fx.on.captions = capOn;
        }
        await fx.settle(260);
        const hint = facts.isCheck ? 'check' : sacrifice ? 'sacrifice' : undefined;
        const kind = pickShot((facts.promotion ?? facts.piece) as PieceType, hint);
        const ctx = this.shotContext(p, scene, this.cardFor(p, this.shotKeyFor(facts)));
        ctx.eye = this.eyeFor(facts);
        await playShot(fx, kind, ctx);
      } else if (level >= 2 && fx.I > 0.15 && event !== 'quiet' && !TACTICAL.has(event) && chance(0.5 * (0.5 + 0.5 * fx.F))) {
        await playFlourish(this.editCtx(p, scene, event, 2));
      } else await motifReveal(scene);
      if (facts.promotion && !view.destroyed && view.type !== facts.promotion) board.promote(view, facts.promotion as PieceType);
      if (!facts.isMate) await this.finish(p, level);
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

  private pendingSig: ReturnType<typeof pickSignature> = null;

  /** Debug: plays exactly the cinematic the preview asks for. */
  private async playForced(f: CinemaPreview, p: MovePlay, scene: MoveScene, event: EditEvent): Promise<void> {
    const fx = this.fx;
    const facts = p.facts;
    if (f.meme) {
      await sacrificeMeme(fx, facts.piece as PieceType, scene.to);
    } else if (f.sig) {
      const sig = allSignatures().find((s: Signature) => s.id === f.sig);
      if (!sig) throw new Error(`unknown set piece ${f.sig}`);
      if (TACTICAL.has(event)) {
        // As in play: the set piece brings its own words.
        const capOn = fx.on.captions;
        fx.on.captions = false;
        try {
          await motifReveal(scene);
        } finally {
          fx.on.captions = capOn;
        }
        await fx.settle(200);
      }
      await playSignature(sig, this.editCtx(p, scene, event, 3));
      if (facts.isMate) await fx.settle(300);
    } else if (f.shot) {
      await motifReveal(scene);
      await fx.settle(260);
      const ctx = this.shotContext(p, scene, this.cardFor(p, this.shotKeyFor(facts)));
      ctx.eye = this.eyeFor(facts);
      await playShot(fx, f.shot, ctx);
    } else if (f.flourish) {
      await playFlourish(this.editCtx(p, scene, event, 2));
    } else {
      await motifReveal(scene);
    }
  }

  /**
   * Decides whether a big moment gets one of the new set pieces (about two
   * in three when one fits) rather than a classic cutaway shot.
   */
  private trySignature(p: MovePlay, scene: MoveScene, event: EditEvent): boolean {
    if (!chance(0.68)) return false;
    this.pendingSig = pickSignature(this.editCtx(p, scene, event, 3));
    return !!this.pendingSig;
  }

  /** Checkmate: a classic finale or one of the mate set pieces, never the same one twice running. */
  private async mateFinale(p: MovePlay, scene: MoveScene): Promise<void> {
    const fx = this.fx;
    if (fx.I <= 0.2) return checkmateFinale(scene);
    const queenDebut = (p.facts.promotion ?? p.facts.piece) === 'q' && novelty.factor('signature', 'silhouetteDuel') === 1;
    const globeDebut = !fx.safe && hasCollage() && novelty.factor('signature', 'worldMate') === 1;
    const kind = queenDebut || globeDebut ? 'signature' : novelty.pick('finale-kind', [
      ['redDoom', 2],
      ['classic', 1.2],
      ['signature', 4.5],
    ] as const);
    if (kind === 'signature') {
      const ctx = this.editCtx(p, scene, 'mate', 3);
      const sig = pickSignature(ctx);
      if (sig) {
        fx.audio.music.tapeStop(700);
        fx.hitStop(160);
        await playSignature(sig, ctx);
        // Back to the whole board for the end of the game (it stayed zoomed and tilted).
        await fx.settle(300);
        const winner = scene.view;
        if (!winner.destroyed) {
          const stop = fx.aura(winner, C.gold, 4);
          setTimeout(stop, 2000);
        }
        return;
      }
    }
    if (kind === 'redDoom') await this.redDoomFinale(p, scene);
    else await checkmateFinale(scene);
  }

  /** A set piece for an engine verdict moment (brilliant, great, blunder, comeback). */
  private async verdictSignature(event: EditEvent, facts: MoveFacts, view: PieceView | undefined, accent: number, eye: number, card?: CardText): Promise<boolean> {
    const ctx = makeCtx({ fx: this.fx, board: this.board, facts: { ...facts, motifs: facts.motifs }, event, tier: 3, hero: view && !view.destroyed ? view : undefined, accent, eye, card });
    const sig = pickSignature(ctx);
    if (!sig) return false;
    await playSignature(sig, ctx);
    return true;
  }

  /** Checkmate as a red-lit 3D shot: the board leans back, the king falls. */
  private async redDoomFinale(p: MovePlay, scene: MoveScene): Promise<void> {
    const fx = this.fx;
    const loser: Color = p.facts.color === 'w' ? 'b' : 'w';
    let kingView;
    for (const v of this.board.pieces.values()) if (v.type === 'k' && v.color === loser) kingView = v;
    fx.audio.music.tapeStop(900);
    fx.hitStop(180);
    // The staged shot cuts in under a flash of its own: more light before it would be a strobe.
    if (!fx.studio.painter?.prepared) void fx.impactFrames(3);
    fx.sfx('boom', { gain: 1 });
    fx.shake(0.7);
    const card = p.card ?? { chapter: 'THE END', title: captionLine('checkmate', fx.captionLang), line: `THE ${PIECE_EN[p.facts.piece]} DELIVERS MATE ON ${p.facts.to.toUpperCase()}` };
    const ctx = this.shotContext(p, scene, card);
    // The tape is for the flat board: over the staged shot it would only hide the king.
    if (!fx.studio.painter?.prepared && chance(0.4)) void ribbons(fx, 'CHECKMATE', 2400);
    await playShot(fx, 'redDoom', { ...ctx, kingView, focusSq: undefined });
    const winner = scene.view;
    if (!winner.destroyed) {
      const stop = fx.aura(winner, C.gold, 4);
      setTimeout(stop, 2000);
    }
  }

  /** A move that turned a lost game around. */
  private isComeback(v: MoveVerdict): boolean {
    return v.winBefore <= 30 && v.winAfter >= 62 && ['best', 'great', 'brilliant', 'excellent'].includes(v.classification) &&
      v.classification !== 'brilliant' && this.fx.I > 0.04 && this.fx.F >= 0.3;
  }

  /** The verdict is worth stopping for at the current effect settings. */
  private isSceneVerdict(v: MoveVerdict): boolean {
    const F = this.fx.F;
    const cls = v.classification;
    if (!verdictIsBig(v) || this.fx.I < 0.04) return false;
    if ((cls === 'mistake' || cls === 'miss') && F < 0.45) return false;
    return !(cls === 'great' && F < 0.3);
  }

  /** Whether playVerdict() would play a scene for this verdict, not only pin a badge. */
  hasScene(v: MoveVerdict): boolean {
    return v.basis !== 'none' && (this.isComeback(v) || this.isSceneVerdict(v));
  }

  /**
   * Engine verdict arrived for a move. `latest` = no newer move since.
   * `chained`: it plays as part of the move's own cinematic, which ends the
   * scene (finish()) once this is over.
   */
  async playVerdict(v: MoveVerdict, facts: MoveFacts, latest: boolean, mode: 'live' | 'end' | 'off', chained = false): Promise<void> {
    const release = () => {
      clock.timeScale = 1;
      if (!chained) this.setBusy(false);
    };
    const settle = (ms: number) => (chained ? Promise.resolve() : fx.settle(ms, 110));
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
      this.badgeInfo = { sq: facts.to, cls: v.classification };
      if (v.classification !== 'book' && v.classification !== 'excellent') fx.sfx('notify', { gain: 0.25, bus: 'ui' });
    }
    const cls = v.classification;
    // Give each new scene its first showing instead of stacking a second
    // cinematic on the verdict. Later showings share the usual rotation.
    const cue = collageCue(v);
    if (cue && !facts.isMate && !fx.safe && this.maxLevel >= 3 && hasCollage() && view && !view.destroyed &&
        fx.I > 0.25 && fx.F >= 0.35 && this.lastShotPly !== facts.ply) {
      const film = COLLAGES.find((s) => s.events[cue]);
      const freshness = film ? novelty.factor('signature', film.id) : 0;
      if (film && (freshness === 1 || (cue === 'pressure' && chance(freshness * 0.5)))) {
        this.setBusy(true, true);
        try {
          this.lastShotPly = facts.ply;
          novelty.note('signature', film.id);
          const ctx = makeCtx({ fx, board: this.board, facts, event: cue, tier: 3, hero: view, accent: C.gold, eye: C.gold });
          await playSignature(film, ctx);
          await revealMateHint(fx, v);
        } finally {
          release();
        }
        return;
      }
    }
    const again = this.isSceneVerdict(v);
    if (this.isComeback(v)) {
      this.setBusy(true);
      try {
        fx.sfx('braam', { gain: 0.7 });
        void fx.grade('tealorange', 1400, 0.9);
        void fx.focus(fx.center(facts.to), 1.3, 400);
        const story = this.storyProvider?.('comeback', facts);
        const card = story ? { ...story, chapter: `CHAPTER ${roman(++this.chapter)}` } : undefined;
        const played = fx.I > 0.25 && chance(0.55) && view && !view.destroyed ? await this.verdictSignature('comeback', facts, view, C.gold, 0xffd36b, card) : false;
        if (!played) {
          if (card) await fx.storyCard(card, pick(['trailer', 'slam'] as const), { hold: 900, accent: C.gold });
          else await fx.caption(captionLine('comeback', fx.captionLang), pick(['trailer', 'stack', 'split'] as const), { color: C.bone, accent: C.gold, hold: 600 });
        }
        // A great move still gets its verdict: from here, not from a board that went home first.
        if (!again) await settle(320);
      } finally {
        if (again) clock.timeScale = 1;
        else release();
      }
    }
    if (!again) return;
    const F = fx.F;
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
      if (cls === 'blunder' && fx.I > 0.25 && F >= 0.35 && chance(0.4)) {
        await fx.settle(200);
        await this.verdictSignature('blunder', facts, view, C.red, 0xff3b3b);
      }
      if ((cls === 'brilliant' || (cls === 'great' && chance(0.4))) && fx.I > 0.25 && view && !view.destroyed) {
        await fx.settle(240);
        const type = (facts.promotion ?? facts.piece) as PieceType;
        const kind = chance(0.5) ? pickShot(type, 'brilliant') : pickShot(type);
        const story = this.storyProvider?.(cls === 'brilliant' ? 'brilliant' : 'great', facts);
        const card: CardText = story
          ? { ...story, chapter: `CHAPTER ${roman(++this.chapter)}`, sub: story.sub ?? `${facts.san} · ${cls === 'brilliant' ? 'BRILLIANT' : 'GREAT MOVE'}` }
          : {
              chapter: `CHAPTER ${roman(++this.chapter)}`,
              title: captionLine(cls === 'brilliant' ? 'brilliant' : 'great', fx.captionLang),
              line: `${facts.san} · ${cls === 'brilliant' ? 'BRILLIANT' : 'GREAT MOVE'}`,
            };
        const opp: Color = facts.color === 'w' ? 'b' : 'w';
        const accent = cls === 'brilliant' ? 0x1fc7b6 : 0x5c8bb0;
        const eye = cls === 'brilliant' ? 0x2ef2d8 : 0x6fa8ff;
        if (chance(0.62) && (await this.verdictSignature(cls === 'brilliant' ? 'brilliant' : 'great', facts, view, accent, eye, story ? card : undefined))) {
          await settle(360);
          return;
        }
        await playShot(fx, kind, {
          type,
          color: facts.color,
          tex: this.board.texHi(facts.color, type),
          view,
          from: facts.from,
          to: facts.to,
          focusSq: facts.to,
          extras: [this.board.texHi(opp, 'k'), this.board.texHi(opp, 'q')],
          card,
          accent: cls === 'brilliant' ? 0x1fc7b6 : 0x5c8bb0,
          eye: cls === 'brilliant' ? 0x2ef2d8 : 0x6fa8ff,
          facts,
        });
      }
      await settle(360);
    } catch (err) {
      console.error('[director] verdict failed', err);
      fx.reset();
    } finally {
      release();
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
      fx.sfx('tick-tock', { gain: 0.8 });
      if (!this.busy && !fx.safe && fx.I > 0.25 && fx.F >= 0.3 && !this.clockShown.has(color)) {
        this.clockShown.add(color);
        void clockMargin(fx, (color === 'w') !== fx.stage.flipped);
      }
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
      } else if ((result.reason === 'resign' || result.reason === 'abandoned' || result.reason === 'noStart' || result.reason === 'cheat' || result.reason === 'unknown') && result.winner) {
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
