/**
 * Release lookups shared by the updater (src/core/updater.ts): version
 * comparison and the Android APK in a GitHub release. No DOM or Tauri here,
 * so the tests can import it.
 */

export const REPO = 'Eymistaken/ChessProMax';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;

/** Major, minor and patch of a version like `v1.7.0` or `1.7.0-beta.1`; null when it is not one. */
export function versionParts(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when `a` is older than `b`, positive when newer, 0 when equal or not comparable. */
export function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

export interface ApkRelease {
  version: string;
  url: string;
  size: number;
  /** Hex SHA-256 GitHub lists for the file; empty when it does not. */
  sha256: string;
}

interface GithubAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
}

/**
 * The Android APK of a release from the GitHub API (`/releases/latest`).
 * Null for drafts, pre-releases, unknown tags or a release without an APK.
 */
export function apkFromRelease(release: unknown): ApkRelease | null {
  if (!release || typeof release !== 'object') return null;
  const r = release as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  if (r.draft || r.prerelease || typeof r.tag_name !== 'string') return null;
  const parts = versionParts(r.tag_name);
  if (!parts) return null;
  const assets = Array.isArray(r.assets) ? (r.assets as GithubAsset[]) : [];
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.endsWith('-android.apk'));
  if (!apk || typeof apk.browser_download_url !== 'string' || !apk.browser_download_url.startsWith('https://')) return null;
  const digest = typeof apk.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(apk.digest) : null;
  return {
    version: parts.join('.'),
    url: apk.browser_download_url,
    size: typeof apk.size === 'number' ? apk.size : 0,
    sha256: digest ? digest[1].toLowerCase() : '',
  };
}
