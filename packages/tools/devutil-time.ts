import type { Tool } from "./kit";
import { ch, long, N, nf, S, T, txt } from "./devutil-lib";

// ---- Time zones through Intl (no tz database of our own) ----
const DTF = new Map<string, Intl.DateTimeFormat>();
const fmt = (tz: string) => {
  let f = DTF.get(tz);
  if (!f) {
    try { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" }); }
    catch { throw new Error(`Unknown time zone: ${tz} (use an IANA name like Europe/Paris)`); }
    DTF.set(tz, f);
  }
  return f;
};
type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number; wd: number };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const wall = (ms: number, tz = "UTC"): Wall => {
  if (tz === "UTC") { const d = new Date(ms); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay() }; }
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: WD.indexOf(p.weekday) };
};
const offsetMin = (ms: number, tz: string) => { const w = wall(ms, tz); return Math.round((Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000) / 60000); };
/** Wall-clock time in a zone → UTC ms; null when that time doesn't exist (spring-forward gap). Earlier instant wins in a fall-back overlap. */
export const fromWall = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0, tz = "UTC"): number | null => {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (tz === "UTC") return guess;
  const cands = [...new Set([offsetMin(guess - 864e5 / 2, tz), offsetMin(guess, tz), offsetMin(guess + 864e5 / 2, tz)])].map((o) => guess - o * 60000).sort((a, b) => a - b);
  return cands.find((t) => { const w = wall(t, tz); return w.y === y && w.mo === mo && w.d === d && w.h === h && w.mi === mi; }) ?? null;
};
const p2 = (n: number) => String(n).padStart(2, "0");
const offStr = (m: number) => (m === 0 ? "Z" : `${m < 0 ? "-" : "+"}${p2(Math.floor(Math.abs(m) / 60))}:${p2(Math.abs(m) % 60)}`);
const ymd = (w: { y: number; mo: number; d: number }) => `${String(w.y).padStart(4, "0")}-${p2(w.mo)}-${p2(w.d)}`;
const hms = (w: Wall, sec = true) => `${p2(w.h)}:${p2(w.mi)}${sec ? ":" + p2(w.s) : ""}`;
/** ISO 8601 with the zone's offset. */
export const isoIn = (ms: number, tz = "UTC", sec = true) => { const w = wall(ms, tz); return `${ymd(w)}T${hms(w, sec)}${offStr(offsetMin(ms, tz))}`; };

/** "now", Unix seconds/ms/µs/ns (by size), ISO with or without offset (wall time in `tz`), "2026-12-06 14:30". */
export const parseWhen = (v: unknown, tz = "UTC", now = Date.now()): number => {
  const s = S(v).trim();
  if (!s || /^now$/i.test(s)) return now;
  if (/^-?\d+(\.\d+)?$/.test(s)) { const n = Number(s), a = Math.abs(n); return a < 1e11 ? n * 1000 : a < 1e14 ? n : a < 1e17 ? n / 1000 : n / 1e6; }
  const m = s.match(/^(\d{4})-?(\d\d)-?(\d\d)(?:[T\s]+(\d\d):?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?\s*(Z|UTC|GMT|[+-]\d\d(?::?\d\d)?)?$/i);
  if (m) {
    const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4] ?? 0, m[5] ?? 0, m[6] ?? 0].map(Number), frac = m[7] ? Number(`0.${m[7]}`) * 1000 : 0;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 60) throw new Error(`Not a valid date: ${s}`);
    if (m[8]) { const z = m[8].toUpperCase(), dg = z.replace(/\D/g, ""), off = /^[ZUG]/.test(z) ? 0 : (z[0] === "-" ? -1 : 1) * (+dg.slice(0, 2) * 60 + +(dg.slice(2) || 0)); return Date.UTC(y, mo - 1, d, h, mi, se) - off * 60000 + frac; }
    const t = fromWall(y, mo, d, h, mi, se, tz); if (t === null) throw new Error(`${s} doesn't exist in ${tz} (clocks skip it)`); return t + frac;
  }
  const t = Date.parse(s); if (Number.isNaN(t)) throw new Error(`Can't read the date "${s}"`); return t;
};
const dateOnly = (v: unknown) => { const s = S(v).trim(), m = s.match(/^(\d{4})-(\d\d)-(\d\d)$/); if (!m) { const t = parseWhen(s); const d = new Date(t); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() }; } return { y: +m[1], mo: +m[2], d: +m[3] }; };
const dayNum = (x: { y: number; mo: number; d: number }) => Date.UTC(x.y, x.mo - 1, x.d) / 864e5;
const fromDay = (n: number) => { const d = new Date(n * 864e5); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() }; };
const isoWeek = (x: { y: number; mo: number; d: number }) => {
  const n = dayNum(x), wd = (fromDay(n).wd + 6) % 7, thu = n - wd + 3, ty = fromDay(thu).y;
  return { year: ty, week: Math.floor((thu - dayNum({ y: ty, mo: 1, d: 1 })) / 7) + 1, weekday: wd + 1 };
};
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y: number, mo: number) => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
const ymdDiff = (a: { y: number; mo: number; d: number }, b: { y: number; mo: number; d: number }) => {
  const neg = dayNum(b) < dayNum(a); if (neg) [a, b] = [b, a];
  let months = (b.y - a.y) * 12 + b.mo - a.mo;
  if (b.d < a.d) months--;
  const anchor = { y: a.y + Math.floor((a.mo - 1 + months) / 12), mo: ((a.mo - 1 + months) % 12) + 1, d: 0 };
  anchor.d = Math.min(a.d, dim(anchor.y, anchor.mo));
  const days = dayNum(b) - dayNum(anchor), sign = neg ? -1 : 1;
  return { years: sign * Math.floor(months / 12), months: sign * (months % 12), days: sign * days };
};

