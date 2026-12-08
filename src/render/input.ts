import type { Stage } from './stage.ts';
import type { BoardView, PieceView } from './board.ts';
import { isTouchGhost, watchTouches } from './touchGhost.ts';

/** The fields of a pointer event the input reads (touch events are turned into these too). */
interface Press {
  pointerId: number;
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
}

/** Pointer ids for touches that arrive without pointer events (kept clear of real ids). */
const TOUCH_ID_BASE = 1_000_000;

export interface InputDelegate {
  /** Whether pieces can be picked up at all right now (to move, or to premove). */
  enabled(): boolean;
  /** Can the piece on this square be picked up? */
  canPick(sq: string): boolean;
  /** Target squares from a square (legal moves, or premove squares). */
  targets(sq: string): { to: string; capture: boolean }[];
  /**
   * Play (or queue as a premove) a move. Returns true when the app took over
   * the piece (it animates to its square, or a promotion picker opened);
   * false snaps the piece back to where it came from.
   */
  commit(from: string, to: string, dragged: boolean): boolean;
  onPick?(sq: string): void;
  onIllegal?(): void;
  /**
   * Any left press, before anything else. `sq` is the square under it, or
   * null off the board. Returning true swallows the press.
   */
  onPress?(sq: string | null): boolean;
  /** A press on the board that neither picked a piece nor made a move (cancels a premove). */
  onMiss?(): void;
  /** Tap while input is disabled (used for skip). */
  onBlockedTap?(): void;
}

/**
 * Pointer/touch handling: tap-tap and drag-and-drop, single active pointer,
 * left mouse button only (the right one draws arrows, see shapes.ts).
 */
export class BoardInput {
  private selected: string | null = null;
  private targets: { to: string; capture: boolean }[] = [];
  private pointerId: number | null = null;
  private downSq: string | null = null;
  private downAt = { x: 0, y: 0 };
  private dragging: PieceView | null = null;
  private dragOrigin: string | null = null;
  private wasSelectedOnDown = false;
  /** The browser sends pointer events for touches (most do; the Linux app's WebKitGTK may not). */
  private touchPointers = false;
  /** When a finger last touched the board (ms, performance clock). */
  private touchAt = -1e9;

