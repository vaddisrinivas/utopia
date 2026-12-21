// Shared helpers for the data tools: CSV (RFC 4180), tables, type inference, stats, text diff, seeded randomness.
import { UserError } from "@utopia/util/say";
import { createTwoFilesPatch } from "diff";
export type Table = { head: string[]; rows: string[][] };
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export { csvCell, parseCsv, toCsv } from "@utopia/blocks/csvText";
import { parseCsv, toCsv } from "@utopia/blocks/csvText";

export function table(src: string, d = ","): Table {
  const [head, ...rows] = parseCsv(src, d);
  if (!head) throw new UserError("The CSV is empty");
  return { head, rows };
}
export const tableCsv = (t: Table, d = ",") => toCsv([t.head, ...t.rows], d);

/** Column index by name (or 1-based number). */
export function col(t: Table, name: unknown): number {
  const n = String(name ?? "").trim();
  let i = t.head.indexOf(n);
  if (i < 0) i = t.head.findIndex((h) => h.trim().toLowerCase() === n.toLowerCase());
  if (i < 0 && /^\d+$/.test(n) && +n >= 1 && +n <= t.head.length) i = +n - 1;
  if (i < 0) throw new UserError("{m}", { m: `No column "${n}". Columns: ${t.head.join(", ")}` });
  return i;
}
export const cols = (t: Table, names: unknown) => String(names ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((n) => col(t, n));
export const cell = (r: string[], i: number) => r[i] ?? "";

/** A number from a cell, or undefined. Accepts 1,234.5 style thousands separators. */
export function num(v: unknown): number | undefined {
  const s = String(v ?? "").trim();
  if (!s || !/^[-+]?(\d{1,3}(,\d{3})+|\d*)(\.\d*)?(e[-+]?\d+)?$/i.test(s) || s === "." || s === "-" || s === "+") return undefined;  // error-ok: a regex test or fixed label, not an error message
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

export type ColType = "integer" | "real" | "boolean" | "date" | "datetime" | "text" | "empty";
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isDateTime = (s: string) => /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s);
function cellType(s: string): ColType {
  const t = s.trim();
  if (!t) return "empty";
  if (/^[-+]?\d+$/.test(t) && Math.abs(+t) <= Number.MAX_SAFE_INTEGER) return "integer";
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return "real";
  if (/^(true|false)$/i.test(t)) return "boolean";
  if (isDate(t)) return "date";
  if (isDateTime(t)) return "datetime";
  return "text";
}
/** The narrowest type every non-empty value fits. */
export function colType(values: string[]): ColType {
  let ty: ColType = "empty";
  for (const v of values) {
    const c = cellType(v);
    if (c === "empty" || c === ty) continue;
    if (ty === "empty") ty = c;
    else if ((ty === "integer" && c === "real") || (ty === "real" && c === "integer")) ty = "real";
    else if ((ty === "date" && c === "datetime") || (ty === "datetime" && c === "date")) ty = "datetime";
    else return "text";
  }
  return ty;
}
export const column = (t: Table, i: number) => t.rows.map((r) => cell(r, i));

/** Value for JSON output: numbers and booleans become real values, empty cells null. */
export function typed(v: string, ty: ColType): Json {
  if (v.trim() === "") return ty === "text" ? v : null;
  if (ty === "integer" || ty === "real") return Number(v);
  if (ty === "boolean") return /^true$/i.test(v.trim());
  return v;
}

export function percentile(sorted: number[], p: number) {
  if (!sorted.length) return NaN;
  const k = (sorted.length - 1) * p, lo = Math.floor(k), hi = Math.ceil(k);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
}
export function stats(xs: number[]) {
  const n = xs.length, s = [...xs].sort((a, b) => a - b), mean = xs.reduce((a, b) => a + b, 0) / n;
  const ss = xs.reduce((a, x) => a + (x - mean) ** 2, 0);
  return { count: n, sum: round(xs.reduce((a, b) => a + b, 0)), mean: round(mean), stddev: n > 1 ? round(Math.sqrt(ss / (n - 1))) : 0, popStddev: round(Math.sqrt(ss / n)), variance: n > 1 ? round(ss / (n - 1)) : 0, popVariance: round(ss / n), min: s[0], max: s[n - 1], median: round(percentile(s, 0.5)), sorted: s };
}
/** Trim float noise (0.1+0.2) without hiding real precision. */
export const round = (x: number) => (Number.isFinite(x) ? +x.toPrecision(12) : x);

/** Markdown table with escaped pipes. */
export const markdownTable = (head: string[], rows: unknown[][]) => {
  const c = (v: unknown) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  return [`| ${head.map(c).join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${head.map((_, i) => c(r[i])).join(" | ")} |`)].join("\n");
};

