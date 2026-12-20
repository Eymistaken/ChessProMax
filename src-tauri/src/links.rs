//! Links that leave the game, and the Lichess sign-in in the system browser.
//!
//! `open_url` opens a page in the player's own browser: on Linux through
//! xdg-open, with the AppImage's private libraries and settings taken out of
//! the browser's environment (a browser started with the AppImage's
//! LD_LIBRARY_PATH or GTK modules can crash or look wrong); on Windows
//! through the system's URL handler; on Android through UpdatePlugin.kt.
//!
//! System browser sign-in on desktop and Android: Lichess only sends the browser back to an http(s)
//! address, and the desktop window lives at tauri://localhost. So
//! `oauth_listen` opens a one-shot listener on 127.0.0.1 (a free port) that
//! answers the browser's return with a short "you can go back to the game"
//! page and keeps the query (code and state) for `oauth_poll`. The page
//! checks the state and trades the code for a token itself.
//!
//! The regular Android sign-in happens in the game's own web view, which lives at
//! http://tauri.localhost: an address the web view serves from the app's
//! files, not a real server. When Lichess redirects back to it, Android's
//! web view does not serve the redirect from the app's files: it sends it to
//! the network, where plain http is refused (ERR_CLEARTEXT_NOT_PERMITTED).
//! `sign_in_return` stops that redirect before it leaves and loads the same
//! address the way the game itself is loaded, so the page starts with
//! Lichess's answer in its address and finishes the sign-in.

use tauri::AppHandle;

/// Pages the game opens: Lichess and the project's GitHub page. Development
/// builds also allow a local stand-in for Lichess (tests).
fn allowed_url(url: &str) -> bool {
    if url.len() > 2048 || url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"' || c == '\'' || c == '`') {
        return false;
    }
    if url.starts_with("https://lichess.org/") || url.starts_with("https://github.com/Eymistaken/ChessProMax") {
        return true;
    }
    cfg!(debug_assertions) && (url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:"))
}

#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !allowed_url(&url) {
        return Err("this link is not allowed".into());
    }
    #[cfg(target_os = "android")]
    return crate::update::android_open_url(&app, url).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        desktop::open(&url)
    }
}

#[tauri::command]
pub fn oauth_listen(app: AppHandle) -> Result<u16, String> {
    oauth::listen(app)
}

/// The query Lichess sent the browser back with (`code=…&state=…` or
/// `error=…`), once; `None` while the player is still on Lichess.
#[tauri::command]
pub fn oauth_poll() -> Option<String> {
    oauth::poll()
}

/// Android: catches Lichess's redirect back to the game (see the top of this file).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn sign_in_return<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("sign-in-return")
        .on_navigation(|webview, url| {
            if !is_sign_in_return(url) || !first_time(url.as_str()) {
                return true;
            }
            let webview = webview.clone();
            let url = url.clone();
            // Not from inside the web view's own navigation callback.
            std::thread::spawn(move || {
                let _ = webview.navigate(url);
            });
            false
        })
        .build()
}

/// Lichess sending the browser back to the game's own address with its answer.
fn is_sign_in_return(url: &tauri::Url) -> bool {
    url.scheme() == "http"
        && url.host_str() == Some("tauri.localhost")
        && url.query_pairs().any(|(k, _)| k == "code" || k == "error")
}

/// The same return is only redirected once: should loading it come back
/// through here, it goes on as it is rather than round and round.
fn first_time(url: &str) -> bool {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    static LAST: Mutex<Option<(String, Instant)>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((u, at)) = last.as_ref() {
        if u == url && at.elapsed() < Duration::from_secs(10) {
            return false;
        }
    }
    *last = Some((url.to_string(), Instant::now()));
    true
}

#[tauri::command]
pub fn oauth_cancel() {
    oauth::cancel();
}

#[cfg(not(target_os = "android"))]
mod desktop {
    use std::process::{Command, Stdio};

