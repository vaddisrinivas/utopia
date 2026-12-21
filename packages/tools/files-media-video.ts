// Video and media container tools. Streams are copied, never re-encoded: probing, chapters, subtitles, audio
// extraction, muting, audio replacement, keyframe trims and splits, and rotate/flip via the display matrix.
import { UserError } from "@utopia/util/say";
import { human } from "./files-media-files";
import { buildMp4, chapterTracks, editOffset, element, isMkv, isMp4, mkvWithout, mp4Chapters, mp4Cues, mp4aEntry, readMkv, readMovie, cut, tx3gEntry, tx3gSample, videoEntry, writeMovie, type Movie, type Out, type Track } from "./files-media-mp4";
import { AAC_RATES, adtsFrames, isAdts, mp3Frames, opusSamples, probe, probeTags, writeOgg, type Probe } from "./files-media-probe";
import { parseSubs, writeSubs, assText, type Cue, type SubFormat } from "./files-media-subs";
import { file, stem, str, tool, utf8, type Bytes, type Field, type Tool } from "./kit";

const MEDIA: Field = { name: "file", kind: "file", label: "Media file", accept: "video/*,audio/*" };
const VIDEO: Field = { name: "file", kind: "file", label: "Video", accept: "video/*", hint: "MP4, MOV or M4V" };
const concatBytes = (parts: Uint8Array[]) => { const o = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); parts.reduce((n, p) => (o.set(p, n), n + p.length), 0); return o; };
const secs = (v: unknown, fallback = 0) => { const s = String(v ?? "").trim(); if (!s) return fallback; const n = s.split(":").reduce((t, p) => t * 60 + Number(p), 0); if (!Number.isFinite(n) || n < 0) throw new UserError("Not a time: {a0}", { a0: String(v) }); return n; };

function movieOf(f: Bytes): { d: Uint8Array; movie: Movie } {
  if (!f?.data) throw new UserError("Pick a video");
  if (!isMp4(f.data)) throw new UserError("{m}", { m: isMkv(f.data) ? "Matroska/WebM can't be cut or remuxed here; this works on MP4, MOV and M4V" : "Not an MP4/MOV file" });
  return { d: f.data, movie: readMovie(f.data) };
}
const whole = (t: Track): Out => ({ track: t, samples: t.samples });
const ext = (m: Movie) => (m.brand.trim() === "qt" ? "mov" : m.brand.startsWith("M4V") ? "m4v" : "mp4");
const mimeOf = (e: string) => (e === "mov" ? "video/quicktime" : e === "m4a" ? "audio/mp4" : "video/mp4");

// ---------- display matrix ----------
type M2 = [number, number, number, number];
const TURN: Record<string, M2> = { cw: [0, 1, -1, 0], ccw: [0, -1, 1, 0], "180": [-1, 0, 0, -1], hflip: [-1, 0, 0, 1], vflip: [1, 0, 0, -1] };
/** The track matrix after applying `r`; translation re-fitted so the picture stays at the origin. */
export function transform(matrix: number[], r: M2, w: number, h: number): number[] {
  const [a, b, , c, d] = matrix.map((x) => x / 65536), m: M2 = [a * r[0] + b * r[2], a * r[1] + b * r[3], c * r[0] + d * r[2], c * r[1] + d * r[3]];
  const xs = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [x * m[0] + y * m[2], x * m[1] + y * m[3]]);
  const fix = (v: number) => Math.round(v * 65536);
  return [fix(m[0]), fix(m[1]), 0, fix(m[2]), fix(m[3]), 0, fix(-Math.min(...xs.map((p) => p[0]))), fix(-Math.min(...xs.map((p) => p[1]))), 0x40000000];
}
function retransform(f: Bytes, key: string, suffix: string) {
  const src = movieOf(f), outs = src.movie.tracks.map((t): Out => (t.handler === "vide" ? { ...whole(t), matrix: transform(t.matrix!, TURN[key], t.width ?? 0, t.height ?? 0) } : whole(t)));
  if (!outs.some((o) => o.matrix)) throw new UserError("No video track");
  const e = ext(src.movie);
  return file(`${stem(f.name)}-${suffix}.${e}`, writeMovie([src], outs), mimeOf(e));
}

