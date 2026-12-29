/**
 * Where the game meets the 3D stage: turns the pieces of the current set into
 * solids and shows scenes as pictures in the Pixi tree.
 */
import { RenderTexture, Sprite, type Container, type Renderer, type Texture } from 'pixi.js';
import type { Color, PieceType } from '../../analysis/types.ts';
import type { BoardView } from '../../render/board.ts';
import type { Stage } from '../../render/stage.ts';
import type { Vec3 } from './math.ts';
import { Leaf, Pane, type Body, type Model } from './model.ts';
import { Painter, type Detail } from './painter.ts';
import { drawProp, PROPS, type PropName } from './props.ts';
import { Debris, onScreen, Scene, type View } from './scene.ts';

const TYPES: readonly PieceType[] = ['n', 'q', 'k', 'r', 'b', 'p'];

export class Studio {
  readonly painter: Painter | null;

  private stage: Stage;
  private board: BoardView;
  private props = new Map<PropName, HTMLCanvasElement>();
  /** Into how many fragments a captured piece of this kind breaks. */
  crumbs: (type: PieceType) => number = () => 18;

  constructor(stage: Stage, board: BoardView) {
    this.stage = stage;
    this.board = board;
    this.painter = Painter.create(stage.app.renderer as unknown as Renderer);
  }

  /** The 3D stage can be used right now. */
  get ready(): boolean {
    return !!this.painter && !this.painter.broken && this.painter.gpu.usable;
  }

  solid(color: Color, type: PieceType): Model | null {
    if (!this.ready) return null;
    const d = this.board.drawing(color, type);
    return d ? this.painter!.model(d.art) : null;
  }

  /** A solid that is no chess piece (see props.ts). */
  prop(name: PropName): Model | null {
    if (!this.ready) return null;
    let c = this.props.get(name);
    if (!c) this.props.set(name, (c = drawProp(name)));
    return this.painter!.model(c);
  }

  /** One small step of getting ready, for quiet moments. False: nothing left to do. */
  warm(): boolean {
    const p = this.painter;
    if (!p || p.broken || !p.gpu.usable) return false;
    if (p.warm()) return true;
    if (p.broken) return false;
    for (const color of ['w', 'b'] as const) {
      for (const type of TYPES) {
        const d = this.board.drawing(color, type);
        // A sharper drawing is on its way: wait for it.
        if (!d || !d.final) return false;
        const n = this.crumbs(type);
        if (p.has(d.art) && p.model(d.art).has(n)) continue;
        // Ready to break as well: a capture must not wait for it.
        p.model(d.art).shattered(n);
        return true;
      }
    }
    for (const name of PROPS) {
      const c = this.props.get(name);
      if (c && p.has(c)) continue;
      this.prop(name);
      return true;
    }
    p.keep(new Set([...this.board.drawings(), ...this.props.values()]));
    return false;
  }

  /** A picture that shows a scene, as large as the screen (null until everything is compiled: a scene must not stop). */
  open(detail: () => Detail): Shot | null {
    if (!this.painter?.prepared) return null;
    const L = this.stage.layout;
    return new Shot(this.painter!, L.w, L.h, this.stage.app.renderer.resolution, detail);
  }
}

/** A scene on the screen. */
export class Shot {
  scene = new Scene();
  readonly sprite: Sprite;
  /** Share of the asked-for sparks that is really made. */
  density = 1;
  private panes: (Pane | Leaf)[] = [];
  /** What the camera saw in the last frame. */
  view: View | null = null;
  private tex: RenderTexture;
  private px: number;
  private py: number;
  /** Called every frame before it is drawn, with the seconds of fx time that passed. */
  onFrame: ((dt: number) => void) | null = null;
  /** The picture cannot be drawn on this device: from now on the flat scenes play. */
  onBroken: (() => void) | null = null;

  private painter: Painter;
  private w: number;
  private h: number;
  private detail: () => Detail;

  constructor(painter: Painter, w: number, h: number, resolution: number, detail: () => Detail) {
    this.painter = painter;
    this.w = w;
    this.h = h;
    this.detail = detail;
    // More pixels than this only cost time: the picture is soft by nature.
    const k = Math.min(resolution, 2400 / Math.max(w, h), Math.sqrt(3.6e6 / (w * h)));
    this.px = Math.max(16, Math.round(w * k));
    this.py = Math.max(16, Math.round(h * k));
    this.tex = RenderTexture.create({ width: this.px, height: this.py });
    this.sprite = new Sprite(this.tex);
    this.sprite.setSize(w, h);
  }

  /** A hard cut: from here on another, empty scene. */
  cut(): Scene {
    const old = this.scene;
    this.onFrame = null;
    this.scene = new Scene();
    this.scene.motes.density = this.density;
    old.free();
    return this.scene;
  }

  /** A pane with a picture on it (`w` by `h` of any unit). */
  pane(picture: Texture | HTMLCanvasElement, w: number, h: number): Pane {
    const gpu = this.painter.gpu;
    // Called from inside a timeline: Pixi's own idea of what is bound must stay true.
    const p = picture instanceof HTMLCanvasElement ? this.painter.apart(() => new Pane(gpu, picture, w, h)) : this.painter.apart(() => new Pane(gpu, gpu.textureOf(picture), w, h));
    this.panes.push(p);
    return p;
  }

  /** A petal with this picture on it. */
  leaf(art: HTMLCanvasElement): Leaf {
    const l = this.painter.apart(() => new Leaf(this.painter.gpu, art));
    this.panes.push(l);
    return l;
  }

  debris(model: Body, count: number, hit?: { x: number; y: number }): Debris {
    return new Debris(this.painter.gpu, model.shattered(count, hit));
  }

  /** Breaks a pane so that every one of these points gets a piece of its own. */
  split(pane: Pane, seeds: readonly (readonly [number, number])[]): Debris {
    return new Debris(this.painter.gpu, pane.split(seeds));
  }

  get portrait(): boolean {
    return this.h > this.w * 1.05;
  }

  get aspect(): number {
    return this.w / this.h;
  }

  /** Lets `dt` milliseconds pass and draws. */
  frame(dt: number): void {
    if (this.sprite.destroyed) return;
    this.scene.update(dt / 1000);
    this.onFrame?.(dt / 1000);
    if (!this.sprite.visible || this.sprite.alpha <= 0.001) return;
    try {
      this.view = this.painter.draw(this.scene, this.tex, this.px, this.py, this.detail()) ?? this.view;
    } catch (err) {
      console.error('[solid3d] the scene cannot be drawn', err);
      this.painter.broken = true;
      this.sprite.visible = false;
      this.onBroken?.();
    }
  }

  /** Where a point of the scene is on the screen (in the game's own pixels). */
  at(p: Vec3): { x: number; y: number; front: boolean } {
    const v = this.scene.camera.solve(this.w / this.h, this.scene.time);
    const q = onScreen(v, p);
    return { x: q.x * this.w, y: q.y * this.h, front: q.front };
  }

  show(parent: Container): this {
    parent.addChild(this.sprite);
    return this;
  }

  close(): void {
    this.onFrame = null;
    this.scene.free();
    for (const p of this.panes) p.free();
    if (!this.sprite.destroyed) this.sprite.destroy();
    this.tex.destroy(true);
  }
}
