// Media probing without decoding: MP4/MOV, Matroska/WebM, MP3, ADTS AAC, Ogg, WAV, AIFF, FLAC and images.
// Also MP3/ADTS frame scanning and an Ogg page writer, used when audio is moved between containers.
import { UserError } from "@utopia/util/say";
import { flacBlocks, flacStart } from "./files-media-pcm";
import { KIND, isMkv, isMp4, mp4Chapters, readMkv, readMovie } from "./files-media-mp4";
import { imageSize, sniff } from "./files-media-sniff";
import { readTags } from "./files-media-tags";

export type Stream = { index: number; type: string; codec: string; profile?: string; width?: number; height?: number; fps?: number; rate?: number; channels?: number; bits?: number; language?: string; title?: string; bitrate?: number; duration?: number; frames?: number; hdr?: string; rotation?: number };
export type Probe = { format: string; mime: string; size: number; duration: number; bitrate?: number; streams: Stream[]; tags: Record<string, string>; chapters: { start: number; end: number; title: string }[] };

const be32 = (d: Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const le32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const le16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);
const tag4 = (d: Uint8Array, i: number) => String.fromCharCode(d[i], d[i + 1], d[i + 2], d[i + 3]);
const r3 = (x: number) => Math.round(x * 1000) / 1000;

