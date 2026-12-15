// The small ones, as desktop/mac/ops/Small.swift: speak, clipboard, paste, badge, device, awake, battery, print.
use super::{text, R};
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

pub const NATIVE: &[&str] = &["speak", "clipboard", "paste", "badge", "device", "awake", "battery", "print"];
pub const OPS: &[&str] = &[];

static VOICE: OnceLock<Mutex<Option<tts::Tts>>> = OnceLock::new();
#[cfg(any(windows, target_os = "linux"))]
static HOLD: Mutex<Option<keepawake::KeepAwake>> = Mutex::new(None);

pub async fn run(app: &AppHandle, op: &str, a: Value) -> R {
    match op {
        "speak" => {
            let mut v = VOICE.get_or_init(|| Mutex::new(tts::Tts::default().ok())).lock().map_err(|e| e.to_string())?;
            v.as_mut().ok_or("No speech voice on this system")?.speak(text(&a, "text", op)?, true).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "clipboard" => app.clipboard().write_text(text(&a, "text", op)?).map(|_| Value::Null).map_err(|e| e.to_string()),
        "paste" => Ok(json!(app.clipboard().read_text().unwrap_or_default())),
        "badge" => {
            let n = a.get("count").and_then(Value::as_u64).unwrap_or(0);
            #[cfg(not(windows))] // Windows shows a badge as an overlay icon drawn per count: not drawn here
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_badge_count(if n > 0 { Some(n as i64) } else { None });
            }
            Ok(json!(n))
        }
        "device" => Ok(json!({
            "model": tauri_plugin_os::hostname(), "brand": tauri_plugin_os::platform(), "os": tauri_plugin_os::type_().to_string(),
            "version": tauri_plugin_os::version().to_string(), "kind": "desktop",
        })),
        "awake" => awake(a.get("on").and_then(Value::as_bool) != Some(false)),
        "battery" => percent().map(|n| json!(n)).ok_or_else(|| "Battery level isn't available here".into()),
        _ => app.get_webview_window("main").ok_or("No window to print")?.print().map(|_| Value::Null).map_err(|e| e.to_string()), // print: the system's print dialog
    }
}

/// Battery percent; a desktop with none says so (None). Linux: the kernel's power_supply files; Windows: GetSystemPowerStatus.
#[cfg(target_os = "linux")]
fn percent() -> Option<i64> {
    std::fs::read_dir("/sys/class/power_supply").ok()?.flatten().find_map(|e| std::fs::read_to_string(e.path().join("capacity")).ok().and_then(|c| c.trim().parse().ok()).filter(|_| e.file_name().to_string_lossy().starts_with("BAT")))
}
#[cfg(windows)]
fn percent() -> Option<i64> {
    let mut s = unsafe { std::mem::zeroed::<windows_sys::Win32::System::Power::SYSTEM_POWER_STATUS>() };
    (unsafe { windows_sys::Win32::System::Power::GetSystemPowerStatus(&mut s) } != 0 && s.BatteryLifePercent <= 100).then_some(s.BatteryLifePercent as i64)
}
#[cfg(not(any(windows, target_os = "linux")))]
fn percent() -> Option<i64> { None } // this shell is for Windows and Linux; the Mac has its own (desktop/mac)

/// Keeps the display awake (on: false lets go): SetThreadExecutionState on Windows, the ScreenSaver / logind inhibit on Linux.
#[cfg(any(windows, target_os = "linux"))]
fn awake(on: bool) -> R {
    let mut h = HOLD.lock().map_err(|e| e.to_string())?;
    *h = if on { keepawake::Builder::default().display(true).reason("Utopia keeps the screen on").app_name("Utopia").app_reverse_domain("dev.utopia.desktop").create().ok() } else { None };
    Ok(json!(h.is_some()))
}
#[cfg(not(any(windows, target_os = "linux")))]
fn awake(_on: bool) -> R { Err("Keeping the screen on is for Windows and Linux here".into()) }
