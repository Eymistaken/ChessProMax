/**
 * Links that leave the game (a Lichess page, the token page) and copying
 * text. The website opens a new tab; the desktop app asks the system to open
 * the player's browser; Android opens the phone's browser. When that fails
 * the link is copied so the player can paste it.
 */

import { isTauri, invokeApp } from '../core/storage.ts';
import { lt } from '../online/strings.ts';
import { toast } from './overlays.ts';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back below */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function openExternal(url: string): Promise<boolean> {
  if (isTauri) {
    try {
      await invokeApp('open_url', { url });
      return true;
    } catch {
      const ok = await copyText(url);
      toast(ok ? lt('linkCopiedOpen') : url, 4200);
      return false;
    }
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    location.assign(url);
    return true;
  }
}
