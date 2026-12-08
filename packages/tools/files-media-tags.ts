// Tags and cover art: ID3v2.2-2.4 and ID3v1, FLAC/Ogg Vorbis comments and pictures, MP4/M4A ilst atoms, WAV LIST/INFO.
import { flacBlocks, flacStart } from "./files-media-pcm";
import { boxes, child } from "./files-media-mp4";
import { unb64 } from "./kit";

export type Picture = { mime: string; data: Uint8Array; kind?: string };
export type Tags = { format: string; tags: Record<string, string>; pictures: Picture[] };

const latin1 = (b: Uint8Array) => String.fromCharCode(...b);
const utf8 = (b: Uint8Array) => new TextDecoder().decode(b);
const be32 = (d: Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const le32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const syncsafe = (d: Uint8Array, i: number) => (d[i] << 21) | (d[i + 1] << 14) | (d[i + 2] << 7) | d[i + 3];
const imageMime = (d: Uint8Array) => (d[0] === 0x89 ? "image/png" : d[0] === 0xff ? "image/jpeg" : d[0] === 0x47 ? "image/gif" : d[0] === 0x52 ? "image/webp" : "application/octet-stream");

const ID3_NAMES: Record<string, string> = {
  TIT2: "title", TT2: "title", TPE1: "artist", TP1: "artist", TALB: "album", TAL: "album", TPE2: "albumartist", TP2: "albumartist", TRCK: "track", TRK: "track", TPOS: "disc", TPA: "disc",
  TYER: "date", TYE: "date", TDRC: "date", TCON: "genre", TCO: "genre", TCOM: "composer", TCM: "composer", TBPM: "bpm", TBP: "bpm", TCOP: "copyright", TENC: "encodedby", TSSE: "encoder", TLEN: "length", TPUB: "publisher", TKEY: "key", TLAN: "language", TIT1: "grouping", TIT3: "subtitle",
};
const PIC_TYPES = ["other", "icon", "other icon", "front cover", "back cover", "leaflet", "media", "lead artist", "artist", "conductor", "band", "composer", "lyricist", "location", "recording", "performance", "screen capture", "fish", "illustration", "band logo", "publisher logo"];

function id3text(b: Uint8Array) {
  const enc = b[0], body = b.subarray(1);
  let s: string;
  if (enc === 1 || enc === 2) {
    let le = enc === 1 && body[0] === 0xff, i = enc === 1 && (body[0] === 0xff || body[0] === 0xfe) ? 2 : 0;
    if (enc === 1 && body[0] === 0xfe) le = false;
    const cs: number[] = [];
    for (; i + 1 < body.length; i += 2) cs.push(le ? body[i] | (body[i + 1] << 8) : (body[i] << 8) | body[i + 1]);
    s = String.fromCharCode(...cs);
  } else s = enc === 3 ? utf8(body) : latin1(body);
  return s.replace(/\0+$/, "").split("\0").join(" / ");
}
/** Splits an encoded string at its terminator; returns [string, rest]. */
function cut(b: Uint8Array, enc: number): [string, Uint8Array] {
  const wide = enc === 1 || enc === 2;
  let i = 0;
  if (wide) { while (i + 1 < b.length && (b[i] || b[i + 1])) i += 2; }
  else while (i < b.length && b[i]) i++;
  return [id3text(Uint8Array.of(enc, ...b.subarray(0, i))), b.subarray(i + (wide ? 2 : 1))];
}

function id3v2(d: Uint8Array, t: Tags) {
  const ver = d[3], flags = d[5], size = syncsafe(d, 6);
  let body = d.subarray(10, 10 + size);
  if (flags & 0x80 && ver < 4) { const o: number[] = []; for (let i = 0; i < body.length; i++) { o.push(body[i]); if (body[i] === 0xff && body[i + 1] === 0) i++; } body = Uint8Array.from(o); }
  let p = 0;
  if (flags & 0x40) p = ver === 4 ? syncsafe(body, 0) : be32(body, 0) + 4;
  const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
  while (p + hdr <= body.length && body[p]) {
    const id = latin1(body.subarray(p, p + idLen)), n = ver === 2 ? (body[p + 3] << 16) | (body[p + 4] << 8) | body[p + 5] : ver === 4 ? syncsafe(body, p + 4) : be32(body, p + 4);
    let f = body.subarray(p + hdr, p + hdr + n);
    if (ver === 4 && body[p + 9] & 2) { const o: number[] = []; for (let i = 0; i < f.length; i++) { o.push(f[i]); if (f[i] === 0xff && f[i + 1] === 0) i++; } f = Uint8Array.from(o); }
    if (ver === 4 && body[p + 9] & 1) f = f.subarray(4);
    p += hdr + n;
    if (!/^[A-Z0-9]+$/.test(id)) break;
    if (id === "APIC" || id === "PIC") {
      const enc = f[0];
      let rest = f.subarray(1), mime: string;
      if (id === "PIC") { mime = latin1(rest.subarray(0, 3)).toLowerCase() === "png" ? "image/png" : "image/jpeg"; rest = rest.subarray(3); }
      else { const z = rest.indexOf(0); mime = latin1(rest.subarray(0, z)) || "image/jpeg"; rest = rest.subarray(z + 1); }
      const kind = PIC_TYPES[rest[0]] ?? "other", [, data] = cut(rest.subarray(1), enc);
      t.pictures.push({ mime: mime.includes("/") ? mime : `image/${mime.toLowerCase()}`, data: data.slice(), kind });
    } else if (id === "COMM" || id === "COM" || id === "USLT" || id === "ULT") {
      const [, text] = cut(f.subarray(4), f[0]);
      t.tags[id.startsWith("U") ? "lyrics" : "comment"] = id3text(Uint8Array.of(f[0], ...text));
    } else if (id === "TXXX" || id === "TXX") {
      const [k, v] = cut(f.subarray(1), f[0]);
      t.tags[k.toLowerCase()] = id3text(Uint8Array.of(f[0], ...v));
    } else if (id[0] === "T") t.tags[ID3_NAMES[id] ?? id.toLowerCase()] = id3text(f);
  }
  if (t.tags.genre) t.tags.genre = t.tags.genre.replace(/^\((\d+)\)$/, (_, g) => GENRES[+g] ?? g);
}

const GENRES = "Blues,Classic Rock,Country,Dance,Disco,Funk,Grunge,Hip-Hop,Jazz,Metal,New Age,Oldies,Other,Pop,R&B,Rap,Reggae,Rock,Techno,Industrial,Alternative,Ska,Death Metal,Pranks,Soundtrack,Euro-Techno,Ambient,Trip-Hop,Vocal,Jazz+Funk,Fusion,Trance,Classical,Instrumental,Acid,House,Game,Sound Clip,Gospel,Noise,AlternRock,Bass,Soul,Punk,Space,Meditative,Instrumental Pop,Instrumental Rock,Ethnic,Gothic,Darkwave,Techno-Industrial,Electronic,Pop-Folk,Eurodance,Dream,Southern Rock,Comedy,Cult,Gangsta,Top 40,Christian Rap,Pop/Funk,Jungle,Native American,Cabaret,New Wave,Psychadelic,Rave,Showtunes,Trailer,Lo-Fi,Tribal,Acid Punk,Acid Jazz,Polka,Retro,Musical,Rock & Roll,Hard Rock".split(",");

function id3v1(d: Uint8Array, t: Tags) {
  const b = d.subarray(d.length - 128), s = (i: number, n: number) => latin1(b.subarray(i, i + n)).replace(/\0[\s\S]*$/, "").trim();
  const set = (k: string, v: string) => { if (v && !t.tags[k]) t.tags[k] = v; };
  set("title", s(3, 30)); set("artist", s(33, 30)); set("album", s(63, 30)); set("date", s(93, 4)); set("comment", s(97, b[125] === 0 && b[126] ? 28 : 30));
  if (b[125] === 0 && b[126]) set("track", String(b[126]));
  if (b[127] < GENRES.length) set("genre", GENRES[b[127]]);
}

/** Vorbis comment block body (FLAC block, or an Ogg packet after its 7-byte header). */
function vorbis(b: Uint8Array, t: Tags) {
  const vlen = le32(b, 0);
  let p = 4 + vlen;
  const n = le32(b, p);
  p += 4;
  for (let k = 0; k < n && p + 4 <= b.length; k++) {
    const len = le32(b, p), s = utf8(b.subarray(p + 4, p + 4 + len)), eq = s.indexOf("=");
    p += 4 + len;
    if (eq < 0) continue;
    const key = s.slice(0, eq).toLowerCase(), v = s.slice(eq + 1);
    if (key === "metadata_block_picture") { try { flacPicture(unb64(v), t); } catch { /* bad picture */ } continue; }
    t.tags[key] = t.tags[key] ? `${t.tags[key]} / ${v}` : v;
  }
}
function flacPicture(b: Uint8Array, t: Tags) {
  const kind = PIC_TYPES[be32(b, 0)] ?? "other", ml = be32(b, 4), mime = latin1(b.subarray(8, 8 + ml)), dl = be32(b, 8 + ml), p = 12 + ml + dl + 16, n = be32(b, p);
  t.pictures.push({ mime, data: b.slice(p + 4, p + 4 + n), kind });
}

/** Packets of the first logical stream of an Ogg file (only the first few are needed for tags). */
function oggPackets(d: Uint8Array, max = 3) {
  const out: Uint8Array[] = [];
  let cur: number[] = [], p = 0;
  while (p + 27 <= d.length && out.length < max) {
    if (latin1(d.subarray(p, p + 4)) !== "OggS") break;
    const segs = d[p + 26], table = d.subarray(p + 27, p + 27 + segs);
    let q = p + 27 + segs;
    for (const len of table) { for (let i = 0; i < len; i++) cur.push(d[q + i]); q += len; if (len < 255) { out.push(Uint8Array.from(cur)); cur = []; } }
    p = q;
  }
  return out;
}

const MP4_NAMES: Record<string, string> = { "©nam": "title", "©ART": "artist", "©alb": "album", aART: "albumartist", "©day": "date", "©gen": "genre", "©wrt": "composer", "©cmt": "comment", "©too": "encoder", "©lyr": "lyrics", "©grp": "grouping", cprt: "copyright", desc: "description", tvsh: "show", "©pub": "publisher" };
function mp4(d: Uint8Array, t: Tags) {
  const moov = child(d, boxes(d, 0, d.length), "moov"), udta = moov && child(d, boxes(d, moov.body, moov.end), "udta"), meta = udta && child(d, boxes(d, udta.body, udta.end), "meta");
  if (!meta) return;
  const off = be32(d, meta.body + 4) > 8 && latin1(d.subarray(meta.body + 4, meta.body + 8)) !== "hdlr" ? 0 : 4, ilst = child(d, boxes(d, meta.body + off, meta.end), "ilst");
  if (!ilst) return;
  for (const item of boxes(d, ilst.body, ilst.end)) {
    let name = item.type;
    for (const b of boxes(d, item.body, item.end)) {
      if (b.type === "name") name = utf8(d.subarray(b.body + 4, b.end));
      if (b.type !== "data") continue;
      const type = be32(d, b.body) & 0xffffff, v = d.subarray(b.body + 8, b.end);
      if (item.type === "covr") { t.pictures.push({ mime: type === 14 ? "image/png" : type === 13 ? "image/jpeg" : imageMime(v), data: v.slice(), kind: "front cover" }); continue; }
      const key = MP4_NAMES[item.type] ?? (item.type === "----" ? name.toLowerCase() : item.type.replace("©", "").toLowerCase());
      if (item.type === "trkn" || item.type === "disk") t.tags[item.type === "trkn" ? "track" : "disc"] = `${(v[2] << 8) | v[3]}${(v[4] << 8) | v[5] ? `/${(v[4] << 8) | v[5]}` : ""}`;
      else if (item.type === "gnre") t.tags.genre = GENRES[((v[0] << 8) | v[1]) - 1] ?? "";
      else if (type === 1) t.tags[key] = utf8(v);
      else if (type === 21 || type === 0) t.tags[key] = String(v.reduce((x, y) => x * 256 + y, 0));
    }
  }
}

function wavInfo(d: Uint8Array, t: Tags) {
  const NAMES: Record<string, string> = { INAM: "title", IART: "artist", IPRD: "album", ICRD: "date", IGNR: "genre", ICMT: "comment", ITRK: "track", ISFT: "encoder", ICOP: "copyright" };
  for (let p = 12; p + 8 <= d.length; ) {
    const id = latin1(d.subarray(p, p + 4)), n = le32(d, p + 4);
    if (id === "LIST" && latin1(d.subarray(p + 8, p + 12)) === "INFO")
      for (let q = p + 12; q + 8 <= p + 8 + n; ) { const k = latin1(d.subarray(q, q + 4)), m = le32(d, q + 4); t.tags[NAMES[k] ?? k.toLowerCase()] = latin1(d.subarray(q + 8, q + 8 + m)).replace(/\0+$/, ""); q += 8 + m + (m & 1); }
    if (id === "id3 " || id === "ID3 ") id3v2(d.subarray(p + 8, p + 8 + n), t);
    p += 8 + n + (n & 1);
  }
}

/** Every tag and embedded picture this file carries. */
export function readTags(d: Uint8Array): Tags {
  const t: Tags = { format: "", tags: {}, pictures: [] }, head = latin1(d.subarray(0, 12));
  if (head.startsWith("fLaC") || (head.startsWith("ID3") && flacStart(d) >= 0)) {
    t.format = "FLAC";
    for (const [type, at, len] of flacBlocks(d).blocks) { if (type === 4) vorbis(d.subarray(at, at + len), t); if (type === 6) flacPicture(d.subarray(at, at + len), t); }
  } else if (head.startsWith("ID3")) { t.format = "ID3v2." + d[3]; id3v2(d, t); }
  else if (head.startsWith("OggS")) {
    const [id, comments] = oggPackets(d);
    t.format = latin1(id.subarray(0, 8)) === "OpusHead" ? "Ogg Opus" : "Ogg Vorbis";
    if (comments && latin1(comments.subarray(0, 8)) === "OpusTags") vorbis(comments.subarray(8), t);
    else if (comments && latin1(comments.subarray(1, 7)) === "vorbis") vorbis(comments.subarray(7), t);
  } else if (head.slice(4, 8) === "ftyp") { t.format = "MP4"; mp4(d, t); }
  else if (head.startsWith("RIFF")) { t.format = "WAV"; wavInfo(d, t); }
  if (d.length >= 128 && latin1(d.subarray(d.length - 128, d.length - 125)) === "TAG") { t.format ||= "ID3v1"; id3v1(d, t); }
  return t;
}
