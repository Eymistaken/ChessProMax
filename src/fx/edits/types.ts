import type { Texture } from 'pixi.js';
import type { Color, MoveFacts, PieceType } from '../../analysis/types.ts';
import type { BoardView, PieceView } from '../../render/board.ts';
import type { CardText, Fx } from '../kit.ts';
import type { SeasonId } from '../../core/season.ts';

/** The chess moment an edit dramatizes. */
export type EditEvent =
  | 'mate'
  | 'check'
  | 'discovered'
  | 'fork'
  | 'royalFork'
  | 'sacrifice'
  | 'queenCapture'
  | 'bigCapture'
  | 'capture'
  | 'promotion'
  | 'castle'
  | 'enPassant'
  | 'pin'
  | 'skewer'
  | 'brilliant'
  | 'great'
  | 'blunder'
  | 'pressure'
  | 'comeback'
  | 'quiet';

/** Everything a set piece needs about the moment. */
export interface EditCtx {
  fx: Fx;
  board: BoardView;
  facts: MoveFacts;
  event: EditEvent;
  /** 2 = a flourish on the board, 3 = a full set piece. */
  tier: number;
  mover: Color;
  /** The piece that moved, on the board (it may get destroyed mid-sequence: check `.destroyed`). */
  hero?: PieceView;
  heroType: PieceType;
  heroTex: Texture;
  /** The captured piece, when there was one. */
  victimType?: PieceType;
  victimTex?: Texture;
  /** The opponent's king. */
  enemyKingSq: string | null;
  enemyKingView?: PieceView;
  enemyKingTex: Texture;
  /** A piece the hero fights for (its own queen, or its king): "for love, sacrifices are made". */
  lovedTex: Texture;
  lovedType: PieceType;
  from: string;
  to: string;
  /** Squares the move threatens (fork targets, line targets), may be empty. */
  targets: string[];
  /** The moment's accent and eye colors. */
  accent: number;
  eye: number;
  card?: CardText;
  replay: boolean;
}

export interface Signature {
  id: string;
  /** How well the set piece suits each event (relative weights). */
  events: Partial<Record<EditEvent, number>>;
  /** Only for these hero types. */
  pieces?: readonly PieceType[];
  /** Extra requirement (e.g. a line piece giving check). */
  when?: (c: EditCtx) => boolean;
  /** Seasonal set piece: only in the library while that season runs (and favored then). */
  season?: SeasonId;
  run(c: EditCtx): Promise<void>;
}
