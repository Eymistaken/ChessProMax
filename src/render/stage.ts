import { Application, Container, Sprite, TilingSprite, UPDATE_PRIORITY, type Filter } from 'pixi.js';
import { backdropTexture, noiseTexture, radialTexture, beamTexture } from './textures.ts';

export interface Layout {
  w: number;
  h: number;
  portrait: boolean;
  boardX: number;
  boardY: number;
  boardSize: number;
  sq: number;
  /** Side panel rect (landscape) or top/bottom card rects (portrait). */
  panelX: number;
  panelW: number;
  evalX: number;
  evalW: number;
}

export type LayoutMode = 'game' | 'menu' | 'cinema';

export function computeLayout(w: number, h: number, showEval: boolean, mode: LayoutMode = 'game'): Layout {
  const portrait = w / h < 1.12;
  if (mode === 'cinema') {
    const m = Math.max(14, Math.round(Math.min(w, h) * 0.04));
    let size = Math.min(h - 2 * m, w - 2 * m);
    size = Math.max(200, Math.floor(size / 8) * 8);
    const boardX = Math.round((w - size) / 2);
    const boardY = Math.round((h - size) / 2);
    return { w, h, portrait, boardX, boardY, boardSize: size, sq: size / 8, panelX: boardX + size, panelW: 0, evalX: boardX, evalW: 0 };
  }
  if (mode === 'menu' && !portrait && w > 900) {
    // Title screen: board on the right, menu on the left.
    const m = Math.max(14, Math.round(h * 0.05));
    let size = Math.min(h - 2 * m, w * 0.5);
    size = Math.max(240, Math.floor(size / 8) * 8);
    const boardX = Math.round(w - size - Math.max(m, w * 0.06));
    const boardY = Math.round((h - size) / 2);
    return { w, h, portrait, boardX, boardY, boardSize: size, sq: size / 8, panelX: boardX + size, panelW: 0, evalX: boardX, evalW: 0 };
  }
  if (!portrait) {
    const m = Math.max(14, Math.round(h * 0.03));
    const gap = Math.max(12, Math.round(h * 0.018));
    const panelW = Math.round(Math.min(440, Math.max(270, w * 0.23)));
    const evalW = showEval ? Math.round(Math.min(26, Math.max(14, h * 0.022))) : 0;
    const evalGap = showEval ? gap : 0;
    let size = Math.min(h - 2 * m, w - panelW - evalW - evalGap - gap - 2 * m);
    size = Math.max(240, Math.floor(size / 8) * 8);
    const groupW = evalW + evalGap + size + gap + panelW;
    const left = Math.max(m, Math.round((w - groupW) / 2));
    const boardX = left + evalW + evalGap;
    const boardY = Math.round((h - size) / 2);
    return {
      w,
      h,
      portrait,
      boardX,
      boardY,
      boardSize: size,
      sq: size / 8,
      panelX: boardX + size + gap,
      panelW,
      evalX: left,
      evalW,
    };
  }
  const m = Math.max(10, Math.round(w * 0.03));
  const cardH = Math.max(64, Math.round(h * 0.085));
  const evalW = showEval ? Math.round(Math.max(10, w * 0.02)) : 0;
  let size = Math.min(w - 2 * m - (evalW ? evalW + 8 : 0), h - 2 * cardH - 4 * m);
  size = Math.max(200, Math.floor(size / 8) * 8);
  const boardX = Math.round((w - size + (evalW ? evalW + 8 : 0)) / 2);
  const boardY = Math.round((h - size) / 2);
  return {
    w,
    h,
    portrait,
    boardX,
    boardY,
    boardSize: size,
    sq: size / 8,
    panelX: boardX,
    panelW: size,
    evalX: boardX - evalW - 8,
    evalW,
  };
}

/**
 * Trauma-based camera. World coordinates equal screen coordinates at rest.
 */
export class Camera {
  cx = 0;
  cy = 0;
  zoom = 1;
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

  private noise(seed: number, t: number): number {
    return (
      Math.sin(t * 1.7 + seed) * 0.5 +
      Math.sin(t * 3.1 + seed * 1.3) * 0.3 +
      Math.sin(t * 7.3 + seed * 2.1) * 0.2
    );
  }

  apply(world: Container, layout: Layout, dtMs: number): void {
    const dt = dtMs / 1000;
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
    world.position.set(layout.w / 2 + sx + this.kickX + this.offX, layout.h / 2 + sy + this.kickY + this.offY);
    world.scale.set(this.zoom);
    world.rotation = this.rot + sr;
  }

  snapToRest(layout: Layout): void {
    const r = this.rest(layout);
    this.cx = r.cx;
    this.cy = r.cy;
    this.zoom = 1;
    this.rot = 0;
    this.offX = 0;
    this.offY = 0;
  }

  isAtRest(layout: Layout): boolean {
    const r = this.rest(layout);
    return (
      Math.abs(this.cx - r.cx) < 0.5 &&
      Math.abs(this.cy - r.cy) < 0.5 &&
      Math.abs(this.zoom - 1) < 0.002 &&
      Math.abs(this.rot) < 0.001 &&
      this.trauma < 0.01
    );
  }
}

export type QualityLevel = 0 | 1 | 2; // low, medium, high

export class Stage {
  app = new Application();
  /** Gets the post-processing filters. */
  scene = new Container();
  bg = new Container();
  world = new Container();
  boardLayer = new Container();
  hlLayer = new Container();
  underFx = new Container();
  pieceLayer = new Container();
  overFx = new Container();
  /** Screen-space effects (unaffected by camera), still inside `scene`. */
  screenFx = new Container();
  /** Above post-processing (e.g. letterbox bars must stay crisp black). */
  top = new Container();
  camera = new Camera();
  layout!: Layout;
  quality: QualityLevel = 2;
  showEval = true;
  layoutMode: LayoutMode = 'game';

  private backdrop!: Sprite;
  private ambientGlow!: Sprite;
  private beams: Sprite[] = [];
  grain!: TilingSprite;
  private resizeCbs = new Set<(l: Layout) => void>();
  private tickCbs = new Set<(dtMs: number) => void>();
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
    this.world.addChild(this.boardLayer, this.hlLayer, this.underFx, this.pieceLayer, this.overFx);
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
      } catch (err) {
        this.reportError('camera', err);
      }
    });
    // Replace Pixi's render listener with a guarded one: an exception thrown
    // while rendering would otherwise stop the ticker for good.
    const app = this.app;
    app.ticker.remove(app.render, app);
    app.ticker.add(() => {
      try {
        app.render();
      } catch (err) {
        this.reportError('render', err);
      }
    }, null, UPDATE_PRIORITY.LOW);
  }

  private ambT = 0;
  private animateAmbient(dt: number): void {
    this.ambT += dt / 1000;
    const L = this.layout;
    this.ambientGlow.alpha = 0.14 + Math.sin(this.ambT * 0.6) * 0.03;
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
    this.lastW = w;
    this.lastH = h;
    this.layout = computeLayout(w, h, this.showEval, this.layoutMode);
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
    const f = sq.charCodeAt(0) - 97;
    const r = sq.charCodeAt(1) - 49;
    return { x: L.boardX + (f + 0.5) * L.sq, y: L.boardY + (7 - r + 0.5) * L.sq };
  }

  /** World point -> square (or null if outside the board). */
  squareAt(x: number, y: number): string | null {
    const L = this.layout;
    const f = Math.floor((x - L.boardX) / L.sq);
    const r = 7 - Math.floor((y - L.boardY) / L.sq);
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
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
