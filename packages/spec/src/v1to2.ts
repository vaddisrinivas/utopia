// Spec v1 <-> v2 (ADR 0037): pure functions over plain JSON, no imports from src/. v1 is what the runtime holds; v2 is the published, checkable shape of the same app.
// Both directions are generated from one table (ROWS below, ops from language.yaml's `v2`), so they cannot drift, and an entry the standard cannot say
// is carried whole under "x-utopia-v1" instead of being altered: v2to1(v1to2(x)) equals x for every app in the repo (test/v1to2.test.ts).
import { OPS, OP_V2 } from "./language.gen";

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => !!v && typeof v === "object" && !Array.isArray(v);
const has = (o: object, k: string) => Object.hasOwn(o, k);
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const mapVals = (f: (v: unknown) => unknown) => (o: unknown) => (isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])) : o);
const mapArr = (f: (v: unknown) => unknown) => (a: unknown) => (Array.isArray(a) ? a.map(f) : a);
const flip = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const RAW = "x-utopia-v1";
/** `to(x)`, unless it does not come back as `x`: then x whole, under RAW. Nothing is ever lost or bent. */
const safe = (x: unknown, to: (x: unknown) => unknown, from: (y: unknown) => unknown): unknown => {
  try { const y = to(x); return same(from(y), x) ? y : { [RAW]: x }; } catch { return { [RAW]: x }; }
};
const unraw = (y: unknown, from: (y: unknown) => unknown) => (isObj(y) && has(y, RAW) ? y[RAW] : from(y));

// ---------------------------------------------------------------------------------------------------------------------------------
// actions: v1 ops <-> v2 steps `{"op": name, <target field>: target, ...props}`

