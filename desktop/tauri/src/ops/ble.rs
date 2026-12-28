// ble { do: state|scan|stop|connect|read|write|watch|close, … }: Bluetooth LE for packages/native/ble.ts, as desktop/mac/ops/Ble.swift (btleplug: WinRT on Windows, BlueZ on Linux).
// Service and characteristic ids are full lowercase 128-bit UUIDs; data is base64. Scan results and notifications reach the page as `utopia-mac` events
// { op: "ble", do: "found" | "value" | "lost", … }. Only devices this app connected to can be read or written.
use super::{emit, text, R};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use btleplug::api::{Central, CentralEvent, CharPropFlags, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use tauri::{async_runtime::{JoinHandle, Mutex}, AppHandle};
use uuid::Uuid;

pub const NATIVE: &[&str] = &[];
pub const OPS: &[&str] = &["ble"];

#[derive(Default)]
struct Radio { adapter: Option<Adapter>, seen: HashMap<String, Peripheral>, linked: HashMap<String, Peripheral>, scan: Option<JoinHandle<()>>, gone: Option<JoinHandle<()>>, watches: HashMap<String, JoinHandle<()>> }
static RADIO: Mutex<Option<Radio>> = Mutex::const_new(None);

fn uuid(s: &str) -> Result<Uuid, String> { Uuid::parse_str(s).map_err(|_| format!("ble: {s} isn't a UUID")) }
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }

/// Ends what the page had running.
pub fn let_go() {
    tauri::async_runtime::spawn(async {
        let Some(mut r) = RADIO.lock().await.take() else { return };
        r.scan.take().into_iter().chain(r.watches.drain().map(|(_, j)| j)).chain(r.gone.take()).for_each(|j| j.abort());
        if let Some(a) = &r.adapter { let _ = a.stop_scan().await; }
        for (_, p) in r.linked.drain() { let _ = p.disconnect().await; }
    });
}

/// A device that goes away by itself: its watches end and the page is told.
async fn watch_gone(app: AppHandle, ad: Adapter) -> Option<JoinHandle<()>> {
    let mut events = ad.events().await.ok()?;
    Some(tauri::async_runtime::spawn(async move {
        while let Some(e) = events.next().await {
            let CentralEvent::DeviceDisconnected(id) = e else { continue };
            let (key, mut guard) = (id.to_string(), RADIO.lock().await);
            let Some(r) = guard.as_mut() else { continue };
            if r.linked.remove(&key).is_none() { continue }
            r.watches.retain(|k, j| { let keep = !k.starts_with(&key); if !keep { j.abort(); } keep });
            emit(&app, "ble", json!({ "do": "lost", "id": key }));
        }
    }))
}

pub async fn run(app: &AppHandle, a: Value) -> R {
    let mut guard = RADIO.lock().await;
    let r = guard.get_or_insert_with(Radio::default);
    if r.adapter.is_none() {
        r.adapter = Manager::new().await.map_err(err)?.adapters().await.map_err(err)?.into_iter().next();
        if let Some(ad) = r.adapter.clone() { r.gone = watch_gone(app.clone(), ad).await; }
    }
    let Some(adapter) = r.adapter.clone() else { return if a["do"] == "state" { Ok(json!("Unsupported")) } else { Err("No Bluetooth adapter".into()) } };
    let s = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or("");
    match s("do") {
        "state" => Ok(json!("PoweredOn")),
        "scan" => {
            let services = a.get("services").and_then(Value::as_array).map(|v| v.iter().filter_map(|x| x.as_str().and_then(|u| Uuid::parse_str(u).ok())).collect()).unwrap_or_default();
            if let Some(j) = r.scan.take() { j.abort(); }
            let mut events = adapter.events().await.map_err(err)?;
            adapter.start_scan(ScanFilter { services }).await.map_err(err)?;
            let (app, ad) = (app.clone(), adapter.clone());
            r.scan = Some(tauri::async_runtime::spawn(async move {
                while let Some(e) = events.next().await {
                    if let CentralEvent::DeviceDiscovered(id) | CentralEvent::DeviceUpdated(id) = e {
                        let Ok(p) = ad.peripheral(&id).await else { continue };
                        let props = p.properties().await.ok().flatten();
                        let (name, rssi) = props.map(|x| (x.local_name, x.rssi)).unwrap_or((None, None));
                        let key = id.to_string();
                        RADIO.lock().await.get_or_insert_with(Radio::default).seen.insert(key.clone(), p);
                        emit(&app, "ble", json!({ "do": "found", "id": key, "name": name, "rssi": rssi }));
                    }
                }
            }));
            Ok(Value::Null)
        }
        "stop" => {
            if let Some(j) = r.scan.take() { j.abort(); }
            adapter.stop_scan().await.map_err(err)?;
            Ok(Value::Null)
        }
        "connect" => {
            let p = r.seen.get(s("id")).cloned().ok_or("Not found: scan first")?;
            drop(guard); // a device that doesn't answer holds up only its own call
            let link = async { p.connect().await.map_err(|e| format!("Couldn't connect: {e}"))?; p.discover_services().await.map_err(err) };
            match tokio::time::timeout(std::time::Duration::from_secs(15), link).await {
                Ok(done) => done?,
                Err(_) => { let _ = p.disconnect().await; return Err("The device didn't answer".into()); }
            }
            let name = p.properties().await.ok().flatten().and_then(|x| x.local_name);
            RADIO.lock().await.get_or_insert_with(Radio::default).linked.insert(s("id").into(), p);
            Ok(json!({ "name": name.unwrap_or_default() }))
        }
        "close" => {
            if let Some(p) = r.linked.remove(s("id")) { let _ = p.disconnect().await; }
            Ok(Value::Null)
        }
        d @ ("read" | "write" | "watch") => {
            let p = r.linked.get(s("id")).cloned().ok_or("Not connected: use bleConnect first")?;
            let (sv, ch) = (uuid(s("s"))?, uuid(s("c"))?);
            let c: Characteristic = p.characteristics().into_iter().find(|c| c.uuid == ch && c.service_uuid == sv).ok_or("That service or characteristic isn't on this device")?;
            match d {
                "read" => { drop(guard); Ok(json!(B64.encode(p.read(&c).await.map_err(err)?))) }
                "write" => {
                    let data = B64.decode(text(&a, "data", "ble")?).map_err(err)?;
                    let kind = if a["reply"] == false && c.properties.contains(CharPropFlags::WRITE_WITHOUT_RESPONSE) { WriteType::WithoutResponse } else { WriteType::WithResponse };
                    drop(guard);
                    p.write(&c, &data, kind).await.map_err(err)?;
                    Ok(Value::Null)
                }
                _ => {
                    let key = format!("{}{sv}{ch}", s("id"));
                    if let Some(j) = r.watches.remove(&key) { j.abort(); }
                    if a["on"] == false { return p.unsubscribe(&c).await.map(|_| Value::Null).map_err(err); }
                    let mut notes = p.notifications().await.map_err(err)?;
                    p.subscribe(&c).await.map_err(err)?;
                    let (app, id) = (app.clone(), s("id").to_string());
                    r.watches.insert(key, tauri::async_runtime::spawn(async move {
                        while let Some(n) = notes.next().await {
                            if n.uuid == ch { emit(&app, "ble", json!({ "do": "value", "id": id, "s": sv.to_string(), "c": ch.to_string(), "data": B64.encode(n.value) })); }
                        }
                    }));
                    Ok(Value::Null)
                }
            }
        }
        _ => Err("ble: unknown do".into()),
    }
}
