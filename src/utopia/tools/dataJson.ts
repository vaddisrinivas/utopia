// JSON tools: format, validate, diff, flatten, JSONPath, gron, schema & TypeScript inference, conversions.
import { tool, type Check, type Field, type Inputs, type Out, type Tool } from "./kit";
import { isObj, jsonTable, markdownTable, objectsToTable, parseJson, sqlId, sqlLit, tableCsv, type Json } from "./dataLib";
import { mockRows } from "./dataCsv";
import { jsonToXml } from "./dataXml";
import { toToml } from "./dataToml";
import { toYaml } from "./dataYaml";

const JSON_IN: Field = { name: "json", label: "JSON", kind: "long" };
const jsonTool = (id: string, name: string, summary: string, extra: Field[], run: (v: Json, i: Inputs) => Out, tests: Check[]): Tool =>
  tool({ id, name, summary, group: "data", in: [JSON_IN, ...extra], run: (i) => run(parseJson(i.json), i), tests });
const INDENT: Record<string, string | number> = { "2 spaces": 2, "4 spaces": 4, tab: "\t" };
const IDENT = /^[A-Za-z_$][\w$]*$/;

/** Recursively sort object keys. */
const sortKeys = (v: Json): Json => (Array.isArray(v) ? v.map(sortKeys) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);

function flatten(v: Json, sep: string, arrays = true, pre = "", out: Record<string, Json> = {}): Record<string, Json> {
  const container = isObj(v) || (arrays && Array.isArray(v));
  if (!container || (pre && Object.keys(v as object).length === 0)) { out[pre] = v; return out; }
  for (const [k, x] of Object.entries(v as object)) flatten(x as Json, sep, arrays, pre ? `${pre}${sep}${k}` : k, out);
  return out;
}
function unflatten(o: Json, sep: string): Json {
  if (!isObj(o)) throw new Error("Expected an object of flat keys");
  const root: Record<string, Json> = {};
  for (const [key, v] of Object.entries(o)) {
    const parts = sep ? key.split(sep) : [key];
    let cur: Record<string, Json> = root;
    parts.forEach((p, k) => {
      if (k === parts.length - 1) { cur[p] = v; return; }
      if (!isObj(cur[p])) cur[p] = {};
      cur = cur[p] as Record<string, Json>;
    });
  }
  const arrays = (v: Json): Json => {
    if (!isObj(v)) return v;
    const ks = Object.keys(v), conv = Object.fromEntries(ks.map((k) => [k, arrays(v[k])]));
    return ks.length && ks.every((k, i) => k === String(i)) ? ks.map((k) => conv[k]) : conv;
  };
  return arrays(root);
}

/** RFC 6902-style structural diff. */
function diff(a: Json, b: Json, path = "", out: { path: string; op: string; from?: Json; to?: Json }[] = []) {
  const esc = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length) out.push({ path: `${path}/${i}`, op: "add", to: b[i] });
      else if (i >= b.length) out.push({ path: `${path}/${i}`, op: "remove", from: a[i] });
      else diff(a[i], b[i], `${path}/${i}`, out);
    }
  } else if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = `${path}/${esc(k)}`;
      if (!(k in b)) out.push({ path: p, op: "remove", from: a[k] });
      else if (!(k in a)) out.push({ path: p, op: "add", to: b[k] });
      else diff(a[k], b[k], p, out);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: path || "/", op: "replace", from: a, to: b });
  return out;
}

