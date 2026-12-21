import { UserError } from "@utopia/util/say";
// Subtitles: SRT, WebVTT, ASS/SSA and LRC parsed into timed cues and written back out.
export type Cue = { start: number; end: number; text: string };
export type SubFormat = "srt" | "vtt" | "ass" | "lrc";

/** "01:02:03,456", "02:03.4", "1:02:03.45" to seconds. */
const time = (s: string) => s.trim().replace(",", ".").split(":").reduce((t, p) => t * 60 + parseFloat(p), 0);
const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function stamp(t: number, f: SubFormat) {
  const cs = f === "ass" || f === "lrc", unit = cs ? 100 : 1000, v = Math.max(0, Math.round(t * unit)), frac = v % unit, s = Math.floor(v / unit);
  if (f === "lrc") return `${pad(Math.floor(s / 60))}:${pad(s % 60)}.${pad(frac)}`;
  const hms = `${f === "ass" ? Math.floor(s / 3600) : pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return `${hms}${f === "srt" ? "," : "."}${pad(frac, cs ? 2 : 3)}`;
}

export function subFormat(s: string): SubFormat | null {
  if (/^﻿?\s*WEBVTT/.test(s)) return "vtt";
  if (/^\[Script Info\]|^Dialogue:/im.test(s)) return "ass";
  if (/-->/.test(s)) return "srt";
  if (/^\s*\[\d+:\d+(\.\d+)?\]/m.test(s)) return "lrc";
  return null;
}

const keepBasic = (t: string) => t.replace(/<(?!\/?[ibu]>)[^>]*>/g, "");
function srtVtt(s: string): Cue[] {
  const out: Cue[] = [];
  for (const block of s.replace(/\r/g, "").split(/\n\s*\n/)) {
    const ls = block.split("\n"), k = ls.findIndex((l) => l.includes("-->"));
    if (k < 0) continue;
    const [a, b] = ls[k].split("-->"), text = keepBasic(ls.slice(k + 1).join("\n")).trim();
    if (text) out.push({ start: time(a), end: time(b.trim().split(/\s+/)[0]), text });
  }
  return out;
}
function ass(s: string): Cue[] {
  const out: Cue[] = [];
  let fields = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  for (const l of s.replace(/\r/g, "").split("\n")) {
    const m = /^(Format|Dialogue):\s*(.*)$/i.exec(l);
    if (!m) continue;
    if (m[1].toLowerCase() === "format") { const f = m[2].split(",").map((x) => x.trim().toLowerCase()); if (f.includes("text")) fields = f; continue; }
    const parts = m[2].split(","), v = [...parts.slice(0, fields.length - 1), parts.slice(fields.length - 1).join(",")], get = (k: string) => v[fields.indexOf(k)] ?? "";
    const text = assText(get("text"));
    if (text) out.push({ start: time(get("start")), end: time(get("end")), text });
  }
  return out.sort((x, y) => x.start - y.start);
}
/** ASS override codes to plain text with <i>/<b>/<u>. */
export const assText = (t: string) =>
  t.replace(/\\[Nn]/g, "\n").replace(/\\h/g, " ").replace(/\{([^}]*)\}/g, (_, c: string) => (c.match(/\\([ibu])([01])/g) ?? []).map((x) => (x[2] === "1" ? `<${x[1]}>` : `</${x[1]}>`)).join("")).trim();
function lrc(s: string): Cue[] {
  const cues: { start: number; text: string }[] = [];
  let offset = 0;
  for (const l of s.replace(/\r/g, "").split("\n")) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(l);
    if (off) offset = +off[1] / 1000;
    const stamps = [...l.matchAll(/\[(\d+:\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = l.replace(/\[[^\]]*\]/g, "").replace(/<\d+:\d+(?:\.\d+)?>/g, "").trim();
    for (const m of stamps) cues.push({ start: Math.max(0, time(m[1]) - offset), text });
  }
  cues.sort((x, y) => x.start - y.start);
  return cues.flatMap((c, k) => (c.text ? [{ ...c, end: Math.min(cues[k + 1]?.start ?? c.start + 5, c.start + 10) }] : []));
}

export function parseSubs(s: string): Cue[] {
  const f = subFormat(s);
  if (!f) throw new UserError("Not a subtitle file (SRT, VTT, ASS/SSA or LRC)");
  return f === "ass" ? ass(s) : f === "lrc" ? lrc(s) : srtVtt(s);
}

const plain = (t: string) => t.replace(/<[^>]*>/g, "");
export function writeSubs(cues: Cue[], f: SubFormat): string {
  if (f === "srt") return cues.map((c, k) => `${k + 1}\n${stamp(c.start, f)} --> ${stamp(c.end, f)}\n${c.text}\n`).join("\n");
  if (f === "vtt") return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, f)} --> ${stamp(c.end, f)}\n${c.text.replace(/-->/g, "->")}\n`).join("\n")}`;
  if (f === "lrc") return cues.map((c) => `[${stamp(c.start, f)}]${plain(c.text).replace(/\n/g, " ")}`).join("\n") + "\n";
  const body = cues.map((c) => `Dialogue: 0,${stamp(c.start, f)},${stamp(c.end, f)},Default,,0,0,0,,${c.text.replace(/<(\/?)([ibu])>/g, (_, end, k) => `{\\${k}${end ? 0 : 1}}`).replace(/<[^>]*>/g, "").replace(/\n/g, "\\N")}`);
  return ["[Script Info]", "ScriptType: v4.00+", "PlayResX: 384", "PlayResY: 288", "", "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Default,Arial,16,&Hffffff,&Hffffff,&H0,&H0,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,0", "", "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", ...body].join("\n") + "\n";
}