// ---------- MP3 ----------
const BR: Record<string, number[]> = {
  "1-1": [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], "1-2": [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], "1-3": [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], "2-2": [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
export type MpegFrame = { off: number; size: number; rate: number; samples: number; channels: number; kbps: number; version: string; layer: number };
export function mpegHeader(d: Uint8Array, p: number): MpegFrame | null {
  if (d[p] !== 0xff || (d[p + 1] & 0xe0) !== 0xe0) return null;
  const v = (d[p + 1] >> 3) & 3, layer = 4 - ((d[p + 1] >> 1) & 3), bi = d[p + 2] >> 4, si = (d[p + 2] >> 2) & 3, pad = (d[p + 2] >> 1) & 1;
  if (v === 1 || layer === 4 || bi === 0 || bi === 15 || si === 3) return null;
  const v1 = v === 3, kbps = BR[`${v1 ? 1 : 2}-${v1 ? layer : layer === 1 ? 1 : 2}`][bi - 1], rate = [44100, 48000, 32000][si] / (v1 ? 1 : v === 2 ? 2 : 4);
  const samples = layer === 1 ? 384 : layer === 3 && !v1 ? 576 : 1152, size = layer === 1 ? (Math.floor((12 * kbps * 1000) / rate) + pad) * 4 : Math.floor(((samples / 8) * kbps * 1000) / rate) + pad;
  return { off: p, size, rate, samples, channels: d[p + 3] >> 6 === 3 ? 1 : 2, kbps, version: v1 ? "1" : v === 2 ? "2" : "2.5", layer };
}
/** Every MPEG audio frame after any ID3v2 tag (stops at the first break, e.g. an ID3v1 tag). */
export function mp3Frames(d: Uint8Array): MpegFrame[] {
  let p = 0;
  while (tag4(d, p).startsWith("ID3")) p += 10 + ((d[p + 6] << 21) | (d[p + 7] << 14) | (d[p + 8] << 7) | d[p + 9]) + (d[p + 5] & 0x10 ? 10 : 0);
  for (const end = Math.min(d.length, p + 65536); p < end; p++) { const f = mpegHeader(d, p); if (f && (p + f.size >= d.length || mpegHeader(d, p + f.size))) break; }
  const out: MpegFrame[] = [];
  for (let f = mpegHeader(d, p); f && f.off + f.size <= d.length; f = mpegHeader(d, f.off + f.size)) out.push(f);
  return out;
}

/** A Xing/Info header frame (VBR/gapless info, not audio); `trim` = encoder delay + padding from a LAME tag. */
function xing(d: Uint8Array, f: MpegFrame) {
  const side = f.version === "1" ? (f.channels === 1 ? 17 : 32) : f.channels === 1 ? 9 : 17, p = f.off + 4 + side, id = tag4(d, p);
  if (id !== "Xing" && id !== "Info") return null;
  const flags = be32(d, p + 4), lame = p + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0), q = lame + 21;
  return { trim: q + 3 <= f.off + f.size && /^(LAME|Lavc|Lavf)/.test(tag4(d, lame)) ? ((d[q] << 4) | (d[q + 1] >> 4)) + (((d[q + 1] & 15) << 8) | d[q + 2]) : 0 };
}

// ---------- ADTS AAC ----------
export const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
export type AdtsFrame = { off: number; head: number; size: number; profile: number; rateIndex: number; channels: number };
export function adtsFrames(d: Uint8Array): AdtsFrame[] {
  const out: AdtsFrame[] = [];
  for (let p = 0; p + 7 <= d.length; ) {
    if (d[p] !== 0xff || (d[p + 1] & 0xf6) !== 0xf0) break;
    const size = ((d[p + 3] & 3) << 11) | (d[p + 4] << 3) | (d[p + 5] >> 5), head = d[p + 1] & 1 ? 7 : 9;
    if (size < head || p + size > d.length) break;
    out.push({ off: p, head, size, profile: (d[p + 2] >> 6) + 1, rateIndex: (d[p + 2] >> 2) & 15, channels: ((d[p + 2] & 1) << 2) | (d[p + 3] >> 6) });
    p += size;
  }
  return out;
}
export const isAdts = (d: Uint8Array) => adtsFrames(d.subarray(0, 8192)).length > 1 || (adtsFrames(d).length === 1 && adtsFrames(d)[0].size === d.length);
const AOT: Record<number, string> = { 1: "AAC Main", 2: "AAC LC", 3: "AAC SSR", 4: "AAC LTP", 5: "HE-AAC", 29: "HE-AACv2" };

// ---------- Ogg ----------
const OGG_CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; return c >>> 0; });
/** Ogg pages for a list of packets with their end granule positions (header packets get granule 0). */
export function writeOgg(packets: { data: Uint8Array; granule: number }[], serial = 0x55544f50): Uint8Array {
  const pages: Uint8Array[] = [];
  let seq = 0;
  packets.forEach((pk, n) => {
    const lace: number[] = [];
    for (let left = pk.data.length; ; left -= 255) { lace.push(Math.min(255, left)); if (left < 255) break; }
    for (let s = 0, off = 0; s < lace.length; s += 255) {
      const segs = lace.slice(s, s + 255), len = segs.reduce((a, b) => a + b, 0), done = s + 255 >= lace.length, page = new Uint8Array(27 + segs.length + len), v = new DataView(page.buffer);
      page.set([0x4f, 0x67, 0x67, 0x53, 0, (s ? 1 : 0) | (n === 0 && !s ? 2 : 0) | (n === packets.length - 1 && done ? 4 : 0)]);
      const g = done ? pk.granule : -1;
      v.setUint32(6, g < 0 ? 0xffffffff : g >>> 0, true); v.setUint32(10, g < 0 ? 0xffffffff : Math.floor(g / 2 ** 32), true);
      v.setUint32(14, serial, true); v.setUint32(18, seq++, true); page[26] = segs.length; page.set(segs, 27); page.set(pk.data.subarray(off, off + len), 27 + segs.length);
      off += len;
      let crc = 0;
      for (let i = 0; i < page.length; i++) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) ^ page[i]) & 255]) >>> 0;
      v.setUint32(22, crc, true);
      pages.push(page);
    }
  });
  const out = new Uint8Array(pages.reduce((s, p) => s + p.length, 0));
  pages.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}
