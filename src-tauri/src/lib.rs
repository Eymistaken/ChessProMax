mod links;
mod update;

use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, WebviewWindow};

/// Directory for saved games and settings (Linux: ~/.local/share/<identifier>,
/// Android: the app's private data directory).
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 64
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Atomically write `<key>.json` (write to a temp file, then rename).
#[tauri::command]
fn save_state(app: AppHandle, key: String, data: String) -> Result<(), String> {
    if !valid_key(&key) {
        return Err("invalid key".into());
    }
    let dir = data_dir(&app)?;
    let tmp = dir.join(format!("{key}.json.tmp"));
    let dst = dir.join(format!("{key}.json"));
    fs::write(&tmp, data.as_bytes()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &dst).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn load_state(app: AppHandle, key: String) -> Result<Option<String>, String> {
    if !valid_key(&key) {
        return Err("invalid key".into());
    }
    let path = data_dir(&app)?.join(format!("{key}.json"));
    match fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn delete_state(app: AppHandle, key: String) -> Result<(), String> {
    if !valid_key(&key) {
        return Err("invalid key".into());
    }
    let path = data_dir(&app)?.join(format!("{key}.json"));
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(desktop)]
#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let on = !window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(on).map_err(|e| e.to_string())?;
    Ok(on)
}

/// On mobile the activity is always full screen (Android: immersive mode set
/// up in MainActivity.kt), so there is nothing to toggle.
#[cfg(mobile)]
#[tauri::command]
fn toggle_fullscreen(_window: WebviewWindow) -> Result<bool, String> {
    Ok(true)
}

#[cfg(desktop)]
#[tauri::command]
fn set_fullscreen(window: WebviewWindow, on: bool) -> Result<(), String> {
    window.set_fullscreen(on).map_err(|e| e.to_string())
}

#[cfg(mobile)]
#[tauri::command]
fn set_fullscreen(_window: WebviewWindow, _on: bool) -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Downloaded Stockfish builds (engine script + WASM), kept in <data>/engines.
// The page downloads and verifies the files; these commands only store them.
// Files arrive in base64 pieces of a few MB: Android's WebView cannot hand a
// raw request body to the app, so Tauri would turn the bytes into a JSON
// number array, which for a 100 MB network exhausts the phone's memory.
// ---------------------------------------------------------------------------

fn valid_engine_file(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 96
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

fn engines_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("engines");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Writes one piece of an engine file into `<name>.tmp`. Pieces come in
/// order; offset 0 starts the file over, any other offset must be the
/// current end of the file.
#[tauri::command]
fn engine_store_chunk(app: AppHandle, name: String, offset: u64, data: String) -> Result<(), String> {
    use base64::Engine as _;
    use std::io::Write as _;
    if !valid_engine_file(&name) {
        return Err("invalid engine file name".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    let tmp = engines_dir(&app)?.join(format!("{name}.tmp"));
    let mut file = if offset == 0 {
        fs::File::create(&tmp)
    } else {
        fs::OpenOptions::new().append(true).open(&tmp)
    }
    .map_err(|e| e.to_string())?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    if len != offset {
        return Err(format!("engine file piece out of order ({offset}, file has {len})"));
    }
    file.write_all(&bytes).map_err(|e| e.to_string())?;
    Ok(())
}

/// Moves a fully written `<name>.tmp` into place once its size is right.
#[tauri::command]
fn engine_store_finish(app: AppHandle, name: String, size: u64) -> Result<(), String> {
    if !valid_engine_file(&name) {
        return Err("invalid engine file name".into());
    }
    let dir = engines_dir(&app)?;
    let tmp = dir.join(format!("{name}.tmp"));
    let len = fs::metadata(&tmp).map_err(|e| e.to_string())?.len();
    if len != size {
        let _ = fs::remove_file(&tmp);
        return Err(format!("stored {len} of {size} bytes"));
    }
    fs::rename(&tmp, dir.join(&name)).map_err(|e| e.to_string())
}

/// Reads one engine file back as raw bytes.
#[tauri::command]
fn engine_read(app: AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    if !valid_engine_file(&name) {
        return Err("invalid engine file name".into());
    }
    let bytes = fs::read(engines_dir(&app)?.join(&name)).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Names and sizes of the stored engine files.
#[tauri::command]
fn engine_list(app: AppHandle) -> Result<Vec<(String, u64)>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(engines_dir(&app)?).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !valid_engine_file(&name) || name.ends_with(".tmp") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                out.push((name, meta.len()));
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn engine_delete(app: AppHandle, name: String) -> Result<(), String> {
    if !valid_engine_file(&name) {
        return Err("invalid engine file name".into());
    }
    match fs::remove_file(engines_dir(&app)?.join(&name)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Development aid: write a PNG snapshot of the canvas to the data dir.
#[tauri::command]
fn debug_snapshot(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    if !cfg!(debug_assertions) || !valid_key(&name) {
        return Err("unavailable".into());
    }
    let path = data_dir(&app)?.join(format!("{name}.png"));
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Closes the app (on Android this finishes the activity task).
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(target_os = "linux")]
fn tune_webkit(window: &WebviewWindow) {
    use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};
    let _ = window.with_webview(|webview| {
        let view = webview.inner();
        if let Some(settings) = view.settings() {
            settings.set_enable_webgl(true);
            settings.set_enable_webaudio(true);
            settings.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Always);
            settings.set_media_playback_requires_user_gesture(false);
            settings.set_javascript_can_access_clipboard(true);
            settings.set_enable_developer_extras(cfg!(debug_assertions));
            settings.set_enable_write_console_messages_to_stdout(cfg!(debug_assertions));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    {
        // The DMA-BUF renderer shows a blank window on some NVIDIA setups.
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
            && std::path::Path::new("/proc/driver/nvidia").exists()
        {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }

    let builder = tauri::Builder::default().plugin(update::plugin());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    // Lichess sign-in coming back into the game's web view.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(links::sign_in_return());

    builder
        .invoke_handler(tauri::generate_handler![
            save_state,
            load_state,
            delete_state,
            toggle_fullscreen,
            set_fullscreen,
            debug_snapshot,
            quit_app,
            engine_store_chunk,
            engine_store_finish,
            engine_read,
            engine_list,
            engine_delete,
            update::update_check,
            update::update_download,
            update::update_restart,
            update::update_android_download,
            update::update_android_install,
            update::update_android_discard,
            update::update_android_status,
            update::update_android_auto_blocker,
            links::open_url,
            links::oauth_listen,
            links::oauth_poll,
            links::oauth_cancel
        ])
        .setup(|app| {
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                tune_webkit(&window);
            }
            let _ = app;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building ChessProMax")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                update::on_exit(app);
            }
        });
}
