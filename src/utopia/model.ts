// The app data model, declared in the app file as `utopia.model` and enforced by the runtime: relations between lists (by stable id),
// delete rules, unique fields, cross-field checks, draft vs submitted records, and process states. Pure: data in, answers out.
// Missing values live here too: a field can be unset, "unknown" or "n/a" (all different from 0, false and ""), see `missing`.
import type { Shape } from "./package";

type Row = Record<string, unknown>;
const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

// ── Missing values ──────────────────────────────────────────────────────────
/** What a value says about whether it was answered: nothing there (null, absent), "unknown" (asked, don't know) or "n/a" (doesn't apply). Anything else, 0, false and "" included, is an answer. */
export type Missing = "unset" | "unknown" | "n/a";
const MISSING: readonly Missing[] = ["unset", "unknown", "n/a"];
/** The one marker object a form writes for an answer that isn't a value: {"missing":"unknown"} or {"missing":"n/a"}. */
export const missing = (v: unknown): Missing | undefined => (v == null ? "unset" : isObj(v) && Object.keys(v).length === 1 && (v.missing === "unknown" || v.missing === "n/a") ? v.missing : undefined);
/** Answered with something: 0, false, "" and [] are answers; unset, unknown and n/a are not. */
export const isSet = (v: unknown) => missing(v) === undefined;
/** The numbers in a field: unset, unknown, n/a and blank are skipped, never counted as 0. */
export const numbers = (rows: Row[], f: unknown): number[] => rows.flatMap((r) => { const v = typeof f === "string" && f ? r[f] : r; return isSet(v) && v !== "" && Number.isFinite(Number(v)) ? [Number(v)] : []; });

// ── The declaration ─────────────────────────────────────────────────────────
const KINDS = ["one-to-one", "one-to-many", "many-to-many"] as const;
const ON_DELETE = ["block", "detach", "archive", "cascade"] as const;
const NORMALIZE = ["trim", "case", "nfc", "space"] as const;
/** A field that holds the id of a row in list `to` (an array of ids for many-to-many). `kind` is how this list relates to `to`: one-to-many means one `to` row has many of these. `onDelete` is what happens to these rows when the `to` row is deleted (default block). */
type Relation = { to: string; kind: (typeof KINDS)[number]; onDelete?: (typeof ON_DELETE)[number] };
/** A field set no two rows share, compared after `normalize` (default trim, case, nfc). */
type Unique = { fields: string[]; normalize?: (typeof NORMALIZE)[number][] };
/** A rule over several fields, an expression over /$row/<field> that must be true, with its error shown on `fields`. */
type Rule = { fields: string[]; rule: unknown; message: string };
/** A process: `field` holds the state; `moves` maps each state to the states it may go to, each with the fields that must be set to go there. */
type States = { field: string; start: string; moves: Record<string, Record<string, string[]>> };
/** How a list treats its rows: `ordered` (default; the order people see is kept and `move` reorders), `set` (adding a row that equals one already there changes nothing, so merging two copies never doubles it) or `bag` (repeats are fine, order means nothing). */
const LIST_KINDS = ["ordered", "set", "bag"] as const;
type ListModel = { kind?: (typeof LIST_KINDS)[number]; relations?: Record<string, Relation>; unique?: Unique[]; required?: string[]; checks?: Rule[]; states?: States };
export type Model = Record<string, ListModel>;

/** The same row twice? Everything but the row's own id and time. */
export const sameRow = (a: Row, b: Row) => { const k = (r: Row) => JSON.stringify(Object.entries(r).filter(([f]) => f !== "id" && f !== "at").sort(([x], [y]) => (x < y ? -1 : 1))); return k(a) === k(b); };

export const modelOf = (utopia: { model?: unknown }): Model => (isObj(utopia.model) ? (utopia.model as Model) : {});
const list = (data: Row, key: string): Row[] => (Array.isArray(data[key]) ? (data[key] as unknown[]).filter(isObj) : []);
const ref = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x !== "");

/** Every state a process can be in. */
const statesOf = (s: States) => [...new Set([s.start, ...Object.entries(s.moves).flatMap(([a, m]) => [a, ...Object.keys(m)])])];