// ---- Durations ----
const UNIT_S: Record<string, number> = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, d: 86400, day: 86400, days: 86400, w: 604800, wk: 604800, week: 604800, weeks: 604800, ms: 0.001 };
/** "1:30:15", "90m", "1h 20m", "2.5 hours", "PT1H30M", "45" (seconds). */
export const parseDur = (v: unknown): number => {
  const s = S(v).trim().toLowerCase(); if (!s) throw new Error("Enter a duration");
  const neg = s.startsWith("-"), t = s.replace(/^[-+]\s*/, "");
  let sec: number;
  const iso = t.match(/^p(?:(\d+(?:\.\d+)?)y)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/);
  if (iso) sec = [365.2425 * 86400, 30.436875 * 86400, 604800, 86400, 3600, 60, 1].reduce((a, k, i) => a + Number(iso[i + 1] ?? 0) * k, 0);
  else if (/^\d+(:\d{1,2}){1,3}(\.\d+)?$/.test(t)) { const p = t.split(":").map(Number); sec = p.reduce((a, x) => a * 60 + x, 0); if (p.length === 4) sec = p[0] * 86400 + p[1] * 3600 + p[2] * 60 + p[3]; }
  else if (/^\d+(\.\d+)?$/.test(t)) sec = Number(t);
  else {
    const parts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/g)];
    if (!parts.length || parts.map((p) => p[0]).join("").replace(/\s/g, "") !== t.replace(/[\s,]|and/g, "")) throw new Error(`Can't read the duration "${S(v)}"`);
    sec = parts.reduce((a, [, n, u]) => { if (!(u in UNIT_S)) throw new Error(`Unknown unit "${u}"`); return a + Number(n) * UNIT_S[u]; }, 0);
  }
  return neg ? -sec : sec;
};
export const clock = (sec: number) => { const neg = sec < 0, s = Math.round(Math.abs(sec)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600); return `${neg ? "-" : ""}${d ? d + "d " : ""}${p2(h)}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`; };
export const words = (sec: number) => { const s = Math.round(Math.abs(sec)); const parts = [[Math.floor(s / 86400), "day"], [Math.floor((s % 86400) / 3600), "hour"], [Math.floor((s % 3600) / 60), "minute"], [s % 60, "second"]].filter(([n]) => n).map(([n, u]) => `${n} ${u}${n === 1 ? "" : "s"}`); return (sec < 0 ? "-" : "") + (parts.join(", ") || "0 seconds"); };
const isoDur = (sec: number) => { const s = Math.round(Math.abs(sec)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${sec < 0 ? "-" : ""}P${d ? d + "D" : ""}${h || m || x || !d ? "T" : ""}${h ? h + "H" : ""}${m ? m + "M" : ""}${x || (!d && !h && !m) ? x + "S" : ""}`; };
const relative = (ms: number, from: number) => {
  const diff = (ms - from) / 1000, a = Math.abs(diff);
  if (a < 45) return "just now";
  const [n, u] = a < 2700 ? [Math.round(a / 60), "minute"] : a < 79200 ? [Math.round(a / 3600), "hour"] : a < 25 * 86400 ? [Math.round(a / 86400), "day"] : a < 320 * 86400 ? [Math.round(a / (30.44 * 86400)), "month"] : [Math.round(a / (365.25 * 86400)), "year"];
  const t = `${n} ${u}${n === 1 ? "" : "s"}`;
  return diff < 0 ? `${t} ago` : `in ${t}`;
};

// ---- Cron ----
const CRON_NAMES = [[], [], [], ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]];
const CRON_RANGE: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const MACRO: Record<string, string> = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };
export const parseCron = (expr: string) => {
  const f = (MACRO[expr.trim().toLowerCase()] ?? expr).trim().split(/\s+/);
  if (f.length !== 5) throw new Error("A cron expression has 5 fields: minute hour day-of-month month day-of-week");
  const sets = f.map((field, i) => {
    const [lo, hi] = CRON_RANGE[i], out = new Set<number>();
    const val = (t: string) => { const k = CRON_NAMES[i].indexOf(t.toUpperCase()); const n = k >= 0 ? k + (i === 3 ? 1 : 0) : Number(t); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`"${t}" is out of range in field ${i + 1} (${lo}-${hi})`); return n; };
    for (const part of field.split(",")) {
      const [rng, stepS] = part.split("/"), step = stepS === undefined ? 1 : Number(stepS);
      if (!Number.isInteger(step) || step < 1) throw new Error(`Bad step in "${part}"`);
      const [a, b] = rng === "*" ? [lo, hi] : rng.includes("-") ? rng.split("-").map(val) : [val(rng), stepS === undefined ? val(rng) : hi];
      if (a > b) throw new Error(`Backwards range "${rng}"`);
      for (let x = a; x <= b; x += step) out.add(i === 4 ? x % 7 : x);
    }
    return out;
  });
  return { sets, domStar: f[2] === "*" || f[2] === "?", dowStar: f[4] === "*" || f[4] === "?", fields: f };
};
const cronNext = (expr: string, from: number, count: number, tz: string) => {
  const c = parseCron(expr), [M, H, D, Mo, W] = c.sets, out: number[] = [];
  const dayOk = (y: number, mo: number, d: number) => { const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); return c.domStar && c.dowStar ? true : c.domStar ? W.has(wd) : c.dowStar ? D.has(d) : D.has(d) || W.has(wd); };
  const w0 = wall(from, tz);
  let t = Date.UTC(w0.y, w0.mo - 1, w0.d, w0.h, w0.mi) + 60000; // naive UTC used as a wall clock
  const stop = t + 6 * 366 * 864e5;
  while (out.length < count && t < stop) {
    const d = new Date(t), y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, dd = d.getUTCDate(), h = d.getUTCHours(), mi = d.getUTCMinutes();
    if (!Mo.has(mo)) { t = Date.UTC(y, mo, 1); continue; }
    if (!dayOk(y, mo, dd)) { t = Date.UTC(y, mo - 1, dd + 1); continue; }
    if (!H.has(h)) { t = Date.UTC(y, mo - 1, dd, h + 1); continue; }
    if (!M.has(mi)) { t += 60000; continue; }
    const real = fromWall(y, mo, dd, h, mi, 0, tz);
    if (real !== null && real > from && !out.includes(real)) out.push(real);
    t += 60000;
  }
  return out;
};
const listText = (s: Set<number>, names?: string[]) => { const a = [...s].sort((x, y) => x - y); return a.map((x) => (names ? names[x] : String(x))).join(", "); };
const describeCron = (expr: string) => {
  const c = parseCron(expr), [mf, hf, df, mof, wf] = c.fields, [M, H, D, Mo, W] = c.sets;
  let time: string;
  if (M.size === 1 && H.size === 1) time = `At ${p2([...H][0])}:${p2([...M][0])}`;
  else if (M.size === 1 && hf === "*") time = `At minute ${[...M][0]} past every hour`;
  else time = `${mf === "*" ? "Every minute" : mf.startsWith("*/") ? `Every ${mf.slice(2)} minutes` : `At minute ${listText(M)}`}${hf === "*" ? "" : hf.startsWith("*/") ? ` past every ${hf.slice(2)} hours` : ` past hour ${listText(H)}`}`;
  const days = [!c.domStar && `on day ${listText(D)} of the month`, !c.dowStar && `${c.domStar ? "on" : "or on"} ${listText(W, WDL)}`].filter(Boolean).join(" ");
  return [time, days, mof !== "*" && `in ${listText(Mo, ["", ...MON])}`].filter(Boolean).join(" ") + (wf === "*" && df === "*" && mof === "*" && expr.trim().startsWith("@") ? ` (${expr.trim()})` : "");
};

const cal = (y: number, mo: number, monday: boolean) => {
  const title = `${MON[mo - 1]} ${y}`, first = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + (monday ? 6 : 0)) % 7, rows: string[] = [];
  let row = "   ".repeat(first);
  for (let d = 1; d <= dim(y, mo); d++) { row += String(d).padStart(2) + " "; if ((first + d) % 7 === 0) (rows.push(row), (row = "")); }
  if (row) rows.push(row);
  return [" ".repeat(Math.floor((20 - title.length) / 2)) + title, monday ? "Mo Tu We Th Fr Sa Su" : "Su Mo Tu We Th Fr Sa", ...rows].map((l) => l.trimEnd()).join("\n");
};
const ZONES = "UTC, America/Los_Angeles, America/New_York, Europe/London, Europe/Berlin, Asia/Kolkata, Asia/Tokyo, Australia/Sydney";
const tzOf = (v: unknown, d = "UTC") => { const z = S(v, d).trim() || d; fmt(z); return z; };
const zoneLine = (ms: number, z: string) => { const w = wall(ms, z); return `${ymd(w)} ${hms(w, false)} ${WD[w.wd]}  ${offStr(offsetMin(ms, z)).replace("Z", "+00:00")}  ${z}`; };
const noRel = (want: object) => (o: unknown) => { const { relative: _r, ...rest } = o as Record<string, unknown>; return typeof _r === "string" && JSON.stringify(rest) === JSON.stringify(want); };

export const tools: Tool[] = [
  T("time.timestamp", "Timestamp Converter", "time", "Unix seconds/ms/µs/ns ↔ ISO 8601, in UTC and a time zone, with weekday and how long ago.", [txt("value", "now", { hint: "1700000000, 2026-12-06T10:00Z, now" }), txt("tz", "UTC", { label: "Time zone" })],
    (i) => {
      const tz = tzOf(i.tz), ms = parseWhen(i.value, tz), w = wall(ms, tz);
      return { unix: Math.floor(ms / 1000), ms: Math.round(ms), iso: new Date(ms).toISOString(), local: isoIn(ms, tz), zone: tz, weekday: WDL[w.wd], relative: relative(ms, Date.now()) };
    },
    [[{ value: "1234567890", tz: "America/New_York" }, noRel({ unix: 1234567890, ms: 1234567890000, iso: "2009-02-13T23:31:30.000Z", local: "2009-02-13T18:31:30-05:00", zone: "America/New_York", weekday: "Friday" })],
      [{ value: "1700000000123", tz: "Asia/Kolkata" }, noRel({ unix: 1700000000, ms: 1700000000123, iso: "2023-11-14T22:13:20.123Z", local: "2023-11-15T03:43:20+05:30", zone: "Asia/Kolkata", weekday: "Wednesday" })],
      [{ value: "2026-07-04 12:00", tz: "Europe/Paris" }, noRel({ unix: 1783159200, ms: 1783159200000, iso: "2026-07-04T10:00:00.000Z", local: "2026-07-04T12:00:00+02:00", zone: "Europe/Paris", weekday: "Saturday" })]]),
  T("util.from-unix-time", "Unix Timestamp to Date", "time", "Epoch seconds to an ISO 8601 UTC date-time.", [txt("epoch", "0")],
    (i) => new Date(parseWhen(S(i.epoch, "0"))).toISOString().replace(/\.000Z$/, "Z"),
    [[{ epoch: "0" }, "1970-01-01T00:00:00Z"], [{ epoch: "2147483647" }, "2038-01-19T03:14:07Z"], [{ epoch: "-86400" }, "1969-12-31T00:00:00Z"]]),
  T("util.to-unix-time", "Date to Unix Timestamp", "time", "A date-time (UTC unless it carries an offset) to epoch seconds.", [txt("datetime", "2000-01-01T00:00:00Z")],
    (i) => Math.floor(parseWhen(S(i.datetime)) / 1000),
    [[{ datetime: "2000-01-01T00:00:00Z" }, 946684800], [{ datetime: "2026-12-06 10:00" }, 1796551200], [{ datetime: "2026-12-06T10:00:00+05:30" }, 1796531400]]),
  T("time.tz-convert", "Time Zone Converter", "time", "Convert a local time from one IANA zone to another (DST-aware).", [txt("time", "2026-12-06 09:00"), txt("src", "America/New_York", { label: "From zone" }), txt("dst", "Asia/Tokyo", { label: "To zone" })],
    (i) => { const src = tzOf(i.src), dst = tzOf(i.dst), ms = parseWhen(i.time, src); return { from: isoIn(ms, src, false) + ` ${src}`, to: isoIn(ms, dst, false) + ` ${dst}`, utc: new Date(ms).toISOString() }; },
    [[{ time: "2026-12-06 09:00", src: "America/New_York", dst: "Asia/Tokyo" }, { from: "2026-12-06T09:00-05:00 America/New_York", to: "2026-12-06T23:00+09:00 Asia/Tokyo", utc: "2026-12-06T14:00:00.000Z" }],
      [{ time: "2026-03-29 12:00", src: "Europe/London", dst: "America/Los_Angeles" }, { from: "2026-03-29T12:00+01:00 Europe/London", to: "2026-03-29T04:00-07:00 America/Los_Angeles", utc: "2026-03-29T11:00:00.000Z" }]]),
  T("world-clock", "World Clock", "time", "The time right now (or at a given moment) in several zones.", [long("zones", ZONES), txt("at", "now", { hint: "now or a date-time in UTC" })],
    (i) => { const ms = parseWhen(i.at); return S(i.zones, ZONES).split(/[,\n]/).map((z) => z.trim()).filter(Boolean).map((z) => zoneLine(ms, tzOf(z))).join("\n"); },
    [[{ zones: "UTC, Asia/Kolkata, America/St_Johns", at: "2026-01-15T12:00:00Z" }, "2026-01-15 12:00 Thu  +00:00  UTC\n2026-01-15 17:30 Thu  +05:30  Asia/Kolkata\n2026-01-15 08:30 Thu  -03:30  America/St_Johns"],
      [{ zones: "Pacific/Kiritimati", at: "2026-01-15T12:00:00Z" }, "2026-01-16 02:00 Fri  +14:00  Pacific/Kiritimati"]]),
  T("time.add-days", "Add / Subtract Days", "time", "A date plus or minus N days (or weeks, months, years).", [txt("date", "2026-12-06"), ch("sign", ["+", "-"]), nf("days", 30), ch("unit", ["days", "weeks", "months", "years", "business days"])],
    (i) => {
      const d = dateOnly(i.date), n = N(i.days, 0) * (S(i.sign, "+") === "-" ? -1 : 1), u = S(i.unit, "days");
      let r: { y: number; mo: number; d: number };
      if (u === "months" || u === "years") { const m = d.mo - 1 + n * (u === "years" ? 12 : 1), y = d.y + Math.floor(m / 12), mo = (((m % 12) + 12) % 12) + 1; r = { y, mo, d: Math.min(d.d, dim(y, mo)) }; }
      else if (u === "business days") { let x = dayNum(d), left = Math.abs(n); while (left) { x += Math.sign(n); if (fromDay(x).wd % 6) left--; } r = fromDay(x); }
      else r = fromDay(dayNum(d) + n * (u === "weeks" ? 7 : 1));
      return `${ymd(r)} (${WDL[fromDay(dayNum(r)).wd]})`;
    },
    [[{ date: "2026-12-06", sign: "+", days: 30 }, "2027-01-05 (Tuesday)"], [{ date: "2024-03-01", sign: "-", days: 1 }, "2024-02-29 (Thursday)"], [{ date: "2026-01-31", sign: "+", days: 1, unit: "months" }, "2026-02-28 (Saturday)"],
      [{ date: "2026-12-04", sign: "+", days: 1, unit: "business days" }, "2026-12-07 (Monday)"]]),
  T("time.date-diff", "Date Difference", "time", "Days, weeks, weekdays and years/months/days between two dates.", [txt("start", "2026-01-01"), txt("end", "2026-12-25")],
    (i) => {
      const a = dateOnly(i.start), b = dateOnly(i.end), days = dayNum(b) - dayNum(a), lo = Math.min(dayNum(a), dayNum(b));
      let biz = 0; for (let x = lo; x < lo + Math.abs(days); x++) if (fromDay(x).wd % 6) biz++;
      const r = ymdDiff(a, b);
      return { days, weeks: +(days / 7).toFixed(2), businessDays: Math.sign(days) * biz, calendar: `${r.years} years, ${r.months} months, ${r.days} days` };
    },
    [[{ start: "2026-01-01", end: "2026-12-25" }, { days: 358, weeks: 51.14, businessDays: 256, calendar: "0 years, 11 months, 24 days" }],
      [{ start: "2000-02-29", end: "2026-02-28" }, { days: 9496, weeks: 1356.57, businessDays: 6784, calendar: "25 years, 11 months, 30 days" }]]),
  T("time.date-info", "Weekday & Week Number", "time", "Weekday, ISO week, day of year, quarter and more for a date.", [txt("date", "2026-12-06")],
    (i) => { const d = dateOnly(i.date), w = isoWeek(d), doy = dayNum(d) - dayNum({ y: d.y, mo: 1, d: 1 }) + 1; return { date: ymd(d), weekday: WDL[fromDay(dayNum(d)).wd], isoWeek: `${w.year}-W${p2(w.week)}-${w.weekday}`, dayOfYear: doy, daysLeftInYear: (leap(d.y) ? 366 : 365) - doy, quarter: Math.ceil(d.mo / 3), daysInMonth: dim(d.y, d.mo), leapYear: leap(d.y) }; },
    [[{ date: "2026-12-06" }, { date: "2026-12-06", weekday: "Sunday", isoWeek: "2026-W49-7", dayOfYear: 340, daysLeftInYear: 25, quarter: 4, daysInMonth: 31, leapYear: false }],
      [{ date: "2027-01-01" }, { date: "2027-01-01", weekday: "Friday", isoWeek: "2026-W53-5", dayOfYear: 1, daysLeftInYear: 364, quarter: 1, daysInMonth: 31, leapYear: false }],
      [{ date: "2024-12-30" }, { date: "2024-12-30", weekday: "Monday", isoWeek: "2025-W01-1", dayOfYear: 365, daysLeftInYear: 1, quarter: 4, daysInMonth: 31, leapYear: true }]]),
  T("util.calendar", "Month Calendar", "time", "A text calendar of a month, like cal.", [nf("month", new Date().getMonth() + 1), nf("year", new Date().getFullYear()), ch("week_starts", ["Sunday", "Monday"])],
    (i) => { const mo = N(i.month, 1), y = N(i.year, 2026); if (mo < 1 || mo > 12) throw new Error("Month must be 1–12"); return cal(y, mo, S(i.week_starts) === "Monday"); },
    [[{ month: 2, year: 2028 }, "   February 2028\nSu Mo Tu We Th Fr Sa\n       1  2  3  4  5\n 6  7  8  9 10 11 12\n13 14 15 16 17 18 19\n20 21 22 23 24 25 26\n27 28 29"],
      [{ month: 12, year: 2026, week_starts: "Monday" }, "   December 2026\nMo Tu We Th Fr Sa Su\n    1  2  3  4  5  6\n 7  8  9 10 11 12 13\n14 15 16 17 18 19 20\n21 22 23 24 25 26 27\n28 29 30 31"]]),
  T("relative-time", "Relative Time", "time", "How long ago or how far ahead a moment is, in words.", [txt("date", "2026-01-01"), txt("from", "now", { label: "Compared with" })],
    (i) => { const ms = parseWhen(i.date), f = parseWhen(i.from); return `${relative(ms, f)} (${words((ms - f) / 1000).replace(/^-/, "")} ${ms < f ? "before" : "after"})`; },
    [[{ date: "2026-12-01T00:00Z", from: "2026-12-06T12:00Z" }, "6 days ago (5 days, 12 hours before)"], [{ date: "2027-03-01", from: "2026-12-06" }, "in 3 months (85 days after)"], [{ date: "2026-12-06T12:00:30Z", from: "2026-12-06T12:00Z" }, "just now (30 seconds after)"]]),
  T("iso-8601-formatter", "ISO 8601 Formatter", "time", "One moment in every common standard format: ISO 8601 (extended, basic, week, ordinal), RFC 3339, RFC 2822, Unix.", [txt("value", "now"), txt("tz", "UTC", { label: "Time zone" })],
    (i) => {
      const tz = tzOf(i.tz), ms = parseWhen(i.value, tz), w = wall(ms, tz), off = offsetMin(ms, tz), o = offStr(off), wk = isoWeek(w), doy = dayNum(w) - dayNum({ y: w.y, mo: 1, d: 1 }) + 1;
      const o2 = off === 0 ? "+0000" : o.replace(":", "");
      return { extended: `${ymd(w)}T${hms(w)}${o}`, basic: `${ymd(w).replace(/-/g, "")}T${hms(w).replace(/:/g, "")}${o.replace(":", "")}`, utc: new Date(ms).toISOString(), date: ymd(w), week: `${wk.year}-W${p2(wk.week)}-${wk.weekday}`, ordinal: `${w.y}-${String(doy).padStart(3, "0")}`,
        rfc3339: `${ymd(w)} ${hms(w)}${o === "Z" ? "+00:00" : o}`, rfc2822: `${WD[w.wd]}, ${p2(w.d)} ${MON[w.mo - 1].slice(0, 3)} ${w.y} ${hms(w)} ${o2}`, unix: Math.floor(ms / 1000) };
    },
    [[{ value: "2026-12-06T09:05:03Z", tz: "Asia/Kolkata" }, { extended: "2026-12-06T14:35:03+05:30", basic: "20261206T143503+0530", utc: "2026-12-06T09:05:03.000Z", date: "2026-12-06", week: "2026-W49-7", ordinal: "2026-340", rfc3339: "2026-12-06 14:35:03+05:30", rfc2822: "Sun, 06 Dec 2026 14:35:03 +0530", unix: 1796547903 }],
      [{ value: "2026-01-01T00:00:00Z", tz: "UTC" }, { extended: "2026-01-01T00:00:00Z", basic: "20260101T000000Z", utc: "2026-01-01T00:00:00.000Z", date: "2026-01-01", week: "2026-W01-4", ordinal: "2026-001", rfc3339: "2026-01-01 00:00:00+00:00", rfc2822: "Thu, 01 Jan 2026 00:00:00 +0000", unix: 1767225600 }]]),
  T("duration-calculator", "Duration Calculator", "time", "How long between two date-times, in every unit and as an ISO 8601 duration.", [txt("start", "2026-12-06 09:15"), txt("end", "2026-12-07 17:45:30"), txt("tz", "UTC", { label: "Time zone" })],
    (i) => { const tz = tzOf(i.tz), sec = (parseWhen(i.end, tz) - parseWhen(i.start, tz)) / 1000; return { duration: clock(sec), words: words(sec), iso: isoDur(sec), seconds: sec, minutes: +(sec / 60).toFixed(2), hours: +(sec / 3600).toFixed(4), days: +(sec / 86400).toFixed(4) }; },
    [[{ start: "2026-12-06 09:15", end: "2026-12-07 17:45:30" }, { duration: "1d 08:30:30", words: "1 day, 8 hours, 30 minutes, 30 seconds", iso: "P1DT8H30M30S", seconds: 117030, minutes: 1950.5, hours: 32.5083, days: 1.3545 }],
      [{ start: "2026-03-08 00:00", end: "2026-03-09 00:00", tz: "America/New_York" }, { duration: "23:00:00", words: "23 hours", iso: "PT23H", seconds: 82800, minutes: 1380, hours: 23, days: 0.9583 }]]),
  T("time-calculator", "Time Calculator", "time", "Add and subtract durations: 1:30 + 45m - 10s, 2h 15m * 3.", [txt("expr", "1:30:00 + 45m - 10s")],
    (i) => {
      const s = S(i.expr).trim(), mul = s.match(/^(.*?)\s*([*/×÷])\s*(\d+(?:\.\d+)?)$/);
      let total = 0;
      const body = mul ? mul[1] : s;
      for (const [, op, term] of `+${body}`.matchAll(/([+-])\s*([^+-]+)/g)) total += (op === "-" ? -1 : 1) * parseDur(term);
      if (mul) total = "*×".includes(mul[2]) ? total * Number(mul[3]) : total / Number(mul[3]);
      return { result: clock(total), words: words(total), seconds: +total.toFixed(3), hours: +(total / 3600).toFixed(4) };
    },
    [[{ expr: "1:30:00 + 45m - 10s" }, { result: "02:14:50", words: "2 hours, 14 minutes, 50 seconds", seconds: 8090, hours: 2.2472 }], [{ expr: "2h 15m * 3" }, { result: "06:45:00", words: "6 hours, 45 minutes", seconds: 24300, hours: 6.75 }], [{ expr: "10m - 1h" }, { result: "-00:50:00", words: "-50 minutes", seconds: -3000, hours: -0.8333 }]]),
  T("countdown-timer", "Countdown", "time", "Time left until a date (or since it, if it's passed).", [txt("target", "2027-01-01 00:00"), txt("tz", "UTC", { label: "Time zone" }), txt("from", "now")],
    (i) => { const tz = tzOf(i.tz), t = parseWhen(i.target, tz), f = parseWhen(i.from, tz), sec = (t - f) / 1000; return { [sec >= 0 ? "remaining" : "since"]: words(sec).replace("-", ""), clock: clock(Math.abs(sec)), days: Math.floor(Math.abs(sec) / 86400), target: isoIn(t, tz) }; },
    [[{ target: "2027-01-01 00:00", from: "2026-12-06T10:30:15Z" }, { remaining: "25 days, 13 hours, 29 minutes, 45 seconds", clock: "25d 13:29:45", days: 25, target: "2027-01-01T00:00:00Z" }],
      [{ target: "2026-12-01", from: "2026-12-06T00:00:00Z" }, { since: "5 days", clock: "5d 00:00:00", days: 5, target: "2026-12-01T00:00:00Z" }]]),
  T("timer", "Countdown Timer", "time", "When a timer of a given length started now (or at a time) will go off.", [txt("duration", "25m", { hint: "25m, 1:30:00, 2h 10m" }), txt("start", "now"), txt("tz", "UTC", { label: "Time zone" })],
    (i) => { const tz = tzOf(i.tz), sec = parseDur(i.duration), st = parseWhen(i.start, tz), end = st + sec * 1000; return { duration: clock(sec), starts: isoIn(st, tz), endsAt: isoIn(end, tz), endsAtTime: hms(wall(end, tz)) }; },
    [[{ duration: "1:30:00", start: "2026-12-06 23:15", tz: "Europe/Berlin" }, { duration: "01:30:00", starts: "2026-12-06T23:15:00+01:00", endsAt: "2026-12-07T00:45:00+01:00", endsAtTime: "00:45:00" }],
      [{ duration: "PT45S", start: "2026-12-06T10:00:00Z" }, { duration: "00:00:45", starts: "2026-12-06T10:00:00Z", endsAt: "2026-12-06T10:00:45Z", endsAtTime: "10:00:45" }]]),
  T("stopwatch", "Stopwatch Splits", "time", "Lap times (one per line) → cumulative splits, average, fastest and slowest lap.", [long("laps", "1:02.5\n58.9\n1:01.2")],
    (i) => {
      const laps = S(i.laps).split(/[\n,]/).map((x) => x.trim()).filter(Boolean).map(parseDur); if (!laps.length) throw new Error("Enter lap times, one per line");
      const f = (s: number) => { const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r.toFixed(2).padStart(5, "0")}`; };
      let acc = 0;
      return { laps: laps.map((l, k) => `Lap ${k + 1}: ${f(l)}  split ${f((acc += l))}`), total: f(acc), average: f(acc / laps.length), fastest: `Lap ${laps.indexOf(Math.min(...laps)) + 1} (${f(Math.min(...laps))})`, slowest: `Lap ${laps.indexOf(Math.max(...laps)) + 1} (${f(Math.max(...laps))})` };
    },
    [[{ laps: "1:02.5\n58.9\n1:01.2" }, { laps: ["Lap 1: 1:02.50  split 1:02.50", "Lap 2: 0:58.90  split 2:01.40", "Lap 3: 1:01.20  split 3:02.60"], total: "3:02.60", average: "1:00.87", fastest: "Lap 2 (0:58.90)", slowest: "Lap 1 (1:02.50)" }]]),
  T("pomodoro-timer", "Pomodoro Planner", "time", "A Pomodoro schedule: focus blocks, short breaks and a long break every few rounds.", [txt("start", "09:00", { hint: "HH:MM" }), nf("rounds", 4), nf("focus", 25, { label: "Focus (min)" }), nf("short_break", 5, { label: "Short break (min)" }), nf("long_break", 15, { label: "Long break (min)" }), nf("every", 4, { label: "Long break every N rounds" })],
    (i) => {
      const m = S(i.start, "09:00").match(/^(\d{1,2}):(\d\d)$/); if (!m) throw new Error("Start like 09:00");
      let t = +m[1] * 60 + +m[2];
      const hm = (x: number) => `${p2(Math.floor(x / 60) % 24)}:${p2(x % 60)}`, rounds = Math.min(24, Math.max(1, N(i.rounds, 4))), every = Math.max(1, N(i.every, 4)), out: string[] = [];
      for (let r = 1; r <= rounds; r++) {
        out.push(`${hm(t)}–${hm((t += N(i.focus, 25)))}  Focus ${r}`);
        if (r < rounds) { const long = r % every === 0, len = long ? N(i.long_break, 15) : N(i.short_break, 5); out.push(`${hm(t)}–${hm((t += len))}  ${long ? "Long" : "Short"} break`); }
      }
      return out.join("\n") + `\nDone at ${hm(t)} · ${rounds * N(i.focus, 25)} min focused`;
    },
    [[{ start: "09:00", rounds: 3, focus: 25, short_break: 5, long_break: 15, every: 2 }, "09:00–09:25  Focus 1\n09:25–09:30  Short break\n09:30–09:55  Focus 2\n09:55–10:10  Long break\n10:10–10:35  Focus 3\nDone at 10:35 · 75 min focused"]]),
  T("time", "Time", "time", "Date arithmetic: a date or now, plus or minus durations (2026-12-06 + 2w 3d, now - 90m), shown in a zone.", [txt("expr", "now + 1d 2h"), txt("tz", "UTC", { label: "Time zone" })],
    (i) => {
      const tz = tzOf(i.tz), s = S(i.expr, "now").trim(), m = s.match(/^(.+?)(\s+[+-]\s+.*)?$/)!;
      let ms = parseWhen(m[1], tz);
      for (const [, op, term] of (m[2] ?? "").matchAll(/([+-])\s+([^+-]+?)(?=\s+[+-]\s+|$)/g)) {
        const mo = term.trim().match(/^(\d+)\s*(months?|mo|years?|y)$/i);
        if (mo) { const w = wall(ms, tz), k = +mo[1] * (/^y/i.test(mo[2]) ? 12 : 1) * (op === "-" ? -1 : 1), mm = w.mo - 1 + k, y = w.y + Math.floor(mm / 12), mn = ((mm % 12) + 12) % 12 + 1; ms = fromWall(y, mn, Math.min(w.d, dim(y, mn)), w.h, w.mi, w.s, tz) ?? ms; }
        else ms += (op === "-" ? -1 : 1) * parseDur(term) * 1000;
      }
      const w = wall(ms, tz);
      return { result: isoIn(ms, tz), weekday: WDL[w.wd], unix: Math.floor(ms / 1000), utc: new Date(ms).toISOString() };
    },
    [[{ expr: "2026-12-06 10:00 + 2w 3d - 90m" }, { result: "2026-12-23T08:30:00Z", weekday: "Wednesday", unix: 1798014600, utc: "2026-12-23T08:30:00.000Z" }],
      [{ expr: "2026-01-31 + 1 month", tz: "Europe/Paris" }, { result: "2026-02-28T00:00:00+01:00", weekday: "Saturday", unix: 1772233200, utc: "2026-02-27T23:00:00.000Z" }]]),
  T("dev.cron", "Cron Expression: Next Runs", "dev", "Explain a 5-field cron expression (names, ranges, steps, @daily…) and list its next run times in a zone.", [txt("expr", "*/15 9-17 * * MON-FRI"), nf("count", 5), txt("start", "now"), txt("tz", "UTC", { label: "Time zone" })],
    (i) => { const tz = tzOf(i.tz), e = S(i.expr).trim(); return { description: describeCron(e), next: cronNext(e, parseWhen(i.start, tz), Math.min(100, Math.max(1, N(i.count, 5))), tz).map((t) => `${isoIn(t, tz, false)} ${WD[wall(t, tz).wd]}`) }; },
    [[{ expr: "*/15 9-17 * * MON-FRI", count: 5, start: "2026-12-04T17:20:00Z" }, { description: "Every 15 minutes past hour 9, 10, 11, 12, 13, 14, 15, 16, 17 on Monday, Tuesday, Wednesday, Thursday, Friday", next: ["2026-12-04T17:30Z Fri", "2026-12-04T17:45Z Fri", "2026-12-07T09:00Z Mon", "2026-12-07T09:15Z Mon", "2026-12-07T09:30Z Mon"] }],
      [{ expr: "0 0 29 2 *", count: 2, start: "2026-12-06T00:00:00Z" }, { description: "At 00:00 on day 29 of the month in February", next: ["2028-02-29T00:00Z Tue", "2032-02-29T00:00Z Sun"] }],
      [{ expr: "30 2 * * *", count: 3, start: "2026-03-07T00:00:00Z", tz: "America/New_York" }, { description: "At 02:30", next: ["2026-03-07T02:30-05:00 Sat", "2026-03-09T02:30-04:00 Mon", "2026-03-10T02:30-04:00 Tue"] }],
      [{ expr: "@weekly", count: 1, start: "2026-12-06T00:00:00Z" }, { description: "At 00:00 on Sunday", next: ["2026-12-13T00:00Z Sun"] }],
      [{ expr: "0 12 1,15 * 5", count: 3, start: "2026-12-01T13:00:00Z" }, { description: "At 12:00 on day 1, 15 of the month or on Friday", next: ["2026-12-04T12:00Z Fri", "2026-12-11T12:00Z Fri", "2026-12-15T12:00Z Tue"] }]]),
];
