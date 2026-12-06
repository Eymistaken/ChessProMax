#!/usr/bin/env node
// Writes latest.json, the update manifest the desktop apps read
// (tauri-plugin-updater, see src-tauri/src/update.rs), from the release files:
//
//   node scripts/release/latest-json.mjs <dir> <tag> > <dir>/latest.json
//
// <dir> holds the files of the release with their .sig files next to them
// (signatures from `tauri build` with createUpdaterArtifacts, or
// `tauri signer sign --app-version`):
//   ChessProMax-<v>-x86_64.AppImage(.sig)              -> linux-x86_64
//   ChessProMax-<v>-windows-x64-setup.exe(.sig)        -> windows-x86_64
//   ChessProMax-<v>-windows-x64-portable.exe(.sig)     -> windows-x86_64-portable
// The download URLs point at the GitHub release of <tag>.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO = 'Eymistaken/ChessProMax';

/** Updater targets and the file suffix that serves each. */
const TARGETS = [
  { suffix: '-x86_64.AppImage', keys: ['linux-x86_64-appimage', 'linux-x86_64'] },
  { suffix: '-windows-x64-setup.exe', keys: ['windows-x86_64-nsis', 'windows-x86_64'] },
  { suffix: '-windows-x64-portable.exe', keys: ['windows-x86_64-portable'] },
];

/**
 * @param {string[]} files  names in the release directory
 * @param {(name: string) => string} readSig  contents of a .sig file
 * @param {{ tag: string, date?: Date, repo?: string }} opts
 */
export function buildManifest(files, readSig, { tag, date = new Date(), repo = REPO }) {
  const version = tag.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a release tag: ${tag}`);
  const platforms = {};
  for (const { suffix, keys } of TARGETS) {
    const name = files.find((f) => f === `ChessProMax-${version}${suffix}`);
    if (!name) throw new Error(`missing ChessProMax-${version}${suffix}`);
    if (!files.includes(`${name}.sig`)) throw new Error(`missing ${name}.sig`);
    const signature = readSig(`${name}.sig`).trim();
    if (!signature) throw new Error(`empty ${name}.sig`);
    const url = `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)}`;
    for (const key of keys) platforms[key] = { signature, url };
  }
  return {
    version,
    notes: `https://github.com/${repo}/releases/tag/${tag}`,
    pub_date: date.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    platforms,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, tag] = process.argv.slice(2);
  if (!dir || !tag) {
    console.error('usage: latest-json.mjs <dir> <tag>');
    process.exit(2);
  }
  const manifest = buildManifest(readdirSync(dir), (name) => readFileSync(join(dir, name), 'utf8'), { tag });
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}
