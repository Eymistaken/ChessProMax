import { Chess, type Square } from 'chess.js';
import type { Analyzer, Color, DramaContext, MoveFacts, MoveVerdict, PieceType } from './analysis/types.ts';
import { createAnalyzer, scoreToString, JUDGE_LEVELS } from './analysis/index.ts';
import { Bot, botLevel, type BotMove } from './analysis/bot.ts';
import { Analyst, terminalState } from './analysis/lines.ts';
import { DEFAULT_ENGINE, engineInitTimeoutMs, engineModel, engineTransport, installedEngines, type EngineId } from './analysis/engines.ts';
import { winPercent } from './analysis/score.ts';
import { Game, START_FEN, type MoveInput, type SavedGame, type TimeControl, type AppliedMove, type PlyRecord, type OpponentSpec, type ForcedInput } from './core/game.ts';
import { settings, type Settings } from './core/settings.ts';
import { loadJSON, saveJSON, saveJSONSoon, flushSaves, quitApp, toggleFullscreen, setFullscreen, isTauri } from './core/storage.ts';
import { t, colorName, type TKey } from './core/i18n.ts';
import { audio } from './audio/audio.ts';
import { Stage, type QualityLevel } from './render/stage.ts';
import { BoardView, registerPieceFormats } from './render/board.ts';
import { BoardInput } from './render/input.ts';
import { BoardShapes } from './render/shapes.ts';
import { premoveDests } from './core/premove.ts';
import { Fx } from './fx/kit.ts';
import { Director, type Follow } from './fx/director.ts';
import { acceptedRookSacrifice, cinematicFacts } from './fx/rookSacrifice.ts';
import { verdictIsBig } from './fx/sequences.ts';
import { clock } from './fx/tween.ts';
import { C } from './fx/palette.ts';
import { Hud, type NavStep } from './ui/hud.ts';
import { Menu, openCredits, savedMoveNo } from './ui/menu.ts';
import type { ChampionPick } from './ui/champions.ts';
import { CHAMPIONSHIP_POSITIONS, championById, championOf, markSolved, positionTitle } from './core/championship.ts';
import { Review } from './ui/gameover.ts';
import { openSettings } from './ui/settingsPanel.ts';
import { ask, pickPromotion, curtain, toast, SkipPill } from './ui/overlays.ts';
import { h, icon } from './ui/dom.ts';
import { Texture } from 'pixi.js';
import { ATTRACT_GAMES } from './core/famous.ts';
import { deviceTier, isPhone, isTouch, platform } from './core/platform.ts';
import { onAndroidBack } from './core/android.ts';
import { updater } from './core/updater.ts';
import { Chronicle, persona, resetStoryMemory, storyBeats, tellStory, type ApplyResult, type StoryEventKind } from './fx/story.ts';
import type { IntroInfo } from './fx/shots.ts';
import { season, seasonKey, shownPieceSet, XMAS_PIECE_SET } from './core/season.ts';
import { Winter } from './fx/winter/index.ts';
import { UiSnow } from './ui/uiSnow.ts';
import { applyXmasDecor } from './ui/xmasDecor.ts';
import { captionSeason } from './fx/captions.ts';
import { lichess } from './online/session.ts';
import { api, completeLogin, stream, LICHESS, LichessError, type EventGame, type ExportedGame, type GameFullJson, type GameStateJson, type StreamHandle, type TvMessage } from './online/lichess.ts';
import { GameLink, isFinished, movesOf } from './online/gameLink.ts';
import { completeFen, playerLabel, resultOf, timeControlOf, tvLabel } from './online/mapping.ts';
import { diffMoves, normalizeMoves, plyOf, samePosition } from './online/sync.ts';
import { tvClocks, tvPath, tvSnapshot, tvUnderway } from './online/tv.ts';
import { fairFacts } from './online/fairplay.ts';
import { lt, type LKey } from './online/strings.ts';
import { LichessLobby, type LobbyTab } from './ui/lichessLobby.ts';
import { LichessBanner } from './ui/lichessBanner.ts';
import { OnlineBar } from './ui/onlineBar.ts';
import { ChatPanel } from './ui/chatPanel.ts';
import { openExternal } from './ui/external.ts';
import { GptBrain, animOf, restoreState, type ForcedMove, type GameLite, type GptPlan, type TalkKey } from './gpt/brain.ts';
import { say } from './gpt/lines.ts';
import { GptChat } from './gpt/chat.ts';
import { playFakeCheck, playFakeMate, playForced, playOffboard, playRegenerate } from './gpt/anim.ts';
import { EvilMode } from './evil/mode.ts';
import type { LaserPlan } from './evil/brain.ts';

type PlyRecordCard = NonNullable<PlyRecord['card']>;

/** A move of a side line explored on the analysis board of a finished game. */
interface ExploreMove {
  uci: string;
  san: string;
  from: string;
  to: string;
  color: Color;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  fenBefore: string;
  fenAfter: string;
}

/** The Lichess game on the board (Board API). */
interface OnlineState {
  gameId: string;
  link: GameLink;
  /** This player's side. */
  me: Color;
  opponent: string;
  /** Set once the first gameFull built the game. */
  game: Game | null;
  full: GameFullJson | null;
  /** performance.now() of moves sent from here, by ply index (not echoed by the server yet). */
  sent: Map<number, number>;
  /** Clock and rules of the game, for a rematch. */
  rematch: { limit?: number; inc?: number; days?: number; label: string; rated: boolean } | null;
  /** The newest state that came while the game was being set up. */
  latest: GameStateJson | null;
  settingUp: boolean;
}

/** Lichess TV on the board. */
interface TvState {
  channel: string;
  stream: StreamHandle | null;
  retry: number;
  gameId: string | null;
  /** TV messages are handled one after the other (setting up a game fetches its moves first). */
  chain: Promise<void>;
  /** The signed-in player plays in the game shown: the engine stays off. */
  self: boolean;
  /** Moves applied whose animations have not finished. */
  behind: number;
  /** Moves queued whose animations have not started yet. */
  waiting: number;
  /** The names card of a new game is on. */
  intro: boolean;
  /** The feed has sent something: a silence after that is only a player thinking. */
  heard: boolean;
  token: number;
}

/** Depth of the analysis board (finished games) for each analysis depth setting. */
const ANALYST_DEPTH: Record<Settings['judge'], number> = { light: 16, balanced: 22, strong: 28, deep: 36 };