// ---------- audio out of containers ----------
function oggFromMkv(t: { codec: string; rate?: number; priv?: Uint8Array }, frames: { time: number; data: Uint8Array }[]) {
  if (!t.priv) throw new UserError("The audio track has no codec header");
  if (t.codec === "A_OPUS") {
    const tags = concatBytes([utf8("OpusTags"), Uint8Array.of(6, 0, 0, 0), utf8("Utopia"), new Uint8Array(4)]);
    let g = 0;
    return writeOgg([{ data: t.priv, granule: 0 }, { data: tags, granule: 0 }, ...frames.map((f) => ({ data: f.data, granule: (g += opusSamples(f.data)) }))]);
  }
  const p = t.priv, n = p[0] + 1, sizes: number[] = []; // Vorbis: three Xiph-laced headers; granules from timestamps
  let q = 1;
  for (let k = 0; k < n - 1; k++) { let s = 0, x; do { x = p[q++]; s += x; } while (x === 255); sizes.push(s); }
  const heads = [...sizes, p.length - q - sizes.reduce((a, b) => a + b, 0)].map((s) => { const h = p.subarray(q, q + s); q += s; return h; }), rate = t.rate ?? 44100;
  return writeOgg([...heads.map((data) => ({ data, granule: 0 })), ...frames.map((f, k) => ({ data: f.data, granule: Math.round((frames[k + 1]?.time ?? f.time + 0.02) * rate) }))]);
}
function wavHeader(bytes: number, ch: number, rate: number, bits: number, float = false) {
  const h = new Uint8Array(44), v = new DataView(h.buffer), ba = (ch * bits) / 8;
  h.set(utf8("RIFF")); v.setUint32(4, 36 + bytes, true); h.set(utf8("WAVEfmt "), 8); v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * ba, true); v.setUint16(32, ba, true); v.setUint16(34, bits, true); h.set(utf8("data"), 36); v.setUint32(40, bytes, true);
  return h;
}
export function extractAudio(f: Bytes): Bytes {
  const d = f.data, name = stem(f.name);
  if (isMp4(d)) {
    const movie = readMovie(d), t = movie.tracks.find((x) => x.handler === "soun");
    if (!t) throw new UserError("This video has no audio track");
    const raw = (e: string, mime: string) => file(`${name}.${e}`, concatBytes(t.samples.map((s) => d.subarray(s.off, s.off + s.size))), mime);
    if (t.profile === "MP3") return raw("mp3", "audio/mpeg");
    if (t.codec === "ac-3" || t.codec === "ec-3") return raw(t.codec.replace("-", ""), "audio/" + t.codec.replace("-", ""));
    return file(`${name}.m4a`, writeMovie([{ d, movie }], [whole(t)], { brand: "M4A " }), "audio/mp4");
  }
  if (isMkv(d)) {
    const m = readMkv(d), t = m.tracks.find((x) => x.type === "audio");
    if (!t) throw new UserError("This video has no audio track");
    const frames = m.frames(t.number), data = () => concatBytes(frames.map((x) => x.data));
    switch (t.codec) {
      case "A_AAC": return file(`${name}.m4a`, buildMp4([{ handler: "soun", timescale: t.rate ?? 44100, entry: mp4aEntry(t.channels ?? 2, t.rate ?? 44100, 0x40, t.priv), samples: frames.map((x) => ({ data: x.data, dur: 1024 })), language: t.language }], { brand: "M4A " }), "audio/mp4");
      case "A_OPUS": return file(`${name}.opus`, oggFromMkv(t, frames), "audio/ogg");
      case "A_VORBIS": return file(`${name}.ogg`, oggFromMkv(t, frames), "audio/ogg");
      case "A_FLAC": return file(`${name}.flac`, concatBytes([t.priv ?? new Uint8Array(), data()]), "audio/flac");
      case "A_MPEG/L3": return file(`${name}.mp3`, data(), "audio/mpeg");
      case "A_AC3": case "A_EAC3": case "A_DTS": { const e = t.codec.slice(2).toLowerCase(); return file(`${name}.${e}`, data(), `audio/${e}`); }
      case "A_PCM/INT/LIT": case "A_PCM/FLOAT/IEEE": { const b = data(); return file(`${name}.wav`, concatBytes([wavHeader(b.length, t.channels ?? 2, Math.round(t.rate ?? 44100), t.bits ?? 16, t.codec.includes("FLOAT")), b]), "audio/wav"); }
      default: throw new UserError("Can't copy {a0} audio into a standalone file", { a0: t.codec });
    }
  }
  throw new UserError("Not an MP4/MOV or Matroska/WebM file");
}

/** Audio from an MP4/M4A/MOV, MP3 or ADTS .aac file, as an MP4 audio track ready to mux. */
function audioSource(f: Bytes): { d: Uint8Array; movie: Movie; track: Track } {
  const d = f.data;
  let mp4 = d;
  if (!isMp4(d)) {
    if (isAdts(d)) {
      const fs = adtsFrames(d), a = fs[0], rate = AAC_RATES[a.rateIndex];
      mp4 = buildMp4([{ handler: "soun", timescale: rate, entry: mp4aEntry(a.channels, rate, 0x40, Uint8Array.of((a.profile << 3) | (a.rateIndex >> 1), ((a.rateIndex & 1) << 7) | (a.channels << 3))), samples: fs.map((x) => ({ data: d.subarray(x.off + x.head, x.off + x.size), dur: 1024 })) }]);
    } else {
      const fs = mp3Frames(d);
      if (fs.length < 2) throw new UserError("The audio must be M4A/MP4/MOV, MP3 or AAC (ADTS)");
      mp4 = buildMp4([{ handler: "soun", timescale: fs[0].rate, entry: mp4aEntry(fs[0].channels, fs[0].rate, 0x6b), samples: fs.map((x) => ({ data: d.subarray(x.off, x.off + x.size), dur: x.samples })) }]);
    }
  }
  const movie = readMovie(mp4), track = movie.tracks.find((t) => t.handler === "soun");
  if (!track) throw new UserError("That file has no audio track");
  return { d: mp4, movie, track };
}

