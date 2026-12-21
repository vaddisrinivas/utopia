// File type from content: magic numbers, container brands, and a text check as the last resort.
import { readZip } from "./files-media-archive";

export type Sniffed = { mime: string; what: string; ext: string };
const at = (d: Uint8Array, i: number, s: string) => d.length >= i + s.length && [...s].every((c, k) => d[i + k] === c.charCodeAt(0));
const T = (mime: string, what: string, ext: string): Sniffed => ({ mime, what, ext });

// [offset, signature, mime, description, extension]
const MAGIC: [number, string, string, string, string][] = [
  [0, "\x89PNG\r\n\x1a\n", "image/png", "PNG image", "png"],
  [0, "\xff\xd8\xff", "image/jpeg", "JPEG image", "jpg"],
  [0, "GIF87a", "image/gif", "GIF image", "gif"], [0, "GIF89a", "image/gif", "GIF image", "gif"],
  [0, "BM", "image/bmp", "BMP image", "bmp"],
  [0, "II*\0", "image/tiff", "TIFF image", "tif"], [0, "MM\0*", "image/tiff", "TIFF image", "tif"],
  [0, "\0\0\x01\0", "image/vnd.microsoft.icon", "Windows icon", "ico"],
  [0, "8BPS", "image/vnd.adobe.photoshop", "Photoshop image", "psd"],
  [0, "\xff\x0a", "image/jxl", "JPEG XL image", "jxl"], [0, "\0\0\0\x0cJXL ", "image/jxl", "JPEG XL image", "jxl"],
  [0, "%PDF-", "application/pdf", "PDF document", "pdf"],
  [0, "{\\rtf", "application/rtf", "RTF document", "rtf"],
  [0, "%!PS", "application/postscript", "PostScript document", "ps"],
  [0, "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", "application/x-ole-storage", "Microsoft Office (legacy) document", "doc"],
  [0, "SQLite format 3\0", "application/vnd.sqlite3", "SQLite database", "sqlite"],
  [0, "fLaC", "audio/flac", "FLAC audio", "flac"],
  [0, "MThd", "audio/midi", "MIDI music", "mid"],
  [0, "#!AMR", "audio/amr", "AMR audio", "amr"],
  [0, "FORM", "audio/aiff", "AIFF audio", "aiff"],
  [0, "MAC ", "audio/ape", "Monkey's Audio", "ape"],
  [0, "wvpk", "audio/wavpack", "WavPack audio", "wv"],
  [0, "FLV\x01", "video/x-flv", "Flash video", "flv"],
  [0, "\x1f\x8b", "application/gzip", "gzip compressed data", "gz"],
  [0, "BZh", "application/x-bzip2", "bzip2 compressed data", "bz2"],
  [0, "\xfd7zXZ\0", "application/x-xz", "xz compressed data", "xz"],
  [0, "\x28\xb5\x2f\xfd", "application/zstd", "Zstandard compressed data", "zst"],
  [0, "\x04\x22\x4d\x18", "application/x-lz4", "LZ4 compressed data", "lz4"],
  [0, "7z\xbc\xaf\x27\x1c", "application/x-7z-compressed", "7-Zip archive", "7z"],
  [0, "Rar!\x1a\x07", "application/vnd.rar", "RAR archive", "rar"],
  [0, "MSCF\0\0\0\0", "application/vnd.ms-cab-compressed", "Cabinet archive", "cab"],
  [0, "!<arch>\ndebian", "application/vnd.debian.binary-package", "Debian package", "deb"],
  [0, "!<arch>\n", "application/x-archive", "ar archive", "a"],
  [0, "070701", "application/x-cpio", "cpio archive", "cpio"], [0, "070707", "application/x-cpio", "cpio archive", "cpio"],
  [0, "\xed\xab\xee\xdb", "application/x-rpm", "RPM package", "rpm"],
  [0, "wOFF", "font/woff", "WOFF font", "woff"], [0, "wOF2", "font/woff2", "WOFF2 font", "woff2"],
  [0, "OTTO", "font/otf", "OpenType font", "otf"], [0, "\0\x01\0\0\0", "font/ttf", "TrueType font", "ttf"], [0, "ttcf", "font/collection", "Font collection", "ttc"],
  [0, "\x7fELF", "application/x-elf", "ELF executable", "elf"],
  [0, "\xcf\xfa\xed\xfe", "application/x-mach-binary", "Mach-O executable (64-bit)", "macho"], [0, "\xce\xfa\xed\xfe", "application/x-mach-binary", "Mach-O executable", "macho"],
  [0, "\xca\xfe\xba\xbe", "application/java-vm", "Java class or universal binary", "class"],
  [0, "MZ", "application/vnd.microsoft.portable-executable", "Windows executable", "exe"],
  [0, "\0asm", "application/wasm", "WebAssembly module", "wasm"],
  [0, "dex\n", "application/vnd.android.dex", "Android Dalvik code", "dex"],
  [0, "bplist00", "application/x-bplist", "Apple binary property list", "plist"],
  [0, "BEGIN:VCARD", "text/vcard", "vCard contact", "vcf"], [0, "BEGIN:VCALENDAR", "text/calendar", "iCalendar", "ics"],
  [0, "WEBVTT", "text/vtt", "WebVTT subtitles", "vtt"],
  [0, "-----BEGIN ", "application/x-pem-file", "PEM certificate or key", "pem"],
  [0, "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00", "application/octet-stream", "Zero-filled data", "bin"],
];

