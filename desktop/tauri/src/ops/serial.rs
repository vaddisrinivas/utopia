// USB / serial ports, as desktop/mac/ops/Serial.swift: serialOpen { baud?, path? }, serialWrite { data (base64) }, serialRead → what arrived since the last read (base64), serialClose.
// One port at a time. With one port plugged in it opens that; with several, `path` (from serialList) says which: the Mac's chooser needs a native list a dialog plugin doesn't have.
use super::{text, R};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use std::{io::{Read, Write}, sync::{Arc, Mutex}};

pub const NATIVE: &[&str] = &[];
pub const OPS: &[&str] = &["serialOpen", "serialWrite", "serialRead", "serialClose", "serialList"];

struct Open { writer: Box<dyn serialport::SerialPort>, buf: Arc<Mutex<Vec<u8>>>, stop: Arc<Mutex<bool>> }
static PORT: Mutex<Option<Open>> = Mutex::new(None);

fn names() -> Vec<String> {
    serialport::available_ports().unwrap_or_default().into_iter().filter(|p| !matches!(p.port_type, serialport::SerialPortType::BluetoothPort)).map(|p| p.port_name).collect()
}
fn shut(p: Open) {
    *p.stop.lock().unwrap() = true;
}

pub fn let_go() { if let Some(p) = PORT.lock().ok().and_then(|mut p| p.take()) { shut(p) } }

pub async fn run(op: &str, a: Value) -> R {
    let mut port = PORT.lock().map_err(|e| e.to_string())?;
    match op {
        "serialList" => Ok(json!(names())),
        "serialOpen" => {
            let found = names();
            let path = match a.get("path").and_then(Value::as_str) {
                Some(p) => p.to_string(),
                None if found.len() == 1 => found[0].clone(),
                None if found.is_empty() => return Err("No serial devices found. Plug one in, then try again".into()),
                None => return Err(format!("Several serial devices ({}): unplug the others, or say which with path", found.join(", "))),
            };
            let baud = a.get("baud").and_then(Value::as_u64).unwrap_or(9600) as u32;
            let mut reader = serialport::new(&path, baud).timeout(std::time::Duration::from_millis(50)).open().map_err(|e| format!("Couldn't open {path}: {e}"))?;
            let writer = reader.try_clone().map_err(|e| e.to_string())?;
            let (buf, stop) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Mutex::new(false)));
            let (b, s) = (buf.clone(), stop.clone());
            std::thread::spawn(move || {
                let mut chunk = [0u8; 4096];
                while !*s.lock().unwrap() {
                    match reader.read(&mut chunk) {
                        Ok(n) => b.lock().unwrap().extend_from_slice(&chunk[..n]),
                        Err(e) if matches!(e.kind(), std::io::ErrorKind::TimedOut | std::io::ErrorKind::Interrupted) => {}
                        Err(_) => break, // unplugged: every read fails at once from here on
                    }
                }
            });
            if let Some(old) = port.replace(Open { writer, buf, stop }) {
                shut(old);
            }
            Ok(json!({ "baud": baud }))
        }
        "serialWrite" => {
            let data = B64.decode(text(&a, "data", op)?).map_err(|_| "serialWrite needs data")?;
            port.as_mut().ok_or("No port open: use serialOpen first")?.writer.write_all(&data).map_err(|_| "Couldn't write to the port")?;
            Ok(json!(true))
        }
        "serialRead" => {
            let p = port.as_ref().ok_or("No port open: use serialOpen first")?;
            let got = std::mem::take(&mut *p.buf.lock().unwrap());
            Ok(json!(B64.encode(got)))
        }
        _ => Ok(json!(match port.take() { Some(p) => { shut(p); true } None => false })),
    }
}