// ---------- subtitles out of containers ----------
export function containerCues(d: Uint8Array, nth = 1): Cue[] {
  if (isMp4(d)) {
    const m = readMovie(d), chaps = chapterTracks(d, m), subs = m.tracks.filter((t) => ["tx3g", "wvtt", "text"].includes(t.codec) && !chaps.has(t.id));
    const t = subs[nth - 1];
    if (!t) throw new UserError("{m}", { m: subs.length ? `There are only ${subs.length} subtitle tracks` : "No text subtitle track (tx3g/WebVTT) in this file" });
    return mp4Cues(d, t);
  }
  if (isMkv(d)) {
    const m = readMkv(d), subs = m.tracks.filter((t) => t.type === "subtitle" && /^(S_TEXT\/|D_WEBVTT)/.test(t.codec)), t = subs[nth - 1];
    if (!t) throw new UserError("{m}", { m: subs.length ? `There are only ${subs.length} text subtitle tracks` : "No text subtitle track (bitmap subtitles can't be converted)" });
    const fr = m.frames(t.number), ass = /ASS|SSA/.test(t.codec);
    return fr.map((x, k) => {
      const raw = str(x.data);
      return { start: x.time, end: x.dur ? x.time + x.dur : fr[k + 1]?.time ?? x.time + 3, text: ass ? assText(raw.split(",").slice(8).join(",")) : raw.replace(/<(?!\/?[ibu]>)[^>]*>/g, "").trim() };
    }).filter((c) => c.text);
  }
  throw new UserError("Not an MP4/MOV or Matroska/WebM file");
}

