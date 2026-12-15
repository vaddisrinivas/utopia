// What an incoming utopia://open#… link or file carries, as the open screen's hash (desktop/mac/bridge.swift `hash(of:)`): a link's own hash;
// a file deflated like a shared link ("z" + base64url of raw deflate), so /open asks before anything is installed.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use std::{io::Write, path::Path};

pub fn hash(arg: &str) -> Option<String> {
    if let Some(rest) = arg.strip_prefix("utopia://").or_else(|| arg.strip_prefix("web+utopia://")) {
        let (route, frag) = rest.split_once('#')?;
        let ok = |c: char| c.is_ascii_alphanumeric() || "-_+/=%".contains(c);
        return (route.trim_matches('/') == "open" && !frag.is_empty() && frag.chars().all(ok)).then(|| frag.to_string());
    }
    let p = Path::new(arg.strip_prefix("file://").unwrap_or(arg));
    let name = p.file_name()?.to_str()?.to_lowercase();
    if !(name.ends_with(".utopia.json") || name.ends_with(".utopia.yaml") || name.ends_with(".utopia.yml")) {
        return None;
    }
    let data = std::fs::read(p).ok().filter(|d| d.len() < 8_000_000)?;
    let mut z = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
    z.write_all(&data).ok()?;
    Some(format!("z{}", URL_SAFE_NO_PAD.encode(z.finish().ok()?)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links() {
        assert_eq!(hash("utopia://open#abc-_"), Some("abc-_".into()));
        assert_eq!(hash("utopia://settings#abc"), None);
        assert_eq!(hash("utopia://open#<script>"), None);
        assert_eq!(hash("/etc/passwd"), None);
    }
}