/** Boxed, column-aligned text table. */
export function prettyTable(head: string[], rows: string[][]) {
  const w = head.map((h, i) => Math.max(len(h), ...rows.map((r) => len(cell(r, i)))));
  const line = (l: string, m: string, r: string) => l + w.map((n) => "─".repeat(n + 2)).join(m) + r;
  const row = (r: string[]) => "│" + w.map((n, i) => ` ${cell(r, i).replace(/\r?\n/g, " ")}${" ".repeat(n - len(cell(r, i)))} `).join("│") + "│";
  return [line("┌", "┬", "┐"), row(head), line("├", "┼", "┤"), ...rows.map(row), line("└", "┴", "┘")].join("\n");
}
const len = (s: string) => [...s.replace(/\r?\n/g, " ")].length;

/** Deterministic PRNG (mulberry32) so seeded tools are reproducible. */
export function rng(seed?: unknown) {
  if (typeof seed !== "number" || Number.isNaN(seed)) return Math.random;
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Unified diff of two texts (jsdiff), 3 lines of context. Empty string when equal. */
export function unifiedDiff(a: string, b: string, from = "a", to = "b", ctx = 3) {
  const nl = (s: string) => s.replace(/\n?$/, "\n");
  const p = createTwoFilesPatch(from, to, nl(a), nl(b), "", "", { context: ctx });
  return p.includes("\n@@") ? p.split("\n").slice(1).join("\n").replace(/\n$/, "") : "";
}

/** Read JSON with a helpful error. */
/** Offset of the first JSON syntax error in `t` (t.length when the input ends early), or -1 when it is valid.
 *  Engines word (and place) parse errors differently: V8 names a position, JavaScriptCore (Safari, iOS) does not. */
export function jsonErrorAt(t: string): number {
  let i = 0;
  const fail = (at = i): never => { throw at; }, ws = () => { while (" \t\n\r".includes(t[i] ?? "x")) i++; };
  const digits = () => { const s = i; while (t[i] >= "0" && t[i] <= "9") i++; if (i === s) fail(); };
  const lit = (w: string) => { for (const c of w) { if (t[i] !== c) fail(); i++; } };
  const str = () => {
    i++;
    for (;;) {
      const c = t[i];
      if (c === undefined) fail();
      if (c === '"') { i++; return; }
      if (c < " ") fail();
      if (c === "\\") {
        i++;
        if (t[i] === "u") { i++; for (let k = 0; k < 4; k++, i++) if (!/[0-9a-fA-F]/.test(t[i] ?? "")) fail(); continue; }
        if (!'"\\/bfnrt'.includes(t[i] ?? "x")) fail();
      }
      i++;
    }
  };
  const value = (): void => {
    ws();
    const c = t[i];
    if (c === "{") {
      i++; ws();
      if (t[i] === "}") { i++; return; }
      for (;;) {
        ws(); if (t[i] !== '"') fail(); str(); ws();
        if (t[i] !== ":") fail(); i++; value(); ws();
        if (t[i] === ",") { i++; continue; }
        if (t[i] === "}") { i++; return; }
        fail();
      }
    }
    if (c === "[") {
      i++; ws();
      if (t[i] === "]") { i++; return; }
      for (;;) { value(); ws(); if (t[i] === ",") { i++; continue; } if (t[i] === "]") { i++; return; } fail(); }
    }
    if (c === '"') return str();
    if (c === "t") return lit("true");
    if (c === "f") return lit("false");
    if (c === "n") return lit("null");
    if (c === "-" || (c >= "0" && c <= "9")) {
      if (c === "-") i++;
      if (t[i] === "0") i++; else digits();
      if (t[i] === ".") { i++; digits(); }
      if (t[i] === "e" || t[i] === "E") { i++; if (t[i] === "+" || t[i] === "-") i++; digits(); }
      return;
    }
    fail();
  };
  try { value(); ws(); return i < t.length ? i : -1; } catch (e) { if (typeof e === "number") return Math.min(e, t.length); return -1; }
}
export function parseJson(s: unknown): Json {
  const t = String(s ?? "").replace(/^﻿/, "");
  try { return JSON.parse(t); } catch (e) {
    const m = /position (\d+)/.exec(String((e as Error).message)), p = m ? +m[1] : jsonErrorAt(t);
    if (p < 0) throw new UserError("Invalid JSON: {a0}", { a0: (e as Error).message });
    const before = t.slice(0, p).split("\n");
    throw new UserError("Invalid JSON at line {a0}, column {a1}: {a2}", { a0: before.length, a1: before[before.length - 1].length + 1, a2: (e as Error).message.replace(/ in JSON at position \d+.*$/, "") });
  }
}
export const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);

