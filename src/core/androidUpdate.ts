/**
 * What the Android updater (UpdatePlugin.kt) reports, and what the player is
 * told about it. No DOM or Tauri here, so the tests can import it.
 */
import { compareVersions } from './releases.ts';

/** State of the APK download and install; see UpdatePlugin.kt for what each one means. */
export interface AndroidStatus {
  state: 'idle' | 'permission' | 'downloading' | 'downloaded' | 'installing' | 'confirm' | 'done' | 'error';
  /** Version of the APK that is here or on its way; empty when there is none. */
  version: string;
  received: number;
  total: number;
  /** The download waits for a connection. */
  waiting: boolean;
  error?: string | null;
  note?: string | null;
  /** The player asked for it since the app started: install as soon as it is here. */
  auto: boolean;
  autoBlocker: AutoBlocker;
}

/** Samsung's Auto Blocker: `unknown` when the phone has it but does not say whether it is on. */
export type AutoBlocker = 'on' | 'off' | 'unknown' | 'none';

export type AndroidPhase = 'idle' | 'available' | 'permission' | 'downloading' | 'downloaded' | 'installing' | 'error';

export interface AndroidView {
  phase: AndroidPhase;
  version: string;
  /** 0..1 while downloading; null when the size is unknown. */
  progress: number | null;
  waiting: boolean;
  note: string | null;
  error: string | null;
  /** The phone holds an APK that a newer release has overtaken: delete it. */
  stale: boolean;
}

/** Combines what the phone holds with the newest release (`latest`, null while unknown). */
export function androidView(st: AndroidStatus, latest: string | null, current: string): AndroidView {
  const newest = latest && compareVersions(latest, current) > 0 ? latest : null;
  const view: AndroidView = {
    phase: 'idle',
    version: st.version || newest || '',
    progress: null,
    waiting: false,
    note: st.note || null,
    error: null,
    stale: false,
  };
  const overtaken = !!newest && !!st.version && compareVersions(newest, st.version) > 0;
  if (overtaken && (st.state === 'downloaded' || st.state === 'downloading' || st.state === 'error')) {
    return { ...view, phase: 'available', version: newest, note: null, stale: true };
  }
  switch (st.state) {
    case 'permission':
      return { ...view, phase: 'permission' };
    case 'downloading':
      return { ...view, phase: 'downloading', waiting: st.waiting, progress: st.total > 0 ? Math.min(1, st.received / st.total) : null };
    case 'downloaded':
      return { ...view, phase: 'downloaded' };
    case 'installing':
    case 'confirm':
    case 'done':
      // `confirm`: Android's screen is up. `done`: the system closes the app any moment.
      return { ...view, phase: 'installing' };
    case 'error':
      return { ...view, phase: 'error', error: st.error || 'failed' };
    default:
      return newest ? { ...view, phase: 'available', version: newest } : view;
  }
}

/** The state changes on its own, so keep asking for it. */
export function androidBusy(st: AndroidStatus): boolean {
  return st.state === 'permission' || st.state === 'downloading' || st.state === 'installing' || st.state === 'confirm' || (st.state === 'downloaded' && st.auto);
}
