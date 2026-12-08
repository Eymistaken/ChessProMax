/**
 * Durable key/value JSON storage.
 *
 * Inside Tauri the data is written to files in the app data directory by the
 * Rust side (atomic write), and mirrored into localStorage. In a plain browser
 * (dev preview) only localStorage is used.
 */

import { isPhone } from './platform.ts';

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

let invokeFn: InvokeFn | null = null;
const LS_PREFIX = 'chesspromax:';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function getInvoke(): Promise<InvokeFn | null> {
  if (!isTauri) return null;
  if (invokeFn) return invokeFn;
  try {
    const mod = await import('@tauri-apps/api/core');
    invokeFn = mod.invoke as InvokeFn;
  } catch {
    invokeFn = null;
  }
  return invokeFn;
}

/** Calls an app command (desktop and Android builds). Throws on the website. */
export async function invokeApp<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const inv = await getInvoke();
  if (!inv) throw new Error('not in the app');
  return inv<T>(cmd, args);
}

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(LS_PREFIX + key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(LS_PREFIX + key);
    else localStorage.setItem(LS_PREFIX + key, value);
  } catch {
    /* storage may be unavailable */
  }
}

export async function loadJSON<T>(key: string): Promise<T | null> {
  let raw: string | null = null;
  const inv = await getInvoke();
  if (inv) {
    try {
      raw = await inv<string | null>('load_state', { key });
    } catch (err) {
      console.warn('[storage] load_state failed', err);
    }
  }
  if (raw == null) raw = lsGet(key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const pending = new Map<string, { timer: number; value: unknown }>();

/** Save immediately (both backends). */
export async function saveJSON(key: string, value: unknown): Promise<void> {
  const p = pending.get(key);
  if (p) {
    clearTimeout(p.timer);
    pending.delete(key);
  }
  const raw = value === null ? null : JSON.stringify(value);
  lsSet(key, raw);
  const inv = await getInvoke();
  if (inv) {
    try {
      if (raw === null) await inv('delete_state', { key });
      else await inv('save_state', { key, data: raw });
    } catch (err) {
      console.warn('[storage] save_state failed', err);
    }
  }
}

/** Debounced save; the latest value wins. */
export function saveJSONSoon(key: string, value: unknown, delayMs = 400): void {
  const p = pending.get(key);
  if (p) clearTimeout(p.timer);
  const timer = window.setTimeout(() => {
    pending.delete(key);
    void saveJSON(key, value);
  }, delayMs);
  pending.set(key, { timer, value });
}

/** Write every debounced save right now (call before quitting). */
export async function flushSaves(): Promise<void> {
  const entries = [...pending.entries()];
  await Promise.all(entries.map(([key, p]) => saveJSON(key, p.value)));
}

export async function quitApp(): Promise<void> {
  await flushSaves();
  const inv = await getInvoke();
  if (inv) {
    try {
      await inv('quit_app');
      return;
    } catch {
      /* fall through */
    }
  }
  window.close();
}

export async function setFullscreen(on: boolean): Promise<void> {
  const inv = await getInvoke();
  if (inv) {
    try {
      await inv('set_fullscreen', { on });
      return;
    } catch {
      /* fall back to DOM API */
    }
  }
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch {
    /* ignore */
  }
  lockPhonePortrait();
}

/**
 * Website on a phone: keep portrait while full screen (browsers only allow
 * an orientation lock in full screen). Best effort, silently ignored elsewhere.
 */
export function lockPhonePortrait(): void {
  if (!isPhone || typeof document === 'undefined' || !document.fullscreenElement) return;
  const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  o?.lock?.('portrait').catch(() => {});
}

/** Toggle fullscreen (Tauri window or DOM fullscreen). Resolves with the new state. */
export async function toggleFullscreen(): Promise<boolean> {
  const inv = await getInvoke();
  if (inv) {
    try {
      return await inv<boolean>('toggle_fullscreen');
    } catch {
      /* fall back to DOM API */
    }
  }
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch {
    /* ignore */
  }
  lockPhonePortrait();
  return !!document.fullscreenElement;
}
