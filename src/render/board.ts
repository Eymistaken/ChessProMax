import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { Color, PieceType } from '../analysis/types.ts';
import type { Stage } from './stage.ts';
import { radialTexture, tagPieceSide } from './textures.ts';
import { clock, E, type Ease } from '../fx/tween.ts';

export interface BoardTheme {
  id: string;
  name: { tr: string; en: string };
  light: number;
  dark: number;
  lastMove: number;
  lastMoveAlpha: number;
  select: number;
  dot: number;
  /** Squares of a queued premove. */
  premove: number;
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'walnut', name: { tr: 'Ceviz', en: 'Walnut' }, light: 0xf0d9b5, dark: 0xb58863, lastMove: 0xcdd26a, lastMoveAlpha: 0.62, select: 0x829769, dot: 0x3b2a1a, premove: 0x3b6fb6 },
  { id: 'tournament', name: { tr: 'Turnuva', en: 'Tournament' }, light: 0xebecd0, dark: 0x739552, lastMove: 0xf5f682, lastMoveAlpha: 0.55, select: 0xbaca44, dot: 0x1e2a12, premove: 0x3b6fb6 },
  { id: 'noir', name: { tr: 'Noir', en: 'Noir' }, light: 0xd6d3cc, dark: 0x4a4744, lastMove: 0xe8c547, lastMoveAlpha: 0.45, select: 0x9e9a8f, dot: 0x111111, premove: 0x3b6fb6 },
  { id: 'ice', name: { tr: 'Buz', en: 'Ice' }, light: 0xdee3e6, dark: 0x8ca2ad, lastMove: 0x9bc0e0, lastMoveAlpha: 0.6, select: 0x6f8fa8, dot: 0x1b2a33, premove: 0xc0504d },
  { id: 'crimson', name: { tr: 'Kızıl', en: 'Crimson' }, light: 0xeadad2, dark: 0x9a3b34, lastMove: 0xf2b45a, lastMoveAlpha: 0.5, select: 0xc7665a, dot: 0x2a0c0a, premove: 0x3b6fb6 },
  { id: 'midnight', name: { tr: 'Gece', en: 'Midnight' }, light: 0xa7adbd, dark: 0x464d63, lastMove: 0x7fb3d5, lastMoveAlpha: 0.5, select: 0x6a7aa0, dot: 0x0c0f18, premove: 0xc0504d },
  { id: 'marble', name: { tr: 'Mermer', en: 'Marble' }, light: 0xe8e4dc, dark: 0x9b948a, lastMove: 0xd9c27a, lastMoveAlpha: 0.55, select: 0x8a8272, dot: 0x2b2722, premove: 0x3b6fb6 },
];

