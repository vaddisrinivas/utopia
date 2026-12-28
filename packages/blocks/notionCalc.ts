// Live formulas and rollups for Notion databases (ADR 0073, N3). Notion's own formula text (`prop("Qty") * 2`, `if(...)`, `dateBetween(now(), prop("Due"), "days")`)
// is read as it is, so an imported or exported database keeps its expressions byte for byte; only the computed VALUES are ours to keep fresh. Pure and total:
// a formula this file cannot read (or a rollup whose relation is not here) leaves the value it already had (a Notion import keeps Notion's answer), never an error on screen.
import type { Database, DateValue, FormulaValue, Page, PropertySchema, PropertyValue, RollupValue } from "./notion";
import { localDay, utcDay } from "@utopia/util/date";
import { DAY, step } from "@utopia/util/recur";
import { plain } from "./notionView";

export type Db = { schema: { id?: string; properties: Record<string, PropertySchema> }; rows: Page[] };
/** Finds the database a relation points at (by its id) when a rollup reads it. */
export type Lookup = (databaseId: string) => Db | undefined;
type D = { d: string };
export type V = number | string | boolean | null | D | V[];
type Ctx = { page: Page; schema: Record<string, PropertySchema>; lookup?: Lookup; now: number };

const isD = (v: unknown): v is D => !!v && typeof v === "object" && !Array.isArray(v) && "d" in (v as object);
const ms = (v: V): number => (isD(v) ? Date.parse(v.d) : typeof v === "string" ? Date.parse(v) : typeof v === "number" ? v : NaN);
/** `ms` moved so that its UTC parts are the clock where the person is; a day with no time is that day everywhere. */
const wall = (v: V): number => { const t = ms(v), s = isD(v) ? v.d : v; return typeof s === "string" && s.length <= 10 ? t : t - new Date(t).getTimezoneOffset() * 6e4; };
const iso = (t: number, full: boolean) => (full ? new Date(t).toISOString() : utcDay(t));
const mk = (t: number, full = true): D => ({ d: iso(t, full) });
const num = (v: V): number => (typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : typeof v === "string" && v.trim() !== "" ? Number(v) : isD(v) ? ms(v) : NaN);
const text = (v: V): string => (v === null ? "" : typeof v === "string" ? v : typeof v === "number" ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10)) : typeof v === "boolean" ? String(v) : isD(v) ? v.d : v.map(text).join(", "));
const truthy = (v: V): boolean => (Array.isArray(v) ? v.length > 0 : isD(v) ? true : !!v);
const UNIT: Record<string, number> = { milliseconds: 1, seconds: 1e3, minutes: 6e4, hours: 36e5, days: DAY, weeks: 7 * DAY };
const unit = (u: V) => { const s = text(u).toLowerCase(); return s.endsWith("s") ? s : `${s}s`; };
function months(a: number, b: number): number { const x = new Date(a), y = new Date(b); let m = (x.getUTCFullYear() - y.getUTCFullYear()) * 12 + x.getUTCMonth() - y.getUTCMonth(); if (m > 0 && x.getUTCDate() < y.getUTCDate()) m--; else if (m < 0 && x.getUTCDate() > y.getUTCDate()) m++; return m; }
function shift(t: number, n: number, u: string): number {
  if (u in UNIT) return t + n * UNIT[u];
  return step(t, "month", u === "years" ? n * 12 : u === "quarters" ? n * 3 : n);
}
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function fmtDate(t: number, f: string): string {
  if (Number.isNaN(t)) return "";
  const x = new Date(t), p = (n: number, w = 2) => String(n).padStart(w, "0"), h = x.getUTCHours();
  const map: Record<string, string> = { YYYY: p(x.getUTCFullYear(), 4), YY: p(x.getUTCFullYear() % 100), MMMM: MON[x.getUTCMonth()], MMM: MON[x.getUTCMonth()].slice(0, 3), MM: p(x.getUTCMonth() + 1), M: String(x.getUTCMonth() + 1), DD: p(x.getUTCDate()), D: String(x.getUTCDate()), dddd: DOW[x.getUTCDay()], ddd: DOW[x.getUTCDay()].slice(0, 3), HH: p(h), hh: p(h % 12 || 12), mm: p(x.getUTCMinutes()), A: h < 12 ? "AM" : "PM" };
  return f.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|hh|mm|A/g, (k) => map[k]);
}
const nums = (a: V[]): number[] => a.flatMap((x) => (Array.isArray(x) ? nums(x) : [num(x)])).filter((n) => !Number.isNaN(n));
const rnd = (x: number, k = 0) => { const m = 10 ** k; return Math.round((x + Number.EPSILON * Math.sign(x)) * m) / m; };

