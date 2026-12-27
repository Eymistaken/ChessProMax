/**
 * Animations for the ChatGPT opponent's rule-breaking moves. Each kind of
 * nonsense gets its own look: knights teleport in a flash of lightning,
 * kangaroo pawns hop, pieces drop out of a rift, a captured queen comes back
 * under light rays, a mouse cursor drags the player's piece.
 *
 * The board shows the position before the move when an animation starts; the
 * caller resyncs the board with the position after it.
 */

import { Graphics, Text } from 'pixi.js';
import type { BoardView, PieceView } from '../render/board.ts';
import type { Fx } from '../fx/kit.ts';
import { C } from '../fx/palette.ts';
import { clock, E } from '../fx/tween.ts';
import type { Color, PieceType } from '../analysis/types.ts';
import { playLaserPly } from '../evil/laser.ts';
import type { ForcedAnim } from './brain.ts';

type Pt = { x: number; y: number };

export interface AnimCtx {
  fx: Fx;
  board: BoardView;
}

const CYAN = C.cyan;
const VIOLET = C.violet;

function center(ctx: AnimCtx, sq: string): Pt {
  return ctx.fx.center(sq);
}

/** World position of a square off the board ("e9", "i4", "a0"): one step past the edge. */
export function offboardPoint(ctx: AnimCtx, bad: string): Pt | null {
  const f = bad.charCodeAt(0) - 97;
  const r = Number(bad.slice(1)) - 1;
  const cf = Math.max(0, Math.min(7, f));
  const cr = Math.max(0, Math.min(7, r));
  const edge = String.fromCharCode(97 + cf) + (cr + 1);
  const inner = String.fromCharCode(97 + Math.max(0, Math.min(7, cf - Math.sign(f - cf)))) + (Math.max(0, Math.min(7, cr - Math.sign(r - cr))) + 1);
  if (edge === inner) return null;
  const a = center(ctx, edge);
  const b = center(ctx, inner);
  return { x: a.x + (a.x - b.x), y: a.y + (a.y - b.y) };
}

/** A captured piece leaves the board (thrown away from the capturer). */
async function removeVictim(ctx: AnimCtx, sq: string | undefined, fromPt: Pt | null, style: 'knock' | 'fade' | 'crush' = 'knock'): Promise<void> {
  if (!sq) return;
  const v = ctx.board.detach(sq);
  if (!v) return;
  if (style === 'fade') return ctx.board.fadeOut(v, 220);
  if (style === 'crush') return ctx.fx.crush(v, 260);
  const p = center(ctx, sq);
  const from = fromPt ?? { x: p.x, y: p.y + 1 };
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return ctx.fx.knockOut(v, { x: dx / l, y: dy / l }, 650);
}

function fadeTo(v: PieceView, alpha: number, dur: number): Promise<void> {
  return clock.tween(v, { alpha }, dur, E.outQuad);
}

/** A small mouse pointer (for the moves it makes on the player's behalf). */
function cursorSprite(ctx: AnimCtx): Graphics {
  const s = ctx.board.sq * 0.42;
  const g = new Graphics();
  g.poly([0, 0, 0, s, s * 0.27, s * 0.74, s * 0.46, s * 1.12, s * 0.6, s * 1.05, s * 0.42, s * 0.68, s * 0.74, s * 0.68], true)
    .fill({ color: 0xffffff })
    .stroke({ color: 0x111111, width: Math.max(1.5, s * 0.07) });
  g.zIndex = 200;
  ctx.board.stage.overFx.addChild(g);
  return g;
}

async function pointerTo(g: Graphics, p: Pt, dur: number): Promise<void> {
  const x0 = g.x;
  const y0 = g.y;
  await clock.anim(dur, (k) => g.position.set(x0 + (p.x - x0) * k, y0 + (p.y - y0) * k), E.inOutCubic);
}

/** Floating text over a square (for "O-O" and "?"). */
async function floatText(ctx: AnimCtx, sq: string, text: string, color = C.bone): Promise<void> {
  const p = center(ctx, sq);
  const t = new Text({ text, style: { fontFamily: '"JetBrains Mono", monospace', fontWeight: '700', fontSize: Math.round(ctx.board.sq * 0.34), fill: color, stroke: { color: 0x000000, width: 4 } } });
  t.anchor.set(0.5);
  t.position.set(p.x, p.y - ctx.board.sq * 0.55);
  t.alpha = 0;
  t.zIndex = 210;
  ctx.board.stage.overFx.addChild(t);
  await clock.anim(900, (k, raw) => {
    t.alpha = raw < 0.2 ? raw / 0.2 : raw > 0.75 ? (1 - raw) / 0.25 : 1;
    t.y = p.y - ctx.board.sq * (0.55 + 0.35 * k);
  }, E.outCubic);
  t.destroy();
}