const brands: Record<string, [string, string, string]> = {
  heic: ["image/heic", "HEIC image", "heic"], heix: ["image/heic", "HEIC image", "heic"], mif1: ["image/heif", "HEIF image", "heif"], msf1: ["image/heif", "HEIF image sequence", "heif"],
  avif: ["image/avif", "AVIF image", "avif"], avis: ["image/avif", "AVIF image sequence", "avif"],
  "M4A ": ["audio/mp4", "MPEG-4 audio", "m4a"], "M4B ": ["audio/mp4", "MPEG-4 audiobook", "m4b"], "M4V ": ["video/x-m4v", "MPEG-4 video", "m4v"],
  "qt  ": ["video/quicktime", "QuickTime movie", "mov"], "3gp4": ["video/3gpp", "3GPP video", "3gp"], "3gp5": ["video/3gpp", "3GPP video", "3gp"], "3g2a": ["video/3gpp2", "3GPP2 video", "3g2"],
  crx: ["image/x-canon-cr3", "Canon raw image", "cr3"],
};

function zipKind(d: Uint8Array): Sniffed {
  try {
    const names = readZip(d).map((e) => e.path), mt = readZip(d).find((e) => e.path === "mimetype");
    if (mt) { const m = new TextDecoder().decode(mt.read()).trim(); if (m === "application/epub+zip") return T(m, "EPUB e-book", "epub"); if (m.startsWith("application/vnd.oasis")) return T(m, "OpenDocument file", m.includes("text") ? "odt" : m.includes("spreadsheet") ? "ods" : "odp"); }
    if (names.some((n) => n.startsWith("word/"))) return T("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Word document", "docx");
    if (names.some((n) => n.startsWith("xl/"))) return T("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Excel workbook", "xlsx");
    if (names.some((n) => n.startsWith("ppt/"))) return T("application/vnd.openxmlformats-officedocument.presentationml.presentation", "PowerPoint presentation", "pptx");
    if (names.includes("AndroidManifest.xml")) return T("application/vnd.android.package-archive", "Android app", "apk");
    if (names.some((n) => n.startsWith("META-INF/MANIFEST.MF"))) return T("application/java-archive", "Java archive", "jar");
    if (names.some((n) => /^Payload\/.+\.app\//.test(n))) return T("application/octet-stream", "iOS app", "ipa");
    if (names.some((n) => /\.utopia\.json$/.test(n))) return T("application/zip", "Zip archive (Utopia apps)", "zip");
  } catch { /* damaged zip: still a zip */ }
  return T("application/zip", "Zip archive", "zip");
}

function textKind(d: Uint8Array, name: string): Sniffed | null {
  if (at(d, 0, "\xff\xfe") || at(d, 0, "\xfe\xff")) return T("text/plain", "UTF-16 text", "txt");
  const n = Math.min(d.length, 8192);
  let bad = 0;
  for (let i = 0; i < n; i++) { const b = d[i]; if (b === 0) return null; if (b < 9 || (b > 13 && b < 32 && b !== 27)) bad++; }
  if (bad > n / 50) return null;
  let s: string;
  try { s = new TextDecoder("utf-8", { fatal: true }).decode(d.subarray(0, n)); } catch { try { s = new TextDecoder("utf-8", { fatal: true }).decode(d.subarray(0, n - 3)); } catch { return T("text/plain", "Text (not UTF-8)", "txt"); } }  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
  const t = s.replace(/^\ufeff/, "").trimStart(), ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  if (/^<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)*<svg|^<svg/i.test(t)) return T("image/svg+xml", "SVG image", "svg");  // error-ok: a regex test or fixed label, not an error message
  if (/^<!doctype html|^<html/i.test(t)) return T("text/html", "HTML document", "html");  // error-ok: a regex test or fixed label, not an error message
  if (/^<\?xml/.test(t)) return /<plist/.test(t) ? T("application/x-plist", "Property list", "plist") : /<gpx/.test(t) ? T("application/gpx+xml", "GPX track", "gpx") : T("application/xml", "XML document", "xml");
  if (/^[{[]/.test(t)) { try { JSON.parse(new TextDecoder().decode(d)); return T("application/json", "JSON data", "json"); } catch { /* not JSON */ } }
  if (/^\d+\r?\n\d\d:\d\d:\d\d,\d{3} --> /.test(t)) return T("application/x-subrip", "SubRip subtitles", "srt");
  if (/^\[Script Info\]/.test(t)) return T("text/x-ssa", "ASS/SSA subtitles", "ass");
  if (/^\[(ar|ti|al|by|length|\d\d:\d\d)[^\]]*\]/m.test(t) && /^\[\d\d:\d\d[.:]\d\d\]/m.test(t)) return T("text/x-lrc", "LRC lyrics", "lrc");  // error-ok: a regex test or fixed label, not an error message
  if (/^#!/.test(t)) return T("text/x-shellscript", "Script", "sh");
  if (/^%YAML|^---\r?\n/.test(t)) return T("application/yaml", "YAML", "yaml");
  if (/^# |^## /m.test(t) && ext === "md") return T("text/markdown", "Markdown", "md");  // error-ok: a regex test or fixed label, not an error message
  const rows = t.split(/\r?\n/).filter(Boolean).slice(0, 5), commas = rows.map((r) => r.split(",").length);
  if (rows.length >= 2 && commas[0] > 1 && commas.every((c) => c === commas[0])) return T("text/csv", "CSV table", "csv");
  return T("text/plain", "Text", ext && ext.length <= 4 ? ext : "txt");
}

/** What a file is, judged from its bytes (the name only breaks ties between text formats). */
export function sniff(d: Uint8Array, name = ""): Sniffed {
  if (!d.length) return T("application/x-empty", "Empty file", "");
  if (at(d, 0, "PK\x03\x04") || at(d, 0, "PK\x05\x06")) return zipKind(d);
  if (at(d, 0, "RIFF") && d.length >= 12) {
    const f = String.fromCharCode(...d.subarray(8, 12));
    return f === "WAVE" ? T("audio/wav", "WAV audio", "wav") : f === "WEBP" ? T("image/webp", "WebP image", "webp") : f === "AVI " ? T("video/x-msvideo", "AVI video", "avi") : T("application/octet-stream", `RIFF ${f} data`, "riff");
  }
  if (at(d, 0, "FORM") && (at(d, 8, "AIFF") || at(d, 8, "AIFC"))) return T("audio/aiff", "AIFF audio", "aiff");
  if (at(d, 4, "ftyp")) {
    const b = String.fromCharCode(...d.subarray(8, 12)), x = brands[b] ?? brands[b.trim()];
    if (x) return T(...x);
    return T("video/mp4", "MPEG-4 media", "mp4");
  }
  if (at(d, 4, "moov") || at(d, 4, "mdat") || at(d, 4, "wide")) return T("video/quicktime", "QuickTime movie", "mov");
  if (at(d, 0, "\x1a\x45\xdf\xa3")) return new TextDecoder("latin1").decode(d.subarray(0, 64)).includes("webm") ? T("video/webm", "WebM video", "webm") : T("video/x-matroska", "Matroska video", "mkv");
  if (at(d, 0, "OggS")) {
    const h = new TextDecoder("latin1").decode(d.subarray(28, 40));
    return h.includes("OpusHead") ? T("audio/ogg", "Ogg Opus audio", "opus") : h.includes("vorbis") ? T("audio/ogg", "Ogg Vorbis audio", "ogg") : h.includes("theora") ? T("video/ogg", "Ogg Theora video", "ogv") : h.includes("FLAC") ? T("audio/ogg", "Ogg FLAC audio", "oga") : T("application/ogg", "Ogg media", "ogg");
  }
  if (at(d, 0, "ID3") || (d[0] === 0xff && (d[1] & 0xe0) === 0xe0 && (d[1] & 6) !== 0)) {
    if (d[0] === 0xff && (d[1] & 0xf6) === 0xf0) return T("audio/aac", "AAC audio (ADTS)", "aac");
    return T("audio/mpeg", "MP3 audio", "mp3");
  }
  if (d.length > 376 && d[0] === 0x47 && d[188] === 0x47 && d[376] === 0x47) return T("video/mp2t", "MPEG transport stream", "ts");
  if (at(d, 0, "\0\0\x01\xba")) return T("video/mpeg", "MPEG program stream", "mpg");
  if (d.length > 0x8006 && at(d, 0x8001, "CD001")) return T("application/x-iso9660-image", "ISO 9660 disk image", "iso");
  if (d.length >= 512 && at(d, 257, "ustar")) return T("application/x-tar", "tar archive", "tar");
  for (const [o, sig, mime, what, ext] of MAGIC) if (at(d, o, sig)) return T(mime, what, ext);
  return textKind(d, name) ?? T("application/octet-stream", "Binary data", "bin");
}

/** Pixel size of PNG/JPEG/GIF/BMP/WebP images. */
export function imageSize(d: Uint8Array): [number, number] | null {
  const be16 = (i: number) => (d[i] << 8) | d[i + 1], le16 = (i: number) => d[i] | (d[i + 1] << 8), be32 = (i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  if (at(d, 0, "\x89PNG")) return [be32(16), be32(20)];
  if (at(d, 0, "GIF8")) return [le16(6), le16(8)];
  if (at(d, 0, "BM")) return [d[18] | (d[19] << 8) | (d[20] << 16), Math.abs((d[22] | (d[23] << 8) | (d[24] << 16) | (d[25] << 24)))];
  if (at(d, 0, "RIFF") && at(d, 8, "WEBP")) {
    if (at(d, 12, "VP8X")) return [1 + (d[24] | (d[25] << 8) | (d[26] << 16)), 1 + (d[27] | (d[28] << 8) | (d[29] << 16))];
    if (at(d, 12, "VP8L")) { const b = d[21] | (d[22] << 8) | (d[23] << 16) | (d[24] << 24); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
    if (at(d, 12, "VP8 ")) return [le16(26) & 0x3fff, le16(28) & 0x3fff];
  }
  if (d[0] === 0xff && d[1] === 0xd8) {
    for (let i = 2; i + 9 < d.length; ) {
      if (d[i] !== 0xff) { i++; continue; }
      const m = d[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [be16(i + 7), be16(i + 5)];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      i += 2 + be16(i + 2);
    }
  }
  return null;
}