    #[cfg(target_os = "linux")]
    fn clean_env(cmd: &mut Command) {
        // Variables the AppImage's start script (and its GTK and GStreamer
        // hooks) set for the game itself.
        const APPIMAGE_VARS: &[&str] = &[
            "APPDIR",
            "APPIMAGE",
            "ARGV0",
            "OWD",
            "LD_PRELOAD",
            "GDK_BACKEND",
            "GDK_PIXBUF_MODULE_FILE",
            "GDK_PIXBUF_MODULEDIR",
            "GIO_EXTRA_MODULES",
            "GIO_MODULE_DIR",
            "GSETTINGS_SCHEMA_DIR",
            "GTK_DATA_PREFIX",
            "GTK_EXE_PREFIX",
            "GTK_IM_MODULE_FILE",
            "GTK_PATH",
            "GTK_THEME",
            "GST_PLUGIN_PATH",
            "GST_PLUGIN_PATH_1_0",
            "GST_PLUGIN_SCANNER",
            "GST_PLUGIN_SCANNER_1_0",
            "GST_PLUGIN_SYSTEM_PATH",
            "GST_PLUGIN_SYSTEM_PATH_1_0",
            "GST_REGISTRY",
            "GST_REGISTRY_1_0",
            "PYTHONHOME",
            "PYTHONPATH",
            "PERLLIB",
            "QT_PLUGIN_PATH",
            "WEBKIT_DISABLE_DMABUF_RENDERER",
        ];
        let appdir = match std::env::var("APPDIR") {
            Ok(d) if !d.is_empty() => d,
            _ => return,
        };
        // Lists of paths (PATH, LD_LIBRARY_PATH, XDG_DATA_DIRS…): keep the
        // system's entries, drop the AppImage's.
        for (key, value) in std::env::vars_os() {
            let value = value.to_string_lossy();
            if !value.contains(appdir.as_str()) {
                continue;
            }
            let kept: Vec<&str> = value
                .split(':')
                .filter(|p| !p.is_empty() && !p.starts_with(appdir.as_str()))
                .collect();
            if kept.is_empty() {
                cmd.env_remove(&key);
            } else {
                cmd.env(&key, kept.join(":"));
            }
        }
        for key in APPIMAGE_VARS {
            cmd.env_remove(key);
        }
    }

