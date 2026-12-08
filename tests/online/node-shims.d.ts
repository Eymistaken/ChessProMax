/**
 * Ambient declarations for the extra Node built-ins used by the Lichess
 * tests (see tests/analysis/node-shims.d.ts for node:test, node:assert/strict
 * and node:fs). If @types/node is ever added, delete this file.
 */
declare module 'node:crypto' {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: 'hex' | 'base64' | 'base64url'): string;
  }
  export function createHash(algorithm: string): Hash;
}

declare module 'node:module' {
  interface LoadResult {
    format?: string;
    source?: string | Uint8Array;
    shortCircuit?: boolean;
  }
  type NextLoad = (url: string, context?: Record<string, unknown>) => LoadResult;
  interface Hooks {
    load?(url: string, context: Record<string, unknown>, nextLoad: NextLoad): LoadResult;
  }
  /** Node >= 22.15 (in-thread module hooks); undefined on older versions. */
  export const registerHooks: ((hooks: Hooks) => unknown) | undefined;
  /** Node >= 22.13; undefined on older versions. */
  export const stripTypeScriptTypes:
    | ((code: string, opts?: { mode?: 'strip' | 'transform'; sourceMap?: boolean; sourceUrl?: string }) => string)
    | undefined;
}
