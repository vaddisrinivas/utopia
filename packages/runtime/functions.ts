import { trimSlash } from "@utopia/util/url";
import { pad2, utcDay, ymd } from "@utopia/util/date";
import { basicFunctions, evaluate, ExpressionError, ROOT_SCOPE, toBoolean, type A2uiFunction, type EvalContext } from "@utopia/a2ui";
import { flat, impact, isSet, missing, numbers, problems, type Errors, type Model } from "./model";
import { linksTo } from "@utopia/blocks/richtext";
import { ageOfMoney, BANK_PRESETS, categorize, markDupes, monthly, parseStatement, payee, rollover, statementColumns, targets, upsert, worthTrend, type BankMap } from "@utopia/blocks/bank";
import { newId, newUuid } from "@utopia/util/id";
import { b64, unb64, unutf8, utf8 } from "@utopia/util/bytes";
import { localDay } from "@utopia/util/date";
import { setGameFns } from "@utopia/blocks/gameFns";
import * as Cal from "@utopia/blocks/calendar";
import { typeFunctions } from "./typefns";
import { transliterate } from "@utopia/blocks/translit";
import { slug, cap as capitalize } from "@utopia/util/text";
import { sessionFunctions } from "./session/session";
import { interchangeFunctions } from "./interchange";
import { quickAddFunctions } from "@utopia/util/quickadd";
import { treeFunctions } from "./treerows";
import { viewFunctions } from "./views";
import { notionRowFunctions } from "./notionrows";
import { fsrsFunctions } from "@utopia/blocks/fsrs";
import { historyFunctions } from "./itemhistory";
import { barcodeFunctions } from "@utopia/blocks/barcode";
import { indiaFunctions } from "@utopia/blocks/india";
import { isObj as isRow } from "@utopia/util/obj";

