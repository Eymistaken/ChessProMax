/**
 * In-app updates from the GitHub releases (Rust side: src-tauri/src/update.rs).
 *
 * Desktop: the Rust updater checks `latest.json` on the newest release. With
 * "update automatically" on (the default) the package downloads in the
 * background as soon as it is found; the AppImage and the portable exe are
 * replaced on the spot, the Windows setup waits until the game restarts or
 * closes. The update card on the title screen then offers "Restart".
 *
 * Android: the page asks the GitHub API for the newest release and the card
 * offers "Update"; one tap downloads the APK and hands it to the system
 * installer (UpdatePlugin.kt).
 *
 * The website never checks: it is always current.
 */
import { platform } from './platform.ts';
import { settings } from './settings.ts';
import { flushSaves } from './storage.ts';
import { LATEST_RELEASE_API, apkFromRelease, compareVersions, type ApkRelease } from './releases.ts';

/** `permission`: Android's "allow from this source" switch is open (Android only). */
export type UpdatePhase = 'idle' | 'available' | 'permission' | 'downloading' | 'installing' | 'ready' | 'error';
/** How the build updates: Linux AppImage, Windows setup, Windows portable exe, Android APK. */
export type UpdateFlavor = 'appImage' | 'installer' | 'portable' | 'android';

export interface UpdateState {
  phase: UpdatePhase;
  version: string;
  flavor: UpdateFlavor | null;
  /** 0..1 while downloading; null when the size is unknown. */
  progress: number | null;
  /**
   * Why it failed: 'aborted' when the player closed Android's install screen,
   * 'permission' when they came back without allowing the app to install.
   */
  error: string | null;
}

type DownloadEvent = { event: 'progress'; data: { received: number; total: number | null } };
type AndroidStatus = { state: string; received: number; total: number; error?: string | null };

const FIRST_CHECK_MS = 6_000;
const RECHECK_MS = 6 * 3600_000;
const LAST_RUN_KEY = 'chesspromax:lastRunVersion';

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

class Updater {
  private s: UpdateState = { phase: 'idle', version: '', flavor: null, progress: null, error: null };
  private listeners = new Set<(s: UpdateState) => void>();
  private apk: ApkRelease | null = null;
  private started = false;
  /** Version the previous run had, when this run is the first after an update. */
  readonly updatedFrom: string | null = lastRunVersion();

  get state(): UpdateState {
    return this.s;
  }

  onChange(fn: (s: UpdateState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<UpdateState>): void {
    this.s = { ...this.s, ...patch };
    for (const fn of this.listeners) fn(this.s);
  }

  /** Checks a few seconds after start and then every few hours (apps only). */
  start(): void {
    if (this.started || platform === 'web') return;
    this.started = true;
    window.setTimeout(() => void this.check(), FIRST_CHECK_MS);
    window.setInterval(() => void this.check(), RECHECK_MS);
  }

  async check(): Promise<void> {
    const { phase } = this.s;
    if (phase === 'permission' || phase === 'downloading' || phase === 'installing' || phase === 'ready') return;
    try {
      if (platform === 'android') await this.checkAndroid();
      else if (platform === 'desktop') await this.checkDesktop();
    } catch (err) {
      // Offline, rate limited or GitHub unreachable: try again next time.
      console.warn('[update] check failed', err);
    }
  }

  private async checkDesktop(): Promise<void> {
    const info = await invoke<{ version: string; flavor: UpdateFlavor } | null>('update_check');
    if (!info) return;
    this.set({ phase: 'available', version: info.version, flavor: info.flavor, progress: null, error: null });
    if (settings.get().autoUpdate) await this.download();
  }

  private async checkAndroid(): Promise<void> {
    const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const apk = apkFromRelease(await res.json());
    if (!apk || compareVersions(apk.version, __APP_VERSION__) <= 0) return;
    this.apk = apk;
    this.set({ phase: 'available', version: apk.version, flavor: 'android', progress: null, error: null });
  }

  /** The update card's button: update, try again, or restart into the new version. */
  async act(): Promise<void> {
    const { phase, flavor } = this.s;
    if (phase === 'ready') return this.restart();
    if (phase !== 'available' && phase !== 'error') return;
    if (flavor === 'android') return this.installAndroid();
    return this.download();
  }

  private async download(): Promise<void> {
    if (this.s.phase === 'downloading') return;
    this.set({ phase: 'downloading', progress: 0, error: null });
    try {
      const { Channel } = await import('@tauri-apps/api/core');
      const onEvent = new Channel<DownloadEvent>();
      onEvent.onmessage = (m) => {
        if (m.event === 'progress') this.set({ progress: m.data.total ? Math.min(1, m.data.received / m.data.total) : null });
      };
      await invoke('update_download', { onEvent });
      this.set({ phase: 'ready', progress: 1 });
    } catch (err) {
      console.warn('[update] download failed', err);
      this.set({ phase: 'error', error: String(err) });
    }
  }

  private async restart(): Promise<void> {
    await flushSaves();
    try {
      await invoke('update_restart');
    } catch (err) {
      this.set({ phase: 'error', error: String(err) });
    }
  }

  private async installAndroid(): Promise<void> {
    const apk = this.apk;
    if (!apk) return;
    this.set({ phase: 'downloading', progress: 0, error: null });
    try {
      await invoke('update_android_install', { url: apk.url, size: apk.size });
    } catch (err) {
      this.set({ phase: 'error', error: String(err) });
      return;
    }
    const poll = async (): Promise<void> => {
      let st: AndroidStatus;
      try {
        st = await invoke<AndroidStatus>('update_android_status');
      } catch (err) {
        this.set({ phase: 'error', error: String(err) });
        return;
      }
      if (st.state === 'error') {
        this.set({ phase: 'error', error: st.error || 'failed' });
        return;
      }
      if (st.state === 'permission') {
        this.set({ phase: 'permission', progress: null });
      } else if (st.state === 'downloading') {
        const total = st.total || apk.size;
        this.set({ phase: 'downloading', progress: total > 0 ? Math.min(1, st.received / total) : null });
      } else if (st.state !== 'idle') {
        // installing, confirm (Android's screen is up) or done: the system closes the app.
        this.set({ phase: 'installing', progress: 1 });
      }
      window.setTimeout(() => void poll(), this.s.phase === 'downloading' ? 400 : 1000);
    };
    void poll();
  }
}

/** The version the previous run had, if this one differs (and records this one). */
function lastRunVersion(): string | null {
  try {
    const prev = localStorage.getItem(LAST_RUN_KEY);
    localStorage.setItem(LAST_RUN_KEY, __APP_VERSION__);
    return prev && compareVersions(prev, __APP_VERSION__) < 0 ? prev : null;
  } catch {
    return null;
  }
}

export const updater = new Updater();
