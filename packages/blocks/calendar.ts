// Calendar math for any app with dated items (docs/guide/calendars.md): repeat rules (RFC 5545 RRULE) with skipped and
// moved dates, time zones, .ics in and out (files, CalDAV, invites and replies), Google Calendar's event shape, a two-way
// sync merge, free time, and the time grid's columns. Pure, JSON in → JSON out, so apps call it as functions and the
// TimeGrid block and tests share it. No device, no network.
//
// An event: {id, title, date "YYYY-MM-DD", time "HH:MM" ("" = all day), mins, end? (last day of a multi-day all-day event),
// repeat? ("day"|"week"|"month"|"year", the old field), rule? (RRULE text, wins over repeat), except? [dates skipped],
// moved? {date: {date, time, mins, title}}, tz? (IANA zone its date/time are in; "" = wherever you are), place, notes, link,
// uid?, updated? (ISO), src? ("google"|"caldav"|"device"|"ics"), gid? (the remote's id), organizer?, guests? [{email, name, status}]}.
import type RealICAL from "ical.js";
import { hhmm, pad2, utcDay } from "@utopia/util/date";
import { ICAL } from "./ical";
import { Loading } from "@utopia/util/lazyLib";
import windowsZones from "./windowsZones.json";
import { RRule, Weekday, type Options } from "rrule";

import { UserError, locale, w } from "@utopia/util/say";
import { asText as str, isObj, objRows as list } from "@utopia/util/obj";
import { shortId } from "@utopia/util/id";
type Row = Record<string, unknown>;
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : d);

// ── Dates as day numbers (UTC arithmetic on plain dates: no daylight-saving surprises) ──
const DAY = 864e5;
const dn = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : NaN; };
const ds = (n: number) => { const d = new Date(n * DAY); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const wd = (n: number) => new Date(n * DAY).getUTCDay(); // 0 = Sunday
const ymd = (n: number) => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()] as const; };
const dOf = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY;
const hm = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t); return m ? +m[1] * 60 + +m[2] : 0; };

// ── Time zones (Intl) ──
/** This device's zone, e.g. "Europe/Berlin". */
let here = { zone: "", at: 0 };
/** This device's zone, looked up at most once a minute (the lookup is slow, and a trip can change it). */
export const hereZone = () => {
  if (Date.now() - here.at > 60_000) try { here = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", at: Date.now() }; } catch { here = { zone: "UTC", at: Date.now() }; }
  return here.zone;
};
const fmts = new Map<string, Intl.DateTimeFormat>();
/** Outlook and Exchange write Windows zone names (CLDR windowsZones, territory 001); any other name is returned as it is. */
const ianaZone = (name: string) => (Object.hasOwn(windowsZones, name) ? (windowsZones as Record<string, string>)[name] : name);
const known = (tz: string) => { try { return !!new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { return false; } };
/** How far `tz` is ahead of UTC at instant `ms`, in ms. A zone this device doesn't know counts as UTC. */
function offset(name: string, ms: number) {
  const tz = ianaZone(name); // also heals events already saved under an Outlook name
  try {
    let f = fmts.get(tz);
    if (!f) fmts.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })));
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  } catch {
    return 0;
  }
}
/** The instant (ms) of wall time date+time in `tz` ("" = this device's zone). */
export function instant(date: string, time: string, tz = ""): number {
  if (!tz) return new Date(`${date}T${time || "00:00"}`).getTime();
  const [y, m, d] = ymd(dn(date)), wall = Date.UTC(y, m - 1, d, 0, hm(time));
  let t = wall - offset(tz, wall);
  t = wall - offset(tz, t); // once more across a change of offset
  return t;
}
/** Wall date and time of an instant in `tz` ("" = this device). */
export function wall(ms: number, tz = ""): { date: string; time: string } {
  const d = new Date(tz ? ms + offset(tz, ms) : ms - new Date(ms).getTimezoneOffset() * 6e4);
  return { date: utcDay(d), time: d.toISOString().slice(11, 16) };
}