/** Samples (at 48 kHz) in an Opus packet, from its TOC byte. */
export function opusSamples(p: Uint8Array) {
  if (!p.length) return 0;
  const c = p[0] >> 3, per = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3], code = p[0] & 3;
  return per * (code === 0 ? 1 : code === 3 ? p[1] & 63 : 2);
}
function oggInfo(d: Uint8Array): Stream & { pre: number } {
  const segs = d[26], id = d.subarray(27 + segs, 27 + segs + d.subarray(27, 27 + segs).reduce((a, b) => a + b, 0));
  let last = 0;
  for (let p = d.length - 27; p >= 0; p--) if (d[p] === 0x4f && tag4(d, p) === "OggS") { last = le32(d, p + 6) + le32(d, p + 10) * 2 ** 32; break; }
  const head = String.fromCharCode(...id.subarray(0, 8));
  if (head === "OpusHead") return { index: 0, type: "audio", codec: "Opus", channels: id[9], rate: 48000, pre: le16(id, 10), duration: r3((last - le16(id, 10)) / 48000) };
  if (head.slice(1, 7) === "vorbis") { const rate = le32(id, 12); return { index: 0, type: "audio", codec: "Vorbis", channels: id[11], rate, bitrate: le32(id, 20) || undefined, pre: 0, duration: r3(last / rate) }; }
  if (head.slice(1, 5) === "FLAC") { const si = id.subarray(13 + 8); const rate = (si[10] << 12) | (si[11] << 4) | (si[12] >> 4); return { index: 0, type: "audio", codec: "FLAC", rate, channels: ((si[12] >> 1) & 7) + 1, pre: 0, duration: r3(last / rate) }; }
  if (head.slice(1, 7) === "theora") return { index: 0, type: "video", codec: "Theora", pre: 0 };
  return { index: 0, type: "data", codec: head.replace(/[^ -~]/g, ""), pre: 0 };
}

// ---------- PCM containers ----------
function pcmInfo(d: Uint8Array): Stream | null {
  const t = tag4(d, 0);
  if ((t === "RIFF" || t === "RF64") && tag4(d, 8) === "WAVE") {
    let fmt = -1, size = 0;
    for (let p = 12; p + 8 <= d.length; ) { const id = tag4(d, p), n = le32(d, p + 4); if (id === "fmt ") fmt = p + 8; if (id === "data") { size = n === 0xffffffff ? d.length - p - 8 : Math.min(n, d.length - p - 8); break; } p += 8 + n + (n & 1); }
    if (fmt < 0) return null;
    let code = le16(d, fmt);
    if (code === 0xfffe) code = le16(d, fmt + 24);
    const ch = le16(d, fmt + 2), rate = le32(d, fmt + 4), bps = le32(d, fmt + 8), bits = le16(d, fmt + 14);
    return { index: 0, type: "audio", codec: ({ 1: "PCM", 3: "PCM float", 6: "A-law", 7: "µ-law", 0x55: "MP3", 2: "ADPCM", 0x11: "IMA ADPCM" } as Record<number, string>)[code] ?? `format 0x${code.toString(16)}`, rate, channels: ch, bits, bitrate: bps * 8, duration: r3(size / bps) };
  }
  if (t === "FORM" && (tag4(d, 8) === "AIFF" || tag4(d, 8) === "AIFC"))
    for (let p = 12; p + 8 <= d.length; ) {
      const n = be32(d, p + 4);
      if (tag4(d, p) === "COMM") {
        const e = ((d[p + 16] & 0x7f) << 8) | d[p + 17], rate = Math.round((be32(d, p + 18) * 2 ** 32 + be32(d, p + 22)) * 2 ** (e - 16383 - 63)), frames = be32(d, p + 10);
        return { index: 0, type: "audio", codec: tag4(d, 8) === "AIFC" ? `PCM (${tag4(d, p + 26).trim()})` : "PCM", rate, channels: (d[p + 8] << 8) | d[p + 9], bits: (d[p + 14] << 8) | d[p + 15], duration: r3(frames / rate) };
      }
      p += 8 + n + (n & 1);
    }
  if (flacStart(d) >= 0) {
    const [, at] = flacBlocks(d).blocks[0], b = d.subarray(at), rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4), total = (b[13] & 15) * 2 ** 32 + be32(b, 14);
    return { index: 0, type: "audio", codec: "FLAC", rate, channels: ((b[12] >> 1) & 7) + 1, bits: (((b[12] & 1) << 4) | (b[13] >> 4)) + 1, duration: r3(total / rate) };
  }
  return null;
}

