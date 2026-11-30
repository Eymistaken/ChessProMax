import type { Classification } from '../analysis/types.ts';

/** Shared colors for effects and UI. */
export const C = {
  bone: 0xece4d4,
  ink: 0x0a0908,
  red: 0xff3b2f,
  blood: 0xc4161c,
  gold: 0xf5b83d,
  amber: 0xffa53a,
  teal: 0x1fc7b6,
  cyan: 0x38e8ff,
  blue: 0x5c8bb0,
  violet: 0x9d6bff,
  magenta: 0xff3da6,
  green: 0x81b64c,
  white: 0xffffff,
  ember: 0xff7a2a,
  ice: 0x9fe6ff,
};

export const CLASS_COLOR: Record<Classification, number> = {
  brilliant: 0x1baca6,
  great: 0x5c8bb0,
  best: 0x81b64c,
  excellent: 0x96bc4b,
  good: 0x95b776,
  book: 0xa88865,
  inaccuracy: 0xf7c631,
  mistake: 0xffa459,
  blunder: 0xfa412d,
  miss: 0xff7769,
  forced: 0x97af8b,
};

export const CLASS_SYMBOL: Record<Classification, string> = {
  brilliant: '!!',
  great: '!',
  best: '★',
  excellent: '✓',
  good: '✓',
  book: '≡',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  miss: '✕',
  forced: '→',
};

export function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}

/** Color themes used by the director to keep one sequence coherent. */
export const SCHEMES = {
  fire: [0xff3b2f, 0xff7a2a, 0xffc04d, 0xffffff],
  gold: [0xf5b83d, 0xffe08a, 0xffffff, 0xffa53a],
  teal: [0x1fc7b6, 0x38e8ff, 0xb5fff6, 0xffffff],
  violet: [0x9d6bff, 0xff3da6, 0xd3b8ff, 0xffffff],
  ice: [0x9fe6ff, 0x5c8bb0, 0xffffff, 0xd6f6ff],
  blood: [0xc4161c, 0xff3b2f, 0x2a0000, 0xffffff],
  mono: [0xffffff, 0xd6d3cc, 0x9a958c, 0xffffff],
  toxic: [0x9cff3d, 0x3dff8b, 0xeaffb8, 0xffffff],
} as const;

export type SchemeName = keyof typeof SCHEMES;