const OP_OF_V2: Record<string, (typeof OPS)[number]> = { ...Object.fromEntries(OPS.map((k) => [OP_V2[k].op, k])), set: "set" };
/** v1 `set` replaces whatever is at the path, an array item included. RFC 6902 `add` does that for an object member but INSERTS into an array, so a path that may end in an index (a number, `-`, or a ${...} part) is the named step `set` instead. */
const mayIndex = (path: unknown) => typeof path === "string" && /^(\d+|-)$|\$\{/.test(path.split("/").pop() ?? "");
const NESTED: Record<string, string[]> = { if: ["then", "else"], each: ["do"] }; // the only places ops hold ops; everything else in an op is data and is never walked
const step = (o: unknown): unknown => {
  const hit = isObj(o) ? OPS.filter((k) => has(o, k)) : [];
  if (!isObj(o) || hit.length !== 1) return o;
  const k = hit[0], { op: std, target, rename = {} } = OP_V2[k] as { op: string; target: string; rename?: Record<string, string> }, op = k === "set" && mayIndex(o.set) ? "set" : std;
  return { op, [target]: o[k], ...Object.fromEntries(Object.entries(o).filter(([p]) => p !== k).map(([p, v]) => [rename[p] ?? p, NESTED[k]?.includes(p) ? steps(v) : v])) };
};
const steps = mapArr(step);
const unstep = (o: unknown): unknown => {
  if (!isObj(o) || typeof o.op !== "string" || !has(OP_OF_V2, o.op)) return o;
  const k = OP_OF_V2[o.op], { target, rename = {} } = OP_V2[k] as { target: string; rename?: Record<string, string> }, back = flip(rename);
  if (!has(o, target) || (o.op === "add" && mayIndex(o[target]))) return o; // an `add` at an index inserts: v1 has no such op, so it is left as written and check() refuses it
  return { [k]: o[target], ...Object.fromEntries(Object.entries(o).filter(([p]) => p !== "op" && p !== target).map(([p, v]) => [back[p] ?? p, NESTED[k]?.includes(p) ? unsteps(v) : v])) };
};
const unsteps = mapArr(unstep);

// ---------------------------------------------------------------------------------------------------------------------------------
// data: lists as JSON Schema 2020-12 (type, format, enum), Utopia-only hints as x-utopia-*

const FIELD: Record<string, J> = {
  text: { type: "string" }, longtext: { type: "string", "x-utopia-multiline": true }, number: { type: "number" }, choice: { type: "string", "x-utopia-choice": true }, bool: { type: "boolean" },
  date: { type: "string", format: "date" }, image: { type: "string", contentMediaType: "image/*" }, url: { type: "string", format: "uri" }, id: { type: "string", "x-utopia-id": true },
};
const field = (t: unknown) => (typeof t === "string" && has(FIELD, t) ? { ...FIELD[t] } : { "x-utopia-type": t });
const typeOfField = (s: unknown): unknown => {
  if (!isObj(s)) return s;
  return has(s, "x-utopia-type") ? s["x-utopia-type"] : s["x-utopia-choice"] ? "choice" : s["x-utopia-multiline"] ? "longtext" : s["x-utopia-id"] ? "id" : s.contentMediaType ? "image" : s.format === "date" ? "date" : s.format === "uri" ? "url" : s.type === "boolean" ? "bool" : s.type === "number" ? "number" : "text";
};
const listsOut = (l: unknown) => safe(l, (x) => ({ type: "object", properties: mapVals((shape) => ({ type: "array", items: { type: "object", properties: mapVals(field)(shape) } }))(x) }), listsIn);
/** The keys of `want` that `got` does not say the same: what a conversion would drop. */
const lost = (got: unknown, want: unknown): string[] => (isObj(want) ? Object.keys(want).filter((k) => k !== "x-notion-type" && !same(isObj(got) ? got[k] : undefined, want[k])) : []);
/** A v1 field type is a name only, so a constraint on the field (minimum, pattern, enum, required...) has nowhere to go: the type then says so ("number (unsupported: minimum)"), which check() refuses as unknown, instead of the constraint silently not applying. */
const typeIn = (sch: unknown) => { const t = typeOfField(sch), bad = lost(field(t), sch); return bad.length ? `${String(t)} (unsupported: ${bad.join(", ")})` : t; };
const listsIn = (s: unknown) => unraw(s, (y) => mapVals((p) => {
  const { items, ...list } = p as J, { properties, ...item } = (items ?? {}) as J, shape = mapVals(typeIn)(properties) as J, bad = [...lost({ type: "array" }, list), ...lost({ type: "object" }, item)];
  return bad.length ? { ...shape, [`(list: unsupported ${bad.join(", ")})`]: "unsupported" } : shape;
})((y as J).properties));

const HHMM = "^([01]?\\d|2[0-3]):[0-5]\\d$"; // settings of type time: "HH:MM"
const optionOut = (o: unknown) => (typeof o === "string" ? { const: o } : { const: (o as J).value, title: (o as J).label });
const optionIn = (o: unknown) => (isObj(o) && has(o, "title") ? { label: o.title, value: o.const } : (o as J).const);
const settingTo = (x: unknown): unknown => {
  const { label, type, path, default: d, options, min, max, step, unit, hint, run } = x as J;
  const s: J = { title: label, description: hint, default: d, "x-utopia-unit": unit };
  if (type === "switch") s.type = "boolean";
  else if (type === "number") Object.assign(s, { type: "number", minimum: min, maximum: max, multipleOf: step });
  else if (type === "time") Object.assign(s, { type: "string", pattern: HHMM });
  else if (type === "choice") Object.assign(s, (options as unknown[]).every((o) => typeof o === "string") ? { enum: options } : { oneOf: (options as unknown[]).map(optionOut) });
  else if (type === "text") s.type = "string";
  else throw new Error("unknown setting type");
  return JSON.parse(JSON.stringify({ path, schema: s, run })); // drops what is unset
};
const settingOut = (f: unknown) => safe(f, settingTo, settingIn);
const settingIn = (e: unknown) => unraw(e, (y) => {
  const { path, schema: s, run } = y as { path: string; schema: J; run?: string };
  const type = s.enum || s.oneOf ? "choice" : s.pattern === HHMM ? "time" : s.type === "boolean" ? "switch" : s.type === "number" ? "number" : "text";
  const options = s.enum ?? (Array.isArray(s.oneOf) ? s.oneOf.map(optionIn) : undefined);
  const v1 = JSON.parse(JSON.stringify({ label: s.title, type, path, default: s.default, options, min: s.minimum, max: s.maximum, step: s.multipleOf, unit: s["x-utopia-unit"], hint: s.description, run }));
  const bad = lost((settingTo(v1) as J).schema, s); // a keyword v1 has no field for (maxLength, exclusiveMinimum, another pattern...): refused as an unknown type, never dropped
  return bad.length ? { ...v1, type: `${type} (unsupported: ${bad.join(", ")})` } : v1;
});

// ---------------------------------------------------------------------------------------------------------------------------------
// triggers: repeats as RFC 5545 RRULE (no DTSTART: the defaults are Utopia's), events by name

const FREQ: Record<string, string> = { hour: "HOURLY", day: "DAILY", week: "WEEKLY", month: "MONTHLY" };
const WEEKDAY = ["su", "mo", "tu", "we", "th", "fr", "sa"], DAY3 = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const scheduleOut = (s: unknown) => safe(s, (x) => {
  const { run, every, at, days } = x as { run: string; every: string; at?: string; days?: string[] };
  const t = at === undefined ? [] : /^(\d{1,2}):(\d{2})$/.exec(at)!.slice(1).map(Number);
  const parts = [`FREQ=${FREQ[every]}`, ...(days ? [`BYDAY=${days.map((d) => WEEKDAY[DAY3.indexOf(d)].toUpperCase()).join(",")}`] : []), ...(t.length ? [`BYHOUR=${t[0]}`, `BYMINUTE=${t[1]}`] : [])];
  return { run, rrule: parts.join(";") };
}, scheduleIn);
/** The RRULE parts a v1 schedule says exactly: FREQ, BYDAY (weekly and daily), BYHOUR with BYMINUTE, and BYMONTHDAY=1 (a month runs on the 1st). Anything else is not something v1 can run. */
const exact = (kv: Record<string, string>) => {
  const { FREQ: f, BYDAY: d, BYHOUR: h, BYMINUTE: m, BYMONTHDAY: md, ...rest } = kv;
  return !Object.keys(rest).length && Object.values(FREQ).includes(f) && (d === undefined || (f !== "MONTHLY" && d.split(",").every((x) => WEEKDAY.includes(x.toLowerCase()))))
    && (h === undefined ? m === undefined : /^\d+$/.test(h) && +h < 24 && (m === undefined || (/^\d+$/.test(m) && +m < 60))) && (md === undefined || (md === "1" && f === "MONTHLY"));
};
const scheduleIn = (e: unknown) => unraw(e, (y) => {
  const { run, rrule } = y as { run: string; rrule: string }, parts = rrule.split(";").map((p) => p.split("=")), kv = Object.fromEntries(parts);
  if (new Set(parts.map(([k]) => k)).size !== parts.length || !exact(kv)) return y; // a part given twice is not read as the last one // kept as written: v1 would run it some other way (BYMONTHDAY=15 on the 1st), so it stays a rule v1 refuses (check(): "schedule N")
  const pad = (n: unknown) => String(n).padStart(2, "0");
  return JSON.parse(JSON.stringify({ run, every: Object.keys(FREQ).find((k) => FREQ[k] === kv.FREQ), at: kv.BYHOUR === undefined ? undefined : `${pad(kv.BYHOUR)}:${pad(kv.BYMINUTE ?? 0)}`, days: kv.BYDAY?.split(",").map((d: string) => DAY3[WEEKDAY.indexOf(d.toLowerCase())]) }));
});

// ---------------------------------------------------------------------------------------------------------------------------------
// functions: an app's own macros, declared like the catalog's (name, args as JSON Schema) plus a body

const macroOut = (m: unknown) => { const { params, ...rest } = m as J; return { ...(params === undefined ? {} : { args: { type: "object", properties: Object.fromEntries((params as string[]).map((p) => [p, {}])) } }), ...rest }; };
const macroIn = (m: unknown) => unraw(m, (z) => { const { args, ...rest } = z as J; return { ...(args === undefined ? {} : { params: Object.keys((args as J).properties as J) }), ...rest }; });

// ---------------------------------------------------------------------------------------------------------------------------------
// permissions: W3C Permissions API names where one exists, ours otherwise

/** Utopia's permission -> its W3C Permissions API name (the rest keep their own: camera, microphone, bluetooth, nfc, serial are W3C's already). `motion` covers accelerometer and gyroscope; `accelerometer` is the nearer. */
export const PERMISSION_V2: Record<string, string> = { location: "geolocation", notify: "notifications", motion: "accelerometer", background: "background-sync" };
const grantOut = mapArr((p) => (typeof p === "string" && has(PERMISSION_V2, p) ? PERMISSION_V2[p] : p));
const grantIn = mapArr((p) => (typeof p === "string" ? (Object.entries(PERMISSION_V2).find(([, w3c]) => w3c === p)?.[0] ?? p) : p));

// ---------------------------------------------------------------------------------------------------------------------------------
// The one table: where each v1 `utopia` key lives in v2. part "" is the utopia block itself. Everything not listed (id, icon, color, category, rev, needs, wants,
// strings, targets, about, widget, contributes, blocks, session, and a maker's own x- keys) stays where it was.

type Row = [v1: string, part: string, key: string, to?: (v: unknown) => unknown, from?: (v: unknown) => unknown];
const ROWS: Row[] = [
  ["actions", "", "actions", mapVals(steps), mapVals(unsteps)],
  ["functions", "", "functions", mapVals((m) => safe(m, macroOut, macroIn)), mapVals(macroIn)],
  ["lists", "data", "schema", listsOut, listsIn],
  ["settings", "data", "settings", mapArr(settingOut), mapArr(settingIn)],
  ["computed", "data", "computed"], ["model", "data", "model"], ["types", "data", "types"], ["dataVersion", "data", "version"], ["shares", "data", "shares"], ["sample", "data", "sample"], ["uses", "data", "uses"],
  ["migrations", "data", "migrations", mapVals(steps), mapVals(unsteps)],
  ["permissions", "permissions", "grants", grantOut, grantIn],
  ["hosts", "permissions", "hosts"], ["connectors", "permissions", "connectors"], ["reads", "permissions", "reads"], ["writes", "permissions", "writes"],
  ["schedule", "triggers", "schedule", mapArr(scheduleOut), mapArr(scheduleIn)],
  ["accepts", "triggers", "accepts"], ["subscribes", "triggers", "events"],
];
const PARTS = new Set(ROWS.map((r) => r[1]).filter(Boolean));

const meta = (u: unknown): unknown => {
  if (!isObj(u)) return u;
  const out: J = {};
  for (const [k, v] of Object.entries(u)) {
    const row = ROWS.find((r) => r[0] === k);
    if (k === "v") continue;
    if (!row) out[k] = v;
    else if (row[1]) ((out[row[1]] ??= {}) as J)[row[2]] = row[3] ? row[3](v) : v;
    else out[row[2]] = row[3] ? row[3](v) : v;
  }
  return out;
};
const unmeta = (u: unknown): unknown => {
  if (!isObj(u)) return u;
  const out: J = { v: 1 }, put = (row: Row, v: unknown) => (out[row[0]] = row[4] ? row[4](v) : v);
  for (const [k, v] of Object.entries(u)) {
    const row = ROWS.find((r) => r[1] === "" && r[2] === k);
    if (PARTS.has(k) && isObj(v)) for (const [pk, pv] of Object.entries(v)) { const r = ROWS.find((x) => x[1] === k && x[2] === pk); if (r) put(r, pv); else out[pk] = pv; }
    else if (row) put(row, v);
    else out[k] = v;
  }
  return out;
};

/** A v1 app as spec v2: the same app, `"spec": "2"`, its `utopia` block split into the parts of ADR 0037. A v2 app is returned as it is. */
export const v1to2 = <T extends J>(app: T): J => (app.spec === "2" ? app : { spec: "2", ...Object.fromEntries(Object.entries(app).map(([k, v]) => [k, k === "utopia" ? meta(v) : v])) });
/** A v2 app as v1, the shape the runtime holds. A v1 app is returned as it is. */
export const v2to1 = <T extends J>(app: T): J => {
  if (app.spec !== "2") return app;
  const { spec: _, $schema: __, ...rest } = app; // `$schema` only points an editor at the schema
  return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, k === "utopia" ? unmeta(v) : v]));
};
/** The spec major of a parsed file: "2" or, without `spec`, "1". */
export const majorOf = (app: unknown): string => (isObj(app) && app.spec !== undefined ? String(app.spec) : "1");
