/**
 * The edit library: signature set pieces registered by event, picked with a
 * freshness memory so the same edit never plays back to back.
 */
import type { Color, MoveFacts, PieceType } from '../../analysis/types.ts';
import type { BoardView, PieceView } from '../../render/board.ts';
import type { CardText, Fx } from '../kit.ts';
import { clock } from '../tween.ts';
import { novelty } from './novelty.ts';
import type { EditCtx, EditEvent, Signature } from './types.ts';
import { SIGNATURES_A } from './signatures.ts';
import { SIGNATURES_B } from './signaturesB.ts';
import { COLLAGES } from './collage.ts';
import { FILMS } from './films.ts';
import { SIGNATURES_XMAS } from './signaturesXmas.ts';
import { season } from '../../core/season.ts';
import { stageShots } from '../shots.ts';
import { stagedShot } from './films3dD.ts';

export type { EditCtx, EditEvent, Signature } from './types.ts';
export { novelty } from './novelty.ts';

const REGISTRY: Signature[] = [...SIGNATURES_A, ...SIGNATURES_B, ...FILMS, ...COLLAGES, ...SIGNATURES_XMAS];

stageShots(stagedShot);

/** How much more often a seasonal set piece is picked while its season runs. */
const SEASON_BOOST = 2.2;

export function allSignatures(): readonly Signature[] {
  return REGISTRY;
}

export function signatureCount(): number {
  return REGISTRY.length;
}

/** The event a move's facts describe best (verdict events are passed in by the caller). */
export function eventFor(f: MoveFacts): EditEvent {
  const m = new Set(f.motifs.map((x) => x.type));
  if (f.isMate) return 'mate';
  if (m.has('royal-fork') || m.has('family-fork')) return 'royalFork';
  if (m.has('sacrifice')) return 'sacrifice';
  if (f.captured === 'q') return 'queenCapture';
  if (m.has('fork')) return 'fork';
  if (f.promotion) return 'promotion';
  if (m.has('double-check') || m.has('discovered-check')) return 'discovered';
  if (f.isCheck) return 'check';
  if (f.isCastle) return 'castle';
  if (f.isEnPassant) return 'enPassant';
  if (m.has('skewer')) return 'skewer';
  if (m.has('pin') || m.has('absolute-pin')) return 'pin';
  if (f.captured && f.captured !== 'p') return 'bigCapture';
  if (f.captured) return 'capture';
  return 'quiet';
}

export interface EditInputs {
  fx: Fx;
  board: BoardView;
  facts: MoveFacts;
  event: EditEvent;
  tier: number;
  hero?: PieceView;
  accent: number;
  eye: number;
  card?: CardText;
  replay?: boolean;
}

export function makeCtx(i: EditInputs): EditCtx {
  const { board, facts } = i;
  const mover = facts.color;
  const opp: Color = mover === 'w' ? 'b' : 'w';
  const heroType = (facts.promotion ?? facts.piece) as PieceType;
  let enemyKingSq: string | null = null;
  let enemyKingView: PieceView | undefined;
  let ownQueen = false;
  for (const [sq, v] of board.pieces) {
    if (v.type === 'k' && v.color === opp) {
      enemyKingSq = sq;
      enemyKingView = v;
    }
    if (v.type === 'q' && v.color === mover && sq !== facts.to) ownQueen = true;
  }
  const lovedType: PieceType = ownQueen ? 'q' : 'k';
  const targets = facts.motifs.flatMap((m) => m.targets ?? []).filter((s, k, a) => a.indexOf(s) === k);
  return {
    fx: i.fx,
    board,
    facts,
    event: i.event,
    tier: i.tier,
    mover,
    hero: i.hero,
    heroType,
    heroTex: board.texHi(mover, heroType),
    victimType: facts.captured as PieceType | undefined,
    victimTex: facts.captured ? board.texHi(opp, facts.captured as PieceType) : undefined,
    enemyKingSq,
    enemyKingView,
    enemyKingTex: board.texHi(opp, 'k'),
    lovedTex: board.texHi(mover, lovedType),
    lovedType,
    from: facts.from,
    to: facts.to,
    targets,
    accent: i.accent,
    eye: i.eye,
    card: i.card,
    replay: !!i.replay,
  };
}

/** Signatures that fit this moment, with their weights. */
export function candidates(c: EditCtx): [Signature, number][] {
  const out: [Signature, number][] = [];
  for (const s of REGISTRY) {
    if (s.season && s.season !== season.current) continue;
    const w = (s.events[c.event] ?? 0) * (s.season ? SEASON_BOOST : 1);
    if (w <= 0) continue;
    if (s.pieces && !s.pieces.includes(c.facts.piece as PieceType) && !s.pieces.includes(c.heroType)) continue;
    try {
      if (s.when && !s.when(c)) continue;
    } catch {
      continue;
    }
    out.push([s, w]);
  }
  return out;
}

/** Picks a fresh set piece for the moment, or null when none fits. */
export function pickSignature(c: EditCtx): Signature | null {
  const list = candidates(c);
  if (!list.length) return null;
  // Give the position-specific scenes their first showing before mixing in
  // generic shots. They still obey the same cross-game freshness window.
  const queenDebut = c.heroType === 'q' && novelty.factor('signature', 'silhouetteDuel') === 1;
  const preferred = c.event === 'mate' ? (queenDebut ? 'silhouetteDuel' : 'worldMate')
    : c.event === 'royalFork' && c.heroType === 'n' ? 'galacticFork' : undefined;
  const first = preferred && list.find(([s]) => s.id === preferred);
  if (first && novelty.factor('signature', first[0].id) === 1) {
    novelty.note('signature', first[0].id);
    return first[0];
  }
  const id = novelty.pick('signature', list.map(([s, w]) => [s.id, w] as const));
  return list.find(([s]) => s.id === id)?.[0] ?? null;
}

/** Runs a set piece with the HUD hidden; never throws. */
export async function playSignature(sig: Signature, c: EditCtx): Promise<void> {
  const fx = c.fx;
  fx.onShot?.(true);
  // The impact's ripple is still running: it would bend the set piece's frames.
  fx.endDistortions();
  fx.endEyeGlows();
  try {
    await sig.run(c);
  } catch (err) {
    console.error(`[edit] ${sig.id} failed`, err);
    fx.reset();
  } finally {
    clock.timeScale = 1;
    fx.onShot?.(false);
  }
}
