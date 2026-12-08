/**
 * Mouse input that a touch screen makes up after a touch.
 *
 * The board claims every touch (see BoardInput), but some web views click the
 * mouse as well. The Linux app's WebKitGTK recognizes taps on its own side:
 * when the page's answer to a touch has not arrived by the time the finger
 * lifts (the page is busy drawing a frame), it also sends a mouse click at the
 * same spot, and a right click after a long press. The board then saw every
 * such tap twice: the touch picked the piece up and the made-up click on the
 * same square put it down again, so the move dots vanished at once.
 *
 * Mouse events while a finger is down, or shortly after one lifted, are taken
 * to be made up from that touch. A real mouse on a device that also has a
 * touch screen is ignored only for that moment.
 */

/** How long after a touch a mouse event still counts as made up from it (ms). */
const GHOST_MS = 1000;
/** A finger "down" this long without any event is taken to have lifted unseen (ms). */
const STALE_MS = 30_000;

let fingers = 0;
let touchAt = -1e9;
let watching = false;

function onTouch(e: TouchEvent): void {
  fingers = e.touches.length;
  touchAt = performance.now();
}

function onPointer(e: PointerEvent): void {
  if (e.pointerType === 'touch') touchAt = performance.now();
}

/** Starts following the touches on the page (once; later calls do nothing). */
export function watchTouches(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const opts = { capture: true, passive: true };
  for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) window.addEventListener(t, onTouch, opts);
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(t, onPointer, opts);
}

/**
 * Whether a mouse event (or a pointer event of the mouse) was made up from a
 * touch rather than coming from a real mouse. Touch and pen input is never a ghost.
 */
export function isTouchGhost(e: MouseEvent): boolean {
  const type = (e as PointerEvent).pointerType;
  if (type !== undefined && type !== 'mouse' && type !== '') return false;
  // Chromium marks the compatibility mouse events of a touch itself.
  const caps = (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } | null }).sourceCapabilities;
  if (caps?.firesTouchEvents) return true;
  const since = performance.now() - touchAt;
  return since < GHOST_MS || (fingers > 0 && since < STALE_MS);
}
