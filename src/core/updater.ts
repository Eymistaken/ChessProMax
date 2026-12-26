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
 * offers "Update"; one tap has the system download the APK and then hands it
 * to the installer (UpdatePlugin.kt). The download goes on without the app;
 * a game that was closed in between finds the file at the next start and
 * offers to go on with the install, unless a newer release is out by then.
 *
 * The same state is shown by the card on the title screen (ui/updateCard.ts)
 * and by Settings → Updates. The website never checks: it is always current.
 */
import { platform } from './platform.ts';
import { settings } from './settings.ts';
import { flushSaves } from './storage.ts';
import { LATEST_RELEASE_API, apkFromRelease, compareVersions, type ApkRelease } from './releases.ts';
import { androidBusy, androidView, type AndroidStatus, type AutoBlocker } from './androidUpdate.ts';

/**
 * Android only: `permission` (Android's "allow from this source" switch is
 * open), `downloaded` (the APK is here and waits to be installed).
 */
export type UpdatePhase = 'idle' | 'available' | 'permission' | 'downloading' | 'downloaded' | 'installing' | 'ready' | 'error';
/** How the build updates: Linux AppImage, Windows setup, Windows portable exe, Android APK. */
export type UpdateFlavor = 'appImage' | 'installer' | 'portable' | 'android';

export interface UpdateState {
  phase: UpdatePhase;
  version: string;
  flavor: UpdateFlavor | null;
  /** 0..1 while downloading; null when the size is unknown. */
  progress: number | null;
  /** The download is on hold until there is a connection (Android). */
  waiting: boolean;
  /** Why it failed; 'storage' when the phone is full. */
  error: string | null;
  /**
   * Why it stopped although nothing is wrong (Android): 'aborted' when the
   * player closed the install screen, 'blocked' when the phone refused the
   * install, 'permission' when they came back without allowing it.
   */
  note: string | null;
  /** Samsung's Auto Blocker, which stops updates from outside a store. */
  autoBlocker: AutoBlocker;
  /** Result of the last look for a new version. */
  check: 'none' | 'checking' | 'current' | 'found' | 'failed';
}

type DownloadEvent = { event: 'progress'; data: { received: number; total: number | null } };

const FIRST_CHECK_MS = 6_000;
const RECHECK_MS = 6 * 3600_000;
const LAST_RUN_KEY = 'chesspromax:lastRunVersion';

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

class Updater {
  private s: UpdateState = {
    phase: 'idle',
    version: '',
    flavor: null,
    progress: null,
    waiting: false,
    error: null,
    note: null,
    autoBlocker: 'none',
    check: 'none',
  };
  private listeners = new Set<(s: UpdateState) => void>();
  private apk: ApkRelease | null = null;
  private started = false;
  private checking: Promise<void> | null = null;
  private pollTimer = 0;
  /** Version the previous run had, when this run is the first after an update. */
  readonly updatedFrom: string | null = lastRunVersion();
  /** False while a game is on: Android closes the app to install, so that waits. */
  mayInterrupt: () => boolean = () => true;

  get state(): UpdateState {
    return this.s;
  }