// ---------- the language ----------
type Fn = (...a: V[]) => V;
const FN: Record<string, Fn> = {
  round: (x, k) => rnd(num(x), k === undefined ? 0 : num(k)), floor: (x) => Math.floor(num(x)), ceil: (x) => Math.ceil(num(x)), abs: (x) => Math.abs(num(x)), sqrt: (x) => Math.sqrt(num(x)), cbrt: (x) => Math.cbrt(num(x)), sign: (x) => Math.sign(num(x)),
  pow: (a, b) => num(a) ** num(b), mod: (a, b) => num(a) % num(b), exp: (x) => Math.exp(num(x)), ln: (x) => Math.log(num(x)), log10: (x) => Math.log10(num(x)), min: (...a) => { const n = nums(a); return n.length ? Math.min(...n) : null; }, max: (...a) => { const n = nums(a); return n.length ? Math.max(...n) : null; },
  sum: (...a) => nums(a).reduce((s, x) => s + x, 0), mean: (...a) => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null; }, median: (...a) => { const n = nums(a).sort((x, y) => x - y); return n.length ? (n[(n.length - 1) >> 1] + n[n.length >> 1]) / 2 : null; },
  toNumber: (x) => { const n = num(x); return Number.isNaN(n) ? (typeof x === "string" ? Number(/[-+]?[\d.]+(e[-+]?\d+)?/i.exec(x.replace(/,/g, ""))?.[0]) || 0 : 0) : n; }, format: (x) => text(x),
  concat: (...a) => (a.some(Array.isArray) ? a.flatMap((x) => (Array.isArray(x) ? x : [x])) : a.map(text).join("")), join: (l, s) => (Array.isArray(l) ? l : [l]).map(text).join(s === undefined ? "," : text(s)),
  length: (x) => (Array.isArray(x) ? x.length : text(x).length), empty: (x) => x === null || x === "" || (Array.isArray(x) && x.length === 0), contains: (s, t) => (Array.isArray(s) ? s.some((x) => text(x) === text(t)) : text(s).toLowerCase().includes(text(t).toLowerCase())),
  lower: (s) => text(s).toLowerCase(), upper: (s) => text(s).toUpperCase(), trim: (s) => text(s).trim(), replace: (s, a, b) => text(s).replace(text(a), text(b)), replaceAll: (s, a, b) => text(s).split(text(a)).join(text(b)),
  slice: (s, a, b) => (Array.isArray(s) ? s.slice(num(a), b === undefined ? undefined : num(b)) : text(s).slice(num(a), b === undefined ? undefined : num(b))), test: (s, r) => { try { return new RegExp(text(r)).test(text(s)); } catch { return false; } },
  first: (l) => (Array.isArray(l) ? (l[0] ?? null) : l), last: (l) => (Array.isArray(l) ? (l.at(-1) ?? null) : l), at: (l, i) => (Array.isArray(l) ? (l[num(i)] ?? null) : null), reverse: (l) => (Array.isArray(l) ? [...l].reverse() : l),
  unique: (l) => (Array.isArray(l) ? l.filter((x, i) => l.findIndex((y) => text(y) === text(x)) === i) : l), sort: (l) => (Array.isArray(l) ? [...l].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : text(a) < text(b) ? -1 : 1)) : l),
  and: (...a) => a.every(truthy), or: (...a) => a.some(truthy), not: (x) => !truthy(x), start: (d) => d, end: (d) => d,
  year: (d) => new Date(wall(d)).getUTCFullYear(), month: (d) => new Date(wall(d)).getUTCMonth() + 1, date: (d) => new Date(wall(d)).getUTCDate(), day: (d) => new Date(wall(d)).getUTCDay() || 7, hour: (d) => new Date(wall(d)).getUTCHours(), minute: (d) => new Date(wall(d)).getUTCMinutes(),
  timestamp: (d) => ms(d), fromTimestamp: (n) => mk(num(n)), formatDate: (d, f) => fmtDate(wall(d), f === undefined ? "YYYY-MM-DD" : text(f)),
  dateAdd: (d, n, u) => { const full = isD(d) && d.d.length > 10, t = shift(ms(d), num(n), unit(u)); return mk(t, full); }, dateSubtract: (d, n, u) => { const full = isD(d) && d.d.length > 10, t = shift(ms(d), -num(n), unit(u)); return mk(t, full); },
  dateBetween: (a, b, u) => { const x = ms(a), y = ms(b), k = unit(u); const n = k in UNIT ? (x - y) / UNIT[k] : k === "years" ? months(x, y) / 12 : k === "quarters" ? months(x, y) / 3 : months(x, y); return Math.trunc(n) || 0; },
};