export function themeById(id: string): BoardTheme {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

const GLYPHS: Record<PieceType, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

export function pieceCode(color: Color, type: PieceType): string {
  return color + type.toUpperCase();
}

export class PieceView extends Container {
  sprite: Sprite;
  shadow: Sprite;
  square: string;
  color: Color;
  type: PieceType;
  /** Base display size (square size). */
  baseSize = 64;
  /** Current lift (0 = standing on the board), as last set by setLift. */
  lift = 0;

  constructor(tex: Texture, color: Color, type: PieceType, square: string) {
    super();
    this.color = color;
    this.type = type;
    this.square = square;
    this.shadow = new Sprite(radialTexture(128, 0, 1.4));
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0x000000;
    this.shadow.alpha = 0;
    this.sprite = new Sprite(tex);
    this.sprite.anchor.set(0.5);
    this.addChild(this.shadow, this.sprite);
  }

  setSize(sq: number): void {
    this.baseSize = sq;
    this.sprite.width = this.sprite.height = sq;
    this.shadow.width = sq * 0.9;
    this.shadow.height = sq * 0.42;
    this.shadow.y = sq * 0.36;
  }

  /** Visual lift (0 = on board). Raises the sprite and grows the shadow. */
  setLift(l: number): void {
    this.lift = l;
    const s = 1 + l * 0.16;
    this.sprite.scale.set((this.baseSize / this.sprite.texture.width) * s);
    this.sprite.y = -l * this.baseSize * 0.12;
    this.shadow.alpha = l * 0.45;
    this.shadow.scale.x = (this.baseSize * 0.9) / 128 * (1 + l * 0.25);
  }
}

export interface PieceTextures {
  set: string;
  tex: Map<string, Texture>;
  canvases: Map<string, HTMLCanvasElement>;
  size: number;
}

/** File type of each piece set's images (SVG unless the manifest says otherwise). */
const PIECE_EXT = new Map<string, 'svg' | 'png'>();

export function registerPieceFormats(sets: readonly { id: string; ext?: 'svg' | 'png' }[]): void {
  for (const s of sets) PIECE_EXT.set(s.id, s.ext ?? 'svg');
}

/** URL of one piece image of a set. */
export function pieceUrl(set: string, code: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}assets/pieces/${set}/${code}.${PIECE_EXT.get(set) ?? 'svg'}`;
}

async function rasterizeSvg(url: string, size: number): Promise<HTMLCanvasElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const png = url.endsWith('.png');
  const blob = png ? await res.blob() : new Blob([await res.text()], { type: 'image/svg+xml' });
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = objUrl;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size, size);
    return c;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

function glyphCanvas(color: Color, type: PieceType, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(size * 0.82)}px "DejaVu Sans", "Noto Sans Symbols2", serif`;
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = color === 'w' ? '#111' : '#f4f1ea';
  ctx.fillStyle = color === 'w' ? '#fbf8f0' : '#151311';
  ctx.strokeText(GLYPHS[type], size / 2, size * 0.54);
  ctx.fillText(GLYPHS[type], size / 2, size * 0.54);
  return c;
}

export async function loadPieceTextures(set: string, size: number): Promise<PieceTextures> {
  const tex = new Map<string, Texture>();
  const canvases = new Map<string, HTMLCanvasElement>();
  const codes: [Color, PieceType][] = [];
  for (const c of ['w', 'b'] as Color[]) for (const t of ['k', 'q', 'r', 'b', 'n', 'p'] as PieceType[]) codes.push([c, t]);
  await Promise.all(
    codes.map(async ([c, t]) => {
      const code = pieceCode(c, t);
      let cv: HTMLCanvasElement;
      try {
        cv = await rasterizeSvg(pieceUrl(set, code), size);
      } catch {
        try {
          cv = await rasterizeSvg(pieceUrl('cburnett', code), size);
        } catch {
          cv = glyphCanvas(c, t, size);
        }
      }
      canvases.set(code, cv);
      const t2 = Texture.from(cv);
      tagPieceSide(t2, c);
      tex.set(code, t2);
    }),
  );
  return { set, tex, canvases, size };
}

export interface MoveAnimOpts {
  dur?: number;
  ease?: Ease;
  /** Arc height in squares (0 = straight slide). */
  arc?: number;
  /** Lift amount during travel (0..1). */
  lift?: number;
  onFrame?: (x: number, y: number, k: number) => void;
}

/**
 * The board: squares, coordinates, highlights and piece sprites.
 * Knows nothing about rules; the controller tells it what to show.
 */
export class BoardView {
  stage: Stage;
  theme: BoardTheme = BOARD_THEMES[0];
  textures: PieceTextures | null = null;
  pieces = new Map<string, PieceView>();
  /** The piece under the player's finger or mouse: resyncs leave its position alone. */
  held: PieceView | null = null;
  showCoords = true;
  showDots = true;
  /** Seasonal dressing drawn over the squares, under the coordinates and highlights (snow, lights). */
  overlay = new Container();

  private squares = new Graphics();
  private frame = new Graphics();
  private shadow: Sprite;
  private coords = new Container();
  private lastMoveG = new Graphics();
  private premoveG = new Graphics();
  private selectG = new Graphics();
  private dotsG = new Graphics();
  private hoverG = new Graphics();
  private checkGlow: Sprite;
  private checkSq: string | null = null;
  private lastMove: [string, string] | null = null;
  private premove: [string, string] | null = null;
  private selected: string | null = null;
  private targets: { to: string; capture: boolean }[] = [];
  private t = 0;

