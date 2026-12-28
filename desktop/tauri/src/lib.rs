// Utopia for Windows and Linux: the web export (../../dist) in the system web view (WebView2, WebKitGTK), with the Mac shell's page-side door:
// window.utopiaDesktop.call(op, args) → Promise, answered by ops/ (desktop/mac/bridge.swift's twin; packages/native/desktop.ts is the page's one adapter).
// Only the app's own window (label "main", loading the bundled build) reaches it: the capability file names no other window and no remote URL.
use serde_json::Value;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{webview::PageLoadEvent, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

mod links;
mod menu;
mod ops;

/// Added at document start, as desktop/mac/shim.js is: one frozen global, and window.print() goes to the system's print dialog
/// (on Windows it does so itself, and the shell's own print calls it: replaced, the two would call each other for ever).
const SHIM: &str = r#"(() => {
  const i = window.__TAURI_INTERNALS__;
  const call = (op, args) => i.invoke("bridge", { op: String(op), args: args ?? {} });
  Object.defineProperty(window, "utopiaDesktop", { value: Object.freeze({ call }) });
  if (!/Windows/.test(navigator.userAgent)) window.print = () => void call("print").catch(() => undefined);
})();"#;

#[tauri::command]
async fn bridge(window: tauri::WebviewWindow, op: String, args: Option<Value>) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("refused".into());
    }
    ops::run(window.app_handle(), &op, args.unwrap_or_else(|| serde_json::json!({}))).await
}

static OPENED: AtomicU32 = AtomicU32::new(0);

/// A utopia:// link or a double-clicked .utopia.json / .utopia.yaml → the open screen, which asks before anything is installed.
fn open_arg(app: &AppHandle, arg: &str) {
    if let Some(hash) = links::hash(arg) {
        menu::go(app, &format!("/open?n={}#{hash}", OPENED.fetch_add(1, Ordering::Relaxed) + 1));
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _| argv.iter().skip(1).for_each(|a| open_arg(app, a)))) // a second launch hands its link or file to this one
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![bridge])
        .menu(menu::build)
        .on_menu_event(menu::on_menu)
        .setup(|app| {
            let handle = app.handle().clone();
            let main = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Utopia")
                .inner_size(1100.0, 760.0)
                .min_inner_size(360.0, 480.0)
                .initialization_script(SHIM)
                .on_page_load(|w, p| match p.event() {
                    PageLoadEvent::Started => ops::page_gone(),
                    PageLoadEvent::Finished => menu::loaded(w.app_handle()),
                })
                .build()?;
            // UTOPIA_AT=x,y puts the window there: checks run it on a virtual display nobody looks at (scripts/vmac.sh does the same for the Mac app)
            if let Some((x, y)) = std::env::var("UTOPIA_AT").ok().and_then(|v| v.split_once(',').and_then(|(x, y)| Some((x.parse::<f64>().ok()?, y.parse::<f64>().ok()?)))) {
                main.set_position(tauri::LogicalPosition::new(x, y))?;
            }
            menu::tray(&handle)?;
            // Ctrl+Alt+U brings Utopia forward from anywhere
            {
                use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
                let _ = app.global_shortcut().on_shortcut(Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyU), |app, _, e| {
                    if e.state == ShortcutState::Pressed { menu::go(app, "/") }
                });
            }
            let h = handle.clone();
            app.deep_link().on_open_url(move |e| e.urls().iter().for_each(|u| open_arg(&h, u.as_str())));
            #[cfg(any(windows, target_os = "linux"))]
            let _ = app.deep_link().register_all(); // unpackaged builds register the scheme themselves
            std::env::args().skip(1).for_each(|a| open_arg(&handle, &a));
            Ok(())
        })
        .on_window_event(|w, e| {
            // closing the window keeps Utopia in the tray, so held reminders still fire (ops/notify.rs); Quit is in the menu and the tray
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("Utopia could not start");
}