const PIECE_EN: Record<PieceType, string> = { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' };

/** Verdicts that get a badge on the board (as the director pins them live). */
const BADGED = new Set<string>(['brilliant', 'great', 'best', 'blunder', 'mistake', 'inaccuracy', 'miss', 'book', 'excellent']);

type Mode = 'boot' | 'menu' | 'game' | 'replay';

/** Face-to-face: how long the pieces take to spin around to the other player (ms). */
const TURN_MS = 560;

const SAVE_KEY = 'current-game';

export class App {
  stage = new Stage();
  board!: BoardView;
  fx!: Fx;
  director!: Director;
  input!: BoardInput;
  shapes!: BoardShapes;
  hud!: Hud;
  menu!: Menu;
  review!: Review;
  skipPill!: SkipPill;
  analyzer!: Analyzer;
  game: Game | null = null;
  mode: Mode = 'boot';

  private queue: Promise<void> = Promise.resolve();
  private moveBusy = 0;
  private modal = false;
  private clockHeld = false;
  private lastPulse = -1;
  private attractToken = 0;
  private attractPromise: Promise<void> = Promise.resolve();
  private replayToken = 0;
  private saveTick = 0;
  private fpsSamples: number[] = [];
  private qualityLevel: QualityLevel = 2;
  private reelClose: HTMLElement | null = null;
  /** Piece biographies for the story layer. */
  private chron: Chronicle | null = null;
  private plyStory: (ApplyResult | undefined)[] = [];
  private introduced = new Set<string>();
  /** Stockfish opponent (its own engine worker, separate from the move judge). */
  private bot = new Bot();
  private botThink: Promise<BotMove | null> | null = null;
  /** The last cinematic ran too slowly: the next quiet moment lowers the quality. */
  private slow = false;
  /** The pieces are turning to face the other player. */
  private turning = false;
  /** A full cinematic plays over the board (taps skip it). */
  private fxHeavy = false;
  /** Move queued while the computer is to move (played as soon as the turn comes). */
  private premove: { from: string; to: string } | null = null;
  /** Plies shown on the board while browsing the history; null = the live position. */
  private viewPly: number | null = null;
  /** Plies the board shows right now (it lags the game while a move animates). */
  private shownPly = 0;
  /** Plies whose animations finished: the live position the board can show. */
  private settledPly = 0;
  /** A history render is queued. */
  private navQueued = false;
  /** The end-of-game scene is playing: the board must stay on the final position. */
  private endScene = false;
  private wheelAcc = 0;
  private wheelAt = 0;
  /** Post-game analysis: Stockfish's two best lines for the shown position (own engine worker). */
  private analyst = new Analyst();
  private analysisOn = false;
  /** Key of what the analysis box shows (position + side line state). */
  private analysisFen = '';
  private analysisTimer = 0;
  /** A side line explored from the shown position of a finished game. */
  private explore: { base: number; moves: ExploreMove[]; cursor: number } | null = null;
  /** How far along the side line the board is (-1: the board is not on it). */
  private shownExplore = -1;
  /** The New Year season on the canvas (snow, lights); idle outside the season. */
  winter!: Winter;
  /** Snow on the menus and buttons in the New Year season. */
  private uiSnow = new UiSnow();
  /** Lichess: the page in the menu, invite cards, the strip over the board and the chat. */
  private lobby!: LichessLobby;
  private banner!: LichessBanner;
  private bar!: OnlineBar;
  private chat!: ChatPanel;
  private online: OnlineState | null = null;
  private tv: TvState | null = null;
  private tvToken = 0;
  /** The eval bar is off while a Lichess game is on (fair play). */
  private evalHidden = false;
  /** The next step forward in the history plays the move's whole cinematic (analysis of a Lichess game). */
  private cinematicStep = false;
  /** The ChatGPT opponent of the current game (null in other games). */
  private gpt: GptBrain | null = null;
  private gptChat = new GptChat();
  /** Its turn is running (thinking, talking or arguing). */
  private gptTurn = false;
  private gptRetry = { ply: -1, n: 0 };
  /** Bumped for every new game: a turn still finishing from the previous game leaves the new one alone. */
  private gptEpoch = 0;
  /** The Evil Gotham opponent (evil/mode.ts); idle in other games. */
  private evil!: EvilMode;
  /** His dark world is on: no season, no music, a black backdrop. */
  private evilWorld = false;
  /** One of his scenes has the board: what is on it is not the game's position. */
  private boardTaken = false;
  /** He has been played since the app started (he remembers). */
  private evilMet = false;

  async boot(): Promise<void> {
    const s = await settings.load();
    // Apps look for a newer release in the background (the website is always
    // current). Started before the renderer, so a build whose graphics fail to
    // start can still fetch the version that fixes them.
    updater.mayInterrupt = () => this.mode === 'menu';
    updater.start();
    await audio.init();
    registerPieceFormats(audio.manifest.pieces);
    if (!audio.manifest.pieces.some((p) => p.id === s.pieceSet) && audio.manifest.pieces.length) {
      settings.update({ pieceSet: audio.manifest.defaultPieces ?? audio.manifest.pieces[0].id });
    }
    // The New Year season picks its piece set before the board loads one.
    this.syncSeason();
    this.qualityLevel = this.pickQuality(s.quality);
    const res = this.resolutionFor(this.qualityLevel);
    this.stage.showEval = s.showEvalBar;
    await this.stage.init(document.getElementById('stage')!, { resolution: res, quality: this.qualityLevel });
    this.board = new BoardView(this.stage);
    this.board.setTheme(s.boardTheme);
    await this.board.setPieceSet(settings.get().pieceSet);
    this.fx = new Fx(this.stage, this.board, audio);
    this.winter = new Winter(this.stage, this.board, this.fx);
    this.director = new Director(this.fx, this.board);
    this.director.onBusy = (b, heavy) => this.onDirectorBusy(b, heavy);
    this.director.storyProvider = (kind, facts) => {
      const res = this.plyStory[facts.ply - 1];
      if (!res) return null;
      try {
        const c = tellStory({ kind, actor: res.actor, victim: res.victim, ply: res.ply }, settings.get().captionLang);
        return { title: c.title, line: c.line, sub: c.sub };
      } catch {
        return null;
      }
    };
    this.fx.onShot = (on) => this.hud.cut(on);
    this.evil = this.makeEvil();
    this.review = new Review({
      highlights: () => void this.playHighlights(),
      analyze: () => this.openAnalysis(),
      rematch: () => this.rematch(),
      next: () => this.nextChampionship(),
      home: () => this.showMenu(),
      lichess: () => this.openOnLichess(),
    });
    this.skipPill = new SkipPill(() => this.director.skip());
    this.buildHud();
    this.menu = new Menu(document.getElementById('screens')!, {
      resume: () => void this.resumeSaved(),
      start: (o) => void this.startGame(o.tc, o.names, o.opponent),
      champion: (pick) => void this.startChampionship(pick),
      settings: () => openSettings(),
      credits: () => openCredits(),
      quit: () => void this.quit(),
      lichess: () => this.showLobby(),
      composerTaken: () => this.lobby?.hide(),
    });
    this.lobby = new LichessLobby(this.menu.composerEl, {
      play: (id) => void this.openLichessGame(id),
      watch: (channel) => void this.watchTv(channel),
      close: () => this.menu.composerEl.classList.remove('open'),
    });
    this.bar = new OnlineBar();
    this.chat = new ChatPanel(
      (text) => this.sendChat(text),
      (n) => this.hud.setChatUnread(n),
    );
    this.banner = new LichessBanner({ play: (id) => void this.openLichessGame(id), quiet: () => this.lobby.isOpen });
    lichess.on(() => this.syncLichessMeta());
    lichess.onGameStart((g) => this.onLichessGameStart(g));
    this.syncLichessMeta();
    void lichess.start();
    this.input = new BoardInput(this.stage, this.board, {
      enabled: () => this.inputEnabled() || this.premoveMode() || this.analysisInput(),
      canPick: (sq) => {
        const g = this.game;
        if (!g) return false;
        if (this.analysisInput()) {
          const c = new Chess(this.analysisShownFen(g));
          const p = c.get(sq as Square);
          return !!p && p.color === c.turn();
        }
        const p = g.pieceAt(sq);
        if (!p) return false;
        return p.color === (this.inputEnabled() ? g.turn : this.humanColor(g));
      },
      targets: (sq) => this.targetsFrom(sq),
      commit: (from, to) => this.onCommit(from, to),
      onPick: () => audio.play('select', { gain: 0.5 }),
      onPress: (sq) => this.onBoardPress(sq),
      onMiss: () => this.cancelPremove(),
      onBlockedTap: () => {
        if (this.director.busy) this.director.skip();
      },
    });
    this.shapes = new BoardShapes(this.stage, {
      enabled: () => this.mode === 'game' && !!this.game && !this.modal && !this.fxHeavy && !this.review.isOpen,
      onStart: () => {
        // Like lichess: a right click drops a piece in hand, the selection and the premove.
        const dragged = this.input.cancelDrag();
        this.input.clearSelection();
        if (dragged) return false;
        this.cancelPremove();
        return true;
      },
    });
    this.stage.app.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    await this.checkEngines();
    const eng = settings.get();
    this.analyzer = this.makeAnalyzer(eng.engineAnalysis);
    this.bot.setTransport(() => engineTransport(eng.engineOpponent), engineInitTimeoutMs(eng.engineOpponent));
    this.analyst.setTransport(() => engineTransport(eng.engineAnalysis), engineInitTimeoutMs(eng.engineAnalysis));

    this.applySettings(settings.get(), []);
    settings.onChange((v, changed) => this.applySettings(v, changed));
    this.winter.setActive(season.xmas);
    this.uiSnow.setActive(season.xmas);
    applyXmasDecor(season.xmas);
    // The calendar may cross into (or out of) the season while the game is open.
    window.setInterval(() => {
      if (this.mode === 'menu') this.syncSeason();
    }, 5 * 60_000);
    this.stage.onTick((dt) => this.tick(dt));
    this.stage.onResize(() => {
      this.hud.layout(this.stage.physLayout);
      this.fx.reset();
    });
    this.hud.layout(this.stage.physLayout);

    window.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
    // Touches the board claims (see BoardInput) may come without pointer events.
    window.addEventListener('touchend', () => audio.unlock(), { capture: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    onAndroidBack(() => this.onBack());
    // Leaving the app silences it (Android sends its own events: the WebView
    // does not always report itself hidden, and would keep the music playing).
    const background = (on: boolean) => {
      audio.setBackground(on);
      if (on) void this.autoPause();
    };
    document.addEventListener('visibilitychange', () => background(document.hidden));
    window.addEventListener('cpm:background', () => background(true));
    window.addEventListener('cpm:foreground', () => background(document.hidden));
    window.addEventListener('pagehide', () => this.persistNow());
    window.addEventListener('beforeunload', () => this.persistNow());

    if (isTauri && settings.get().fullscreen) void setFullscreen(true);
    document.getElementById('boot')?.classList.add('done');
    setTimeout(() => document.getElementById('boot')?.remove(), 900);

    // Back from Lichess's sign-in page (website and Android): finish the login.
    const login = await completeLogin().catch(() => ({ kind: 'none' }) as const);
    if (login.kind !== 'none') {
      if (login.kind === 'ok') toast(lt('signedIn', { name: login.auth.username }));
      else if (login.kind === 'denied') toast(lt('signInDenied'));
      else toast(lt('signInFailed', { msg: login.message }), 3600);
      this.showMenu();
      this.showLobby('play');
      return;
    }

    const saved = await loadJSON<SavedGame>(SAVE_KEY);
    if (saved && saved.v === 1 && !saved.result && saved.plies.length > 0) {
      await this.resumeSaved(saved);
    } else {
      this.showMenu();
    }
  }

  // ------------------------------------------------------------------
  // Settings & quality
  // ------------------------------------------------------------------

  private pickQuality(q: Settings['quality']): QualityLevel {
    if (q === 'low') return 0;
    if (q === 'medium') return 1;
    if (q === 'high') return 2;
    const tier = deviceTier();
    if (tier === 'low') return 0;
    // Phones and tablets start at medium; auto quality can still step down.
    if (platform === 'android' || isTouch && (isPhone || tier === 'mid')) return 1;
    const px = window.screen.width * window.screen.height * (window.devicePixelRatio || 1) ** 2;
    const cores = navigator.hardwareConcurrency || 4;
    if (cores <= 2) return 0;
    if (px > 5_000_000 || cores <= 4) return 1;
    return 2;
  }

  private resolutionFor(q: QualityLevel): number {
    // Phones report a DPR of 2.5-3.5: rendering that many pixels through the
    // post-processing chain costs far more than it shows.
    const dpr = Math.min(window.devicePixelRatio || 1, isPhone ? 2 : 3);
    const px = window.innerWidth * window.innerHeight;
    if (q === 0) return Math.min(dpr, 1) * (px > 3_000_000 ? 0.6 : 0.8);
    if (q === 1) return Math.min(dpr, 1.25) * (px > 5_000_000 ? 0.75 : 1);
    return Math.min(dpr, 2);
  }

  private applyQuality(q: QualityLevel): void {
    this.qualityLevel = q;
    this.fx.quality = q;
    this.stage.quality = q;
    this.fx.bank.allowHeavy = q >= 1;
    this.fx.wp.max = q === 0 ? 350 : q === 1 ? 900 : 1800;
    this.fx.wp.density = q === 0 ? 0.45 : q === 1 ? 0.75 : 1;
    this.fx.sp.max = this.fx.wp.max;
    this.fx.sp.density = this.fx.wp.density;
    this.stage.grain.visible = q >= 1;
    this.winter?.setQuality(q);
    this.uiSnow.setQuality(q);
    const res = this.resolutionFor(q);
    const r = this.stage.app.renderer;
    if (Math.abs(r.resolution - res) > 0.01) {
      r.resolution = res;
      r.resize(window.innerWidth, window.innerHeight, res);
    }
  }

  applySettings(s: Settings, changed: (keyof Settings)[]): void {
    const all = changed.length === 0;
    const has = (k: keyof Settings) => all || changed.includes(k);
    document.documentElement.lang = s.lang;
    document.documentElement.classList.toggle('calm', s.photosensitiveSafe);
    this.fx.I = s.fxIntensity;
    this.fx.F = s.fxFrequency;
    this.fx.on = { ...s.fx };
    this.fx.safe = s.photosensitiveSafe;
    this.fx.captionLang = s.captionLang;
    this.stage.camera.shakeEnabled = s.fx.shake;
    this.stage.camera.shakeScale = s.photosensitiveSafe ? 0.4 : 1;
    this.winter?.setOptions({ particles: s.fx.particles, gentle: s.photosensitiveSafe, intensity: s.fxIntensity });
    this.uiSnow.setOptions({ particles: s.fx.particles, gentle: s.photosensitiveSafe });
    if (!all && has('holiday')) this.syncSeason();
    audio.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume * (this.mode === 'menu' ? 0.35 : 1), ui: s.uiVolume });
    this.director.musicOn = s.musicVolume > 0.01 && !this.evilWorld;
    if (has('boardTheme')) this.board.setTheme(s.boardTheme);
    if (has('coordinates')) {
      this.board.showCoords = s.coordinates;
      this.board.drawBoard();
    }
    if (has('legalDots')) {
      this.board.showDots = s.legalDots;
      this.board.redrawHighlights();
    }
    if (!all && has('pieceSet')) void this.showPieceSet();
    if (has('showEvalBar') && this.stage.showEval !== (s.showEvalBar && !this.evalHidden)) {
      this.stage.showEval = s.showEvalBar && !this.evalHidden;
      this.stage.relayout(true);
    }
    if (has('quality')) this.applyQuality(this.pickQuality(s.quality));
    if (!all && has('lang')) this.buildHud();
    if (!all && has('verdicts') && this.game) this.hud.updateMoves(this.game.plies, s.verdicts === 'live');
    if (has('judge')) {
      this.analyzer?.setStrength(JUDGE_LEVELS[s.judge] ?? JUDGE_LEVELS.balanced);
      this.analyst.depth = ANALYST_DEPTH[s.judge] ?? 22;
    }
    if (has('botDepth')) this.bot.depth = s.botDepth;
    if (!all && has('engineOpponent')) this.bot.setTransport(() => engineTransport(s.engineOpponent), engineInitTimeoutMs(s.engineOpponent));
    if (!all && has('engineAnalysis') && this.analyzer) this.useAnalysisEngine(s.engineAnalysis);
    if (!all && has('faceToFace') && this.mode === 'game' && !this.director.busy && this.moveBusy === 0) this.applyView();
    if (!all && has('premove') && !s.premove) {
      this.cancelPremove();
      this.input.refresh();
    }
  }

  // ------------------------------------------------------------------
  // Seasons: the New Year theme runs from 1 December to 6 January
  // ------------------------------------------------------------------

  private async showPieceSet(): Promise<void> {
    await this.board.setPieceSet(shownPieceSet(settings.get()));
    if (this.game) this.hud.updateMaterial(this.game);
  }

  /** Follows the calendar and the player's choice: theme, piece set, canvas. */
  private syncSeason(): void {
    const changed = season.refresh(settings.get().holiday !== 'off');
    audio.music.season = season.current;
    // Evil Gotham does not celebrate: no season from the first moment of his game.
    const xmas = season.xmas && !season.muted;
    captionSeason.xmas = xmas;
    document.documentElement.classList.toggle('xmas', xmas);
    this.syncHolidayPieces();
    this.winter?.setActive(xmas);
    this.uiSnow.setActive(xmas);
    applyXmasDecor(xmas);
    // The title screen's music changes with the season at once.
    if (changed && this.mode === 'menu' && this.director?.musicOn) audio.music.play('calm', { force: true, fadeMs: 2200 });
  }

  /**
   * Puts the holiday piece set on once per season (remembering the set in
   * use), and puts the remembered set back when the season is over. A set
   * the player picks by hand in between is left alone.
   */
  private syncHolidayPieces(): void {
    const s = settings.get();
    const sets = audio.manifest.pieces;
    const valid = (id: string) => sets.some((p) => p.id === id);
    if (season.xmas) {
      const key = seasonKey(new Date());
      if (valid(XMAS_PIECE_SET) && s.holidayPieces?.season !== key) {
        settings.update({ holidayPieces: { season: key, prev: s.pieceSet }, pieceSet: XMAS_PIECE_SET });
      }
      return;
    }
    if (!s.holidayPieces) return;
    const prev = s.holidayPieces.prev;
    const patch: Partial<Settings> = { holidayPieces: null };
    if (s.pieceSet === XMAS_PIECE_SET && prev !== XMAS_PIECE_SET) {
      patch.pieceSet = valid(prev) ? prev : (audio.manifest.defaultPieces ?? 'cburnett');
    }
    settings.update(patch);
  }

  // ------------------------------------------------------------------
  // Stockfish models: one for the computer opponent, one for the judge, the
  // eval bar and the analysis board (Settings > Engine).
  // ------------------------------------------------------------------

  /** A model that was deleted (or never finished downloading) falls back to the built-in one. */
  private async checkEngines(): Promise<void> {
    const have = await installedEngines().catch(() => new Set<EngineId>([DEFAULT_ENGINE]));
    const s = settings.get();
    const patch: Partial<Settings> = {};
    if (!have.has(engineModel(s.engineOpponent).id)) patch.engineOpponent = DEFAULT_ENGINE;
    if (!have.has(engineModel(s.engineAnalysis).id)) patch.engineAnalysis = DEFAULT_ENGINE;
    if (Object.keys(patch).length) settings.update(patch);
  }

  private makeAnalyzer(id: EngineId): Analyzer {
    const a = createAnalyzer({ transport: () => engineTransport(id), initTimeoutMs: engineInitTimeoutMs(id) });
    a.setStrength(JUDGE_LEVELS[settings.get().judge] ?? JUDGE_LEVELS.balanced);
    this.hud.setStatus(t('engineLoading'));
    const settle = () => {
      if (this.analyzer === a) this.hud.setStatus(a.failed ? t('engineOff') : '');
    };
    a.ready.then(settle, settle);
    setTimeout(() => {
      if (this.analyzer === a && a.failed) this.hud.setStatus(t('engineOff'));
    }, engineInitTimeoutMs(id) + 500);
    return a;
  }

  /** Swaps the analysis engine; the live game is watched again and the analysis board restarts. */
  private useAnalysisEngine(id: EngineId): void {
    const old = this.analyzer;
    this.analyzer = this.makeAnalyzer(id);
    old.dispose();
    this.analyst.setTransport(() => engineTransport(id), engineInitTimeoutMs(id));
    const g = this.game;
    if (g && this.mode === 'game' && !g.isOver) this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
    if (this.analysisOn) {
      this.analysisFen = '';
      this.updateAnalysis();
    }
  }

  /** Think-time cap for the computer on a clock (a deep search must not flag). */
  private botBudget(g: Game): number {
    if (!g.isTimed || !g.tc || !g.aiColor) return 0;
    return Math.max(150, g.timeLeft(g.aiColor) / 30 + g.tc.incrementMs * 0.8);
  }

  // ------------------------------------------------------------------
  // Orientation: AI games show the human's side at the bottom; face-to-face
  // games turn everything toward the player to move.
  // ------------------------------------------------------------------

  /** Two people across a table on one device (setting on, or 'auto' on Android). */
  private faceToFace(g: Game | null = this.game): boolean {
    if (!g || g.opponent.kind !== 'human') return false;
    const f = settings.get().faceToFace;
    return f === 'on' || (f === 'auto' && platform === 'android');
  }

  /** Puts the board in the orientation the current game state wants, at once. */
  private applyView(): void {
    const g = this.game;
    let flipped = false;
    let rotated = false;
    if (g && this.mode === 'game') {
      if (g.opponent.kind === 'ai') flipped = g.opponent.color === 'w';
      else if (g.opponent.kind === 'lichess') flipped = g.opponent.color === 'b';
      else if (g.opponent.kind === 'tv') flipped = g.opponent.orientation === 'b';
      else if (this.faceToFace(g)) flipped = rotated = g.turn === 'b';
    }
    if (!this.faceToFace()) this.stage.dropGhost();
    this.setView(flipped, rotated);
  }

  private setView(flipped: boolean, rotated: boolean): void {
    this.stage.setView(flipped, rotated);
    this.syncHudOrientation();
    this.director.refreshBadge();
  }

  // ------------------------------------------------------------------
  // Premoves: against the computer, the player may queue a move while the
  // computer is to move (or its move still plays out). It is played the
  // moment the turn comes, if it is legal then; otherwise it is dropped.
  // ------------------------------------------------------------------

  /** The human's color in a game against the computer (null in two-player games). */
  private humanColor(g: Game): Color | null {
    return g.localColor;
  }

  /** The player may pick up pieces now, but only to queue a premove. */
  private premoveMode(): boolean {
    const g = this.game;
    if (!g || this.mode !== 'game' || g.isOver || g.isPaused || this.modal || this.turning || this.fxHeavy || this.boardTaken) return false;
    if (this.viewPly !== null || !settings.get().premove) return false;
    const me = this.humanColor(g);
    if (!me) return false;
    return g.turn !== me || this.director.busy || this.moveBusy > 0;
  }

  private targetsFrom(sq: string): { to: string; capture: boolean }[] {
    const g = this.game;
    if (!g) return [];
    if (this.analysisInput()) {
      return new Chess(this.analysisShownFen(g)).moves({ square: sq as Square, verbose: true }).map((m) => ({ to: m.to, capture: !!m.captured }));
    }
    // Once it is the player's turn by the rules (the computer's move still animating), the real moves apply.
    if (this.inputEnabled() || g.turn === this.humanColor(g)) return g.legalMovesFrom(sq).map((m) => ({ to: m.to, capture: !!m.captured }));
    const castling = g.fen.split(' ')[2] ?? '-';
    return premoveDests(g.chess.board(), sq, castling).map((to) => ({ to, capture: !!g.pieceAt(to) }));
  }

  /** From the input layer: play the move now, or queue it as a premove. */
  private onCommit(from: string, to: string): boolean {
    const g = this.game;
    if (!g) return false;
    if (this.analysisInput()) {
      void this.exploreCommit(from, to);
      return true;
    }
    if (this.inputEnabled()) {
      if (!g.isLegal(from, to)) return false;
      void this.commit(from, to);
      return true;
    }
    if (this.premoveMode()) {
      this.premove = { from, to };
      this.board.setPremove([from, to]);
      audio.play('select', { gain: 0.35, rate: 1.25 });
    }
    return false;
  }

  private cancelPremove(): void {
    if (!this.premove) return;
    this.premove = null;
    this.board.setPremove(null);
  }

  /** Called every frame: plays a queued premove as soon as the player may move. */
  private runPremove(): void {
    const pm = this.premove;
    const g = this.game;
    if (!pm || !g || !this.inputEnabled()) return;
    this.cancelPremove();
    if (!g.isLegal(pm.from, pm.to)) {
      // The computer's move made it impossible: drop it quietly, like lichess.
      this.input.refresh();
      return;
    }
    this.input.reset();
    // Premoved promotions become queens (there is no time to ask).
    const promotion: PieceType | undefined = g.needsPromotion(pm.from, pm.to) ? 'q' : undefined;
    void this.applyMove({ from: pm.from, to: pm.to, promotion });
  }

  // ------------------------------------------------------------------
  // Move history: the board can show any earlier position (only the view
  // changes, the game goes on). Arrows, the move list, the wheel and the
  // arrow keys browse it; a live move or a click on the board comes back.
  // ------------------------------------------------------------------

  /** Pieces, last move, check and captures for the position after `ply` plies. */
  private positionAt(g: Game, ply: number): Chess {
    return new Chess(ply <= 0 ? g.startFen : g.plies[ply - 1].fenAfter);
  }

  private nav(step: NavStep): void {
    const g = this.game;
    if (!g) return;
    const ex = this.explore;
    if (ex) {
      if (this.modal || this.director.busy) return;
      if (step === 'next' || step === 'last') {
        const to = step === 'next' ? Math.min(ex.moves.length, ex.cursor + 1) : ex.moves.length;
        if (to !== ex.cursor) {
          ex.cursor = to;
          this.queueExploreRender();
        }
        return;
      }
      if (step === 'prev' && ex.cursor > 0) {
        ex.cursor--;
        this.queueExploreRender();
        return;
      }
      // Before the side line's first move: back into the game's moves.
      this.exitExplore();
      if (step === 'first') this.navTo(0);
      else this.navTo(ex.base - 1);
      return;
    }
    const at = this.viewPly ?? g.plies.length;
    const to = step === 'first' ? 0 : step === 'prev' ? at - 1 : step === 'next' ? at + 1 : g.plies.length;
    // Analysis of a Lichess game (its effects were off while it was played): one step forward plays the move's cinematic.
    const analysis = g.isOver && g.externalClock && this.mode === 'game' && !this.endScene;
    if (analysis && this.director.busy) this.director.skip();
    this.cinematicStep = analysis && step === 'next';
    this.navTo(to);
  }

  /** Show the position after `ply` plies (the live one when ply reaches the end). */
  private navTo(ply: number): void {
    const g = this.game;
    if (!g || this.mode !== 'game' || this.modal || this.review.isOpen || this.endScene || this.boardTaken) return;
    if (this.explore) this.exitExplore();
    const total = g.plies.length;
    const target = Math.max(0, Math.min(total, Math.round(ply)));
    const next = target >= total ? null : target;
    if (next === this.viewPly) return;
    if (this.viewPly === null) {
      // Leaving the live position: nothing stays in hand.
      this.input.reset();
    }
    this.viewPly = next;
    this.shapes.clear();
    this.hud.setView(next);
    this.queueHistoryRender();
  }

  /** Back to the live position (a live move, a click on the board, a game action). */
  private leaveHistory(): void {
    if (this.viewPly === null) return;
    this.viewPly = null;
    this.shapes.clear();
    this.hud.setView(null);
    this.queueHistoryRender();
  }

  /**
   * Renders the wanted history position through the move queue, so it never
   * runs while a move animates, and a move queued after it finds the board on
   * the live position again.
   */
  private queueHistoryRender(): void {
    if (this.navQueued) return;
    this.navQueued = true;
    void this.enqueue(async () => {
      this.navQueued = false;
      await this.renderHistory();
    });
  }

  private async renderHistory(): Promise<void> {
    const g = this.game;
    if (!g || this.mode !== 'game') return;
    // The end scene runs outside the queue.
    while ((this.director.busy || this.turning) && this.game === g) await clock.wait(50, false);
    if (this.game !== g || this.mode !== 'game') return;
    const want = Math.min(this.viewPly ?? this.settledPly, this.settledPly);
    const from = this.shownPly;
    if (want !== from) {
      const cinematic = this.cinematicStep && want === from + 1 && g.isOver;
      this.cinematicStep = false;
      if (cinematic) await this.playAnalysisStep(g, from);
      else if (from >= 0 && Math.abs(want - from) === 1) await this.stepAnimation(g, from, want);
      if (this.game !== g) return;
      this.board.sync(this.positionAt(g, want).board());
      this.shownPly = want;
    }
    this.paintPosition(g, want);
  }

  /**
   * Analysis of a Lichess game: the move after `i` plies with its whole
   * cinematic (tactics, verdict), as it would have played in a local game.
   */
  private async playAnalysisStep(g: Game, i: number): Promise<void> {
    const p = g.plies[i];
    if (!p) return;
    try {
      const tmp = new Game({ tc: null, startFen: p.fenBefore });
      const applied = tmp.move({ from: p.from, to: p.to, promotion: p.promotion });
      if (!applied) return;
      const facts = this.analyzer.facts(p.fenBefore, p.uci, g.plies.slice(0, i).map((x) => x.uci));
      const drama = this.analyzer.drama(facts, p.verdict ?? null, { recentScores: g.plies.slice(Math.max(0, i - 8), i).map((x) => x.drama ?? 0) });
      this.moveBusy++;
      try {
        const follow = this.knownVerdict(p.verdict, facts, () => settings.get().verdicts !== 'off' && this.game === g);
        await this.director.playMove({
          facts: cinematicFacts(facts), drama, applied, replay: true, card: p.card,
          rookSacrifice: acceptedRookSacrifice(g.plies, i, facts), follow,
        });
        if (p.verdict && !follow.taken && settings.get().verdicts !== 'off' && this.game === g) await this.director.playVerdict(p.verdict, facts, true, 'live');
      } finally {
        this.moveBusy--;
      }
    } catch (err) {
      console.warn('[analysis step]', err);
    }
  }

  /** A verdict that is known before its move plays (analysis, highlights): its scene follows the move's at once. */
  private knownVerdict(v: MoveVerdict | undefined, facts: MoveFacts, wanted: () => boolean): Follow & { taken: boolean } {
    const follow = {
      taken: false,
      ready: Promise.resolve(),
      take: () => {
        if (follow.taken || !v || !wanted() || !this.director.hasScene(v)) return null;
        follow.taken = true;
        return () => this.director.playVerdict(v, facts, true, 'live', true);
      },
    };
    return follow;
  }

  /** Slides the pieces one ply forward or back, with the move's sound. */
  private async stepAnimation(g: Game, from: number, to: number): Promise<void> {
    const forward = to > from;
    const ply = g.plies[forward ? from : to];
    if (!ply) return;
    if (ply.gpt?.illegal) {
      // A rule-breaking move: its own animation forward, a rewind back.
      if (forward && ply.gpt.anim) await playForced({ fx: this.fx, board: this.board }, ply.gpt.anim, this.positionAt(g, to).board(), { quick: true });
      else audio.play('reverse', { gain: 0.4 });
      return;
    }
    await this.animatePly(ply, forward);
  }

  /** Slides one move's pieces forward (or takes it back), with its sound. */
  private async animatePly(ply: Pick<PlyRecord, 'fenBefore' | 'fenAfter' | 'piece' | 'from' | 'to' | 'captured' | 'promotion' | 'color'>, forward: boolean): Promise<void> {
    const before = new Chess(ply.fenBefore);
    const castle = ply.piece === 'k' && Math.abs(ply.from.charCodeAt(0) - ply.to.charCodeAt(0)) === 2;
    const rank = ply.from[1];
    const rook = castle ? (ply.to[0] === 'g' ? { from: 'h' + rank, to: 'f' + rank } : { from: 'a' + rank, to: 'd' + rank }) : null;
    const enPassant = ply.piece === 'p' && !!ply.captured && !before.get(ply.to as Parameters<Chess['get']>[0]);
    const capSq = ply.captured ? (enPassant ? ply.to[0] + ply.from[1] : ply.to) : null;
    const dur = 170;
    const anims: Promise<void>[] = [];
    if (forward) {
      const view = this.board.pieceAt(ply.from);
      if (capSq) {
        const victim = this.board.detach(capSq);
        if (victim) anims.push(this.board.fadeOut(victim, 150));
      }
      if (view) anims.push(this.board.moveView(view, ply.to, { dur }).then(() => {
        if (ply.promotion && !view.destroyed) this.board.promote(view, ply.promotion);
      }));
      const rv = rook && this.board.pieceAt(rook.from);
      if (rook && rv) anims.push(this.board.moveView(rv, rook.to, { dur }));
      const after = new Chess(ply.fenAfter);
      audio.play(after.inCheck() ? 'check' : castle ? 'castle' : ply.captured ? 'capture' : 'move', { gain: 0.55 });
    } else {
      const view = this.board.pieceAt(ply.to);
      if (view) {
        if (ply.promotion) this.board.promote(view, 'p');
        anims.push(this.board.moveView(view, ply.from, { dur }));
      }
      const rv = rook && this.board.pieceAt(rook.to);
      if (rook && rv) anims.push(this.board.moveView(rv, rook.from, { dur }));
      if (capSq && ply.captured && !this.board.pieceAt(capSq)) {
        const back = this.board.addPiece(capSq, ply.color === 'w' ? 'b' : 'w', ply.captured);
        back.alpha = 0;
        anims.push(clock.tween(back, { alpha: 1 }, dur, undefined, { scaled: false }));
      }
      audio.play(ply.captured ? 'capture' : 'move', { gain: 0.4, rate: 0.92 });
    }
    await Promise.all(anims);
  }

  /** Last move, check, captured pieces and verdict badge for the position after `ply` plies. */
  private paintPosition(g: Game, ply: number): void {
    const c = this.positionAt(g, ply);
    const last = ply > 0 ? g.plies[ply - 1] : null;
    this.board.setLastMove(last ? [last.from, last.to] : null);
    let king: string | null = null;
    if (c.inCheck()) for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === c.turn()) king = p.square;
    this.board.setCheck(king);
    this.board.setPremove(this.viewPly === null && this.premove ? [this.premove.from, this.premove.to] : null);
    const caps: { w: PieceType[]; b: PieceType[] } = { w: [], b: [] };
    for (const p of g.plies.slice(0, ply)) if (p.captured) caps[p.color].push(p.captured);
    const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let diff = 0;
    for (const row of c.board()) for (const p of row) if (p) diff += (p.color === 'w' ? 1 : -1) * value[p.type];
    this.hud.setMaterial(caps, diff);
    const s = settings.get();
    const showVerdicts = s.verdicts === 'live' || (s.verdicts === 'end' && g.isOver);
    const cls = last?.classification;
    if (last && cls && showVerdicts && BADGED.has(cls)) this.director.pinBadge(last.to, cls);
    else this.director.clearBadge();
    if (this.analysisOn) this.updateAnalysis();
  }

  /** A left press on the board: clears drawn arrows; while browsing, comes back to the live position. */
  private onBoardPress(sq: string | null): boolean {
    if (this.mode !== 'game') return false;
    if (sq) this.shapes.clear();
    // In the analysis of a finished game a tap on the board stays on the shown move.
    if (this.viewPly !== null && sq && !this.modal && !this.review.isOpen && !this.game?.isOver) {
      this.leaveHistory();
      return true;
    }
    return false;
  }

  /** Mouse wheel over the board browses the moves (down = forward), like lichess. */
  private onWheel(e: WheelEvent): void {
    const g = this.game;
    if (!g || this.mode !== 'game' || this.modal || this.review.isOpen || this.endScene) return;
    const c = this.stage.fromClient(e.clientX, e.clientY);
    const p = this.stage.screenToWorld(c.x, c.y);
    if (!this.stage.squareAt(p.x, p.y)) return;
    e.preventDefault();
    // Scrolling made by a finger on the board (touch drivers that turn a drag
    // into wheel steps) is not a request to step through the game.
    if (this.input.pressing || e.buttons !== 0) {
      this.wheelAcc = 0;
      return;
    }
    const now = performance.now();
    if (now - this.wheelAt > 300) this.wheelAcc = 0;
    this.wheelAt = now;
    // One move per wheel notch; a touchpad's stream of small deltas adds up to one first.
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (Math.sign(dy) !== Math.sign(this.wheelAcc)) this.wheelAcc = 0;
    this.wheelAcc += dy;
    if (Math.abs(this.wheelAcc) < 30) return;
    const forward = this.wheelAcc > 0;
    this.wheelAcc = 0;
    this.nav(forward ? 'next' : 'prev');
  }

  // ------------------------------------------------------------------
  // Post-game analysis: the finished game on the board, browsed with the
  // usual history controls, with Stockfish's two best lines (and arrows for
  // their first moves) for whatever position is shown.
  // ------------------------------------------------------------------

  /** Game over: close the review and analyze the game on the board. */
  private openAnalysis(): void {
    const g = this.game;
    this.review.close();
    if (!g || !g.isOver || this.mode !== 'game') return;
    this.hud.setOver(true);
    this.hud.show(true);
    this.analysisOn = true;
    this.analysisFen = '';
    this.updateAnalysis();
  }

  private closeAnalysis(): void {
    if (this.explore) {
      // The board shows a side line: bring the game's position back.
      this.explore = null;
      this.shownExplore = -1;
      if (this.game) this.queueHistoryRender();
    }
    if (!this.analysisOn && !this.analysisFen) return;
    this.analysisOn = false;
    this.analysisFen = '';
    window.clearTimeout(this.analysisTimer);
    this.analyst.stop();
    this.hud.setAnalysis(null);
    this.shapes.setAuto([]);
  }

  /** Starts the engine on the position the board shows (called after every history render). */
  private updateAnalysis(): void {
    const g = this.game;
    if (!g || !this.analysisOn || this.mode !== 'game') return;
    const ply = this.analysisPly(g);
    const fen = this.analysisShownFen(g);
    const ex = this.explore;
    const key = ex ? `${fen}|${ex.base}:${ex.cursor}/${ex.moves.map((m) => m.uci).join(' ')}` : fen;
    if (key === this.analysisFen) return;
    this.analysisFen = key;
    const next = ex ? undefined : g.plies[ply];
    const played = next
      ? {
          label: `${fen.split(' ')[5] ?? '1'}${next.color === 'w' ? '.' : '…'} ${next.san}`,
          uci: next.uci,
          cls: settings.get().verdicts === 'off' ? undefined : next.classification,
        }
      : undefined;
    const variation = ex
      ? {
          fen: ex.moves[0]?.fenBefore ?? fen,
          moves: ex.moves.map((m) => m.uci),
          cursor: ex.cursor,
          onJump: (i: number) => this.exploreJump(i),
          onBack: () => this.exitExplore(),
        }
      : undefined;
    const onLine = (uci: string) => this.playExplore(uci);
    const terminal = terminalState(fen);
    this.hud.setAnalysis({ fen, ev: null, played, terminal, failed: this.analyst.failed, variation, onLine });
    this.shapes.setAuto([]);
    if (terminal) {
      const c = new Chess(fen);
      const whiteWin = terminal === 'checkmate' ? (c.turn() === 'w' ? 0 : 100) : 50;
      this.hud.showEvalAt(whiteWin, terminal === 'checkmate' ? (whiteWin > 50 ? '1-0' : '0-1') : '½');
    }
    window.clearTimeout(this.analysisTimer);
    this.analyst.stop();
    if (terminal) return;
    // Stepping quickly through the moves only analyzes where the player stops.
    this.analysisTimer = window.setTimeout(() => {
      if (!this.analysisOn || this.analysisFen !== key) return;
      this.analyst.analyze(fen, (ev) => {
        if (!this.analysisOn || this.analysisFen !== key || this.game !== g) return;
        this.hud.setAnalysis({ fen, ev, played, terminal: null, variation, onLine });
        const best = ev.lines[0];
        if (best) this.hud.showEvalAt(winPercent(best.score), scoreToString(best.score));
        this.shapes.setAuto(
          ev.lines.slice(0, 2).map((l, i) => ({
            orig: l.uci.slice(0, 2),
            dest: l.uci.slice(2, 4),
            color: 0x003088,
            alpha: i === 0 ? 0.95 : 0.45,
            thin: i > 0,
          })),
        );
      });
    }, 140);
  }

  // ------------------------------------------------------------------
  // Continue from the analysis: on the analysis board of a finished game the
  // player moves the pieces (either side) to try other lines. The side line
  // branches from the game's position on the board; Stockfish keeps
  // analyzing whatever the board shows and draws its best moves as arrows.
  // The arrows/keys/wheel browse the side line; before its first move they go
  // back into the game's moves.
  // ------------------------------------------------------------------

  /** The analysis board takes moves now. */
  private analysisInput(): boolean {
    const g = this.game;
    return (
      this.mode === 'game' &&
      !!g &&
      g.isOver &&
      this.analysisOn &&
      !this.modal &&
      !this.review.isOpen &&
      !this.endScene &&
      !this.director.busy &&
      this.moveBusy === 0 &&
      !this.turning
    );
  }

  /** The game's ply the analysis board is at (the side line's start while exploring). */
  private analysisPly(g: Game): number {
    return this.explore ? this.explore.base : Math.min(this.viewPly ?? g.plies.length, g.plies.length);
  }

  /** FEN of the position on the analysis board. */
  private analysisShownFen(g: Game): string {
    const ex = this.explore;
    if (ex && ex.cursor > 0) return ex.moves[ex.cursor - 1].fenAfter;
    const ply = this.analysisPly(g);
    return ply <= 0 ? g.startFen : g.plies[ply - 1].fenAfter;
  }

  private async exploreCommit(from: string, to: string): Promise<void> {
    const g = this.game;
    if (!g || !this.analysisInput()) return;
    const c = new Chess(this.analysisShownFen(g));
    const moves = c.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (!moves.length) return;
    let promotion: PieceType | undefined;
    if (moves.some((m) => m.promotion)) {
      const choice = await this.askPromotion(c.turn(), from, to);
      if (!choice || this.game !== g) return;
      promotion = choice;
    }
    this.playExplore(from + to + (promotion ?? ''));
  }

  /** Plays a move on the analysis board (a drag, a tap, or a click on one of Stockfish's lines). */
  private playExplore(uci: string): void {
    const g = this.game;
    if (!g || !this.analysisInput()) return;
    const fen = this.analysisShownFen(g);
    const c = new Chess(fen);
    let m;
    try {
      m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return;
    }
    const mv: ExploreMove = {
      uci: m.from + m.to + (m.promotion ?? ''),
      san: m.san,
      from: m.from,
      to: m.to,
      color: m.color,
      piece: m.piece as PieceType,
      captured: m.captured as PieceType | undefined,
      promotion: m.promotion as PieceType | undefined,
      fenBefore: fen,
      fenAfter: c.fen(),
    };
    const ex = this.explore;
    if (!ex) {
      const base = this.analysisPly(g);
      // The move the game went on with: just step forward in the game (not a rule-breaking one that looks the same).
      if (g.plies[base]?.uci === mv.uci && !g.plies[base].gpt?.illegal) {
        this.navTo(base + 1);
        return;
      }
      this.explore = { base, moves: [mv], cursor: 1 };
    } else if (ex.moves[ex.cursor]?.uci === mv.uci) {
      ex.cursor++;
    } else {
      // A new branch from here replaces the rest of the side line.
      ex.moves = ex.moves.slice(0, ex.cursor);
      ex.moves.push(mv);
      ex.cursor = ex.moves.length;
    }
    this.input.reset();
    this.queueExploreRender();
  }

  /** Shows the side line after its first `i` moves. */
  private exploreJump(i: number): void {
    const ex = this.explore;
    if (!ex || this.modal) return;
    const to = Math.max(0, Math.min(ex.moves.length, i));
    if (to === ex.cursor) return;
    ex.cursor = to;
    this.queueExploreRender();
  }

  /** Leaves the side line: the board goes back to the game's position it started from. */
  private exitExplore(): void {
    const g = this.game;
    const ex = this.explore;
    if (!g || !ex) return;
    this.explore = null;
    this.shownExplore = -1;
    this.input.reset();
    this.viewPly = ex.base >= g.plies.length ? null : ex.base;
    this.hud.setView(this.viewPly);
    this.analysisFen = '';
    this.queueHistoryRender();
  }

  private queueExploreRender(): void {
    void this.enqueue(async () => {
      await this.renderExplore();
    });
  }

  private async renderExplore(): Promise<void> {
    const g = this.game;
    const ex = this.explore;
    if (!g || !ex || this.mode !== 'game') return;
    const want = ex.cursor;
    const from = this.shownExplore;
    // One step along the line, or onto it from the game's position: slide the piece.
    const onBase = from < 0 && this.shownPly === ex.base;
    if ((from >= 0 && Math.abs(want - from) === 1) || (onBase && want === 1)) {
      const forward = onBase || want > from;
      const mv = ex.moves[forward ? want - 1 : want];
      if (mv) await this.animatePly(mv, forward);
    }
    if (this.game !== g || this.explore !== ex) return;
    const fen = this.analysisShownFen(g);
    const c = new Chess(fen);
    this.board.sync(c.board());
    this.shownExplore = want;
    // At the line's start the board is on the game's own position again.
    this.shownPly = want === 0 ? ex.base : -1;
    const last = want > 0 ? ex.moves[want - 1] : ex.base > 0 ? g.plies[ex.base - 1] : null;
    this.board.setLastMove(last ? [last.from, last.to] : null);
    let king: string | null = null;
    if (c.inCheck()) for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === c.turn()) king = p.square;
    this.board.setCheck(king);
    const caps: { w: PieceType[]; b: PieceType[] } = { w: [], b: [] };
    for (const p of g.plies.slice(0, ex.base)) if (p.captured) caps[p.color].push(p.captured);
    for (const m of ex.moves.slice(0, want)) if (m.captured) caps[m.color].push(m.captured);
    const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let diff = 0;
    for (const row of c.board()) for (const p of row) if (p) diff += (p.color === 'w' ? 1 : -1) * value[p.type];
    this.hud.setMaterial(caps, diff);
    this.director.clearBadge();
    this.updateAnalysis();
  }

  private syncHudOrientation(): void {
    if (!this.hud) return;
    const rotated = this.stage.rotated;
    this.hud.setOrientation({ flipped: this.stage.flipped && !rotated, faceToFace: this.mode === 'game' && this.faceToFace(), facingBlack: rotated });
    document.body.classList.toggle('facing-b', rotated);
    document.body.classList.toggle('ftf', this.mode === 'game' && this.faceToFace());
  }

  /** Face-to-face: the pieces spin around to face the player to move, then the whole view follows. */
  private async turnToward(color: Color): Promise<void> {
    const want = color === 'b';
    if (this.stage.flipped === want && this.stage.rotated === want) return;
    this.turning = true;
    try {
      audio.play('swoosh', { gain: 0.32, rate: 0.85 });
      void clock.wait(TURN_MS - 190, false).then(() => this.hud.setTurning(this.turning));
      await this.board.turnPieces(TURN_MS);
      // The new view shows in one picture: canvas, coordinates, badge and toolbar together.
      await this.stage.dissolve(() => {
        if (this.mode === 'game' && this.faceToFace()) this.setView(want, want);
        this.board.resetTurn();
        this.hud.setTurning(false);
      });
    } finally {
      this.turning = false;
      this.hud.setTurning(false);
    }
  }

  private aiLevel(g: Game): number {
    return g.opponent.kind === 'ai' ? g.opponent.level : 3;
  }

  /** Lets the computer move when it is its turn (after every animation of the previous move). */
  private async playBot(g: Game): Promise<void> {
    if (this.game !== g || g.isOver || g.aiColor !== g.turn || this.mode !== 'game') return;
    if (this.isGpt(g)) return this.playGpt(g);
    if (this.isEvil(g)) return this.evil.turn(g);
    const ply = g.plies.length;
    const stale = () => this.game !== g || g.isOver || g.plies.length !== ply || this.mode !== 'game';
    const started = performance.now();
    this.bot.maxTimeMs = this.botBudget(g);
    const think = this.botThink ?? this.bot.think(g.fen, this.aiLevel(g));
    this.botThink = null;
    this.hud.setThinking(g.turn);
    let mv: BotMove | null = null;
    try {
      mv = await think;
      if (!mv && !stale()) mv = await this.bot.think(g.fen, this.aiLevel(g));
    } finally {
      this.hud.setThinking(null);
    }
    if (!mv || stale()) return;
    // Never reply instantly, and never in the middle of a cinematic or a dialog.
    const minMs = 380 + Math.random() * 520;
    while (performance.now() - started < minMs || g.isPaused || this.modal || this.director.busy || this.moveBusy > 0) {
      await clock.wait(80, false);
      if (stale()) return;
    }
    await this.applyMove({ from: mv.from, to: mv.to, promotion: mv.promotion as PieceType | undefined });
  }

  // ------------------------------------------------------------------
  // The ChatGPT opponent: a parody. Stockfish plays a language model that
  // slowly loses track of the board (gpt/brain.ts); its rule-breaking moves
  // are written over the position (Game.forceMove) and get their own
  // animations (gpt/anim.ts). It talks in the chat (gpt/chat.ts).
  // ------------------------------------------------------------------

  private isGpt(g: Game | null = this.game): boolean {
    return !!g && g.opponent.kind === 'ai' && g.opponent.persona === 'gpt';
  }

  /** A new game (or none): its brain (restored with a saved game), a fresh chat. */
  private setupGpt(g: Game | null): void {
    this.gptChat.reset();
    this.gptEpoch++;
    this.gptTurn = false;
    this.gptRetry = { ply: -1, n: 0 };
    if (!g || !this.isGpt(g)) {
      this.gpt = null;
      this.gptChat.show(false);
      this.hud?.attachChat(this.gptChat.el, false);
      return;
    }
    this.gpt = new GptBrain(g.gptState ? restoreState(g.gptState) : undefined);
    g.gptState = this.gpt.state;
    this.hud.attachChat(this.gptChat.el, true);
    this.hud.layout(this.stage.physLayout);
    this.gptChat.show(true);
    this.gptChat.setContext(this.gpt.context);
    this.gptChat.note(t('gptChatNote'));
  }

  private gptLite(g: Game): GameLite {
    return { fen: g.fen, startFen: g.startFen, plies: g.plies, gptColor: g.aiColor! };
  }

  /** One of its lines, streamed into the chat. */
  private async gptSay(g: Game, key: TalkKey, vars?: Record<string, string | number>, o: { thoughtMs?: number } = {}): Promise<void> {
    if (this.game !== g || !this.gpt) return;
    await this.gptChat.say(say({ key, vars }, settings.get().lang), o);
  }

  /** Its turn: maybe an argument about the player's move, then its move (legal or not) and what it says about it. */
  private async playGpt(g: Game): Promise<void> {
    const brain = this.gpt;
    if (!brain || this.gptTurn) return;
    const epoch = this.gptEpoch;
    this.gptTurn = true;
    try {
      await this.gptTurnInner(g, brain);
    } catch (err) {
      console.error('[gpt]', err);
    } finally {
      if (this.gptEpoch === epoch) {
        this.gptTurn = false;
        this.gptChat.typing(false);
        this.hud.setThinking(null);
      }
    }
    if (this.gptEpoch !== epoch) return;
    // A turn that ended without a move (an interrupted argument) is picked up again, a few times at most.
    const key = g.plies.length;
    this.gptRetry = this.gptRetry.ply === key ? { ply: key, n: this.gptRetry.n + 1 } : { ply: key, n: 0 };
    if (this.gptRetry.n < 3 && this.game === g && !g.isOver && g.aiColor === g.turn && this.mode === 'game' && !this.gptTurn && this.gpt === brain) {
      window.setTimeout(() => {
        if (this.game === g && !g.isOver && g.aiColor === g.turn && !this.gptTurn) void this.playGpt(g);
      }, 400);
    }
  }

  private async gptTurnInner(g: Game, brain: GptBrain): Promise<void> {
    const ply = g.plies.length;
    const stale = () => this.game !== g || g.isOver || g.plies.length !== ply || this.mode !== 'game' || this.gpt !== brain || g.aiColor !== g.turn;
    const lang = settings.get().lang;
    const chat = this.gptChat;
    const me = g.aiColor!;
    const ctx = { fx: this.fx, board: this.board };
    let started = performance.now();
    const free = async (minMs = 0): Promise<boolean> => {
      while (performance.now() - started < minMs || g.isPaused || this.modal || this.director.busy || this.moveBusy > 0 || this.turning) {
        await clock.wait(80, false);
        if (stale()) return false;
      }
      return !stale();
    };
    if (!(await free())) return;
    // Its thinking starts once the player's move has played out.
    started = performance.now();
    this.hud.setThinking(me);
    chat.typing(true);

    // It may not accept the player's (legal) move.
    const obj = brain.objection(this.gptLite(g));
    if (obj) {
      this.persist();
      if (!(await free(650))) return;
      g.holdClock();
      try {
        audio.play('notify', { gain: 0.5 });
        await chat.say(say({ key: obj.key, vars: obj.vars }, lang));
        if (stale()) return;
        if (obj.mode === 'revert') {
          const f = brain.revertMove(this.gptLite(g));
          if (f) {
            chat.setContext(brain.context);
            await this.applyGptForced(g, f, {});
            void this.gptSay(g, 'revert', { piece: f.piece, to: f.to });
            return;
          }
        } else {
          const ans = await chat.ask([
            { label: t('gptItsLegal'), value: 'legal', kind: 'primary' },
            { label: t('gptTakeBack'), value: 'undo' },
          ]);
          if (stale() || ans === null) return;
          chat.user(ans === 'legal' ? t('gptItsLegal') : t('gptTakeBack'));
          if (ans === 'undo') {
            this.analyzer.stop();
            g.undo();
            this.afterUndo(g);
            await chat.say(say({ key: 'takebackAck' }, lang));
            return;
          }
          chat.typing(true);
          await chat.say(say({ key: 'concede', vars: obj.vars }, lang));
          if (stale()) return;
        }
      } finally {
        g.releaseClock();
      }
      chat.setContext(brain.context);
      chat.typing(true);
      started = performance.now();
    }

    // Its move: the brain asks Stockfish (about the board it believes in).
    this.bot.maxTimeMs = this.botBudget(g);
    const plan = await brain.plan(this.gptLite(g), { lines: (fen, o) => this.bot.lines(fen, o) });
    if (!plan || stale()) return;
    chat.setContext(brain.context);
    // On a short clock it types fast and does not linger (its own time is running).
    const hurry = g.isTimed && g.timeLeft(me) < 45_000;
    if (!(await free(hurry ? 120 : 420 + Math.random() * 680))) return;
    const thought = performance.now() - started;
    const talk = plan.talk.map((x) => say(x, lang)).filter(Boolean);
    for (let i = 0; i < talk.length; i++) {
      if (i > 0) chat.typing(true);
      await chat.say(talk[i], { thoughtMs: i === 0 ? thought : undefined, fast: hurry });
      if (stale()) return;
    }
    if (!(await free())) return;
    this.leaveHistory();
    if (plan.regenerate) {
      const alt = plan.regenerate;
      await this.enqueue(() => playRegenerate(ctx, alt.from, alt.to));
      if (stale()) return;
    }
    const toSq = plan.forced ? plan.forced.to : plan.legal!.to;
    if (plan.legal) {
      const m = plan.legal;
      if (plan.offboard) {
        const bad = plan.offboard;
        await this.enqueue(() => playOffboard(ctx, m.from, bad));
        if (stale()) return;
      }
      await this.applyMove({ from: m.from, to: m.to, promotion: m.promotion });
      const last = g.plies[ply];
      if (last && last.color === me) last.gpt = { kind: 'legal', ...(plan.claim ? { claim: plan.claim } : {}) };
      if (plan.claim) this.refreshHud();
    } else if (plan.forced) {
      await this.applyGptForced(g, plan.forced, plan);
    }
    if (this.game !== g) return;
    // What it claims about the move, once the move has played out.
    if (plan.claim) {
      const claim = plan.claim;
      void this.enqueue(async () => {
        if (this.game !== g) return;
        const king = g.kingSquare(me === 'w' ? 'b' : 'w');
        if (!king) return;
        if (claim === 'check') await playFakeCheck(ctx, toSq, king);
        else await playFakeMate(ctx, king, t('gptMate'));
      });
    }
    chat.typing(false);
    this.hud.setThinking(null);
    for (const x of plan.after) {
      if (this.game !== g) return;
      await chat.say(say(x, lang));
    }
    this.persist();
  }

  /** Plays one of its rule-breaking moves: the position is written over, then animated. */
  private applyGptForced(g: Game, f: ForcedMove, plan: Pick<GptPlan, 'claim' | 'offboard'>): Promise<void> {
    const me = g.aiColor!;
    const input: ForcedInput = {
      from: f.from,
      to: f.to,
      piece: f.piece,
      san: f.san,
      fenAfter: f.fenAfter,
      captured: f.captured && f.captured.color !== me ? f.captured.type : undefined,
      gpt: { illegal: true, kind: f.kind, ...(plan.claim ? { claim: plan.claim } : {}), anim: animOf(f) },
    };
    return this.applyForced(g, input, f.kind === 'pass' ? 20 : 72, async () => {
      const ctx = { fx: this.fx, board: this.board };
      if (plan.offboard && f.realFrom) await playOffboard(ctx, f.realFrom, plan.offboard);
      await playForced(ctx, animOf(f), g.chess.board());
    });
  }

  /** Writes a rule-breaking move of the computer's over the position and plays its animation. */
  private async applyForced(g: Game, input: ForcedInput, drama: number, animate: () => Promise<void>): Promise<void> {
    const me = g.aiColor!;
    this.leaveHistory();
    const res = g.forceMove(input);
    if (!res) {
      this.board.sync(g.chess.board());
      return;
    }
    const plyIndex = g.plies.length - 1;
    res.ply.drama = drama;
    this.moveBusy++;
    const holdClock = settings.get().pauseClockDuringFx && g.isTimed;
    if (holdClock) g.holdClock();
    try {
      this.input.refresh();
      this.director.resetLowTime(me);
      // The piece biographies start over from the new position.
      try {
        this.chron = new Chronicle(input.fenAfter);
      } catch {
        this.chron = null;
      }
      this.plyStory[plyIndex] = undefined;
      this.refreshHud();
      this.persist();
      await this.enqueue(async () => {
        if (this.game !== g) return;
        await animate();
        if (this.game !== g) return;
        this.board.sync(g.chess.board());
        this.shownPly = this.settledPly = plyIndex + 1;
        this.board.setLastMove([input.from, input.to]);
        this.updateCheck();
        if (this.viewPly === null) this.hud.updateMaterial(g);
        else this.queueHistoryRender();
      });
    } finally {
      this.moveBusy = Math.max(0, this.moveBusy - 1);
      if (holdClock) g.releaseClock();
      this.input.refresh();
    }
    if (res.result) void this.onGameEnd();
    else this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
  }

  /** Its last word when the game is over. */
  private gptGameOver(g: Game): void {
    const r = g.result;
    const me = g.aiColor;
    if (!r || !me) return;
    if (r.reason === 'checkmate' && r.winner && r.winner !== me) {
      // It names a square it believes its king could still go to.
      const k = g.kingSquare(me) ?? (me === 'w' ? 'e1' : 'e8');
      const f = k.charCodeAt(0) - 97;
      const rk = Number(k[1]);
      const near: string[] = [];
      for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
        const nf = f + df;
        const nr = rk + dr;
        if ((df || dr) && nf >= 0 && nf < 8 && nr >= 1 && nr <= 8) near.push(String.fromCharCode(97 + nf) + nr);
      }
      void this.gptSay(g, 'mated', { sq: near[Math.floor(Math.random() * near.length)] ?? k });
    }
  }

  // ------------------------------------------------------------------
  // Evil Gotham: Stockfish at full strength behind a parody of the meme. The
  // mode itself (his mind, his talk, the laser, the dark) is in evil/; here
  // it only gets its hands on the game.
  // ------------------------------------------------------------------

  private isEvil(g: Game | null = this.game): boolean {
    return !!g && g.opponent.kind === 'ai' && g.opponent.persona === 'evil';
  }

  private makeEvil(): EvilMode {
    const idle = (g: Game) => this.game === g && this.mode === 'game';
    return new EvilMode({
      stage: this.stage,
      board: () => this.board,
      fx: () => this.fx,
      live: (g) => idle(g) && !g.isOver,
      shown: idle,
      busy: (g) => g.isPaused || this.modal || this.director.busy || this.moveBusy > 0 || this.turning,
      held: (g) => g.isPaused || this.modal,
      queue: (fn) => this.enqueue(fn),
      world: (on) => this.setEvilWorld(on),
      thinking: (on) => this.hud.setThinking(on ? (this.game?.aiColor ?? null) : null),
      slam: () => {
        const up = this.game?.aiColor === 'w';
        this.hud.evalSlam(up ? 88 : 12, up ? '+3.6' : '-3.6', 'swing');
      },
      lines: (g, o) => {
        this.bot.maxTimeMs = this.botBudget(g);
        return this.bot.lines(g.fen, { multiPv: o.multiPv, depth: Math.max(30, this.bot.depth), timeMs: 2400, skill: 20 });
      },
      move: (m) => {
        this.leaveHistory();
        return this.applyMove(m);
      },
      laser: (g, plan, shoot) => this.applyEvilLaser(g, plan, shoot),
      undo: (g) => {
        this.analyzer.stop();
        this.bot.cancel();
        g.undo();
        this.afterUndo(g, true);
      },
      restore: (g) => {
        const last = g.plies[g.plies.length - 1];
        this.board.setPosition(g.chess.board());
        this.board.setLastMove(last ? [last.from, last.to] : null);
        this.updateCheck();
      },
      clearBadge: () => this.director.clearBadge(),
      take: (on) => {
        if (on) {
          this.leaveHistory();
          this.input.reset();
        }
        this.boardTaken = on;
        this.shapes.setHidden(on || this.fxHeavy);
      },
      repaint: (g) => {
        this.board.setPosition(g.chess.board());
        this.paintPosition(g, g.plies.length);
      },
      persist: () => this.persist(),
    });
  }

  private applyEvilLaser(g: Game, plan: LaserPlan, shoot: () => Promise<void>): Promise<void> {
    const { sq, piece, color } = plan;
    const input: ForcedInput = {
      from: sq,
      to: sq,
      piece,
      san: plan.san,
      fenAfter: plan.fenAfter,
      captured: plan.kind === 'erase' ? piece : undefined,
      gpt: { illegal: true, kind: 'laser', anim: { kind: 'laser', from: sq, to: sq, piece, color, realFrom: null, jumped: [] } },
    };
    return this.applyForced(g, input, 80, shoot);
  }

  /** The New Year decorations and the holiday pieces go, or come back. */
  private muteSeason(on: boolean): void {
    if (season.muted === on) return;
    const pieces = shownPieceSet(settings.get());
    season.muted = on;
    if (shownPieceSet(settings.get()) !== pieces) void this.showPieceSet();
    this.syncSeason();
  }

  /** The New Year decorations, the game's music (he has his own) and the warm backdrop go while he is here. */
  private setEvilWorld(on: boolean): void {
    this.muteSeason(on);
    if (on === this.evilWorld) return;
    this.evilWorld = on;
    document.documentElement.classList.toggle('evil-world', on);
    audio.music.setWorld(on ? 'evil' : null, on ? 30 : 600);
    this.director.musicOn = settings.get().musicVolume > 0.01 && !on;
    if (!on) this.stage.setAmbience();
    this.syncSeason();
    if (on) this.stage.setAmbience({ backdrop: Texture.WHITE, tint: 0x000000, glow: 0x7a0f0a, glowAlpha: 0.05, beams: 0x000000 });
  }

  /** The opponents with a face of their own: whoever plays this game, and nobody else. */
  private setupPersona(g: Game | null): void {
    this.setupGpt(g);
    const evil = this.isEvil(g);
    if (!evil && (this.evilWorld || this.evil.scene.active)) this.evil.disappear();
    this.muteSeason(evil);
    this.evil.setup(evil ? g : null);
    this.attachPersona(g);
  }

  private attachPersona(g: Game | null): void {
    const evil = this.isEvil(g);
    this.hud.attachChat(this.evil.panel.el, evil || !!this.gpt);
    this.hud.root.classList.toggle('evil-on', evil);
    if (evil) this.hud.layout(this.stage.physLayout);
  }

  private buildHud(): void {
    const old = this.hud;
    this.hud = new Hud(document.getElementById('hud')!, {
      nav: (step) => this.nav(step),
      jump: (ply) => this.navTo(ply),
      review: () => this.reopenReview(),
      takeback: () => void this.takeback(),
      draw: () => void this.offerDraw(),
      resign: () => void this.resign(),
      settings: () => {
        this.modal = true;
        openSettings(() => (this.modal = false));
      },
      menu: () => void this.toMenu(),
      fullscreen: () => void this.toggleFullscreen(),
      pause: () => void this.pause(),
      chat: () => this.chat.toggle(),
      channels: () => this.showLobby('tv'),
      lichess: () => this.openOnLichess(),
    });
    this.hud.setMode(this.mode === 'game' && this.game?.isOnline ? 'online' : this.mode === 'game' && this.game?.isSpectating ? 'tv' : 'local');
    if (old) {
      old.root.remove();
    }
    this.gptChat.relabel();
    this.hud.attachChat(this.gptChat.el, !!this.gpt);
    this.attachPersona(this.mode === 'game' ? this.game : null);
    this.hud.layout(this.stage.physLayout);
    this.hud.show(this.mode === 'game');
    this.syncHudOrientation();
    if (this.game) {
      this.refreshHud();
      this.hud.setView(this.viewPly);
    }
    // A new HUD (language change) starts without the analysis: show it again.
    if (this.analysisOn) {
      this.analysisFen = '';
      this.updateAnalysis();
    }
  }

  private reopenReview(): void {
    const g = this.game;
    if (!g || !g.isOver || this.mode !== 'game' || this.review.isOpen || this.endScene) return;
    this.closeAnalysis();
    this.leaveHistory();
    this.review.open(g, settings.get().lang, 0);
  }

  // ------------------------------------------------------------------
  // Frame tick
  // ------------------------------------------------------------------

  private tick(dt: number): void {
    if (this.fpsEl) {
      const now = performance.now();
      this.fpsFrames.push(now);
      while (this.fpsFrames.length && now - this.fpsFrames[0] > 1000) this.fpsFrames.shift();
      if (this.fpsFrames.length % 10 === 0) {
        const r = this.stage.app.renderer;
        this.fpsEl.textContent = `${this.fpsFrames.length} FPS · Q${this.qualityLevel} · ${r.resolution.toFixed(2)}x · ${this.fx.tilted ? 'TILT ' : ''}${this.director.busy ? 'FX' : ''}`;
      }
    }
    clock.update(dt);
    if (!this.director.busy && this.moveBusy === 0 && !this.board.held && this.mode !== 'boot') this.fx.warmUp(dt);
    this.fx.update();
    this.winter.update(dt);
    const g = this.game;
    if (g && this.mode === 'game') {
      if (this.premove) this.runPremove();
      const now = performance.now();
      if (g.tick(now)) void this.onGameEnd();
      this.hud.updateClocks(g, now);
      if (g.isTimed && !g.isOver && g.isClockRunning() && g.tc) {
        const ms = g.timeLeft(g.turn, now);
        const lowLine = Math.min(30_000, Math.max(10_000, g.tc.initialMs * 0.1));
        if (ms < lowLine) {
          const sec = Math.floor(ms / 1000);
          if (sec !== this.lastPulse && !this.director.busy && !this.tvPlain(g)) {
            this.lastPulse = sec;
            this.director.lowTimePulse(g.turn, ms);
          }
        }
      }
      this.saveTick += dt;
      if (this.saveTick > 3000 && g.isClockRunning()) {
        this.saveTick = 0;
        this.persist();
      }
    }
    // Adaptive quality: watch frame times while effects run.
    if (settings.get().quality === 'auto' && this.director.busy) {
      this.fpsSamples.push(dt);
      if (this.fpsSamples.length >= 90) {
        const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
        this.fpsSamples = [];
        if (avg > 26 && this.qualityLevel > 0) {
          this.slow = true;
          console.info('[quality] too slow, avg frame', avg.toFixed(1));
        }
      }
    } else if (this.slow && !this.director.busy && this.moveBusy === 0) {
      // Applied between the cinematics: it resizes the canvas, which would show as a stop in the middle of one.
      this.slow = false;
      if (settings.get().quality === 'auto' && this.qualityLevel > 0) this.applyQuality((this.qualityLevel - 1) as QualityLevel);
    }
  }

  private inputEnabled(): boolean {
    const g = this.game;
    return (
      this.mode === 'game' &&
      !!g &&
      !g.isOver &&
      !g.isPaused &&
      !this.director.busy &&
      this.moveBusy === 0 &&
      !this.modal &&
      !this.turning &&
      this.viewPly === null &&
      g.isLocal(g.turn)
    );
  }

  private onDirectorBusy(b: boolean, heavy: boolean): void {
    this.skipPill.show(b && heavy && this.mode !== 'menu');
    this.hud.dim(b && heavy);
    this.fxHeavy = b && heavy;
    this.shapes?.setHidden(this.fxHeavy);
    // A cinematic takes the board: whatever was in hand goes back; afterwards the selection's targets may change.
    if (this.fxHeavy) this.input?.reset();
    else this.input?.refresh();
    const g = this.game;
    if (!g || this.mode !== 'game') return;
    if (b && settings.get().pauseClockDuringFx && !this.clockHeld) {
      this.clockHeld = true;
      g.holdClock();
    } else if (!b && this.clockHeld) {
      this.clockHeld = false;
      g.releaseClock();
    }
  }

  /** Board work queued or running (move animations, verdicts, history renders). */
  private queueDepth = 0;
  /** Bumped when the board changes hands (Lichess game, TV, menu): queued work of the game before is dropped. */
  private queueGen = 0;

  private enqueue(fn: () => Promise<void>): Promise<void> {
    this.queueDepth++;
    const gen = this.queueGen;
    const p = this.queue
      // Work queued for a game the board has since left is dropped.
      .then(() => (gen === this.queueGen ? fn() : undefined))
      .catch((err) => console.error('[queue]', err))
      .finally(() => this.queueDepth--);
    this.queue = p;
    return p;
  }

  /** The board goes to another game: what was queued for the one before never plays, and what is playing is cut short. */
  private dropQueued(): void {
    this.queueGen++;
    this.director.skip();
  }

  // ------------------------------------------------------------------
  // Menu / game lifecycle
  // ------------------------------------------------------------------

  showMenu(): void {
    this.leaveLichess();
    this.replayToken++;
    this.setupPersona(null);
    this.closeAnalysis();
    // The analysis engine is only needed after a game: free its worker.
    this.analyst.dispose();
    this.bot.cancel();
    this.botThink = null;
    this.review.close();
    this.closeReelButton();
    this.mode = 'menu';
    this.hud.show(false);
    this.setView(false, false);
    this.setLayout('menu');
    this.fx.reset();
    this.director.clearBadge();
    this.applySettings(settings.get(), ['masterVolume']);
    this.syncSeason();
    this.syncLichessMeta();
    // Reset the previous panel before reading storage. Channels or sign-in
    // can open a new panel while the native save is still loading.
    this.menu.composerEl.classList.remove('open');
    void loadJSON<SavedGame>(SAVE_KEY).then((saved) => {
      if (this.mode === 'menu') this.menu.show(saved);
    });
    this.board.setLastMove(null);
    this.board.setCheck(null);
    this.resetBoardState();
    this.attractPromise = this.runAttract();
  }

  /** Stop the title-screen attract loop and wait until it let go of the board. */
  private async stopAttract(): Promise<void> {
    this.attractToken++;
    this.director.skip();
    await this.attractPromise;
    this.fx.reset();
    this.setLayout('game');
  }

  private setLayout(mode: 'game' | 'menu' | 'cinema'): void {
    if (this.stage.layoutMode === mode) return;
    this.stage.layoutMode = mode;
    this.stage.relayout(true);
  }

  /** Real-time wait that ends early when `alive()` turns false. */
  private async idle(ms: number, alive: () => boolean): Promise<void> {
    const end = performance.now() + ms;
    while (alive() && performance.now() < end) await clock.wait(Math.min(100, end - performance.now()), false);
  }

  /** A new position on the board: no premove, no history view, no drawings, nothing in hand. */
  private resetBoardState(): void {
    this.premove = null;
    this.board.setPremove(null);
    this.viewPly = null;
    this.input?.reset();
    this.shapes?.clear();
    this.hud?.setView(null);
  }

  async startGame(
    tc: TimeControl | null,
    names: { w: string; b: string },
    opponent: OpponentSpec = { kind: 'human' },
    from: { startFen: string; challenge: string; intro: string } | null = null,
  ): Promise<void> {
    this.leaveLichess();
    this.menu.hide();
    await this.stopAttract();
    this.review.close();
    this.closeAnalysis();
    this.fx.reset();
    this.bot.cancel();
    this.botThink = null;
    if (opponent.kind === 'ai') {
      this.bot.preload();
      const bot = opponent.persona === 'gpt' ? 'ChatGPT' : opponent.persona === 'evil' ? 'EVIL GOTHAM' : `STOCKFISH ${opponent.level}`;
      names = opponent.color === 'w' ? { w: bot, b: names.b || names.w || t('you') } : { w: names.w || t('you'), b: bot };
    }
    const g = new Game({ tc, names, opponent, startFen: from?.startFen, challenge: from?.challenge });
    this.game = g;
    this.setupPersona(g);
    this.mode = 'game';
    this.applyView();
    this.resetStory(g);
    this.applySettings(settings.get(), ['masterVolume']);
    this.director.newGame();
    this.board.setPosition(g.chess.board());
    this.winter.freshSnow();
    this.shownPly = this.settledPly = 0;
    this.endScene = false;
    this.resetBoardState();
    this.board.setLastMove(null);
    this.board.setCheck(null);
    this.hud.resetEval();
    this.refreshHud();
    this.hud.show(true);
    this.persist();
    const clockLabel = tc ? `${tc.initialMs / 60000}+${tc.incrementMs / 1000}` : t('untimed');
    const sub = from ? from.intro : clockLabel;
    this.moveBusy++;
    try {
      if (this.isEvil(g)) await this.evil.intro(g, this.evilWorld);
      else await this.director.playIntro({ w: (names.w || t('white')).toUpperCase(), b: (names.b || t('black')).toUpperCase() }, sub.toUpperCase());
    } finally {
      this.moveBusy--;
    }
    if (this.game !== g || this.mode !== 'game') return;
    g.setPaused(false);
    const watch = () => this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
    if (this.isEvil(g)) {
      // His verdict on the player stands for a moment before the engine corrects it.
      window.setTimeout(() => this.game === g && this.mode === 'game' && !g.plies.length && watch(), 2600);
      this.evil.greet(g, this.evilMet ? 'again' : 'first');
      this.evilMet = true;
    } else watch();
    if (this.isGpt(g)) await this.gptSay(g, 'hello', { color: colorName(g.aiColor!).toLocaleLowerCase(settings.get().lang === 'tr' ? 'tr-TR' : 'en-US') });
    if (g.aiColor === g.turn) void this.playBot(g);
  }

  /** A World Championship position: the player takes the winner's side against Stockfish. */
  private async startChampionship(pick: ChampionPick): Promise<void> {
    const p = pick.position;
    const me = settings.get().names.w.trim();
    // The champion's name is uppercased here so Turkish casing does not turn Steinitz into STEİNİTZ.
    const champ = championOf(p).toUpperCase();
    const name = me ? `${me} · ${champ}` : t('youAs', { name: champ });
    await this.startGame(pick.tc, { w: name, b: name }, { kind: 'ai', level: pick.level, color: p.winner === 'w' ? 'b' : 'w' }, {
      startFen: p.fen,
      challenge: p.id,
      intro: `${positionTitle(p)} · ${p.year}`,
    });
  }

  /** From the review of a championship game: the next position, same level and clock. */
  private nextChampionship(): void {
    const g = this.game;
    const cur = championById(g?.challenge);
    if (!g || !cur) return;
    const i = CHAMPIONSHIP_POSITIONS.indexOf(cur);
    const next = CHAMPIONSHIP_POSITIONS[(i + 1) % CHAMPIONSHIP_POSITIONS.length];
    settings.update({ lastChampion: next.id });
    void this.startChampionship({ position: next, level: this.aiLevel(g), tc: g.tc });
  }

  async resumeSaved(saved?: SavedGame | null): Promise<void> {
    this.leaveLichess();
    await this.stopAttract();
    const data = saved ?? (await loadJSON<SavedGame>(SAVE_KEY));
    if (!data) {
      this.showMenu();
      return;
    }
    this.menu.hide();
    this.closeAnalysis();
    this.fx.reset();
    const g = Game.restore(data);
    this.bot.cancel();
    this.botThink = null;
    this.game = g;
    this.setupPersona(g);
    this.mode = 'game';
    this.applyView();
    this.resetStory(g);
    this.applySettings(settings.get(), ['masterVolume']);
    this.director.newGame();
    this.board.setPosition(g.chess.board());
    this.shownPly = this.settledPly = g.plies.length;
    this.endScene = false;
    this.resetBoardState();
    const last = g.plies[g.plies.length - 1];
    this.board.setLastMove(last ? [last.from, last.to] : null);
    this.updateCheck();
    this.hud.resetEval();
    this.refreshHud();
    this.hud.show(true);
    if (this.isEvil(g)) this.evil.appear();
    if (g.isOver) {
      void this.onGameEnd(true);
      return;
    }
    this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
    this.modal = true;
    await curtain(t('resumeTitle'), `${g.names.w || t('white')} ${t('vs')} ${g.names.b || t('black')} · ${t('moveN', { n: savedMoveNo(g.serialize()) })} — ${t('resumeHint')}`, {
      label: t('home'),
      onClick: () => {
        this.modal = false;
        this.showMenu();
      },
    });
    if (this.mode !== 'game' || this.game !== g) return;
    this.modal = false;
    g.setPaused(false);
    this.director.pickMusic(0.1);
    if (this.isEvil(g)) this.evil.resume(g);
    if (g.aiColor === g.turn) void this.playBot(g);
  }

  private refreshHud(): void {
    const g = this.game;
    if (!g) return;
    this.hud.setStart(g.startFen);
    this.hud.setNames(g.names);
    this.hud.updateClocks(g);
    // While browsing, the cards show the captures of the position on the board.
    if (this.viewPly === null) this.hud.updateMaterial(g);
    this.hud.updateMoves(g.plies, settings.get().verdicts === 'live' || g.isOver);
    this.hud.updateTension(g.plies);
    this.hud.setOver(g.isOver);
  }

  private persist(): void {
    // Lichess games live on Lichess: the saved local game stays as it was.
    if (!this.game || this.mode === 'replay' || this.demo || this.game === this.demoGame || this.game.externalClock) return;
    saveJSONSoon(SAVE_KEY, this.game.serialize(), 300);
  }

  private persistNow(): void {
    if (!this.game || this.mode === 'replay' || this.demo || this.game === this.demoGame || this.game.externalClock) return;
    void saveJSON(SAVE_KEY, this.game.serialize());
  }

  private updateCheck(): void {
    const g = this.game;
    if (!g) return;
    this.board.setCheck(g.chess.inCheck() ? g.kingSquare(g.turn) : null);
  }

  // ------------------------------------------------------------------
  // Moves
  // ------------------------------------------------------------------

  private async commit(from: string, to: string): Promise<void> {
    const g = this.game;
    if (!g || !this.inputEnabled()) return;
    if (!g.isLegal(from, to)) {
      return;
    }
    let promotion: PieceType | undefined;
    if (g.needsPromotion(from, to)) {
      const choice = await this.askPromotion(g.turn, from, to);
      if (!choice) return;
      promotion = choice;
    }
    await this.applyMove({ from, to, promotion });
  }

  /** The promotion picker over the target square (auto-queen skips it). Null = canceled, piece back home. */
  private async askPromotion(color: Color, from: string, to: string): Promise<PieceType | null> {
    if (settings.get().autoQueen) return 'q';
    const v = this.board.pieceAt(from);
    const dest = this.stage.squareCenter(to);
    // Canvas coordinates: when the view is turned, the picker's layer turns with it.
    const sp = this.stage.worldToScreen(dest.x, dest.y);
    if (!this.stage.rotated) {
      const c = this.stage.toClient(sp.x, sp.y);
      sp.x = c.x;
      sp.y = c.y;
    }
    this.modal = true;
    const choice = await pickPromotion(color, sp.x, sp.y, this.stage.layout.sq);
    this.modal = false;
    if (!choice && v && !v.destroyed) {
      const home = this.stage.squareCenter(from);
      v.position.set(home.x, home.y);
      v.setLift(0);
    }
    return choice ?? null;
  }

  private dramaCtx(g: Game, color: Color): DramaContext {
    const opp: Color = color === 'w' ? 'b' : 'w';
    return {
      clockMsMover: g.isTimed ? g.timeLeft(color) : undefined,
      clockMsOpponent: g.isTimed ? g.timeLeft(opp) : undefined,
      recentScores: g.plies.slice(-9, -1).map((p) => p.drama ?? 0),
    };
  }

  /**
   * Plays a move on the board. `remote`: it came from Lichess (the opponent's
   * move, or a TV move); `quick`: no cinematic (catching up); `jump`: far
   * behind, the board goes to the live position at once; `onSettled`: called
   * once its animations are over.
   */
  private async applyMove(input: MoveInput, opts: { remote?: boolean; quick?: boolean | (() => boolean); jump?: () => boolean; onSettled?: () => void } = {}): Promise<void> {
    const g = this.game!;
    // Every move plays on the live board: browsing ends here (queued before the move's animation).
    this.leaveHistory();
    const fenBefore = g.fen;
    // After a rule-breaking move the moves no longer replay: the history goes by positions.
    const history = g.hasForced ? g.plies.map((p) => p.fenBefore) : g.plies.map((p) => p.uci);
    const applied = g.move(input);
    if (!applied) {
      this.board.sync(g.chess.board());
      return;
    }
    this.moveBusy++;
    // The clock does not run while the move plays out (animations, verdict, the board turning).
    const holdClock = settings.get().pauseClockDuringFx && g.isTimed;
    if (holdClock) g.holdClock();
    if (opts.remote || applied.ply.color === g.aiColor) {
      // The computer (or the Lichess opponent) moved: a piece the player picked up for a premove stays in hand.
      this.input.refresh();
    } else {
      this.input.clearSelection();
      this.cancelPremove();
    }
    this.director.resetLowTime(applied.ply.color);
    let facts: MoveFacts;
    try {
      facts = this.analyzer.facts(fenBefore, applied.ply.uci, history);
    } catch (err) {
      console.error('[facts]', err);
      facts = this.fallbackFacts(applied, fenBefore, g.plies.length);
    }
    // Lichess game: the move goes to the server at once, before any animation.
    if (g.isOnline && !opts.remote) this.onlineSend(g, applied.ply.uci);
    // Fair play: in a live Lichess game the effects only show what the move did
    // (checks, captures…), never what the engine sees (forks, pins, verdicts).
    const fair = this.fairPlay(g);
    const shown = fair ? fairFacts(facts) : cinematicFacts(facts);
    const drama = this.analyzer.drama(shown, null, this.dramaCtx(g, facts.color));
    applied.ply.drama = drama.score;
    applied.ply.primary = drama.primary;
    const story = this.storyFor(shown, drama.score, applied.ply.uci, g.plies.length - 1);
    if (story.card) applied.ply.card = story.card;
    this.refreshHud();
    this.persist();
    const plyIndex = g.plies.length - 1;
    const judge = JUDGE_LEVELS[settings.get().judge] ?? JUDGE_LEVELS.balanced;
    const verdictP = fair || this.analyzer.failed ? null : this.analyzer.verdict(facts, { timeMs: judge.verdictTimeMs });
    // Opens once the verdict's animation (if any) is queued, so whatever follows plays after it.
    let gateOpen!: () => void;
    const gate = new Promise<void>((res) => (gateOpen = res));
    const botNext = !applied.result && g.aiColor === g.turn;
    const evil = this.isEvil(g);
    if (this.isGpt(g) && applied.ply.color !== g.aiColor) this.gptChat.user(applied.ply.san);
    if (evil && applied.ply.color !== g.aiColor) this.evil.playerMoved();
    if (botNext && !this.isGpt(g) && !evil) {
      this.bot.maxTimeMs = this.botBudget(g);
      this.botThink = this.bot.think(g.fen, this.aiLevel(g));
    }
    const faceToFace = this.faceToFace(g);

    // The judge's scene plays in one piece with the move's when it is ready in time
    // (Director.finish takes it); otherwise it waits its turn in the queue.
    let judged: (() => Promise<void>) | null | undefined;
    let judgeIn!: () => void;
    let followed = false;
    const follow: Follow | undefined = verdictP && !evil
      ? {
          ready: new Promise<void>((res) => (judgeIn = res)),
          take: () => {
            // The board went on to something else meanwhile.
            const scene = this.game === g && this.mode === 'game' && this.viewPly === null ? judged : null;
            if (scene) followed = true;
            return scene;
          },
        }
      : undefined;
    let landed = false;
    const land = () => {
      if (landed || this.game !== g) return;
      landed = true;
      this.board.sync(g.chess.board());
      this.shownPly = this.settledPly = plyIndex + 1;
      this.board.setLastMove([applied.ply.from, applied.ply.to]);
      this.updateCheck();
      if (this.viewPly === null) this.hud.updateMaterial(g);
      // The player went back in the history while this move was waiting to play.
      else this.queueHistoryRender();
    };

    const seq = this.enqueue(async () => {
      // The board moved on to another game (or a rebuilt one) while this move waited.
      if (this.game !== g) return;
      // Decided when the move's turn comes: by then more moves may be waiting behind it (TV).
      const quick = typeof opts.quick === 'function' ? opts.quick() : opts.quick;
      // Lichess TV in the plain view: the piece just moves, as on Lichess.
      // Evil Gotham allows no fanfare: moves stay small, and a mate is only a move until his own ending.
      if (opts.jump?.()) this.director.clearBadge();
      else if (this.tvPlain(g) || (evil && facts.isMate)) await this.animatePly(applied.ply, true);
      else await this.director.playMove({
        facts: shown, drama, applied, card: story.card, intro: story.intro, forceLevel: quick ? 0 : evil ? 1 : undefined,
        rookSacrifice: !fair && !quick && !evil && acceptedRookSacrifice(g.plies, plyIndex, facts),
        follow, onLanded: land,
      });
      land();
    });
    const post = seq.then(async () => {
      if (applied.result || !(faceToFace || botNext)) return;
      // Let the judge finish with this move first: its verdict belongs to the mover's moment.
      const cap = window.setTimeout(gateOpen, judge.verdictTimeMs * 1.6 + 700);
      await gate;
      window.clearTimeout(cap);
      if (!faceToFace) return;
      await this.enqueue(async () => {
        if (this.game !== g || this.mode !== 'game' || g.isOver) return;
        await this.turnToward(g.turn);
      });
    });
    void post.finally(() => {
      this.moveBusy = Math.max(0, this.moveBusy - 1);
      opts.onSettled?.();
      this.input.refresh();
      if (holdClock) g.releaseClock();
      if (applied.result && this.game === g) void this.onGameEnd();
      else if (botNext && this.game === g) void this.playBot(g);
    });

    if (verdictP) {
      verdictP
        .then((v) => {
          if (this.game !== g || g.plies[plyIndex] !== applied.ply) return;
          const ply = g.plies[plyIndex];
          if (v.basis === 'none') return;
          ply.verdict = v;
          ply.classification = v.classification;
          const finalDrama = this.analyzer.drama(facts, v, this.dramaCtx(g, facts.color));
          ply.drama = Math.max(ply.drama ?? 0, finalDrama.score);
          this.refreshHud();
          this.persist();
          const latest = () => this.game === g && g.plies.length - 1 === plyIndex && !g.isOver && this.viewPly === null;
          if (settings.get().verdicts === 'live' && settings.get().showEvalBar && latest() && !this.tvPlain(g)) {
            const cls = v.classification;
            const swing = Math.abs(v.winAfter - v.winBefore) >= 30;
            if (cls === 'blunder' || cls === 'brilliant' || swing) {
              const whiteWin = v.color === 'b' || facts.color === 'b' ? 100 - v.winAfter : v.winAfter;
              this.hud.evalSlam(whiteWin, scoreToString(v.evalAfter), cls === 'blunder' ? 'blunder' : cls === 'brilliant' ? 'brilliant' : 'swing');
            }
          }
          const live = settings.get().verdicts;
          if (follow && live === 'live' && latest() && !this.tvPlain(g) && this.director.hasScene(v))
            judged = () => this.director.playVerdict(v, facts, true, live, true);
          void this.enqueue(async () => {
            if (followed || this.game !== g || this.tvPlain(g)) return;
            if (evil) {
              // Only the player is graded: he knows how good he is.
              if (latest() && this.mode === 'game' && settings.get().verdicts === 'live' && facts.color !== g.aiColor && BADGED.has(v.classification)) this.director.pinBadge(applied.ply.to, v.classification);
              return;
            }
            await this.director.playVerdict(v, facts, latest() && this.mode === 'game', settings.get().verdicts);
          });
        })
        .catch((err) => console.warn('[verdict]', err))
        .finally(() => {
          judged ??= null;
          judgeIn?.();
          gateOpen();
          if (this.game === g && !g.isOver && g.plies.length - 1 === plyIndex && this.mode === 'game') {
            this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
          }
        });
    } else {
      gateOpen();
      if (!applied.result && !fair) this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
    }
    if (g.isOnline) this.onlineAfterMove(g);
  }

  /** No engine on the board: a live Lichess game, or a TV game the player is playing in. */
  private fairPlay(g: Game): boolean {
    if (g.isOnline) return !g.isOver;
    if (g.isSpectating) return !!this.tv?.self;
    return false;
  }

  // ------------------------------------------------------------------
  // Story layer: every piece has a biography and a persona
  // ------------------------------------------------------------------

  private resetStory(g: Game): void {
    resetStoryMemory();
    this.introduced.clear();
    this.plyStory = [];
    try {
      this.chron = new Chronicle(g.startFen);
      for (const p of g.plies) {
        if (p.gpt?.illegal) {
          // The biographies start over from the position the rules were broken into.
          this.chron = new Chronicle(p.fenAfter);
          this.plyStory.push(undefined);
          continue;
        }
        const res = this.chron.apply(p.uci);
        this.plyStory.push(res);
        this.introduced.add(res.actor.id);
      }
    } catch (err) {
      console.warn('[story] chronicle rebuild failed', err);
      this.chron = null;
    }
  }

  /** Pick the story event that best describes this move. */
  private storyKind(f: MoveFacts, res: ApplyResult): StoryEventKind | null {
    const m = new Set(f.motifs.map((x) => x.type));
    const beats = new Set(storyBeats(this.chron!, res));
    const order: [boolean, StoryEventKind][] = [
      [f.isMate, 'mate'],
      [m.has('royal-fork'), 'royal-fork'],
      [m.has('sacrifice') && f.piece === 'q', 'queen-sac'],
      [m.has('sacrifice'), 'sacrifice'],
      [m.has('fork') || m.has('family-fork'), 'fork'],
      [beats.has('double-check'), 'double-check'],
      [!!f.promotion, f.promotion === 'q' ? 'promotion' : 'underpromotion'],
      [beats.has('discovered'), 'discovered'],
      [m.has('skewer'), 'skewer'],
      [m.has('pin') || m.has('absolute-pin'), 'pin'],
      [beats.has('revenge'), 'revenge'],
      [beats.has('last-stand'), 'last-stand'],
      [beats.has('king-hunt'), 'king-hunt'],
      [beats.has('first-blood'), 'first-blood'],
      [beats.has('awaken'), 'awaken'],
      [beats.has('big-capture'), 'big-capture'],
      [f.isCheck, 'check'],
      [beats.has('en-passant'), 'en-passant'],
      [beats.has('capture'), 'capture'],
      [beats.has('castle'), 'castle'],
    ];
    for (const [ok, kind] of order) if (ok) return kind;
    return null;
  }

  private storyFor(f: MoveFacts, drama: number, uci: string, plyIndex: number): { card?: PlyRecordCard; intro?: IntroInfo } {
    if (!this.chron) return {};
    try {
      const res = this.chron.apply(uci, { isCheck: f.isCheck });
      this.plyStory[plyIndex] = res;
      const out: { card?: PlyRecordCard; intro?: IntroInfo } = {};
      if (drama >= 40) {
        const kind = this.storyKind(f, res);
        if (kind) {
          const c = tellStory({ kind, actor: res.actor, victim: res.victim, ply: res.ply }, settings.get().captionLang);
          out.card = { title: c.title, line: c.line, sub: c.sub };
        }
      }
      if (drama >= 50 && !this.introduced.has(res.actor.id)) {
        this.introduced.add(res.actor.id);
        const a = res.actor;
        const type = a.type as PieceType;
        const kills = a.captures.length;
        out.intro = {
          name: `THE ${PIECE_EN[type]}`,
          epithet: persona(type, a.color, 'en').epithet,
          stats: `FROM ${a.origin.toUpperCase()} · ${a.moves} MOVE${a.moves === 1 ? '' : 'S'} · ${kills} VICTIM${kills === 1 ? '' : 'S'}`,
        };
      }
      return out;
    } catch (err) {
      console.warn('[story]', err);
      return {};
    }
  }

  private fallbackFacts(a: AppliedMove, fenBefore: string, ply: number): MoveFacts {
    return {
      ply,
      color: a.ply.color,
      san: a.ply.san,
      uci: a.ply.uci,
      from: a.ply.from,
      to: a.ply.to,
      piece: a.ply.piece,
      captured: a.ply.captured,
      promotion: a.ply.promotion,
      isCheck: a.ply.san.includes('+') || a.ply.san.includes('#'),
      isMate: a.ply.san.includes('#'),
      isStalemate: false,
      isDraw: !!a.result && !a.result.winner,
      isCastle: a.rookMove ? (a.rookMove.from[0] === 'h' ? 'k' : 'q') : null,
      isEnPassant: !!a.epCaptureSquare,
      materialBefore: { w: 0, b: 0 },
      materialAfter: { w: 0, b: 0 },
      motifs: [],
      fenBefore,
      fenAfter: a.ply.fenAfter,
      legalMovesBefore: 20,
      phase: 'middlegame',
    };
  }

  private async onGameEnd(restored = false): Promise<void> {
    const g = this.game;
    if (!g || !g.result || (g as any)._ended) return;
    (g as any)._ended = true;
    this.closeAnalysis();
    this.analyzer.stop();
    this.cancelPremove();
    this.input.reset();
    if (g.externalClock) {
      // The game is over on Lichess: offers go, the engine and the full cinematics come back.
      this.bar.offer('draw', null);
      this.bar.offer('takeback', null);
      this.bar.setPending(null);
      this.bar.setGone(null, () => {});
      this.bar.setClaimDraw(null);
      this.director.maxLevel = 5;
      this.setEvalHidden(false);
    }
    if (g.result.reason === 'aborted') {
      // Nothing was played: no ending and no review.
      toast(lt('aborted'), 2600);
      this.showMenu();
      this.lobby.show('play');
      return;
    }
    this.hud.setEvalFinal(g.result.winner);
    this.persistNow();
    if (!restored) {
      this.endScene = true;
      try {
        // The final position is where the end scene plays.
        this.leaveHistory();
        await this.queue;
        if (this.game === g && this.isEvil(g)) await this.evil.finale(g);
        else if (this.game === g && !this.tvPlain(g)) await this.director.playEnd(g.result, (c) => g.kingSquare(c));
      } finally {
        this.endScene = false;
      }
    }
    if (this.game !== g) return;
    this.refreshHud();
    // Lichess TV goes on with the next game by itself.
    if (g.isSpectating) {
      const r = g.result;
      const who = r.winner === 'w' ? t('whiteWins') : r.winner === 'b' ? t('blackWins') : t('drawResult');
      // Without the end scene, the result is said here.
      toast(this.tvPlain(g) ? `${who} · ${t(`reason_${r.reason}` as TKey)}. ${lt('tvGameOver')}` : lt('tvGameOver'), 4200);
      return;
    }
    // A championship position won against the computer counts as solved at that level.
    const human = this.humanColor(g);
    if (g.challenge && human && g.result.winner === human && g.opponent.kind === 'ai') void markSolved(g.challenge, g.opponent.level);
    if (this.isGpt(g)) this.gptGameOver(g);
    const missing = g.plies.filter((p) => !p.verdict && !p.gpt?.illegal).length;
    this.review.open(g, settings.get().lang, this.analyzer.failed ? 0 : missing);
    if (missing && !this.analyzer.failed) {
      await this.completeAnalysis(g);
      if (this.game === g && this.review.isOpen && this.mode === 'game') {
        this.refreshHud();
        this.review.open(g, settings.get().lang, 0);
      }
    }
  }

  private async completeAnalysis(g: Game): Promise<void> {
    // A Lichess game was played without the tactics: score every move again
    // with everything the engine sees, so the highlights find the real moments.
    const rescore = g.isOnline;
    for (let i = 0; i < g.plies.length; i++) {
      const p = g.plies[i];
      if ((p.verdict && !rescore) || p.gpt?.illegal) continue;
      if (this.game !== g) return;
      try {
        // After a rule-breaking move (ChatGPT mode) the moves no longer replay: the history goes by positions.
        const before = g.plies.slice(0, i);
        const facts = this.analyzer.facts(p.fenBefore, p.uci, before.some((x) => x.gpt?.illegal) ? before.map((x) => x.fenBefore) : before.map((x) => x.uci));
        if (!p.verdict) {
          const v = await this.analyzer.verdict(facts, { timeMs: 350 });
          if (v.basis !== 'none') {
            p.verdict = v;
            p.classification = v.classification;
          }
        }
        if (rescore) {
          const d = this.analyzer.drama(facts, p.verdict ?? null, { recentScores: g.plies.slice(Math.max(0, i - 8), i).map((x) => x.drama ?? 0) });
          p.drama = Math.max(p.drama ?? 0, d.score);
          p.primary = d.primary;
        }
      } catch {
        /* keep going */
      }
    }
    this.persistNow();
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  private async takeback(): Promise<void> {
    const g = this.game;
    if (g?.isOnline) return this.onlineRequest('takeback');
    if (!g || g.isOver || !g.canUndo() || g.isSpectating) return;
    this.leaveHistory();
    if (!this.inputEnabled()) return;
    const last = g.plies[g.plies.length - 1];
    if (this.isEvil(g)) {
      this.evil.denied(g, 'takeback');
      return;
    }
    // Against the computer a takeback rewinds to the human's previous turn, no questions asked.
    const undoCount = g.aiColor ? (last.color === g.aiColor ? 2 : 1) : 1;
    if (g.plies.length < undoCount) return;
    if (!g.aiColor) {
      const who = colorName(last.color);
      const other = colorName(last.color === 'w' ? 'b' : 'w');
      this.modal = true;
      const ans = await ask(t('takeback'), t('takebackAsk', { who, other }), [
        { label: t('decline'), value: 'no', kind: 'ghost' },
        { label: t('accept'), value: 'yes', kind: 'primary' },
      ], last.color === 'w' ? 'b' : 'w');
      this.modal = false;
      if (ans !== 'yes' || this.game !== g) return;
    }
    this.analyzer.stop();
    this.bot.cancel();
    this.botThink = null;
    for (let i = 0; i < undoCount; i++) g.undo();
    this.afterUndo(g);
    if (g.aiColor === g.turn) void this.playBot(g);
  }

  /** The board, the HUD and the engines follow the game back after plies were taken back. */
  private afterUndo(g: Game, quiet = false): void {
    this.applyView();
    this.resetStory(g);
    this.fx.reset();
    this.director.clearBadge();
    this.board.setPosition(g.chess.board());
    this.shownPly = this.settledPly = g.plies.length;
    this.resetBoardState();
    const prev = g.plies[g.plies.length - 1];
    this.board.setLastMove(prev ? [prev.from, prev.to] : null);
    this.updateCheck();
    this.refreshHud();
    this.persist();
    if (!quiet) {
      audio.play('reverse', { gain: 0.6 });
      void this.fx.rgbSplit(8, 260);
    }
    this.analyzer.watch(g.fen, (ev) => this.hud.setEval(ev));
  }

  private async offerDraw(): Promise<void> {
    const g = this.game;
    if (g?.isOnline) return this.onlineRequest('draw');
    if (!g || g.isOver || g.isSpectating) return;
    this.leaveHistory();
    if (!this.inputEnabled()) return;
    if (this.isEvil(g)) {
      this.evil.denied(g, 'draw');
      return;
    }
    if (g.aiColor && this.isGpt(g)) {
      // It takes a draw only when it is far behind (and says it was winning).
      const m = g.material();
      const behind = m[g.aiColor === 'w' ? 'b' : 'w'] - m[g.aiColor];
      if (behind < 6 || g.plies.length < 16) {
        void this.gptSay(g, 'drawNo');
        return;
      }
      void this.gptSay(g, 'drawYes');
      g.agreeDraw();
      void this.onGameEnd();
      return;
    }
    if (g.aiColor) {
      // The computer takes a draw only when it is not better.
      const aiWin = g.aiColor === 'w' ? this.hud.evalWhite : 100 - this.hud.evalWhite;
      if (aiWin > 46 || g.plies.length < 16) {
        toast(t('aiDeclinesDraw'));
        return;
      }
      toast(t('aiAcceptsDraw'));
      g.agreeDraw();
      void this.onGameEnd();
      return;
    }
    const who = colorName(g.turn);
    const other = colorName(g.turn === 'w' ? 'b' : 'w');
    this.modal = true;
    const ans = await ask(t('offerDraw'), t('drawAsk', { who, other }), [
      { label: t('decline'), value: 'no', kind: 'ghost' },
      { label: t('accept'), value: 'yes', kind: 'primary' },
    ], g.turn === 'w' ? 'b' : 'w');
    this.modal = false;
    if (ans !== 'yes' || this.game !== g || g.isOver) return;
    g.agreeDraw();
    void this.onGameEnd();
  }

  private async resign(): Promise<void> {
    const g = this.game;
    if (g?.isOnline) return this.onlineResign();
    if (!g || g.isOver || g.isSpectating) return;
    this.leaveHistory();
    if (!this.inputEnabled()) return;
    this.modal = true;
    const human: Color | null = g.aiColor ? (g.aiColor === 'w' ? 'b' : 'w') : null;
    const ans = human
      ? await ask(t('resign'), t(this.isGpt(g) ? 'resignAskGpt' : this.isEvil(g) ? 'resignAskEvil' : 'resignAskAi'), [
          { label: t('cancel'), value: 'cancel', kind: 'ghost' },
          { label: t('resign'), value: human, kind: 'danger' },
        ])
      : await ask(t('resign'), t('resignAsk'), [
          { label: t('cancel'), value: 'cancel', kind: 'ghost' },
          { label: t('white'), value: 'w', kind: 'danger' },
          { label: t('black'), value: 'b', kind: 'danger' },
        ]);
    this.modal = false;
    if ((ans !== 'w' && ans !== 'b') || this.game !== g || g.isOver) return;
    g.resign(ans);
    if (this.isGpt(g)) void this.gptSay(g, 'resigned');
    void this.onGameEnd();
  }

  private async pause(): Promise<void> {
    const g = this.game;
    // A Lichess clock never stops.
    if (!g || g.isOver || this.mode !== 'game' || this.modal || g.externalClock) return;
    g.setPaused(true);
    this.persistNow();
    this.modal = true;
    audio.duck(0.6, 300);
    await curtain(t('paused'), `${g.names.w || t('white')} ${t('vs')} ${g.names.b || t('black')}`, {
      label: t('home'),
      onClick: () => {
        this.modal = false;
        audio.unduck(300);
        this.showMenu();
      },
    });
    if (this.game !== g || this.mode !== 'game') return;
    this.modal = false;
    audio.unduck(400);
    g.setPaused(false);
  }

  private async autoPause(): Promise<void> {
    if (this.mode === 'game' && this.game && !this.game.isOver && !this.modal && !this.game.externalClock && this.game.plies.length >= 2) await this.pause();
    else this.persistNow();
  }

  private async toMenu(): Promise<void> {
    const g = this.game;
    if (g?.isSpectating) {
      this.showMenu();
      this.lobby.show('tv');
      return;
    }
    if (g?.isOnline && !g.isOver) {
      this.modal = true;
      const ans = await ask(lt('leaveTitle'), lt('leaveAsk'), [
        { label: t('cancel'), value: 'no', kind: 'ghost' },
        { label: lt('leave'), value: 'yes', kind: 'primary' },
      ]);
      this.modal = false;
      if (ans !== 'yes' || this.game !== g) return;
      this.showMenu();
      this.lobby.show('games');
      return;
    }
    if (g && !g.isOver && g.plies.length > 0 && !g.externalClock) {
      this.modal = true;
      g.setPaused(true);
      const ans = await ask(t('menu'), t('leaveAsk'), [
        { label: t('cancel'), value: 'no', kind: 'ghost' },
        { label: t('home'), value: 'yes', kind: 'primary' },
      ]);
      this.modal = false;
      if (ans !== 'yes') {
        g.setPaused(false);
        return;
      }
      this.persistNow();
    }
    this.showMenu();
  }

  private async toggleFullscreen(): Promise<void> {
    const on = await toggleFullscreen();
    settings.update({ fullscreen: on });
  }

  private rematch(): void {
    const g = this.game;
    if (!g) return;
    if (g.opponent.kind === 'lichess') {
      this.onlineRematch(g);
      return;
    }
    // A championship position: the same position again, same level and clock.
    const champ = championById(g.challenge);
    if (champ) {
      void this.startChampionship({ position: champ, level: this.aiLevel(g), tc: g.tc });
      return;
    }
    // Swap colors for the rematch.
    if (g.opponent.kind === 'ai') {
      const ai = g.opponent.color;
      const human = ai === 'w' ? g.names.b : g.names.w;
      void this.startGame(g.tc, { w: human, b: human }, { kind: 'ai', level: g.opponent.level, color: ai === 'w' ? 'b' : 'w', persona: g.opponent.persona });
      return;
    }
    void this.startGame(g.tc, { w: g.names.b, b: g.names.w });
  }

  private async quit(): Promise<void> {
    this.persistNow();
    await flushSaves();
    await quitApp();
  }

  /** Demo playback (F9): a classic game with full effects, never saved. */
  private demo = false;
  private demoGame: Game | null = null;

  private async playDemo(): Promise<void> {
    if (this.demo) return;
    const game = ATTRACT_GAMES[0];
    this.demo = true;
    try {
      await this.startGame(null, { w: 'MORPHY', b: 'DUKE & COUNT' });
      const g = this.game!;
      this.demoGame = g;
      for (const san of game.moves) {
        while (this.director.busy || this.moveBusy > 0 || this.modal) await clock.wait(100, false);
        if (this.game !== g || g.isOver) break;
        await clock.wait(1100, false);
        const m = new Chess(g.fen).move(san);
        await this.applyMove({ from: m.from, to: m.to, promotion: m.promotion as PieceType | undefined });
      }
    } catch (err) {
      console.error('[demo]', err);
    } finally {
      this.demo = false;
    }
  }

  private fpsEl: HTMLElement | null = null;
  private fpsFrames: number[] = [];

  /** F3: frame-rate readout (average and worst frame of the last second). */
  private toggleFps(): void {
    if (this.fpsEl) {
      this.fpsEl.remove();
      this.fpsEl = null;
      return;
    }
    this.fpsEl = h('div', { class: 'fps-meter' }, '…');
    document.body.appendChild(this.fpsEl);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'F3') {
      e.preventDefault();
      this.toggleFps();
      return;
    }
    if ((e.key === 'F9' || (e.shiftKey && e.code === 'KeyD')) && this.mode === 'menu') {
      e.preventDefault();
      void this.playDemo();
      return;
    }
    if (this.mode === 'game' && this.game && !this.modal && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
      const step: NavStep | null =
        e.key === 'ArrowLeft' ? 'prev' : e.key === 'ArrowRight' ? 'next' : e.key === 'ArrowUp' || e.key === 'Home' ? 'first' : e.key === 'ArrowDown' || e.key === 'End' ? 'last' : null;
      if (step) {
        e.preventDefault();
        this.nav(step);
        return;
      }
    }
    if (e.key === 'F11') {
      e.preventDefault();
      void this.toggleFullscreen();
    } else if (e.key === 'Escape') {
      if (this.director.busy) this.director.skip();
      else if (this.mode === 'replay') this.stopHighlights();
    } else if (e.key === ' ' && this.director.busy) {
      this.director.skip();
    }
  }

  /**
   * Android back button: step back one level, never straight out of the app.
   * The topmost overlay closes first, then a cinematic is skipped, a running
   * game pauses, a paused game goes to the menu, and only the main menu
   * offers to quit.
   */
  private onBack(): void {
    const top = (sel: string): HTMLElement | null => {
      const all = document.querySelectorAll<HTMLElement>(sel);
      return all[all.length - 1] ?? null;
    };
    const press = (el: Element | null | undefined): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      el.click();
      return true;
    };
    if (press(top('.promo-wrap .promo-cancel'))) return;
    const modal = top('.modal-wrap:not(.out)');
    if (modal) {
      // Back means "no": press the dismissive button, if the dialog has one.
      press(modal.querySelector('.modal-actions .btn.ghost'));
      return;
    }
    if (press(top('.drawer-wrap:not(.out) .drawer-head .icon-btn'))) return;
    if (press(document.querySelector('.sheet-wrap.open .sheet-close'))) return;
    if (press(document.querySelector('.composer.open .composer-head .icon-btn'))) return;
    const veil = top('.curtain:not(.out)');
    if (veil) {
      press(veil.querySelector('.curtain-extra'));
      return;
    }
    if (this.chat.isOpen) return this.chat.close();
    if (this.mode === 'replay') return this.stopHighlights();
    // The menu's background demo keeps the director busy, so only skip in a game.
    if (this.mode === 'game' && this.director.busy) return this.director.skip();
    if (this.mode === 'game' && this.viewPly !== null) return this.leaveHistory();
    if (this.mode === 'game') {
      if (this.game?.externalClock) void this.toMenu();
      else if (this.game && !this.game.isOver && !this.review.isOpen) void this.pause();
      else this.showMenu();
      return;
    }
    if (this.mode === 'menu') void this.askQuit();
  }

  private async askQuit(): Promise<void> {
    const ans = await ask(t('quit'), '', [
      { label: t('cancel'), value: 'cancel', kind: 'ghost' },
      { label: t('quit'), value: 'quit', kind: 'danger' },
    ]);
    if (ans === 'quit') await this.quit();
  }

  // ------------------------------------------------------------------
  // Lichess: games against people (Board API) and Lichess TV. The board
  // follows the server: every state carries the whole move list, which is
  // compared with the board's (new moves, a takeback, or a full resync).
  // ------------------------------------------------------------------

  /** The Lichess page in the menu. */
  private showLobby(tab?: LobbyTab): void {
    if (this.mode !== 'menu') this.showMenu();
    else this.stopTv();
    this.banner.clear();
    this.lobby.show(tab);
  }

  private syncLichessMeta(): void {
    const name = lichess.auth?.username;
    this.menu.setLichessMeta(name ? lt('lichessMetaIn', { name }) : lt('lichessMeta'), lichess.signedIn ? lichess.incoming.length : 0);
  }

  /** A game started on Lichess: open it if the player asked for it here, otherwise offer it. */
  private onLichessGameStart(g: EventGame): void {
    const claimed = lichess.claim(g);
    if (this.online?.gameId === g.gameId) return;
    if (g.compat && !g.compat.board) return;
    if (g.variant && g.variant.key !== 'standard' && g.variant.key !== 'fromPosition') return;
    if (claimed) {
      void this.openLichessGame(g.gameId);
      return;
    }
    // On connecting, Lichess first lists the games already in progress: those are in the lobby.
    if (lichess.justConnected) return;
    this.banner.gameStarted(g);
  }

  /** Leaves the Lichess game or TV on the board (the game itself goes on on Lichess). */
  private leaveLichess(): void {
    const had = !!this.online || !!this.tv;
    if (this.online) {
      this.online.link.close();
      this.online = null;
    }
    this.stopTv();
    // Moves of the game or the TV channel still waiting to play must not play on the next board.
    if (had) this.dropQueued();
    this.bar?.reset();
    this.chat?.close();
    this.hud?.setMode('local');
    this.hud?.setResignLabel(t('resign'));
    if (this.director) this.director.maxLevel = 5;
    this.setEvalHidden(false);
  }

  /** The eval bar goes away while a Lichess game is played (and comes back after). */
  private setEvalHidden(hidden: boolean): void {
    if (this.evalHidden === hidden) return;
    this.evalHidden = hidden;
    const want = settings.get().showEvalBar && !hidden;
    if (this.stage.showEval !== want) {
      this.stage.showEval = want;
      this.stage.relayout(true);
    }
  }

  private openOnLichess(): void {
    const o = this.game?.opponent;
    if (o?.kind === 'lichess') void openExternal(`${LICHESS}/${o.gameId}${o.color === 'b' ? '/black' : ''}`);
    else if (o?.kind === 'tv') void openExternal(`${LICHESS}/${o.gameId}${o.orientation === 'b' ? '/black' : ''}`);
  }

  /** Connects to one of the player's Lichess games; the board takes it over with the first full state. */
  private async openLichessGame(gameId: string): Promise<void> {
    if (this.online?.gameId === gameId) return;
    if (!lichess.signedIn) {
      this.showLobby('play');
      return;
    }
    this.lobby.gameOpened();
    this.banner.clear();
    if (this.mode === 'replay') this.stopHighlights();
    this.leaveLichess();
    const st: OnlineState = { gameId, link: null as unknown as GameLink, me: 'w', opponent: '', game: null, full: null, sent: new Map(), rematch: null, latest: null, settingUp: false };
    st.link = new GameLink(gameId, {
      full: (f) => this.onlineFull(st, f),
      state: (x) => this.onlineState(st, x),
      chat: (c) => {
        if (this.online !== st || c.room !== 'player') return;
        const user = c.username;
        this.chat.add({ user, text: c.text, mine: user.toLowerCase() === lichess.me, system: user.toLowerCase() === 'lichess' });
      },
      gone: (o) => {
        if (this.online !== st || !st.game || st.game.isOver) return;
        this.bar.setGone(o.gone ? (o.claimWinInSeconds ?? 0) : null, () => void api.claimVictory(st.gameId).catch(() => toast(lt('offerFailed'))));
      },
      link: (l) => {
        if (this.online === st && st.game) this.bar.setLink(l);
      },
    });
    this.online = st;
    toast(lt('connecting'), 1800);
    st.link.open();
    window.setTimeout(() => {
      if (this.online === st && !st.game) {
        toast(lt('connectFailed'), 3200);
        this.leaveLichess();
        if (this.mode === 'menu') this.lobby.show('games');
      }
    }, 20_000);
  }

  private onlineFull(st: OnlineState, full: GameFullJson): void {
    if (this.online !== st) return;
    st.full = full;
    if (!st.game && !st.settingUp) void this.onlineSetup(st, full);
    else this.onlineState(st, full.state);
  }

  /** First full state: build the game (moves already played go straight onto the board) and take the board. */
  private async onlineSetup(st: OnlineState, full: GameFullJson): Promise<void> {
    const me = lichess.me;
    const color: Color | null = full.white.id === me ? 'w' : full.black.id === me ? 'b' : null;
    if (!color || (full.variant.key !== 'standard' && full.variant.key !== 'fromPosition')) {
      toast(color ? lt('unplayableVariant', { variant: full.variant.name }) : lt('connectFailed'), 3600);
      this.leaveLichess();
      return;
    }
    st.settingUp = true;
    st.me = color;
    const opp = color === 'w' ? full.black : full.white;
    st.opponent = opp.aiLevel ? `Stockfish ${opp.aiLevel}` : (opp.name ?? opp.id ?? '?');
    const startFen = !full.initialFen || full.initialFen === 'startpos' ? START_FEN : completeFen(full.initialFen);
    const tc = timeControlOf(full.clock);
    const days = full.daysPerTurn;
    st.rematch = full.clock
      ? { limit: full.clock.initial / 1000, inc: full.clock.increment / 1000, label: tc?.id ?? '', rated: full.rated }
      : days
        ? { days, label: lt('days', { n: days }), rated: full.rated }
        : { label: lt('untimed'), rated: full.rated };
    const names = { w: playerLabel(full.white, t('white')), b: playerLabel(full.black, t('black')) };
    const g = new Game({ tc, names, startFen, opponent: { kind: 'lichess', gameId: full.id, color, rated: full.rated, speed: full.speed, opponent: st.opponent, days } });
    for (const u of normalizeMoves(startFen, movesOf(full.state.moves))) {
      if (!g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceType | undefined })) break;
    }

    this.menu.hide();
    this.menu.composerEl.classList.remove('open');
    await this.stopAttract();
    if (this.online !== st) return;
    this.review.close();
    this.closeAnalysis();
    this.closeReelButton();
    this.fx.reset();
    this.bot.cancel();
    this.botThink = null;
    // Nothing from the board's previous game (TV, another game) plays on this one, and no engine runs.
    this.dropQueued();
    this.analyzer.stop();
    this.cancelPremove();
    st.game = g;
    this.game = g;
    this.setupPersona(null);
    this.mode = 'game';
    this.applyView();
    this.resetStory(g);
    this.applySettings(settings.get(), ['masterVolume']);
    this.director.newGame();
    // On a clock the opponent's time runs during every cinematic: keep them short.
    this.director.maxLevel = tc ? 2 : 5;
    this.setEvalHidden(true);
    this.board.setPosition(g.chess.board());
    this.winter.freshSnow();
    this.shownPly = this.settledPly = g.plies.length;
    this.endScene = false;
    this.resetBoardState();
    const last = g.plies[g.plies.length - 1];
    this.board.setLastMove(last ? [last.from, last.to] : null);
    this.updateCheck();
    this.hud.resetEval();
    this.hud.setMode('online');
    this.refreshHud();
    this.hud.show(true);
    this.chat.reset(st.opponent);
    this.bar.reset();
    this.bar.setLink('live');
    g.setPaused(false);
    st.settingUp = false;
    this.onlineAfterMove(g);
    if (g.plies.length === 0 && !isFinished(full.state.status)) {
      const mode = full.rated ? lt('ratedShort') : lt('casualShort');
      const clockLabel = tc ? tc.id : days ? lt('days', { n: days }) : lt('untimed');
      void this.enqueue(async () => {
        if (this.game !== g) return;
        await this.director.playIntro({ w: names.w.toUpperCase(), b: names.b.toUpperCase() }, lt('intro', { tc: clockLabel, mode }).toUpperCase());
      });
    } else {
      this.director.pickMusic(0.1);
    }
    const latest = st.latest ?? full.state;
    st.latest = null;
    this.onlineState(st, latest);
  }

  /** A state from Lichess: moves, clocks, offers, and the end of the game. */
  private onlineState(st: OnlineState, s: GameStateJson): void {
    if (this.online !== st) return;
    if (!st.game || st.settingUp) {
      st.latest = s;
      return;
    }
    if (this.game !== st.game) return;
    if (!st.game.isOver) this.onlineSync(st, normalizeMoves(st.game.startFen, movesOf(s.moves)));
    const g = st.game;
    const finished = isFinished(s.status);
    if (g.tc && !g.isOver) g.setServerClocks(s.wtime, s.btime, !finished && movesOf(s.moves).length >= 2);
    const opp: Color = st.me === 'w' ? 'b' : 'w';
    const flag = (c: Color, what: 'draw' | 'takeback') => !!(c === 'w' ? (what === 'draw' ? s.wdraw : s.wtakeback) : what === 'draw' ? s.bdraw : s.btakeback);
    const live = !g.isOver && !finished;
    this.bar.offer('draw', live && flag(opp, 'draw') ? (yes) => void api.draw(st.gameId, yes).catch(() => toast(lt('offerFailed'))) : null);
    this.bar.offer('takeback', live && flag(opp, 'takeback') ? (yes) => void api.takeback(st.gameId, yes).catch(() => toast(lt('offerFailed'))) : null);
    this.bar.setPending(live && flag(st.me, 'draw') ? 'draw' : live && flag(st.me, 'takeback') ? 'takeback' : null);
    if (finished && !g.isOver) {
      const res = resultOf(s.status, s.winner, g.fen);
      if (res) {
        if (g.tc) g.setServerClocks(s.wtime, s.btime, false);
        g.finishWith(res);
        void this.onGameEnd();
      }
    }
  }

  /** Brings the board's moves in line with the server's. */
  private onlineSync(st: OnlineState, remote: string[]): void {
    for (let guard = 0; guard < 4; guard++) {
      const g = st.game!;
      const local = g.plies.map((p) => p.uci);
      // Moves sent from here in the last seconds may not be in the server's list yet.
      const now = performance.now();
      let inFlight = 0;
      for (let i = local.length - 1; i >= 0 && now - (st.sent.get(i) ?? -Infinity) < 8000; i--) inFlight++;
      const d = diffMoves(local, remote, inFlight);
      if (d.kind === 'same') return;
      if (d.kind === 'append') {
        d.moves.forEach((u, i) => this.onlineApply(st, g, u, i < d.moves.length - 1));
        return;
      }
      if (d.kind === 'rewind') {
        this.onlineRewind(st, g, d.to);
        continue;
      }
      this.onlineRebuild(st, remote);
      return;
    }
  }

  /** A move from Lichess; a premove waiting for it is played the same instant. */
  private onlineApply(st: OnlineState, g: Game, uci: string, quick: boolean): void {
    if (g.isOver || this.game !== g) return;
    void this.applyMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] as PieceType | undefined }, { remote: true, quick });
    const pm = this.premove;
    if (quick || !pm || g.isOver || !g.isLocal(g.turn)) return;
    this.cancelPremove();
    if (!g.isLegal(pm.from, pm.to)) {
      this.input.refresh();
      return;
    }
    this.input.reset();
    void this.applyMove({ from: pm.from, to: pm.to, promotion: g.needsPromotion(pm.from, pm.to) ? 'q' : undefined });
  }

  /** A takeback went through on Lichess: back to `to` plies. */
  private onlineRewind(st: OnlineState, g: Game, to: number): void {
    this.director.skip();
    this.cancelPremove();
    while (g.plies.length > to) g.undo();
    for (const k of [...st.sent.keys()]) if (k >= to) st.sent.delete(k);
    this.resetStory(g);
    audio.play('reverse', { gain: 0.6 });
    this.refreshHud();
    this.queueBoardReset(g);
    void this.fx.rgbSplit(8, 260);
  }

  /** The move lists disagree: the game is built again from the server's moves. */
  private onlineRebuild(st: OnlineState, remote: string[]): void {
    const old = st.game!;
    const g = new Game({ tc: old.tc, names: old.names, startFen: old.startFen, opponent: old.opponent });
    for (const u of remote) if (!g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceType | undefined })) break;
    g.setPaused(false);
    st.game = g;
    st.sent.clear();
    this.game = g;
    this.director.skip();
    this.cancelPremove();
    this.resetStory(g);
    this.refreshHud();
    this.queueBoardReset(g);
  }

  /** Puts the board on the game's position once the moves already queued have played. */
  private queueBoardReset(g: Game): void {
    void this.enqueue(async () => {
      if (this.game !== g) return;
      this.fx.reset();
      this.director.clearBadge();
      this.board.setPosition(g.chess.board());
      this.shownPly = this.settledPly = g.plies.length;
      this.resetBoardState();
      const prev = g.plies[g.plies.length - 1];
      this.board.setLastMove(prev ? [prev.from, prev.to] : null);
      this.updateCheck();
      this.refreshHud();
    });
  }

  /** Sends the player's move; a refused move brings the whole game back from Lichess. */
  private onlineSend(g: Game, uci: string): void {
    const st = this.online;
    if (!st || st.game !== g) return;
    st.sent.set(g.plies.length - 1, performance.now());
    void st.link.move(uci).then((ok) => {
      if (ok || this.online !== st || st.game !== g || g.isOver) return;
      toast(lt('moveRefused'), 2600);
      st.sent.clear();
      st.link.refresh();
    });
  }

  /** After every move of a Lichess game: the resign button's meaning and a claimable draw. */
  private onlineAfterMove(g: Game): void {
    const st = this.online;
    if (!st || st.game !== g) return;
    this.hud.setResignLabel(g.plies.length < 2 ? lt('abortGame') : t('resign'));
    const claimable = !g.isOver && (g.chess.isThreefoldRepetition() || g.chess.isDrawByFiftyMoves());
    this.bar.setClaimDraw(claimable ? () => void api.claimDraw(st.gameId).catch(() => toast(lt('offerFailed'))) : null);
  }

  /** Offers a draw or asks for a takeback (the opponent answers on their side). */
  private async onlineRequest(kind: 'draw' | 'takeback'): Promise<void> {
    const st = this.online;
    const g = this.game;
    if (!st || !g || st.game !== g || g.isOver) return;
    if (kind === 'takeback' && !g.plies.some((p) => p.color === st.me)) return;
    try {
      await (kind === 'draw' ? api.draw(st.gameId, true) : api.takeback(st.gameId, true));
      toast(kind === 'draw' ? lt('drawSent') : lt('takebackSent'));
      if (this.online === st) this.bar.setPending(kind);
    } catch {
      toast(lt('offerFailed'));
    }
  }

  /** Resigns (before both sides moved, Lichess aborts the game instead). */
  private async onlineResign(): Promise<void> {
    const st = this.online;
    const g = this.game;
    if (!st || !g || st.game !== g || g.isOver || this.modal) return;
    const abort = g.plies.length < 2;
    this.modal = true;
    const ans = await ask(abort ? lt('abortGame') : t('resign'), abort ? lt('abortAsk') : lt('resignAsk'), [
      { label: t('cancel'), value: 'no', kind: 'ghost' },
      { label: abort ? lt('abortGame') : t('resign'), value: 'yes', kind: 'danger' },
    ]);
    this.modal = false;
    if (ans !== 'yes' || this.online !== st || g.isOver) return;
    try {
      await (abort ? api.abort(st.gameId) : api.resign(st.gameId));
    } catch {
      toast(lt('offerFailed'));
    }
  }

  private sendChat(text: string): void {
    const st = this.online;
    if (!st) return;
    void api.chat(st.gameId, text).catch(() => toast(lt('offerFailed')));
  }

  /** Rematch: a new invite to the same player with the colors swapped. */
  private onlineRematch(g: Game): void {
    const o = g.opponent;
    if (o.kind !== 'lichess') return;
    if (/^stockfish /i.test(o.opponent)) {
      void this.openOnLichess();
      return;
    }
    const r =
      this.online?.game === g && this.online.rematch
        ? this.online.rematch
        : { limit: g.tc ? g.tc.initialMs / 1000 : undefined, inc: g.tc ? g.tc.incrementMs / 1000 : undefined, days: o.days, label: g.tc?.id ?? lt('untimed'), rated: o.rated };
    this.showMenu();
    this.lobby.show('play');
    this.lobby.challenge({
      username: o.opponent,
      clock: { limit: r.limit, inc: r.inc, days: r.days, label: r.label },
      color: o.color === 'w' ? 'black' : 'white',
      rated: r.rated,
      fen: g.startFen !== START_FEN ? g.startFen : undefined,
    });
  }

  // --- Lichess TV ---------------------------------------------------

  private channelName(channel: string): string {
    const key = `ch_${channel}` as LKey;
    const name = lt(key);
    return name === key ? channel : name;
  }

  /** Watches a Lichess TV channel: every move with the full cinematics, the engine on. */
  private async watchTv(channel: string): Promise<void> {
    this.lobby.hide();
    this.menu.composerEl.classList.remove('open');
    this.banner.clear();
    if (this.mode === 'replay') this.stopHighlights();
    this.leaveLichess();
    const st: TvState = { channel, stream: null, retry: 0, gameId: null, chain: Promise.resolve(), self: false, behind: 0, waiting: 0, intro: false, heard: false, token: ++this.tvToken };
    this.tv = st;
    toast(lt('connecting'), 1800);
    this.tvConnect(st);
  }

  private tvConnect(st: TvState): void {
    if (this.tv !== st) return;
    const path = st.channel === 'best' ? '/api/tv/feed' : `/api/tv/${st.channel}/feed`;
    // The feed has no keep-alive: a long silence (a slow classical game) just reconnects, which resends the position.
    const handle: StreamHandle = stream<TvMessage>(
      path,
      (m) => {
        if (this.tv !== st || st.stream !== handle) return;
        st.heard = true;
        if (m.t === 'featured') st.retry = 0;
        st.chain = st.chain.then(() => this.tvMessage(st, m)).catch((err) => console.warn('[tv]', err));
      },
      {
        auth: false,
        firstMessageMs: 5000,
        stallMs: 90_000,
      },
    );
    st.stream = handle;
    handle.done.then(
      () => this.tvRetry(st, handle),
      (err: unknown) => this.tvRetry(st, handle, (err as LichessError)?.status === 429 ? 61_000 : undefined, (err as Error)?.message === 'stream stalled'),
    );
  }

  private async tvRetry(st: TvState, handle: StreamHandle, ms?: number, quiet = false): Promise<void> {
    if (this.tv !== st || st.stream !== handle) return;
    st.stream = null;
    if (quiet && st.heard) {
      // Nobody moved for a while: a new connection sends the position again, and there is nothing to tell the player.
      st.heard = false;
      this.tvConnect(st);
      return;
    }
    if (st.gameId) this.bar.setTv({ channel: this.channelName(st.channel), lost: true });
    // A successful HTTP response alone does not mean the feed works. Between
    // attempts, get the current game of this exact channel using finite requests.
    let wait = ms ?? 2500;
    if (!ms) {
      try {
        const channels = await api.tvChannels(AbortSignal.timeout(4000));
        if (this.tv !== st) return;
        const channel = channels[st.channel];
        if (!channel) throw new Error('Channel offline');
        const ex = await api.exportGame(channel.gameId, AbortSignal.timeout(4000));
        if (this.tv !== st) return;
        const d = tvSnapshot(channel, ex);
        st.chain = st.chain.then(async () => {
          if (this.tv !== st) return;
          // In-progress exports may trail the last streamed position.
          if (st.gameId === d.id && this.game && plyOf(d.fen) <= plyOf(this.game.fen)) return;
          await this.tvFeatured(st, d, ex);
        });
        await st.chain;
        if (this.tv !== st) return;
        this.bar.setTv({ channel: this.channelName(st.channel), lost: false, delayed: true });
        wait = 5000;
        st.retry = 0;
      } catch (err) {
        st.chain = st.chain.catch(() => {});
        if (this.tv !== st) return;
        if ((err as LichessError)?.status === 429) wait = 61_000;
        else wait = Math.min(20_000, 1500 * 2 ** st.retry++);
      }
    }
    if (!st.gameId && (st.retry >= 2 || wait === 61_000)) {
      toast(lt('tvFailed'), 3200);
      this.stopTv();
      if (this.mode === 'menu') this.lobby.show('tv');
      return;
    }
    window.setTimeout(() => this.tvConnect(st), wait);
  }

  private stopTv(): void {
    const st = this.tv;
    if (!st) return;
    this.tv = null;
    st.stream?.close();
    st.stream = null;
  }

  private async tvMessage(st: TvState, m: TvMessage): Promise<void> {
    if (this.tv !== st) return;
    if (m.t === 'featured') await this.tvFeatured(st, m.d);
    else if (m.t === 'fen') this.tvFen(st, m.d);
  }

  /** The game on the channel (on connecting, and whenever TV moves on to another game). */
  private async tvFeatured(st: TvState, d: Extract<TvMessage, { t: 'featured' }>['d'], snapshot?: ExportedGame): Promise<void> {
    const fen = completeFen(d.fen);
    const g = this.game;
    if (g && g.opponent.kind === 'tv' && g.opponent.gameId === d.id && st.gameId === d.id) {
      // The same game again (a reconnection): catch up.
      this.bar.setTv({ channel: this.channelName(st.channel), lost: false });
      if (!g.isOver) this.tvCatchUp(st, g, fen);
      return;
    }
    // The game before ended (resignation, time, a draw): play its ending first.
    if (st.gameId && g && g.opponent.kind === 'tv' && g.opponent.gameId === st.gameId && !g.isOver) {
      const ex = await api.exportGame(st.gameId, AbortSignal.timeout(1800)).catch(() => null);
      if (this.tv !== st || this.game !== g) return;
      const res = ex?.status ? resultOf(ex.status, ex.winner, g.fen) : null;
      if (res && !g.isOver) {
        g.finishWith(res);
        await this.onGameEnd();
        if (this.tv !== st) return;
        await this.idle(1200, () => this.tv === st);
      }
    }
    await this.tvSetup(st, d, fen, snapshot);
  }

  /** Builds a TV game: its moves so far (from the game export), then the live position. */
  private async tvSetup(st: TvState, d: Extract<TvMessage, { t: 'featured' }>['d'], fen: string, snapshot?: ExportedGame): Promise<void> {
    st.gameId = d.id;
    st.behind = 0;
    st.waiting = 0;
    const ex = snapshot ?? (await api.exportGame(d.id, AbortSignal.timeout(1800)).catch(() => null));
    if (this.tv !== st || st.gameId !== d.id) return;
    const white = d.players.find((p) => p.color === 'white');
    const black = d.players.find((p) => p.color === 'black');
    const me = lichess.me;
    st.self = !!me && (white?.user?.id === me || black?.user?.id === me);
    const tc = ex?.clock ? timeControlOf({ initial: ex.clock.initial * 1000, increment: ex.clock.increment * 1000 }) : null;
    const names = { w: tvLabel(white, t('white')), b: tvLabel(black, t('black')) };
    const opponent: OpponentSpec = { kind: 'tv', channel: st.channel, gameId: d.id, orientation: d.orientation === 'black' ? 'b' : 'w' };
    const g = this.tvBuild(ex, fen, { tc, names, opponent });

    const first = this.mode !== 'game' || !this.game?.isSpectating;
    if (first) {
      this.menu.hide();
      this.menu.composerEl.classList.remove('open');
      await this.stopAttract();
      if (this.tv !== st) return;
      this.review.close();
      this.closeAnalysis();
      this.closeReelButton();
      this.bot.cancel();
      this.botThink = null;
    }
    this.dropQueued();
    this.cancelPremove();
    this.fx.reset();
    this.game = g;
    this.setupPersona(null);
    this.mode = 'game';
    this.applyView();
    this.resetStory(g);
    this.applySettings(settings.get(), ['masterVolume']);
    this.director.newGame();
    this.director.maxLevel = 5;
    this.setEvalHidden(st.self);
    this.board.setPosition(g.chess.board());
    this.shownPly = this.settledPly = g.plies.length;
    this.endScene = false;
    this.resetBoardState();
    const last = g.plies[g.plies.length - 1];
    this.board.setLastMove(last ? [last.from, last.to] : null);
    this.updateCheck();
    this.hud.resetEval();
    this.hud.setMode('tv');
    this.refreshHud();
    this.hud.show(true);
    g.setPaused(false);
    // The featured message gives both players the same time: the export knows better, and the next move corrects both.
    const secs = (d.orientation === 'black' ? black : white)?.seconds;
    const underway = tvUnderway(g.startFen, g.plies.length);
    const left = tvClocks(ex, g.fen) ?? (secs !== undefined ? { w: secs * 1000, b: secs * 1000 } : null);
    if (tc && left) g.setServerClocks(left.w, left.b, underway);
    this.bar.reset();
    this.bar.setTv({ channel: this.channelName(st.channel), lost: false });
    this.paintTvView();
    this.tvThinking(g, underway ? ex?.lastMoveAt : undefined);
    if (st.self) toast(lt('tvYouPlay'), 3200);
    else this.analyzer.watch(g.fen, (ev) => this.mode === 'game' && this.game === g && this.hud.setEval(ev));
    // The names card is for a game that begins: one joined in the middle is shown at once.
    if (g.plies.length > 1 || underway) return;
    st.intro = true;
    void this.enqueue(async () => {
      if (this.game !== g || this.tvPlain(g) || g.plies.length > 1) return;
      await this.director.playIntro({ w: names.w.toUpperCase(), b: names.b.toUpperCase() }, `LICHESS TV · ${this.channelName(st.channel)}`.toUpperCase());
    }).finally(() => (st.intro = false));
  }

  /** The strip says who is thinking. `since`: when the last move was played, if that is known (ms since 1970). */
  private tvThinking(g: Game, since?: number): void {
    const name = (g.turn === 'w' ? g.names.w : g.names.b).replace(/\s*\([^)]*\)$/, '');
    const now = Date.now();
    // The server's time against this device's: anything odd counts from now.
    const at = since !== undefined && now - since >= 0 && now - since < 30 * 60_000 ? since : now;
    this.bar.setThinking(g.isOver ? null : { name, since: at });
  }

  /** Lichess TV in the plain view: no animation at all, the pieces just move. */
  private tvPlain(g: Game | null = this.game): boolean {
    return !!g && g.isSpectating && settings.get().lichessTvPlain;
  }

  /** The cinematic / plain switch on the TV strip. */
  private paintTvView(): void {
    this.bar.setTvView({ plain: settings.get().lichessTvPlain, set: (plain) => this.setTvPlain(plain) });
  }

  private setTvPlain(plain: boolean): void {
    settings.update({ lichessTvPlain: plain });
    if (plain) {
      // What is playing stops here; the board shows the position as it is.
      this.director.skip();
      this.director.clearBadge();
    }
    this.paintTvView();
    toast(plain ? lt('tvViewPlainOn') : lt('tvViewCinematicOn'), 2200);
  }

  /** The game from its export when that reaches the live position, otherwise from the live position alone. */
  private tvBuild(ex: ExportedGame | null, fen: string, o: { tc: TimeControl | null; names: { w: string; b: string }; opponent: OpponentSpec }): Game {
    const standard = !ex?.variant || ex.variant === 'standard' || ex.variant === 'fromPosition';
    if (ex && typeof ex.moves === 'string' && standard) {
      const start = ex.initialFen ? completeFen(ex.initialFen) : START_FEN;
      try {
        const g = new Game({ ...o, startFen: start });
        const c = new Chess(start);
        let ok = true;
        for (const san of ex.moves.trim() ? ex.moves.trim().split(/\s+/) : []) {
          const m = c.move(san);
          if (!g.move({ from: m.from, to: m.to, promotion: m.promotion as PieceType | undefined })) {
            ok = false;
            break;
          }
        }
        // The export of a game in progress leaves out its last few moves: find them.
        const path = ok ? tvPath(g.fen, fen) : null;
        if (path) {
          for (const u of path) g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceType | undefined });
          if (!g.isOver && samePosition(g.fen, fen)) return g;
        }
      } catch {
        /* fall back to the live position */
      }
    }
    return new Game({ ...o, startFen: fen });
  }

  /** A move on TV (the position after it, and the move as the hint). */
  private tvFen(st: TvState, d: Extract<TvMessage, { t: 'fen' }>['d']): void {
    const g = this.game;
    if (!g || g.opponent.kind !== 'tv' || g.opponent.gameId !== st.gameId || g.isOver) return;
    const fen = completeFen(d.fen, g.turn === 'w' ? 'b' : 'w');
    this.tvCatchUp(st, g, fen, d.lm);
    const cur = this.game;
    if (cur && cur.tc && !cur.isOver && d.wc !== undefined && d.bc !== undefined) cur.setServerClocks(d.wc * 1000, d.bc * 1000, tvUnderway(cur.startFen, cur.plies.length));
    if (cur) this.tvThinking(cur);
  }

  /** Plays the moves from the board's position to the live one; rebuilds when there is no such line. */
  private tvCatchUp(st: TvState, g: Game, fen: string, lm?: string): void {
    if (samePosition(g.fen, fen)) return;
    const path = tvPath(g.fen, fen, lm);
    if (!path) {
      const ng = new Game({ tc: g.tc, names: g.names, startFen: fen, opponent: g.opponent });
      ng.setPaused(false);
      // The moves still queued belong to the game replaced here: they never play.
      st.waiting = 0;
      this.game = ng;
      this.director.skip();
      this.resetStory(ng);
      this.refreshHud();
      this.queueBoardReset(ng);
      return;
    }
    // Live, not behind: a new move cuts the running cinematic short, and a move
    // that still has others waiting behind it when its turn comes plays without one.
    if (st.intro || st.behind >= 1 || path.length > 1) this.director.skip();
    path.forEach((u) => {
      st.behind++;
      st.waiting++;
      const quick = () => {
        st.waiting = Math.max(0, st.waiting - 1);
        return st.waiting > 0;
      };
      void this.applyMove(
        { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceType | undefined },
        // A slow device or a tab that was in the background: never play a queue of old moves.
        { remote: true, quick, jump: () => st.waiting >= 2, onSettled: () => (st.behind = Math.max(0, st.behind - 1)) },
      );
    });
  }

  // ------------------------------------------------------------------
  // Highlights reel
  // ------------------------------------------------------------------

  private showReelButton(): void {
    this.closeReelButton();
    this.reelClose = h('button', { class: 'reel-close', onclick: () => this.stopHighlights() }, icon('close', 18), h('span', {}, t('close')));
    document.body.appendChild(this.reelClose);
  }

  private closeReelButton(): void {
    this.reelClose?.remove();
    this.reelClose = null;
  }

  private stopHighlights(): void {
    this.replayToken++;
    this.director.skip();
  }

  private async playHighlights(): Promise<void> {
    const g = this.game;
    if (!g) return;
    const token = ++this.replayToken;
    this.review.close();
    this.closeAnalysis();
    this.resetBoardState();
    // The reel plays with the lights and the music on.
    if (this.isEvil(g)) this.evil.disappear();
    this.mode = 'replay';
    this.hud.show(false);
    this.setView(false, false);
    this.setLayout('cinema');
    this.showReelButton();
    this.fx.reset();
    const scored = g.plies.map((p, i) => ({ i, d: (p.drama ?? 0) + (p.verdict && verdictIsBig(p.verdict) ? 25 : 0) + (p.gpt?.illegal && p.gpt.kind !== 'pass' ? 30 : 0) }));
    let picks = scored.filter((x) => x.d >= 40).sort((a, b) => b.d - a.d).slice(0, 7);
    if (picks.length < 3) picks = [...scored].sort((a, b) => b.d - a.d).slice(0, Math.min(4, scored.length));
    const lastIdx = g.plies.length - 1;
    if (g.result?.reason === 'checkmate' && !picks.some((p) => p.i === lastIdx)) picks.push({ i: lastIdx, d: 100 });
    picks.sort((a, b) => a.i - b.i);
    audio.music.play('epic', { force: true, fadeMs: 1200 });
    this.fx.floating = true;
    try {
      for (const pk of picks) {
        if (token !== this.replayToken) break;
        const p = g.plies[pk.i];
        const tmp = new Game({ tc: null, startFen: p.fenBefore });
        // One moment melts into the next.
        await this.stage.dissolve(() => {
          if (token !== this.replayToken) return;
          this.board.setPosition(tmp.chess.board());
          this.board.setLastMove(null);
          this.board.setCheck(tmp.chess.inCheck() ? tmp.kingSquare(tmp.turn) : null);
          this.director.clearBadge();
        }, 420);
        if (token !== this.replayToken) break;
        await this.fx.caption(`${p.fenBefore.split(' ')[5] ?? Math.floor(pk.i / 2) + 1}${p.color === 'w' ? '.' : '...'} ${p.san}`, 'subtitle', { color: C.bone, accent: C.gold, hold: 650, size: 1.5, sub: (p.color === 'w' ? g.names.w || t('white') : g.names.b || t('black')).toUpperCase() });
        if (token !== this.replayToken) break;
        if (p.gpt?.illegal) {
          if (p.gpt.anim) await playForced({ fx: this.fx, board: this.board }, p.gpt.anim, new Chess(p.fenAfter).board());
          await clock.wait(500, false);
          continue;
        }
        const applied = tmp.move({ from: p.from, to: p.to, promotion: p.promotion });
        if (!applied) continue;
        const facts = this.analyzer.facts(p.fenBefore, p.uci);
        const drama = this.analyzer.drama(facts, p.verdict ?? null, { recentScores: [] });
        const lv = Math.max(3, this.director.computeLevel(drama, facts));
        const follow = this.knownVerdict(p.verdict, facts, () => token === this.replayToken);
        await this.director.playMove({
          facts: cinematicFacts(facts), drama, applied, replay: true, forceLevel: lv, card: p.card,
          rookSacrifice: acceptedRookSacrifice(g.plies, pk.i, facts), follow,
        });
        if (p.verdict && !follow.taken && verdictIsBig(p.verdict) && token === this.replayToken) await this.director.playVerdict(p.verdict, facts, true, 'live');
        await this.fx.settle(300);
        await clock.wait(320, false);
      }
    } catch (err) {
      console.error('[highlights]', err);
    }
    this.fx.floating = false;
    this.stage.dropGhost();
    this.fx.reset();
    this.closeReelButton();
    if (this.game !== g) return;
    this.mode = 'game';
    this.setLayout('game');
    this.applyView();
    this.board.setPosition(g.chess.board());
    this.shownPly = this.settledPly = g.plies.length;
    this.resetBoardState();
    const last = g.plies[g.plies.length - 1];
    this.board.setLastMove(last ? [last.from, last.to] : null);
    this.updateCheck();
    this.hud.show(true);
    if (this.isEvil(g)) this.evil.appear();
    this.review.open(g, settings.get().lang, 0);
  }

  // ------------------------------------------------------------------
  // Attract mode (famous games playing behind the menu)
  // ------------------------------------------------------------------

  private async runAttract(): Promise<void> {
    const token = ++this.attractToken;
    const games = [...ATTRACT_GAMES].sort(() => Math.random() - 0.5);
    const saveOn = { ...this.fx.on };
    const saveI = this.fx.I;
    this.fx.on = { ...saveOn, captions: false, letterbox: false };
    this.fx.I = Math.min(0.75, saveI || 0.6);
    this.director.pickMusic(0.05);
    try {
      let gi = 0;
      while (token === this.attractToken && this.mode === 'menu') {
        const game = games[gi++ % games.length];
        const g = new Game({ tc: null });
        this.board.setPosition(g.chess.board());
        this.board.setLastMove(null);
        this.board.setCheck(null);
        this.director.newGame();
        const alive = () => token === this.attractToken && this.mode === 'menu';
        await this.idle(1400, alive);
        for (const san of game.moves) {
          if (token !== this.attractToken || this.mode !== 'menu') break;
          const scratch = new Chess(g.fen);
          let m;
          try {
            m = scratch.move(san);
          } catch {
            break;
          }
          const fenBefore = g.fen;
          const applied = g.move({ from: m.from, to: m.to, promotion: m.promotion as PieceType | undefined });
          if (!applied) break;
          const facts = this.analyzer.facts(fenBefore, applied.ply.uci);
          const drama = this.analyzer.drama(facts, null, { recentScores: g.plies.slice(-9, -1).map((p) => p.drama ?? 0) });
          applied.ply.drama = drama.score;
          await this.director.playMove({ facts: cinematicFacts(facts), drama, applied, replay: true });
          if (token !== this.attractToken) break;
          this.board.sync(g.chess.board());
          this.board.setLastMove([applied.ply.from, applied.ply.to]);
          this.board.setCheck(g.chess.inCheck() ? g.kingSquare(g.turn) : null);
          if (applied.result) {
            await this.idle(2600, alive);
            break;
          }
          await this.idle(1500 + Math.random() * 700, alive);
        }
        await this.idle(1200, alive);
      }
    } finally {
      this.fx.on = { ...settings.get().fx };
      this.fx.I = settings.get().fxIntensity;
      if (token === this.attractToken || this.mode !== 'menu') this.fx.reset();
    }
  }
}

/** Keys typed into a text field are not shortcuts. */
function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export { toast };