  constructor(private stage: Stage, private board: BoardView, private d: InputDelegate) {
    const c = stage.app.canvas;
    watchTouches();
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.touchPointers = true;
      // The click a web view makes up from a tap the board already handled
      // (WebKitGTK does) would put the piece the tap picked up down again.
      else if (isTouchGhost(e)) return;
      this.down(e);
    });
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.cancel(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    // Touches on the board are claimed outright. A touch nobody claims is
    // handed to the platform's gestures: WebKitGTK (the Linux app) and some
    // smart-board touch drivers turn a drag into scrolling, which reached the
    // board as mouse-wheel steps through the game instead of moving the
    // piece. Where the browser sends no pointer events for touches, the
    // touches drive the board themselves. A press they began ends on them
    // too, even when pointer events for touches turn up in the middle of it
    // (a web view that sends them after the touch events).
    const touch = (fn: (p: Press) => void) => (e: TouchEvent) => {
      this.touchAt = performance.now();
      if (e.cancelable) e.preventDefault();
      const ownPress = this.pointerId !== null && this.pointerId >= TOUCH_ID_BASE;
      if (this.touchPointers && !ownPress) return;
      for (const t of Array.from(e.changedTouches)) {
        fn({ pointerId: TOUCH_ID_BASE + t.identifier, pointerType: 'touch', button: 0, clientX: t.clientX, clientY: t.clientY });
      }
    };
    const opts = { passive: false };
    c.addEventListener('touchstart', touch((p) => this.down(p)), opts);
    c.addEventListener('touchmove', touch((p) => this.move(p)), opts);
    c.addEventListener('touchend', touch((p) => this.up(p)), opts);
    c.addEventListener('touchcancel', touch((p) => this.cancel(p)), opts);
  }

  /**
   * A finger or button is down on the board, or a finger was a moment ago.
   * Wheel events then come from a touch gesture, not from a mouse wheel.
   */
  get pressing(): boolean {
    return this.pointerId !== null || performance.now() - this.touchAt < 500;
  }

  private world(e: Press): { x: number; y: number } {
    const c = this.stage.fromClient(e.clientX, e.clientY);
    return this.stage.screenToWorld(c.x, c.y);
  }

  get selection(): string | null {
    return this.selected;
  }

  clearSelection(): void {
    this.selected = null;
    this.targets = [];
    this.board.setSelection(null);
    this.board.setHover(null);
  }

  /** Drops a drag in progress (the piece goes home). Returns whether there was one. */
  cancelDrag(): boolean {
    const v = this.dragging;
    const from = this.dragOrigin;
    if (!v || !from) return false;
    this.dragging = null;
    this.dragOrigin = null;
    this.pointerId = null;
    this.downSq = null;
    this.release(v, from);
    this.board.setHover(null);
    return true;
  }

  /** Forget everything in hand: drag, selection, hover (new position on the board). */
  reset(): void {
    this.cancelDrag();
    this.pointerId = null;
    this.downSq = null;
    this.clearSelection();
  }

  /**
   * The rules changed under a selection (the opponent moved, a premove became
   * a real move): recompute its targets, or drop it when the piece can no
   * longer be picked.
   */
  refresh(): void {
    const sq = this.selected;
    if (!sq) return;
    const v = this.board.pieceAt(sq);
    if (!this.d.enabled() || !this.d.canPick(sq) || !v || (this.dragging && this.dragging !== v)) {
      this.cancelDrag();
      this.clearSelection();
      return;
    }
    this.targets = this.d.targets(sq);
    this.board.setSelection(sq, this.targets);
  }

  private select(sq: string): void {
    this.selected = sq;
    this.targets = this.d.targets(sq);
    this.board.setSelection(sq, this.targets);
    this.d.onPick?.(sq);
  }

  private isTarget(sq: string | null): boolean {
    return !!sq && this.targets.some((t) => t.to === sq);
  }

  /** Puts a lifted piece back on its square (if it still exists). */
  private release(v: PieceView, home: string): void {
    if (this.board.held === v) this.board.held = null;
    if (v.destroyed) return;
    const p = this.stage.squareCenter(v.square || home);
    v.position.set(p.x, p.y);
    v.setLift(0);
    v.zIndex = 10;
  }

  private down(e: Press): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.pointerId !== null) return;
    const p = this.world(e);
    const sq = this.stage.squareAt(p.x, p.y);
    if (this.d.onPress?.(sq)) return;
    if (!this.d.enabled()) {
      this.d.onBlockedTap?.();
      return;
    }
    if (!sq) {
      this.clearSelection();
      return;
    }
    this.pointerId = e.pointerId;
    this.downSq = sq;
    this.downAt = { x: e.clientX, y: e.clientY };
    this.wasSelectedOnDown = this.selected === sq;

    if (this.selected && this.isTarget(sq) && !this.d.canPick(sq)) {
      const from = this.selected;
      this.clearSelection();
      this.pointerId = null;
      this.downSq = null;
      this.d.commit(from, sq, false);
      return;
    }
    if (this.d.canPick(sq)) {
      if (this.selected !== sq) this.select(sq);
    } else {
      if (this.selected) this.d.onIllegal?.();
      this.clearSelection();
      this.pointerId = null;
      this.downSq = null;
      this.d.onMiss?.();
    }
  }

  private move(e: Press): void {
    if (e.pointerId !== this.pointerId || !this.downSq) return;
    const dist = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
    if (!this.dragging) {
      if (dist < Math.max(6, this.stage.layout.sq * 0.12)) return;
      if (!this.selected || this.selected !== this.downSq) return;
      const v = this.board.pieceAt(this.downSq);
      if (!v || v.destroyed) return;
      this.dragging = v;
      this.dragOrigin = this.downSq;
      this.board.held = v;
      v.zIndex = 100;
      v.setLift(1);
    }
    if (this.dragging.destroyed) {
      // Captured while in hand (the opponent moved during a premove drag).
      this.cancelDrag();
      this.clearSelection();
      return;
    }
    const p = this.world(e);
    // Lift the piece slightly above the finger on touch screens.
    const lift = e.pointerType === 'touch' ? this.stage.layout.sq * 0.35 : 0;
    this.dragging.position.set(p.x, p.y - lift);
    const over = this.stage.squareAt(p.x, p.y);
    this.board.setHover(this.isTarget(over) ? over : null);
  }

  private up(e: Press): void {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    const p = this.world(e);
    const sq = this.stage.squareAt(p.x, p.y);
    if (this.dragging && this.dragOrigin) {
      const v = this.dragging;
      const from = this.dragOrigin;
      this.dragging = null;
      this.dragOrigin = null;
      this.downSq = null;
      this.board.setHover(null);
      if (v.destroyed) {
        if (this.board.held === v) this.board.held = null;
        this.clearSelection();
        return;
      }
      if (sq && sq !== from && this.isTarget(sq) && this.d.enabled()) {
        this.clearSelection();
        // The app owns the piece now unless it refused the move.
        if (this.board.held === v) this.board.held = null;
        if (!this.d.commit(from, sq, true)) this.release(v, from);
      } else {
        if (sq && sq !== from) this.d.onIllegal?.();
        this.release(v, from);
      }
      return;
    }
    // Tap on an already selected square deselects it.
    if (sq && sq === this.downSq && this.wasSelectedOnDown) this.clearSelection();
    this.downSq = null;
  }

  private cancel(e: Press): void {
    if (e.pointerId !== this.pointerId) return;
    this.cancelDrag();
    this.pointerId = null;
    this.downSq = null;
    this.board.setHover(null);
  }
}