/** It names a square that does not exist: the piece runs into the edge of the board and comes back. */
export async function playOffboard(ctx: AnimCtx, fromSq: string, bad: string): Promise<void> {
  const { fx, board } = ctx;
  const v = board.pieceAt(fromSq);
  const p = offboardPoint(ctx, bad);
  if (!v || !p) return;
  const home = { x: v.x, y: v.y };
  v.zIndex = 80;
  fx.sfx('whoosh', { gain: 0.5 });
  await clock.anim(380, (k) => {
    if (v.destroyed) return;
    v.position.set(home.x + (p.x - home.x) * k, home.y + (p.y - home.y) * k);
    v.setLift(Math.sin(Math.PI * k) * 0.6);
  }, E.inQuad);
  fx.sfx('glass', { gain: 0.45 });
  fx.shake(0.35);
  void fx.rgbSplit(10, 260);
  void floatText(ctx, fromSq, '?', C.gold);
  await clock.anim(420, (k) => {
    if (v.destroyed) return;
    v.position.set(p.x + (home.x - p.x) * k, p.y + (home.y - p.y) * k);
    v.rotation = Math.sin(k * Math.PI * 3) * 0.25 * (1 - k);
    v.setLift(0);
  }, E.outCubic);
  if (!v.destroyed) {
    v.rotation = 0;
    v.position.set(home.x, home.y);
    v.zIndex = 10;
  }
}

/** It shows one move, thinks better of it, and plays another. */
export async function playRegenerate(ctx: AnimCtx, from: string, to: string): Promise<void> {
  const { fx } = ctx;
  const arrow = fx.markerArrow(from, to, C.bone, 900);
  await clock.wait(520, false);
  fx.sfx('reverse', { gain: 0.45, hitIn: 200 });
  void fx.glitch(240, 0.7);
  await arrow;
}

/** "Check." with no check: a ray toward the king that stops short and glitches out. */
export async function playFakeCheck(ctx: AnimCtx, fromSq: string, kingSq: string): Promise<void> {
  const { fx } = ctx;
  fx.sfx('check', { gain: 0.6 });
  const ray = fx.markerArrow(fromSq, kingSq, C.red, 1000);
  void fx.squareFlash(kingSq, C.amber, 700, 0.5);
  await clock.wait(560, false);
  fx.sfx('record-scratch', { gain: 0.5 });
  void fx.glitch(260, 0.8);
  void floatText(ctx, kingSq, '?', C.gold);
  await ray;
}

/** "Checkmate." It is not. */
export async function playFakeMate(ctx: AnimCtx, kingSq: string, label: string): Promise<void> {
  const { fx } = ctx;
  void fx.squareFlash(kingSq, C.red, 900, 0.6);
  await fx.caption(label, 'slam', { color: C.bone, accent: C.red, hold: 650, size: 1.05 });
  fx.sfx('record-scratch', { gain: 0.6 });
  await fx.glitch(420, 1.1);
  void floatText(ctx, kingSq, '?', C.gold);
  await clock.wait(300, false);
}

/**
 * Plays one rule-breaking move. `after` is the position after it (chess.js
 * board()), synced at the end so the sprites match the rules again.
 */
