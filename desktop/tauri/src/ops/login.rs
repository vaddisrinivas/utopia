// loginItem { on? } → whether Utopia opens at login (Windows startup entry, Linux autostart .desktop); with `on`, turns it on or off first. As the Mac's: call only.
use super::R;
use serde_json::{json, Value};
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

pub const NATIVE: &[&str] = &[];
pub const OPS: &[&str] = &["loginItem"];

pub async fn run(app: &AppHandle, a: Value) -> R {
    let l = app.autolaunch();
    match a.get("on").and_then(Value::as_bool) {
        Some(true) => l.enable().map_err(|e| e.to_string())?,
        Some(false) => l.disable().map_err(|e| e.to_string())?,
        None => {}
    }
    Ok(json!(l.is_enabled().map_err(|e| e.to_string())?))
}
