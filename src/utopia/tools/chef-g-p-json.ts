/* eslint-disable @typescript-eslint/no-explicit-any */
import { b64, hex, str, utf8, type Tool } from "./kit";
import { rng } from "./image-core";
import { concat, decode, encode, FORMATS, mk, OUTS } from "./chef-g-p-lib";
import { jq, toJson } from "./chef-g-p-jq";
import { jsonata, stringify } from "./chef-g-p-jsonata";

// JSON tools: beautify, CSV, JSONPath, jq, JSONata, mock data, PHP serialization, Protocol Buffers.

type V = any;
const parseJson = (s: unknown) => { try { return JSON.parse(String(s ?? "")); } catch (e) { throw new Error(`Invalid JSON: ${(e as Error).message}`); } };
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

// ---------- JSON reformatting that keeps number text and duplicate keys ----------
type J = { t: "o"; e: [string, J][] } | { t: "a"; e: J[] } | { t: "v"; raw: string };
function parseRaw(s: string): J {
  let i = 0;
  const ws = () => { while (/\s/.test(s[i] ?? "")) i++; };
  const err = (): never => { throw new Error(`Invalid JSON at position ${i}`); };
  const strTok = () => { const m = s.slice(i).match(/^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/) ?? err(); i += m[0].length; return m[0]; };
  const val = (): J => {
    ws();
    if (s[i] === "{") { i++; const e: [string, J][] = []; ws(); if (s[i] === "}") { i++; return { t: "o", e }; } for (;;) { ws(); const k = strTok(); ws(); if (s[i++] !== ":") err(); e.push([k, val()]); ws(); if (s[i] === ",") { i++; continue; } if (s[i++] === "}") return { t: "o", e }; err(); } }
    if (s[i] === "[") { i++; const e: J[] = []; ws(); if (s[i] === "]") { i++; return { t: "a", e }; } for (;;) { e.push(val()); ws(); if (s[i] === ",") { i++; continue; } if (s[i++] === "]") return { t: "a", e }; err(); } }
    if (s[i] === '"') return { t: "v", raw: strTok() };
    const m = s.slice(i).match(/^(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/) ?? err();
    i += m[0].length; return { t: "v", raw: m[0] };
  };
  const v = val(); ws();
  if (i < s.length) err();
  return v;
}
function emitRaw(j: J, ind: string, sort: boolean, depth = 0): string {
  if (j.t === "v") return j.raw;
  const pad = ind ? "\n" + ind.repeat(depth + 1) : "", end = ind ? "\n" + ind.repeat(depth) : "", sep = ind ? ": " : ":";
  if (j.t === "a") return j.e.length ? `[${j.e.map((x) => pad + emitRaw(x, ind, sort, depth + 1)).join(",")}${end}]` : "[]";
  const e = sort ? [...j.e].sort((a, b) => (JSON.parse(a[0]) < JSON.parse(b[0]) ? -1 : JSON.parse(a[0]) > JSON.parse(b[0]) ? 1 : 0)) : j.e;
  return e.length ? `{${e.map(([k, v]) => pad + k + sep + emitRaw(v, ind, sort, depth + 1)).join(",")}${end}}` : "{}";
}

// ---------- CSV ----------
const flatten = (v: V, pre = "", out: Record<string, V> = {}) => {
  if (v && typeof v === "object" && (Array.isArray(v) ? v.length : Object.keys(v).length)) for (const [k, x] of Object.entries(v)) flatten(x, pre ? `${pre}.${k}` : k, out);
  else out[pre] = v;
  return out;
};
const cell = (v: V, d: string) => { const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /["\r\n]/.test(s) || s.includes(d) ? `"${s.replace(/"/g, '""')}"` : s; };

// ---------- JSONPath ----------
type Sel = { k: "name"; n: string } | { k: "wild" } | { k: "idx"; i: number } | { k: "slice"; s: number | null; e: number | null; st: number } | { k: "filter"; f: (v: V, root: V) => boolean };
type Seg = { desc: boolean; sels: Sel[] };
function closeAt(s: string, i: number, open: string, close: string) { // index of the matching close bracket
  for (let d = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"') { i++; while (i < s.length && s[i] !== c) i += s[i] === "\\" ? 2 : 1; continue; }
    if (c === "/" && /[~=(,!&|]\s*$/.test(s.slice(0, i))) { i++; while (i < s.length && s[i] !== "/") i += s[i] === "\\" ? 2 : 1; continue; }
    if (c === open || c === "(") d++;
    else if (c === close || c === ")") { d--; if (!d) return i; }
  }
  throw new Error(`Unbalanced ${open} in path`);
}
function splitTop(s: string) { const out: string[] = []; let d = 0, q = "", last = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === "\\") i++; else if (c === q) q = ""; } else if (c === "'" || c === '"') q = c; else if ("([".includes(c)) d++; else if (")]".includes(c)) d--; else if (c === "," && !d) { out.push(s.slice(last, i)); last = i + 1; } } out.push(s.slice(last)); return out.map((x) => x.trim()); }
const unquote = (q: string) => (q[0] === '"' ? JSON.parse(q) : JSON.parse(`"${q.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`));
function parsePath(p: string): Seg[] {
  const s = p.trim().startsWith("$") ? p.trim() : `$${/^[.[]/.test(p.trim()) ? "" : "."}${p.trim()}`, segs: Seg[] = [];
  let i = 1;
  while (i < s.length) {
    let desc = false;
    if (s.startsWith("..", i)) { desc = true; i += 2; } else if (s[i] === ".") i++; else if (s[i] !== "[") throw new Error(`Unexpected "${s[i]}" at position ${i} of the path`);
    if (s[i] === "[") {
      const e = closeAt(s, i, "[", "]");
      segs.push({ desc, sels: splitTop(s.slice(i + 1, e)).map(selector) }); i = e + 1;
    } else {
      const m = s.slice(i).match(/^(\*|[^.[\]\s()]+)/);
      if (!m) throw new Error(`Expected a name at position ${i} of the path`);
      segs.push({ desc, sels: [m[0] === "*" ? { k: "wild" } : { k: "name", n: m[0] }] }); i += m[0].length;
    }
  }
  return segs;
}
function selector(t: string): Sel {
  let m: RegExpMatchArray | null;
  if (t === "*") return { k: "wild" };
  if (/^-?\d+$/.test(t)) return { k: "idx", i: +t };
  if ((m = t.match(/^(-?\d*)\s*:\s*(-?\d*)(?:\s*:\s*(-?\d*))?$/))) return { k: "slice", s: m[1] ? +m[1] : null, e: m[2] ? +m[2] : null, st: m[3] ? +m[3] : 1 };
  if (/^('.*'|".*")$/s.test(t)) return { k: "name", n: unquote(t) };
  if (t[0] === "?") return { k: "filter", f: filterExpr(t.slice(1).trim().replace(/^\((.*)\)$/s, "$1")) };
  return { k: "name", n: t };
}
const kids = (v: V): V[] => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const allDesc = (v: V, out: V[] = []) => { out.push(v); for (const c of kids(v)) allDesc(c, out); return out; };
export function jsonPath(root: V, path: string, start: V = root): V[] {
  let nodes = [start];
  for (const seg of parsePath(path)) {
    const next: V[] = [];
    for (const n0 of nodes) for (const n of seg.desc ? allDesc(n0) : [n0]) for (const sel of seg.sels) {
      if (sel.k === "name") { if (n && typeof n === "object" && !Array.isArray(n) && own(n, sel.n)) next.push(n[sel.n]); }
      else if (sel.k === "wild") next.push(...kids(n));
      else if (sel.k === "filter") next.push(...kids(n).filter((c) => sel.f(c, root)));
      else if (Array.isArray(n)) {
        if (sel.k === "idx") { const j = sel.i < 0 ? n.length + sel.i : sel.i; if (j >= 0 && j < n.length) next.push(n[j]); continue; }
        const len = n.length, st = sel.st, norm = (x: number) => (x < 0 ? Math.max(len + x, st > 0 ? 0 : -1) : Math.min(x, st > 0 ? len : len - 1));
        if (!st) continue;
        const a = sel.s === null ? (st > 0 ? 0 : len - 1) : norm(sel.s), b = sel.e === null ? (st > 0 ? len : -1) : norm(sel.e);
        for (let j = a; st > 0 ? j < b : j > b; j += st) next.push(n[j]);
      }
    }
    nodes = next;
  }
  return nodes;
}
// Filter expressions: || && ! comparisons, =~ /regex/, paths (@ and $), literals, length() count() match() search() value().
function filterExpr(src: string): (v: V, root: V) => boolean {
  type Tok = { t: string; v?: any };
  const ts: Tok[] = [];
  for (let i = 0; i < src.length; ) {
    const r = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = r.match(/^\s+/))) { i += m[0].length; continue; }
    if (r[0] === "@" || r[0] === "$") { let j = i + 1; for (;;) { if (src.startsWith("..", j)) j += 2; else if (src[j] === ".") j++; else if (src[j] === "[") { j = closeAt(src, j, "[", "]") + 1; continue; } else break; const n = src.slice(j).match(/^(\*|[A-Za-z0-9_$\-\u0080-￿]+)/); if (n) j += n[0].length; } ts.push({ t: "path", v: { rel: r[0] === "@", p: "$" + src.slice(i + 1, j) } }); i = j; continue; }
    if ((m = r.match(/^(-?\d+(\.\d+)?([eE][+-]?\d+)?)/))) { ts.push({ t: "lit", v: +m[0] }); i += m[0].length; continue; }
    if ((m = r.match(/^('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/))) { ts.push({ t: "lit", v: unquote(m[0]) }); i += m[0].length; continue; }
    if (r[0] === "/" && ts[ts.length - 1]?.v === "=~") { const mm = r.match(/^\/((?:[^/\\]|\\.)*)\/([a-z]*)/)!; ts.push({ t: "lit", v: new RegExp(mm[1], mm[2]) }); i += mm[0].length; continue; }
    if ((m = r.match(/^(true|false|null)\b/))) { ts.push({ t: "lit", v: JSON.parse(m[0]) }); i += m[0].length; continue; }
    if ((m = r.match(/^(length|count|match|search|value)\s*\(/))) { ts.push({ t: "fn", v: m[1] }); i += m[0].length; continue; }
    if ((m = r.match(/^(\|\||&&|==|!=|<=|>=|=~|[<>!(),])/))) { ts.push({ t: m[0], v: m[0] }); i += m[0].length; continue; }
    throw new Error(`Cannot read filter expression near "${r}"`);
  }
  let k = 0;
  type E = (v: V, root: V) => V;
  const NOTHING = Symbol("nothing");
  const single = (x: V) => (x && typeof x === "object" && "nodes" in x ? (x.nodes.length === 1 ? x.nodes[0] : NOTHING) : x);
  const truthy = (x: V) => (x && typeof x === "object" && "nodes" in x ? x.nodes.length > 0 : x !== NOTHING && x !== false && x !== null && x !== undefined);
  const eq = (a: V, b: V) => a === b || (a !== NOTHING && b !== NOTHING && typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));
  const or = (): E => { let l = and(); while (ts[k]?.t === "||") { k++; const a = l, b = and(); l = (v, r) => truthy(a(v, r)) || truthy(b(v, r)); } return l; };
  const and = (): E => { let l = not(); while (ts[k]?.t === "&&") { k++; const a = l, b = not(); l = (v, r) => truthy(a(v, r)) && truthy(b(v, r)); } return l; };
  const not = (): E => { if (ts[k]?.t === "!") { k++; const a = not(); return (v, r) => !truthy(a(v, r)); } return cmp(); };
  const cmp = (): E => {
    const l = prim(), op = ts[k]?.t;
    if (!["==", "!=", "<", "<=", ">", ">=", "=~"].includes(op)) return l;
    k++; const r = prim();
    return (v, root) => {
      const a = single(l(v, root)), b = single(r(v, root));
      if (op === "=~") return typeof a === "string" && b instanceof RegExp && b.test(a);
      if (op === "==") return eq(a, b);
      if (op === "!=") return !eq(a, b);
      if (op.length === 2 && eq(a, b) && a !== NOTHING) return true;
      if (!((typeof a === "number" && typeof b === "number") || (typeof a === "string" && typeof b === "string"))) return false;
      return op[0] === "<" ? a < b : a > b;
    };
  };
  const prim = (): E => {
    const t = ts[k++];
    if (!t) throw new Error("Filter expression ended early");
    if (t.t === "lit") return () => t.v;
    if (t.t === "path") return (v, root) => ({ nodes: jsonPath(root, t.v.p, t.v.rel ? v : root) });
    if (t.t === "(") { const e = or(); if (ts[k++]?.t !== ")") throw new Error("Missing ) in filter"); return e; }
    if (t.t === "fn") {
      const args: E[] = [];
      if (ts[k]?.t !== ")") do args.push(or()); while (ts[k]?.t === "," && ++k);
      if (ts[k++]?.t !== ")") throw new Error("Missing ) after function arguments");
      return (v, root) => {
        const a = args.map((f) => f(v, root));
        if (t.v === "count") return a[0]?.nodes?.length ?? NOTHING;
        const x = single(a[0]);
        if (t.v === "value") return x;
        if (t.v === "length") return typeof x === "string" ? [...x].length : Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : NOTHING;
        const re = single(a[1]);
        return typeof x === "string" && typeof re === "string" && new RegExp(t.v === "match" ? `^(?:${re})$` : re, "u").test(x);
      };
    }
    throw new Error(`Unexpected "${t.v ?? t.t}" in filter`);
  };
  const e = or();
  if (k < ts.length) throw new Error(`Unexpected "${ts[k].v ?? ts[k].t}" in filter`);
  return (v, root) => truthy(e(v, root));
}

// ---------- mock data ----------
const FIRST = "James Mary Robert Patricia John Jennifer Michael Linda David Elizabeth William Barbara Richard Susan Joseph Jessica Thomas Sarah Charles Karen Priya Wei Aisha Mateo Yuki Olga Kwame Sofia Ahmed Lucia".split(" ");
const LAST = "Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Wilson Anderson Thomas Taylor Moore Jackson Martin Lee Patel Chen Okafor Rossi Tanaka Ivanova Mensah Silva Khan Novak".split(" ");
const CITY = "London Paris Tokyo New York Lagos Mumbai Sydney Toronto Berlin Madrid Seoul Cairo Lima Oslo Nairobi Dublin Austin Kyoto Lisbon Prague".split(/ (?=[A-Z])/);
const COUNTRY = "United Kingdom,France,Japan,United States,Nigeria,India,Australia,Canada,Germany,Spain,South Korea,Egypt,Peru,Norway,Kenya,Ireland,Brazil,Portugal,Czechia,Mexico".split(",");
const WORDS = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");
const COMPANY = "Acme,Globex,Initech,Umbrella,Stark,Wayne,Hooli,Vandelay,Wonka,Cyberdyne,Soylent,Tyrell".split(",");
const MOCK_TEMPLATE = '{\n  "id": "{{index}}",\n  "name": "{{name}}",\n  "email": "{{email}}",\n  "age": "{{int 18 80}}",\n  "active": "{{bool}}",\n  "city": "{{city}}",\n  "joined": "{{date 2015-01-01 2025-12-31}}"\n}';
function mockGen(seed: number) {
  const r = rng(seed), int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const words = (n: number) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
  const sentence = () => { const s = words(int(6, 12)); return s[0].toUpperCase() + s.slice(1) + "."; };
  return (token: string, index: number, ctx: Record<string, string>): V => {
    const [name, ...a] = token.trim().split(/\s+/);
    switch (name) {
      case "index": return index;
      case "uuid": { const h = Array.from({ length: 16 }, () => int(0, 255)); h[6] = (h[6] & 15) | 64; h[8] = (h[8] & 63) | 128; const x = hex(Uint8Array.from(h)); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`; }
      case "firstName": return (ctx.first = pick(FIRST));
      case "lastName": return (ctx.last = pick(LAST));
      case "name": ctx.first = pick(FIRST); ctx.last = pick(LAST); return `${ctx.first} ${ctx.last}`;
      case "email": return `${(ctx.first ?? pick(FIRST)).toLowerCase()}.${(ctx.last ?? pick(LAST)).toLowerCase()}${int(1, 99)}@example.${pick(["com", "org", "net"])}`;
      case "username": return `${pick(FIRST).toLowerCase()}${pick(["_", ".", ""])}${pick(WORDS)}${int(1, 999)}`;
      case "int": return int(+(a[0] ?? 0), +(a[1] ?? 100));
      case "float": { const d = +(a[2] ?? 2); return +(+(a[0] ?? 0) + r() * (+(a[1] ?? 1) - +(a[0] ?? 0))).toFixed(d); }
      case "bool": return r() < 0.5;
      case "date": { const from = Date.parse(a[0] ?? "2000-01-01"), to = Date.parse(a[1] ?? "2030-12-31"); return new Date(from + Math.floor(r() * (to - from) / 864e5) * 864e5).toISOString().slice(0, 10); }
      case "datetime": { const from = Date.parse(a[0] ?? "2000-01-01"), to = Date.parse(a[1] ?? "2030-12-31"); return new Date(from + Math.floor(r() * (to - from) / 1000) * 1000).toISOString(); }
      case "word": return pick(WORDS);
      case "words": return words(+(a[0] ?? 3));
      case "sentence": return sentence();
      case "paragraph": return Array.from({ length: int(3, 6) }, sentence).join(" ");
      case "city": return pick(CITY);
      case "country": return pick(COUNTRY);
      case "company": return `${pick(COMPANY)} ${pick(["Inc", "Ltd", "LLC", "Group", "Labs"])}`;
      case "phone": return `+1-${int(201, 989)}-555-${String(int(0, 9999)).padStart(4, "0")}`;
      case "color": return "#" + hex(Uint8Array.from({ length: 3 }, () => int(0, 255)));
      case "url": return `https://${pick(COMPANY).toLowerCase()}.example.com/${pick(WORDS)}`;
      case "ip": return Array.from({ length: 4 }, () => int(1, 254)).join(".");
      case "oneOf": return pick(a.join(" ").split("|"));
      default: throw new Error(`Unknown placeholder {{${name}}}`);
    }
  };
}
function mock(template: V, count: number, seed: number) {
  const gen = mockGen(seed);
  const fill = (v: V, i: number, ctx: Record<string, string>): V => {
    if (typeof v === "string") { const whole = v.match(/^\{\{([^}]+)\}\}$/); return whole ? gen(whole[1], i, ctx) : v.replace(/\{\{([^}]+)\}\}/g, (_, t: string) => String(gen(t, i, ctx))); }
    if (Array.isArray(v)) return v.map((x) => fill(x, i, ctx));
    if (v && typeof v === "object") { const o: Record<string, V> = {}; for (const [k, x] of Object.entries(v)) o[k] = fill(x, i, ctx); return o; }
    return v;
  };
  return Array.from({ length: count }, (_, i) => fill(template, i + 1, {}));
}

// ---------- PHP serialization ----------
function phpUnserialize(b: Uint8Array): V {
  let i = 0;
  const err = (m = "Malformed data"): never => { throw new Error(`${m} at byte ${i}`); };
  const until = (c: string) => { const j = b.indexOf(c.charCodeAt(0), i); if (j < 0) err(`Expected "${c}"`); const s = str(b.subarray(i, j)); i = j + 1; return s; };
  const expect = (c: string) => { if (b[i++] !== c.charCodeAt(0)) err(`Expected "${c}"`); };
  const strBody = () => { const n = +until(":"); expect('"'); const s = str(b.subarray(i, i + n)); i += n; expect('"'); return s; };
  const clean = (k: V) => (typeof k === "string" ? k.replace(/^\u0000(\*|[^\u0000]+)\u0000/, "") : k);
  const entries = (n: number) => { expect("{"); const e: [V, V][] = []; for (let k = 0; k < n; k++) e.push([val(), val()]); expect("}"); return e; };
  const val = (): V => {
    const t = String.fromCharCode(b[i]); i += 2;
    switch (t) {
      case "N": i--; expect(";"); return null;
      case "b": return until(";") === "1";
      case "i": return Number(until(";"));
      case "d": { const s = until(";"); return s === "INF" ? Infinity : s === "-INF" ? -Infinity : s === "NAN" ? NaN : Number(s); }
      case "s": { const s = strBody(); expect(";"); return s; }
      case "E": { const s = strBody(); expect(";"); return s; }
      case "r": case "R": return `(reference to value #${until(";")})`;
      case "a": { const e = entries(+until(":")); return e.every(([k], j) => k === j) ? e.map(([, v]) => v) : Object.fromEntries(e.map(([k, v]) => [String(k), v])); }
      case "O": { const cls = strBody(); expect(":"); const e = entries(+until(":")); return { __class: cls, ...Object.fromEntries(e.map(([k, v]) => [clean(k), v])) }; }
      case "C": { const cls = strBody(); expect(":"); const n = +until(":"); expect("{"); const data = str(b.subarray(i, i + n)); i += n; expect("}"); return { __class: cls, __serialized: data }; }
      default: return err(`Unknown type "${t}"`);
    }
  };
  const v = val();
  if (i < b.length) err("Trailing data");
  return v;
}
function phpSerialize(v: V, objAsClass: boolean): string {
  const s = (x: string) => `s:${utf8(x).length}:"${x}";`;
  const key = (k: string) => (/^(0|-?[1-9]\d*)$/.test(k) && Math.abs(+k) <= Number.MAX_SAFE_INTEGER ? `i:${k};` : s(k));
  if (v === null || v === undefined) return "N;";
  if (typeof v === "boolean") return `b:${v ? 1 : 0};`;
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? `i:${v};` : `d:${isNaN(v) ? "NAN" : v === Infinity ? "INF" : v === -Infinity ? "-INF" : String(v).replace("e+", "E+").replace("e-", "E-")};`;
  if (typeof v === "string") return s(v);
  if (Array.isArray(v)) return `a:${v.length}:{${v.map((x, i) => `i:${i};${phpSerialize(x, objAsClass)}`).join("")}}`;
  const e = Object.entries(v).filter(([k]) => !(objAsClass && k === "__class"));
  const body = e.map(([k, x]) => (objAsClass ? s(k) : key(k)) + phpSerialize(x, objAsClass)).join("");
  return objAsClass ? `O:${utf8(String(v.__class ?? "stdClass")).length}:"${v.__class ?? "stdClass"}":${e.length}:{${body}}` : `a:${e.length}:{${body}}`;
}

// ---------- Protocol Buffers ----------
const readVarint = (b: Uint8Array, p: { i: number }) => { let r = 0n, s = 0n; for (;;) { if (p.i >= b.length || s > 63n) throw new Error("Truncated varint"); const x = b[p.i++]; r |= BigInt(x & 127) << s; s += 7n; if (!(x & 128)) return r; } };
const varint = (n: bigint) => { const o: number[] = []; let v = BigInt.asUintN(64, n); do { const x = Number(v & 127n); v >>= 7n; o.push(v ? x | 128 : x); } while (v); return Uint8Array.from(o); };
const num = (n: bigint) => (n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString());
type Raw = { f: number; w: number; v: bigint | Uint8Array };
function rawFields(b: Uint8Array): Raw[] {
  const p = { i: 0 }, out: Raw[] = [];
  while (p.i < b.length) {
    const tag = readVarint(b, p), f = Number(tag >> 3n), w = Number(tag & 7n);
    if (f < 1 || f > 536870911) throw new Error("Invalid field number");
    if (w === 0) out.push({ f, w, v: readVarint(b, p) });
    else if (w === 1 || w === 5) { const n = w === 1 ? 8 : 4; if (p.i + n > b.length) throw new Error("Truncated fixed field"); out.push({ f, w, v: b.slice(p.i, (p.i += n)) }); }
    else if (w === 2) { const n = Number(readVarint(b, p)); if (p.i + n > b.length) throw new Error("Truncated length-delimited field"); out.push({ f, w, v: b.slice(p.i, (p.i += n)) }); }
    else throw new Error(`Unsupported wire type ${w}`);
  }
  return out;
}
const fixedInt = (b: Uint8Array) => { let r = 0n; for (let k = b.length - 1; k >= 0; k--) r = (r << 8n) | BigInt(b[k]); return r; };
const printable = (b: Uint8Array) => { try { const s = new TextDecoder("utf-8", { fatal: true }).decode(b); return /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/.test(s) ? s : null; } catch { return null; } };
const addField = (o: Record<string, V>, k: string, v: V, repeated = false) => { if (own(o, k)) o[k] = Array.isArray(o[k]) && (repeated || (o[k] as any).rep) ? [...o[k], v] : Object.assign([o[k], v], { rep: true }); else o[k] = repeated ? [v] : v; };
function schemaless(b: Uint8Array): Record<string, V> {
  const o: Record<string, V> = {};
  for (const { f, w, v } of rawFields(b)) {
    let val: V;
    if (w === 0) val = num(v as bigint);
    else if (w === 1 || w === 5) val = num(fixedInt(v as Uint8Array));
    else { const bytes = v as Uint8Array, s = printable(bytes); if (s !== null && bytes.length) val = s; else { try { val = bytes.length ? schemaless(bytes) : ""; } catch { val = hex(bytes); } } }
    addField(o, String(f), val);
  }
  return JSON.parse(JSON.stringify(o));
}
type PField = { name: string; num: number; type: string; label: string; packed?: boolean; map?: [string, string] };
type Proto = { syntax: string; messages: Map<string, PField[]>; enums: Map<string, Record<string, number>>; order: string[] };
export function parseProto(src: string): Proto {
  const ts = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, " ").match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_][\w.]*|-?\d+|[{}=;[\]<>,()]/g) ?? [];
  const P: Proto = { syntax: "proto2", messages: new Map(), enums: new Map(), order: [] };
  let k = 0;
  const next = () => ts[k++] ?? (() => { throw new Error("Unexpected end of .proto"); })(), expect = (t: string) => { if (next() !== t) throw new Error(`Expected "${t}" in .proto near "${ts[k - 1]}"`); };
  const skipStmt = () => { let d = 0; for (;;) { const t = next(); if (t === "{") d++; else if (t === "}") { if (!--d) return; } else if (t === ";" && !d) return; } };
  const opts = () => { const o: Record<string, string> = {}; if (ts[k] === "[") { k++; while (ts[k] !== "]") { const n = next().replace(/[()]/g, ""); if (n === ",") continue; expect("="); o[n] = next(); } k++; } return o; };
  function enumBody(name: string) { expect("{"); const e: Record<string, number> = {}; while (ts[k] !== "}") { const n = next(); if (n === "option" || n === "reserved") { k--; skipStmt(); continue; } expect("="); e[n] = +next(); opts(); expect(";"); } k++; P.enums.set(name, e); }
  function message(name: string) {
    const fields: PField[] = [];
    P.messages.set(name, fields); P.order.push(name);
    expect("{");
    while (ts[k] !== "}") {
      const t = next();
      if (t === ";") continue;
      if (t === "message") { message(`${name}.${next()}`); continue; }
      if (t === "enum") { enumBody(`${name}.${next()}`); continue; }
      if (t === "oneof") { next(); expect("{"); while (ts[k] !== "}") { if (ts[k] === "option") { skipStmt(); continue; } const type = next(), fn = next(); expect("="); fields.push({ name: fn, num: +next(), type, label: "optional" }); opts(); expect(";"); } k++; continue; }
      if (["option", "reserved", "extensions", "extend"].includes(t)) { k--; skipStmt(); continue; }
      if (t === "map") { expect("<"); const kt = next(); expect(","); const vt = next(); expect(">"); const fn = next(); expect("="); fields.push({ name: fn, num: +next(), type: "map", label: "repeated", map: [kt, vt] }); opts(); expect(";"); continue; }
      const label = ["repeated", "optional", "required"].includes(t) ? t : "", type = label ? next() : t, fn = next();
      if (fn === "=" || !fn) throw new Error(`Cannot read field near "${type}"`);
      expect("="); const n = +next(), o = opts(); expect(";");
      fields.push({ name: fn, num: n, type, label: label || "optional", packed: o.packed ? o.packed === "true" : label === "repeated" && P.syntax === "proto3" ? true : undefined });
    }
    k++;
  }
  while (k < ts.length) {
    const t = next();
    if (t === "syntax" || t === "edition") { expect("="); P.syntax = next().slice(1, -1); expect(";"); }
    else if (t === "message") message(next());
    else if (t === "enum") enumBody(next());
    else if (t === ";") continue;
    else { k--; skipStmt(); }
  }
  if (!P.order.length) throw new Error("No message definitions found in the .proto schema");
  return P;
}
const resolve = (P: Proto, scope: string, type: string, kind: "messages" | "enums") => {
  const t = type.replace(/^\./, ""), parts = scope.split(".");
  for (let i = parts.length; i >= 0; i--) { const n = [...parts.slice(0, i), t].join("."); if (P[kind].has(n)) return n; }
  return [...P[kind].keys()].find((n) => n.endsWith("." + t)) ?? null;
};
const SCALAR_WIRE: Record<string, number> = { int32: 0, int64: 0, uint32: 0, uint64: 0, sint32: 0, sint64: 0, bool: 0, enum: 0, fixed64: 1, sfixed64: 1, double: 1, fixed32: 5, sfixed32: 5, float: 5, string: 2, bytes: 2 };
function scalarOut(type: string, w: number, v: bigint | Uint8Array, P: Proto, scope: string): V {
  const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  switch (type) {
    case "int32": return Number(BigInt.asIntN(32, v as bigint));
    case "int64": return num(BigInt.asIntN(64, v as bigint));
    case "uint32": return Number(BigInt.asUintN(32, v as bigint));
    case "uint64": return num(v as bigint);
    case "sint32": case "sint64": { const n = v as bigint; return num((n >> 1n) ^ -(n & 1n)); }
    case "bool": return v !== 0n;
    case "fixed32": return dv(v as Uint8Array).getUint32(0, true);
    case "sfixed32": return dv(v as Uint8Array).getInt32(0, true);
    case "float": return dv(v as Uint8Array).getFloat32(0, true);
    case "fixed64": return num(dv(v as Uint8Array).getBigUint64(0, true));
    case "sfixed64": return num(dv(v as Uint8Array).getBigInt64(0, true));
    case "double": return dv(v as Uint8Array).getFloat64(0, true);
    case "string": return str(v as Uint8Array);
    case "bytes": return b64(v as Uint8Array);
  }
  const en = resolve(P, scope, type, "enums");
  if (en && w === 0) { const n = Number(BigInt.asIntN(32, v as bigint)); return Object.keys(P.enums.get(en)!).find((key) => P.enums.get(en)![key] === n) ?? n; }
  const msg = resolve(P, scope, type, "messages");
  if (msg && w === 2) return decodeWith(v as Uint8Array, P, msg);
  throw new Error(`Field type ${type} does not match wire type ${w}`);
}
function unpack(type: string, b: Uint8Array): (bigint | Uint8Array)[] {
  const w = SCALAR_WIRE[type] ?? 0, out: (bigint | Uint8Array)[] = [], p = { i: 0 };
  while (p.i < b.length) out.push(w === 0 ? readVarint(b, p) : b.slice(p.i, (p.i += w === 1 ? 8 : 4)));
  return out;
}
function decodeWith(b: Uint8Array, P: Proto, msg: string): Record<string, V> {
  const fields = P.messages.get(msg)!, o: Record<string, V> = {};
  for (const { f, w, v } of rawFields(b)) {
    const fd = fields.find((x) => x.num === f);
    if (!fd) { addField(o, String(f), w === 0 ? num(v as bigint) : w === 2 ? (printable(v as Uint8Array) ?? hex(v as Uint8Array)) : num(fixedInt(v as Uint8Array))); continue; }
    if (fd.map) {
      const e: Record<number, V> = {};
      for (const r of rawFields(v as Uint8Array)) e[r.f] = scalarOut(r.f === 1 ? fd.map[0] : fd.map[1], r.w, r.v, P, msg);
      o[fd.name] = { ...(o[fd.name] ?? {}), [String(e[1] ?? "")]: e[2] ?? null };
      continue;
    }
    const isPacked = w === 2 && fd.label === "repeated" && (SCALAR_WIRE[fd.type] ?? (resolve(P, msg, fd.type, "enums") ? 0 : 2)) !== 2;
    for (const item of isPacked ? unpack(fd.type, v as Uint8Array) : [v]) addField(o, fd.name, scalarOut(fd.type, isPacked ? SCALAR_WIRE[fd.type] ?? 0 : w, item, P, msg), fd.label === "repeated");
  }
  return JSON.parse(JSON.stringify(o));
}
function encodeWith(obj: V, P: Proto, msg: string): Uint8Array {
  const fields = P.messages.get(msg) ?? (() => { throw new Error(`Unknown message ${msg}`); })(), parts: Uint8Array[] = [];
  const tag = (n: number, w: number) => varint(BigInt((n << 3) | w));
  const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  const scalar = (type: string, v: V): [number, Uint8Array] => {
    const fixed = (n: number, set: (d: DataView) => void) => { const b = new Uint8Array(n); set(new DataView(b.buffer)); return b; };
    const int = () => { if (typeof v === "boolean") return BigInt(v); if (typeof v === "number" && !Number.isInteger(v)) throw new Error(`${type} needs an integer, got ${v}`); return BigInt(v); };
    switch (type) {
      case "int32": case "int64": case "uint32": case "uint64": return [0, varint(int())];
      case "sint32": case "sint64": { const n = int(); return [0, varint(n >= 0n ? n << 1n : (-n << 1n) - 1n)]; }
      case "bool": return [0, varint(v ? 1n : 0n)];
      case "fixed32": return [5, fixed(4, (d) => d.setUint32(0, Number(v), true))];
      case "sfixed32": return [5, fixed(4, (d) => d.setInt32(0, Number(v), true))];
      case "float": return [5, fixed(4, (d) => d.setFloat32(0, Number(v), true))];
      case "fixed64": return [1, fixed(8, (d) => d.setBigUint64(0, BigInt(v), true))];
      case "sfixed64": return [1, fixed(8, (d) => d.setBigInt64(0, BigInt(v), true))];
      case "double": return [1, fixed(8, (d) => d.setFloat64(0, Number(v), true))];
      case "string": { const b = utf8(String(v)); return [2, concat(varint(BigInt(b.length)), b)]; }
      case "bytes": { const b = decode(String(v), "Base64"); return [2, concat(varint(BigInt(b.length)), b)]; }
    }
    const en = resolve(P, msg, type, "enums");
    if (en) { const e = P.enums.get(en)!, n = typeof v === "string" ? e[v] : Number(v); if (n === undefined) throw new Error(`Unknown ${type} value ${v}`); return [0, varint(BigInt(n))]; }
    const m = resolve(P, msg, type, "messages");
    if (!m) throw new Error(`Unknown type ${type}`);
    const b = encodeWith(v, P, m); return [2, concat(varint(BigInt(b.length)), b)];
  };
  for (const fd of [...fields].sort((a, b) => a.num - b.num)) {
    const v = own(obj, fd.name) ? obj[fd.name] : own(obj, camel(fd.name)) ? obj[camel(fd.name)] : undefined;
    if (v === undefined || v === null) continue;
    if (fd.map) {
      for (const [mk2, mv] of Object.entries(v)) { const [, kb] = scalar(fd.map[0], fd.map[0] === "string" ? mk2 : fd.map[0] === "bool" ? mk2 === "true" : Number(mk2)), [vw, vb] = scalar(fd.map[1], mv), e = concat(tag(1, SCALAR_WIRE[fd.map[0]]), kb, tag(2, vw), vb); parts.push(tag(fd.num, 2), varint(BigInt(e.length)), e); }
      continue;
    }
    if (fd.label === "repeated") {
      if (!Array.isArray(v)) throw new Error(`${fd.name} is repeated: give an array`);
      const wire = SCALAR_WIRE[fd.type] ?? (resolve(P, msg, fd.type, "enums") ? 0 : 2);
      if (fd.packed && wire !== 2) { if (v.length) { const body = concat(...v.map((x) => scalar(fd.type, x)[1])); parts.push(tag(fd.num, 2), varint(BigInt(body.length)), body); } continue; }
      for (const x of v) { const [w, b] = scalar(fd.type, x); parts.push(tag(fd.num, w), b); }
      continue;
    }
    const [w, b] = scalar(fd.type, v); parts.push(tag(fd.num, w), b);
  }
  return concat(...parts);
}
const pickMsg = (P: Proto, name: unknown) => { const n = String(name ?? "").trim(); if (!n) return P.order[0]; const r = resolve(P, "", n, "messages"); if (!r) throw new Error(`No message named ${n}. Found: ${P.order.join(", ")}`); return r; };

// ---------- fixtures ----------
const STORE = { store: { book: [{ category: "reference", author: "Nigel Rees", title: "Sayings of the Century", price: 8.95 }, { category: "fiction", author: "Evelyn Waugh", title: "Sword of Honour", price: 12.99 }, { category: "fiction", author: "Herman Melville", title: "Moby Dick", isbn: "0-553-21311-3", price: 8.99 }, { category: "fiction", author: "J. R. R. Tolkien", title: "The Lord of the Rings", isbn: "0-395-19395-8", price: 22.99 }], bicycle: { color: "red", price: 19.95 } } };
const STORE_JSON = JSON.stringify(STORE);
const INVOICE = JSON.stringify({ Account: { "Account Name": "Firefly", Order: [{ OrderID: "order103", Product: [{ "Product Name": "Bowler Hat", Price: 34.45, Quantity: 2 }, { "Product Name": "Trilby hat", Price: 21.67, Quantity: 1 }] }, { OrderID: "order104", Product: [{ "Product Name": "Bowler Hat", Price: 34.45, Quantity: 4 }, { "Product Name": "Cloak", Price: 107.99, Quantity: 1 }] }] } });
const PROTO = 'syntax = "proto3";\nmessage Test1 { int32 a = 1; }\nmessage Test2 { string b = 2; }\nmessage Test3 { Test1 c = 3; }\nmessage Test4 { repeated int32 d = 4; }';
const PROTO2 = 'syntax = "proto3";\nmessage Person {\n  string name = 1;\n  sint32 delta = 2;\n  repeated string tags = 3;\n  Kind kind = 4;\n  map<string, int32> scores = 5;\n  double ratio = 6;\n  bytes blob = 7;\n  enum Kind { UNKNOWN = 0; ADMIN = 1; USER = 2; }\n}';

const outFmt = { name: "outputFormat", label: "Output format", kind: "choice" as const, options: OUTS.filter((o) => o !== "UTF-8"), value: "Hex" };

export const tools: Tool[] = [
  mk({
    id: "jsonbeautify", name: "JSON Beautify", summary: "Pretty-print JSON with your choice of indent, optionally sorting keys; numbers keep their exact text.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab", "Minify"], value: "2 spaces" }, { name: "sortKeys", label: "Sort keys", kind: "bool", value: false }],
    run: (i) => emitRaw(parseRaw(String(i.json ?? "").trim()), ({ "2 spaces": "  ", "4 spaces": "    ", Tab: "\t", Minify: "" } as Record<string, string>)[String(i.indent)], !!i.sortKeys),
    tests: [[{ json: '{"b":[1,{"c":12345678901234567890}],"a":{}}', sortKeys: true }, '{\n  "a": {},\n  "b": [\n    1,\n    {\n      "c": 12345678901234567890\n    }\n  ]\n}'], [{ json: ' [ 1 , "x" ] ', indent: "Minify" }, '[1,"x"]'], [{ json: '{"a":[]}', indent: "Tab" }, '{\n\t"a": []\n}']],
  }),
  mk({
    id: "jsonto-csv", name: "JSON to CSV", summary: "Turn an array of JSON objects (or arrays) into CSV, with a header row from all keys.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "delimiter", value: "," }, { name: "rowDelimiter", label: "Row delimiter", kind: "choice", options: ["\\n", "\\r\\n"], value: "\\n" }, { name: "flatten", label: "Flatten nested objects (a.b)", kind: "bool", value: false }],
    run: (i) => {
      const d = String(i.delimiter || ","), nl = i.rowDelimiter === "\\r\\n" ? "\r\n" : "\n";
      let data = parseJson(i.json);
      if (!Array.isArray(data)) data = [data];
      if (data.every(Array.isArray)) return data.map((r: V[]) => r.map((c) => cell(c, d)).join(d)).join(nl);
      const rows = data.map((r: V) => (r && typeof r === "object" ? (i.flatten ? flatten(r) : r) : { value: r }));
      const keys: string[] = [];
      for (const r of rows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
      return [keys.map((k) => cell(k, d)).join(d), ...rows.map((r: V) => keys.map((k) => cell(r[k], d)).join(d))].join(nl);
    },
    tests: [[{ json: '[{"a":1,"b":"x,y"},{"a":2,"c":true,"b":"say \\"hi\\""}]' }, 'a,b,c\n1,"x,y",\n2,"say ""hi""",true'], [{ json: '[{"u":{"n":"Al","tags":["x"]}}]', flatten: true }, "u.n,u.tags.0\nAl,x"], [{ json: "[[1,2],[3,null]]", delimiter: ";" }, "1;2\n3;"]],
  }),
  mk({
    id: "jpath-expression", name: "JSONPath Expression", summary: "Query JSON with JSONPath ($.store.book[?(@.price < 10)].title) and get the matches.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "path", label: "JSONPath", value: "$..*" }],
    run: (i) => JSON.stringify(jsonPath(parseJson(i.json), String(i.path)), null, 2),
    tests: [
      [{ json: STORE_JSON, path: "$.store.book[*].author" }, '[\n  "Nigel Rees",\n  "Evelyn Waugh",\n  "Herman Melville",\n  "J. R. R. Tolkien"\n]'],
      [{ json: STORE_JSON, path: "$..book[?(@.price<10)].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Sayings of the Century","Moby Dick"]'],
      [{ json: STORE_JSON, path: "$..book[?(@.isbn)].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Moby Dick","The Lord of the Rings"]'],
      [{ json: STORE_JSON, path: "$..book[-1:].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["The Lord of the Rings"]'],
      [{ json: STORE_JSON, path: "$.store..price" }, (o) => JSON.stringify(JSON.parse(String(o))) === "[8.95,12.99,8.99,22.99,19.95]"],
      [{ json: STORE_JSON, path: "$..book[?(@.author =~ /tolkien/i || @.category == 'reference')]['title','price']" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Sayings of the Century",8.95,"The Lord of the Rings",22.99]'],
      [{ json: "[0,1,2,3,4,5]", path: "$[::-2]" }, (o) => JSON.stringify(JSON.parse(String(o))) === "[5,3,1]"],
    ],
  }),
  mk({
    id: "jq", name: "jq", summary: "Run a jq program on JSON: filters, pipes, map/select, paths, assignment, regex, reduce and user functions.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "program", label: "jq program", kind: "long", value: "." }, { name: "raw", label: "Raw string output (-r)", kind: "bool", value: false }, { name: "compact", label: "Compact output (-c)", kind: "bool", value: false }],
    run: (i) => jq(String(i.program || "."), parseJson(i.json)).map((v) => (i.raw && typeof v === "string" ? v : toJson(v, i.compact ? 0 : 2))).join("\n"),
    tests: [
      [{ json: STORE_JSON, program: '[.store.book[] | select(.price < 10) | .title]', compact: true }, '["Sayings of the Century","Moby Dick"]'],
      [{ json: STORE_JSON, program: '.store.book | map(.price) | add | . * 100 | round', }, "5392"],
      [{ json: '[{"n":"a","v":2},{"n":"b","v":1},{"n":"a","v":5}]', program: 'group_by(.n) | map({(.[0].n): (map(.v) | add)}) | add', compact: true }, '{"a":7,"b":1}'],
      [{ json: '{"user":"ann","tags":["x","y"]}', program: '"\\(.user) has \\(.tags | length) tags: \\(.tags | join(", "))"', raw: true }, "ann has 2 tags: x, y"],
      [{ json: '{"a":{"b":1},"c":[1,2,3]}', program: "del(.c[0]) | .a.b += 10 | paths(type == \"number\")", compact: true }, '["a","b"]\n["c",0]\n["c",1]'],
      [{ json: "null", program: "def fib: if . < 2 then . else (. - 1 | fib) + (. - 2 | fib) end; [range(10) | fib]", compact: true }, "[0,1,1,2,3,5,8,13,21,34]"],
      [{ json: '"test 123 abc 45"', program: '[scan("\\\\d+") | tonumber], (gsub("(?<d>\\\\d+)"; "<\\(.d)>"))', compact: true }, '[123,45]\n"test <123> abc <45>"'],
      [{ json: "{}", program: ".a.b" }, "null"],
    ],
  }),
  mk({
    id: "jsonata", name: "JSONata", summary: "Query and transform JSON with JSONata expressions: paths, predicates, grouping, ordering, functions and lambdas.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "expression", kind: "long", value: "$" }],
    run: (i) => stringify(jsonata(String(i.expression || "$"), parseJson(i.json)), true) || "(no match)",
    tests: [
      [{ json: INVOICE, expression: "$sum(Account.Order.Product.(Price * Quantity))" }, "336.36"],
      [{ json: INVOICE, expression: "Account.Order.Product{`Product Name`: $sum($.(Price * Quantity))}" }, '{\n  "Bowler Hat": 206.7,\n  "Trilby hat": 21.67,\n  "Cloak": 107.99\n}'],
      [{ json: INVOICE, expression: "Account.Order.Product[Price > 30]^(>Price).`Product Name`" }, '[\n  "Cloak",\n  "Bowler Hat",\n  "Bowler Hat"\n]'],
      [{ json: INVOICE, expression: "Account.Order[0].Product.$uppercase(`Product Name`) ~> $join(' / ')" }, "BOWLER HAT / TRILBY HAT"],
      [{ json: "{}", expression: "($sq := function($x){ $x * $x }; $map([1..4], $sq) ~> $filter(function($v){ $v > 4 }))" }, "[\n  9,\n  16\n]"],
      [{ json: INVOICE, expression: "Account.Missing" }, "(no match)"],
    ],
  }),
  mk({
    id: "mock-json", name: "Mock JSON Generator", summary: "Generate realistic fake JSON records from a template with {{placeholders}} (names, emails, numbers, dates…); repeatable with a seed.", group: "data",
    in: [{ name: "template", kind: "long", value: MOCK_TEMPLATE }, { name: "count", kind: "number", value: 5 }, { name: "seed", label: "Seed (blank = random)" }],
    run: (i) => {
      const seed = i.seed !== undefined && String(i.seed).trim() !== "" ? Number.parseInt(hex(utf8(String(i.seed))).slice(0, 8), 16) : Math.floor(Math.random() * 2 ** 31);
      return JSON.stringify(mock(parseJson(i.template), Math.max(1, Math.min(10000, Number(i.count) || 1)), seed), null, 2);
    },
    tests: [
      [{ template: '{"n": "{{int 5 5}}", "ok": true, "label": "item-{{index}}", "pick": "{{oneOf red}}"}', count: 2 }, '[\n  {\n    "n": 5,\n    "ok": true,\n    "label": "item-1",\n    "pick": "red"\n  },\n  {\n    "n": 5,\n    "ok": true,\n    "label": "item-2",\n    "pick": "red"\n  }\n]'],
      [{ seed: "abc" }, (o) => { const a = JSON.parse(String(o)); return a.length === 5 && a.every((r: V, k: number) => r.id === k + 1 && /@example\./.test(r.email) && r.age >= 18 && r.age <= 80 && typeof r.active === "boolean" && /^20(1[5-9]|2\d)-\d\d-\d\d$/.test(r.joined)); }],
      [{ template: '{"id":"{{uuid}}"}', count: 3, seed: "x" }, (o) => JSON.parse(String(o)).every((r: V) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.id))],
    ],
  }),
  mk({
    id: "phpserialize", name: "PHP Serialize", summary: "Convert JSON into PHP's serialize() format.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "objects", label: "Encode JSON objects as", kind: "choice", options: ["Associative arrays", "stdClass objects"], value: "Associative arrays" }],
    run: (i) => phpSerialize(parseJson(i.json), i.objects === "stdClass objects"),
    tests: [[{ json: '["hello",true,{"key":1.5,"7":null},"é"]' }, 'a:4:{i:0;s:5:"hello";i:1;b:1;i:2;a:2:{i:7;N;s:3:"key";d:1.5;}i:3;s:2:"é";}'], [{ json: '{"a":1}', objects: "stdClass objects" }, 'O:8:"stdClass":1:{s:1:"a";i:1;}']],
  }),
  mk({
    id: "phpdeserialize", name: "PHP Deserialize", summary: "Read PHP serialize() data (arrays, objects, strings, numbers) and show it as JSON.", group: "data",
    in: [{ name: "data", kind: "long" }],
    run: (i) => JSON.stringify(phpUnserialize(utf8(String(i.data ?? "").trim())), null, 2),
    tests: [
      [{ data: 'a:2:{i:0;s:5:"hello";i:1;a:1:{s:3:"key";b:1;}}' }, '[\n  "hello",\n  {\n    "key": true\n  }\n]'],
      [{ data: 'O:4:"User":3:{s:4:"name";s:4:"Zoë";s:6:"\u0000*\u0000age";i:30;s:8:"\u0000User\u0000pw";d:0.5;}' }, '{\n  "__class": "User",\n  "name": "Zoë",\n  "age": 30,\n  "pw": 0.5\n}'],
      [{ data: 'a:3:{i:5;d:INF;s:1:"k";N;i:6;E:11:"Suit:Hearts";}' }, '{\n  "5": null,\n  "6": "Suit:Hearts",\n  "k": null\n}'],
    ],
  }),
  mk({
    id: "protobuf-decode", name: "Protobuf Decode", summary: "Decode Protocol Buffers bytes to JSON, by field number or with field names and types from a .proto schema.", group: "data",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", label: "Input format", kind: "choice", options: FORMATS.filter((f) => f !== "UTF-8"), value: "Hex" }, { name: "schema", label: ".proto schema (optional)", kind: "long" }, { name: "message", label: "Message type (default: first)" }],
    run: (i) => {
      const b = decode(i.input, String(i.inputFormat));
      if (!String(i.schema ?? "").trim()) return JSON.stringify(schemaless(b), null, 2);
      const P = parseProto(String(i.schema));
      return JSON.stringify(decodeWith(b, P, pickMsg(P, i.message)), null, 2);
    },
    tests: [
      [{ input: "08 96 01" }, '{\n  "1": 150\n}'],
      [{ input: "1a03089601120774657374696e67" }, '{\n  "2": "testing",\n  "3": {\n    "1": 150\n  }\n}'],
      [{ input: "2206038e029ea705", schema: PROTO, message: "Test4" }, '{\n  "d": [\n    3,\n    270,\n    86942\n  ]\n}'],
      [{ input: "0a03416e6e10031a01781a017920022a050a0161100a31000000000000e03f3a020102c00101", schema: PROTO2 }, (o) => JSON.stringify(JSON.parse(String(o))) === '{"24":1,"name":"Ann","delta":-2,"tags":["x","y"],"kind":"USER","scores":{"a":10},"ratio":0.5,"blob":"AQI="}'],
    ],
  }),
  mk({
    id: "protobuf-encode", name: "Protobuf Encode", summary: "Encode JSON as Protocol Buffers bytes using a .proto schema.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "schema", label: ".proto schema", kind: "long", value: PROTO }, { name: "message", label: "Message type (default: first)" }, outFmt],
    run: (i) => { const P = parseProto(String(i.schema)); return encode(encodeWith(parseJson(i.json), P, pickMsg(P, i.message)), String(i.outputFormat)); },
    tests: [
      [{ json: '{"a":150}' }, "089601"], [{ json: '{"b":"testing"}', message: "Test2" }, "120774657374696e67"], [{ json: '{"c":{"a":150}}', message: "Test3" }, "1a03089601"],
      [{ json: '{"d":[3,270,86942]}', message: "Test4" }, "2206038e029ea705"], [{ json: '{"a":-1}' }, "08ffffffffffffffffff01"],
      [{ json: '{"name":"Ann","delta":-2,"tags":["x","y"],"kind":"USER","scores":{"a":10},"ratio":0.5,"blob":"AQI="}', schema: PROTO2 }, "0a03416e6e10031a01781a017920022a050a0161100a31000000000000e03f3a020102"],
    ],
  }),
];