  onChange(fn: (s: UpdateState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<UpdateState>): void {
    const keys = Object.keys(patch) as (keyof UpdateState)[];
    if (keys.every((k) => this.s[k] === patch[k])) return;
    this.s = { ...this.s, ...patch };
    for (const fn of [...this.listeners]) fn(this.s);
  }

  /** Checks a few seconds after start and then every few hours (apps only). */
  start(): void {
    if (this.started || platform === 'web') return;
    this.started = true;
    if (platform === 'android') {
      void this.resumeAndroid();
      // Back from Settings, the install screen or the home screen.
      window.addEventListener('cpm:foreground', () => void this.poll());
    } else {
      window.setTimeout(() => void this.check(), FIRST_CHECK_MS);
    }
    window.setInterval(() => void this.check(), RECHECK_MS);
  }

  /** Looks for a newer release. Settings shows the outcome (`state.check`). */
  check(): Promise<void> {
    if (platform === 'web') return Promise.resolve();
    this.checking ??= this.lookUp().finally(() => (this.checking = null));
    return this.checking;
  }

  private async lookUp(): Promise<void> {
    const { phase } = this.s;
    if (phase === 'permission' || phase === 'downloading' || phase === 'installing' || phase === 'ready') return;
    this.set({ check: 'checking' });
    try {
      const found = platform === 'android' ? await this.checkAndroid() : await this.checkDesktop();
      this.set({ check: found ? 'found' : 'current' });
    } catch (err) {
      // Offline, rate limited or GitHub unreachable: try again next time.
      console.warn('[update] check failed', err);
      this.set({ check: 'failed' });
    }
  }

  /** The button on the card and in Settings: update, go on, try again, or restart into the new version. */
  async act(): Promise<void> {
    const { phase, flavor } = this.s;
    if (phase === 'ready') return this.restart();
    if (phase !== 'available' && phase !== 'downloaded' && phase !== 'error') return;
    if (flavor === 'android') return this.updateAndroid();
    return this.download();
  }

  // --------------------------------------------------------------- desktop

  private async checkDesktop(): Promise<boolean> {
    const info = await invoke<{ version: string; flavor: UpdateFlavor } | null>('update_check');
    if (!info) return false;
    this.set({ phase: 'available', version: info.version, flavor: info.flavor, progress: null, error: null });
    // Not awaited: the check is done, the download reports on its own.
    if (settings.get().autoUpdate) void this.download();
    return true;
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

  // --------------------------------------------------------------- Android

  /**
   * First look after the start. With an APK already on the phone (or on its
   * way) the release is checked right away, so the card offers the newest
   * version from the start instead of changing its mind.
   */
  private async resumeAndroid(): Promise<void> {
    const st = await this.androidStatus();
    if (!st || st.state === 'idle') {
      window.setTimeout(() => void this.check(), FIRST_CHECK_MS);
      return;
    }
    await this.check();
    await this.poll();
  }

  private async checkAndroid(): Promise<boolean> {
    const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const apk = apkFromRelease(await res.json());
    this.apk = apk && compareVersions(apk.version, __APP_VERSION__) > 0 ? apk : null;
    await this.poll();
    return !!this.apk;
  }

  private async androidStatus(): Promise<AndroidStatus | null> {
    try {
      return await invoke<AndroidStatus>('update_android_status');
    } catch (err) {
      console.warn('[update] no status', err);
      return null;
    }
  }

  /** Downloads the newest release, or installs it when it is already here. */
  private async updateAndroid(): Promise<void> {
    try {
      if (this.s.phase === 'downloaded') {
        await flushSaves();
        await invoke('update_android_install');
      } else if (this.apk) {
        await invoke('update_android_download', { ...this.apk });
      } else {
        // An error from a start without a connection: look again first.
        return await this.check();
      }
    } catch (err) {
      this.set({ phase: 'error', error: String(err) });
      return;
    }
    await this.poll();
  }

  /** Opens the settings page of Samsung's Auto Blocker. */
  async openAutoBlocker(): Promise<void> {
    try {
      await invoke('update_android_auto_blocker');
    } catch (err) {
      console.warn('[update] cannot open the settings page', err);
    }
  }

  /** Reads what the phone is doing, and keeps reading while that changes on its own. */
  private async poll(): Promise<void> {
    window.clearTimeout(this.pollTimer);
    const st = await this.androidStatus();
    window.clearTimeout(this.pollTimer);
    if (!st) return;
    const view = androidView(st, this.apk?.version ?? null, __APP_VERSION__);
    if (view.stale) {
      try {
        await invoke('update_android_discard');
      } catch (err) {
        console.warn('[update] cannot delete the old download', err);
      }
    }
    this.set({
      phase: view.phase,
      version: view.version,
      flavor: 'android',
      progress: view.progress,
      waiting: view.waiting,
      note: view.note,
      error: view.error,
      autoBlocker: st.autoBlocker,
    });
    if (view.stale || !androidBusy(st)) return;
    if (st.state === 'downloaded' && !document.hidden && this.mayInterrupt()) {
      // The player asked for this update; nothing left to ask.
      return this.updateAndroid();
    }
    this.pollTimer = window.setTimeout(() => void this.poll(), st.state === 'downloading' ? 500 : 1000);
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
