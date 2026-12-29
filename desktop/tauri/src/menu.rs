// The menu bar and the tray: the same places as the Mac's menus (desktop/mac/main.swift) and the web app's shortcuts (public/manifest.webmanifest).
// Ctrl+K, Ctrl+, and Ctrl+1-9 belong to the page (src/shell/keys.web.ts), so those items show no key here and a second handler never runs.
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuBuilder, MenuEvent, MenuItem, PredefinedMenuItem, SubmenuBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Runtime,
};

static ZOOM: Mutex<f64> = Mutex::new(1.0);
const PLACES: [(&str, &str, &str); 4] = [("create", "Create an App", "/create"), ("find", "Find", "/find"), ("inbox", "Inbox", "/inbox"), ("scan", "Scan a code", "/scan")];

/// None once a page is there; before, the place asked for (a double-clicked file starts Utopia), kept for it.
static WAITING: Mutex<Option<String>> = Mutex::new(Some(String::new()));

pub fn loaded<R: Runtime>(app: &AppHandle<R>) {
    let path = WAITING.lock().ok().and_then(|mut w| w.take()).unwrap_or_default();
    if !path.is_empty() { go(app, &path) }
}

/// Shows the window and goes to `path` (one-app mode keeps Create shut, as the page's own keys do); "/" only shows it, with what was on it.
/// The page moves inside itself (src/shell/keys.web.ts), so what is typed stays; it loads anew for a shared link, and where the page doesn't answer.
pub fn go<R: Runtime>(app: &AppHandle<R>, path: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = (w.show(), w.unminimize(), w.set_focus());
        if path == "/" { return }
        if let Ok(mut to) = WAITING.lock() { if to.is_some() { *to = Some(path.into()); return } }
        let guard = if path == "/create" { "if(localStorage.getItem('utopia:lock'))throw 0;" } else { "" };
        let anew = path.starts_with("/open");
        let _ = w.eval(format!("try{{{guard}if({anew}||dispatchEvent(new CustomEvent('utopia-go',{{cancelable:true,detail:{path:?}}})))location.assign({path:?})}}catch(e){{}}"));
    }
}

fn zoom<R: Runtime>(app: &AppHandle<R>, by: f64) {
    if let (Some(w), Ok(mut z)) = (app.get_webview_window("main"), ZOOM.lock()) {
        *z = if by == 0.0 { 1.0 } else { (*z + by).clamp(0.5, 3.0) };
        let _ = w.set_zoom(*z);
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let i = |id: &str, t: &str, k: Option<&str>| MenuItem::with_id(app, id, t, true, k);
    let file = SubmenuBuilder::new(app, "File")
        .item(&i("create", "Create an App", Some("CmdOrCtrl+N"))?)
        .item(&i("find", "Find", None)?)
        .item(&i("inbox", "Inbox", None)?)
        .item(&i("settings", "Settings", None)?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .item(&i("quit", "Quit", Some("CmdOrCtrl+Q"))?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit").undo().redo().separator().cut().copy().paste().select_all().build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&i("reload", "Reload", Some("CmdOrCtrl+R"))?)
        .separator()
        .item(&i("zoom0", "Actual Size", Some("CmdOrCtrl+0"))?)
        .item(&i("zoomIn", "Zoom In", Some("CmdOrCtrl+Plus"))?)
        .item(&i("zoomOut", "Zoom Out", Some("CmdOrCtrl+-"))?)
        .separator()
        .fullscreen()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().build()?;
    let help = SubmenuBuilder::new(app, "Help").item(&i("help", "Utopia on the Web", None)?).build()?;
    MenuBuilder::new(app).items(&[&file, &edit, &view, &window, &help]).build()
}

pub fn on_menu<R: Runtime>(app: &AppHandle<R>, e: MenuEvent) {
    match e.id().as_ref() {
        "settings" => go(app, "/settings"),
        "quit" => { // what was typed and isn't saved yet is saved first, as on the Mac (desktop/mac/bridge.swift, settle)
            if let Some(w) = app.get_webview_window("main") { let _ = w.eval("document.activeElement?.blur?.();document.dispatchEvent(new Event('visibilitychange'))"); }
            let app = app.clone();
            std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(1)); app.exit(0) });
        }
        "reload" => { if let Some(w) = app.get_webview_window("main") { let _ = w.eval("location.reload()"); } }
        "zoom0" => zoom(app, 0.0),
        "zoomIn" => zoom(app, 0.1),
        "zoomOut" => zoom(app, -0.1),
        "help" => { let _ = tauri_plugin_opener::open_url(env!("CARGO_PKG_HOMEPAGE"), None::<&str>); }
        "open" => go(app, "/"),
        id => { if let Some((_, _, path)) = PLACES.iter().find(|p| p.0 == id) { go(app, path) } }
    }
}

pub fn tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(app, "open", "Open Utopia", true, None::<&str>)?)?;
    for (id, title, _) in PLACES { menu.append(&MenuItem::with_id(app, id, title, true, None::<&str>)?)?; }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)?;
    let mut t = TrayIconBuilder::with_id("tray").tooltip("Utopia").menu(&menu).show_menu_on_left_click(false).on_menu_event(on_menu).on_tray_icon_event(|t, e| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { go(t.app_handle(), "/") }
    });
    if let Some(icon) = app.default_window_icon() { t = t.icon(icon.clone()); }
    t.build(app)?;
    Ok(())
}
