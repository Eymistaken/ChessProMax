/**
 * The laser as a move on the board itself, for places without his face:
 * stepping through the history and the highlights reel. (In the game the
 * beams come out of the portrait's eyes: evil/scene.ts.)
 */

import { Graphics } from 'pixi.js';
import type { BoardView } from '../render/board.ts';
import type { Fx } from '../fx/kit.ts';
import { clock } from '../fx/tween.ts';
import type { ForcedAnim } from '../gpt/brain.ts';

type Pt = { x: number; y: number };

export const LASER_RED = 0xff2418;

/** Sparks, a red square and a jolt where a beam hits. */
export function hitFx(fx: Fx, sq: string, power = 1): void {
  const p = fx.center(sq);
  void fx.squareFlash(sq, LASER_RED, 420, 0.6);
  fx.burst(p, 'sparks', [0xffffff, 0xff6a4d, LASER_RED], 0.7 * power);
  if (power > 1) fx.burst(p, 'smoke', [], 0.5);
  fx.shake(0.16 * power);
}

/** Two beams from above the board onto a square, for `ms`. */
async function beams(fx: Fx, to: Pt, ms: number): Promise<void> {
  const L = fx.stage.layout;
  const g = new Graphics();
  g.zIndex = 220;
  g.blendMode = 'add';
  fx.stage.overFx.addChild(g);
  const cx = L.boardX + L.boardSize / 2;
  const y = L.boardY - L.sq * 1.6;
  const from = [cx - L.sq * 0.42, cx + L.sq * 0.42];
  for (const x of from) {
    g.moveTo(x, y).lineTo(to.x, to.y).stroke({ color: 0xff1408, width: L.sq * 0.2, alpha: 0.28 });
    g.moveTo(x, y).lineTo(to.x, to.y).stroke({ color: 0xff2a1a, width: L.sq * 0.09, alpha: 0.7 });
    g.moveTo(x, y).lineTo(to.x, to.y).stroke({ color: 0xffffff, width: L.sq * 0.03, alpha: 1 });
  }
  const off = fx.track(() => g.destroy());
  try {
    await clock.wait(ms, false);
  } finally {
    off();
    if (!g.destroyed) g.destroy();
  }
}

/** Plays a laser ply: the piece on the square is gone, or one of his is back. */
export async function playLaserPly(fx: Fx, board: BoardView, a: ForcedAnim, o: { quick?: boolean } = {}): Promise<void> {
  const old = board.pieceAt(a.to);
  fx.sfx('evil-laser', { gain: o.quick ? 0.5 : 0.8 });
  const shot = beams(fx, fx.center(a.to), o.quick ? 80 : 130);
  hitFx(fx, a.to, o.quick ? 0.7 : 1.2);
  if (old) board.detach(a.to)?.destroy();
  else board.addPiece(a.to, a.color, a.piece);
  await shot;
}
