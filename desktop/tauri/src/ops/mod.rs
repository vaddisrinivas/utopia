//! The page's door to the desktop shell: window.utopiaDesktop.call(op, args) → the `bridge` command → run().
//! Same protocol as desktop/mac/bridge.swift: ops are named, args are one object, ping lists what this shell has (packages/native/desktop.ts asks before it calls).
//! Adding an op: a `"name"` in a module's NATIVE (answers the phones' {"native": …} calls too) or OPS (utopiaDesktop.call only) and an arm in its run().
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

mod ble;
mod login;
mod notify;
mod serial;
mod small;

/// Bumped when the bridge changes shape (the Mac's is `Bridge.version`).
pub const BRIDGE: u32 = 2;
pub type R = Result<Value, String>;

/// A required string argument, or an error naming it.
pub fn text<'a>(a: &'a Value, k: &str, op: &str) -> Result<&'a str, String> {
    a.get(k).and_then(Value::as_str).ok_or_else(|| format!("{op} needs {k}"))
}

/// Tells the page something later: `utopia-mac` on window, detail { op, … } (the Mac's event name, so one listener serves both shells).
pub fn emit(app: &AppHandle, op: &str, mut body: Value) {
    body["op"] = json!(op);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("dispatchEvent(new CustomEvent('utopia-mac',{{detail:{body}}}))"));
    }
}

/// The page is gone (reloaded): what it had running ends with it, as on the Mac.
pub fn page_gone() {
    small::let_go();
    serial::let_go();
    ble::let_go();
}

fn all(native: bool) -> Vec<&'static str> {
    let mut v: Vec<&str> = [small::NATIVE, notify::NATIVE, serial::NATIVE, ble::NATIVE, login::NATIVE].concat();
    if !native {
        v.extend([small::OPS, notify::OPS, serial::OPS, ble::OPS, login::OPS].concat());
        v.push("ping");
    }
    v.sort_unstable();
    v
}

pub async fn run(app: &AppHandle, op: &str, a: Value) -> R {
    let has = |n: &[&str], o: &[&str]| n.contains(&op) || o.contains(&op);
    match op {
        "ping" => Ok(json!({ "version": app.package_info().version.to_string(), "bridge": BRIDGE, "os": std::env::consts::OS, "ops": all(false), "native": all(true) })),
        _ if has(small::NATIVE, small::OPS) => small::run(app, op, a).await,
        _ if has(notify::NATIVE, notify::OPS) => notify::run(app, op, a).await,
        _ if has(serial::NATIVE, serial::OPS) => serial::run(op, a).await,
        _ if has(ble::NATIVE, ble::OPS) => ble::run(app, a).await,
        _ if has(login::NATIVE, login::OPS) => login::run(app, a).await,
        _ => Err(format!("{op}: this shell has no such op")),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_op_is_named_once() {
        let mut v = super::all(false);
        let n = v.len();
        v.dedup();
        assert_eq!(n, v.len());
        assert!(super::all(true).iter().all(|o| v.contains(o)), "a native op must be in ops too");
        assert!(v.contains(&"ping") && v.contains(&"notify") && v.contains(&"ble"));
    }
}
