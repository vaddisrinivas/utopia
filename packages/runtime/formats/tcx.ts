// Garmin / Strava .tcx (Training Center XML) → workout rows: one per <Activity> (and per <Course>), with laps, a GeoJSON track and the heart rate of every point.
// Same row shape as GPX and FIT (kind, title, date, distance in km, minutes, track, times) plus type, calories, avgHr, maxHr, laps and samples. The Activity's other attributes stay in `$raw`.
// Size: the file is cut into <Activity> blocks with indexOf and each one parsed alone.
import { XMLParser } from "fast-xml-parser";
import type { ImportRow } from "./formats";

type Node = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const obj = (v: unknown): Node => (v && typeof v === "object" && !Array.isArray(v) ? (v as Node) : {});
const num = (v: unknown) => { const n = Number(obj(v).Value ?? v); return v == null || v === "" || Number.isNaN(n) ? undefined : n; };
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", removeNSPrefix: true, parseTagValue: false, isArray: (n) => ["Lap", "Trackpoint", "Track"].includes(n) });

/** One <Activity> or <Course> block as a row. */
function fromBlock(kind: "Activity" | "Course", a: Node): ImportRow {
  const laps = arr(a.Lap).map(obj), points = laps.flatMap((l) => arr(l.Track).flatMap((t) => arr(obj(t).Trackpoint).map(obj)).concat(arr(l.Trackpoint).map(obj)));
  const seconds = laps.reduce((s, l) => s + (num(l.TotalTimeSeconds) ?? 0), 0), meters = laps.reduce((s, l) => s + (num(l.DistanceMeters) ?? 0), 0);
  const calories = laps.reduce((s, l) => s + (num(l.Calories) ?? 0), 0);
  const placed = points.filter((p) => obj(p.Position).LongitudeDegrees != null);
  const coordinates = placed.map((p) => [Number(obj(p.Position).LongitudeDegrees), Number(obj(p.Position).LatitudeDegrees), ...(p.AltitudeMeters != null ? [Number(p.AltitudeMeters)] : [])]);
  const hrs = points.map((p) => num(p.HeartRateBpm)).filter((h): h is number => h != null);
  const avg = seconds && laps.some((l) => num(l.AverageHeartRateBpm) != null) ? laps.reduce((s, l) => s + (num(l.AverageHeartRateBpm) ?? 0) * (num(l.TotalTimeSeconds) ?? 0), 0) / laps.reduce((s, l) => s + (num(l.AverageHeartRateBpm) != null ? num(l.TotalTimeSeconds) ?? 0 : 0), 0) : hrs.length ? hrs.reduce((s, h) => s + h, 0) / hrs.length : undefined;
  const max = Math.max(0, ...laps.map((l) => num(l.MaximumHeartRateBpm) ?? 0), ...hrs);
  const id = str(a.Id), start = id || str(laps[0]?.["@_StartTime"]) || str(points[0]?.Time);
  const sport = str(a["@_Sport"]).trim(), name = str(a.Name) || sport || kind;
  const row: ImportRow = { externalId: id || `${kind}-${start}`, kind: kind === "Course" ? "course" : "track", title: name, date: start || undefined, type: sport.toLowerCase() || undefined };
  if (seconds) row.minutes = round(seconds / 60, 1);
  if (meters) row.distance = round(meters / 1000);
  if (calories) row.calories = calories;
  if (avg) row.avgHr = Math.round(avg);
  if (max) row.maxHr = max;
  if (laps.length) row.laps = laps.map((l, i) => ({ n: i + 1, start: str(l["@_StartTime"]), seconds: num(l.TotalTimeSeconds), meters: num(l.DistanceMeters), calories: num(l.Calories), avgHr: num(l.AverageHeartRateBpm), maxHr: num(l.MaximumHeartRateBpm), intensity: str(l.Intensity) || undefined, trigger: str(l.TriggerMethod) || undefined }));
  if (coordinates.length) { row.track = { type: "LineString", coordinates }; row.times = placed.map((p) => str(p.Time)); }
  if (points.length) row.samples = points.map((p) => ({ t: str(p.Time), hr: num(p.HeartRateBpm), m: num(p.DistanceMeters), cad: num(p.Cadence) })).map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== "")));
  const { Lap: _l, Id: _i, Name: _n, ...rest } = a;
  row.$raw = rest;
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as ImportRow;
}

/** The activities and courses of a TCX file. */
export function parseTcx(text: string): ImportRow[] {
  const rows: ImportRow[] = [];
  for (const kind of ["Activity", "Course"] as const) {
    const open = new RegExp(`<(?:\\w+:)?${kind}[\\s>]`, "g"), close = new RegExp(`</(?:\\w+:)?${kind}>`, "g");
    for (let m = open.exec(text); m; m = open.exec(text)) {
      close.lastIndex = m.index;
      const end = close.exec(text);
      if (!end) break;
      open.lastIndex = end.index + end[0].length;
      const block = obj(xml.parse(`<root>${text.slice(m.index, end.index + end[0].length)}</root>`));
      rows.push(fromBlock(kind, obj(obj(block.root)[kind])));
    }
  }
  return rows;
}
