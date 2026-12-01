/**
 * Where the game is running: the website, the desktop app (Linux/Windows
 * Tauri shell) or the Android app (Tauri mobile). Decided once at startup.
 */
export type Platform = 'web' | 'desktop' | 'android';

const tauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';

export const platform: Platform = tauri ? (/Android/i.test(ua) ? 'android' : 'desktop') : 'web';

/** Primary input is touch (phones, tablets, touch smart boards report this too). */
export const isTouch =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints ?? 0) > 1);

function shortSide(): number {
  if (typeof window === 'undefined') return 1080;
  return Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
}

/** Small touch screen (phone). */
export const isPhone = isTouch && shortSide() < 600;

/** Touch screen between a phone and a laptop (tablet). Large touch boards are neither. */
export const isTablet = isTouch && !isPhone && shortSide() < 1100;

/** Rough device class for picking the starting graphics quality. */
export function deviceTier(): 'low' | 'mid' | 'high' {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency || 4;
  if (mem <= 3 || cores <= 2) return 'low';
  if (isPhone || mem <= 4 || cores <= 4) return 'mid';
  if (isTablet) return 'mid';
  return 'high';
}

/** Mark <html> so CSS can adapt (data-platform, is-touch, is-phone, is-tablet). */
export function markDocument(): void {
  const root = document.documentElement;
  root.dataset.platform = platform;
  root.classList.toggle('is-touch', isTouch);
  root.classList.toggle('is-phone', isPhone);
  root.classList.toggle('is-tablet', isTablet);
}
