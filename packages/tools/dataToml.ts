// TOML 1.0: parser (with line-numbered errors and redefinition checks), serializer, and a comment-keeping formatter.
import { isObj, type Json } from "./dataLib";

type Tbl = Record<string, Json>;
const BARE = /^[A-Za-z0-9_-]+$/;
const DT = /^(\d{4}-\d{2}-\d{2})([Tt ](\d{2}:\d{2}:\d{2}(\.\d+)?)(Z|z|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}:\d{2}(\.\d+)?$/;

export function parseToml(src: string): Tbl {
  const s = String(src ?? "").replace(/^﻿/, "").replace(/\r\n/g, "\n"), len = s.length;
  let p = 0;
  const root: Tbl = {};
  const defined = new Set<object>(), inline = new Set<object>(), arrTables = new Set<object>(), dotted = new Set<object>();
  const fail = (m: string, q = p): never => { const b = s.slice(0, q).split("\n"); throw new Error(`TOML error at line ${b.length}, column ${b[b.length - 1].length + 1}: ${m}`); };
  const ws = () => { while (s[p] === " " || s[p] === "\t") p++; };
  const comment = () => { if (s[p] === "#") { while (p < len && s[p] !== "\n") { if (/[\x00-\x08\x0a-\x1f\x7f]/.test(s[p])) fail("control character in comment"); p++; } } };
  const eol = () => { ws(); comment(); if (p < len && s[p] !== "\n") fail(`unexpected "${s[p]}"`); p++; };
  const wsnl = () => { for (;;) { while (/[ \t\n]/.test(s[p] ?? "")) p++; if (s[p] === "#") comment(); else return; } };

  function str(): string {
    const q = s[p], multi = s.startsWith(q.repeat(3), p);
    p += multi ? 3 : 1;
    if (multi && s[p] === "\n") p++;
    let out = "";
    for (;;) {
      if (p >= len) fail("unterminated string");
      const c = s[p];
      if (multi && s.startsWith(q.repeat(3), p)) {
        let n = 3; while (s[p + n] === q && n < 5) n++; // up to two quotes may close the string
        out += q.repeat(n - 3); p += n; return out;
      }
      if (!multi && c === q) { p++; return out; }
      if (!multi && c === "\n") fail("newline in a single-line string");
      if (q === '"' && c === "\\") {
        const e = s[p + 1];
        if (multi && /[ \t\n]/.test(e)) { let r = p + 1; while (/[ \t]/.test(s[r])) r++; if (s[r] === "\n") { p = r; while (/[ \t\n]/.test(s[p] ?? "")) p++; continue; } }
        const m: Record<string, string> = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", e: "\x1b", '"': '"', "\\": "\\" };
        if (e in m) { out += m[e]; p += 2; continue; }
        if (e === "u" || e === "U") { const n = e === "u" ? 4 : 8, h = s.slice(p + 2, p + 2 + n); if (!new RegExp(`^[0-9a-fA-F]{${n}}$`).test(h)) fail("bad unicode escape"); const cp = parseInt(h, 16); if (cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000)) fail("invalid unicode scalar"); out += String.fromCodePoint(cp); p += 2 + n; continue; }
        fail(`invalid escape \\${e}`);
      }
      if (/[\x00-\x08\x0b-\x1f\x7f]/.test(c) && !(c === "\t")) fail("control character in string");
      out += c; p++;
    }
  }

  function key(): string[] {
    const parts: string[] = [];
    for (;;) {
      ws();
      if (s[p] === '"' || s[p] === "'") { if (s.startsWith(s[p].repeat(3), p)) fail("multi-line strings can't be keys"); parts.push(str()); }
      else { const st = p; while (/[A-Za-z0-9_-]/.test(s[p] ?? "")) p++; if (st === p) fail("expected a key"); parts.push(s.slice(st, p)); }
      ws();
      if (s[p] !== ".") return parts;
      p++;
    }
  }

  function value(): Json {
    const c = s[p];
    if (c === '"' || c === "'") return str();
    if (c === "[") {
      p++; const a: Json[] = [];
      for (;;) { wsnl(); if (s[p] === "]") { p++; return a; } a.push(value()); wsnl(); if (s[p] === ",") { p++; continue; } if (s[p] === "]") { p++; return a; } fail("expected , or ] in array"); }
    }
    if (c === "{") {
      p++; const t: Tbl = {};
      inline.add(t);
      ws();
      if (s[p] === "}") { p++; return t; }
      for (;;) { assign(t); ws(); if (s[p] === ",") { p++; ws(); if (s[p] === "}") fail("trailing comma in inline table"); continue; } if (s[p] === "}") { p++; return t; } fail("expected , or } in inline table"); }
    }
    const st = p;
    while (p < len && !/[,\]}\s#]/.test(s[p])) p++;
    let w = s.slice(st, p);
    if (/^\d{4}-\d{2}-\d{2}$/.test(w) && s[p] === " " && /^\d{2}:\d{2}/.test(s.slice(p + 1, p + 6))) { p++; while (p < len && !/[,\]}\s#]/.test(s[p])) p++; w = s.slice(st, p); }
    if (w === "true") return true;
    if (w === "false") return false;
    if (/^[+-]?(inf|nan)$/.test(w)) return w.endsWith("nan") ? NaN : w[0] === "-" ? -Infinity : Infinity;
    if (/^[+-]?(0|[1-9](_?\d)*)$/.test(w)) return Number(w.replace(/_/g, ""));
    if (/^0x[0-9a-fA-F](_?[0-9a-fA-F])*$/.test(w)) return parseInt(w.slice(2).replace(/_/g, ""), 16);
    if (/^0o[0-7](_?[0-7])*$/.test(w)) return parseInt(w.slice(2).replace(/_/g, ""), 8);
    if (/^0b[01](_?[01])*$/.test(w)) return parseInt(w.slice(2).replace(/_/g, ""), 2);
    if (/^[+-]?(0|[1-9](_?\d)*)(\.\d(_?\d)*)?([eE][+-]?\d(_?\d)*)?$/.test(w)) return Number(w.replace(/_/g, ""));
    if (DT.test(w)) { const [d, t] = w.split(/[Tt ]/); if (d.includes("-") && isNaN(Date.parse(d))) fail(`invalid date ${w}`, st); if (t && +t.slice(0, 2) > 23) fail(`invalid time ${w}`, st); return w.replace(" ", "T"); }
    return fail(w ? `invalid value "${w}"` : "expected a value", st);
  }

  function descend(t: Tbl, k: string, kp: number): Tbl {
    if (!(k in t)) { const n: Tbl = {}; t[k] = n; return n; }
    const v = t[k];
    if (Array.isArray(v) && arrTables.has(v)) return v[v.length - 1] as Tbl;
    if (!isObj(v)) fail(`key "${k}" is already a value`, kp);
    if (inline.has(v as object)) fail(`inline table "${k}" can't be extended`, kp);
    return v as Tbl;
  }

  function assign(t: Tbl) {
    const kp = p, ks = key();
    if (s[p] !== "=") fail("expected = after key");
    p++; ws();
    let cur = t;
    for (const k of ks.slice(0, -1)) {
      const exists = k in cur;
      cur = descend(cur, k, kp);
      if (exists && defined.has(cur) && !dotted.has(cur)) fail(`table "${k}" already defined`, kp);
      if (!exists) dotted.add(cur);
    }
    const last = ks[ks.length - 1];
    if (last in cur) fail(`duplicate key "${ks.join(".")}"`, kp);
    cur[last] = value();
  }

  let cur = root;
  for (;;) {
    wsnl();
    if (p >= len) break;
    if (s[p] === "[") {
      const kp = p, arr = s[p + 1] === "[";
      p += arr ? 2 : 1;
      const ks = key();
      if (s[p] !== "]" || (arr && s[p + 1] !== "]")) fail(`expected ${arr ? "]]" : "]"}`);
      p += arr ? 2 : 1;
      let t = root;
      for (const k of ks.slice(0, -1)) t = descend(t, k, kp);
      const last = ks[ks.length - 1];
      if (arr) {
        if (!(last in t)) { const a: Json[] = []; arrTables.add(a); t[last] = a; }
        const a = t[last];
        if (!Array.isArray(a) || !arrTables.has(a)) fail(`"${ks.join(".")}" is not an array of tables`, kp);
        const n: Tbl = {}; (a as Json[]).push(n); cur = n;
      } else {
        const existed = last in t;
        cur = descend(t, last, kp);
        if (Array.isArray(t[last])) fail(`"${ks.join(".")}" is an array of tables`, kp);
        if (existed && (defined.has(cur) || dotted.has(cur))) fail(`table "${ks.join(".")}" defined twice`, kp);
      }
      defined.add(cur);
      eol();
      continue;
    }
    assign(cur);
    eol();
  }
  return root;
}

const tkey = (k: string) => (BARE.test(k) ? k : JSON.stringify(k));
function tval(v: Json): string {
  if (v === null) throw new Error("TOML has no null; remove or replace null values");
  if (typeof v === "string") return DT.test(v) ? v : JSON.stringify(v).replace(/\\u007f/gi, "\\u007F");
  if (typeof v === "number") return Number.isNaN(v) ? "nan" : v === Infinity ? "inf" : v === -Infinity ? "-inf" : Number.isInteger(v) && Math.abs(v) >= 1e21 ? v.toExponential() : String(v);
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(tval).join(", ")}]`;
  return `{ ${Object.entries(v).map(([k, x]) => `${tkey(k)} = ${tval(x)}`).join(", ")} }`;
}

/** JSON object → TOML document. Tables become [sections], arrays of objects [[sections]]. */
export function toToml(v: Json): string {
  if (!isObj(v)) throw new Error("TOML needs an object at the top level");
  const out: string[] = [];
  const isTableArr = (x: Json) => Array.isArray(x) && x.length > 0 && x.every(isObj);
  const emit = (t: Tbl, path: string[], header: "" | "[]" | "[[]]") => {
    const simple = Object.entries(t).filter(([, x]) => !isObj(x) && !isTableArr(x));
    const subs = Object.entries(t).filter(([, x]) => isObj(x) || isTableArr(x));
    if (header && (simple.length || header === "[[]]" || !subs.length)) out.push("", header === "[]" ? `[${path.map(tkey).join(".")}]` : `[[${path.map(tkey).join(".")}]]`);
    for (const [k, x] of simple) out.push(`${tkey(k)} = ${tval(x)}`);
    for (const [k, x] of subs) {
      if (isObj(x)) emit(x, [...path, k], "[]");
      else for (const item of x as Tbl[]) emit(item, [...path, k], "[[]]");
    }
  };
  emit(v, [], "");
  return out.join("\n").replace(/^\n+/, "") + "\n";
}

/** Tidy TOML text line by line: spacing around =, table headers, blank line before tables, no trailing spaces. */
export function formatToml(src: string): string {
  const text = String(src ?? "").replace(/\r\n/g, "\n");
  parseToml(text);
  const out: string[] = [];
  let multi: string | null = null;
  for (const raw of text.split("\n")) {
    if (multi) { out.push(raw); if (raw.split(multi).length % 2 === 0) multi = null; continue; }
    let line = raw.trim();
    const h = /^\[\[?\s*([^\]]*?)\s*\]\]?(\s*#.*)?$/.exec(line);
    if (h && line.startsWith("[")) {
      const dbl = line.startsWith("[[");
      line = `${dbl ? "[[" : "["}${h[1].split(/\s*\.\s*/).join(".")}${dbl ? "]]" : "]"}${h[2] ? " " + h[2].trim() : ""}`;
      while (out.length && out[out.length - 1] === "") out.pop();
      if (out.length) out.push("");
    } else if (!line.startsWith("#")) {
      const m = /^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_\-. \t])+?)\s*=\s*(.*)$/.exec(line);
      if (m) line = `${m[1].split(/\s*\.\s*/).join(".")} = ${m[2]}`;
      for (const q of ['"""', "'''"]) if (line.split(q).length === 2) multi = q;
    }
    if (line === "" && out[out.length - 1] === "") continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  while (out.length && out[0] === "") out.shift();
  return out.join("\n") + "\n";
}