// ── Checking the declaration ────────────────────────────────────────────────
/** Problems with `utopia.model`, each saying what to change. `shapeOf` gives a list's fields; `reads` the /$row fields a rule's expression reads. */
export function modelProblems(model: unknown, lists: (key: string) => Shape | undefined, reads: (rule: unknown) => string[]): string[] {
  const out: string[] = [];
  if (!isObj(model)) return ['model must look like {"<list>": {"relations": …, "unique": …, "required": …, "checks": …, "states": …}}'];
  for (const [key, m] of Object.entries(model)) {
    const at = `model ${key}`, shape = lists(key);
    if (!shape) { out.push(`${at}: "${key}" is not a list with a shape; declare its fields in utopia.lists or give it a starting item`); continue; }
    if (!isObj(m)) { out.push(`${at}: must be an object`); continue; }
    for (const k of Object.keys(m)) ["kind", "relations", "unique", "required", "checks", "states"].includes(k) || out.push(`${at}: unknown key "${k}"; use kind, relations, unique, required, checks, states`);
    if (m.kind !== undefined && !(LIST_KINDS as readonly unknown[]).includes(m.kind)) out.push(`${at}: kind "${String(m.kind)}" isn't one of ${LIST_KINDS.join(", ")}`);
    const field = (f: unknown, what: string) => typeof f === "string" && (f in shape || f === "id" || f === "at") ? true : (out.push(`${at}: ${what} names "${String(f)}", which is not a field of ${key} (${Object.keys(shape).join(", ")})`), false);
    for (const [f, r] of Object.entries(isObj(m.relations) ? m.relations : {})) {
      const rel = r as Partial<Relation>, to = typeof rel?.to === "string" ? lists(rel.to) : undefined;
      if (!field(f, "a relation")) continue;
      if (!isObj(r) || !to) out.push(`${at} relation ${f}: "to" must name another list with a shape${isObj(r) && rel.to ? ` ("${String(rel.to)}" has none)` : ""}`);
      if (!(KINDS as readonly unknown[]).includes(rel?.kind)) out.push(`${at} relation ${f}: kind must be one of ${KINDS.join(", ")}`);
      if (rel?.onDelete !== undefined && !(ON_DELETE as readonly unknown[]).includes(rel.onDelete)) out.push(`${at} relation ${f}: onDelete must be one of ${ON_DELETE.join(", ")}`);
      if (rel?.kind === "many-to-many" && (rel.onDelete === "cascade" || rel.onDelete === "archive")) out.push(`${at} relation ${f}: a many-to-many can only block or detach (a row it shares isn't ${rel.onDelete === "cascade" ? "owned" : "archived"} by one of them)`);
      if (rel?.onDelete === "archive" && shape.archived !== "bool") out.push(`${at} relation ${f}: archive sets "archived" to true, so ${key} needs a bool field "archived"`);
      if (shape[f] && shape[f] !== "id" && shape[f] !== "text" && rel?.kind !== "many-to-many") out.push(`${at} relation ${f}: a field holding an id should be type "id", not "${shape[f]}"`);
    }
    for (const [i, u] of (Array.isArray(m.unique) ? m.unique : m.unique === undefined ? [] : [null]).entries()) {
      if (!isObj(u) || !Array.isArray(u.fields) || !u.fields.length) { out.push(`${at} unique ${i}: needs {"fields": ["<field>", …]}`); continue; }
      u.fields.forEach((f) => field(f, `unique ${i}`));
      (Array.isArray(u.normalize) ? u.normalize : []).forEach((n) => (NORMALIZE as readonly unknown[]).includes(n) || out.push(`${at} unique ${i}: normalize "${String(n)}" isn't one of ${NORMALIZE.join(", ")}`));
      u.fields.forEach((f) => shape[f] === "number" && out.push(`${at} unique ${i}: ${String(f)} is a number; use type "id" for codes so they are compared as written`));
    }
    if (m.required !== undefined) (Array.isArray(m.required) ? m.required : [null]).forEach((f) => field(f, "required"));
    for (const [i, c] of (Array.isArray(m.checks) ? m.checks : m.checks === undefined ? [] : [null]).entries()) {
      if (!isObj(c) || !Array.isArray(c.fields) || !c.fields.length || typeof c.message !== "string" || !c.message || c.rule === undefined) { out.push(`${at} check ${i}: needs "fields" (where the error shows), "rule" (an expression over /$row/<field>) and "message"`); continue; }
      c.fields.forEach((f) => field(f, `check ${i}`));
      reads(c.rule).forEach((f) => f in shape || f === "id" || out.push(`${at} check ${i}: the rule reads /$row/${f}, which is not a field of ${key}`));
    }
    if (m.states !== undefined) {
      const s = m.states as Partial<States>;
      if (!isObj(s) || !field(s.field, "states field") || typeof s.start !== "string" || !isObj(s.moves)) { out.push(`${at} states: needs {"field": "<field>", "start": "<state>", "moves": {"<state>": {"<next state>": ["<required field>", …]}}}`); continue; }
      const all = statesOf(s as States), seen = new Set([s.start]);
      for (const [from, to] of Object.entries(s.moves)) for (const [next, req] of Object.entries(isObj(to) ? to : {})) (Array.isArray(req) ? req : [null]).forEach((f) => field(f, `the move ${from} → ${next}`));
      for (const q = [s.start]; q.length;) for (const n of Object.keys(s.moves[q.shift()!] ?? {})) seen.has(n) || (seen.add(n), q.push(n));
      all.filter((x) => !seen.has(x)).forEach((x) => out.push(`${at} states: "${x}" can't be reached from "${s.start}"`));
      if (shape[s.field!] && !["text", "choice"].includes(shape[s.field!])) out.push(`${at} states: ${s.field} should be a text or choice field`);
    }
  }
  return out;
}