    fn spawn(mut cmd: Command) -> std::io::Result<()> {
        let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
        // Reap it so it does not stay behind as a zombie.
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub fn open(url: &str) -> Result<(), String> {
        let mut last = String::from("no opener found");
        for (prog, args) in [("xdg-open", &[][..]), ("gio", &["open"][..])] {
            let mut cmd = Command::new(prog);
            cmd.args(args).arg(url);
            clean_env(&mut cmd);
            match spawn(cmd) {
                Ok(()) => return Ok(()),
                Err(e) => last = format!("{prog}: {e}"),
            }
        }
        Err(last)
    }

    #[cfg(target_os = "windows")]
    pub fn open(url: &str) -> Result<(), String> {
        use std::os::windows::process::CommandExt as _;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut cmd = Command::new("rundll32");
        cmd.args(["url.dll,FileProtocolHandler", url]).creation_flags(CREATE_NO_WINDOW);
        spawn(cmd).map_err(|e| e.to_string())
    }

    #[cfg(target_os = "macos")]
    pub fn open(url: &str) -> Result<(), String> {
        let mut cmd = Command::new("open");
        cmd.arg(url);
        spawn(cmd).map_err(|e| e.to_string())
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    pub fn open(_url: &str) -> Result<(), String> {
        Err("unsupported".into())
    }
}

mod oauth {
    use std::io::{Read as _, Write as _};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::AppHandle;
    #[cfg(desktop)]
    use tauri::Manager as _;

    /// Each `listen` starts a new generation; an older listener stops.
    static GENERATION: AtomicU64 = AtomicU64::new(0);
    static RESULT: Mutex<Option<String>> = Mutex::new(None);

    const WAIT: Duration = Duration::from_secs(10 * 60);

    const PAGE: &str = r#"<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChessProMax</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#0a0908;color:#efe7d6;font:16px/1.5 system-ui,sans-serif;text-align:center}
main{max-width:30em;padding:2em}b{display:block;font-size:2.6em;color:#d8b25a;line-height:1}h1{font-size:1.4em;margin:.6em 0 .3em}p{margin:.2em 0;color:#b9b0a0}</style></head>
<body><main><b>&#9822;</b><h1>ChessProMax</h1><p>Girişi tamamlamak için ChessProMax’e dön.</p><p>Return to ChessProMax to finish signing in.</p></main></body></html>"#;

    pub fn listen(app: AppHandle) -> Result<u16, String> {
        #[cfg(mobile)]
        let _ = app;
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
        *RESULT.lock().unwrap_or_else(|e| e.into_inner()) = None;
        std::thread::spawn(move || {
            let deadline = Instant::now() + WAIT;
            while Instant::now() < deadline && GENERATION.load(Ordering::SeqCst) == gen {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if let Some(query) = answer(stream) {
                            if GENERATION.load(Ordering::SeqCst) == gen {
                                *RESULT.lock().unwrap_or_else(|e| e.into_inner()) = Some(query);
                                #[cfg(desktop)]
                                if let Some(w) = app.get_webview_window("main") {
                                    let _ = w.unminimize();
                                    let _ = w.set_focus();
                                }
                            }
                            return;
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(120)),
                    Err(_) => std::thread::sleep(Duration::from_millis(250)),
                }
            }
        });
        Ok(port)
    }

    /// Reads one request. Returns the query when it is Lichess's return
    /// (anything else, like the browser asking for a favicon, gets a 404).
    fn answer(mut stream: TcpStream) -> Option<String> {
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut buf = Vec::with_capacity(2048);
        let mut chunk = [0u8; 1024];
        while buf.len() < 16 * 1024 && !buf.windows(4).any(|w| w == b"\r\n\r\n") {
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&chunk[..n]),
            }
        }
        let head = String::from_utf8_lossy(&buf);
        let line = head.lines().next().unwrap_or("");
        let mut parts = line.split(' ');
        let method = parts.next().unwrap_or("");
        let target = parts.next().unwrap_or("");
        let query = target.strip_prefix("/?").map(str::to_owned);
        let ours = method == "GET"
            && query
                .as_deref()
                .map_or(false, |q| q.split('&').any(|kv| kv.starts_with("code=") || kv.starts_with("error=")));
        let reply = if ours {
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{}",
                PAGE.len(),
                PAGE
            )
        } else {
            "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
        };
        let _ = stream.write_all(reply.as_bytes());
        let _ = stream.flush();
        if ours {
            query
        } else {
            None
        }
    }

    #[test]
    fn browser_callback_accepts_only_an_oauth_response() {
        for (target, expected) in [
            ("/favicon.ico", None),
            ("/?state=xyz", None),
            ("/?code=one&state=xyz", Some("code=one&state=xyz")),
            ("/?error=access_denied&state=xyz", Some("error=access_denied&state=xyz")),
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let mut browser = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            write!(browser, "GET {target} HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
            let (socket, _) = listener.accept().unwrap();
            assert_eq!(answer(socket).as_deref(), expected);
            let mut response = String::new();
            browser.read_to_string(&mut response).unwrap();
            assert!(response.starts_with(if expected.is_some() { "HTTP/1.1 200" } else { "HTTP/1.1 404" }));
        }
    }

    pub fn poll() -> Option<String> {
        RESULT.lock().unwrap_or_else(|e| e.into_inner()).take()
    }

    pub fn cancel() {
        GENERATION.fetch_add(1, Ordering::SeqCst);
        *RESULT.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_in_return_only_matches_lichess_answers() {
        let u = |s: &str| tauri::Url::parse(s).unwrap();
        assert!(is_sign_in_return(&u("http://tauri.localhost/?code=liu_abc&state=xyz")));
        assert!(is_sign_in_return(&u("http://tauri.localhost/?error=access_denied&state=xyz")));
        assert!(!is_sign_in_return(&u("http://tauri.localhost/")));
        assert!(!is_sign_in_return(&u("http://tauri.localhost/?state=xyz")));
        assert!(!is_sign_in_return(&u("https://lichess.org/oauth?code=1")));
        assert!(!is_sign_in_return(&u("https://tauri.localhost/?code=1")));
        assert!(!is_sign_in_return(&u("http://127.0.0.1:4000/?code=1")));
    }

    #[test]
    fn a_return_is_redirected_once() {
        assert!(first_time("http://tauri.localhost/?code=a"));
        assert!(!first_time("http://tauri.localhost/?code=a"));
        assert!(first_time("http://tauri.localhost/?code=b"));
    }
}
