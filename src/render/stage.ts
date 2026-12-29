import { Application, Container, RenderTexture, Sprite, TilingSprite, UPDATE_PRIORITY, type Filter, type Texture } from 'pixi.js';
import { backdropTexture, noiseTexture, radialTexture, beamTexture } from './textures.ts';

/** Safe-area insets in px (notches, rounded corners, gesture bars). */
export interface Insets {
  t: number;
  r: number;
  b: number;
  l: number;
}

/**
 * How the HUD is arranged around the board:
 * - 'side': board with the panel on its right (desktop, tablets in landscape);
 * - 'stack': portrait, player strips above and below the board (phones, tablets);
 * - 'flank': short landscape (phones on their side), board fills the height with a column on each side.
 */
export type LayoutKind = 'side' | 'stack' | 'flank';

export interface Layout {
  w: number;
  h: number;
  portrait: boolean;
  boardX: number;
  boardY: number;
  boardSize: number;
  sq: number;
  kind: LayoutKind;
  /** Phone-sized stack: bottom toolbar, secondary actions in a slide-up sheet. */
  compact: boolean;
  /** Safe-area insets this layout keeps clear. */
  safe: Insets;
  /** Side panel (side), right column (flank) or the dock under White's strip (stack). */
  panelX: number;
  panelW: number;
  panelY: number;
  panelH: number;
  /** Eval bar: vertical beside the board (side, flank) or horizontal above it (stack). Zero width when hidden. */
  evalX: number;
  evalW: number;
  evalY: number;
  evalH: number;
  /** Player strip height (stack), 0 elsewhere. */
  cardH: number;
  /** Spacing between HUD blocks. */
  gap: number;
  /** Bottom toolbar height without the safe-area inset (compact stack), 0 elsewhere. */
  barH: number;
  /** Moves and tension area under White's strip (stack): a one-line rail when short, 0 when there is no room. */
  dockY: number;
  dockH: number;
  /** Left column holding the player cards (flank), 0 elsewhere. */
  colX: number;
  colW: number;
}

export type LayoutMode = 'game' | 'menu' | 'cinema';

/** Height of the one-line move rail used on short phones (stack). */
export const RAIL_H = 44;

const floor8 = (v: number) => Math.floor(v / 8) * 8;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

let safeProbe: HTMLElement | null = null;