  constructor(stage: Stage) {
    this.stage = stage;
    this.shadow = new Sprite(radialTexture(256, 0.55, 1.3));
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0x000000;
    this.shadow.alpha = 0.75;
    stage.boardLayer.addChild(this.shadow, this.frame, this.squares, this.overlay, this.coords);
    this.checkGlow = new Sprite(radialTexture(256, 0.05, 1.2));
    this.checkGlow.anchor.set(0.5);
    this.checkGlow.tint = 0xff2a1f;
    this.checkGlow.visible = false;
    stage.hlLayer.addChild(this.lastMoveG, this.premoveG, this.selectG, this.checkGlow, this.hoverG, this.dotsG);
    stage.onResize(() => this.relayout());
    stage.onTick((dt) => this.tick(dt));
  }

  get sq(): number {
    return this.stage.layout.sq;
  }

  textureSizeFor(sq: number): number {
    const res = this.stage.app.renderer.resolution || 1;
    return Math.min(512, Math.max(96, Math.ceil(sq * res * 2.2)));
  }

  /** 512 px rasterization of the set for full-screen close-ups (loaded in the background). */
  private hiRes: PieceTextures | null = null;

  async setPieceSet(set: string): Promise<void> {
    const size = this.textureSizeFor(this.sq);
    const old = this.textures;
    this.textures = await loadPieceTextures(set, size);
    if (this.hiRes?.set !== set) {
      const oldHi = this.hiRes;
      this.hiRes = null;
      void loadPieceTextures(set, 512)
        .then((t) => {
          if (this.textures?.set === set) this.hiRes = t;
          else for (const x of t.tex.values()) x.destroy(true);
        })
        .catch(() => {});
      if (oldHi) setTimeout(() => oldHi.tex.forEach((x) => x.destroy(true)), 4000);
    }
    for (const v of this.pieces.values()) {
      v.sprite.texture = this.texFor(v.color, v.type);
      v.setSize(this.sq);
      v.setLift(0);
    }
    if (old) for (const t of old.tex.values()) t.destroy(true);
  }

  texFor(color: Color, type: PieceType): Texture {
    return this.textures?.tex.get(pieceCode(color, type)) ?? Texture.WHITE;
  }

  /** Sharp texture for cutaways that blow a piece up to screen size (falls back to the board one). */
  texHi(color: Color, type: PieceType): Texture {
    return this.hiRes?.tex.get(pieceCode(color, type)) ?? this.texFor(color, type);
  }

  canvasFor(color: Color, type: PieceType): HTMLCanvasElement | undefined {
    return this.textures?.canvases.get(pieceCode(color, type));
  }

  /** The sharpest drawing of a piece there is, for making a solid of it. `final`: no sharper one will come. */
  drawing(color: Color, type: PieceType): { art: HTMLCanvasElement; final: boolean } | null {
    const sharp = this.hiRes?.canvases.get(pieceCode(color, type));
    if (sharp) return { art: sharp, final: true };
    const small = this.canvasFor(color, type);
    return small ? { art: small, final: false } : null;
  }

  /** Every drawing in use (solids of other sets can go). */
  drawings(): Set<HTMLCanvasElement> {
    return new Set([...(this.hiRes?.canvases.values() ?? []), ...(this.textures?.canvases.values() ?? [])]);
  }

  setTheme(id: string): void {
    this.theme = themeById(id);
    this.drawBoard();
    this.redrawHighlights();
  }

  private relayout(): void {
    this.drawBoard();
    for (const v of this.pieces.values()) {
      v.setSize(this.sq);
      if (v === this.held) {
        v.setLift(1);
        continue;
      }
      const p = this.stage.squareCenter(v.square);
      v.position.set(p.x, p.y);
      v.setLift(0);
    }
    this.redrawHighlights();
    // Re-rasterize pieces if the size changed a lot.
    if (this.textures && Math.abs(this.textureSizeFor(this.sq) - this.textures.size) > this.textures.size * 0.25) {
      void this.setPieceSet(this.textures.set);
    }
  }

