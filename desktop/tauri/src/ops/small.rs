// The small ones, as desktop/mac/ops/Small.swift: speak, clipboard, paste, badge, device, awake, battery, print.
use super::{text, R};
use serde_json::{json, Value};
#[cfg(any(windows, target_os = "linux", test))]
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

pub const NATIVE: &[&str] = &["speak", "clipboard", "paste", "badge", "device", "awake", "battery", "print"];
pub const OPS: &[&str] = &[];

static VOICE: OnceLock<Mutex<Option<tts::Tts>>> = OnceLock::new();
#[cfg(any(windows, target_os = "linux"))]
static HOLD: OnceLock<Sender<Ask>> = OnceLock::new();
/// On or off, and where the answer goes: whether the display is held now.
#[cfg(any(windows, target_os = "linux", test))]
type Ask = (bool, Sender<bool>);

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

pub fn let_go() {
    #[cfg(any(windows, target_os = "linux"))]
    if HOLD.get().is_some() { let _ = awake(false); }
}

/// Keeps the display awake (on: false lets go): SetThreadExecutionState on Windows, the ScreenSaver / logind inhibit on Linux.
#[cfg(any(windows, target_os = "linux"))]
fn awake(on: bool) -> R {
    let hold = HOLD.get_or_init(|| keeper(|| keepawake::Builder::default().display(true).reason("Utopia keeps the screen on").app_name("Utopia").app_reverse_domain("dev.utopia.desktop").create().ok()));
    ask(hold, on).map(|held| json!(held))
}
#[cfg(any(windows, target_os = "linux", test))]
fn ask(hold: &Sender<Ask>, on: bool) -> Result<bool, String> {
    let (tx, rx) = channel();
    hold.send((on, tx)).map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())
}
/// Holds and lets go on one thread of its own: Windows ties the request to the thread that made it, and the page's calls come on any.
#[cfg(any(windows, target_os = "linux", test))]
fn keeper<T: 'static>(make: impl Fn() -> Option<T> + Send + 'static) -> Sender<Ask> {
    let (tx, rx) = channel::<Ask>();
    std::thread::spawn(move || {
        let mut held: Option<T> = None;
        for (on, done) in rx {
            drop(held.take()); // before a new one: letting go puts back what was there before it, which would undo the new one
            if on { held = make(); }
            let _ = done.send(held.is_some());
        }
    });
    tx
}
#[cfg(not(any(windows, target_os = "linux")))]
fn awake(_on: bool) -> R { Err("Keeping the screen on is for Windows and Linux here".into()) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::Arc, thread::{current, spawn, ThreadId}};
    type Log = Arc<Mutex<Vec<(&'static str, ThreadId)>>>;
    struct Held(Log);
    impl Drop for Held { fn drop(&mut self) { self.0.lock().unwrap().push(("off", current().id())) } }
    #[test]
    fn awake_is_held_and_let_go_on_one_thread() {
        let log = Log::default();
        let l = log.clone();
        let hold = keeper(move || { l.lock().unwrap().push(("on", current().id())); Some(Held(l.clone())) });
        for on in [true, true, false] { // each call from a thread of its own, as the page's may be
            let hold = hold.clone();
            assert_eq!(spawn(move || ask(&hold, on)).join().unwrap(), Ok(on));
        }
        let log = log.lock().unwrap();
        assert_eq!(log.iter().map(|x| x.0).collect::<Vec<_>>(), ["on", "off", "on", "off"]);
        assert!(log.iter().all(|x| x.1 == log[0].1 && x.1 != current().id()));
    }
}
