import { AlphaFilter, Container, Graphics } from 'pixi.js';
import type { Stage } from './stage.ts';
import { isTouchGhost } from './touchGhost.ts';

/** Lichess colors: plain right drag, Shift/Ctrl, Alt, Shift+Alt. */
export type Brush = 'green' | 'red' | 'blue' | 'yellow';

const BRUSHES: Brush[] = ['green', 'red', 'blue', 'yellow'];
const COLOR: Record<Brush, number> = { green: 0x15781b, red: 0x882020, blue: 0x003088, yellow: 0xe68f00 };

/** A circle when orig === dest, an arrow otherwise. */
export interface Shape {
  orig: string;
  dest: string;
  brush: Brush;
}

export interface ShapesDelegate {
  /** Whether the player may draw right now (a game on screen, no dialog open). */
  enabled(): boolean;
  /**
   * A right-button press on the board. The app drops the selection and any
   * premove; returning false (it cancelled a drag instead) draws nothing.
   */
  onStart(): boolean;
}

/** An arrow (or circle) the app draws itself, e.g. the engine's best moves in the analysis. */
export interface AutoShape {
  orig: string;
  dest: string;
  color: number;
  /** 0..1, default 1. */
  alpha?: number;
  /** A slimmer arrow (second choices). */
  thin?: boolean;
}

type Pt = { x: number; y: number };

function brushFor(e: MouseEvent): Brush {
  const modA = e.shiftKey || e.ctrlKey;
  const modB = e.altKey || e.metaKey || e.getModifierState?.('AltGraph');
  return BRUSHES[(modA ? 1 : 0) + (modB ? 2 : 0)];
}

/**
 * Arrows and circles drawn with the right mouse button, the way lichess and
 * chess.com do it: press and release on a square for a circle, drag to another
 * square for an arrow (knight jumps bend like on chess.com). Drawing the same
 * shape again removes it, the same squares with another color replace it, and
 * a left click on the board clears everything (the app calls clear()).
 */
export class BoardShapes {
  shapes: Shape[] = [];
  /** Arrows from the app (engine lines), drawn under the player's own. */
  private auto: AutoShape[] = [];
  private cur: { orig: string; dest: string | null; brush: Brush } | null = null;
  private layer = new Container();
  private g = new Graphics();
  private hidden = false;
  private suppressMenuUntil = 0;

  constructor(private stage: Stage, private d: ShapesDelegate) {
    this.layer.addChild(this.g);
    // Group opacity: overlapping arrows do not get darker where they cross.
    this.layer.filters = [new AlphaFilter({ alpha: 0.62, antialias: 'inherit' })];
    this.layer.visible = false;
    stage.drawLayer.addChild(this.layer);
    const c = stage.app.canvas;
    c.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mousemove', (e) => this.move(e));
    window.addEventListener('mouseup', (e) => this.up(e));
    window.addEventListener('blur', () => this.cancel());
    // Releasing the button over the side panel must not open the webview's context menu.
    window.addEventListener(
      'contextmenu',
      (e) => {
        if (this.cur || performance.now() < this.suppressMenuUntil) e.preventDefault();
      },
      { capture: true },
    );
    stage.onResize(() => this.redraw());
  }

  /** Is a right-button drawing in progress? */
  get drawing(): boolean {
    return !!this.cur;
  }

  clear(): void {
    if (!this.shapes.length && !this.cur) return;
    this.shapes = [];
    this.cur = null;
    this.redraw();
  }

  /** Replaces the app's own arrows (the player's drawings stay). */
  setAuto(list: AutoShape[]): void {
    const same = list.length === this.auto.length && list.every((a, i) => {
      const b = this.auto[i];
      return a.orig === b.orig && a.dest === b.dest && a.color === b.color && a.alpha === b.alpha && a.thin === b.thin;
    });
    if (same) return;
    this.auto = list;
    this.redraw();
  }

  /** Drop the shape being drawn (left click, lost focus). */
  cancel(): void {
    if (!this.cur) return;
    this.cur = null;
    this.redraw();
  }

  /** Hidden while a cinematic plays over the board. */
  setHidden(on: boolean): void {
    if (this.hidden === on) return;
    this.hidden = on;
    this.redraw();
  }

  private squareAt(e: MouseEvent): string | null {
    const c = this.stage.fromClient(e.clientX, e.clientY);
    const p = this.stage.screenToWorld(c.x, c.y);
    return this.stage.squareAt(p.x, p.y);
  }

  private down(e: MouseEvent): void {
    // A long press on a touch screen can come back as a right click
    // (WebKitGTK): it would drop the piece the press picked up.
    if (isTouchGhost(e)) return;
    if (e.button === 0) {
      // A left click while the right button draws cancels the drawing (lichess).
      this.cancel();
      return;
    }
    if (e.button !== 2) return;
    if (!this.d.enabled()) return;
    const sq = this.squareAt(e);
    if (!sq) return;
    e.preventDefault();
    if (!this.d.onStart()) return;
    this.cur = { orig: sq, dest: sq, brush: brushFor(e) };
    this.redraw();
  }