const NAMES: Record<string, string> = {
  avc1: "H.264", avc3: "H.264", hvc1: "H.265 (HEVC)", hev1: "H.265 (HEVC)", dvh1: "H.265 (HEVC, Dolby Vision)", dvhe: "H.265 (HEVC, Dolby Vision)", av01: "AV1", vp09: "VP9", vp08: "VP8", mp4v: "MPEG-4 Visual", jpeg: "Motion JPEG", mjpa: "Motion JPEG",
  apch: "ProRes 422 HQ", apcn: "ProRes 422", apcs: "ProRes 422 LT", apco: "ProRes 422 Proxy", ap4h: "ProRes 4444", "s263": "H.263",
  mp4a: "AAC", "ac-3": "AC-3", "ec-3": "E-AC-3", alac: "ALAC", Opus: "Opus", fLaC: "FLAC", sowt: "PCM", twos: "PCM", lpcm: "PCM", ipcm: "PCM", samr: "AMR", ".mp3": "MP3",
  tx3g: "Timed Text (tx3g)", wvtt: "WebVTT", c608: "CEA-608", stpp: "TTML", text: "QuickTime Text", tmcd: "Timecode",
  "V_MPEG4/ISO/AVC": "H.264", "V_MPEGH/ISO/HEVC": "H.265 (HEVC)", V_VP8: "VP8", V_VP9: "VP9", V_AV1: "AV1", "V_MPEG4/ISO/ASP": "MPEG-4 Visual", V_THEORA: "Theora", "V_MS/VFW/FOURCC": "VfW",
  A_AAC: "AAC", A_OPUS: "Opus", A_VORBIS: "Vorbis", A_FLAC: "FLAC", "A_MPEG/L3": "MP3", "A_MPEG/L2": "MP2", A_AC3: "AC-3", A_EAC3: "E-AC-3", A_DTS: "DTS", "A_PCM/INT/LIT": "PCM", "A_PCM/FLOAT/IEEE": "PCM float", A_TRUEHD: "TrueHD",
  "S_TEXT/UTF8": "SubRip (SRT)", "S_TEXT/ASS": "ASS", "S_TEXT/SSA": "SSA", "S_TEXT/WEBVTT": "WebVTT", "D_WEBVTT/SUBTITLES": "WebVTT", "D_WEBVTT/CAPTIONS": "WebVTT", "S_HDMV/PGS": "PGS (bitmap)", S_VOBSUB: "VobSub (bitmap)",
};
const rotation = (m?: number[]) => { if (!m) return 0; const deg = Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI); return (deg + 360) % 360; };

/** `probe` plus the file's tags (ID3, Vorbis comments, MP4 ilst, RIFF INFO) read by music-metadata. */
export async function probeTags(d: Uint8Array, name = ""): Promise<Probe> {
  const p = probe(d, name);
  try { p.tags = { ...(await readTags(d)).tags, ...p.tags }; } catch { /* untagged or unreadable */ }
  return p;
}

