//! In-app updates from the GitHub releases.
//!
//! Desktop (tauri-plugin-updater): `latest.json` on the newest release names
//! the package for each build and its minisign signature; the package is only
//! used when the signature matches the public key in tauri.conf.json.
//!  - Linux AppImage: the AppImage file is replaced right after the download,
//!    so the next start runs the new version.
//!  - Windows, portable exe (no uninstall.exe next to it): the exe is
//!    replaced the same way. Windows lets a running exe be renamed but not
//!    overwritten, so the old one moves aside to `<exe>.old` first.
//!  - Windows, installed with the NSIS setup: the downloaded installer waits
//!    in memory and runs when the player restarts from the update card, or
//!    when the app closes.
//!
//! Android: the page finds the release through the GitHub API, and
//! UpdatePlugin.kt (src-tauri/gen/android) has the system download the APK and
//! hands it to the package installer.

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle};

/// How this desktop build updates itself.
#[cfg_attr(mobile, allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Flavor {
    AppImage,
    Installer,
    Portable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    flavor: Flavor,
}

#[cfg_attr(mobile, allow(dead_code))]
#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum DownloadEvent {
    Progress { received: u64, total: Option<u64> },
}

/// Looks for a newer release. `None` when there is none, or when this build
/// cannot update itself (Android, a development build, a Linux binary that
/// is not an AppImage).
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    #[cfg(desktop)]
    return desktop::check(&app).await;
    #[cfg(mobile)]
    {
        let _ = app;
        Ok(None)
    }
}

/// Downloads the update found by `update_check` and puts it in place
/// (AppImage, portable exe) or keeps it ready to install (Windows setup).
#[tauri::command]
pub async fn update_download(app: AppHandle, on_event: Channel<DownloadEvent>) -> Result<(), String> {
    #[cfg(desktop)]
    return desktop::download(&app, on_event).await;
    #[cfg(mobile)]
    {
        let _ = (app, on_event);
        Err("unsupported".into())
    }
}

/// Restarts into the downloaded version (on Windows with the setup, runs the
/// installer, which starts the game again when it is done).
#[tauri::command]
pub fn update_restart(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    return desktop::restart(&app);
    #[cfg(mobile)]
    {
        let _ = app;
        Err("unsupported".into())
    }
}

/// Android: starts downloading the APK of `version`. The system carries on with
/// it in the background; `update_android_status` tells how far it is.
#[tauri::command]
pub async fn update_android_download(app: AppHandle, version: String, url: String, size: u64, sha256: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return android::run(&app, "download", serde_json::json!({ "version": version, "url": url, "size": size, "sha256": sha256 }))
        .await
        .map(|_| ());
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, version, url, size, sha256);
        Err("unsupported".into())
    }
}

/// Android: installs the downloaded APK over this app.
#[tauri::command]
pub async fn update_android_install(app: AppHandle) -> Result<(), String> {
    android_command(app, "install").await.map(|_| ())
}

/// Android: deletes the downloaded APK (a newer version is out).
#[tauri::command]
pub async fn update_android_discard(app: AppHandle) -> Result<(), String> {
    android_command(app, "discard").await.map(|_| ())
}

/// Android: state of the APK download and install.
#[tauri::command]
pub async fn update_android_status(app: AppHandle) -> Result<serde_json::Value, String> {
    android_command(app, "status").await
}

/// Android: opens the settings page of Samsung's Auto Blocker.
#[tauri::command]
pub async fn update_android_auto_blocker(app: AppHandle) -> Result<(), String> {
    android_command(app, "openAutoBlocker").await.map(|_| ())
}

/// Runs an UpdatePlugin.kt command that takes no arguments.
async fn android_command(app: AppHandle, command: &str) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    return android::run(&app, command, serde_json::json!({})).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, command);
        Err("unsupported".into())
    }
}

/// Opens a link in the phone's browser (UpdatePlugin.kt `openUrl`).
#[cfg(target_os = "android")]
pub async fn android_open_url(app: &AppHandle, url: String) -> Result<(), String> {
    android::open_url(app, url).await
}

/// Registers what the update commands need (call from the builder).
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("cpm-update")
        .setup(|app, _api| {
            use tauri::Manager as _;
            #[cfg(desktop)]
            {
                app.manage(desktop::State::default());
                desktop::cleanup_portable();
            }
            #[cfg(target_os = "android")]
            {
                let handle = _api.register_android_plugin("app.chesspromax.game", "UpdatePlugin")?;
                app.manage(android::Installer(handle));
            }
            let _ = app;
            Ok(())
        })
        .build()
}

/// Called when the app exits: runs a downloaded Windows installer, quietly
/// and without starting the game again.
pub fn on_exit<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    #[cfg(desktop)]
    desktop::install_on_exit(app);
    #[cfg(mobile)]
    let _ = app;
}

