/**
 * Android back button bridge.
 *
 * In the Android app, MainActivity.kt (src-tauri/gen/android) consumes every
 * system back press (button or gesture), so the app never closes on its own,
 * and dispatches a `cpm:back` CustomEvent on `window`. This module turns that
 * event into a small handler stack: only the most recently registered handler
 * that is still subscribed runs, so an open dialog can take the press before
 * the screen underneath it.
 *
 * To leave the app from a handler (for example on the title screen), call
 * quitApp() from ./storage.ts.
 *
 * On the web and on desktop this is a no-op: nothing is registered and the
 * returned unsubscribe does nothing.
 */
import { platform } from './platform.ts';

const BACK_EVENT = 'cpm:back';

const handlers: Array<() => void> = [];
let listening = false;

function onBackEvent(): void {
  const handler = handlers[handlers.length - 1];
  if (!handler) return;
  try {
    handler();
  } catch (err) {
    console.error('[android] back handler failed', err);
  }
}

/**
 * Run `handler` when the Android back button is pressed. Returns a function
 * that removes the handler again.
 */
export function onAndroidBack(handler: () => void): () => void {
  if (platform !== 'android') return () => {};
  if (!listening) {
    window.addEventListener(BACK_EVENT, onBackEvent);
    listening = true;
  }
  // Wrap so the same function can be registered twice and removed independently.
  const entry = () => handler();
  handlers.push(entry);
  return () => {
    const i = handlers.lastIndexOf(entry);
    if (i >= 0) handlers.splice(i, 1);
  };
}