/** Reads env(safe-area-inset-*) through the --sat/--sar/--sab/--sal custom properties of main.css. */
export function readSafeArea(): Insets {
  if (typeof document === 'undefined' || !document.body) return { t: 0, r: 0, b: 0, l: 0 };
  if (!safeProbe || !safeProbe.isConnected) {
    safeProbe = document.createElement('div');
    safeProbe.setAttribute('aria-hidden', 'true');
    safeProbe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:var(--sat,0px) var(--sar,0px) var(--sab,0px) var(--sal,0px)';
    document.body.appendChild(safeProbe);
  }
  const cs = getComputedStyle(safeProbe);
  const px = (v: string) => Math.max(0, Math.round(parseFloat(v) || 0));
  return { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
}

export function computeLayout(w: number, h: number, showEval: boolean, mode: LayoutMode = 'game', safe: Insets = readSafeArea()): Layout {
  const portrait = w / h < 1.12;
  // Area left once notches and gesture bars are kept clear (all zero on desktop).
  const aw = Math.max(1, w - safe.l - safe.r);
  const ah = Math.max(1, h - safe.t - safe.b);
  const base = (boardX: number, boardY: number, size: number): Layout => ({
    w,
    h,
    portrait,
    boardX,
    boardY,
    boardSize: size,
    sq: size / 8,
    kind: 'side',
    compact: false,
    safe,
    panelX: boardX + size,
    panelW: 0,
    panelY: boardY,
    panelH: size,
    evalX: boardX,
    evalW: 0,
    evalY: boardY,
    evalH: size,
    cardH: 0,
    gap: 0,
    barH: 0,
    dockY: boardY + size,
    dockH: 0,
    colX: 0,
    colW: 0,
  });

  if (mode === 'cinema') {
    const m = Math.max(14, Math.round(Math.min(aw, ah) * 0.04));
    let size = Math.min(ah - 2 * m, aw - 2 * m);
    size = Math.max(200, floor8(size));
    return base(safe.l + Math.round((aw - size) / 2), safe.t + Math.round((ah - size) / 2), size);
  }

  if (mode === 'menu') {
    if (!portrait) {
      // Title screen: board on the right, menu on the left.
      const m = Math.max(14, Math.round(ah * 0.05));
      let size = Math.min(ah - 2 * m, aw * 0.5);
      size = Math.max(240, floor8(size));
      const boardX = Math.round(safe.l + aw - size - Math.max(m, aw * 0.06));
      const boardY = safe.t + Math.round((ah - size) / 2);
      return base(boardX, boardY, size);
    }
    // Portrait title screen: the board fills the top like a poster (the title sits over its
    // faded upper rows), the menu sits under it within thumb reach.
    let size = Math.min(aw, ah * 0.56);
    size = Math.max(200, floor8(size));
    const boardX = safe.l + Math.round((aw - size) / 2);
    return base(boardX, safe.t, size);
  }

  if (!portrait && h >= 540) {
    // Desktop and tablets in landscape: eval bar, board, side panel.
    const m = Math.max(14, Math.round(h * 0.03));
    const gap = Math.max(12, Math.round(h * 0.018));
    const panelW = Math.round(Math.min(440, Math.max(270, w * 0.23)));
    const evalW = showEval ? Math.round(Math.min(26, Math.max(14, h * 0.022))) : 0;
    const evalGap = showEval ? gap : 0;
    let size = Math.min(ah - 2 * m, aw - panelW - evalW - evalGap - gap - 2 * m);
    size = Math.max(240, floor8(size));
    const groupW = evalW + evalGap + size + gap + panelW;
    const left = safe.l + Math.max(m, Math.round((aw - groupW) / 2));
    const boardX = left + evalW + evalGap;
    const boardY = safe.t + Math.round((ah - size) / 2);
    return { ...base(boardX, boardY, size), gap, panelX: boardX + size + gap, panelW, evalX: left, evalW };
  }

  if (!portrait) {
    // Short landscape (phones on their side): the board fills the height; player cards in the
    // left column, moves and actions in the right one.
    const m = Math.max(8, Math.round(ah * 0.025));
    const gap = Math.max(8, Math.round(aw * 0.012));
    const evalW = showEval ? 14 : 0;
    const evalGap = showEval ? 6 : 0;
    const colMin = 148;
    let size = Math.min(ah - 2 * m, aw - 2 * m - 2 * colMin - 2 * gap - evalW - evalGap);
    size = Math.max(200, floor8(size));
    const colW = Math.min(320, Math.floor((aw - 2 * m - size - 2 * gap - evalW - evalGap) / 2));
    const groupW = 2 * colW + 2 * gap + evalW + evalGap + size;
    const left = safe.l + Math.round((aw - groupW) / 2);
    const boardX = left + colW + gap + evalW + evalGap;
    const boardY = safe.t + Math.round((ah - size) / 2);
    return {
      ...base(boardX, boardY, size),
      kind: 'flank',
      gap,
      panelX: boardX + size + gap,
      panelW: colW,
      evalX: left + colW + gap,
      evalW,
      colX: left,
      colW,
    };
  }

  // Portrait: Black's strip, eval bar, board, White's strip, then the dock (moves and tension).
  // Phones add a bottom toolbar; tablets put the actions inside the dock.
  const compact = aw < 600;
  const gutter = compact ? 4 : Math.max(16, Math.round(aw * 0.03));
  const gap = compact ? 6 : 10;
  const cardH = compact ? clamp(Math.round(aw * 0.15), 52, 62) : clamp(Math.round(ah * 0.062), 64, 84);
  const evalH = showEval ? (compact ? 12 : 14) : 0;
  const evalGap = showEval ? 4 : 0;
  const barH = compact ? 58 : 0;
  const top = compact ? 6 : gutter;
  const below = compact ? gap + barH : gutter;
  // Everything except the board and the dock (the dock's leading gap included).
  const fixed = top + cardH + gap + evalH + evalGap + gap + cardH + gap + below;
  const dockMin = compact ? RAIL_H : 150;
  const widthLimit = floor8(aw - 2 * gutter);
  let size = Math.max(200, Math.min(widthLimit, floor8(ah - fixed - dockMin)));
  let dockH = ah - fixed - size;
  if (compact && size < widthLimit) {
    // Very short phone: the board gets the rail's room; the moves stay reachable in the sheet.
    const noDock = Math.max(200, Math.min(widthLimit, floor8(ah - fixed + gap)));
    if (noDock > size) {
      size = noDock;
      dockH = 0;
    }
  }
  let extra = 0;
  if (dockH <= 0) {
    dockH = 0;
    extra = Math.max(0, ah - (fixed - gap) - size);
  } else if (compact && dockH < 96) {
    extra = dockH - RAIL_H;
    dockH = RAIL_H;
  } else {
    // Phones: tension row plus about five rows of moves; tablets: room for the action grid.
    const dockMax = compact ? 176 : 320;
    if (dockH > dockMax) {
      extra = dockH - dockMax;
      dockH = dockMax;
    }
  }
  // Phones center the strips, board and dock between the top and the toolbar; tablets put the
  // spare height above Black's strip so the action grid stays at the bottom edge.
  const y0 = safe.t + top + (compact ? Math.round(extra / 2) : extra);
  const evalY = y0 + cardH + gap;
  const boardY = evalY + evalH + evalGap;
  const boardX = safe.l + Math.round((aw - size) / 2);
  const dockY = boardY + size + gap + cardH + gap;
  return {
    ...base(boardX, boardY, size),
    kind: 'stack',
    compact,
    gap,
    cardH,
    barH,
    panelX: boardX,
    panelW: size,
    panelY: dockY,
    panelH: dockH,
    evalX: boardX,
    evalW: showEval ? size : 0,
    evalY,
    evalH,
    dockY,
    dockH,
  };
}

/** The parts of the camera a move animates. */
export interface CamPose {
  cx: number;
  cy: number;
  zoom: number;
  rot: number;
}

/**
 * Trauma-based camera. World coordinates equal screen coordinates at rest.
 */
export class Camera {
  cx = 0;
  cy = 0;
  zoom = 1;
  /** Short zoom pulse on top of `zoom` (beat bumps), so it never fights a camera move. */
  pulse = 1;
  rot = 0;
  /** Extra offset in screen px (for whip pans). */
  offX = 0;
  offY = 0;
  trauma = 0;
  traumaDecay = 1.6;
  maxShake = 26;
  maxShakeRot = 0.035;
  shakeEnabled = true;
  shakeScale = 1;
  kickX = 0;
  kickY = 0;
  /**
   * How much the camera lives (0..1): a slow, handheld float on top of every
   * move, so the picture never stands dead still while a scene holds. It comes
   * and goes smoothly after this value.
   */
  life = 0;
  private lifeNow = 0;
  private lifeT = Math.random() * 100;
  /** Speed of the pose over the last frame (per ms), and the pose it is measured from. */
  private vel: CamPose = { cx: 0, cy: 0, zoom: 0, rot: 0 };
  private last: CamPose | null = null;
  private kvx = 0;
  private kvy = 0;
  private t = 0;
  private seeds = [Math.random() * 100, Math.random() * 100, Math.random() * 100];

  rest(layout: Layout): { cx: number; cy: number } {
    return { cx: layout.w / 2, cy: layout.h / 2 };
  }

  addTrauma(x: number): void {
    if (!this.shakeEnabled) return;
    this.trauma = Math.min(1, this.trauma + x);
  }

  kick(dx: number, dy: number): void {
    if (!this.shakeEnabled) return;
    this.kvx += dx * this.shakeScale;
    this.kvy += dy * this.shakeScale;
  }

  /** The pose's speed (per ms), for a move that takes over from another one. */
  velocity(): CamPose {
    return { ...this.vel };
  }

  /** The pose was set by a cut, not by a move: it has no speed. */
  cut(): void {
    this.last = null;
    this.vel = { cx: 0, cy: 0, zoom: 0, rot: 0 };
  }

  /** How far the camera is from rest: 0 at rest, about 1 for a full punch-in. */
  offRest(layout: Layout): number {
    const r = this.rest(layout);
    const far = Math.max(
      Math.abs(this.zoom - 1) / 0.35,
      Math.hypot(this.cx - r.cx, this.cy - r.cy) / (layout.boardSize * 0.3),
      Math.abs(this.rot) / 0.08,
      Math.hypot(this.offX, this.offY) / (layout.boardSize * 0.3),
    );
    return far < 0.004 ? 0 : Math.min(1, far);
  }

  private measure(dtMs: number): void {
    const l = this.last;
    if (l && dtMs > 0) {
      this.vel.cx = (this.cx - l.cx) / dtMs;
      this.vel.cy = (this.cy - l.cy) / dtMs;
      this.vel.zoom = (this.zoom - l.zoom) / dtMs;
      this.vel.rot = (this.rot - l.rot) / dtMs;
    }
    if (l) {
      l.cx = this.cx;
      l.cy = this.cy;
      l.zoom = this.zoom;
      l.rot = this.rot;
    } else this.last = { cx: this.cx, cy: this.cy, zoom: this.zoom, rot: this.rot };
  }

  private noise(seed: number, t: number): number {
    return (
      Math.sin(t * 1.7 + seed) * 0.5 +
      Math.sin(t * 3.1 + seed * 1.3) * 0.3 +
      Math.sin(t * 7.3 + seed * 2.1) * 0.2
    );
  }

  apply(world: Container, layout: Layout, dtMs: number): void {
    const dt = dtMs / 1000;
    this.measure(dtMs);
    // In over about half a second, out a little faster (the board must be still again for the next move).
    const step = dtMs / (this.life > this.lifeNow ? 500 : 320);
    this.lifeNow += Math.max(-step, Math.min(step, this.life - this.lifeNow));
    const lk = this.lifeNow * this.lifeNow * (3 - 2 * this.lifeNow);
    this.lifeT += dt;
    const lt = this.lifeT;
    // Zoomed in at all times, by more than it sways: no edge of the frame can show.
    const lz = 1 + lk * (0.011 + 0.007 * Math.sin(lt * 1.15));
    const lx = lk * layout.w * 0.0045 * Math.sin(lt * 0.83 + 1.3);
    const ly = lk * layout.w * 0.0045 * Math.sin(lt * 1.07 + 4.1);
    const lr = lk * 0.0024 * Math.sin(lt * 0.71 + 2.2);
    this.t += dt * 28;
    this.trauma = Math.max(0, this.trauma - this.traumaDecay * dt);
    // Critically damped spring for kicks.
    const k = 260;
    const d = 2 * Math.sqrt(k) * 0.55;
    this.kvx += (-k * this.kickX - d * this.kvx) * dt;
    this.kvy += (-k * this.kickY - d * this.kvy) * dt;
    this.kickX += this.kvx * dt;
    this.kickY += this.kvy * dt;

    const s = this.trauma * this.trauma * this.shakeScale;
    const sx = s * this.maxShake * this.noise(this.seeds[0], this.t);
    const sy = s * this.maxShake * this.noise(this.seeds[1], this.t);
    const sr = s * this.maxShakeRot * this.noise(this.seeds[2], this.t);

    world.pivot.set(this.cx, this.cy);
    world.position.set(layout.w / 2 + sx + this.kickX + this.offX + lx, layout.h / 2 + sy + this.kickY + this.offY + ly);
    world.scale.set(this.zoom * this.pulse * lz);
    world.rotation = this.rot + sr + lr;
  }

  snapToRest(layout: Layout): void {
    const r = this.rest(layout);
    this.cx = r.cx;
    this.cy = r.cy;
    this.zoom = 1;
    this.pulse = 1;
    this.rot = 0;
    this.offX = 0;
    this.offY = 0;
    this.cut();
  }
}

export type QualityLevel = 0 | 1 | 2; // low, medium, high

export class Stage {
  app = new Application();
  /** Gets the post-processing filters. */
  scene = new Container();
  bg = new Container();
  world = new Container();
  /** The board with everything that lies or stands on it (what goes dark when a piece takes off). */
  ground = new Container();
  boardLayer = new Container();
  hlLayer = new Container();
  underFx = new Container();
  pieceLayer = new Container();
  /** Arrows and circles the player draws (right mouse button), above the pieces. */
  drawLayer = new Container();
  overFx = new Container();
  /** Screen-space effects (unaffected by camera), still inside `scene`. */
  screenFx = new Container();
  /** Above post-processing (e.g. letterbox bars must stay crisp black). */
  top = new Container();
  camera = new Camera();
  /**
   * Layout in the drawing frame (what everything in Pixi uses). Equal to
   * `physLayout` unless the canvas is turned 180° for face-to-face play, in
   * which case the board rectangle is mirrored so that it stays put on the
   * physical screen.
   */
  layout!: Layout;
  /** Layout on the physical screen (the DOM HUD is placed with this one). */
  physLayout!: Layout;
  /** Black at the bottom of the drawing frame. */
  flipped = false;
  /** The canvas is turned 180° (face-to-face play, Black to move). */
  rotated = false;
  quality: QualityLevel = 2;
  showEval = true;
  layoutMode: LayoutMode = 'game';

  private backdrop!: Sprite;
  private ambientGlow!: Sprite;
  private beams: Sprite[] = [];
  grain!: TilingSprite;
  private resizeCbs = new Set<(l: Layout) => void>();
  private tickCbs = new Set<(dtMs: number) => void>();
  /** Work waiting for the start of the next frame (see inFrame). */
  private frameQueue: (() => void)[] = [];
  /** The turn the canvas element has on the page; follows `rotated` when a frame is drawn. */
  private shownRotated = false;
  /** Picture of the view before a dissolve, fading out on top of the new one. */
  private ghost: { sprite: Sprite; tex: RenderTexture; left: number; dur: number } | null = null;
  private filterList: Filter[] = [];
  private lastW = 0;
  private lastH = 0;

  async init(el: HTMLElement, opts: { resolution: number; quality: QualityLevel }): Promise<void> {
    this.quality = opts.quality;
    await this.app.init({
      background: '#0a0908',
      antialias: true,
      resolution: opts.resolution,
      autoDensity: true,
      preference: 'webgl',
      powerPreference: 'high-performance',
      resizeTo: window,
      hello: false,
    });
    el.appendChild(this.app.canvas);
    this.app.canvas.style.touchAction = 'none';

    this.app.stage.addChild(this.scene, this.top);
    this.scene.addChild(this.bg, this.world, this.screenFx);
    this.ground.addChild(this.boardLayer, this.hlLayer, this.underFx, this.pieceLayer);
    this.world.addChild(this.ground, this.drawLayer, this.overFx);
    this.pieceLayer.sortableChildren = true;

    this.backdrop = new Sprite(backdropTexture());
    this.ambientGlow = new Sprite(radialTexture(256, 0, 2.2));
    this.ambientGlow.anchor.set(0.5);
    this.ambientGlow.tint = 0xc98f4f;
    this.ambientGlow.alpha = 0.16;
    this.ambientGlow.blendMode = 'add';
    this.bg.addChild(this.backdrop, this.ambientGlow);
    for (let i = 0; i < 3; i++) {
      const b = new Sprite(beamTexture());
      b.anchor.set(0.5, 0);
      b.blendMode = 'add';
      b.tint = 0xffe2b8;
      b.alpha = 0.035 + i * 0.01;
      this.beams.push(b);
      this.bg.addChild(b);
    }

    this.grain = new TilingSprite({ texture: noiseTexture(256), width: 100, height: 100 });
    this.grain.alpha = 0.045;
    this.grain.blendMode = 'add';
    this.screenFx.addChild(this.grain);

    this.relayout(true);
    this.app.ticker.add((ticker) => {
      const dt = Math.min(ticker.deltaMS, 50);
      if (window.innerWidth !== this.lastW || window.innerHeight !== this.lastH) this.relayout();
      if (this.frameQueue.length) for (const fn of this.frameQueue.splice(0)) fn();
      // One failing callback must never stop the frame loop.
      for (const cb of this.tickCbs) {
        try {
          cb(dt);
        } catch (err) {
          this.reportError('tick', err);
        }
      }
      try {
        this.camera.apply(this.world, this.layout, dt);
        this.animateAmbient(dt);
        this.fadeGhost(dt);
      } catch (err) {
        this.reportError('camera', err);
      }
    });
    // Replace Pixi's render listener with a guarded one: an exception thrown
    // while rendering would otherwise stop the ticker for good.
    const app = this.app;
    app.ticker.remove(app.render, app);
    app.ticker.add(() => {
      // The element turns in the frame that draws the turned picture. Turned any
      // earlier, the browser shows the old picture upside down for a frame.
      if (this.shownRotated !== this.rotated) {
        this.shownRotated = this.rotated;
        app.canvas.style.transform = this.rotated ? 'rotate(180deg)' : '';
      }
      try {
        app.render();
      } catch (err) {
        this.reportError('render', err);
      }
    }, null, UPDATE_PRIORITY.LOW);
  }

  /**
   * Swaps the backdrop and the tint of the ambient glow and the light beams
   * (the seasonal theme); called with no argument it restores the default.
   */
  setAmbience(a?: { backdrop: Texture; tint?: number; glow: number; glowAlpha?: number; beams: number }): void {
    this.backdrop.texture = a?.backdrop ?? backdropTexture();
    this.backdrop.tint = a?.tint ?? 0xffffff;
    this.backdrop.width = this.lastW || window.innerWidth;
    this.backdrop.height = this.lastH || window.innerHeight;
    this.ambientGlow.tint = a?.glow ?? 0xc98f4f;
    this.ambientBase = a?.glowAlpha ?? 0.14;
    for (const b of this.beams) b.tint = a?.beams ?? 0xffe2b8;
  }

  private ambientBase = 0.14;
  private ambT = 0;
  private animateAmbient(dt: number): void {
    this.ambT += dt / 1000;
    const L = this.layout;
    this.ambientGlow.alpha = this.ambientBase + Math.sin(this.ambT * 0.6) * 0.03;
    this.beams.forEach((b, i) => {
      b.rotation = Math.sin(this.ambT * 0.13 + i * 2.1) * 0.35 + (i - 1) * 0.28;
      b.x = L.w * (0.3 + i * 0.2) + Math.sin(this.ambT * 0.07 + i) * L.w * 0.05;
    });
    this.grain.tilePosition.set(Math.random() * 256, Math.random() * 256);
  }

  relayout(force = false): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!force && w === this.lastW && h === this.lastH) return;
    if (w !== this.lastW || h !== this.lastH) this.dropGhost();
    this.lastW = w;
    this.lastH = h;
    this.physLayout = computeLayout(w, h, this.showEval, this.layoutMode);
    const P = this.physLayout;
    this.layout = this.rotated
      ? { ...P, boardX: P.w - P.boardX - P.boardSize, boardY: P.h - P.boardY - P.boardSize }
      : P;
    const L = this.layout;
    this.backdrop.width = w;
    this.backdrop.height = h;
    this.ambientGlow.position.set(L.boardX + L.boardSize / 2, L.boardY + L.boardSize / 2);
    this.ambientGlow.width = this.ambientGlow.height = L.boardSize * 2.6;
    this.beams.forEach((b) => {
      b.y = -h * 0.1;
      b.width = L.boardSize * 0.9;
      b.height = h * 1.4;
    });
    this.grain.width = w;
    this.grain.height = h;
    this.camera.snapToRest(L);
    for (const cb of this.resizeCbs) cb(L);
  }

  /**
   * Sets the board orientation and whether the canvas is turned 180°.
   * Flipped + turned shows the board in the same physical place, with every
   * piece, caption and cinematic upright for the player sitting across.
   * While the player watches, change it inside dissolve().
   */
  setView(flipped: boolean, rotated: boolean): void {
    if (this.flipped === flipped && this.rotated === rotated) return;
    this.flipped = flipped;
    this.rotated = rotated;
    this.relayout(true);
  }

  /**
   * Runs `fn` at the start of the next frame, so that everything it changes, on
   * the page and on the canvas, shows in one and the same picture. (Code that
   * waits for an animation goes on after that frame was drawn: what it changes
   * on the page shows at once, what it changes on the canvas one frame later.)
   */
  inFrame(fn: () => void): Promise<void> {
    return new Promise((resolve) => {
      this.frameQueue.push(() => {
        try {
          fn();
        } catch (err) {
          this.reportError('frame', err);
        }
        resolve();
      });
    });
  }

  /**
   * Changes the view (`change` runs at the start of a frame) and lets the old
   * picture melt into the new one. A picture of the old view stays on top, where
   * it was on the physical screen, and fades: what is the same in both (the
   * pieces) stays still, what is not (coordinates, light, backdrop) crossfades.
   */
  dissolve(change: () => void, dur = 260): Promise<void> {
    return this.inFrame(() => {
      const was = this.rotated;
      this.takeGhost(dur);
      change();
      const g = this.ghost;
      if (g && was !== this.rotated) {
        g.sprite.rotation = Math.PI;
        g.sprite.position.set(this.layout.w, this.layout.h);
      }
    });
  }

  private takeGhost(dur: number): void {
    const L = this.layout;
    const r = this.app.renderer;
    if (this.ghost && (this.ghost.tex.width !== L.w || this.ghost.tex.height !== L.h || this.ghost.tex.source.resolution !== r.resolution)) this.dropGhost();
    if (!this.ghost) {
      const tex = RenderTexture.create({ width: L.w, height: L.h, resolution: r.resolution });
      this.ghost = { sprite: new Sprite(tex), tex, left: 0, dur };
      this.app.stage.addChild(this.ghost.sprite);
    }
    const g = this.ghost;
    // Not in its own picture.
    g.sprite.visible = false;
    r.render({ container: this.app.stage, target: g.tex, clear: true, clearColor: r.background.color });
    g.sprite.visible = true;
    g.sprite.alpha = 1;
    g.sprite.rotation = 0;
    g.sprite.position.set(0, 0);
    g.left = g.dur = dur;
  }

  private fadeGhost(dt: number): void {
    const g = this.ghost;
    if (!g || !g.sprite.visible) return;
    const k = Math.max(0, g.left / g.dur);
    g.sprite.alpha = k * k * (3 - 2 * k);
    if (k <= 0) g.sprite.visible = false;
    // The next scene is moving the camera already: the old picture, which stands still, has to go.
    g.left -= this.camera.offRest(this.layout) > 0 ? dt * 3 : dt;
  }

  /** Frees the dissolve's picture (it is as large as the screen). */
  dropGhost(): void {
    if (!this.ghost) return;
    this.ghost.sprite.destroy();
    this.ghost.tex.destroy(true);
    this.ghost = null;
  }

  /** Client (CSS px) point -> canvas point, undoing the 180° turn. */
  fromClient(x: number, y: number): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    let px = x - r.left;
    let py = y - r.top;
    if (this.rotated) {
      px = r.width - px;
      py = r.height - py;
    }
    return { x: px, y: py };
  }

  /** Canvas point -> client (CSS px) point on the physical screen. */
  toClient(x: number, y: number): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    return this.rotated ? { x: r.left + r.width - x, y: r.top + r.height - y } : { x: r.left + x, y: r.top + y };
  }

  onResize(cb: (l: Layout) => void): () => void {
    this.resizeCbs.add(cb);
    return () => this.resizeCbs.delete(cb);
  }

  onTick(cb: (dtMs: number) => void): () => void {
    this.tickCbs.add(cb);
    return () => this.tickCbs.delete(cb);
  }

  /** Square -> world/screen-at-rest center point. */
  squareCenter(sq: string): { x: number; y: number } {
    const L = this.layout;
    let f = sq.charCodeAt(0) - 97;
    let r = sq.charCodeAt(1) - 49;
    if (this.flipped) {
      f = 7 - f;
      r = 7 - r;
    }
    return { x: L.boardX + (f + 0.5) * L.sq, y: L.boardY + (7 - r + 0.5) * L.sq };
  }

  /** World point -> square (or null if outside the board). */
  squareAt(x: number, y: number): string | null {
    const L = this.layout;
    let f = Math.floor((x - L.boardX) / L.sq);
    let r = 7 - Math.floor((y - L.boardY) / L.sq);
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    if (this.flipped) {
      f = 7 - f;
      r = 7 - r;
    }
    return String.fromCharCode(97 + f) + String(r + 1);
  }

  boardCenter(): { x: number; y: number } {
    const L = this.layout;
    return { x: L.boardX + L.boardSize / 2, y: L.boardY + L.boardSize / 2 };
  }

  /** Screen point -> world point (inverse camera). */
  screenToWorld(x: number, y: number): { x: number; y: number } {
    const p = this.world.toLocal({ x, y });
    return { x: p.x, y: p.y };
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    const p = this.world.toGlobal({ x, y });
    return { x: p.x, y: p.y };
  }

  private errorCount = 0;
  private reportError(where: string, err: unknown): void {
    if (this.errorCount++ < 20) console.error(`[stage] ${where} failed`, err);
  }

  setFilters(list: Filter[]): void {
    this.filterList = list;
    this.scene.filters = list.length ? list : null;
  }

  get filters(): Filter[] {
    return this.filterList;
  }
}