// ── Checking a record ───────────────────────────────────────────────────────
/** Errors by field name: what's wrong with a record, each on the field it belongs to. */
export type Errors = Record<string, string[]>;
const fold = (v: unknown, how: readonly string[]) => {
  let s = Array.isArray(v) ? v.join("\u0000") : String(v);
  if (how.includes("nfc")) s = s.normalize("NFC");
  if (how.includes("space")) s = s.replace(/\s+/g, " ");
  if (how.includes("trim")) s = s.trim();
  return how.includes("case") ? s.toLowerCase() : s;
};
const DEFAULT = ["trim", "case", "nfc"];
/** `row` as it would be saved, against the data it joins. `submit` also demands the required fields and the cross-field checks (a draft only has to hold together); `was` is the saved row, so a state change can be told from a state kept. `test` runs a rule's expression on the row. */
export function problems(model: Model, data: Row, key: string, row: Row, o: { submit?: boolean; was?: Row; test: (rule: unknown, row: Row) => boolean }): Errors {
  const m = model[key] ?? {}, errs: Errors = {}, say = (f: string, msg: string) => void (errs[f] ??= []).push(msg);
  const others = list(data, key).filter((r) => r.id !== row.id);
  for (const [f, r] of Object.entries(m.relations ?? {})) {
    const ids = new Set(list(data, r.to).map((x) => x.id));
    for (const id of isSet(row[f]) ? ref(row[f]) : []) ids.has(id) || say(f, `no ${r.to} row with id ${id}`);
    if (r.kind === "one-to-one" && ref(row[f]).some((id) => others.some((o) => o[f] === id))) say(f, `that ${r.to} row already has one`);
    if (r.kind !== "many-to-many" && Array.isArray(row[f])) say(f, "holds one id, not a list");
  }
  for (const u of m.unique ?? []) {
    const how = u.normalize ?? DEFAULT, key1 = (r: Row) => (u.fields.every((f) => isSet(r[f]) && r[f] !== "") ? u.fields.map((f) => fold(r[f], how)).join("\u0001") : undefined), mine = key1(row);
    if (mine !== undefined && others.some((o) => key1(o) === mine)) u.fields.forEach((f) => say(f, `already used${u.fields.length > 1 ? ` with ${u.fields.filter((x) => x !== f).join(", ")}` : ""}`));
  }
  const s = m.states;
  if (s) {
    const to = row[s.field], from = o.was?.[s.field];
    if (isSet(to) && to !== "" && !statesOf(s).includes(String(to))) say(s.field, `"${String(to)}" isn't a state (${statesOf(s).join(", ")})`);
    else if (isSet(to) && to !== "") {
      if (!o.was && to !== s.start) say(s.field, `starts at "${s.start}", not "${String(to)}"`);
      if (o.was && to !== from) {
        const need = s.moves[String(from)]?.[String(to)];
        if (!need) say(s.field, `can't go from "${String(from)}" to "${String(to)}"${Object.keys(s.moves[String(from)] ?? {}).length ? `; from there: ${Object.keys(s.moves[String(from)]).join(", ")}` : ""}`);
        else need.filter((f) => !isSet(row[f]) || row[f] === "").forEach((f) => say(f, `needed to go to "${String(to)}"`));
      }
    }
  }
  if (o.submit) {
    (m.required ?? []).filter((f) => !isSet(row[f]) || row[f] === "" || (Array.isArray(row[f]) && !row[f].length)).forEach((f) => say(f, "required"));
    for (const c of m.checks ?? []) if (c.fields.every((f) => isSet(row[f]) && row[f] !== "") && !o.test(c.rule, row)) c.fields.forEach((f) => say(f, c.message)); // a field not answered is for `required` to say
  }
  return errs;
}
export const flat = (e: Errors) => Object.entries(e).flatMap(([f, ms]) => ms.map((m) => `${f}: ${m}`));

