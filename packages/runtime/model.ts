// The app data model, declared in the app file as `utopia.model` and enforced by the runtime: relations between lists (by stable id),
// delete rules, unique fields, cross-field checks, draft vs submitted records, and process states. Pure: data in, answers out.
// Missing values live here too: a field can be unset, "unknown" or "n/a" (all different from 0, false and ""), see `missing`.
import type { Shape } from "./package";
import { amountText } from "@utopia/util/decimal";
import { isObj } from "@utopia/util/obj";

type Row = Record<string, unknown>;

// ── Missing values ──────────────────────────────────────────────────────────
/** What a value says about whether it was answered: nothing there (null, absent), "unknown" (asked, don't know) or "n/a" (doesn't apply). Anything else, 0, false and "" included, is an answer. */
export type Missing = "unset" | "unknown" | "n/a";
const MISSING: readonly Missing[] = ["unset", "unknown", "n/a"];
/** The one marker object a form writes for an answer that isn't a value: {"missing":"unknown"} or {"missing":"n/a"}. */
export const missing = (v: unknown): Missing | undefined => (v == null ? "unset" : isObj(v) && Object.keys(v).length === 1 && (v.missing === "unknown" || v.missing === "n/a") ? v.missing : undefined);
/** Answered with something: 0, false, "" and [] are answers; unset, unknown and n/a are not. */
export const isSet = (v: unknown) => missing(v) === undefined;
/** A value as a number: written amounts ("1,200", "12,50") read as moneySum reads them, else what Number() says (NaN when not one). */
export const toNumber = (v: unknown): number => Number(typeof v === "string" ? amountText(v) ?? v : v);
/** The numbers in a field: unset, unknown, n/a and blank are skipped, never counted as 0. */
export const numbers = (rows: Row[], f: unknown): number[] => rows.flatMap((r) => { const v = typeof f === "string" && f ? r[f] : r; return isSet(v) && v !== "" && Number.isFinite(toNumber(v)) ? [toNumber(v)] : []; });

// ── The declaration ─────────────────────────────────────────────────────────
import { LIST_KINDS, NORMALIZE, ON_DELETE, REL_KINDS as KINDS, type ListModel, type Model, type Relation, type Rule, type States, type Unique } from "@utopia/spec/src/parts";
export type { Model };

/** The same row twice? Everything but the row's own id and time. */
export const sameRow = (a: Row, b: Row) => { const k = (r: Row) => JSON.stringify(Object.entries(r).filter(([f]) => f !== "id" && f !== "at").sort(([x], [y]) => (x < y ? -1 : 1))); return k(a) === k(b); };

export const modelOf = (utopia: { model?: unknown }): Model => (isObj(utopia.model) ? (utopia.model as Model) : {});
const list = (data: Row, key: string): Row[] => (Array.isArray(data[key]) ? (data[key] as unknown[]).filter(isObj) : []);
const ref = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x !== "");

/** Every state a process can be in. */
const statesOf = (s: States) => [...new Set([s.start, ...Object.entries(s.moves).flatMap(([a, m]) => [a, ...Object.keys(m)])])];

// ── Checking the declaration ────────────────────────────────────────────────
type Lists = (key: string) => Shape | undefined;
type Reads = (rule: unknown) => string[];
/** The list being checked: where messages point, its fields. */
type Listed = { key: string; at: string; shape: Shape; lists: Lists; reads: Reads };
/** A part that is a list: itself, none when left out, one bad entry when it is something else. */
const entries = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [null]);
const MODEL_KEYS = ["kind", "relations", "unique", "required", "checks", "states"];