// ---------- MediaInfo-style report ----------
const clock = (s: number) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3.6e6), m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1000) % 60; return [h && `${h} h`, (h || m) && `${m} min`, `${sec} s`, !h && `${ms % 1000} ms`].filter(Boolean).join(" "); };
const kbps = (b?: number) => (b ? (b >= 1e6 ? `${(b / 1e6).toFixed(1)} Mb/s` : `${Math.round(b / 1000)} kb/s`) : undefined);
function mediaTracks(p: Probe) {
  const general: Record<string, unknown> = { "@type": "General", Format: p.format, FileSize: human(p.size), Duration: clock(p.duration), OverallBitRate: kbps(p.bitrate), ...Object.fromEntries(Object.entries(p.tags).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v])) };
  if (p.chapters.length) general.Chapters = p.chapters.map((c) => `${clock(c.start)}: ${c.title}`).join("; ");
  const kind = (t: string) => (t === "video" ? "Video" : t === "audio" ? "Audio" : t === "image" ? "Image" : t === "subtitle" || t === "text" ? "Text" : "Other");
  return [general, ...p.streams.map((s) => ({
    "@type": kind(s.type), ID: s.index + 1, Format: s.codec, Format_Profile: s.profile, Duration: s.duration ? clock(s.duration) : undefined, BitRate: kbps(s.bitrate),
    Width: s.width ? `${s.width} pixels` : undefined, Height: s.height ? `${s.height} pixels` : undefined, FrameRate: s.fps ? `${s.fps} FPS` : undefined, FrameCount: s.type === "video" ? s.frames : undefined,
    Rotation: s.rotation ? `${s.rotation}°` : undefined, HDR_Format: s.hdr, Channels: s.channels ? `${s.channels} channel${s.channels > 1 ? "s" : ""}` : undefined, SamplingRate: s.rate ? `${s.rate / 1000} kHz` : undefined,
    BitDepth: s.bits ? `${s.bits} bits` : undefined, Language: s.language && s.language !== "und" ? s.language : undefined, Title: s.title,
  }))].map((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined && v !== "")));
}
const label = (k: string) => k.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^(.)/, (c) => c.toUpperCase());
const xml = (s: unknown) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function mediaInfo(p: Probe, format: string) {
  const tracks = mediaTracks(p);
  if (format === "JSON") return { media: { track: tracks } };
  if (format === "XML") return `<?xml version="1.0" encoding="UTF-8"?>\n<MediaInfo>\n<media>\n${tracks.map((t) => `<track type="${t["@type"]}">\n${Object.entries(t).filter(([k]) => k !== "@type").map(([k, v]) => `  <${k.replace(/[^A-Za-z0-9_]/g, "_")}>${xml(v)}</${k.replace(/[^A-Za-z0-9_]/g, "_")}>`).join("\n")}\n</track>`).join("\n")}\n</media>\n</MediaInfo>\n`;
  return tracks.map((t) => [`${t["@type"]}${t.ID ? ` #${t.ID}` : ""}`, ...Object.entries(t).filter(([k]) => k !== "@type" && k !== "ID").map(([k, v]) => `${label(k).padEnd(32)}: ${v}`)].join("\n")).join("\n\n") + "\n";
}

// ---------- fixtures (built in code) ----------
const AVCC = Uint8Array.of(0, 0, 0, 25, 0x61, 0x76, 0x63, 0x43, 1, 100, 0, 31, 0xff, 0xe1, 0, 4, 0x67, 100, 0, 31, 1, 0, 2, 0x68, 0xce);
const vframe = (k: number) => new Uint8Array(40 + k).fill(k);
/** 4 s: 320×240 H.264-tagged video at 10 fps (keyframe every second), 8 kHz AAC mono, tx3g subtitles and two chapters. */
export function sampleMp4(o: { audio?: boolean; brand?: string } = {}) {
  return buildMp4([
    { handler: "vide", timescale: 1000, entry: videoEntry("avc1", 320, 240, AVCC), width: 320, height: 240, samples: Array.from({ length: 40 }, (_, k) => ({ data: vframe(k), dur: 100, sync: k % 10 === 0 })), name: "Video" },
    ...(o.audio === false ? [] : [{ handler: "soun" as const, timescale: 8000, entry: mp4aEntry(1, 8000, 0x40, Uint8Array.of(0x15, 0x88)), samples: Array.from({ length: 31 }, (_, k) => ({ data: new Uint8Array(20).fill(200 + (k % 50)), dur: 1024 })), language: "eng", name: "Sound" }]),
    { handler: "sbtl", timescale: 1000, entry: tx3gEntry(), samples: [tx3gSample(""), tx3gSample("Hello"), tx3gSample(""), tx3gSample("World <again>"), tx3gSample("")].map((data, k) => ({ data, dur: [500, 1000, 500, 1000, 1000][k] })), language: "eng" },
  ], { brand: o.brand, chapters: [{ start: 0, title: "Intro" }, { start: 2, title: "Main" }] });
}
/** An M4A-like file of 8 kHz AAC frames (opaque payloads), `n` frames long. */
const sampleM4a = (n: number) => buildMp4([{ handler: "soun", timescale: 8000, entry: mp4aEntry(2, 8000, 0x40, Uint8Array.of(0x15, 0x90)), samples: Array.from({ length: n }, (_, k) => ({ data: new Uint8Array(30).fill(k), dur: 1024 })) }], { brand: "M4A " });
const uintEl = (id: number, v: number) => element(id, [Uint8Array.of(...[3, 2, 1, 0].map((k) => (v >>> (8 * k)) & 255))]);
const f64El = (id: number, v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return element(id, [b]); };
const strEl = (id: number, s: string) => element(id, [utf8(s)]);
const block = (track: number, rel: number, key: boolean, data: Uint8Array) => element(0xa3, [Uint8Array.of(0x80 | track, rel >> 8, rel & 255, key ? 0x80 : 0), data]);
/** 3 s WebM: VP9 video, Opus audio (20 ms packets), French SRT-style subtitles, one chapter. */
export function sampleMkv() {
  const opusHead = concatBytes([utf8("OpusHead"), Uint8Array.of(1, 2, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0)]);
  const tracks = element(0x1654ae6b, [
    element(0xae, [uintEl(0xd7, 1), uintEl(0x83, 1), strEl(0x86, "V_VP9"), element(0xe0, [uintEl(0xb0, 640), uintEl(0xba, 360)]), uintEl(0x23e383, 40000000)]),
    element(0xae, [uintEl(0xd7, 2), uintEl(0x83, 2), strEl(0x86, "A_OPUS"), element(0x63a2, [opusHead]), element(0xe1, [f64El(0xb5, 48000), uintEl(0x9f, 2)])]),
    element(0xae, [uintEl(0xd7, 3), uintEl(0x83, 17), strEl(0x86, "S_TEXT/UTF8"), strEl(0x22b59c, "fre")]),
  ]);
  const blocks: Uint8Array[] = [uintEl(0xe7, 0)];
  for (let t = 0; t < 3000; t += 20) { if (t % 40 === 0) blocks.push(block(1, t, t % 1000 === 0, new Uint8Array(30).fill(t / 40))); blocks.push(block(2, t, true, Uint8Array.of(0x08, 1, 2, 3))); }
  blocks.push(element(0xa0, [element(0xa1, [Uint8Array.of(0x83, 0x01, 0xf4, 0), utf8("Bonjour <b>tout</b>")]), uintEl(0x9b, 1000)]));
  const seg = element(0x18538067, [
    element(0x1549a966, [uintEl(0x2ad7b1, 1000000), f64El(0x4489, 3000), strEl(0x7ba9, "Sample"), strEl(0x4d80, "Utopia")]), tracks,
    element(0x1043a770, [element(0x45b9, [element(0xb6, [uintEl(0x73c4, 1), uintEl(0x91, 0), element(0x80, [strEl(0x85, "Start")])])])]),
    element(0x1f43b675, blocks),
  ]);
  return concatBytes([element(0x1a45dfa3, [uintEl(0x4286, 1), strEl(0x4282, "webm")]), seg]);
}
const mp4 = (name = "clip.mp4", o = {}) => file(name, sampleMp4(o), "video/mp4");
const mkv = () => file("clip.webm", sampleMkv(), "video/webm");
const movie = (o: unknown) => readMovie((o as Bytes).data);

export const tools: Tool[] = [
  tool({
    id: "media.info", name: "Media Info", summary: "Streams, codecs, duration, bitrates, tags and chapters of a media file as JSON.", group: "files", in: [MEDIA],
    run: async (i) => (await probeTags(i.file.data, i.file.name)) as unknown as Record<string, unknown>,
    tests: [
      [{ file: mp4() }, (o) => { const p = o as Probe, [v, a, s] = p.streams; return p.duration === 4 && v.codec === "H.264" && v.profile === "High@L3.1" && v.fps === 10 && v.width === 320 && a.codec === "AAC" && a.profile === "AAC LC" && a.channels === 1 && a.rate === 8000 && s.type === "subtitle" && p.chapters.length === 2; }],
      [{ file: mkv() }, (o) => { const p = o as Probe; return p.format === "WebM" && p.duration === 3 && p.streams.map((s) => s.codec).join() === "VP9,Opus,SubRip (SRT)" && p.streams[0].fps === 25 && p.streams[2].language === "fre" && p.tags.title === "Sample"; }],
      [{ file: file("t.aac", concatBytes(Array.from({ length: 8 }, () => Uint8Array.of(0xff, 0xf1, 0x6c, 0x40, 0x02, 0x1f, 0xfc, 1, 2, 3, 4, 5, 6, 7, 8, 9)))) }, (o) => { const s = (o as Probe).streams[0]; return s.codec === "AAC" && s.profile === "AAC LC" && s.rate === 8000 && s.channels === 1 && s.frames === 8 && (o as Probe).duration === 1.024; }],
      [{ file: file("t.mp3", mp3Fixture(10)) }, (o) => { const p = o as Probe; return p.format === "MPEG-1 Layer III" && p.streams[0].profile === "CBR" && near(p.streams[0].bitrate!, 128000, 300) && p.duration === 0.261 && p.streams[0].channels === 2; }],
    ],
  }),
  tool({
    id: "media.mediainfo", name: "Media Info (MediaInfo)", summary: "MediaInfo-style technical report: general, video, audio and text sections; Text, JSON or XML.", group: "files",
    in: [MEDIA, { name: "format", kind: "choice", options: ["Text", "JSON", "XML"], value: "Text" }],
    run: async (i) => mediaInfo(await probeTags(i.file.data, i.file.name), String(i.format ?? "Text")) as string,
    tests: [
      [{ file: mp4(), format: "Text" }, (o) => /^General\nFormat\s+: MPEG-4 \(isom\)/.test(String(o)) && /Video #1\nFormat\s+: H\.264\nFormat Profile\s+: High@L3\.1/.test(String(o)) && /Sampling Rate\s+: 8 kHz/.test(String(o)) && /Chapters\s+: 0 s 0 ms: Intro; 2 s 0 ms: Main/.test(String(o))],
      [{ file: mkv(), format: "JSON" }, (o) => JSON.stringify(o).includes('"@type":"Audio","ID":2,"Format":"Opus"')],
      [{ file: mkv(), format: "XML" }, (o) => String(o).includes('<track type="Video">\n  <ID>1</ID>\n  <Format>VP9</Format>')],
    ],
  }),
  tool({
    id: "media.duration", name: "Media Duration", summary: "Duration in seconds of a video or audio file.", group: "files", in: [MEDIA],
    run: (i) => String(probe(i.file.data, i.file.name).duration),
    tests: [[{ file: mp4() }, "4"], [{ file: mkv() }, "3"], [{ file: file("t.mp3", mp3Fixture(38)) }, "0.993"]],
  }),
  tool({
    id: "media.chapters", name: "Media Chapters", summary: "Chapter list (start, end, title) of an MP4/M4B/MOV or MKV/WebM file.", group: "files", in: [MEDIA],
    run: (i) => probe(i.file.data, i.file.name).chapters,
    tests: [[{ file: mp4() }, [{ start: 0, end: 2, title: "Intro" }, { start: 2, end: 4, title: "Main" }]], [{ file: mkv() }, [{ start: 0, end: 3, title: "Start" }]]],
  }),
  tool({
    id: "media.extract-subtitles", name: "Extract Subtitles", summary: "Save a text subtitle track (MP4 tx3g/WebVTT, MKV SRT/ASS/WebVTT) as SRT, VTT or ASS.", group: "files",
    in: [VIDEO, { name: "format", kind: "choice", options: ["srt", "vtt", "ass"], value: "srt" }, { name: "track", kind: "number", value: 1, hint: "which subtitle track" }],
    run: (i) => { const f = (i.format ?? "srt") as SubFormat; return file(`${stem(i.file.name)}.${f}`, writeSubs(containerCues(i.file.data, Number(i.track) || 1), f), f === "vtt" ? "text/vtt" : "text/plain"); },
    tests: [
      [{ file: mp4() }, (o) => str((o as Bytes).data) === "1\n00:00:00,500 --> 00:00:01,500\nHello\n\n2\n00:00:02,000 --> 00:00:03,000\nWorld <again>\n"],
      [{ file: mkv(), format: "vtt" }, (o) => str((o as Bytes).data) === "WEBVTT\n\n00:00:00.500 --> 00:00:01.500\nBonjour <b>tout</b>\n"],
    ],
  }),
  tool({
    id: "media.subtitle-convert", name: "Convert Subtitles", summary: "Convert SRT, VTT, ASS/SSA and LRC between each other, optionally shifting all times.", group: "files",
    in: [{ name: "file", kind: "file", label: "Subtitles", accept: ".srt,.vtt,.ass,.ssa,.lrc,text/*" }, { name: "format", kind: "choice", options: ["srt", "vtt", "ass", "lrc"], value: "vtt" }, { name: "shift", kind: "number", value: 0, hint: "seconds to add (negative = earlier)" }],
    run: (i) => {
      const f = (i.format ?? "vtt") as SubFormat, sh = Number(i.shift) || 0, cues = parseSubs(str(i.file.data)).map((c) => ({ ...c, start: Math.max(0, c.start + sh), end: Math.max(0, c.end + sh) })).filter((c) => c.end > 0);
      return file(`${stem(i.file.name)}.${f}`, writeSubs(cues, f), f === "vtt" ? "text/vtt" : "text/plain");
    },
    tests: [
      [{ file: file("a.srt", "1\r\n00:00:01,000 --> 00:00:02,500\r\nHi <i>there</i>\r\nfriend\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\nBye\r\n"), format: "vtt" }, (o) => str((o as Bytes).data) === "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHi <i>there</i>\nfriend\n\n00:01:00.000 --> 00:01:01.000\nBye\n"],
      [{ file: file("a.vtt", "WEBVTT\n\nNOTE x\n\nid1\n00:01.000 --> 00:02.000 align:start\n<v Bob>Hi</v>\n"), format: "ass", shift: 1.5 }, (o) => str((o as Bytes).data).endsWith("Dialogue: 0,0:00:02.50,0:00:03.50,Default,,0,0,0,,Hi\n")],
      [{ file: file("a.ass", "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\i1}One, two{\\i0}\\Nthree\n"), format: "srt" }, (o) => str((o as Bytes).data) === "1\n00:00:01,000 --> 00:00:02,000\n<i>One, two</i>\nthree\n"],
      [{ file: file("a.lrc", "[ar:Someone]\n[00:01.00]Line one\n[00:03.50][00:07.00]Chorus\n"), format: "srt" }, (o) => str((o as Bytes).data) === "1\n00:00:01,000 --> 00:00:03,500\nLine one\n\n2\n00:00:03,500 --> 00:00:07,000\nChorus\n\n3\n00:00:07,000 --> 00:00:12,000\nChorus\n"],
      [{ file: file("a.srt", "1\n00:00:01,000 --> 00:00:02,000\n<b>Hi</b>\n"), format: "lrc", shift: -0.5 }, (o) => str((o as Bytes).data) === "[00:00.50]Hi\n"],
    ],
  }),
  tool({
    id: "media.extract-audio", name: "Extract Audio", summary: "Copy a video's audio track out without re-encoding: AAC to .m4a, Opus/Vorbis to Ogg, FLAC, MP3, PCM to WAV.", group: "files", in: [VIDEO],
    run: (i) => extractAudio(i.file),
    tests: [
      [{ file: mp4() }, (o) => { const m = movie(o); return (o as Bytes).name === "clip.m4a" && m.brand === "M4A " && m.tracks.length === 1 && m.tracks[0].samples.length === 31 && m.tracks[0].profile === "AAC LC"; }],
      [{ file: mkv() }, (o) => { const p = probe((o as Bytes).data); return (o as Bytes).name === "clip.opus" && p.format === "Ogg" && p.streams[0].codec === "Opus" && p.duration === 3; }],
    ],
  }),
  tool({
    id: "media.mute", name: "Mute Video", summary: "Drop the audio tracks; video is copied untouched (MP4/MOV and MKV/WebM).", group: "files", in: [{ ...VIDEO, hint: "MP4, MOV, MKV or WebM" }],
    run: (i) => {
      const d = i.file.data as Uint8Array, name = stem(i.file.name);
      if (isMkv(d)) { const m = readMkv(d), drop = new Set(m.tracks.filter((t) => t.type === "audio").map((t) => t.number)); return file(`${name}-muted.${m.docType === "webm" ? "webm" : "mkv"}`, mkvWithout(d, drop), i.file.mime || "video/webm"); }
      const src = movieOf(i.file), e = ext(src.movie);
      return file(`${name}-muted.${e}`, writeMovie([src], src.movie.tracks.filter((t) => t.handler !== "soun").map(whole)), mimeOf(e));
    },
    tests: [
      [{ file: mp4() }, (o) => { const m = movie(o), src = readMovie(sampleMp4()), d = (o as Bytes).data; return m.tracks.map((t) => t.handler).join() === "vide,sbtl" && m.tracks[0].samples.every((s, k) => d.subarray(s.off, s.off + s.size).every((x) => x === k)) && mp4Chapters(d, m).length === 2 && src.tracks.length === 3; }],
      [{ file: mkv() }, (o) => { const m = readMkv((o as Bytes).data); return m.tracks.map((t) => t.type).join() === "video,subtitle" && m.frames(1).length === 75 && m.frames(2).length === 0 && m.chapters.length === 1; }],
    ],
  }),
  tool({
    id: "media.replace-audio", name: "Replace Video Audio", summary: "Swap a video's soundtrack for an M4A/MP4, MP3 or AAC file; the video stream is copied.", group: "files",
    in: [VIDEO, { name: "audio", kind: "file", label: "New audio", accept: "audio/*", hint: "M4A, MP3 or AAC" }, { name: "shortest", kind: "bool", value: true, label: "Cut the audio to the video's length" }],
    run: (i) => {
      const v = movieOf(i.file), a = audioSource(i.audio), vt = v.movie.tracks.filter((t) => t.handler !== "soun"), len = v.movie.duration / v.movie.timescale;
      const at = i.shortest === false ? whole(a.track) : { track: a.track, samples: cut(a.track, 0, len + editOffset(a.d, a.movie, a.track), false).samples, len };
      const e = ext(v.movie);
      return file(`${stem(i.file.name)}-new-audio.${e}`, writeMovie([v, a], [...vt.map(whole), at]), mimeOf(e));
    },
    tests: [
      [{ file: mp4(), audio: file("song.m4a", sampleM4a(100)) }, (o) => { const m = movie(o), a = m.tracks.find((t) => t.handler === "soun")!; return m.tracks.length === 3 && a.channels === 2 && a.samples.length === 32 && m.duration === 4000; }],
      [{ file: mp4("c.mp4", { audio: false }), audio: file("s.mp3", mp3Fixture(20)), shortest: false }, (o) => { const m = movie(o), a = m.tracks.find((t) => t.handler === "soun")!; return a.profile === "MP3" && a.samples.length === 20 && a.rate === 44100; }],
    ],
  }),
  tool({
    id: "media.trim", name: "Trim Video", summary: "Cut a segment without re-encoding; the start snaps back to the previous keyframe.", group: "files",
    in: [VIDEO, { name: "start", value: "0", hint: "seconds or m:ss" }, { name: "duration", value: "", hint: "seconds; blank = to the end" }],
    run: (i) => {
      const src = movieOf(i.file), from = secs(i.start), dur = String(i.duration ?? "").trim(), to = dur ? from + secs(dur) : Infinity, off = (t: Track) => editOffset(src.d, src.movie, t);
      const lead = src.movie.tracks.find((t) => t.handler === "vide") ?? src.movie.tracks[0], lc = cut(lead, from + off(lead), to + off(lead), true), first = lead.samples.find((x) => x.dts / lead.timescale >= lc.start)!;
      const start = Math.max(0, (first.dts + first.cts) / lead.timescale - off(lead)); // presentation time of the keyframe
      const outs = src.movie.tracks.map((t): Out => { const c = t === lead ? lc : cut(t, start + off(t), to + off(t), false); return { track: t, samples: c.samples, skip: c.skip, len: to - start }; }).filter((o) => o.samples.length);
      if (!outs.length) throw new UserError("Nothing in that range");
      const e = ext(src.movie);
      return file(`${stem(i.file.name)}-trim.${e}`, writeMovie([src], outs, { cut: true }), mimeOf(e));
    },
    tests: [
      [{ file: mp4(), start: "1.5", duration: "1" }, (o) => { const m = movie(o), [v, a] = m.tracks, d = (o as Bytes).data; return v.samples.length === 15 && d[v.samples[0].off] === 10 && v.samples[0].sync && a.samples.length === 13 && m.duration === 1500; }],
      [{ file: mp4(), start: "3" }, (o) => { const m = movie(o); return m.tracks[0].samples.length === 10 && m.duration === 1000; }],
    ],
  }),
  tool({
    id: "media.split", name: "Split Video into Clips", summary: "Cut into clips of about N seconds at keyframes, without re-encoding.", group: "files",
    in: [VIDEO, { name: "seconds", kind: "number", value: 60 }, { name: "prefix", value: "", hint: "file name start; blank = video name" }],
    run: (i) => {
      const src = movieOf(i.file), n = Math.max(0.1, Number(i.seconds) || 60), lead = src.movie.tracks.find((t) => t.handler === "vide") ?? src.movie.tracks[0], ts = lead.timescale, e = ext(src.movie), off = (t: Track) => editOffset(src.d, src.movie, t);
      const cuts = [{ dts: 0, pts: 0 }]; // keyframes: decode time (for the lead track) and presentation time (for the rest)
      for (const s of lead.samples) { const pts = (s.dts + s.cts) / ts - off(lead); if (s.sync && pts >= cuts[cuts.length - 1].pts + n - 1e-9) cuts.push({ dts: s.dts / ts, pts }); }
      const prefix = String(i.prefix || `${stem(i.file.name)}-`);
      return cuts.map((a, k) => {
        const b = cuts[k + 1] ?? { dts: Infinity, pts: Infinity }, outs = src.movie.tracks.map((t): Out => {
          const c = t === lead ? cut(t, a.dts, b.dts, true) : cut(t, a.pts + off(t), b.pts + off(t), false);
          return { track: t, samples: c.samples, skip: c.skip, len: b.pts - a.pts };
        }).filter((o) => o.samples.length);
        return file(`${prefix}${String(k).padStart(3, "0")}.${e}`, writeMovie([src], outs, { cut: true }), mimeOf(e));
      });
    },
    tests: [
      [{ file: mp4(), seconds: 1 }, (o) => { const fs = o as Bytes[]; return fs.map((f) => f.name).join() === "clip-000.mp4,clip-001.mp4,clip-002.mp4,clip-003.mp4" && fs.every((f) => { const m = readMovie(f.data); return m.tracks[0].samples.length === 10 && m.tracks[0].samples[0].sync; }); }],
      [{ file: mp4(), seconds: 2.5, prefix: "part" }, (o) => (o as Bytes[]).map((f) => readMovie(f.data).tracks[0].samples.length).join() === "30,10"],
    ],
  }),
  tool({
    id: "media.rotate", name: "Rotate Video", summary: "Rotate 90° either way or 180° by setting the display matrix (no re-encoding; players apply it).", group: "files",
    in: [VIDEO, { name: "dir", kind: "choice", options: ["clockwise", "counter-clockwise", "180"], value: "clockwise" }],
    run: (i) => { const k = i.dir === "counter-clockwise" ? "ccw" : i.dir === "180" ? "180" : "cw"; return retransform(i.file, k, `rot${k === "cw" ? 90 : k === "ccw" ? 270 : 180}`); },
    tests: [
      [{ file: mp4(), dir: "clockwise" }, (o) => { const t = movie(o).tracks[0]; return t.matrix!.join() === [0, 65536, 0, -65536, 0, 0, 240 * 65536, 0, 0x40000000].join() && probe((o as Bytes).data).streams[0].rotation === 90; }],
      [{ file: mp4(), dir: "180" }, (o) => movie(o).tracks[0].matrix!.join() === [-65536, 0, 0, 0, -65536, 0, 320 * 65536, 240 * 65536, 0x40000000].join()],
    ],
  }),
  tool({
    id: "media.flip", name: "Flip / Mirror Video", summary: "Mirror (hflip) or turn upside down (vflip) via the display matrix; honoured by QuickTime/Apple players and ffmpeg-based ones, not every browser.", group: "files",
    in: [VIDEO, { name: "axis", kind: "choice", options: ["hflip", "vflip"], value: "hflip" }],
    run: (i) => retransform(i.file, i.axis === "vflip" ? "vflip" : "hflip", i.axis === "vflip" ? "vflip" : "hflip"),
    tests: [
      [{ file: mp4() }, (o) => movie(o).tracks[0].matrix!.join() === [-65536, 0, 0, 0, 65536, 0, 320 * 65536, 0, 0x40000000].join()],
      [{ file: mp4(), axis: "vflip" }, (o) => movie(o).tracks[0].matrix!.join() === [65536, 0, 0, 0, -65536, 0, 0, 240 * 65536, 0x40000000].join()],
    ],
  }),
];

const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol;
/** `n` MPEG-1 Layer III frames, 128 kb/s 44.1 kHz stereo, with opaque payloads. */
function mp3Fixture(n: number) {
  return concatBytes(Array.from({ length: n }, (_, k) => { const f = new Uint8Array(417 + (k % 3 === 2 ? 1 : 0)).fill(k); f.set([0xff, 0xfb, 0x90 | (k % 3 === 2 ? 2 : 0), 0x00]); return f; }));
}
