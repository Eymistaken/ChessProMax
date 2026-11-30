/**
 * Build public/assets/data/openings.json from the lichess chess-openings
 * dataset (https://github.com/lichess-org/chess-openings, CC0 / public domain).
 *
 * Usage:
 *   node scripts/analysis/build-openings.ts <dir-with-a..e.tsv> [out.json]
 *
 * Each TSV row is `eco<TAB>name<TAB>pgn`. Every PGN is replayed with chess.js
 * and the final position is keyed by epdKey() (first four FEN fields with a
 * normalized en passant square), the same key the runtime lookup uses. When a
 * position is reached by several rows (transpositions), the row with the
 * shortest move sequence wins, then the first in file order.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Chess } from 'chess.js';
import { epdKey } from '../../src/analysis/board.ts';

declare const process: { argv: string[]; exit(code: number): never };

const dir = process.argv[2];
const out = resolve(process.argv[3] ?? 'public/assets/data/openings.json');
if (!dir) {
  console.error('usage: node scripts/analysis/build-openings.ts <dir-with-tsv> [out.json]');
  process.exit(1);
}

interface Entry { eco: string; name: string; plies: number }
const entries = new Map<string, Entry>();
let rows = 0;
let failed = 0;
let duplicates = 0;

for (const letter of ['a', 'b', 'c', 'd', 'e']) {
  const file = join(dir, `${letter}.tsv`);
  if (!existsSync(file)) {
    console.error(`missing ${file}`);
    process.exit(1);
  }
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const [eco, name, pgn] = line.split('\t');
    if (!eco || !name || !pgn) continue;
    rows++;
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch {
      failed++;
      continue;
    }
    const key = epdKey(chess.fen());
    const plies = chess.history().length;
    const prev = entries.get(key);
    if (prev) {
      duplicates++;
      if (prev.plies <= plies) continue;
    }
    entries.set(key, { eco, name, plies });
  }
}

const json: Record<string, { eco: string; name: string }> = {};
for (const [k, v] of entries) json[k] = { eco: v.eco, name: v.name };
writeFileSync(out, JSON.stringify(json));
console.log(`rows ${rows}, positions ${entries.size}, duplicate positions ${duplicates}, unparsable ${failed} -> ${out}`);
