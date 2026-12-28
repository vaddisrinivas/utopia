// Short form (ADR 0077): an app as its lists, fields, views and a few actions, ~50 lines of YAML. expand() fills the rest: the same Blueprint -> build() path
// the Workspace templates use (workspaceTemplate.ts), with the defaults on (search, undo, export, empty states, accessibility, ₹ and lakh/crore). `long` overrides any part.
import { build, holes, saved, type Alert, type Blueprint, type Field, type Kind, type Link, type Listing, type Stat } from "./workspaceTemplate";
import { cap, expandApp, hasLevels, LevelError, merge } from "./levels";
import { isObj } from "@utopia/util/obj";

type J = Record<string, unknown>;
/** An error in a short file: `path` is where in the file (lists.fees.fields.amount), `message` says how to fix it. */
export class ShortError extends Error { constructor(public path: (string | number)[], message: string) { super(`${path.join(".")}: ${message}`); } }

/** A short file has `lists` and neither `messages` nor `spec`. */
export const isShort = (v: unknown): v is J => isObj(v) && isObj(v.lists) && !("messages" in v) && !("spec" in v);

const TYPES: Record<string, Kind> = { text: "text", longtext: "longtext", note: "longtext", number: "number", money: "number", date: "date", datetime: "date", check: "checkbox", checkbox: "checkbox", select: "select", url: "url", email: "email", phone: "phone", slider: "slider" };
const label = (k: string) => cap(k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase()).replace(/\b(gstin|gst|hsn|upi|cgst|sgst|igst|id|pdf|qr)\b/gi, (m) => m.toUpperCase()); // GST, UPI, HSN... stay capitals
/** The type a field name (and its first seed value) points to; undefined when it isn't obvious (so: text). */
export function infer(key: string, sample?: unknown): string {
  if (Array.isArray(sample)) return "select";
  if (typeof sample === "boolean") return "check";
  const k = key.toLowerCase(), words = key.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/), has = (list: RegExp) => words.some((w) => list.test(w)); // short words count only as a whole word: "message" holds "age"
  if (/email/.test(k)) return "email";
  if (/phone|mobile|whatsapp/.test(k)) return "phone";
  if (/(^|_)(url|link|website)$/.test(k)) return "url";
  if (/(^|_)(date|due|dob|on|day|when|start|end|deadline)$|^(date|due)/.test(k)) return "date";
  if (/^(is|has)(_|[A-Z])/.test(key) || /^(done|paid|active|checked|complete|completed)$/.test(k)) return "check";
  if (/amount|price|balance|cost|total|salary|udhaar|credit|debit/.test(k) || has(/^(fee|rent)s?$/)) return "money";
  if (/qty|quantity|streak|score|marks|stock|number|percent|discount/.test(k) || has(/^(count|age|day)s?$/)) return "number";
  if (/(^|_)(notes?|details?|description|comments?|remarks?)$/.test(k)) return "longtext";
  return typeof sample === "number" ? "number" : "text";
}

function field(at: (string | number)[], key: string, def: unknown, sample: unknown, currency: string): Field {
  const o: J = isObj(def) ? { ...def } : Array.isArray(def) ? { type: "select", options: def } : { type: typeof def === "string" ? def : infer(key, sample) };
  let t = String(o.type ?? infer(key, sample)).toLowerCase();
  const m = /^money(?::(\w+))?$/.exec(t), cur = m ? m[1]?.toUpperCase() ?? currency : undefined;
  if (m) t = "money";
  const kind = TYPES[t];
  if (!kind) throw new ShortError([...at, key], `unknown type "${t}"; use ${Object.keys(TYPES).join(", ")} or a list of options like [Todo, Done]`);
  const f: Field = { key, label: typeof o.label === "string" ? o.label : label(key), kind };
  if (kind === "select") {
    const options = (o.options ?? (Array.isArray(sample) ? sample : undefined)) as unknown;
    if (!Array.isArray(options) || !options.length) throw new ShortError([...at, key], `a select needs its options, like ${key}: [Todo, Done]`);
    f.options = options.map(String);
  }
  if (cur) { f.money = cur; if (!isObj(def) || typeof def.label !== "string") f.label += ` (${currencySign(cur)})`; }
  if (kind === "slider") Object.assign(f, { min: Number(o.min ?? 0), max: Number(o.max ?? 10) });
  if (t === "datetime") f.time = true;
  if (typeof o.calc === "string") f.calc = o.calc;
  return f;
}
const SIGN: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };
const currencySign = (c: string) => SIGN[c] ?? c;