/** Everything about a media file that can be read from its container (container tags only; see `probeTags`). */
export function probe(d: Uint8Array, name = ""): Probe {
  const sn = sniff(d, name), base = { mime: sn.mime, size: d.length, tags: {} as Record<string, string>, chapters: [] as Probe["chapters"] };
  const done = (p: Omit<Probe, "bitrate">): Probe => ({ ...p, duration: r3(p.duration), bitrate: p.duration ? Math.round((d.length * 8) / p.duration) : undefined });
  if (isMp4(d)) {
    const m = readMovie(d), duration = m.duration / (m.timescale || 1);
    const streams = m.tracks.map((t, index): Stream => {
      const secs = t.duration / (t.timescale || 1), bytes = t.samples.reduce((s, x) => s + x.size, 0), rot = rotation(t.matrix);
      return {
        index, type: KIND[t.handler] ?? t.handler, codec: NAMES[t.codec] ?? t.codec, profile: t.profile, width: t.width, height: t.height, rate: t.rate, channels: t.channels, bits: t.handler === "soun" ? t.bits : undefined,
        fps: t.handler === "vide" && secs ? r3(t.samples.length / secs) : undefined, language: t.language, title: t.name || undefined, bitrate: secs ? Math.round((bytes * 8) / secs) : undefined, duration: r3(secs), frames: t.samples.length, hdr: t.hdr, rotation: t.handler === "vide" && rot ? rot : undefined,
      };
    });
    const kind = m.brand.trim() === "qt" ? "QuickTime (MOV)" : m.brand === "M4A " || m.brand === "M4B " ? `MPEG-4 audio (${m.brand.trim()})` : `MPEG-4 (${m.brand.trim()})`;
    return done({ ...base, format: kind + (m.fragmented ? ", fragmented" : ""), duration, streams, tags: m.created ? { created: m.created } : {}, chapters: mp4Chapters(d, m) });
  }
  if (isMkv(d)) {
    const m = readMkv(d);
    const streams = m.tracks.map((t, index): Stream => ({ index, type: t.type, codec: NAMES[t.codec] ?? t.codec, width: t.width, height: t.height, rate: t.rate, channels: t.channels, bits: t.bits, fps: t.defaultDuration && t.type === "video" ? r3(1e9 / t.defaultDuration) : undefined, language: t.language, title: t.name }));
    const tags = { ...m.tags, ...(m.title ? { title: m.title } : {}), ...(m.app ? { encoder: m.app } : {}), ...(m.date ? { created: m.date } : {}) };
    return done({ ...base, format: m.docType === "webm" ? "WebM" : "Matroska", duration: m.duration, streams, tags, chapters: m.chapters });
  }
  if (tag4(d, 0) === "OggS") { const { pre: _, ...s } = oggInfo(d); return done({ ...base, format: "Ogg", duration: s.duration ?? 0, streams: [s] }); }
  const pcm = pcmInfo(d);
  if (pcm) return done({ ...base, format: pcm.codec === "FLAC" ? "FLAC" : tag4(d, 0) === "FORM" ? "AIFF" : "WAV", duration: pcm.duration ?? 0, streams: [pcm] });
  if (isAdts(d)) {
    const fs = adtsFrames(d), f = fs[0], rate = AAC_RATES[f.rateIndex], duration = (fs.length * 1024) / rate;
    return done({ ...base, format: "ADTS AAC", duration, streams: [{ index: 0, type: "audio", codec: "AAC", profile: AOT[f.profile], rate, channels: f.channels, frames: fs.length, bitrate: Math.round((d.length * 8) / duration), duration: r3(duration) }], tags: {} });
  }
  let mp3 = mp3Frames(d);
  if (mp3.length > 1) {
    const x = xing(d, mp3[0]);
    if (x) mp3 = mp3.slice(1);
    const f = mp3[0], duration = (mp3.reduce((s, y) => s + y.samples, 0) - (x?.trim ?? 0)) / f.rate, vbr = mp3.some((x) => x.kbps !== f.kbps), bytes = mp3.reduce((s, x) => s + x.size, 0);
    return done({ ...base, format: `MPEG-${f.version} Layer ${"I".repeat(f.layer)}`, duration, streams: [{ index: 0, type: "audio", codec: f.layer === 3 ? "MP3" : `MP${f.layer}`, profile: vbr ? "VBR" : "CBR", rate: f.rate, channels: f.channels, frames: mp3.length, bitrate: Math.round((bytes * 8) / duration), duration: r3(duration) }] });
  }
  const img = imageSize(d);
  if (img) return { ...base, format: sn.what, duration: 0, streams: [{ index: 0, type: "image", codec: sn.ext.toUpperCase() || sn.what, width: img[0], height: img[1] }] };
  throw new UserError("Not a recognised media file ({a0})", { a0: sn.what });
}