const gronPath = (p: (string | number)[]) => "json" + p.map((k) => (typeof k === "number" ? `[${k}]` : IDENT.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`)).join("");
function toGron(v: Json, p: (string | number)[] = [], out: string[] = []) {
  if (Array.isArray(v)) { out.push(`${gronPath(p)} = [];`); v.forEach((x, i) => toGron(x, [...p, i], out)); }
  else if (isObj(v)) { out.push(`${gronPath(p)} = {};`); for (const [k, x] of Object.entries(v)) toGron(x, [...p, k], out); }
  else out.push(`${gronPath(p)} = ${JSON.stringify(v)};`);
  return out;
}
function fromGron(text: string): Json {
  let root: Json = null, any = false;
  text.split(/\r?\n/).forEach((line, n) => {
    const l = line.trim();
    if (!l) return;
    const m = /^json((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\["(?:[^"\\]|\\.)*"\])*)\s*=\s*(.*?);?$/.exec(l);
    if (!m) throw new Error(`Line ${n + 1}: expected "json.path = value;"`);
    let value: Json;
    try { value = JSON.parse(m[2]); } catch { throw new Error(`Line ${n + 1}: bad value ${m[2]}`); }
    const keys = [...m[1].matchAll(/\.([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g)].map((x) => (x[1] ?? (x[2] !== undefined ? +x[2] : JSON.parse(x[3])))) as (string | number)[];
    if (!keys.length) { root = value; any = true; return; }
    if (!any) { root = typeof keys[0] === "number" ? [] : {}; any = true; }
    let cur = root as Record<string | number, Json>;
    keys.forEach((k, i) => {
      if (i === keys.length - 1) { cur[k] = value; return; }
      if (cur[k] === null || typeof cur[k] !== "object") cur[k] = typeof keys[i + 1] === "number" ? [] : {};
      cur = cur[k] as Record<string | number, Json>;
    });
  });
  return root;
}

// ---- shape inference (JSON Schema and TypeScript share it) ----
type Shape = { types: Set<string>; props?: Map<string, Shape>; req?: Set<string>; items?: Shape; format?: string | null };
const FORMATS: [string, RegExp][] = [["date-time", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/], ["date", /^\d{4}-\d{2}-\d{2}$/], ["email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/], ["uri", /^[a-z][a-z0-9+.-]*:\/\/\S+$/i], ["uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i], ["ipv4", /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/]];
function shape(v: Json): Shape {
  if (v === null) return { types: new Set(["null"]) };
  if (Array.isArray(v)) return { types: new Set(["array"]), items: v.length ? v.map(shape).reduce(merge) : undefined };
  if (isObj(v)) return { types: new Set(["object"]), props: new Map(Object.entries(v).map(([k, x]) => [k, shape(x)])), req: new Set(Object.keys(v)) };
  if (typeof v === "number") return { types: new Set([Number.isInteger(v) ? "integer" : "number"]) };
  if (typeof v === "string") return { types: new Set(["string"]), format: FORMATS.find(([, re]) => re.test(v))?.[0] ?? null };
  return { types: new Set(["boolean"]) };
}
function merge(a: Shape, b: Shape): Shape {
  const types = new Set([...a.types, ...b.types]);
  if (types.has("number")) types.delete("integer");
  const s: Shape = { types };
  if (a.props || b.props) {
    s.props = new Map(a.props ?? []);
    for (const [k, v] of b.props ?? []) s.props.set(k, s.props.has(k) ? merge(s.props.get(k)!, v) : v);
    s.req = a.req && b.req ? new Set([...a.req].filter((k) => b.req!.has(k))) : new Set(a.req ?? b.req);
  }
  if (a.items || b.items) s.items = a.items && b.items ? merge(a.items, b.items) : a.items ?? b.items;
  if (a.format !== undefined || b.format !== undefined) s.format = a.format === undefined ? b.format : b.format === undefined ? a.format : a.format === b.format ? a.format : null;
  return s;
}
function toSchema(s: Shape): Record<string, Json> {
  const t = [...s.types], o: Record<string, Json> = { type: t.length === 1 ? t[0] : t };
  if (s.format) o.format = s.format;
  if (s.props) { o.properties = Object.fromEntries([...s.props].map(([k, v]) => [k, toSchema(v)])); const r = [...(s.req ?? [])]; if (r.length) o.required = r; }
  if (s.types.has("array")) o.items = s.items ? toSchema(s.items) : {};
  return o;
}

function toTypeScript(v: Json, rootName: string): string {
  const out: string[] = [], names = new Map<string, string>(), used = new Set<string>();
  const pascal = (k: string) => (k.replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string) => (c ? c.toUpperCase() : "")).replace(/^./, (c) => c.toUpperCase()).replace(/^(\d)/, "_$1") || "Item");
  const single = (k: string) => (/ies$/i.test(k) ? k.slice(0, -3) + "y" : /(ss|us)$/i.test(k) ? k : /s$/i.test(k) ? k.slice(0, -1) : k + "Item");
  const iface = (s: Shape, name: string): string => {
    const slot = out.length;
    out.push(""); // parent before the interfaces its fields create
    const body = [...s.props!].map(([k, p]) => `  ${IDENT.test(k) ? k : JSON.stringify(k)}${s.req?.has(k) ? "" : "?"}: ${type(p, k)};`).join("\n");
    if (names.has(body)) { out.splice(slot, 1); return names.get(body)!; }
    let n = pascal(name), i = 2;
    while (used.has(n)) n = `${pascal(name)}${i++}`;
    used.add(n); names.set(body, n);
    out[slot] = `export interface ${n} {\n${body}\n}`;
    return n;
  };
  const type = (s: Shape, name: string): string => {
    const parts = [...s.types].map((t) => {
      if (t === "integer" || t === "number") return "number";
      if (t === "object") return s.props && s.props.size ? iface(s, name) : "Record<string, unknown>";
      if (t === "array") { if (!s.items) return "unknown[]"; const it = type(s.items, single(name)); return /[|&]/.test(it) ? `(${it})[]` : `${it}[]`; }
      return t;
    });
    return [...new Set(parts)].sort((a, b) => +(a === "null") - +(b === "null")).join(" | ");
  };
  const top = type(shape(v), rootName);
  if (!isObj(v)) out.push(`export type ${pascal(rootName)} = ${top};`);
  return out.join("\n\n");
}

/** A tree view: ├─ key: value lines. */
function tree(v: Json, label = "root"): string {
  const lines: string[] = [];
  const show = (x: Json) => (Array.isArray(x) ? `[${x.length}]` : isObj(x) ? `{${Object.keys(x).length}}` : JSON.stringify(x));
  const walk = (x: Json, pre: string) => {
    const kids = Array.isArray(x) ? x.map((y, i) => [String(i), y] as const) : isObj(x) ? Object.entries(x) : [];
    kids.forEach(([k, y], i) => {
      const last = i === kids.length - 1;
      lines.push(`${pre}${last ? "└─ " : "├─ "}${k}${y !== null && typeof y === "object" ? " " : ": "}${show(y)}`);
      walk(y, pre + (last ? "   " : "│  "));
    });
  };
  lines.push(`${label} ${show(v)}`);
  walk(v, "");
  return lines.join("\n");
}

// ---- JSONPath (Goessner / RFC 9535 subset: names, wildcards, recursive descent, indexes, slices, unions, filters) ----
type Hit = { path: string; value: Json };
const norm = (base: string, k: string | number) => (typeof k === "number" ? `${base}[${k}]` : `${base}['${k.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`);
function jsonPath(root: Json, expr: string): Hit[] {
  const s = expr.trim();
  if (!s.startsWith("$")) throw new Error("A JSONPath starts with $");
  return segments(s.slice(1), [{ path: "$", value: root }], root);
}
function children(h: Hit): Hit[] { return Array.isArray(h.value) ? h.value.map((v, i) => ({ path: norm(h.path, i), value: v })) : isObj(h.value) ? Object.entries(h.value).map(([k, v]) => ({ path: norm(h.path, k), value: v })) : []; }
function descendants(h: Hit): Hit[] { return [h, ...children(h).flatMap(descendants)]; }
function closing(s: string, p: number) { let d = 0, q = ""; for (let i = p; i < s.length; i++) { const c = s[i]; if (q) { if (c === "\\") i++; else if (c === q) q = ""; continue; } if (c === "'" || c === '"') q = c; else if (c === "[" || c === "(") d++; else if (c === "]" || c === ")") { d--; if (!d) return i; } } throw new Error("JSONPath: unclosed bracket"); }
function splitTop(s: string) { const out: string[] = []; let d = 0, q = "", cur = ""; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { cur += c; if (c === "\\") cur += s[++i]; else if (c === q) q = ""; continue; } if (c === "'" || c === '"') q = c; if (c === "(" || c === "[") d++; if (c === ")" || c === "]") d--; if (c === "," && !d) { out.push(cur.trim()); cur = ""; } else cur += c; } out.push(cur.trim()); return out; }
function segments(rest: string, nodes: Hit[], root: Json): Hit[] {
  let p = 0;
  while (p < rest.length) {
    let deep = false;
    if (rest.startsWith("..", p)) { deep = true; p += 2; } else if (rest[p] === ".") p++;
    const pool = deep ? nodes.flatMap(descendants) : nodes;
    if (rest[p] === "[") {
      const e = closing(rest, p), sel = rest.slice(p + 1, e).trim();
      p = e + 1;
      nodes = pool.flatMap((h) => splitTop(sel).flatMap((one) => select(h, one, root)));
    } else {
      const m = /^(\*|[^.[\s]+)/.exec(rest.slice(p));
      if (!m) throw new Error(`JSONPath: can't read "${rest.slice(p)}"`);
      p += m[0].length;
      nodes = pool.flatMap((h) => (m[0] === "*" ? children(h) : isObj(h.value) && m[0] in h.value ? [{ path: norm(h.path, m[0]), value: h.value[m[0]] }] : []));
    }
  }
  return nodes;
}
function select(h: Hit, sel: string, root: Json): Hit[] {
  const v = h.value;
  if (sel === "*") return children(h);
  if (/^(['"]).*\1$/s.test(sel)) { const k = sel.slice(1, -1).replace(/\\(.)/g, "$1"); return isObj(v) && k in v ? [{ path: norm(h.path, k), value: v[k] }] : []; }
  if (/^-?\d+$/.test(sel)) { if (!Array.isArray(v)) return []; const i = +sel < 0 ? v.length + +sel : +sel; return i >= 0 && i < v.length ? [{ path: norm(h.path, i), value: v[i] }] : []; }
  const sl = /^(-?\d*)\s*:\s*(-?\d*)\s*(?::\s*(-?\d*))?$/.exec(sel);
  if (sl) {
    if (!Array.isArray(v)) return [];
    const n = v.length, step = sl[3] ? +sl[3] : 1;
    if (!step) return [];
    const nz = (x: string, d: number) => (x === "" ? d : +x < 0 ? Math.max(step > 0 ? 0 : -1, n + +x) : Math.min(step > 0 ? n : n - 1, +x));
    const out: Hit[] = [];
    if (step > 0) for (let i = nz(sl[1], 0); i < nz(sl[2], n); i += step) out.push({ path: norm(h.path, i), value: v[i] });
    else for (let i = nz(sl[1], n - 1); i > nz(sl[2], -1); i += step) out.push({ path: norm(h.path, i), value: v[i] });
    return out;
  }
  if (sel.startsWith("?")) {
    const body = sel.slice(1).trim().replace(/^\((.*)\)$/s, "$1");
    return children(h).filter((c) => truthy(filterEval(body, c.value, root)));
  }
  throw new Error(`JSONPath: unsupported selector [${sel}]`);
}
const NOTHING = Symbol("nothing");
type FV = Json | typeof NOTHING | RegExp;
const truthy = (v: FV) => v !== NOTHING && v !== false && v !== null && v !== 0 && v !== "";
function filterEval(src: string, cur: Json, root: Json): FV {
  const toks = src.match(/\s*(@|\$)((?:\.\.?[A-Za-z_$*][\w$-]*|\[[^\]]*\]|\.\*)*)|\s*(-?\d+(\.\d+)?([eE][-+]?\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\/(?:[^/\\]|\\.)+\/[a-z]*|==|!=|<=|>=|=~|&&|\|\||[<>!(),]|true|false|null|[A-Za-z_]\w*)/g)?.map((t) => t.trim()) ?? [];
  if (toks.join("").replace(/\s/g, "") !== src.replace(/\s/g, "")) throw new Error(`JSONPath: can't read filter "${src}"`);
  let i = 0;
  const peek = () => toks[i];
  const or = (): FV => { let a = and(); while (peek() === "||") { i++; const b = and(); a = truthy(a) || truthy(b); } return a; };
  const and = (): FV => { let a = cmp(); while (peek() === "&&") { i++; const b = cmp(); a = truthy(a) && truthy(b); } return a; };
  const cmp = (): FV => {
    const a = unary();
    const op = peek();
    if (!["==", "!=", "<", "<=", ">", ">=", "=~"].includes(op)) return a;
    i++;
    const b = unary();
    if (op === "=~") return typeof a === "string" && b instanceof RegExp && b.test(a);
    if (a === NOTHING || b === NOTHING) return op === "!=" ? a !== b : op === "==" ? a === b : false;
    const eq = JSON.stringify(a) === JSON.stringify(b);
    if (op === "==") return eq;
    if (op === "!=") return !eq;
    if (!((typeof a === "number" && typeof b === "number") || (typeof a === "string" && typeof b === "string"))) return false;
    return op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b;
  };
  const unary = (): FV => (peek() === "!" ? (i++, !truthy(unary())) : primary());
  const primary = (): FV => {
    const t = toks[i++];
    if (t === undefined) throw new Error("JSONPath: filter ended early");
    if (t === "(") { const v = or(); if (toks[i++] !== ")") throw new Error("JSONPath: missing )"); return v; }
    if (t[0] === "@" || t[0] === "$") { const hits = segments(t.slice(1), [{ path: "$", value: t[0] === "@" ? cur : root }], root); return hits.length ? hits[0].value : NOTHING; }
    if (t[0] === "'" || t[0] === '"') return t.slice(1, -1).replace(/\\(.)/g, "$1");
    if (t[0] === "/") { const e = t.lastIndexOf("/"); return new RegExp(t.slice(1, e), t.slice(e + 1)); }
    if (t === "true" || t === "false") return t === "true";
    if (t === "null") return null;
    if (/^-?\d/.test(t)) return Number(t);
    if (/^(length|count|match|search|value)$/.test(t) && toks[i] === "(") {
      i++;
      const args: FV[] = [];
      if (toks[i] !== ")") for (;;) { args.push(or()); if (toks[i] === ",") { i++; continue; } break; }
      if (toks[i++] !== ")") throw new Error("JSONPath: missing )");
      const [x, y] = args;
      if (t === "length") return typeof x === "string" ? [...x].length : Array.isArray(x) ? x.length : isObj(x) ? Object.keys(x).length : NOTHING;
      if (t === "count") return x === NOTHING ? 0 : 1;
      if (t === "value") return x;
      const re = y instanceof RegExp ? y.source : typeof y === "string" ? y : "";
      return typeof x === "string" && new RegExp(t === "match" ? `^(?:${re})$` : re, "u").test(x);
    }
    throw new Error(`JSONPath: unexpected "${t}" in filter`);
  };
  const v = or();
  if (i < toks.length) throw new Error(`JSONPath: unexpected "${toks[i]}" in filter`);
  return v;
}

const describe = (v: Json) => (Array.isArray(v) ? `array with ${v.length} item${v.length === 1 ? "" : "s"}` : isObj(v) ? `object with ${Object.keys(v).length} key${Object.keys(v).length === 1 ? "" : "s"}` : v === null ? "null" : typeof v);
const jsonl = (s: string): Json[] => String(s ?? "").split(/\r?\n/).map((l, n) => [l, n] as const).filter(([l]) => l.trim()).map(([l, n]) => { try { return JSON.parse(l); } catch (e) { throw new Error(`Line ${n + 1}: ${(e as Error).message}`); } });
const toCsvRows = (list: Json, flat: boolean) => { const arr = Array.isArray(list) ? list : [list]; return tableCsv(objectsToTable(flat ? arr.map((o) => (isObj(o) ? flatten(o, ".", false) : o)) : arr)); };
function insertSql(list: Json, table: string, create: boolean) {
  const t = jsonTable(list), name = sqlId(table || "data");
  return [...(create ? [`CREATE TABLE ${name} (${t.cols.map((c) => `${sqlId(c.name)} ${c.type}`).join(", ")});`] : []), ...t.rows.map((r) => `INSERT INTO ${name} (${t.cols.map((c) => sqlId(c.name)).join(", ")}) VALUES (${r.map(sqlLit).join(", ")});`)].join("\n");
}

export const tools: Tool[] = [
  tool({
    id: "data.json-diff", name: "JSON Diff", summary: "What changed between two JSON documents: each difference with its path, the old and the new value.", group: "data",
    in: [{ name: "a", label: "Original JSON", kind: "long" }, { name: "b", label: "Changed JSON", kind: "long" }],
    run: (i) => diff(parseJson(i.a), parseJson(i.b)),
    tests: [
      [{ a: '{"a":1,"b":{"c":[1,2]},"d":"x"}', b: '{"a":2,"b":{"c":[1]},"e":true}' }, [{ path: "/a", op: "replace", from: 1, to: 2 }, { path: "/b/c/1", op: "remove", from: 2 }, { path: "/d", op: "remove", from: "x" }, { path: "/e", op: "add", to: true }]],
      [{ a: "[1]", b: "[1]" }, []],
      [{ a: '{"a/b":1}', b: "5" }, [{ path: "/", op: "replace", from: { "a/b": 1 }, to: 5 }]],
    ],
  }),
  tool({
    id: "data.json-escape", name: "Escape Text as JSON String", summary: "Wrap any text as one JSON string literal (quotes, backslashes and control characters escaped).", group: "data",
    in: [{ name: "text", kind: "long" }], run: (i) => JSON.stringify(String(i.text ?? "")),
    tests: [[{ text: 'say "hi"\n\tC:\\x' }, '"say \\"hi\\"\\n\\tC:\\\\x"'], [{ text: "" }, '""']],
  }),
  jsonTool("data.json-flatten", "Flatten JSON", "Nested objects and arrays become one level of dotted keys.", [{ name: "separator", value: "." }], (v, i) => flatten(v, String(i.separator ?? ".") || "."), [
    [{ json: '{"a":{"b":1,"c":[10,{"d":2}]},"e":{},"f":null}' }, { "a.b": 1, "a.c.0": 10, "a.c.1.d": 2, e: {}, f: null }],
    [{ json: '{"a":{"b":1}}', separator: "/" }, { "a/b": 1 }],
  ]),
  jsonTool("data.json-format", "Format JSON", "Pretty-print JSON with consistent indentation.", [{ name: "indent", kind: "choice", options: Object.keys(INDENT), value: "2 spaces" }], (v, i) => JSON.stringify(v, null, INDENT[i.indent] ?? 2), [
    [{ json: '{"a":[1,2],"b":{}}' }, '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {}\n}'],
    [{ json: '{"a":1}', indent: "tab" }, '{\n\t"a": 1\n}'],
  ]),
  jsonTool("data.json-minify", "Minify JSON", "Strip all optional whitespace from JSON.", [], (v) => JSON.stringify(v), [[{ json: '{\n  "a": [1, 2],\n  "b": "x y"\n}' }, '{"a":[1,2],"b":"x y"}'], [{ json: '[ "é\\u0041", 1.0e2, {} ]' }, '["éA",100,{}]']]),
  jsonTool("data.json-paths", "List JSON Paths", "Every path in a JSON document, dotted (a.b.0), in document order.", [{ name: "leavesOnly", label: "Only values (skip objects and arrays)", kind: "bool" }], (v, i) => {
    const out: string[] = [];
    const walk = (x: Json, p: string) => { const box = x !== null && typeof x === "object"; if (p && (!i.leavesOnly || !box)) out.push(p); if (box) for (const [k, y] of Object.entries(x)) walk(y, p ? `${p}.${k}` : k); };
    walk(v, "");
    return out.join("\n");
  }, [[{ json: '{"a":{"b":[1,2]},"c":3}' }, "a\na.b\na.b.0\na.b.1\nc"], [{ json: '{"a":{"b":[1]}}', leavesOnly: true }, "a.b.0"]]),
  jsonTool("data.json-schema", "JSON Schema from Sample", "Infer a JSON Schema (2020-12) from sample JSON: array items are merged, required keys and string formats detected.", [], (v) => ({ $schema: "https://json-schema.org/draft/2020-12/schema", ...toSchema(shape(v)) }), [
    [{ json: '[{"id":1,"email":"a@b.co","tags":["x"],"score":1.5},{"id":2,"email":"c@d.io","tags":[],"score":2,"note":null}]' }, { $schema: "https://json-schema.org/draft/2020-12/schema", type: "array", items: { type: "object", properties: { id: { type: "integer" }, email: { type: "string", format: "email" }, tags: { type: "array", items: { type: "string" } }, score: { type: "number" }, note: { type: "null" } }, required: ["id", "email", "tags", "score"] } }],
    [{ json: '"2024-01-02"' }, { $schema: "https://json-schema.org/draft/2020-12/schema", type: "string", format: "date" }],
  ]),
  jsonTool("data.json-sort-keys", "Sort JSON Keys", "Pretty-print JSON with every object's keys in alphabetical order.", [], (v) => JSON.stringify(sortKeys(v), null, 2), [[{ json: '{"b":1,"a":{"d":[{"z":1,"y":2}],"c":0}}' }, '{\n  "a": {\n    "c": 0,\n    "d": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}'], [{ json: '[{"b":[{"d":1,"c":2}],"a":null}]' }, '[\n  {\n    "a": null,\n    "b": [\n      {\n        "c": 2,\n        "d": 1\n      }\n    ]\n  }\n]']]),
  jsonTool("data.json-to-csv", "JSON to CSV", "A JSON array of objects as CSV; nested objects become dotted columns.", [{ name: "flatten", label: "Flatten nested objects", kind: "bool", value: true }], (v, i) => toCsvRows(v, i.flatten !== false), [
    [{ json: '[{"a":1,"b":{"c":"x,y"}},{"a":2,"d":[1,2]}]' }, 'a,b.c,d\n1,"x,y",\n2,,"[1,2]"'],
    [{ json: '[{"a":{"b":1}}]', flatten: false }, 'a\n"{""b"":1}"'],
  ]),
  jsonTool("data.json-to-gron", "JSON to Greppable Lines", "One `json.path = value;` line per value (gron format), easy to search.", [], (v) => toGron(v).join("\n"), [
    [{ json: '{"a":[1,{"b c":true}],"d":null}' }, 'json = {};\njson.a = [];\njson.a[0] = 1;\njson.a[1] = {};\njson.a[1]["b c"] = true;\njson.d = null;'],
    [{ json: '[{"$x":1,"1a":2,"":3}]' }, 'json = [];\njson[0] = {};\njson[0].$x = 1;\njson[0]["1a"] = 2;\njson[0][""] = 3;'],
  ]),
  tool({
    id: "data.gron-to-json", name: "Greppable Lines to JSON", summary: "Rebuild JSON from gron assignment lines (even a filtered subset).", group: "data",
    in: [{ name: "gron", kind: "long" }], run: (i) => fromGron(String(i.gron ?? "")) as Out,
    tests: [
      [{ gron: 'json = {};\njson.a = [];\njson.a[0] = 1;\njson.a[1] = {};\njson.a[1]["b c"] = true;\njson.d = null;' }, { a: [1, { "b c": true }], d: null }],
      [{ gron: 'json.x.y[0] = "only";' }, { x: { y: ["only"] } }],
    ],
  }),
  jsonTool("data.json-to-jsonl", "JSON Array to JSON Lines", "One compact JSON value per line.", [], (v) => (Array.isArray(v) ? v : [v]).map((x) => JSON.stringify(x)).join("\n"), [[{ json: '[{"a":1}, [2], "x"]' }, '{"a":1}\n[2]\n"x"'], [{ json: '{"a":1}' }, '{"a":1}']]),
  jsonTool("data.json-to-markdown", "JSON Array to Markdown Table", "An array of objects as a Markdown table.", [], (v) => { const tb = objectsToTable(Array.isArray(v) ? v : [v]); return markdownTable(tb.head, tb.rows); }, [[{ json: '[{"a":1,"b":"x"},{"b":"y|z"}]' }, "| a | b |\n| --- | --- |\n| 1 | x |\n|  | y\\|z |"], [{ json: '[1, {"a":[1,2]}]' }, "| value | a |\n| --- | --- |\n| 1 |  |\n|  | [1,2] |"]]),
  tool({
    id: "data.json-unescape", name: "Unescape JSON String", summary: "Turn a JSON string literal back into plain text.", group: "data",
    in: [{ name: "json", label: "JSON string", kind: "long" }],
    run: (i) => { const s = String(i.json ?? "").trim(), v = parseJson(/^".*"$/s.test(s) ? s : `"${s}"`); if (typeof v !== "string") throw new Error("That's not a JSON string"); return v; },
    tests: [[{ json: '"say \\"hi\\"\\n\\u00e9"' }, 'say "hi"\né'], [{ json: "a\\tb" }, "a\tb"]],
  }),
  jsonTool("data.json-unflatten", "Unflatten JSON", "Dotted keys back into nested objects (numeric keys become arrays).", [{ name: "separator", value: "." }], (v, i) => unflatten(v, String(i.separator ?? ".") || ".") as Out, [
    [{ json: '{"a.b":1,"a.c.0":10,"a.c.1.d":2,"e":5}' }, { a: { b: 1, c: [10, { d: 2 }] }, e: 5 }],
    [{ json: '{"x_y":1}', separator: "_" }, { x: { y: 1 } }],
  ]),
  tool({
    id: "data.json-validate", name: "Validate JSON", summary: "Check whether text is valid JSON; errors point to the line and column.", group: "data", in: [JSON_IN],
    run: (i) => { try { return `Valid JSON: ${describe(parseJson(i.json))}`; } catch (e) { return (e as Error).message; } },
    tests: [[{ json: '{"a":[1,2],"b":3}' }, "Valid JSON: object with 2 keys"], [{ json: '{\n  "a": 1,\n}' }, (o) => /^Invalid JSON at line 3, column 1/.test(String(o))]],
  }),
  tool({
    id: "data.jsonl-to-csv", name: "JSON Lines to CSV", summary: "Newline-delimited JSON objects as CSV (nested objects flattened).", group: "data",
    in: [{ name: "jsonl", label: "JSON Lines", kind: "long" }], run: (i) => toCsvRows(jsonl(i.jsonl), true),
    tests: [[{ jsonl: '{"a":1,"b":{"c":2}}\n\n{"a":3,"d":"x"}\n' }, "a,b.c,d\n1,2,\n3,,x"], [{ jsonl: '{"x":[1,2]}' }, 'x\n"[1,2]"']],
  }),
  tool({
    id: "data.jsonl-to-json", name: "JSON Lines to JSON Array", summary: "NDJSON / JSON Lines into one JSON array.", group: "data",
    in: [{ name: "jsonl", label: "JSON Lines", kind: "long" }], run: (i) => jsonl(i.jsonl),
    tests: [[{ jsonl: '{"a":1}\n[2]\n"x"' }, [{ a: 1 }, [2], "x"]], [{ jsonl: "" }, []]],
  }),
  jsonTool("json-path", "JSONPath Tester", "Run a JSONPath query ($.store.book[?(@.price < 10)].title) and see the matches.", [{ name: "path", label: "JSONPath", value: "$..*" }, { name: "withPaths", label: "Show the path of each match", kind: "bool" }], (v, i) => {
    const hits = jsonPath(v, String(i.path ?? "$"));
    return i.withPaths ? hits.map((h) => ({ path: h.path, value: h.value })) : hits.map((h) => h.value);
  }, [
    [{ json: '{"store":{"book":[{"title":"A","price":8},{"title":"B","price":12},{"title":"C","price":5,"isbn":"x"}],"bike":{"price":19}}}', path: "$.store.book[?(@.price < 10)].title" }, ["A", "C"]],
    [{ json: '{"store":{"book":[{"price":8},{"price":12}],"bike":{"price":19}}}', path: "$..price" }, [8, 12, 19]],
    [{ json: '{"a":[0,1,2,3,4,5]}', path: "$.a[-2:]", withPaths: true }, [{ path: "$['a'][4]", value: 4 }, { path: "$['a'][5]", value: 5 }]],
    [{ json: '{"a":[0,1,2,3,4,5]}', path: "$.a[::2]" }, [0, 2, 4]],
    [{ json: '[{"n":"ann","t":["x"]},{"n":"bob"},{"n":"cy","t":[]}]', path: "$[?@.t && length(@.t) > 0 || @.n =~ /^b/].n" }, ["ann", "bob"]],
    [{ json: '{"a":{"b c":1,"d":2}}', path: "$.a['b c','d']" }, [1, 2]],
  ]),
  jsonTool("json-studio", "JSON Studio", "Format, minify, sort, inspect or convert JSON (YAML, TOML, XML, CSV, TypeScript) in one place.", [{ name: "action", kind: "choice", options: ["format", "minify", "sort keys", "stats", "to YAML", "to TOML", "to XML", "to CSV", "to TypeScript"], value: "format" }], (v, i) => {
    switch (i.action) {
      case "minify": return JSON.stringify(v);
      case "sort keys": return JSON.stringify(sortKeys(v), null, 2);
      case "to YAML": return toYaml(v);
      case "to TOML": return toToml(v);
      case "to XML": return jsonToXml(v);
      case "to CSV": return toCsvRows(v, true);
      case "to TypeScript": return toTypeScript(v, "Root");
      case "stats": {
        const c = { objects: 0, arrays: 0, strings: 0, numbers: 0, booleans: 0, nulls: 0, keys: 0, maxDepth: 0 };
        const walk = (x: Json, d: number) => { c.maxDepth = Math.max(c.maxDepth, d); if (Array.isArray(x)) { c.arrays++; x.forEach((y) => walk(y, d + 1)); } else if (isObj(x)) { c.objects++; c.keys += Object.keys(x).length; Object.values(x).forEach((y) => walk(y, d + 1)); } else if (x === null) c.nulls++; else c[`${typeof x}s` as "strings"]++; };
        walk(v, 0);
        return { ...c, bytes: new TextEncoder().encode(JSON.stringify(v)).length };
      }
      default: return JSON.stringify(v, null, 2);
    }
  }, [
    [{ json: '{"a":[1,"x",null,true],"b":{"c":1.5}}', action: "stats" }, { objects: 2, arrays: 1, strings: 1, numbers: 2, booleans: 1, nulls: 1, keys: 3, maxDepth: 2, bytes: 37 }],
    [{ json: '{"b":1,"a":2}', action: "sort keys" }, '{\n  "a": 2,\n  "b": 1\n}'],
    [{ json: '{"a":{"b":1}}', action: "to YAML" }, "a:\n  b: 1\n"],
  ]),
  jsonTool("json-to-sql", "JSON to SQL INSERT", "A JSON array of objects as SQL: CREATE TABLE plus one INSERT per row.", [{ name: "table", value: "data" }, { name: "create", label: "Include CREATE TABLE", kind: "bool", value: true }], (v, i) => insertSql(v, String(i.table ?? "data"), i.create !== false), [
    [{ json: '[{"id":1,"name":"O\'Neil","ok":true,"tags":["a"]},{"id":2,"score":1.5}]', table: "people" }, "CREATE TABLE people (id INTEGER, name TEXT, ok INTEGER, tags TEXT, score REAL);\nINSERT INTO people (id, name, ok, tags, score) VALUES (1, 'O''Neil', 1, '[\"a\"]', NULL);\nINSERT INTO people (id, name, ok, tags, score) VALUES (2, NULL, NULL, NULL, 1.5);"],
    [{ json: '[{"order":1}]', table: "my table", create: false }, 'INSERT INTO "my table" ("order") VALUES (1);'],
  ]),
  jsonTool("json-to-typescript", "JSON to TypeScript", "TypeScript interfaces that describe a JSON sample (optional and nullable fields detected).", [{ name: "name", label: "Root type name", value: "Root" }], (v, i) => toTypeScript(v, String(i.name ?? "Root") || "Root"), [
    [{ json: '{"id":1,"user":{"name":"A","email":null},"items":[{"sku":"x","qty":2},{"sku":"y"}],"tags":["a",1],"my-key":true}' }, "export interface Root {\n  id: number;\n  user: User;\n  items: Item[];\n  tags: (string | number)[];\n  \"my-key\": boolean;\n}\n\nexport interface User {\n  name: string;\n  email: null;\n}\n\nexport interface Item {\n  sku: string;\n  qty?: number;\n}"],
    [{ json: "[1, 2.5]", name: "scores" }, "export type Scores = number[];"],
  ]),
  jsonTool("json-viewer", "JSON Viewer", "Browse JSON as an indented tree with sizes of objects and arrays.", [], (v) => tree(v), [
    [{ json: '{"name":"x","tags":["a","b"],"n":{"k":1}}' }, 'root {3}\n├─ name: "x"\n├─ tags [2]\n│  ├─ 0: "a"\n│  └─ 1: "b"\n└─ n {1}\n   └─ k: 1'],
    [{ json: "5" }, "root 5"],
  ]),
  tool({
    id: "mock-data-generator", name: "Mock Data Generator", summary: "Realistic fake records as JSON from a list of fields (name:type).", group: "data",
    in: [{ name: "fields", kind: "long", value: "id:id, name:name, email:email, company:company, signup:date, plan:pick(free|pro|team)", hint: "name:type, e.g. price:float(1-99)" }, { name: "rows", kind: "number", value: 5 }, { name: "seed", kind: "number", hint: "optional, for repeatable data" }],
    run: (i) => { const m = mockRows(String(i.fields ?? ""), Number(i.rows ?? 5), i.seed); return m.rows.map((r) => Object.fromEntries(m.head.map((h, k) => [h, r[k]]))); },
    tests: [
      [{ fields: "id:id, on:pick(yes), n:int(3-3)", rows: 2 }, [{ id: 1, on: "yes", n: 3 }, { id: 2, on: "yes", n: 3 }]],
      [{ fields: "a:bool, b:datetime(2024-01-01..2024-01-02), c:ip", rows: 20, seed: 9 }, (o) => (o as Record<string, Json>[]).every((r) => typeof r.a === "boolean" && /^2024-01-0[12]T\d{2}:\d{2}:\d{2}Z$/.test(String(r.b)) && /^(\d{1,3}\.){3}\d{1,3}$/.test(String(r.c)))],
    ],
  }),
];