function fieldProblem({ key, at, shape }: Listed, f: unknown, what: string): string[] {
  const known = typeof f === "string" && (f in shape || f === "id" || f === "at");
  return known ? [] : [`${at}: ${what} names "${String(f)}", which is not a field of ${key} (${Object.keys(shape).join(", ")})`];
}
function keyProblems({ at }: Listed, m: Row): string[] {
  return [
    ...Object.keys(m).filter((k) => !MODEL_KEYS.includes(k)).map((k) => `${at}: unknown key "${k}"; use kind, relations, unique, required, checks, states`),
    ...(m.kind !== undefined && !(LIST_KINDS as readonly unknown[]).includes(m.kind) ? [`${at}: kind "${String(m.kind)}" isn't one of ${LIST_KINDS.join(", ")}`] : []),
  ];
}
function onDeleteProblems({ key, at, shape }: Listed, f: string, rel: Partial<Relation> | undefined): string[] {
  const here = `${at} relation ${f}`, then = rel?.onDelete;
  return [
    ...(then !== undefined && !(ON_DELETE as readonly unknown[]).includes(then) ? [`${here}: onDelete must be one of ${ON_DELETE.join(", ")}`] : []),
    ...(rel?.kind === "many-to-many" && (then === "cascade" || then === "archive") ? [`${here}: a many-to-many can only block or detach (a row it shares isn't ${then === "cascade" ? "owned" : "archived"} by one of them)`] : []),
    ...(then === "archive" && shape.archived !== "bool" ? [`${here}: archive sets "archived" to true, so ${key} needs a bool field "archived"`] : []),
  ];
}
function relationProblems(l: Listed, f: string, r: unknown): string[] {
  const unnamed = fieldProblem(l, f, "a relation");
  if (unnamed.length) return unnamed;
  const rel = r as Partial<Relation>, to = typeof rel?.to === "string" ? l.lists(rel.to) : undefined, here = `${l.at} relation ${f}`, type = l.shape[f];
  return [
    ...(!isObj(r) || !to ? [`${here}: "to" must name another list with a shape${isObj(r) && rel.to ? ` ("${String(rel.to)}" has none)` : ""}`] : []),
    ...(!(KINDS as readonly unknown[]).includes(rel?.kind) ? [`${here}: kind must be one of ${KINDS.join(", ")}`] : []),
    ...onDeleteProblems(l, f, rel),
    ...(type && type !== "id" && type !== "text" && rel?.kind !== "many-to-many" ? [`${here}: a field holding an id should be type "id", not "${type}"`] : []),
  ];
}
function uniqueProblems(l: Listed, u: unknown, i: number): string[] {
  const here = `${l.at} unique ${i}`;
  if (!isObj(u) || !Array.isArray(u.fields) || !u.fields.length) return [`${here}: needs {"fields": ["<field>", …]}`];
  return [
    ...u.fields.flatMap((f) => fieldProblem(l, f, `unique ${i}`)),
    ...(Array.isArray(u.normalize) ? u.normalize : []).filter((n) => !(NORMALIZE as readonly unknown[]).includes(n)).map((n) => `${here}: normalize "${String(n)}" isn't one of ${NORMALIZE.join(", ")}`),
    ...u.fields.filter((f) => l.shape[f as string] === "number").map((f) => `${here}: ${String(f)} is a number; use type "id" for codes so they are compared as written`),
  ];
}
const requiredProblems = (l: Listed, required: unknown) => entries(required).flatMap((f) => fieldProblem(l, f, "required"));
function checkProblems(l: Listed, c: unknown, i: number): string[] {
  const here = `${l.at} check ${i}`;
  if (!isObj(c) || !Array.isArray(c.fields) || !c.fields.length || typeof c.message !== "string" || !c.message || c.rule === undefined) return [`${here}: needs "fields" (where the error shows), "rule" (an expression over /$row/<field>) and "message"`];
  return [
    ...c.fields.flatMap((f) => fieldProblem(l, f, `check ${i}`)),
    ...l.reads(c.rule).filter((f) => !(f in l.shape || f === "id")).map((f) => `${here}: the rule reads /$row/${f}, which is not a field of ${l.key}`),
  ];
}
function reachable(s: States): Set<string> {
  const seen = new Set([s.start]);
  for (const q = [s.start]; q.length;) for (const n of Object.keys(s.moves[q.shift()!] ?? {})) if (!seen.has(n)) { seen.add(n); q.push(n); }
  return seen;
}
const moveProblems = (l: Listed, moves: States["moves"]) => Object.entries(moves).flatMap(([from, to]) =>
  Object.entries(isObj(to) ? to : {}).flatMap(([next, req]) => (Array.isArray(req) ? req : [null]).flatMap((f) => fieldProblem(l, f, `the move ${from} → ${next}`))));
function stateProblems(l: Listed, states: unknown): string[] {
  if (states === undefined) return [];
  const s = states as States, here = `${l.at} states`;
  const unnamed = isObj(s) ? fieldProblem(l, s.field, "states field") : [];
  if (!isObj(s) || unnamed.length || typeof s.start !== "string" || !isObj(s.moves)) return [...unnamed, `${here}: needs {"field": "<field>", "start": "<state>", "moves": {"<state>": {"<next state>": ["<required field>", …]}}}`];
  const moves = moveProblems(l, s.moves), seen = reachable(s), type = l.shape[s.field];
  return [
    ...moves,
    ...statesOf(s).filter((x) => !seen.has(x)).map((x) => `${here}: "${x}" can't be reached from "${s.start}"`),
    ...(type && !["text", "choice"].includes(type) ? [`${here}: ${s.field} should be a text or choice field`] : []),
  ];
}
function listProblems(key: string, m: unknown, lists: Lists, reads: Reads): string[] {
  const at = `model ${key}`, shape = lists(key);
  if (!shape) return [`${at}: "${key}" is not a list with a shape; declare its fields in utopia.lists or give it a starting item`];
  if (!isObj(m)) return [`${at}: must be an object`];
  const l: Listed = { key, at, shape, lists, reads };
  return [
    ...keyProblems(l, m),
    ...Object.entries(isObj(m.relations) ? m.relations : {}).flatMap(([f, r]) => relationProblems(l, f, r)),
    ...entries(m.unique).flatMap((u, i) => uniqueProblems(l, u, i)),
    ...(m.required === undefined ? [] : requiredProblems(l, m.required)),
    ...entries(m.checks).flatMap((c, i) => checkProblems(l, c, i)),
    ...stateProblems(l, m.states),
  ];
}

/** Problems with `utopia.model`, each saying what to change. `shapeOf` gives a list's fields; `reads` the /$row fields a rule's expression reads. */
export function modelProblems(model: unknown, lists: Lists, reads: Reads): string[] {
  if (!isObj(model)) return ['model must look like {"<list>": {"relations": …, "unique": …, "required": …, "checks": …, "states": …}}'];
  return Object.entries(model).flatMap(([key, m]) => listProblems(key, m, lists, reads));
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