/** Array of objects → table (union of keys in first-seen order); nested values JSON-encoded. */
export function objectsToTable(list: Json[]): Table {
  if (!Array.isArray(list)) throw new UserError("Expected a JSON array of objects");
  const head: string[] = [], seen = new Set<string>();
  const rows = list.map((o) => (isObj(o) ? o : { value: o }));
  for (const o of rows) for (const k of Object.keys(o)) if (!seen.has(k)) seen.add(k), head.push(k);
  return { head, rows: rows.map((o) => head.map((k) => (o[k] === undefined || o[k] === null ? "" : typeof o[k] === "object" ? JSON.stringify(o[k]) : String(o[k])))) };
}

/** Table → array of objects with inferred value types. */
export function tableToObjects(t: Table): Record<string, Json>[] {
  const types = t.head.map((_, i) => colType(column(t, i)));
  return t.rows.map((r) => Object.fromEntries(t.head.map((h, i) => [h, typed(cell(r, i), types[i])])));
}

/** SQL string/number literal. */
export const sqlLit = (v: unknown): string => (v === null || v === undefined ? "NULL" : typeof v === "number" ? (Number.isFinite(v) ? String(v) : "NULL") : typeof v === "boolean" ? (v ? "1" : "0") : v instanceof Uint8Array ? `x'${Array.from(v, (x) => x.toString(16).padStart(2, "0")).join("")}'` : `'${String(typeof v === "object" ? JSON.stringify(v) : v).replace(/'/g, "''")}'`);
/** Quote an identifier when needed. */
export const sqlId = (s: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !SQL_WORDS.has(s.toUpperCase()) ? s : `"${s.replace(/"/g, '""')}"`);
const SQL_WORDS = new Set("ADD ALL ALTER AND AS ASC BETWEEN BY CASE CHECK COLUMN CREATE DEFAULT DELETE DESC DISTINCT DROP ELSE END EXISTS FROM GROUP HAVING IN INDEX INSERT INTO IS JOIN KEY LIKE LIMIT NOT NULL OFFSET ON OR ORDER PRIMARY REFERENCES SELECT SET TABLE THEN TO UNION UNIQUE UPDATE VALUES WHEN WHERE".split(" "));

export type SqlCol = { name: string; type: "INTEGER" | "REAL" | "TEXT" };
const SQL_TYPE = { integer: "INTEGER", real: "REAL", boolean: "INTEGER" } as Record<string, SqlCol["type"]>;
/** CSV table → SQL columns with inferred types and typed values (empty cells → NULL). */
export function typedTable(t: Table): { cols: SqlCol[]; rows: (number | string | null)[][] } {
  const types = t.head.map((_, i) => colType(column(t, i)));
  return {
    cols: t.head.map((name, i) => ({ name, type: SQL_TYPE[types[i]] ?? "TEXT" })),
    rows: t.rows.map((r) => t.head.map((_, i) => { const v = cell(r, i); if (v.trim() === "") return null; return types[i] === "integer" || types[i] === "real" ? Number(v) : types[i] === "boolean" ? (/^true$/i.test(v.trim()) ? 1 : 0) : v; })),
  };
}
/** JSON array of objects → SQL columns and typed values (nested values as JSON text, booleans as 0/1). */
export function jsonTable(list: Json): { cols: SqlCol[]; rows: (number | string | null)[][] } {
  if (isObj(list)) list = [list];
  if (!Array.isArray(list) || !list.length) throw new UserError("Expected a non-empty JSON array of objects");
  const objs = list.map((o) => (isObj(o) ? o : { value: o })), names: string[] = [];
  for (const o of objs) for (const k of Object.keys(o)) if (!names.includes(k)) names.push(k);
  const cols = names.map((name): SqlCol => {
    const vs = objs.map((o) => o[name]).filter((v) => v !== null && v !== undefined);
    return { name, type: vs.length && vs.every((v) => typeof v === "boolean" || (typeof v === "number" && Number.isInteger(v))) ? "INTEGER" : vs.length && vs.every((v) => typeof v === "number" || typeof v === "boolean") ? "REAL" : "TEXT" };
  });
  return { cols, rows: objs.map((o) => names.map((k) => { const v = o[k]; return v === null || v === undefined ? null : typeof v === "boolean" ? +v : typeof v === "number" ? v : typeof v === "string" ? v : JSON.stringify(v); })) };
}