// ── Repeat rules ──
export type Rule = { freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY"; interval: number; count?: number; until?: string; byday?: { n: number; d: number }[]; bymonthday?: number[]; bymonth?: number[]; bysetpos?: number[] };
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const OLD: Record<string, Rule["freq"]> = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" };
/** An RRULE ("FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10", with or without "RRULE:") as a Rule, or null. UNTIL keeps its date. Parsed by rrule. */
export function parseRule(text: unknown): Rule | null {
  const s = str(text).trim().replace(/^RRULE:/i, "").toUpperCase()
    .replace(/UNTIL=(\d{9,11})(?=;|$)/, (_, sec) => `UNTIL=${utcDay(sec * 1000).replace(/-/g, "")}`); // the Mac app wrote seconds
  if (!s || ((n) => new Set(n).size !== n.length)(s.split(";").map((p) => p.split("=")[0]))) return null; // a part given twice (two FREQ=) is invalid, not "the last one wins"
  let o: Partial<Options>;
  try { o = RRule.parseString(s); } catch { return null; }
  const freq = RRule.FREQUENCIES[o.freq ?? -1] as Rule["freq"] | undefined, many = <T,>(v: T | T[] | null | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  if (!freq || !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return null;
  const r: Rule = { freq, interval: Math.max(1, o.interval ?? 1) };
  if (o.count) r.count = o.count;
  if (o.until) r.until = utcDay(o.until);
  const days = many(o.byweekday as (Weekday | number)[] | null).map((w) => (typeof w === "number" ? { n: 0, d: (w + 1) % 7 } : { n: w.n ?? 0, d: (w.weekday + 1) % 7 }));
  if (days.length) r.byday = days;
  for (const k of ["bymonthday", "bymonth", "bysetpos"] as const) { const v = many(o[k]).filter((n) => n !== 0); if (v.length) r[k] = v; }
  return r;
}
/** A Rule as RRULE text (no "RRULE:"); UNTIL as a date, as the app keeps it. */
export function ruleText(r: Rule): string {
  return [`FREQ=${r.freq}`, r.interval > 1 && `INTERVAL=${r.interval}`, r.byday?.length && `BYDAY=${r.byday.map((b) => `${b.n || ""}${WD[b.d]}`).join(",")}`,
    r.bymonthday?.length && `BYMONTHDAY=${r.bymonthday.join(",")}`, r.bymonth?.length && `BYMONTH=${r.bymonth.join(",")}`, r.bysetpos?.length && `BYSETPOS=${r.bysetpos.join(",")}`,
    r.count && `COUNT=${r.count}`, r.until && `UNTIL=${r.until.replace(/-/g, "")}`].filter(Boolean).join(";");
}
/** The event's rule: its `rule`, else its old `repeat` word, else null. */
const ruleOf = (e: Row): Rule | null => parseRule(e.rule && untilDay(str(e.rule), e as When)) ?? (OLD[str(e.repeat)] ? { freq: OLD[str(e.repeat)], interval: 1 } : null);

/** The first day of a rule's k-th period from `start` (a week from Monday, a month, a year). */
function first(r: Rule, start: number, k: number): number {
  const [y, m] = ymd(start), n = k * r.interval;
  return { DAILY: start + n, WEEKLY: start - ((wd(start) + 6) % 7) + 7 * n, MONTHLY: dOf(y, m + n, 1), YEARLY: dOf(y + n, 1, 1) }[r.freq];
}
/** The dates (in the event's own zone) a rule makes from `start`, up to `last` (inclusive), at most `cap`; expanded by rrule. COUNT counts from `start`, skipped dates included, as RFC 5545 says. */
export function ruleDates(r: Rule, start: string, last: string, cap = 1000, from = ""): string[] {
  const s = dn(start), end = Math.min(dn(last), r.until ? dn(r.until) : Infinity), out: string[] = [];
  if (Number.isNaN(s) || Number.isNaN(end)) return out;
  // what a rule leaves out comes from its first date (RFC 5545); said outright, the expansion can start near `from` instead
  // (a few longest-possible periods short of it) when there's no COUNT to keep
  const [, m, d] = ymd(s), own = !r.byday?.length && !r.bymonthday?.length, len = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.freq] * r.interval;
  const k0 = from && !r.count ? Math.max(0, Math.floor((dn(from) - s) / len) - 2) : 0, begin = k0 ? first(r, s, k0) : s;
  const rule = new RRule({
    freq: RRule[r.freq], interval: r.interval, count: r.count ?? null, wkst: RRule.MO, dtstart: new Date(begin * DAY), until: Number.isFinite(end) ? new Date(end * DAY) : null,
    byweekday: r.byday?.length ? r.byday.map((b) => new Weekday((b.d + 6) % 7, b.n || undefined)) : own && r.freq === "WEEKLY" ? [(wd(s) + 6) % 7] : null,
    bymonthday: r.bymonthday?.length ? r.bymonthday : own && r.freq !== "DAILY" && r.freq !== "WEEKLY" ? [d] : null,
    bymonth: r.bymonth?.length ? r.bymonth : own && r.freq === "YEARLY" ? [m] : null, bysetpos: r.bysetpos?.length ? r.bysetpos : null,
  });
  // rrule looks for a day that never comes (30 February) up to the year 9999, seconds long: well past `end` its next step leaves the calendar. It reads `interval` two or three times a step
  let reads = 8 * ((end - begin) / len + 10);
  Object.defineProperty(rule.options, "interval", { get: () => (reads-- > 0 ? r.interval : 4e6) });
  rule.all((at) => { const n = Math.round(at.getTime() / DAY); if (n > end) return false; if (n >= s) out.push(ds(n)); return out.length < cap; });
  return out;
}

// ── Occurrences: what a calendar shows ──
/** The days of a rule near the window [f, t], and those far from it whose showing was moved into it. */
function daysNear(r: Rule, date: string, moved: Row, f: number, t: number, span: number): string[] {
  const near = ruleDates(r, date, ds(t + 8), 1000, ds(f - span - 8)), into = (m: unknown) => isObj(m) && dn(str(m.date)) >= f - span - 1 && dn(str(m.date)) <= t + 1;
  return [...near, ...Object.keys(moved).filter((k) => into(moved[k]) && !near.includes(k) && ruleDates(r, date, k, 1000, k).includes(k))];
}
/** What a moved showing has of its own, beside its time. */
const own = (m: Row, of: Row = {}, keys = ["title", "place", "notes"]) => Object.fromEntries(keys.filter((k) => m[k] && m[k] !== of[k]).map((k) => [k, m[k]]));
export type Occurrence = Row & { key: string; occ: string; date: string; time: string; mins: number; allDay: boolean; repeats: boolean };
/**
 * Every showing of `events` whose day (on this device) falls in [from, to]: repeats unrolled, skipped dates left out, moved
 * ones moved, a multi-day all-day event once per day, an event in another zone at its time here. Sorted by date and time.
 * Each keeps the event's fields, plus `key` (id@date), `occ` (the date it was due, for moving one), `allDay` and `repeats`.
 */
export function occurrences(events: unknown, from: string, to: string, tzHere = ""): Occurrence[] {
  const out: Occurrence[] = [], f = dn(from), t = dn(to);
  if (Number.isNaN(f) || Number.isNaN(t)) return out;
  for (const e of list(events)) {
    const date = str(e.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const r = ruleOf(e), skip = new Set((Array.isArray(e.except) ? e.except : []).map((x) => str(x).slice(0, 10))), moved = isObj(e.moved) ? e.moved : {};
    const span = Math.max(0, e.end ? dn(str(e.end)) - dn(date) : 0) || 0;
    for (const occ of r ? daysNear(r, date, moved, f, t, span) : [date]) {
      if (skip.has(occ)) continue;
      const m = isObj(moved[occ]) ? (moved[occ] as Row) : {};
      const d0 = str(m.date || occ), time = str(m.time ?? e.time), mins = num(m.mins ?? e.mins, 60), tz = str(e.tz);
      const here = time && tz && tz !== (tzHere || hereZone()) ? wall(instant(d0, time, tz), tzHere) : { date: d0, time };
      for (let i = 0; i <= (time ? 0 : span); i++) {
        const day = i ? ds(dn(here.date) + i) : here.date;
        if (dn(day) < f || dn(day) > t) continue;
        out.push({ ...e, ...own(m), key: `${str(e.id)}@${occ}${i ? `+${i}` : ""}`, occ, date: day, time: here.time, mins, allDay: !time, repeats: !!r, ...(span && !time ? { part: `${i + 1}/${span + 1}` } : {}) });
      }
    }
  }
  return out.sort((a, b) => (a.date + (a.time || " ")).localeCompare(b.date + (b.time || " ")));
}
/** When the event next starts after `after` (ms; default now), as an instant (ms), or null. For reminders. */
export function nextStart(e: Row, after = Date.now()): number | null {
  const day = wall(after).date, occ = occurrences([e], ds(dn(day) - 1), ds(dn(day) + 800));
  for (const o of occ) { const at = instant(o.date, o.time || "09:00"); if (at > after) return at; }
  return null;
}
/** A plain repeat as a reminder's word; "" on a day some months or years lack: a rule leaves those out, a reminder takes their last day. */
const plainRepeat = (freq: Rule["freq"], date: string) => ((freq === "MONTHLY" && +date.slice(8) > 28) || (freq === "YEARLY" && date.slice(5) === "02-29") ? "" : ({ DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" } as const)[freq]);
/** A reminder's own repeat (notify) when the rule is one it can carry: "day"/"week"/"month"/"year" or weekdays; else "". */
export function notifyRepeat(e: Row): string | string[] {
  const r = ruleOf(e);
  if (!r || r.interval !== 1 || r.count || r.until || r.bymonthday || r.bymonth || r.bysetpos || (e.except as unknown[])?.length || (isObj(e.moved) && Object.keys(e.moved).length) || (e.tz && e.tz !== hereZone())) return "";
  if (r.byday?.length) return r.freq === "WEEKLY" && r.byday.every((b) => !b.n) ? r.byday.map((b) => WD[b.d].toLowerCase().replace(/^(..)$/, (x) => ({ su: "sun", mo: "mon", tu: "tue", we: "wed", th: "thu", fr: "fri", sa: "sat" })[x]!)) : "";
  return plainRepeat(r.freq, str(e.date));
}
/** Plain words for a rule: "Every 2 weeks on Mon, Wed, 10 times". */
export function describeRule(e: Row): string {
  const r = ruleOf(e);
  if (!r) return "";
  const unit = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[r.freq], names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], nth = (n: number) => (n === -1 ? "last" : n > 0 ? ["", "1st", "2nd", "3rd", "4th", "5th"][n] ?? `${n}th` : `${-n}th last`);
  return [r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`, r.byday?.length && `on ${r.byday.map((b) => (b.n ? `the ${nth(b.n)} ` : "") + names[b.d]).join(", ")}`,
    r.bymonthday?.length && `on day ${r.bymonthday.join(", ")}`, r.count && `${r.count} times`, r.until && `until ${r.until}`].filter(Boolean).join(", ");
}
/** A rule from a form: freq (day|week|month|year or DAILY…), every (n), days (["mon",…] or ["MO",…]), nth (monthly: 1–4 or -1, with the start's weekday), until, count. */
export function makeRule(a: Row, start = ""): string {
  const f = OLD[str(a.freq).toLowerCase()] ?? (["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(str(a.freq).toUpperCase()) ? str(a.freq).toUpperCase() : "");
  if (!f) return "";
  const r: Rule = { freq: f as Rule["freq"], interval: Math.max(1, num(a.every, 1)) };
  const days = (Array.isArray(a.days) ? a.days : []).map((d) => WD.indexOf(str(d).slice(0, 2).toUpperCase())).filter((d) => d >= 0);
  if (days.length && f === "WEEKLY") r.byday = days.map((d) => ({ n: 0, d }));
  if (num(a.nth) && f === "MONTHLY" && start) r.byday = [{ n: num(a.nth), d: wd(dn(start)) }];
  if (/^\d{4}-\d{2}-\d{2}/.test(str(a.until))) r.until = str(a.until).slice(0, 10);
  else if (num(a.count) > 0) r.count = num(a.count);
  return ruleText(r);
}
/** The change that moves one showing (`occ`) to date/time/mins: the event itself when it doesn't repeat (or `all`), else one entry in its `moved`. */
export function moveOne(e: Row, occ: string, to: Row, all = false): Row {
  const upd = { updated: new Date().toISOString() }, tz = str(e.tz);
  // the grid speaks this device's time; an event kept in another zone takes its own wall time back
  const back = tz && str(to.time) ? wall(instant(str(to.date), str(to.time)), tz) : { date: str(to.date), time: str(to.time ?? e.time) };
  const mins = num(to.mins, num(e.mins, 60));
  if (!ruleOf(e) || all) {
    const shift = dn(back.date) - dn(occ); // moving a repeat as a whole shifts its start by the same days
    return { date: ruleOf(e) ? ds(dn(str(e.date)) + shift) : back.date, time: back.time, mins, ...(e.end ? { end: ds(dn(str(e.end)) + shift) } : {}), ...upd };
  }
  return { moved: { ...(isObj(e.moved) ? e.moved : {}), [occ]: { date: back.date, time: back.time, mins } }, ...upd };
}
/** The change that drops one showing of a repeating event (or the event's end for "this and later": `after`). */
export function skipOne(e: Row, occ: string, after = false): Row {
  const upd = { updated: new Date().toISOString() };
  if (after) { const r = ruleOf(e); return r ? { rule: ruleText({ ...r, count: undefined, until: ds(dn(occ) - 1) }), ...upd } : upd; }
  return { except: [...new Set([...(Array.isArray(e.except) ? e.except.map(str) : []), occ])], ...upd };
}

// ── Free time ──
/** Free stretches of at least `mins` on `date` between `from` and `to` ("HH:MM"), around the timed showings in `items`. */
export function freeSlots(items: unknown, date: string, mins = 30, from = "09:00", to = "17:00"): { time: string; until: string; mins: number }[] {
  const busy = occurrences(items, date, date).filter((o) => !o.allDay).map((o) => [hm(o.time), hm(o.time) + o.mins] as const).sort((a, b) => a[0] - b[0]);
  const out: { time: string; until: string; mins: number }[] = [];
  let at = hm(from);
  const end = hm(to);
  for (const [s, e] of [...busy, [end, end] as const]) {
    const stop = Math.min(s, end);
    if (stop - at >= mins) out.push({ time: hhmm(at), until: hhmm(stop), mins: stop - at });
    at = Math.max(at, e);
    if (at >= end) break;
  }
  return out;
}

// ── The time grid's layout ──
export type Placed = { item: Row; date: string; start: number; end: number; col: number; cols: number };
/** Timed showings of one day as blocks (minutes from midnight) side by side where they overlap: each gets a column and the column count of its overlapping group. */
export function layoutDay(items: Row[], timeKey = "time", minsKey = "mins"): Placed[] {
  const blocks = items.filter((r) => str(r[timeKey])).map((r) => { const s = hm(str(r[timeKey])); return { item: r, date: str(r.date), start: s, end: Math.min(24 * 60, s + Math.max(15, num(r[minsKey], 60))), col: 0, cols: 1 }; })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let group: Placed[] = [], ends: number[] = [], until = -1;
  const close = () => group.forEach((g) => (g.cols = ends.length));
  for (const b of blocks) {
    if (b.start >= until) { close(); group = []; ends = []; }
    let c = ends.findIndex((e) => e <= b.start);
    if (c < 0) c = ends.push(0) - 1;
    ends[c] = b.end;
    b.col = c;
    group.push(b);
    until = Math.max(until, b.end);
  }
  close();
  return blocks;
}

// ── .ics (RFC 5545), parsed and written by ical.js ──
type When = { date: string; time: string; tz: string };
/** A DATE or DATE-TIME as {date, time, tz}: UTC ("Z") turned into this device's wall time and zone, unless `utc` keeps it. */
function when(t: unknown, tzid: unknown, tzHere: string, utc = false): When {
  if (!(t instanceof ICAL.Time)) return { date: "", time: "", tz: "" };
  const date = `${t.year}-${pad2(t.month)}-${pad2(t.day)}`;
  if (t.isDate) return { date, time: "", tz: "" };
  if (t.zone?.tzid === "UTC" && utc) return { date, time: `${pad2(t.hour)}:${pad2(t.minute)}`, tz: "UTC" };
  if (t.zone?.tzid === "UTC") return { ...wall(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute), tzHere), tz: tzHere };
  const tz = ianaZone(str(tzid));
  // a zone only this file knows (its VTIMEZONE): take the instant and keep it in this device's zone
  if (tz && !known(tz) && t.zone && t.zone.tzid !== "floating") return { ...wall(t.toUnixTime() * 1000, tzHere), tz: tzHere };
  return { date, time: `${pad2(t.hour)}:${pad2(t.minute)}`, tz };
}
const whenOf = (p: RealICAL.Property | null, tzHere: string, utc = false) => when(p?.getFirstValue(), p?.getParameter("tzid"), tzHere, utc);
/** A rule whose UNTIL is an instant, with the date it falls on in the event's own zone: that is the last one. */
const untilDay = (rule: string, { time, tz }: When) => !time ? rule : rule.replace(/UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\dZ/, (_, y, mo, dd, h, mi) => `UNTIL=${wall(Date.UTC(+y, +mo - 1, +dd, +h, +mi), tz).date.replace(/-/g, "")}`);
/** A repeat written in UTC whose day differs here (now or half a year on, across a clock change) stays in UTC: BYDAY and BYMONTHDAY name UTC days. */
const staysUtc = (v: RealICAL.Component, tzHere: string) => {
  const t = v.getFirstPropertyValue("dtstart");
  // error-ok: reads a repeat rule; no error text comes of it
  if (!/BY(DAY|MONTH)/.test(str(v.getFirstPropertyValue("rrule"))) || !(t instanceof ICAL.Time) || t.isDate || t.zone?.tzid !== "UTC") return false;
  const ms = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute);
  return [ms, ms + 182 * DAY].some((x) => wall(x, tzHere).date !== utcDay(x));
};
const mailto = (v: unknown) => str(v).replace(/^mailto:/i, "");
const PART: Record<string, string> = { ACCEPTED: "yes", DECLINED: "no", TENTATIVE: "maybe", "NEEDS-ACTION": "" };
const PART_BACK: Record<string, string> = { yes: "ACCEPTED", no: "DECLINED", maybe: "TENTATIVE", "": "NEEDS-ACTION" };

/** True, or why not. Every event's values are read too: some are only checked when used. */
const parses = (s: string) => {
  try {
    const j = ICAL.parse(s);
    for (const c of ((Array.isArray(j[0]) ? j : [j]) as unknown[]).filter((c) => Array.isArray(c) && typeof c[0] === "string")) {
      const cal = new ICAL.Component(c as never);
      for (const v of cal.name === "vevent" ? [cal] : cal.getAllSubcomponents("vevent")) for (const p of v.getAllProperties()) {
        p.getValues().forEach(String);
        // a day or month past the end would quietly roll over into another date
        if (p.type === "date" || p.type === "date-time") for (const d of p.toJSON().slice(3).flat() as string[]) if (new Date(`${d.slice(0, 10)}T00:00:00Z`).toJSON()?.slice(0, 10) !== d.slice(0, 10)) throw new UserError("there is no date {date}", { date: d.slice(0, 10) });
      }
    }
    return true;
  } catch (e) { return (e as Error).message; }
};
/** The text without the entries that can't be read, and those entries by name with the parser's reason: one bad date must not lose the rest. */
function readable(text: string) {
  void ICAL.parse; // not loaded yet: this throws, so no entry is called unreadable
  const skipped: { title: string; why: string }[] = [];
  if (parses(text) === true) return { text, skipped };
  const kept = text.replace(/^BEGIN:VEVENT\r?\n[\s\S]*?^END:VEVENT[^\r\n]*(\r?\n|$)/gim, (block) => {
    const why = parses(`BEGIN:VCALENDAR\r\n${block}END:VCALENDAR`);
    if (why === true) return block;
    skipped.push({ title: /^SUMMARY[^:\r\n]*:(.*)$/im.exec(block)?.[1].trim() ?? "", why });
    return "";
  });
  return { text: kept, skipped };
}
/** The titles `writeIcs` left out of a file for having no date. */
export const icsLeftOut = (text: string) => [...text.matchAll(/^X-UTOPIA-LEFT-OUT:(.*?)\r?$/gm)].map((m) => m[1]);
/** The entries `readIcs` leaves out. */
export const icsSkipped = (text: unknown) => readable(str(text)).skipped;

const plus = (days: unknown, day: string) => [...new Set([...((days as string[]) ?? []), day])];
const calledOff = (x: Row) => !!x.cancelled || x.method === "CANCEL";
/** A clock time in the zone of the event it belongs to. */
const inZone = ({ date, time, tz }: When, of: Row) => (time && tz && of.time && tz !== of.tz ? wall(instant(date, time, tz), str(of.tz)) : { date, time });
const due = new WeakMap<Row, When>(); // a changed showing's RECURRENCE-ID in full; `rid` is its day
/** A series with one showing moved or called off, in the series' own zone. */
function fold(m: Row, x: Row): Row {
  const rid = inZone(due.get(x) ?? { date: str(x.rid), time: "", tz: "" }, m).date;
  if (calledOff(x)) return { ...m, except: plus(m.except, rid) };
  return { ...m, moved: { ...(isObj(m.moved) ? m.moved : {}), [rid]: { ...inZone(x as When, m), mins: x.mins, ...own(x, m) } } };
}
/** The events in .ics text. A moved or cancelled single showing (RECURRENCE-ID) folds into its series; `method` (REQUEST, REPLY, CANCEL) rides on each. `lone`: also a cancelled showing whose series is not in the text. */
export function readIcs(text: unknown, tzHere = hereZone(), lone = false): Row[] {
  let cals: RealICAL.Component[];
  try { const j = ICAL.parse(readable(str(text)).text); cals = ((Array.isArray(j[0]) ? j : [j]) as unknown[]).filter((c) => Array.isArray(c) && typeof c[0] === "string").map((c) => new ICAL.Component(c as never)); } catch (e) { if (e instanceof Loading) throw e; return []; } // not loaded is not "no events": a sync would remove them all
  const out: Row[] = [], extra: Row[] = [];
  for (const cal of cals) {
    const method = str(cal.getFirstPropertyValue("method")).toUpperCase();
    const all = cal.name === "vevent" ? [cal] : cal.getAllSubcomponents("vevent"); // a bare VEVENT too
    const utcSeries = new Set(all.filter((v) => staysUtc(v, tzHere)).map((v) => str(v.getFirstPropertyValue("uid"))));
    for (const v of all) {
      const get = (n: string) => str(v.getFirstPropertyValue(n)), ev: Row = { title: get("summary"), place: get("location"), notes: get("description"), time: "", mins: 60, tz: "" };
      if (get("uid")) ev.uid = get("uid");
      if (get("url")) ev.link = get("url");
      if (get("status").toUpperCase() === "CANCELLED") ev.cancelled = true;
      if (get("rrule")) ev.rule = get("rrule");
      if (v.hasProperty("sequence")) ev.seq = num(get("sequence"));
      const stamp = v.getFirstPropertyValue("last-modified") ?? v.getFirstPropertyValue("dtstamp");
      if (stamp instanceof ICAL.Time) ev.updated = stamp.toJSDate().toISOString();
      const utc = utcSeries.has(get("uid"));
      Object.assign(ev, whenOf(v.getFirstProperty("dtstart"), tzHere, utc));
      const end = whenOf(v.getFirstProperty("dtend"), tzHere, utc), s = str(ev.date), d = v.getFirstPropertyValue("duration");
      if (end.date && !end.time && s && dn(end.date) - dn(s) > 1) ev.end = ds(dn(end.date) - 1); // DTEND of an all-day event is the day after
      else if (s && !ev.time && d instanceof ICAL.Duration && d.toSeconds() > 86400) ev.end = ds(dn(s) + Math.ceil(d.toSeconds() / 86400) - 1);
      else if (end.time && ev.time) ev.mins = Math.max(0, Math.round((instant(end.date, end.time, end.tz) - instant(s, str(ev.time), str(ev.tz))) / 6e4));
      else if (d instanceof ICAL.Duration) ev.mins = Math.round(d.toSeconds() / 60);
      if (ev.rule) ev.rule = untilDay(str(ev.rule), ev as When);
      for (const p of v.getAllProperties("exdate")) for (const x of p.getValues()) { const w = inZone(when(x, p.getParameter("tzid"), tzHere, utc), ev); if (w.date) ev.except = [...((ev.except as string[]) ?? []), w.date]; }
      const org = v.getFirstProperty("organizer");
      if (org) { ev.organizer = mailto(org.getFirstValue()); if (org.getParameter("cn")) ev.organizerName = str(org.getParameter("cn")); }
      for (const g of v.getAllProperties("attendee")) ev.guests = [...((ev.guests as Row[]) ?? []), { email: mailto(g.getFirstValue()), name: str(g.getParameter("cn")), status: PART[str(g.getParameter("partstat")).toUpperCase()] ?? "" }];
      const leads = v.getAllSubcomponents("valarm").map((a) => a.getFirstPropertyValue("trigger")).filter((t): t is RealICAL.Duration => t instanceof ICAL.Duration).map((t) => -t.toSeconds()).filter((x) => x >= 0);
      if (leads.length) ev.lead = String(leads[0]);
      if (leads.length > 1) ev.lead2 = String(leads[1]);
      if (method) ev.method = method;
      const rid = whenOf(v.getFirstProperty("recurrence-id"), tzHere, utc);
      if (rid.date) { ev.rid = rid.date; due.set(ev, rid); extra.push(ev); } else out.push(ev);
    }
  }
  for (const x of extra) { // a single showing moved or cancelled: into its series
    const m = out.find((e) => e.uid === x.uid && !e.rid); // the series, never another lone showing
    if (m) Object.assign(m, fold(m, x));
    else if (lone || !x.cancelled) out.push(x);
  }
  return out;
}

/** A DATE, a DATE-TIME in `tz` (none: floating), or with tz "UTC" an instant. */
const at = (date: string, time: string, tz: string): [RealICAL.Time, string] => {
  const [y, m, d] = ymd(dn(date));
  if (!time) return [ICAL.Time.fromData({ year: y, month: m, day: d, isDate: true }), ""];
  if (tz === "UTC") return [ICAL.Time.fromJSDate(new Date(instant(date, time, "UTC")), true), ""];
  return [ICAL.Time.fromData({ year: y, month: m, day: d, hour: Math.floor(hm(time) / 60), minute: hm(time) % 60 }), tz];
};
/** EXDATE text for Google's recurrence list. */
const exdates = (dates: string[], time: string, tz: string) => { const p = new ICAL.Property("exdate"); p.setValues(dates.map((d) => at(d, time, tz)[0])); if (time && tz) p.setParameter("tzid", tz); return p.toICALString(); };
const endOf = (date: string, time: string, mins: number, end = "") => {
  if (!time) return { date: ds((end ? dn(end) : dn(date)) + 1), time: "" };
  const t = hm(time) + mins;
  return { date: ds(dn(date) + Math.floor(t / 1440)), time: hhmm(t % 1440) };
};
/** The last day of a showing on `date`: an event of several days keeps its length when moved. */
const lastDay = (e: Row, date: string) => (e.end ? ds(dn(str(e.end)) + (dn(date) - dn(str(e.date)) || 0)) : "");
/** Events as .ics text. `method` "REQUEST" makes an invite (needs `organizer`), "REPLY" an answer (`me`, `status` yes|no|maybe), "CANCEL" a call-off. */
export function writeIcs(events: unknown, o: { method?: string; organizer?: string; me?: string; status?: string } = {}): string {
  const cal = new ICAL.Component("vcalendar"), now = ICAL.Time.fromJSDate(new Date(), true), method = str(o.method).toUpperCase();
  cal.addPropertyWithValue("version", "2.0");
  cal.addPropertyWithValue("prodid", "-//Utopia//Calendar//EN");
  cal.addPropertyWithValue("calscale", "GREGORIAN");
  if (method) cal.addPropertyWithValue("method", method);
  const undated = (d: unknown) => Number.isNaN(dn(str(d)));
  const one = (e: Row, rid?: string, over: Row = {}) => {
    if (undated(over.date ?? e.date)) return void (rid || cal.addPropertyWithValue("x-utopia-left-out", str(over.title ?? e.title))); // a row with no date has no place in a calendar: named, not written
    const date = str(over.date ?? e.date), time = str(over.time ?? e.time), tz = str(e.tz), end = endOf(date, time, num(over.mins ?? e.mins, 60), lastDay(e, date));
    const v = new ICAL.Component("vevent"), add = (n: string, val: unknown, params: Record<string, string> = {}) => { const p = v.addPropertyWithValue(n, val as never); for (const [k, x] of Object.entries(params)) if (x) p.setParameter(k, x); return p; };
    const time_ = (n: string, d: string, t: string) => { const [val, zone] = at(d, t, tz); add(n, val, { tzid: zone }); };
    add("uid", str(e.uid) || `${str(e.id)}@utopia`);
    add("dtstamp", now);
    if (e.updated) add("last-modified", ICAL.Time.fromJSDate(new Date(Date.parse(str(e.updated)) || Date.now()), true));
    if (method && e.seq != null) add("sequence", num(e.seq));
    if (rid) time_("recurrence-id", rid, str(e.time));
    time_("dtstart", date, time);
    time_("dtend", end.date, end.time);
    add("summary", str(over.title ?? e.title));
    const r = !rid && ruleOf(e);
    if (r) add("rrule", ICAL.Recur.fromString(sentRule(r, time, tz)));
    if (!rid) for (const x of Array.isArray(e.except) ? e.except.filter((d) => !undated(d)) : []) time_("exdate", str(x), time);
    if (e.place) add("location", str(e.place));
    if (e.notes) add("description", str(e.notes));
    if (e.link) add("url", str(e.link));
    if (method === "CANCEL") add("status", "CANCELLED");
    const org = str(o.organizer || e.organizer);
    if (org) add("organizer", `mailto:${org}`);
    if (method === "REPLY") add("attendee", `mailto:${str(o.me)}`, { partstat: PART_BACK[str(o.status)] ?? "NEEDS-ACTION" });
    else for (const g of list(e.guests)) add("attendee", `mailto:${str(g.email)}`, { cn: str(g.name), role: "REQ-PARTICIPANT", partstat: PART_BACK[str(g.status)] ?? "NEEDS-ACTION", rsvp: "TRUE" });
    if (method !== "REPLY") for (const lead of [e.lead, e.lead2]) if (lead != null && lead !== "" && lead !== "none") {
      const a = new ICAL.Component("valarm");
      a.addPropertyWithValue("action", "DISPLAY");
      a.addPropertyWithValue("description", str(e.title));
      a.addPropertyWithValue("trigger", ICAL.Duration.fromSeconds(-Math.round(num(lead) / 60) * 60));
      v.addSubcomponent(a);
    }
    cal.addSubcomponent(v);
  };
  for (const e of list(events)) {
    one(e);
    if (isObj(e.moved) && method !== "REPLY") for (const [rid, m] of Object.entries(e.moved)) if (isObj(m)) one({ ...e, ...own(m) }, rid, m);
  }
  return `${cal.toString()}\r\n`;
}

// ── Google Calendar's event shape (calendar/v3) ──
type G = Row & { start?: Row; end?: Row; originalStartTime?: Row };
const gWhen = (w: Row | undefined, tzHere: string) => {
  if (!w) return { date: "", time: "", tz: "" };
  if (w.date) return { date: str(w.date), time: "", tz: "" };
  const ms = Date.parse(str(w.dateTime)), tz = str(w.timeZone) || tzHere;
  return Number.isNaN(ms) ? { date: "", time: "", tz: "" } : { ...wall(ms, tz), tz };
};
/** Google's events (a list as `events.list` gives it, singleEvents=false) as events: moved or cancelled showings fold into their series. */
export function fromGoogle(items: unknown, tzHere = hereZone()): Row[] {
  const all = list(items) as G[], out: Row[] = [], by = new Map<string, Row>();
  for (const g of all.filter((x) => !x.recurringEventId)) {
    const s = gWhen(g.start, tzHere), e = gWhen(g.end, tzHere);
    const rec = (Array.isArray(g.recurrence) ? g.recurrence : []).map(str), rule = rec.find((r) => r.startsWith("RRULE:"));
    const except = rec.filter((r) => r.startsWith("EXDATE")).flatMap((r) => { const p = ICAL.Property.fromString(r); return p.getValues().map((x) => inZone(when(x, p.getParameter("tzid"), tzHere), s).date); });
    const leads = (isObj(g.reminders) && Array.isArray(g.reminders.overrides) ? g.reminders.overrides : []).map((r) => String(num((r as Row).minutes) * 60));
    const ev: Row = {
      id: `g-${str(g.id)}`, gid: str(g.id), uid: str(g.iCalUID) || str(g.id), src: "google", title: str(g.summary), place: str(g.location), notes: str(g.description),
      link: str(g.hangoutLink), date: s.date, time: s.time, tz: s.time ? s.tz : "", updated: str(g.updated),
      mins: s.time && e.date ? Math.max(0, Math.round((Date.parse(str(g.end?.dateTime)) - Date.parse(str(g.start?.dateTime))) / 6e4)) : 60,
      ...(s.time ? {} : dn(e.date) - dn(s.date) > 1 ? { end: ds(dn(e.date) - 1) } : {}),
      ...(rule ? { rule: untilDay(rule.slice(6), s) } : {}), ...(except.length ? { except } : {}), ...(leads[0] ? { lead: leads[0] } : {}), ...(leads[1] ? { lead2: leads[1] } : {}),
      ...(g.status === "cancelled" ? { cancelled: true } : {}),
      ...(isObj(g.organizer) && g.organizer.email ? { organizer: str(g.organizer.email) } : {}),
      ...(Array.isArray(g.attendees) ? { guests: g.attendees.filter(isObj).map((a) => ({ email: str(a.email), name: str(a.displayName), status: PART[str(a.responseStatus).toUpperCase().replace("NEEDSACTION", "NEEDS-ACTION")] ?? "", ...(a.self ? { me: true } : {}) })) } : {}),
    };
    by.set(str(g.id), ev);
    out.push(ev);
  }
  for (const g of all.filter((x) => x.recurringEventId)) {
    const m = by.get(str(g.recurringEventId)), occ = gWhen(g.originalStartTime, tzHere).date;
    if (!m || !occ) continue;
    if (g.status === "cancelled") m.except = plus(m.except, occ);
    else { const s = gWhen(g.start, tzHere); m.gmoved = plus(m.gmoved, occ); m.moved = { ...(isObj(m.moved) ? m.moved : {}), [occ]: { date: s.date, time: s.time, mins: Math.max(0, Math.round((Date.parse(str(g.end?.dateTime)) - Date.parse(str(g.start?.dateTime))) / 6e4)) || num(m.mins, 60), ...(str(g.summary) !== m.title ? { title: str(g.summary) } : {}) } }; }
  }
  return out;
}
/** A rule as other calendars want it (RFC 5545): with a time, UNTIL is an instant in UTC (the clock time itself for one in no zone); without, a date. */
const sentRule = (r: Rule, time: string, tz: string) => (time && r.until ? ruleText({ ...r, until: tz ? new Date(instant(r.until, time, tz)).toISOString().replace(/:|\.\d+/g, "") : `${r.until}T${time.replace(":", "")}00` }) : ruleText(r));
/** An event in Google's shape, for `events.import` (keyed by iCalUID, so sending it twice updates rather than duplicates). Moved single showings stay here. */
export function toGoogle(e: Row, tzHere = hereZone()): Row {
  const date = str(e.date), time = str(e.time), tz = str(e.tz) || tzHere, end = endOf(date, time, num(e.mins, 60), str(e.end)), r = ruleOf(e);
  const when = (d: string, t: string) => (t ? { dateTime: `${d}T${t}:00`, timeZone: tz } : { date: d });
  const leads = [e.lead, e.lead2].filter((l) => l != null && l !== "" && l !== "none").map((l) => ({ method: "popup", minutes: Math.round(num(l) / 60) }));
  return {
    iCalUID: str(e.uid) || `${str(e.id)}@utopia`, summary: str(e.title), location: str(e.place), description: str(e.notes),
    start: when(date, time), end: when(end.date, end.time),
    ...(r ? { recurrence: [`RRULE:${sentRule(r, time, tz)}`, ...(Array.isArray(e.except) && e.except.length ? [exdates(e.except.map(str), time, tz)] : [])] } : {}),
    ...(list(e.guests).length ? { attendees: list(e.guests).map((g) => ({ email: str(g.email), ...(g.name ? { displayName: str(g.name) } : {}), responseStatus: ({ yes: "accepted", maybe: "tentative", no: "declined" } as Row)[str(g.status)] ?? "needsAction" })) } : {}),
    reminders: { useDefault: false, overrides: leads },
  };
}
/** Phone-calendar events (the `events` native) as events. */
export const fromDevice = (items: unknown, tzHere = hereZone()): Row[] =>
  // a phone lists a repeating event once per showing, earliest first: the series is the first of them
  list(items).filter((x, i, all) => !x.rule || !x.id || all.findIndex((y) => y.id === x.id) === i).map((x) => {
    const s = wall(Date.parse(str(x.start)), tzHere), mins = Math.max(0, Math.round((Date.parse(str(x.end)) - Date.parse(str(x.start))) / 6e4));
    // all-day: iOS ends on the last day's last second here, Android at the UTC midnight after it
    const utc = x.allDay && [x.start, x.end].every((t) => str(t).endsWith("T00:00:00.000Z"));
    const from = utc ? str(x.start).slice(0, 10) : s.date, last = x.allDay ? (utc ? utcDay(Date.parse(str(x.end)) - 1) : wall(Date.parse(str(x.end)) - 6e4, tzHere).date) : "";
    return { ...(last > from ? { end: last } : {}), id: `d-${str(x.id) || str(x.start)}`, uid: `device-${str(x.id) || str(x.start)}`, src: "device", title: str(x.title), place: str(x.place), notes: str(x.notes), date: from, time: x.allDay ? "" : s.time, mins: x.allDay ? 60 : mins || 60, tz: "", updated: str(x.updated), ...(x.rule ? { rule: str(x.rule) } : {}) };
  });

// ── Two-way sync ──
const uidOf = (e: Row) => str(e.uid) || `${str(e.id)}@utopia`;
const SAME = ["title", "date", "time", "mins", "end", "tz", "rule", "except", "moved", "place", "notes"];
const KEEP = ["id", "kind", "task", "done", "lead", "lead2"]; // what stays yours when a newer copy comes in (the remote doesn't know them)
/** What the newer copy `r` lacks because its source was never told: Google and a phone don't hear of a link or a showing moved here, so none there is not one taken away. Not a move Google made itself (`gmoved`, ADR 0196), nor any once the series is another. */
function onlyHere(e: Row, r: Row, src: string): Row {
  if (src !== "google" && src !== "device") return {};
  const series = (x: Row) => { const u = ruleOf(x); return u && `${src === "device" ? "" : str(x.date)} ${str(x.time)} ${ruleText(u)}`; }, theirs = Array.isArray(e.gmoved) ? e.gmoved : [];
  const moved = Object.entries(isObj(e.moved) && series(r) && series(e) === series(r) ? e.moved : {}).filter(([k]) => !theirs.includes(k));
  return { ...(e.link && !r.link ? { link: e.link } : {}), ...(moved.length ? { moved: { ...Object.fromEntries(moved), ...(isObj(r.moved) ? r.moved : {}) } } : {}) };
}
/**
 * One sync round with one source (`src`: "google", "caldav", "device", "ics"). `local` is your list, `remote` what the source has
 * now (as events), `since` when the last round ended (ISO; "" the first time), `window` the first date the source listed (older
 * ones weren't asked for). Newer wins by `updated`; an event changed here since the last round is kept and sent.
 * Returns the merged list, `push` (yours to send: new here, or changed since), and `gone` (remote copies of events deleted here
 * are the app's own list of deletions, not this function's). `stats` counts what happened. `readOnly` (your phone calendar, a
 * subscribed feed, a file): nothing goes back, and your own events stay yours.
 */
export function mergeSync(local: unknown, remote: unknown, src: string, since = "", window = "", readOnly = false): { events: Row[]; push: Row[]; stats: { added: number; updated: number; removed: number; sent: number } } {
  const mine = list(local), theirs = list(remote), at = Date.parse(since) || 0;
  // one uid can come more than once: showings of a series are told apart by RECURRENCE-ID, anything else by when it is
  const ids = theirs.map(uidOf), twice = new Set(ids.filter((u, i) => ids.indexOf(u) !== i));
  const keyOf = (e: Row) => (e.rid ? `${uidOf(e)}|${str(e.rid)}` : twice.has(uidOf(e)) ? `${uidOf(e)}|${str(e.date)} ${str(e.time)}` : uidOf(e));
  const byKey = new Map(theirs.map((r) => [keyOf(r), r]));
  const changed = (e: Row) => (Date.parse(str(e.updated)) || 0) > at;
  const stats = { added: 0, updated: 0, removed: 0, sent: 0 }, push: Row[] = [], out: Row[] = [], seen = new Set<string>();
  // the phone hands over its earliest 500: a full list says nothing about the days from its last one on
  const until = src === "device" && theirs.length >= 500 ? str(theirs[theirs.length - 1].date) : "";
  // was it in what the source listed? A series only if it still has a showing there
  const listed = (e: Row) => (ruleOf(e) ? !window || occurrences([e], window, until || ds(dn(window) + 800)).some((o) => !until || o.date < until) : (!window || str(e.date) >= window) && (!until || str(e.date) < until));
  for (const e of mine) {
    const u = uidOf(e), r = byKey.get(keyOf(e));
    seen.add(keyOf(e));
    if (!r) {
      const ours = str(e.src) === src;
      if (ours && at && !changed(e) && listed(e)) { stats.removed++; continue; } // came from there, gone from there, untouched here
      if (readOnly) { out.push(e); continue; }
      out.push({ ...e, uid: u, src: str(e.src) || src }); // sent: it lives there too from now on
      if (!ours || changed(e) || !at) push.push({ ...e, uid: u });
      continue;
    }
    if (r.cancelled) { if (changed(e) && at && !readOnly) { out.push({ ...e, uid: u }); push.push({ ...e, uid: u }); } else stats.removed++; continue; }
    const theirsNewer = (Date.parse(str(r.updated)) || 0) > (Date.parse(str(e.updated)) || 0);
    if (theirsNewer && !(changed(e) && at && (Date.parse(str(e.updated)) || 0) > (Date.parse(str(r.updated)) || 0))) {
      const kept = Object.fromEntries(KEEP.filter((k) => e[k] !== undefined && (k === "id" || r[k] === undefined)).map((k) => [k, e[k]]));
      const now: Row = { ...r, ...kept, ...onlyHere(e, r, src), uid: u, src: str(e.src) || src };
      out.push(now);
      if (!SAME.every((k) => JSON.stringify(e[k] ?? "") === JSON.stringify(now[k] ?? ""))) stats.updated++; // our own write coming back is no change
    } else {
      out.push({ ...e, uid: u, ...own(r, {}, ["gid", "gmoved"]) });
      if ((changed(e) || !at) && !readOnly) push.push({ ...e, uid: u });
    }
  }
  for (const r of theirs) if (!seen.has(keyOf(r)) && !r.cancelled && !out.some((e) => e.uid === uidOf(r) && e.date === r.date && e.time === r.time)) { out.push({ ...r, uid: uidOf(r), src }); stats.added++; } // the same showing listed twice comes in once
  stats.sent = push.length;
  return { events: out, push, stats };
}

// ── Share links ──
/** A link anyone can open to add the event to their own Google Calendar. */
export function addLink(e: Row): string {
  const date = str(e.date), time = str(e.time), end = endOf(date, time, num(e.mins, 60), str(e.end)), tz = str(e.tz);
  const d = (x: string, t: string) => (t ? `${x.replace(/-/g, "")}T${t.replace(":", "")}00` : x.replace(/-/g, ""));
  const q = new URLSearchParams({ action: "TEMPLATE", text: str(e.title), dates: `${d(date, time)}/${d(end.date, end.time)}`, ...(e.place ? { location: str(e.place) } : {}), ...(e.notes ? { details: str(e.notes) } : {}), ...(tz && time ? { ctz: tz } : {}) });
  const r = ruleOf(e);
  if (r) q.set("recur", `RRULE:${sentRule(r, time, tz || hereZone())}`);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// ── Forms and imports ──
/** A rule as the event form's fields: {repeat: [word], every, days: [mon…], nth: [n], until, count, raw}. `raw` keeps a rule the form can't show (it wins on save). */
export function ruleForm(e: Row): Row {
  const r = ruleOf(e), blank = { repeat: [""], every: 1, days: [], nth: [""], until: "", count: "", raw: "" };
  if (!r) return blank;
  const word = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[r.freq], WDL = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const nth = r.freq === "MONTHLY" && r.byday?.length === 1 && r.byday[0].n && r.byday[0].d === wd(dn(str(e.date))) ? String(r.byday[0].n) : "";
  const form = { repeat: [word], every: r.interval, days: r.freq === "WEEKLY" ? (r.byday ?? []).map((b) => WDL[b.d]) : [], nth: [nth], until: r.until ?? "", count: r.count ? String(r.count) : "", raw: "" };
  const back = makeRule({ freq: word, every: form.every, days: form.days, nth, until: form.until, count: form.count }, str(e.date));
  return back === ruleText(r) ? form : { ...form, raw: ruleText(r) };
}
/** Guests from typed text ("a@example.com, Sam <b@example.com>"), keeping what `old` knew about each (their answer). */
export function guestList(text: unknown, old: unknown = []): Row[] {
  const known = new Map(list(old).map((g) => [str(g.email).toLowerCase(), g]));
  return str(text).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(.*?)\s*<([^>]+)>$/.exec(s), email = (m ? m[2] : s).trim(), name = m ? m[1].replace(/^"|"$/g, "").trim() : "";
    return { email, name, status: "", ...known.get(email.toLowerCase()), ...(name ? { name } : {}) };
  }).filter((g) => /^[^@\s]+@[^@\s]+$/.test(str(g.email)));
}
/** An .ics file into your events: new and newer ones merged (an invite marked `invite`), a REPLY's answers onto your guests, a CANCEL removing its event. */
export function importIcs(local: unknown, text: unknown, tzHere = hereZone()): { events: Row[]; stats: { added: number; updated: number; removed: number; answers: number; skipped: { title: string; why: string }[] } } {
  const got = readIcs(text, tzHere, true), stats = { added: 0, updated: 0, removed: 0, answers: 0, skipped: icsSkipped(text) };
  let events = list(local);
  for (const g of got.filter((x) => x.method === "REPLY")) {
    events = events.map((e) => {
      if (uidOf(e) !== g.uid) return e;
      const said = list(g.guests);
      stats.answers += said.length;
      return { ...e, guests: list(e.guests).map((x) => ({ ...x, ...(said.find((s) => str(s.email).toLowerCase() === str(x.email).toLowerCase()) ? { status: said.find((s) => str(s.email).toLowerCase() === str(x.email).toLowerCase())!.status } : {}) })) };
    });
  }
  const off = got.filter(calledOff), gone = new Set(off.filter((x) => !x.rid).map((x) => str(x.uid))), before = events.length;
  events = events.filter((e) => !gone.has(uidOf(e)) && !(e.rid && off.some((x) => x.uid === e.uid && x.rid === e.rid)));
  stats.removed = before - events.length;
  const put = new Set<Row>(), was = events; // one showing changed or called off, whose series is here
  for (const x of got.filter((x) => x.rid && x.method !== "REPLY" && events.some((e) => uidOf(e) === x.uid && ruleOf(e)))) {
    put.add(x);
    const all = events.filter((e) => !(e.rid === x.rid && e.uid === x.uid)), alone = all.length < events.length; // a showing kept on its own goes in now
    // a change from before the last edit undoes no move or calling-off that was here before this file
    const old = was.find((e) => uidOf(e) === x.uid && ruleOf(e))!, day = calledOff(x) ? "" : Object.keys(fold({ tz: old.tz, time: old.time }, x).moved as Row)[0];
    if (!alone && Date.parse(str(x.updated)) < Date.parse(str(old.updated)) && ((isObj(old.moved) && day in old.moved) || (Array.isArray(old.except) && old.except.includes(day)))) continue;
    events = all.map((e) => {
      if (uidOf(e) !== x.uid || !ruleOf(e)) return e;
      const now = fold(e, x);
      if (JSON.stringify(now) === JSON.stringify(e)) return e; // the same file again
      stats[calledOff(x) ? "removed" : "updated"]++;
      return { ...now, updated: new Date().toISOString() };
    });
  }
  const rest: Row[] = got.filter((x) => x.method !== "REPLY" && !calledOff(x) && !put.has(x)).map((x) => ({ ...x, ...(x.method === "REQUEST" ? { invite: true, rsvp: "" } : {}), updated: x.updated || new Date().toISOString() }));
  const m = mergeSync(events, rest, "ics", "", "", true);
  stats.added = m.stats.added;
  stats.updated += m.stats.updated;
  return { events: m.events, stats };
}
/** A calendar file's events as new rows of an app's own list, under its field names (`title`, `date`). A row the list already
 * has (same title and date) isn't added again; `said` is the line for the person. */
export function addIcs(local: unknown, text: unknown, title: string, date: string, tzHere = hereZone()): { events: Row[]; said: string } {
  const skipped = icsSkipped(text).map((s) => `“${s.title}”`).join(", ");
  const got = readIcs(text, tzHere).filter((e) => !e.cancelled && e.method !== "CANCEL" && e.method !== "REPLY"), have = list(local);
  const key = (t: unknown, d: unknown) => JSON.stringify([str(t), str(d)]), count = new Map<string, number>();
  for (const e of have) count.set(key(e[title], e[date]), (count.get(key(e[title], e[date])) ?? 0) + 1);
  const added = got.filter((e) => { const k = key(e.title, e.date), n = count.get(k) ?? 0; count.set(k, n - 1); return n <= 0; }).map((e) => ({ id: shortId(8), [title]: e.title, [date]: e.date }));
  const said = [added.length ? w("Added {n} from the calendar file", { n: added.length }) : got.length ? w("Nothing new: the calendar file's events are already here") : w("Nothing in that file could be read"),
    skipped && w("Could not be read, left out: {things}.", { things: skipped })].filter(Boolean).join(". ");
  return { events: [...have, ...added], said };
}
/** Showings as Markdown for printing or sharing: a heading per day, a line per event. */
export function agendaText(items: unknown): string {
  const out: string[] = [];
  let day = "";
  for (const o of list(items)) {
    const d = str(o.date);
    if (d !== day) { day = d; out.push("", `**${new Date(`${d}T12:00`).toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" })}**`, ""); }
    out.push(`- ${str(o.time) || "All day"}${o.time ? `–${hhmm(Math.min(1439, hm(str(o.time)) + num(o.mins, 60)))}` : ""} ${str(o.title)}${o.place ? ` · ${str(o.place)}` : ""}`);
  }
  return out.join("\n").trim();
}