  private move(e: MouseEvent): void {
    const cur = this.cur;
    if (!cur) return;
    if ((e.buttons & 2) === 0) {
      // The release happened where we could not hear it (outside the window).
      this.up(e, true);
      return;
    }
    const sq = this.squareAt(e);
    if (sq !== cur.dest) {
      cur.dest = sq;
      this.redraw();
    }
  }

  private up(e: MouseEvent, lost = false): void {
    const cur = this.cur;
    if (!cur || (!lost && e.button !== 2)) return;
    this.suppressMenuUntil = performance.now() + 600;
    this.cur = null;
    if (cur.dest && this.d.enabled()) this.toggle({ orig: cur.orig, dest: cur.dest, brush: cur.brush });
    this.redraw();
  }

  /** Same squares and color: remove. Same squares, other color: recolor. Otherwise add. */
  private toggle(s: Shape): void {
    const same = this.shapes.find((x) => x.orig === s.orig && x.dest === s.dest);
    this.shapes = this.shapes.filter((x) => !(x.orig === s.orig && x.dest === s.dest));
    if (!same || same.brush !== s.brush) this.shapes.push(s);
  }

  private redraw(): void {
    const g = this.g;
    g.clear();
    const list: (Shape & { current?: boolean })[] = [...this.shapes];
    if (this.cur?.dest) list.push({ orig: this.cur.orig, dest: this.cur.dest, brush: this.cur.brush, current: true });
    this.layer.visible = !this.hidden && list.length + this.auto.length > 0;
    if (!this.layer.visible) return;
    const sq = this.stage.layout.sq;
    // Arrows that end on the same square stop short so their heads do not overlap.
    const ends = new Map<string, number>();
    for (const s of [...this.auto, ...list]) if (s.orig !== s.dest) ends.set(s.dest, (ends.get(s.dest) ?? 0) + 1);
    for (const s of this.auto) {
      const a = this.stage.squareCenter(s.orig);
      const alpha = s.alpha ?? 1;
      if (s.orig === s.dest) {
        g.circle(a.x, a.y, sq / 2 - (sq * 4) / 64 / 2).stroke({ color: s.color, alpha, width: (sq * 4) / 64 });
        continue;
      }
      const b = this.stage.squareCenter(s.dest);
      g.poly(arrowOutline(a, b, sq, (ends.get(s.dest) ?? 0) > 1, !!s.thin)).fill({ color: s.color, alpha });
    }
    for (const s of list) {
      const color = COLOR[s.brush];
      const alpha = s.current ? 0.9 : 1;
      const a = this.stage.squareCenter(s.orig);
      if (s.orig === s.dest) {
        const w = sq * (s.current ? 3 : 4) / 64;
        g.circle(a.x, a.y, sq / 2 - (sq * 4) / 64 / 2).stroke({ color, alpha, width: w });
        continue;
      }
      const b = this.stage.squareCenter(s.dest);
      const shorten = (ends.get(s.dest) ?? 0) > 1 && !s.current;
      g.poly(arrowOutline(a, b, sq, shorten, !!s.current)).fill({ color, alpha });
    }
  }
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const unit = (a: Pt): Pt => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};
const normal = (u: Pt): Pt => ({ x: -u.y, y: u.x });

/**
 * Outline of an arrow from the center of one square to the center of another,
 * sized like chessground's (shaft 10/64 of a square, head 4 shafts wide and 3
 * long, tip on the destination center). A knight jump bends once: along its
 * long leg first, then the short one.
 */
export function arrowOutline(a: Pt, b: Pt, sq: number, shorten = false, current = false): number[] {
  const lw = (sq * (current ? 8.5 : 10)) / 64;
  const hw = lw / 2;
  const margin = (sq * (shorten ? 20 : 10)) / 64;
  const dx = Math.round((b.x - a.x) / sq);
  const dy = Math.round((b.y - a.y) / sq);
  const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
  const corner: Pt | null = knight ? (Math.abs(dy) > Math.abs(dx) ? { x: a.x, y: b.y } : { x: b.x, y: a.y }) : null;
  const last = corner ?? a;
  const u = unit(sub(b, last));
  const n = normal(u);
  const end = sub(b, mul(u, margin));
  const base = sub(end, mul(u, lw * 2.05));
  const tip = add(end, mul(u, lw * 0.95));
  const head = [add(base, mul(n, hw)), add(base, mul(n, lw * 2)), tip, sub(base, mul(n, lw * 2)), sub(base, mul(n, hw))];
  let pts: Pt[];
  if (corner) {
    const n1 = normal(unit(sub(corner, a)));
    // Both legs meet at a right angle: the offset edges meet at corner ± (n1 + n) * hw.
    const outer = add(corner, mul(add(n1, n), hw));
    const inner = sub(corner, mul(add(n1, n), hw));
    pts = [add(a, mul(n1, hw)), outer, ...head, inner, sub(a, mul(n1, hw))];
  } else {
    pts = [add(a, mul(n, hw)), ...head, sub(a, mul(n, hw))];
  }
  return pts.flatMap((p) => [p.x, p.y]);
}