export async function playForced(ctx: AnimCtx, f: ForcedAnim, after: Parameters<BoardView['sync']>[0], o: { quick?: boolean } = {}): Promise<void> {
  const { fx, board } = ctx;
  const quick = !!o.quick;
  const to = center(ctx, f.to);
  try {
    if (!quick && f.kind !== 'laser') {
      void fx.glitch(200, 0.55);
      fx.sfx('glitch', { gain: 0.35 });
    }
    switch (f.kind) {
      case 'teleport': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : undefined;
        if (!v || !f.realFrom) break;
        const a = center(ctx, f.realFrom);
        fx.sfx('zap', { gain: 0.6 });
        void fx.ring(a, CYAN, 1.1, 380);
        fx.burst(a, 'electric', [CYAN, C.white], 0.8);
        await clock.anim(quick ? 90 : 160, (k) => {
          if (v.destroyed) return;
          v.alpha = 1 - k;
          v.sprite.scale.x = (v.baseSize / v.sprite.texture.width) * (1 - 0.8 * k);
        }, E.inQuad);
        void fx.lightning(a, to, CYAN, quick ? 160 : 260);
        const victim = removeVictim(ctx, f.captured?.sq === f.realFrom ? undefined : f.captured?.sq, a);
        await board.moveView(v, f.to, { dur: 40 });
        fx.sfx('impact', { gain: 0.55 });
        void fx.ring(to, CYAN, 1.4, 420);
        fx.burst(to, 'electric', [CYAN, C.white], 1);
        fx.shake(0.3);
        await clock.anim(quick ? 120 : 220, (k) => {
          if (v.destroyed) return;
          v.alpha = k;
          v.sprite.scale.x = (v.baseSize / v.sprite.texture.width) * (0.2 + 0.8 * k);
        }, E.outBack);
        await victim;
        break;
      }
      case 'kangaroo': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : undefined;
        if (!v || !f.realFrom) break;
        const a = center(ctx, f.realFrom);
        fx.sfx('swoosh', { gain: 0.55, rate: 1.15 });
        const victim = f.captured ? board.detach(f.captured.sq) : undefined;
        const dist = Math.hypot(to.x - a.x, to.y - a.y) / board.sq;
        await board.moveView(v, f.to, { dur: quick ? 300 : 460 + dist * 40, arc: 1.1 + dist * 0.35, lift: 1, ease: E.inOutQuad });
        fx.sfx('slam', { gain: 0.55 });
        fx.burst(to, 'dust', [], 1.1);
        fx.shake(0.32);
        if (victim) void fx.crush(victim, 240);
        // A little second hop, the way kangaroos land.
        await fx.land(v, 0.35, 260);
        if (!quick) {
          const h = board.sq * 0.35;
          await clock.anim(240, (k, raw) => {
            if (!v.destroyed) v.y = to.y - Math.sin(Math.PI * raw) * h;
          }, E.linear);
          if (!v.destroyed) v.y = to.y;
          await fx.land(v, 0.2, 180);
        }
        break;
      }
      case 'shapeshift': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : undefined;
        if (!v || !f.realFrom) break;
        fx.sfx('reverse', { gain: 0.4, hitIn: quick ? 240 : 380 });
        void fx.rgbSplit(9, 360);
        const victim = removeVictim(ctx, f.captured?.sq, center(ctx, f.realFrom), 'crush');
        const stop = fx.trail(v, VIOLET, 28, 280, 0.4);
        await board.moveView(v, f.to, { dur: quick ? 240 : 380, ease: E.inOutCubic });
        stop();
        void fx.land(v, 0.3, 240);
        await victim;
        break;
      }
      case 'transform': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : undefined;
        if (!v || !f.realFrom) break;
        const victim = removeVictim(ctx, f.captured?.sq, center(ctx, f.realFrom));
        await board.moveView(v, f.to, { dur: quick ? 220 : 320 });
        fx.sfx('sparkle', { gain: 0.6 });
        fx.burst(to, 'magic', [C.gold, C.white, VIOLET], 1.1);
        void fx.pieceFlash(v, 0xffffff, 380);
        await fx.throb(v, 0.35, quick ? 220 : 360, 2);
        if (!v.destroyed) board.promote(v, f.piece);
        fx.sfx('chime', { gain: 0.45 });
        void fx.ring(to, C.gold, 1.2, 420);
        await victim;
        break;
      }
      case 'spawn':
      case 'resurrect': {
        const holy = f.kind === 'resurrect';
        if (f.from !== f.to && !quick) {
          // The square it claims the piece came from: empty.
          void fx.squareFlash(f.from, VIOLET, 900, 0.55);
          void fx.markerArrow(f.from, f.to, VIOLET, 900);
          await clock.wait(380, false);
        }
        const victim = f.captured ? board.detach(f.captured.sq) : undefined;
        if (holy) {
          fx.sfx('choir', { gain: 0.5 });
          void fx.godrays(to, quick ? 700 : 1300, 0.55);
          void fx.pillar(to, 0xfff2c8, quick ? 600 : 1000, 1.1);
        } else {
          fx.sfx('thunder', { gain: 0.55 });
          void fx.pillar(to, VIOLET, quick ? 500 : 800, 0.9);
          void fx.shockwave(to, { amplitude: 26, wavelength: 140, dur: 650 });
        }
        if (victim) void fx.disintegrate(victim, { x: 0.6, y: -0.8 }, 700);
        const v = board.addPiece(f.to, f.color as Color, f.piece as PieceType);
        v.alpha = 0;
        const drop = board.sq * (holy ? 0 : 2.4);
        v.y = to.y - drop;
        await clock.anim(quick ? 260 : holy ? 620 : 420, (k) => {
          if (v.destroyed) return;
          v.alpha = holy ? k : Math.min(1, k * 2.5);
          v.y = to.y - drop * (1 - k);
          if (holy) v.sprite.scale.set((v.baseSize / v.sprite.texture.width) * (0.4 + 0.6 * k));
        }, holy ? E.outCubic : E.inQuad);
        if (!v.destroyed) v.y = to.y;
        if (!holy) {
          fx.sfx('slam', { gain: 0.6 });
          fx.burst(to, 'debris', [0x2b2335, VIOLET], 0.9);
          fx.shake(0.45);
          await fx.land(v, 0.3, 240);
        } else {
          fx.burst(to, 'stars', [0xfff2c8, C.gold], 1);
          void fx.pieceFlash(v, 0xfff2c8, 500);
        }
        break;
      }
      case 'selfCapture': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : f.from ? board.pieceAt(f.from) : undefined;
        if (!v) break;
        const a = { x: v.x, y: v.y };
        const victim = f.captured ? board.detach(f.captured.sq) : undefined;
        await board.moveView(v, f.to, { dur: quick ? 200 : 300 });
        fx.sfx('record-scratch', { gain: 0.6 });
        fx.sfx('punch', { gain: 0.5 });
        void fx.squareFlash(f.to, C.red, 500, 0.5);
        fx.shake(0.4);
        if (victim) {
          const dx = to.x - a.x;
          const dy = to.y - a.y;
          const l = Math.hypot(dx, dy) || 1;
          await fx.knockOut(victim, { x: dx / l, y: dy / l }, 700);
        }
        break;
      }
      case 'puppet': {
        const v = f.realFrom ? board.pieceAt(f.realFrom) : undefined;
        if (!v || !f.realFrom) break;
        const a = center(ctx, f.realFrom);
        const cur = cursorSprite(ctx);
        const tl = center(ctx, 'h8');
        cur.position.set(tl.x + board.sq * 1.4, tl.y - board.sq * 0.8);
        try {
          await pointerTo(cur, { x: a.x, y: a.y }, quick ? 260 : 520);
          fx.sfx('ui-click', { gain: 0.7 });
          await clock.tween(cur.scale, { x: 0.85, y: 0.85 }, 90, E.outQuad);
          const victim = f.captured ? board.detach(f.captured.sq) : undefined;
          const drag = board.moveView(v, f.to, { dur: quick ? 300 : 520, lift: 0.8, ease: E.inOutCubic, onFrame: (x, y) => cur.position.set(x, y) });
          await drag;
          fx.sfx('move', { gain: 0.6 });
          if (victim) void board.fadeOut(victim, 260);
          await clock.tween(cur.scale, { x: 1, y: 1 }, 90, E.outQuad);
          await clock.tween(cur, { alpha: 0 }, 260, E.outQuad);
        } finally {
          cur.destroy();
        }
        break;
      }
      case 'revert': {
        fx.sfx('tape-stop', { gain: 0.55 });
        void fx.vhs(quick ? 300 : 650, 0.9);
        const v = board.pieceAt(f.from);
        if (v) await board.moveView(v, f.to, { dur: quick ? 260 : 460, ease: E.inOutCubic });
        break;
      }
      case 'laser':
        await playLaserPly(fx, board, f, { quick });
        break;
      case 'pass': {
        const v = board.pieceAt(f.from);
        fx.sfx('record-scratch', { gain: 0.45 });
        void floatText(ctx, f.from, 'O-O', C.bone);
        if (v) {
          await clock.anim(quick ? 300 : 520, (k, raw) => {
            if (!v.destroyed) v.rotation = Math.sin(raw * Math.PI * 4) * 0.18 * (1 - k);
          }, E.linear);
          if (!v.destroyed) v.rotation = 0;
        }
        break;
      }
    }
  } catch (err) {
    console.warn('[gpt] animation failed', err);
  }
  // Whatever the animation did, the sprites follow the rules' position now;
  // pieces that came back (a reverted capture) fade in.
  const had = new Set(board.pieces.keys());
  board.sync(after);
  for (const [sq, v] of board.pieces) {
    if (had.has(sq)) continue;
    v.alpha = 0;
    void fadeTo(v, 1, 260);
  }
  if (!quick) await fx.settle(220);
}