  drawBoard(): void {
    const L = this.stage.layout;
    const t = this.theme;
    const g = this.squares;
    g.clear();
    g.rect(L.boardX, L.boardY, L.boardSize, L.boardSize).fill(t.light);
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if ((r + f) % 2 === 1) g.rect(L.boardX + f * L.sq, L.boardY + r * L.sq, L.sq, L.sq).fill(t.dark);
      }
    }
    this.frame.clear();
    const pad = Math.max(2, L.sq * 0.035);
    this.frame
      .roundRect(L.boardX - pad, L.boardY - pad, L.boardSize + pad * 2, L.boardSize + pad * 2, pad * 1.4)
      .fill({ color: 0x000000, alpha: 0.55 })
      .stroke({ color: 0xece4d4, alpha: 0.08, width: 1 });
    this.shadow.position.set(L.boardX + L.boardSize / 2, L.boardY + L.boardSize / 2 + L.sq * 0.25);
    this.shadow.width = L.boardSize * 1.45;
    this.shadow.height = L.boardSize * 1.45;

    this.coords.removeChildren().forEach((c) => c.destroy());
    if (!this.showCoords) return;
    const fs = Math.max(9, Math.round(L.sq * 0.16));
    for (let i = 0; i < 8; i++) {
      // Rank numbers on the h-file (top-right corner), file letters on rank 1 (bottom-left).
      const rankDark = (i + 7) % 2 === 1;
      const rank = new Text({
        text: String(this.stage.flipped ? i + 1 : 8 - i),
        style: { fontFamily: 'Inter Tight Variable, sans-serif', fontWeight: '700', fontSize: fs, fill: rankDark ? t.light : t.dark },
      });
      rank.anchor.set(1, 0);
      rank.position.set(L.boardX + L.boardSize - L.sq * 0.06, L.boardY + i * L.sq + L.sq * 0.04);
      const fileDark = (7 + i) % 2 === 1;
      const file = new Text({
        text: String.fromCharCode(this.stage.flipped ? 104 - i : 97 + i),
        style: { fontFamily: 'Inter Tight Variable, sans-serif', fontWeight: '700', fontSize: fs, fill: fileDark ? t.light : t.dark },
      });
      file.anchor.set(0, 1);
      file.position.set(L.boardX + i * L.sq + L.sq * 0.06, L.boardY + L.boardSize - L.sq * 0.03);
      this.coords.addChild(rank, file);
    }
  }

  /** Rebuild all piece sprites from a chess.js board() array. */
  setPosition(board: ({ square: string; type: string; color: string } | null)[][]): void {
    for (const v of this.pieces.values()) v.destroy({ children: true });
    this.pieces.clear();
    this.held = null;
    for (const row of board) {
      for (const p of row) {
        if (!p) continue;
        this.addPiece(p.square, p.color as Color, p.type as PieceType);
      }
    }
  }

  /**
   * Make the sprites match a chess.js board() exactly, touching only what
   * differs (safety net after animations).
   */
  sync(board: ({ square: string; type: string; color: string } | null)[][]): void {
    const want = new Map<string, { color: Color; type: PieceType }>();
    for (const row of board) for (const p of row) if (p) want.set(p.square, { color: p.color as Color, type: p.type as PieceType });
    for (const [sq, v] of [...this.pieces]) {
      const w = want.get(sq);
      if (!w || w.color !== v.color) {
        if (v === this.held) this.held = null;
        v.destroy({ children: true });
        this.pieces.delete(sq);
      } else if (w.type !== v.type) {
        this.promote(v, w.type);
      }
    }
    for (const [sq, w] of want) {
      const v = this.pieces.get(sq);
      if (!v || v.destroyed) {
        this.addPiece(sq, w.color, w.type);
        continue;
      }
      const c = this.stage.squareCenter(sq);
      v.square = sq;
      v.rotation = 0;
      v.alpha = 1;
      v.scale.set(1);
      v.setSize(this.sq);
      if (v === this.held) {
        v.setLift(1);
        v.zIndex = 100;
        continue;
      }
      v.position.set(c.x, c.y);
      v.setLift(0);
      v.zIndex = 10;
    }
  }

  addPiece(square: string, color: Color, type: PieceType): PieceView {
    const v = new PieceView(this.texFor(color, type), color, type, square);
    v.setSize(this.sq);
    v.setLift(0);
    const p = this.stage.squareCenter(square);
    v.position.set(p.x, p.y);
    v.zIndex = 10;
    this.stage.pieceLayer.addChild(v);
    this.pieces.set(square, v);
    return v;
  }

  pieceAt(sq: string): PieceView | undefined {
    return this.pieces.get(sq);
  }

  /** Remove a piece from the board map but keep the sprite for effects. */
  detach(sq: string): PieceView | undefined {
    const v = this.pieces.get(sq);
    if (v) this.pieces.delete(sq);
    return v;
  }

  /** Move a view to a square, updating the map immediately. */
  async moveView(view: PieceView, to: string, opts: MoveAnimOpts = {}): Promise<void> {
    this.pieces.delete(view.square);
    const victim = this.pieces.get(to);
    if (victim && victim !== view) {
      victim.destroy({ children: true });
    }
    view.square = to;
    this.pieces.set(to, view);
    const from = { x: view.x, y: view.y };
    const dest = this.stage.squareCenter(to);
    const dist = Math.hypot(dest.x - from.x, dest.y - from.y) / this.sq;
    const dur = opts.dur ?? Math.min(320, 150 + dist * 30);
    const arc = (opts.arc ?? 0) * this.sq;
    const lift = opts.lift ?? 0;
    view.zIndex = 50;
    await clock.anim(
      dur,
      (k, raw) => {
        // A board resync (takeback, new game) can destroy the piece mid-flight.
        if (view.destroyed) return;
        const x = from.x + (dest.x - from.x) * k;
        const y = from.y + (dest.y - from.y) * k - Math.sin(Math.PI * raw) * arc;
        view.position.set(x, y);
        view.setLift(lift * Math.sin(Math.PI * Math.min(1, raw * 1.05)));
        opts.onFrame?.(x, y, k);
      },
      opts.ease ?? E.outCubic,
    );
    if (view.destroyed) return;
    view.position.set(dest.x, dest.y);
    view.setLift(0);
    view.zIndex = 10;
  }

  /** Puts a piece on a square at once (its way there was animated by someone else). */
  place(view: PieceView, to: string): void {
    if (view.destroyed) return;
    if (this.pieces.get(view.square) === view) this.pieces.delete(view.square);
    const there = this.pieces.get(to);
    if (there && there !== view) there.destroy({ children: true });
    view.square = to;
    this.pieces.set(to, view);
    const p = this.stage.squareCenter(to);
    view.position.set(p.x, p.y);
    view.setLift(0);
    view.zIndex = 10;
  }

  /**
   * Spins every piece half a turn in place, so the set turns to face the
   * player across the table. The caller then switches the stage view
   * (flipped + turned canvas), which shows the very same picture, and the
   * sprites go back to rotation 0.
   */
  async turnPieces(dur = 520): Promise<void> {
    const views = [...this.pieces.values()];
    if (views.length === 0) return;
    const delays = new Map<PieceView, number>();
    // A wave from the center outward reads as one deliberate motion.
    const c = this.stage.boardCenter();
    let maxD = 1;
    for (const v of views) maxD = Math.max(maxD, Math.hypot(v.x - c.x, v.y - c.y));
    for (const v of views) delays.set(v, (Math.hypot(v.x - c.x, v.y - c.y) / maxD) * 0.35);
    await clock.anim(
      dur,
      (_k, raw) => {
        for (const v of views) {
          if (v.destroyed) continue;
          const d = delays.get(v) ?? 0;
          const t = Math.max(0, Math.min(1, (raw - d) / (1 - 0.35)));
          const pop = Math.sin(Math.PI * t);
          v.setLift(pop * 0.45);
          v.sprite.rotation = Math.PI * E.inOutCubic(t);
        }
      },
      E.linear,
      { scaled: false },
    );
  }

  /** Undo turnPieces() once the view switched. */
  resetTurn(): void {
    for (const v of this.pieces.values()) {
      if (v.destroyed) continue;
      v.sprite.rotation = 0;
      v.setLift(0);
    }
  }

  promote(view: PieceView, type: PieceType): void {
    view.type = type;
    view.sprite.texture = this.texFor(view.color, type);
    view.setSize(this.sq);
    view.setLift(0);
  }

  /** Default quiet removal of a captured piece. */
  async fadeOut(view: PieceView, dur = 180): Promise<void> {
    view.zIndex = 5;
    await clock.anim(dur, (k) => {
      view.alpha = 1 - k;
      view.scale.set(1 - k * 0.25);
    });
    view.destroy({ children: true });
  }

  // ---------- highlights ----------

  setLastMove(m: [string, string] | null): void {
    this.lastMove = m;
    this.redrawHighlights();
  }

  /** Highlights the squares of a queued premove (null clears). */
  setPremove(m: [string, string] | null): void {
    this.premove = m;
    this.redrawHighlights();
  }

  setSelection(sq: string | null, targets: { to: string; capture: boolean }[] = []): void {
    this.selected = sq;
    this.targets = targets;
    this.redrawHighlights();
  }

  setHover(sq: string | null): void {
    const g = this.hoverG;
    g.clear();
    if (!sq) return;
    const L = this.stage.layout;
    const p = this.stage.squareCenter(sq);
    const w = Math.max(2, L.sq * 0.06);
    g.rect(p.x - L.sq / 2 + w / 2, p.y - L.sq / 2 + w / 2, L.sq - w, L.sq - w).stroke({ color: 0xffffff, alpha: 0.65, width: w });
  }

  setCheck(sq: string | null): void {
    this.checkSq = sq;
    this.checkGlow.visible = !!sq;
    if (sq) {
      const p = this.stage.squareCenter(sq);
      this.checkGlow.position.set(p.x, p.y);
    }
  }

  redrawHighlights(): void {
    const L = this.stage.layout;
    const t = this.theme;
    const lm = this.lastMoveG;
    lm.clear();
    if (this.lastMove) {
      for (const s of this.lastMove) {
        const p = this.stage.squareCenter(s);
        lm.rect(p.x - L.sq / 2, p.y - L.sq / 2, L.sq, L.sq).fill({ color: t.lastMove, alpha: t.lastMoveAlpha });
      }
    }
    const pg = this.premoveG;
    pg.clear();
    if (this.premove) {
      for (const s of this.premove) {
        const p = this.stage.squareCenter(s);
        pg.rect(p.x - L.sq / 2, p.y - L.sq / 2, L.sq, L.sq).fill({ color: t.premove, alpha: 0.55 });
      }
    }
    const sg = this.selectG;
    sg.clear();
    if (this.selected) {
      const p = this.stage.squareCenter(this.selected);
      sg.rect(p.x - L.sq / 2, p.y - L.sq / 2, L.sq, L.sq).fill({ color: t.select, alpha: 0.75 });
    }
    const dg = this.dotsG;
    dg.clear();
    if (this.showDots) {
      for (const tg of this.targets) {
        const p = this.stage.squareCenter(tg.to);
        if (tg.capture) {
          dg.circle(p.x, p.y, L.sq * 0.44).stroke({ color: t.dot, alpha: 0.32, width: L.sq * 0.085 });
        } else {
          dg.circle(p.x, p.y, L.sq * 0.15).fill({ color: t.dot, alpha: 0.3 });
        }
      }
    }
    if (this.checkSq) this.setCheck(this.checkSq);
  }

  private tick(dt: number): void {
    this.t += dt / 1000;
    if (this.checkGlow.visible) {
      const s = this.sq * (1.35 + Math.sin(this.t * 6) * 0.12);
      this.checkGlow.width = this.checkGlow.height = s;
      this.checkGlow.alpha = 0.75 + Math.sin(this.t * 6) * 0.2;
    }
  }
}