/** Utopia functions: data math for apps, on top of the A2UI basic functions. Pure, JSON in → JSON out. */
type Row = Record<string, unknown>;
const list = (v: unknown): Row[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const field = (r: unknown, f: unknown) => (typeof f === "string" && f && r && typeof r === "object" ? (r as Row)[f] : r);
const less = (a: unknown, b: unknown) => (typeof a === "number" ? a < Number(b) : String(a) < String(b));
const bound = (r: Row, o: unknown, below: boolean) =>
  !o || typeof o !== "object" || Object.entries(o as Row).every(([k, v]) => v == null || (r[k] != null && (below ? less(r[k], v) : less(v, r[k]))));
const matches = (r: Row, where: unknown, search: unknown, below?: unknown, above?: unknown, only?: unknown) =>
  bound(r, below, true) && bound(r, above, false) &&
  (!where || typeof where !== "object" || Object.entries(where as Row).every(([k, v]) => v === undefined || v === "" || r[k] === v)) &&
  (!search || JSON.stringify(Array.isArray(only) ? only.map((k) => r[String(k)]) : Object.values(r)).toLowerCase().includes(String(search).toLowerCase()));
const day = (v: unknown) => new Date(typeof v === "string" || typeof v === "number" ? v : Date.now());


// Dates in local time. A bare "YYYY-MM-DD" is local midnight and gives a bare date back; anything else keeps its clock time.
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]; // same words as a reminder's repeat (package.ts; not imported: it imports this file)
const bare = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const when = (v: unknown): Date | null => {
  const d = v == null || v === "" ? new Date() : typeof v === "number" ? new Date(v) : bare(v) ? new Date(`${v}T00:00`) : typeof v === "string" ? new Date(v) : new Date(NaN);
  return Number.isNaN(d.getTime()) ? null : d;
};
const out = (d: Date, asDate: boolean) => (asDate ? ymd(d) : d.toISOString());
const addDaysLocal = (d: Date, k: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()); // calendar days: a daylight-saving day isn't 24h
/** Anchor + k months, the day clamped to the month's end (31 Jan + 1 month = 28 or 29 Feb), clock time kept. */
const addMonths = (d: Date, k: number) => {
  const r = new Date(d.getFullYear(), d.getMonth() + k, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  r.setDate(Math.min(d.getDate(), new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
  return r;
};
// [longest unit in ms, k units after the anchor]
const STEP: Record<string, [number, (d: Date, k: number) => Date]> = {
  day: [864e5, addDaysLocal],
  week: [6048e5, (d, k) => addDaysLocal(d, 7 * k)],
  month: [31 * 864e5, addMonths],
  year: [366 * 864e5, (d, k) => addMonths(d, 12 * k)],
};
/** First date in the series date, date+every, ... that is after `from` (default: `date`, so one step). */
function nextDate(date: unknown, every: unknown, from: unknown): string | null {
  const a = when(date), b = from == null || from === "" ? a : when(from);
  if (!a || !b) return null;
  const asDate = bare(date), t = b.getTime();
  if (Array.isArray(every)) { // weekdays: the first listed one after `from`
    const want = every.map((w) => DAYS.indexOf(String(w).slice(0, 3).toLowerCase()));
    if (!want.length || want.includes(-1)) return null;
    for (let i = 0; i <= 7; i++) {
      const c = new Date(b.getFullYear(), b.getMonth(), b.getDate() + i, a.getHours(), a.getMinutes(), a.getSeconds(), a.getMilliseconds());
      if (want.includes(c.getDay()) && c.getTime() > t) return out(c, asDate);
    }
    return null;
  }
  const m = /^(?:(\d+)\s*)?(day|week|month|year)s?$/.exec(String(every ?? "").trim().toLowerCase());
  const n = m ? Number(m[1] ?? 1) : 0;
  if (!m || n < 1) return null;
  const [ms, step] = STEP[m[2]];
  let k = Math.max(0, Math.floor((t - a.getTime()) / (ms * n)) - 1); // a safe underestimate, then walk; 0 so a later anchor is itself the next date
  while (step(a, k * n).getTime() <= t) k++;
  return out(step(a, k * n), asDate);
}

const f = (returnType: A2uiFunction["returnType"], run: (a: Row, ctx?: Parameters<A2uiFunction["run"]>[1]) => unknown): A2uiFunction => ({ returnType, run: (a, ctx) => run(a, ctx) });

/** The declared model and data a model function reads: the runtime mounts both (`$model` beside the data), and a rule's expression sees the record at /$row. */
const modelCtx = (ctx: EvalContext) => {
  const data = (ctx.data ?? {}) as Row, model = (data.$model ?? {}) as Model;
  return { data, model, test: (rule: unknown, row: Row) => toBoolean(evaluate(rule, { ...ctx, data: { ...data, $row: row } })) };
};
const record = (ctx: EvalContext, of: unknown, value: unknown, submit = true): Errors => {
  const { data, model, test } = modelCtx(ctx), key = String(of), row = (value && typeof value === "object" ? value : {}) as Row;
  return model[key] ? problems(model, data, key, row, { submit, was: list(data[key]).find((r) => r.id === row.id), test }) : {};
};
const modelFunctions: Record<string, A2uiFunction> = {
  /** The model's errors for a record, by field: {"end": ["must be after start"]}. `submit: false` checks only that a draft holds together. */
  recordErrors: { returnType: "any", run: ({ of, value, submit }, ctx) => record(ctx, of, value, submit !== false) },
  /** One field's error as an input check: {"@call":"fieldError","args":{"of":"trips","value":{"@path":"/draft"},"field":"end"}}. */
  fieldError: { returnType: "validationResult", run: ({ of, value, field: f }, ctx) => { const m = record(ctx, of, value)[String(f)]; return m ? { valid: false, code: "MODEL", message: m.join("; ") } : { valid: true }; } },
  /** Whether a record would be accepted as submitted. */
  isValid: { returnType: "boolean", run: ({ of, value }, ctx) => flat(record(ctx, of, value)).length === 0 },
  /** The rows of a list that would not be accepted as submitted: its drafts. */
  drafts: { returnType: "any", run: ({ of }, ctx) => list(modelCtx(ctx).data[String(of)]).filter((r) => flat(record(ctx, of, r)).length) },
  /** What deleting a row would do, for a confirmation: counts of the rows in the way (`blocked`), let go (`detach`), archived and deleted with it (`cascade`), and each as {list, field, count}. */
  deleteImpact: { returnType: "any", run: ({ of, id }, ctx) => {
    const { data, model } = modelCtx(ctx), r = impact(model, data, String(of), String(id)), by = (a: string) => (a === "block" ? r.blocked : r.hits.filter((h) => h.action === a)).map((h) => ({ list: h.list, field: h.field, count: h.ids.length }));
    const out = { blocked: by("block"), detach: by("detach"), archive: by("archive"), cascade: by("cascade") };
    return { ...out, canDelete: !out.blocked.length, total: Object.values(out).flat().reduce((n, x) => n + x.count, 0) };
  } },
};

export const utopiaFunctions: Record<string, A2uiFunction> = {
  ...modelFunctions,
  ...sessionFunctions,
  ...interchangeFunctions,
  ...quickAddFunctions,
  ...treeFunctions,
  ...viewFunctions,
  ...notionRowFunctions,
  ...fsrsFunctions,
  ...historyFunctions,
  ...barcodeFunctions,
  ...indiaFunctions,
  /** The app's own word for `key` in the device's language (utopia.strings), `{name}` filled from the other arguments; English if it has none, the key itself if it has no such word. */
  t: f("string", ({ key, ...vars }, ctx) => {
    const w = (ctx?.data as { $t?: Record<string, string> } | undefined)?.$t?.[String(key)];
    return typeof w === "string" ? w.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : String(key);
  }),
  count: f("number", ({ list: l, where, search, below, above, only }) => list(l).filter((r) => matches(r, where, search, below, above, only)).length),
  // The numbers only: an unset, unknown, n/a or blank value is skipped, not counted as 0 (so avg is over the answered rows, and min is never a missing 0).
  sum: f("number", ({ list: l, field: k }) => numbers(list(l), k).reduce((s, n) => s + n, 0)),
  avg: f("number", ({ list: l, field: k }) => { const n = numbers(list(l), k); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : 0; }),
  min: f("number", ({ list: l, field: k }) => { const n = numbers(list(l), k); return n.length ? Math.min(...n) : 0; }),
  max: f("number", ({ list: l, field: k }) => { const n = numbers(list(l), k); return n.length ? Math.max(...n) : 0; }),
  /** How many rows answered `field`: 0, false and "" count; unset, unknown and n/a don't. */
  answered: f("number", ({ list: l, field: k }) => list(l).filter((r) => isSet(field(r, k))).length),
  /** Whether a value is an answer (0, false and "" are); unset, unknown and n/a are not. */
  isSet: f("boolean", ({ value }) => isSet(value)),
  /** "unset", "unknown" or "n/a" for a value that isn't an answer, else "answered". */
  missing: f("string", ({ value }) => missing(value) ?? "answered"),
  filter: f("any", ({ list: l, where, search, below, above, only }) => list(l).filter((r) => matches(r, where, search, below, above, only))),
  exclude: f("any", ({ list: l, where }) => list(l).filter((r) => !matches(r, where, undefined))), // the rows filter(where) leaves out: an item with no such field stays (archived: true hides only archived ones)
  /** `locale` (a tag like "sv", or "auto" for the person's own) sorts text in that language's order, "item 2" before "item 10" with `numeric`; without it, plain code order as before. */
  sort: f("any", ({ list: l, by, desc, locale, numeric }, ctx) => {
    const c = locale === undefined ? undefined : new Intl.Collator(locale === "auto" ? ctx?.locale : String(locale), { numeric: toBoolean(numeric) }), sign = toBoolean(desc) ? -1 : 1;
    return list(l).map((r) => [field(r, by) as string, r] as const) // the key is read once per row, not on every comparison (a 100,000-row list)
      .sort(([x], [y]) => (c && typeof x === "string" && typeof y === "string" ? c.compare(x, y) : x > y ? 1 : x < y ? -1 : 0) * sign).map(([, r]) => r);
  }),
  take: f("any", ({ list: l, n }) => list(l).slice(0, num(n) || 0)),
  first: f("any", ({ value }) => (Array.isArray(value) ? value[0] ?? null : value ?? null)),
  find: f("any", ({ list: l, id }) => list(l).find((r) => r.id === id) ?? null),
  pluck: f("any", ({ list: l, field: k }) => list(l).map((r) => field(r, k))),
  groupCount: f("any", ({ list: l, field: k }) => {
    const m = new Map<string, number>();
    list(l).forEach((r) => m.set(String(field(r, k) ?? "—"), (m.get(String(field(r, k) ?? "—")) ?? 0) + 1));
    return [...m].map(([label, value]) => ({ label, value }));
  }),
  groupSum: f("any", ({ list: l, by, field: k }) => {
    const m = new Map<string, number>();
    list(l).forEach((r) => m.set(String(field(r, by) ?? "—"), (m.get(String(field(r, by) ?? "—")) ?? 0) + num(field(r, k))));
    return [...m].map(([label, value]) => ({ label, value }));
  }),
  /** Last `days` days (default 14) as chart rows: per-day sum of `field`, or a count when no field. */
  daily: f("any", ({ list: l, date: k, field: v, days: n }) => {
    const N = Math.min(60, num(n) || 14);
    return Array.from({ length: N }, (_, i) => {
      const t = new Date(); t.setDate(t.getDate() - (N - 1 - i)); // calendar days: a daylight-saving day isn't 24h
      const d = localDay(t.getTime());
      const hits = list(l).filter((r) => String(field(r, k) ?? "").slice(0, 10) === d);
      return { label: `${+d.slice(5, 7)}/${+d.slice(8)}`, value: v ? hits.reduce((s, r) => s + num(field(r, v)), 0) : hits.length };
    });
  }),
  length: f("number", ({ value }) => (Array.isArray(value) || typeof value === "string" ? value.length : 0)),
  add: f("number", ({ a, b }) => num(a) + num(b)),
  sub: f("number", ({ a, b }) => num(a) - num(b)),
  mul: f("number", ({ a, b }) => num(a) * num(b)),
  div: f("number", ({ a, b }) => (num(b) ? num(a) / num(b) : 0)),
  round: f("number", ({ value, digits }) => Number(num(value).toFixed(num(digits)))),
  percent: f("number", ({ value, total }) => (num(total) ? Math.round((num(value) / num(total)) * 100) : 0)),
  eq: f("boolean", ({ a, b }) => a === b),
  neq: f("boolean", ({ a, b }) => a !== b),
  gt: f("boolean", ({ a, b }) => num(a) > num(b)),
  lt: f("boolean", ({ a, b }) => num(a) < num(b)),
  isEmpty: f("boolean", ({ value }) => missing(value) !== undefined || value === "" || (Array.isArray(value) && !value.length)),
  if: f("any", ({ condition, then, else: otherwise }) => (toBoolean(condition) ? then : otherwise ?? null)),
  join: f("string", ({ list: l, sep }) => (Array.isArray(l) ? l : []).map((v) => (v && typeof v === "object" ? JSON.stringify(v) : String(v ?? ""))).join(sep == null ? ", " : String(sep))),
  concat: f("string", ({ values }) => list(values).map((v) => (v == null ? "" : String(v))).join("")),
  now: f("string", () => new Date().toISOString()),
  newId: f("string", () => newId()),
  uuid: f("string", () => newUuid()),
  today: f("string", () => localDay(Date.now())),
  addDays: f("string", ({ date, days }) => utcDay(day(date).getTime() + num(days) * 864e5)),
  nextDate: f("string", ({ date, every, from }) => nextDate(date, every, from) ?? ""),
  /** Monday-first week; always a bare date. */
  startOf: f("string", ({ date, unit }) => {
    const d = when(date), u = String(unit ?? "").toLowerCase();
    if (!d || !["week", "month", "year"].includes(u)) return "";
    return ymd(u === "week" ? addDaysLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7)) : new Date(d.getFullYear(), u === "year" ? 0 : d.getMonth(), 1));
  }),
  /** Roman letters typed as they sound → an Indian script: transliterate(text: "namaste", to: "hi") = नमस्ते; to is hi, mr, te, kn or ta (default: Utopia's language). */
  transliterate: f("string", ({ text, to }, ctx) => transliterate(String(text ?? ""), String(to ?? ctx?.locale?.split("-")[0] ?? ""))),
  slug: f("string", ({ text }) => slug(String(text ?? ""))),
  capitalize: f("string", ({ text }) => capitalize(String(text ?? ""))),
  weekday: f("string", ({ date }) => { const d = when(date); return d ? DAYS[d.getDay()] : ""; }),
  /** short / long / time in the device's language; any other format is the A2UI pattern ("MMM d"). */
  formatDate: f("string", (a, ctx) => {
    const o = ({ short: { weekday: "short", month: "short", day: "numeric" }, long: { weekday: "long", year: "numeric", month: "long", day: "numeric" }, time: { hour: "numeric", minute: "2-digit" } } as Record<string, Intl.DateTimeFormatOptions>)[String(a.format)];
    if (!o) return String(basicFunctions.formatDate.run(a, (ctx ?? {}) as never));
    const d = a.value == null || a.value === "" ? null : when(a.value);
    return d ? d.toLocaleString(ctx?.locale, o) : "";
  }),
  daysBetween: f("number", ({ from, to }) => Math.round((day(to).getTime() - day(from).getTime()) / 864e5)),
  /** Time from now as ISO, for timers: Countdown(to: addSeconds(seconds: 300)); Countdown(to: now) counts up like a stopwatch. */
  addSeconds: f("string", ({ date, seconds }) => new Date((date ? day(date).getTime() : Date.now()) + num(seconds) * 1000).toISOString()),
  // games and draws
  random: f("number", ({ min, max }) => Math.floor(num(min) + Math.random() * (num(max ?? 1) - num(min) + 1))),
  shuffle: f("any", ({ list: l }) => list(l).map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)),
  pick: f("any", ({ list: l }) => (list(l).length ? list(l)[Math.floor(Math.random() * list(l).length)] : null)),
  inFolder: f("any", ({ list: l, folder, field: k }) => { const want = trimSlash(String(folder ?? "")), at = typeof k === "string" && k ? k : "folder"; return want ? list(l).filter((r) => { const p = String(r[at] ?? ""); return p === want || p.startsWith(`${want}/`); }) : list(l); }), // a folder and every folder inside it ("Work" has "Work/Projects")
  folders: f("any", ({ list: l, field: k, all }) => { // every folder path and its parents, sorted → [{label: "Work › Projects", value: "Work/Projects"}] for chips
    const at = typeof k === "string" && k ? k : "folder", seen = new Set<string>();
    for (const r of list(l)) String(r[at] ?? "").split("/").map((x) => x.trim()).filter(Boolean).forEach((_, i, parts) => seen.add(parts.slice(0, i + 1).join("/")));
    return [...(all === undefined ? [] : [{ label: String(all), value: "" }]), ...[...seen].sort().map((v) => ({ label: v.split("/").join(" › "), value: v }))];
  }),
  linksTo: f("any", ({ list: l, title, field: k, except }) => linksTo(l, title, typeof k === "string" && k ? k : "body", except)), // backlinks: rows whose text has [[title]]
  // budgets (bank.ts): statements in, duplicates, payee rules, month reports
  statement: f("any", ({ text, map, preset }) => {
    const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
    try { return parseStatement(String(text ?? ""), { ...(map && typeof map === "object" ? (map as BankMap) : {}), preset: String(one(preset) ?? "") }); } catch { return []; }
  }),
  statementColumns: f("any", ({ text, header }) => statementColumns(String(text ?? ""), header !== false).map((c) => ({ label: c, value: c }))),
  bankPresets: f("any", () => BANK_PRESETS.map((p) => ({ label: p.label, value: p.id }))),
  dedupe: f("any", ({ list: l, against, within, date, amount }) => markDupes(list(l) as never[], list(against).flatMap((x) => (Array.isArray(x) ? x : [x])), { within: Number.isFinite(Number(within)) && within !== null && within !== "" ? Number(within) : undefined, date: date as string, amount: amount as string })),
  categorize: f("any", ({ list: l, history, rules, name, cat, cats }) => categorize(list(l) as never[], list(history), list(rules), { name: name as string, cat: cat as string, cats: Array.isArray(cats) ? cats.map(String) : undefined })),
  /** A list as picker options: {label, value} from two fields (value defaults to label); plain values stand for both. */
  options: f("any", ({ list: l, label, value }) => (Array.isArray(l) ? l : []).map((r) => (r && typeof r === "object" ? { label: field(r, label ?? "name"), value: field(r, value ?? label ?? "name") } : { label: r, value: r }))),
  payee: f("string", ({ value }) => payee(value)),
  base64Encode: f("string", ({ value, url }) => b64(utf8(String(value ?? "")), url === true)), base64Decode: f("string", ({ value }) => { try { return unutf8(unb64(String(value ?? ""))); } catch { return ""; } }),
  upsert: f("any", ({ list: l, by, item }) => upsert(list(l), String(by ?? "id"), (item && typeof item === "object" ? item : {}) as Row, newId)),
  monthly: f("any", ({ list: l, series, date, field: k, months, to, net }) => monthly({ list: list(l), series: series && typeof series === "object" ? Object.fromEntries(Object.entries(series as Row).map(([a, b]) => [a, list(b)])) : undefined, date: date as string, field: k as string, months: num(months), to: to as string, net: toBoolean(net) })),
  targets: f("any", ({ list: l, goal, by, saved, from, match, key }) => targets({ list: list(l), goal: goal as string, by: by as string, saved: saved as string, from: Array.isArray(from) ? list(from) : undefined, match: match as string, key: key as string })),
  worthTrend: f("any", ({ worth, income, spent, months }) => worthTrend({ worth: num(worth), income: list(income), spent: list(spent), months: num(months) })),
  rollover: f("any", ({ list: l, spent, key, match, limit, months }) => rollover({ list: list(l), spent: list(spent), key: key as string, match: match as string, limit: limit as string, months: num(months) || undefined })),
  ageOfMoney: f("number", ({ income, spent, last }) => ageOfMoney({ income: list(income), spent: list(spent), last: num(last) || undefined })),
  range: f("any", ({ n, from }) => Array.from({ length: Math.min(1000, num(n)) }, (_, i) => ({ id: String(i), n: i + num(from) }))),
  // calendars (calendar.ts, docs/guide/calendars.md)
  /** dateKey/timeKey: a list whose date and time fields have other names (Day Blocks: day, start). */
  occurrences: f("any", ({ list: l, from, to, dateKey, timeKey }) => {
    const [dk, tk] = [String(dateKey || "date"), String(timeKey || "time")], plain = dk === "date" && tk === "time";
    const o = Cal.occurrences(plain ? l : list(l).map((r) => ({ ...r, date: r[dk], time: r[tk] })), String(from ?? ""), String(to ?? from ?? ""));
    return plain ? o : o.map(({ date, time, ...r }) => ({ ...r, [dk]: date, [tk]: time }));
  }),
  nextStart: f("string", ({ item, after }) => { const t = isRow(item) ? Cal.nextStart(item, after ? day(after).getTime() : Date.now()) : null; return t == null ? "" : new Date(t).toISOString(); }),
  notifyRepeat: f("any", ({ item }) => (isRow(item) ? Cal.notifyRepeat(item) : "")),
  describeRule: f("string", ({ item }) => (isRow(item) ? Cal.describeRule(item) : "")),
  makeRule: f("string", (a) => Cal.makeRule(a, String(a.start ?? ""))),
  moveOne: f("any", ({ item, occ, to, all, dateKey, timeKey }) => {
    if (!isRow(item) || !isRow(to)) return {};
    const [dk, tk] = [String(dateKey || "date"), String(timeKey || "time")];
    const { date, time, ...p } = Cal.moveOne({ ...item, date: item[dk], time: item[tk] }, String(occ ?? item[dk]), to, toBoolean(all));
    return { ...p, ...(date !== undefined ? { [dk]: date } : {}), ...(time !== undefined ? { [tk]: time } : {}) };
  }),
  ruleForm: f("any", ({ item }) => Cal.ruleForm(isRow(item) ? item : {})),
  guestList: f("any", ({ text, list: l }) => Cal.guestList(text, l)),
  importIcs: f("any", ({ list: l, text }) => Cal.importIcs(l, text)),
  skipOne: f("any", ({ item, occ, after }) => (isRow(item) ? Cal.skipOne(item, String(occ ?? ""), toBoolean(after)) : {})),
  freeSlots: f("any", ({ list: l, date, mins, from, to }) => Cal.freeSlots(l, String(date ?? ""), num(mins) || 30, from ? String(from) : undefined, to ? String(to) : undefined)),
  readIcs: f("any", ({ text }) => Cal.readIcs(text)),
  writeIcs: f("string", ({ list: l, method, organizer, me, status }) => Cal.writeIcs(Array.isArray(l) ? l : isRow(l) ? [l] : [], { method: method as string, organizer: organizer as string, me: me as string, status: status as string })),
  fromGoogle: f("any", ({ list: l }) => Cal.fromGoogle(l)),
  toGoogle: f("any", ({ item }) => (isRow(item) ? Cal.toGoogle(item) : {})),
  fromDevice: f("any", ({ list: l }) => Cal.fromDevice(l)),
  mergeSync: f("any", ({ local, remote, src, since, window, readOnly }) => Cal.mergeSync(local, remote, String(src ?? ""), String(since ?? ""), String(window ?? ""), toBoolean(readOnly))),
  addLink: f("string", ({ item }) => (isRow(item) ? Cal.addLink(item) : "")),
  hereZone: f("string", () => Cal.hereZone()),
  /** Rows whose `field` is one of `values` (an empty list keeps all): several calendars shown at once. */
  pickIn: f("any", ({ list: l, field: k, values }) => (Array.isArray(values) && values.length ? list(l).filter((r) => values.includes(field(r, k))) : list(l))),
  agendaText: f("string", ({ list: l }) => Cal.agendaText(l)),
  ...typeFunctions, // money, dates, phones, units, text (typefns.ts)
};

/** The app's own functions (`utopia.functions`): each runs its body with the call's arguments at /$arg/<param>. Built-ins can't be shadowed; one calling another nests at most 8 deep. */
export function appFunctions(defs: unknown, base: Readonly<Record<string, A2uiFunction>>): Record<string, A2uiFunction> {
  const out: Record<string, A2uiFunction> = {};
  let depth = 0;
  for (const [name, d] of Object.entries(isRow(defs) ? defs : {})) {
    if (name in base || !isRow(d) || !("body" in d)) continue;
    const params = Array.isArray(d.params) ? d.params.map(String) : [];
    out[name] = {
      returnType: "any",
      run(args, ctx) {
        if (depth >= 8) throw new ExpressionError(`${name} calls functions nested too deep`);
        depth++;
        try {
          return evaluate(d.body, { ...ctx, scope: ROOT_SCOPE, data: { ...(isRow(ctx.data) ? ctx.data : {}), $arg: Object.fromEntries(params.map((k) => [k, args[k] ?? null])) } });
        } finally {
          depth--;
        }
      },
    };
  }
  return out;
}
setGameFns({ utopiaFunctions, appFunctions }); // the game engine in blocks reads them through its port