type Code = (c: Ctx) => V;
const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_][\w]*)|(==|!=|<=|>=|&&|\|\||[-+*/%^<>()?:,.!]))/giy;
function tokens(src: string): string[] {
  const out: string[] = []; TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null, end = 0;
  while ((m = TOKEN.exec(src))) { out.push(m[1] ?? m[2] ?? m[3] ?? m[4]); end = TOKEN.lastIndex; }
  if (src.slice(end).trim() !== "") throw new Error(`formula has something I can't read near "${src.slice(end).trim().slice(0, 12)}"`);
  return out;
}
const BIN: string[][] = [["||", "or"], ["&&", "and"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"], ["^"]];
const same = (a: V, b: V) => (isD(a) || isD(b) ? ms(a) === ms(b) : Array.isArray(a) || Array.isArray(b) ? text(a) === text(b) : a === b || (typeof a !== typeof b && text(a) === text(b)));
function binary(op: string, a: V, b: V): V {
  switch (op) {
    case "||": case "or": return truthy(a) || truthy(b);
    case "&&": case "and": return truthy(a) && truthy(b);
    case "==": return same(a, b);
    case "!=": return !same(a, b);
    case "<": case "<=": case ">": case ">=": { const x = isD(a) || isD(b) ? ms(a) : typeof a === "string" && typeof b === "string" ? a : num(a), y = isD(a) || isD(b) ? ms(b) : typeof a === "string" && typeof b === "string" ? b : num(b); return op === "<" ? x < y : op === "<=" ? x <= y : op === ">" ? x > y : x >= y; }
    case "+": return typeof a === "string" || typeof b === "string" ? text(a) + text(b) : num(a) + num(b);
    case "-": return isD(a) && isD(b) ? ms(a) - ms(b) : num(a) - num(b);
    case "*": return num(a) * num(b);
    case "/": return num(b) === 0 ? null : num(a) / num(b);
    case "%": return num(a) % num(b);
    default: return num(a) ** num(b);
  }
}
/** A formula as code over a row. Throws a plain Error saying what is wrong (never at run time: a wrong value is `null`). */
export function compile(src: string): Code {
  const t = tokens(src);
  let i = 0;
  const peek = () => t[i], eat = (x: string) => (t[i] === x ? (i++, true) : false), need = (x: string) => { if (!eat(x)) throw new Error(`formula "${src}": expected ${x}`); };
  const level = (n: number): Code => {
    if (n === BIN.length) return unary();
    if (n === 6) { const a = level(n + 1); if (eat("^")) { const b = level(n); return (c) => binary("^", a(c), b(c)); } return a; } // ^ is right to left
    let a = level(n + 1);
    for (let o = peek(); o !== undefined && BIN[n].includes(o); o = peek()) { i++; const l = a, r = level(n + 1), op = o; a = (c) => binary(op, l(c), r(c)); }
    return a;
  };
  const ternary = (): Code => { const c = level(0); if (!eat("?")) return c; const a = ternary(); need(":"); const b = ternary(); return (x) => (truthy(c(x)) ? a(x) : b(x)); };
  const unary = (): Code => {
    if (eat("-")) { const a = unary(); return (c) => -num(a(c)); }
    if (eat("!") || (peek() === "not" && t[i + 1] !== "(" && (i++, true))) { const a = unary(); return (c) => !truthy(a(c)); }
    return postfix(atom());
  };
  const postfix = (a: Code): Code => {
    while (peek() === "." ) { i++; const name = t[i++]; if (!name || !/^[A-Za-z_]/.test(name)) throw new Error(`formula "${src}": a name must follow the dot`); const args = eat("(") ? list() : []; const f = call(name, [a, ...args]); a = f; }
    return a;
  };
  const list = (): Code[] => { const out: Code[] = []; if (!eat(")")) { do out.push(ternary()); while (eat(",")); need(")"); } return out; };
  const call = (name: string, args: Code[]): Code => {
    if (name === "prop") return (c) => { const k = args[0]?.(c); return readProp(c, text(k ?? null)); };
    if (name === "if") return (c) => (truthy(args[0](c)) ? args[1](c) : args[2] ? args[2](c) : null);
    if (name === "ifs") return (c) => { for (let k = 0; k + 1 < args.length; k += 2) if (truthy(args[k](c))) return args[k + 1](c); return args.length % 2 ? args.at(-1)!(c) : null; };
    if (name === "now") return (c) => mk(c.now);
    if (name === "today") return (c) => ({ d: localDay(c.now) });
    const f = FN[name];
    if (!f) throw new Error(`formula "${src}": unknown function ${name}`);
    return (c) => f(...args.map((a) => a(c)));
  };
  const atom = (): Code => {
    const x = t[i++];
    if (x === undefined) throw new Error(`formula "${src}" ends too soon`);
    if (x === "(") { const v = ternary(); need(")"); return v; }
    if (/^\d/.test(x)) { const n = Number(x); return () => n; }
    if (x[0] === '"' || x[0] === "'") { const s = JSON.parse(x[0] === '"' ? x : `"${x.slice(1, -1).replace(/"/g, '\\"')}"`) as string; return () => s; }
    if (x === "true" || x === "false") { const b = x === "true"; return () => b; }
    if (!/^[A-Za-z_]/.test(x)) throw new Error(`formula "${src}": unexpected ${x}`);
    return eat("(") ? call(x, list()) : () => null;
  };
  const out = ternary();
  if (i < t.length) throw new Error(`formula "${src}": unexpected ${t[i]}`);
  return out;
}

// ---------- property values as formula values ----------
const dateOf = (d: DateValue | null | undefined): V => (d ? { d: d.start } : null);
/** One stored property value as the value a formula sees. */
export function valueOf(v: PropertyValue | undefined, c?: Ctx): V {
  if (!v) return null;
  switch (v.type) {
    case "title": return plain(v.title);
    case "rich_text": return plain(v.rich_text);
    case "number": return v.number;
    case "select": return v.select?.name ?? null;
    case "status": return v.status?.name ?? null;
    case "multi_select": return v.multi_select.map((o) => o.name);
    case "date": return dateOf(v.date);
    case "checkbox": return v.checkbox;
    case "url": return v.url; case "email": return v.email; case "phone_number": return v.phone_number;
    case "people": return v.people.map((u) => u.name ?? u.id);
    case "files": return v.files.map((f) => f.name ?? "");
    case "created_time": return { d: v.created_time }; case "last_edited_time": return { d: v.last_edited_time };
    case "formula": { const f = v.formula; return f.type === "string" ? f.string : f.type === "number" ? f.number : f.type === "boolean" ? f.boolean : dateOf(f.date); }
    case "rollup": { const r = v.rollup; return r.type === "number" ? r.number : r.type === "date" ? dateOf(r.date) : r.array.map((x) => valueOf(x, c)); }
    case "relation": return v.relation.map((r) => titleOfRow(c, v, r.id) ?? r.id);
    default: return null;
  }
}
function titleOfRow(c: Ctx | undefined, v: PropertyValue, id: string): string | undefined {
  const name = c && Object.keys(c.page.properties).find((k) => c.page.properties[k] === v), s = name ? c!.schema[name] : undefined;
  if (!s || s.type !== "relation") return undefined;
  const t = c!.lookup?.(s.relation.database_id), row = t?.rows.find((r) => r.id === id), tp = t && Object.values(t.schema.properties).find((p) => p.type === "title");
  const tv = row && tp ? row.properties[tp.name] : undefined;
  return tv?.type === "title" ? plain(tv.title) : undefined;
}
function readProp(c: Ctx, name: string): V {
  const v = c.page.properties[name];
  return v ? valueOf(v, c) : null;
}
const toFormula = (v: V): FormulaValue => {
  if (isD(v)) return { type: "date", date: { start: v.d, end: null, time_zone: null } };
  if (typeof v === "number") return { type: "number", number: Number.isFinite(v) ? v : null };
  if (typeof v === "boolean") return { type: "boolean", boolean: v };
  if (Array.isArray(v)) return { type: "string", string: text(v) };
  return { type: "string", string: v };
};

// ---------- rollups ----------
const cell = (v: PropertyValue | undefined): V => valueOf(v);
const isEmptyV = (x: V) => x === null || x === "" || (Array.isArray(x) && x.length === 0);
/** What a rollup of `vals` (the related rows' values, as property values) is under Notion's function name, or undefined for one this file does not know. */
export function rollup(fn: string, vals: PropertyValue[], count: number): RollupValue | undefined {
  const vs = vals.map(cell), n = (number: number | null): RollupValue => ({ type: "number", number: number === null || !Number.isFinite(number) ? null : number, function: fn }), d = (date: DateValue | null): RollupValue => ({ type: "date", date, function: fn });
  const ns = nums(vs), pct = (k: number) => (count ? k / count : 0), dates = vs.filter(isD).map(ms).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  const day = (t: number) => iso(t, vs.some((x) => isD(x) && x.d.length > 10));
  switch (fn) {
    case "count": case "count_all": return n(count);
    case "count_values": case "not_empty": case "count_not_empty": return n(vs.filter((x) => !isEmptyV(x)).length);
    case "empty": case "count_empty": return n(count - vs.filter((x) => !isEmptyV(x)).length);
    case "unique": case "count_unique_values": return n(new Set(vs.filter((x) => !isEmptyV(x)).map(text)).size);
    case "percent_empty": return n(pct(count - vs.filter((x) => !isEmptyV(x)).length));
    case "percent_not_empty": return n(pct(vs.filter((x) => !isEmptyV(x)).length));
    case "checked": return n(vs.filter((x) => x === true).length);
    case "unchecked": return n(vs.filter((x) => x === false).length);
    case "percent_checked": return n(pct(vs.filter((x) => x === true).length));
    case "percent_unchecked": return n(pct(vs.filter((x) => x === false).length));
    case "sum": return n(ns.reduce((s, x) => s + x, 0));
    case "average": return n(ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : null);
    case "median": { const s = [...ns].sort((a, b) => a - b); return n(s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null); }
    case "min": return n(ns.length ? Math.min(...ns) : null);
    case "max": return n(ns.length ? Math.max(...ns) : null);
    case "range": return n(ns.length ? Math.max(...ns) - Math.min(...ns) : null);
    case "earliest_date": return d(dates.length ? { start: day(dates[0]), end: null, time_zone: null } : null);
    case "latest_date": return d(dates.length ? { start: day(dates.at(-1)!), end: null, time_zone: null } : null);
    case "date_range": return d(dates.length ? { start: day(dates[0]), end: dates.length > 1 ? day(dates.at(-1)!) : null, time_zone: null } : null);
    case "show_original": return { type: "array", array: vals, function: fn };
    case "show_unique": { const seen = new Set<string>(); return { type: "array", array: vals.filter((x) => { const k = text(cell(x)); return seen.has(k) ? false : (seen.add(k), true); }), function: fn }; }
    default: return undefined;
  }
}

// ---------- refresh ----------
const stable = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The rollups by the id of the property they read in the other database, so they follow it to a new name; one without an id gets it while its name still fits. */
function followed<T extends Db>(db: T, lookup?: Lookup): T {
  const props = db.schema.properties, moved = Object.entries(props).flatMap(([k, s]) => {
    const r = s.type === "rollup" ? s.rollup : undefined, rel = r && props[r.relation_property_name], there = rel?.type === "relation" ? lookup?.(rel.relation.database_id)?.schema.properties ?? {} : {};
    const p = r && (Object.values(there).find((x) => x.id && x.id === r.rollup_property_id) ?? there[r.rollup_property_name]);
    return p && (p.id !== r.rollup_property_id || p.name !== r.rollup_property_name) ? [[k, { ...s, rollup: { ...r, rollup_property_id: p.id, rollup_property_name: p.name } }]] : [];
  });
  return moved.length ? { ...db, schema: { ...db.schema, properties: { ...props, ...Object.fromEntries(moved) } } } : db;
}
/** The database with every formula and rollup worked out again. Same object back when nothing changed; a value that can't be worked out keeps what it had. */
export function refreshDb<T extends Db>(was: T, lookup?: Lookup, now = Date.now()): T {
  const db = followed(was, lookup);
  const calc = Object.values(db.schema.properties).filter((s) => s.type === "formula" || s.type === "rollup");
  if (!calc.length) return db;
  const code = new Map<string, Code | null>();
  for (const s of calc) if (s.type === "formula") { try { code.set(s.name, compile(s.formula.expression)); } catch { code.set(s.name, null); } }
  let rows = db.rows, changed = false;
  for (let pass = 0; pass < Math.min(3, calc.length); pass++) {
    let moved = false;
    rows = rows.map((page) => {
      let props = page.properties;
      for (const s of calc) {
        const ctx: Ctx = { page: { ...page, properties: props }, schema: db.schema.properties, lookup, now };
        let next: PropertyValue | undefined;
        if (s.type === "formula") { const f = code.get(s.name); if (f) { try { next = { id: s.id, type: "formula", formula: toFormula(f(ctx)) }; } catch { /* keeps its value */ } } }
        else if (s.type === "rollup") {
          const rel = db.schema.properties[s.rollup.relation_property_name], link = props[s.rollup.relation_property_name];
          const target = rel?.type === "relation" ? lookup?.(rel.relation.database_id) : undefined;
          if (target && link?.type === "relation") {
            const vals = link.relation.flatMap((r) => { const row = target.rows.find((x) => x.id === r.id), v = row?.properties[s.rollup.rollup_property_name]; return row ? [v ?? ({ type: "rich_text", rich_text: [] } as PropertyValue)] : []; }), r = rollup(s.rollup.function, vals, link.relation.length);
            if (r) next = { id: s.id, type: "rollup", rollup: r };
          }
        }
        if (next && !stable(props[s.name], next)) { props = { ...props, [s.name]: next }; moved = true; }
      }
      return props === page.properties ? page : { ...page, properties: props };
    });
    changed ||= moved;
    if (!moved) break;
  }
  return changed ? { ...db, rows } : db;
}

/** Whether a database has anything to work out (a formula or a rollup). */
export const isLive = (db: Pick<Database, "properties"> | { properties: Record<string, PropertySchema> }) => Object.values(db.properties).some((s) => s.type === "formula" || s.type === "rollup");