// ── Deleting ────────────────────────────────────────────────────────────────
/** What deleting one row does to the rows that point at it: which are in the way, which let go (detach), which are archived, which go too (cascade). */
type Hit = { list: string; field: string; action: (typeof ON_DELETE)[number]; ids: string[] };
export type Impact = { blocked: Hit[]; hits: Hit[]; removed: Record<string, string[]> };
export function impact(model: Model, data: Row, key: string, id: string): Impact {
  const removed: Record<string, Set<string>> = { [key]: new Set([id]) }, hits: Hit[] = [];
  for (const queue: [string, string[]][] = [[key, [id]]]; queue.length;) {
    const [to, ids] = queue.shift()!;
    for (const [from, m] of Object.entries(model)) for (const [f, r] of Object.entries(m.relations ?? {})) {
      if (r.to !== to) continue;
      const rows = list(data, from).filter((x) => !removed[from]?.has(String(x.id)) && ref(x[f]).some((v) => ids.includes(v)));
      if (!rows.length) continue;
      const action = r.onDelete ?? "block", found = rows.map((x) => String(x.id));
      hits.push({ list: from, field: f, action, ids: found });
      if (action === "cascade") { (removed[from] ??= new Set()); found.forEach((x) => removed[from].add(x)); queue.push([from, found]); }
    }
  }
  return { blocked: hits.filter((h) => h.action === "block"), hits: hits.filter((h) => h.action !== "block"), removed: Object.fromEntries(Object.entries(removed).map(([k, v]) => [k, [...v]])) };
}
/** The data after deleting the row, rows pointing at it let go, archived or removed as declared. Call impact first: a blocked delete must not run. */
export function without(model: Model, data: Row, key: string, id: string): Row {
  const { hits, removed } = impact(model, data, key, id), out: Row = { ...data };
  for (const h of hits.filter((x) => x.action === "detach" || x.action === "archive")) {
    const many = model[h.list].relations![h.field].kind === "many-to-many";
    out[h.list] = list(out, h.list).map((r) => !h.ids.includes(String(r.id)) ? r : {
      ...r, [h.field]: many ? ref(r[h.field]).filter((v) => !removed[model[h.list].relations![h.field].to].includes(v)) : null, ...(h.action === "archive" ? { archived: true } : {}),
    });
  }
  for (const [k, ids] of Object.entries(removed)) out[k] = list(out, k).filter((r) => !ids.includes(String(r.id)));
  return out;
}
