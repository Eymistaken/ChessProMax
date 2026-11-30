import type { Stage } from './stage.ts';
import type { BoardView, PieceView } from './board.ts';

export interface InputDelegate {
  /** Whether interaction is currently allowed at all. */
  enabled(): boolean;
  /** Can the piece on this square be picked up by the side to move? */
  canPick(sq: string): boolean;
  /** Legal target squares from a square. */
  targets(sq: string): { to: string; capture: boolean }[];
  /** Commit a move. Returns true if accepted (board will animate). */
  commit(from: string, to: string, dragged: boolean): void;
  onPick?(sq: string): void;
  onIllegal?(): void;
  /** Tap while input is disabled (used for skip). */
  onBlockedTap?(): void;
}

/**
 * Pointer/touch handling: tap-tap and drag-and-drop, single active pointer.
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

  constructor(private stage: Stage, private board: BoardView, private d: InputDelegate) {
    const c = stage.app.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.cancel(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private world(e: PointerEvent): { x: number; y: number } {
    const r = this.stage.app.canvas.getBoundingClientRect();
    return this.stage.screenToWorld(e.clientX - r.left, e.clientY - r.top);
  }

  clearSelection(): void {
    this.selected = null;
    this.targets = [];
    this.board.setSelection(null);
    this.board.setHover(null);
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

  private down(e: PointerEvent): void {
    if (this.pointerId !== null) return;
    if (!this.d.enabled()) {
      this.d.onBlockedTap?.();
      return;
    }
    const p = this.world(e);
    const sq = this.stage.squareAt(p.x, p.y);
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
      this.d.commit(from, sq, false);
      return;
    }
    if (this.d.canPick(sq)) {
      if (this.selected !== sq) this.select(sq);
    } else {
      if (this.selected) this.d.onIllegal?.();
      this.clearSelection();
      this.pointerId = null;
    }
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId || !this.downSq) return;
    const dist = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
    if (!this.dragging) {
      if (dist < Math.max(6, this.stage.layout.sq * 0.12)) return;
      if (!this.selected || this.selected !== this.downSq) return;
      const v = this.board.pieceAt(this.downSq);
      if (!v) return;
      this.dragging = v;
      this.dragOrigin = this.downSq;
      v.zIndex = 100;
      v.setLift(1);
    }
    const p = this.world(e);
    // Lift the piece slightly above the finger on touch screens.
    const lift = e.pointerType === 'touch' ? this.stage.layout.sq * 0.35 : 0;
    this.dragging.position.set(p.x, p.y - lift);
    const over = this.stage.squareAt(p.x, p.y);
    this.board.setHover(this.isTarget(over) ? over : null);
  }

  private up(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    const p = this.world(e);
    const sq = this.stage.squareAt(p.x, p.y);
    if (this.dragging && this.dragOrigin) {
      const v = this.dragging;
      const from = this.dragOrigin;
      this.dragging = null;
      this.dragOrigin = null;
      this.board.setHover(null);
      if (sq && sq !== from && this.isTarget(sq) && this.d.enabled()) {
        this.clearSelection();
        this.d.commit(from, sq, true);
      } else {
        // Snap back.
        if (sq && sq !== from) this.d.onIllegal?.();
        const home = this.stage.squareCenter(from);
        v.position.set(home.x, home.y);
        v.setLift(0);
        v.zIndex = 10;
      }
      this.downSq = null;
      return;
    }
    // Tap on an already selected square deselects it.
    if (sq && sq === this.downSq && this.wasSelectedOnDown) this.clearSelection();
    this.downSq = null;
  }

  private cancel(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    if (this.dragging && this.dragOrigin) {
      const home = this.stage.squareCenter(this.dragOrigin);
      this.dragging.position.set(home.x, home.y);
      this.dragging.setLift(0);
      this.dragging.zIndex = 10;
    }
    this.dragging = null;
    this.dragOrigin = null;
    this.downSq = null;
    this.board.setHover(null);
  }
}