#[cfg(desktop)]
mod desktop {
    use super::{DownloadEvent, Flavor, UpdateInfo};
    use std::sync::Mutex;
    use tauri::{ipc::Channel, AppHandle, Manager, Runtime};
    use tauri_plugin_updater::{Update, UpdaterExt};

    /// Key of the portable exe in latest.json.
    const PORTABLE_TARGET: &str = "windows-x86_64-portable";

    #[derive(Default)]
    pub struct State(Mutex<Inner>);

    #[derive(Default)]
    struct Inner {
        update: Option<Update>,
        /// Downloaded Windows installer, waiting to run.
        staged: Option<Vec<u8>>,
        /// The new version is in place (AppImage, portable) or staged (setup).
        ready: bool,
        downloading: bool,
    }

    fn err(e: impl std::fmt::Display) -> String {
        e.to_string()
    }

    pub fn flavor() -> Option<Flavor> {
        if cfg!(debug_assertions) {
            return None;
        }
        if cfg!(target_os = "linux") {
            return std::env::var_os("APPIMAGE").map(|_| Flavor::AppImage);
        }
        if cfg!(windows) {
            let exe = std::env::current_exe().ok()?;
            let installed = exe.parent().is_some_and(|dir| dir.join("uninstall.exe").is_file());
            return Some(if installed { Flavor::Installer } else { Flavor::Portable });
        }
        None
    }

    fn info(update: &Update, flavor: Flavor) -> UpdateInfo {
        UpdateInfo { version: update.version.clone(), flavor }
    }

    pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
        let Some(flavor) = flavor() else { return Ok(None) };
        let state = app.state::<State>();
        {
            let inner = state.0.lock().map_err(err)?;
            if inner.ready || inner.downloading {
                return Ok(inner.update.as_ref().map(|u| info(u, flavor)));
            }
        }
        let mut builder = app.updater_builder();
        if flavor == Flavor::Portable {
            builder = builder.target(PORTABLE_TARGET);
        }
        let update = builder.build().map_err(err)?.check().await.map_err(err)?;
        let out = update.as_ref().map(|u| info(u, flavor));
        let mut inner = state.0.lock().map_err(err)?;
        if !inner.ready && !inner.downloading {
            inner.update = update;
        }
        Ok(out)
    }

    pub async fn download(app: &AppHandle, on_event: Channel<DownloadEvent>) -> Result<(), String> {
        let flavor = flavor().ok_or("this build does not update itself")?;
        let state = app.state::<State>();
        let update = {
            let mut inner = state.0.lock().map_err(err)?;
            if inner.ready {
                return Ok(());
            }
            if inner.downloading {
                return Err("already downloading".into());
            }
            let update = inner.update.clone().ok_or("no update to download")?;
            inner.downloading = true;
            update
        };
        let result = fetch_and_place(update, flavor, &on_event).await;
        let mut inner = state.0.lock().map_err(err)?;
        inner.downloading = false;
        let staged = result?;
        inner.staged = staged;
        inner.ready = true;
        Ok(())
    }

    /// Downloads (the plugin checks the signature) and installs where that can
    /// happen while the game runs; returns the Windows installer otherwise.
    async fn fetch_and_place(update: Update, flavor: Flavor, on_event: &Channel<DownloadEvent>) -> Result<Option<Vec<u8>>, String> {
        let mut received: u64 = 0;
        let mut reported: u64 = 0;
        let bytes = update
            .download(
                |chunk, total| {
                    received += chunk as u64;
                    if received - reported >= 512 * 1024 || Some(received) == total {
                        reported = received;
                        let _ = on_event.send(DownloadEvent::Progress { received, total });
                    }
                },
                || {},
            )
            .await
            .map_err(err)?;
        match flavor {
            Flavor::Installer => Ok(Some(bytes)),
            Flavor::AppImage => tauri::async_runtime::spawn_blocking(move || update.install(bytes).map_err(err))
                .await
                .map_err(err)?
                .map(|_| None),
            Flavor::Portable => tauri::async_runtime::spawn_blocking(move || replace_portable(&bytes))
                .await
                .map_err(err)?
                .map(|_| None),
        }
    }

    pub fn restart(app: &AppHandle) -> Result<(), String> {
        let flavor = flavor().ok_or("this build does not update itself")?;
        let state = app.state::<State>();
        let mut inner = state.0.lock().map_err(err)?;
        if !inner.ready {
            return Err("the update is not ready".into());
        }
        match flavor {
            Flavor::Installer => {
                let update = inner.update.take().ok_or("no update")?;
                let bytes = inner.staged.take().ok_or("no installer")?;
                drop(inner);
                // Runs the installer and exits; the installer starts the game again.
                update.restart_after_install(true).install(bytes).map_err(err)
            }
            Flavor::Portable => {
                drop(inner);
                let exe = std::env::current_exe().map_err(err)?;
                std::process::Command::new(exe).spawn().map_err(err)?;
                app.exit(0);
                Ok(())
            }
            Flavor::AppImage => {
                drop(inner);
                #[cfg(target_os = "linux")]
                close_on_exec_all();
                app.restart()
            }
        }
    }

    /// The AppImage runtime keeps the old version mounted for as long as the
    /// game holds one end of a pipe, and that descriptor is not close-on-exec.
    /// Without this the relaunched game would inherit it, and the old mount,
    /// together with the replaced file it still reads from, would stay around
    /// until the new version quits.
    #[cfg(target_os = "linux")]
    fn close_on_exec_all() {
        let Ok(dir) = std::fs::read_dir("/proc/self/fd") else { return };
        let fds: Vec<i32> = dir
            .filter_map(|entry| entry.ok()?.file_name().to_str()?.parse().ok())
            .filter(|&fd| fd > 2)
            .collect();
        for fd in fds {
            // SAFETY: F_GETFD/F_SETFD only change the descriptor's flags; a
            // descriptor that has been closed in the meantime makes them fail.
            unsafe {
                let flags = libc::fcntl(fd, libc::F_GETFD);
                if flags >= 0 && flags & libc::FD_CLOEXEC == 0 {
                    libc::fcntl(fd, libc::F_SETFD, flags | libc::FD_CLOEXEC);
                }
            }
        }
    }

    pub fn install_on_exit<R: Runtime>(app: &AppHandle<R>) {
        let Some(state) = app.try_state::<State>() else { return };
        let Ok(mut inner) = state.0.lock() else { return };
        if let (Some(update), Some(bytes)) = (inner.update.take(), inner.staged.take()) {
            drop(inner);
            if let Err(e) = update.restart_after_install(false).install(bytes) {
                log_error(&format!("update install on exit failed: {e}"));
            }
        }
    }

    fn log_error(msg: &str) {
        eprintln!("[update] {msg}");
    }

    fn sibling(exe: &std::path::Path, ext: &str) -> std::path::PathBuf {
        let mut name = exe.as_os_str().to_owned();
        name.push(".");
        name.push(ext);
        name.into()
    }

    /// Puts the new portable exe where the running one is: the running file
    /// is renamed to `<exe>.old` (deleted at the next start) and the new one
    /// takes its name, so shortcuts keep working.
    fn replace_portable(bytes: &[u8]) -> Result<(), String> {
        let exe = std::env::current_exe().map_err(err)?;
        let new = sibling(&exe, "new");
        let old = sibling(&exe, "old");
        std::fs::write(&new, bytes).map_err(|e| format!("cannot write next to the game: {e}"))?;
        let _ = std::fs::remove_file(&old);
        if let Err(e) = std::fs::rename(&exe, &old) {
            let _ = std::fs::remove_file(&new);
            return Err(format!("cannot move the running game aside: {e}"));
        }
        if let Err(e) = std::fs::rename(&new, &exe) {
            let _ = std::fs::rename(&old, &exe);
            let _ = std::fs::remove_file(&new);
            return Err(format!("cannot put the new game in place: {e}"));
        }
        Ok(())
    }

    /// Removes what a portable update left behind. The previous process may
    /// still be closing, so this retries for a few seconds in the background.
    pub fn cleanup_portable() {
        if flavor() != Some(Flavor::Portable) {
            return;
        }
        let Ok(exe) = std::env::current_exe() else { return };
        let _ = std::fs::remove_file(sibling(&exe, "new"));
        let old = sibling(&exe, "old");
        if !old.exists() {
            return;
        }
        std::thread::spawn(move || {
            for _ in 0..20 {
                if std::fs::remove_file(&old).is_ok() || !old.exists() {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(500));
            }
        });
    }
}

#[cfg(target_os = "android")]
mod android {
    use tauri::{plugin::PluginHandle, AppHandle, Manager, Wry};

    pub struct Installer(pub PluginHandle<Wry>);

    pub async fn run(app: &AppHandle, command: &str, payload: serde_json::Value) -> Result<serde_json::Value, String> {
        let installer = app.try_state::<Installer>().ok_or("update plugin not loaded")?;
        installer
            .0
            .run_mobile_plugin_async::<serde_json::Value>(command, payload)
            .await
            .map_err(|e| e.to_string())
    }

    pub async fn open_url(app: &AppHandle, url: String) -> Result<(), String> {
        run(app, "openUrl", serde_json::json!({ "url": url })).await.map(|_| ())
    }
}
