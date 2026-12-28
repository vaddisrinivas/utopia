// Reminders, as the Mac's notify (packages/native/reminders.ts): { ask: true } → allowed?; { pending: true } → ids; { cancel: id }; else { id, title, body?, trigger }.
// trigger is expo-notifications' shape: { type: "date", date: ms } once, or daily / weekly / monthly / yearly with hour, minute, weekday 1-7 (Sunday first), day, month 0-11.
// Windows and Linux have no scheduler the app can hand a reminder to, so this shell holds them while it runs: the tray keeps it running with the window closed, and
// autostart (loginItem) brings it back after a restart (the page re-plans its reminders at launch).
use super::{text, R};
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, TimeZone};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex};
use tauri::AppHandle;
use tauri_plugin_notification::{NotificationExt, PermissionState};

pub const NATIVE: &[&str] = &[];
pub const OPS: &[&str] = &["notify"];

static HELD: Mutex<Option<HashMap<String, tauri::async_runtime::JoinHandle<()>>>> = Mutex::new(None);

fn num(t: &Value, k: &str, lo: i64, hi: i64, kind: &str) -> Result<i64, String> {
    t.get(k).and_then(Value::as_i64).filter(|v| (lo..=hi).contains(v)).ok_or_else(|| format!("notify: {kind} needs {k} in {lo}...{hi}"))
}

/// The first time at or after `now` the trigger fires, or None for a date in the past.
fn next(t: &Value, now: DateTime<Local>) -> Result<Option<DateTime<Local>>, String> {
    let kind = t.get("type").and_then(Value::as_str).ok_or("notify needs a trigger")?;
    if kind == "date" {
        let ms = t.get("date").and_then(Value::as_f64).filter(|m| m.is_finite() && m.abs() < 1e15).ok_or("notify: date needs a time in ms")?;
        return Ok(Local.timestamp_millis_opt(ms as i64).single().filter(|d| *d > now));
    }
    if !["daily", "weekly", "monthly", "yearly"].contains(&kind) {
        return Err(format!("notify: unknown trigger {kind}"));
    }
    let (h, m) = (num(t, "hour", 0, 23, kind)? as u32, num(t, "minute", 0, 59, kind)? as u32);
    let weekday = if kind == "weekly" { Some(num(t, "weekday", 1, 7, kind)? as u32) } else { None };
    let day = if kind == "monthly" || kind == "yearly" { Some(num(t, "day", 1, 31, kind)? as u32) } else { None };
    let month = if kind == "yearly" { Some(num(t, "month", 0, 11, kind)? as u32 + 1) } else { None };
    for i in 0..(366 * 8) {
        let d = now.date_naive() + Duration::days(i);
        let ok = weekday.is_none_or(|w| d.weekday().number_from_sunday() == w) && day.is_none_or(|x| d.day() == x) && month.is_none_or(|x| d.month() == x);
        if let (true, Some(at)) = (ok, NaiveDate::and_hms_opt(&d, h, m, 0).and_then(|n| Local.from_local_datetime(&n).earliest())) {
            if at > now {
                return Ok(Some(at));
            }
        }
    }
    Ok(None)
}

fn allowed(app: &AppHandle, ask: bool) -> bool {
    let n = app.notification();
    match n.permission_state() {
        Ok(PermissionState::Granted) => true,
        Ok(PermissionState::Denied) => false,
        _ => ask && matches!(n.request_permission(), Ok(PermissionState::Granted)),
    }
}

/// Holds one reminder: sleeps to its next time, shows it, and (repeating ones) looks for the time after. The same id replaces.
fn hold(app: AppHandle, id: String, title: String, body: String, t: Value) -> Result<(), String> {
    next(&t, Local::now())?.ok_or("That time has already passed")?;
    let (key, repeats) = (id.clone(), t.get("type").and_then(Value::as_str) != Some("date"));
    let job = tauri::async_runtime::spawn(async move {
        while let Ok(Some(at)) = next(&t, Local::now()) {
            // a minute at a time: a sleeping computer may stop the timer's clock, not the time of day
            while let Some(left) = (at - Local::now()).to_std().ok().filter(|d| !d.is_zero()) { tokio::time::sleep(left.min(std::time::Duration::from_secs(60))).await; }
            let _ = app.notification().builder().title(&title).body(&body).show();
            if !repeats { break; }
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
        if let Some(h) = HELD.lock().unwrap().as_mut() { h.remove(&id); }
    });
    if let Some(old) = HELD.lock().map_err(|e| e.to_string())?.get_or_insert_with(HashMap::new).insert(key, job) {
        old.abort();
    }
    Ok(())
}

pub async fn run(app: &AppHandle, _op: &str, a: Value) -> R {
    if a.get("ask").and_then(Value::as_bool) == Some(true) {
        return Ok(json!(allowed(app, true)));
    }
    if a.get("pending").and_then(Value::as_bool) == Some(true) {
        let mut ids: Vec<String> = HELD.lock().map_err(|e| e.to_string())?.as_ref().map(|h| h.keys().cloned().collect()).unwrap_or_default();
        ids.sort();
        return Ok(json!(ids));
    }
    if let Some(c) = a.get("cancel") {
        let id = c.as_str().filter(|s| !s.is_empty()).ok_or("notify: cancel needs an id")?;
        if let Some(j) = HELD.lock().map_err(|e| e.to_string())?.as_mut().and_then(|h| h.remove(id)) { j.abort(); }
        return Ok(json!(id));
    }
    let (id, title) = (text(&a, "id", "notify")?, text(&a, "title", "notify")?);
    let t = a.get("trigger").cloned().ok_or("notify needs an id, a title and a trigger")?;
    next(&t, Local::now())?; // checked before anything is held
    if !allowed(app, true) {
        return Err("Notifications are turned off".into());
    }
    hold(app.clone(), id.into(), title.into(), a.get("body").and_then(Value::as_str).unwrap_or("").into(), t)?;
    Ok(json!(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(y: i32, m: u32, d: u32, h: u32, mi: u32) -> DateTime<Local> { Local.with_ymd_and_hms(y, m, d, h, mi, 0).unwrap() }
    #[test]
    fn triggers() {
        let now = at(2026, 12, 14, 12, 0); // a Monday
        assert_eq!(next(&json!({ "type": "daily", "hour": 9, "minute": 30 }), now).unwrap(), Some(at(2026, 12, 15, 9, 30)));
        assert_eq!(next(&json!({ "type": "daily", "hour": 13, "minute": 0 }), now).unwrap(), Some(at(2026, 12, 14, 13, 0)));
        assert_eq!(next(&json!({ "type": "weekly", "weekday": 1, "hour": 8, "minute": 0 }), now).unwrap(), Some(at(2026, 12, 20, 8, 0))); // Sunday first: 1 is Sunday
        assert_eq!(next(&json!({ "type": "monthly", "day": 31, "hour": 8, "minute": 0 }), now).unwrap(), Some(at(2026, 12, 31, 8, 0)));
        assert_eq!(next(&json!({ "type": "yearly", "month": 1, "day": 29, "hour": 8, "minute": 0 }), now).unwrap(), Some(at(2028, 2, 29, 8, 0)));
        assert_eq!(next(&json!({ "type": "date", "date": at(2026, 12, 14, 11, 0).timestamp_millis() }), now).unwrap(), None);
        assert!(next(&json!({ "type": "hourly" }), now).is_err());
        assert!(next(&json!({ "type": "daily", "hour": 24, "minute": 0 }), now).is_err());
    }
}