/** A link of a list (a button on an open row): upi (a pay link and QR), wa (a WhatsApp message), pdf or share; its templates may use {field} and {field|inr}. */
function linkOf(at: (string | number)[], key: string, d: unknown, fields: Field[]): Link {
  const o = isObj(d) ? d : {}, kinds = ["upi", "wa", "pdf", "share"].filter((k) => typeof o[k] === "string");
  if (kinds.length !== 1) throw new ShortError(at, `a link has one of upi, wa, pdf or share, like ${key}: {upi: shop@upi, amount: "{balance}"} or {wa: "{phone}", text: "Hello {name}"}`);
  const out: Record<string, string> = { key, label: typeof o.label === "string" ? o.label : label(key) };
  for (const k of ["upi", "amount", "name", "note", "wa", "text", "pdf", "share", "title"]) if (typeof o[k] === "string") {
    out[k] = o[k] as string;
    for (const h of holes(out[k])) if (!fields.some((f) => f.key === h)) throw new ShortError([...at, k], `{${h}} is not a field; fields are ${fields.map((f) => f.key).join(", ")}`);
  }
  if (kinds[0] === "upi" && !out.upi.includes("{") && !/^[\w.{}-]{2,}@[A-Za-z{][\w.{}-]*$/.test(out.upi)) throw new ShortError([...at, "upi"], `"${out.upi}" is not a UPI id; write it like shop@upi`);
  return out as unknown as Link;
}

/** The lists of a short file as a blueprint. Throws ShortError with the path and the fix. */
export function blueprintOf(s: J): Blueprint {
  if (typeof s.name !== "string" || !s.name) throw new ShortError(["name"], "give the app a name, like name: Habits");
  if (!isShort(s)) throw new ShortError(["lists"], "a short app has lists: with at least one list, like lists:\n  habits:\n    fields: [name, streak]");
  const locale = typeof s.locale === "string" ? s.locale : "en-IN", currency = typeof s.currency === "string" ? s.currency.toUpperCase() : "INR";
  const lists: Listing[] = Object.entries(s.lists as J).map(([key, raw]) => {
    const at = ["lists", key], l: J = Array.isArray(raw) ? { fields: raw } : isObj(raw) ? raw : {};
    if (!/^[A-Za-z]\w*$/.test(key) || ["draft", "ui", "view", "notion"].includes(key)) throw new ShortError(at, `"${key}" can't be a list name; use letters and digits, like fees`);
    const seed = Array.isArray(l.seed) ? l.seed.filter(isObj) : [];
    const defs: [string, unknown][] = Array.isArray(l.fields) ? l.fields.map((f) => (isObj(f) ? Object.entries(f)[0] : [String(f), null])) : isObj(l.fields) ? Object.entries(l.fields) : [];
    if (!defs.length) throw new ShortError([...at, "fields"], `list ${key} needs fields, like fields: [name, amount, due]`);
    const fields = defs.map(([fk, d]) => field([...at, "fields"], fk, d, seed[0]?.[fk], currency));
    const title = typeof l.title === "string" ? l.title : (fields.find((f) => f.kind === "text") ?? fields[0]).key;
    if (!fields.some((f) => f.key === title)) throw new ShortError([...at, "title"], `title "${title}" is not one of the fields: ${fields.map((f) => f.key).join(", ")}`);
    const links = Object.entries(isObj(l.links) ? l.links : {}).map(([k, d]) => linkOf([...at, "links", k], k, d, fields));
    for (const f of fields) if (f.calc) try { saved({ key, noun: "", title, fields, seed: [] }, f); } catch (e) { throw new ShortError([...at, "fields", f.key, "calc"], (e as Error).message); }
    const views = (l.views ?? s.views) as unknown;
    const bp: Listing = { key, noun: typeof l.noun === "string" ? l.noun : cap(label(key).replace(/ies$/, "y").replace(/(?<!s)s$/, "")), title, fields, seed, ...(links.length ? { links } : {}) };
    if (views !== undefined) {
      if (!Array.isArray(views)) throw new ShortError([...at, "views"], "views is a list, like views: [list, board]");
      bp.views = views.map(String);
    }
    return bp;
  });
  const ok = ["list", "table", "board", "calendar", "chart", "timeline", "gallery"];
  for (const l of lists) for (const v of l.views ?? []) {
    if (!ok.includes(v)) throw new ShortError(["lists", l.key, "views"], `unknown view "${v}"; use ${ok.join(", ")}`);
    const need = v === "board" ? ["select", "a select field like status: [Todo, Done]"] : v === "calendar" || v === "timeline" ? ["date", "a date field like due: date"] : v === "chart" ? ["select|checkbox", "a select or check field to group by"] : undefined;
    if (need && !l.fields.some((f) => need[0].split("|").includes(f.kind))) throw new ShortError(["lists", l.key, "views"], `${v} needs ${need[1]}; add one or drop ${v}`);
  }
  for (const [name, a] of Object.entries(isObj(s.actions) ? s.actions : {})) {
    const to = isObj(a) && typeof a.list === "string" ? lists.find((l) => l.key === a.list) : lists.length === 1 ? lists[0] : undefined;
    if (!isObj(a) || !to || !isObj(a.set)) throw new ShortError(["actions", name], `an action says its list and what it sets, like ${name}: {list: ${lists[0].key}, set: {done: true}}`);
    for (const k of Object.keys(a.set)) if (!to.fields.some((f) => f.key === k)) throw new ShortError(["actions", name, "set", k], `${to.key} has no field "${k}"; fields are ${to.fields.map((f) => f.key).join(", ")}`);
    (to.actions ??= []).push({ key: name, label: typeof a.label === "string" ? a.label : label(name), set: a.set });
  }
  const stats = (Array.isArray(s.stats) ? s.stats : []).map((d, i): Stat => {
    const at = ["stats", i], st = isObj(d) ? d : {}, ref = String(st.sum ?? st.count ?? ""), [lk, fk] = ref.split("."), to = lists.find((x) => x.key === lk);
    if (typeof st.label !== "string" || !to || (st.sum !== undefined && !to.fields.some((f) => f.key === fk))) throw new ShortError(at, "a stat has a label and what it adds up, like {label: Udhaar, sum: customers.balance} or {label: Late, count: customers, where: {status: Late}}");
    return { label: st.label, ...(st.sum !== undefined ? { sum: ref } : { count: ref }), ...(isObj(st.where) ? { where: st.where } : {}) };
  });
  const alerts = Object.entries(isObj(s.alerts) ? s.alerts : {}).map(([key, d]): Alert => {
    const at = ["alerts", key], a = isObj(d) ? d : {};
    if (typeof a.list !== "string" || !lists.some((x) => x.key === a.list) || typeof a.text !== "string") throw new ShortError(at, `an alert says its list and its text, like ${key}: {list: ${lists[0].key}, where: {low: true}, text: "{n} items low", at: "09:00"}`);
    return { key, list: a.list, where: isObj(a.where) ? a.where : {}, text: a.text, at: typeof a.at === "string" ? a.at : "09:00" };
  });
  const g = (k: string, d: string) => (typeof s[k] === "string" ? (s[k] as string) : d);
  const id = g("id", String(s.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app");
  return { id, name: String(s.name), description: g("description", ""), icon: g("icon", "view-list"), color: g("color", "#5c6bc0"), category: g("category", "Tools"), ...(typeof s.tip === "string" ? { tip: s.tip } : {}), lists, ...(stats.length ? { stats } : {}), ...(alerts.length ? { alerts } : {}), ...(s.defaults === false ? {} : { extras: { locale } }) };
}

/** A short app as the full spec 2 app; `long:` (any part of the full app) wins over what was filled in. */
export const expand = (short: J): J => {
  const app = build(blueprintOf(short)), full = isObj(short.long) ? (merge(app, short.long) as J) : app;
  return hasLevels(full) ? expandApp(full) : full; // alerts are Automations (ADR 0078): down to a schedule and ops
};
/** A short file, or a full app that uses level nodes (ADR 0078), as a full app of catalog components and ops: what every reader calls. Errors say the level and the path. */
export const fullApp = (v: unknown): unknown => {
  try { return isShort(v) ? expand(v) : hasLevels(v) ? expandApp(v as J) : v; } catch (e) { throw e instanceof LevelError ? new ShortError(e.path, e.detail) : e; }
};

/** A blueprint as a short file (the other way): types are written only where they are not what the name already says. */
export function shortOf(b: Blueprint): J {
  const lists = Object.fromEntries(b.lists.map((l) => [l.key, {
    ...(l.title !== (l.fields.find((f) => f.kind === "text") ?? l.fields[0]).key ? { title: l.title } : {}),
    fields: Object.fromEntries(l.fields.map((f) => [f.key, f.kind === "select" ? f.options ?? [] : f.money ? (f.money === "INR" ? "money" : `money:${f.money}`) : f.kind === "checkbox" ? "check" : f.kind === "longtext" ? "longtext" : f.kind === "date" && f.time ? "datetime" : f.kind])),
    ...(l.seed.length ? { seed: l.seed } : {}),
  }]));
  return { name: b.name, id: b.id, icon: b.icon, color: b.color, category: b.category, ...(b.description ? { description: b.description } : {}), ...(b.tip ? { tip: b.tip } : {}), ...(b.extras ? {} : { defaults: false }), lists };
}
