/* eslint-disable @typescript-eslint/no-explicit-any */
import { b64, str, unb64, utf8 } from "./kit";

// A jq interpreter: lazy generators, path expressions, assignment, user functions, regex, formats and dates.

type V = any;
type Seg = string | number | { start: number | null; end: number | null };
type Path = Seg[];
type N = { t: string; [k: string]: any };
type Fn = { params: string[]; body: N; env: Env };
type Env = { vars: Record<string, V>; fns: Record<string, Fn> };
type Out = Generator<[V, Path | null]>;

export class JqErr extends Error {
  constructor(public value: V) { super(typeof value === "string" ? value : `${JSON.stringify(value)} (not a string)`); }
}
class LabelBreak { constructor(public tag: object) {} }
const fail = (m: string): never => { throw new JqErr(m); };

// ---------- values ----------
export const typeOf = (v: V) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? "object" : typeof v === "boolean" ? "boolean" : typeof v);
const truthy = (v: V) => v !== null && v !== false;
const put = (o: Record<string, V>, k: string, v: V) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const short = (v: V) => { const s = JSON.stringify(v) ?? "null"; return s.length > 11 ? s.slice(0, 10) + "..." : s; };
const RANK: Record<string, number> = { null: 0, boolean: 1, number: 3, string: 4, array: 5, object: 6 };
export function cmp(a: V, b: V): number {
  const ta = typeOf(a), tb = typeOf(b), ra = RANK[ta] + (a === true ? 1 : 0), rb = RANK[tb] + (b === true ? 1 : 0);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (ta === "number") return a < b ? -1 : a > b ? 1 : 0;
  if (ta === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (ta === "array") { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; } return a.length - b.length && (a.length < b.length ? -1 : 1); }
  if (ta === "object") { const ka = Object.keys(a).sort(), kb = Object.keys(b).sort(), c = cmp(ka, kb); if (c) return c; for (const k of ka) { const d = cmp(a[k], b[k]); if (d) return d; } }
  return 0;
}
const eq = (a: V, b: V) => cmp(a, b) === 0;
const sortV = (a: V[]) => a.map((v, i) => [v, i] as const).sort((x, y) => cmp(x[0], y[0]) || x[1] - y[1]).map((x) => x[0]);
export const toJson = (v: V, indent = 0) => JSON.stringify(v, (_, x) => (typeof x === "number" && !isFinite(x) ? (isNaN(x) ? null : x > 0 ? 1.7976931348623157e308 : -1.7976931348623157e308) : x), indent || undefined);

function arith(op: string, a: V, b: V): V {
  const ta = typeOf(a), tb = typeOf(b), bad = (): never => fail(`${ta} (${short(a)}) and ${tb} (${short(b)}) cannot be ${({ "+": "added", "-": "subtracted", "*": "multiplied", "/": "divided", "%": "divided" } as Record<string, string>)[op]}`);
  if (op === "+") { if (a === null) return b; if (b === null) return a; if (ta !== tb) bad(); if (ta === "number" || ta === "string") return a + b; if (ta === "array") return [...a, ...b]; if (ta === "object") return Object.assign({}, a, b); return bad(); }
  if (op === "-") { if (ta === "number" && tb === "number") return a - b; if (ta === "array" && tb === "array") return a.filter((x: V) => !b.some((y: V) => eq(x, y))); return bad(); }
  if (op === "*") {
    if (ta === "number" && tb === "number") return a * b;
    if ((ta === "string" && tb === "number") || (ta === "number" && tb === "string")) { const [s, n] = ta === "string" ? [a, b] : [b, a]; return n < 0 ? null : s.repeat(Math.floor(n)); }
    if (ta === "object" && tb === "object") { const deep = (x: V, y: V): V => { const o = Object.assign({}, x); for (const k of Object.keys(y)) put(o, k, typeOf(o[k]) === "object" && typeOf(y[k]) === "object" ? deep(o[k], y[k]) : y[k]); return o; }; return deep(a, b); }
    return bad();
  }
  if (op === "/") { if (ta === "number" && tb === "number") return b === 0 ? fail(`${ta} (${short(a)}) and ${tb} (${short(b)}) cannot be divided because the divisor is zero`) : a / b; if (ta === "string" && tb === "string") return split(a, b); return bad(); }
  if (ta === "number" && tb === "number") { const y = Math.trunc(b); if (!y) fail(`${ta} (${short(a)}) and ${tb} (${short(b)}) cannot be divided because the divisor is zero`); const r = Math.trunc(a) % Math.abs(y); return r === 0 ? 0 : r; }
  return bad();
}
const split = (s: string, sep: string) => (s === "" ? [] : s.split(sep));
const COMPARE: Record<string, (c: number) => boolean> = { "==": (c) => c === 0, "!=": (c) => c !== 0, "<": (c) => c < 0, "<=": (c) => c <= 0, ">": (c) => c > 0, ">=": (c) => c >= 0 };

// ---------- paths ----------
function index(v: V, k: V): V {
  const tv = typeOf(v), tk = typeOf(k);
  if (tk === "object" && (tv === "array" || tv === "string" || tv === "null")) return slice(v, k.start, k.end);
  if (v === null && (tk === "string" || tk === "number" || tk === "null")) return null;
  if (tv === "object" && tk === "string") return own(v, k) ? v[k] : null;
  if (tv === "array" && tk === "number") { if (isNaN(k)) return null; const i = Math.floor(k < 0 ? v.length + k : k); return i >= 0 && i < v.length ? v[i] : null; }
  if (tv === "array" && tk === "array") { if (!k.length) return null; const r: number[] = []; for (let i = 0; i + k.length <= v.length; i++) if (k.every((x: V, j: number) => eq(x, v[i + j]))) r.push(i); return r; }
  return fail(`Cannot index ${tv} with ${tk === "string" ? `"${k}"` : tk}`);
}
const clampIdx = (i: number | null, n: number, d: number) => (i === null ? d : Math.max(0, Math.min(n, Math.floor(i < 0 ? n + i : i))));
function slice(v: V, s: V, e: V): V {
  if (v === null) return null;
  if ((s !== null && typeof s !== "number") || (e !== null && typeof e !== "number")) fail("Start and end indices of an array slice must be numbers");
  if (typeof v === "string") { const cps = [...v]; return cps.slice(clampIdx(s, cps.length, 0), Math.max(clampIdx(s, cps.length, 0), Math.ceil(e === null ? cps.length : clampIdx(e, cps.length, cps.length)))).join(""); }
  if (!Array.isArray(v)) fail(`Cannot index ${typeOf(v)} with object`);
  const a = clampIdx(s, v.length, 0), b = e === null ? v.length : Math.min(v.length, Math.max(0, Math.ceil(e < 0 ? v.length + e : e)));
  return v.slice(a, Math.max(a, b));
}
export function getpath(v: V, p: Path): V {
  for (const k of p) { if (v === null) return null; v = index(v, k); }
  return v;
}
export function setpath(v: V, p: Path, x: V): V {
  if (!p.length) return x;
  const [k, ...rest] = p, tk = typeOf(k);
  if (tk === "string") {
    if (v !== null && typeOf(v) !== "object") fail(`Cannot index ${typeOf(v)} with "${k}"`);
    const o = Object.assign({}, v); return put(o, k as string, setpath(v && own(v, k as string) ? v[k as string] : null, rest, x));
  }
  if (tk === "number") {
    if (v !== null && !Array.isArray(v)) fail(`Cannot index ${typeOf(v)} with number`);
    const a = [...(v ?? [])], i = Math.floor((k as number) < 0 ? a.length + (k as number) : (k as number));
    if (i < 0) fail("Out of bounds negative array index");
    while (a.length < i) a.push(null);
    a[i] = setpath(a[i] ?? null, rest, x); return a;
  }
  if (tk === "object") {
    const a = v ?? [], { start, end } = k as { start: number | null; end: number | null };
    if (!Array.isArray(a)) fail(`Cannot update field at object index of ${typeOf(a)}`);
    const s = clampIdx(start, a.length, 0), e = Math.max(s, end === null ? a.length : clampIdx(end, a.length, a.length)), cur = a.slice(s, e), nv = setpath(cur, rest, x);
    if (!Array.isArray(nv)) fail("A slice of an array can only be assigned another array");
    return [...a.slice(0, s), ...nv, ...a.slice(e)];
  }
  return fail(`Invalid path component ${short(k)}`);
}
function delpath(v: V, p: Path): V {
  if (v === null || !p.length) return p.length ? v : null;
  const [k, ...rest] = p;
  if (rest.length) { const c = index(v, k); return c === null ? v : setpath(v, [k], delpath(c, rest)); }
  if (typeof k === "string") { if (typeOf(v) !== "object") fail(`Cannot delete field at object index of ${typeOf(v)}`); const o = Object.assign({}, v); delete o[k]; return o; }
  if (!Array.isArray(v)) fail(`Cannot delete field at index of ${typeOf(v)}`);
  if (typeof k === "number") { const i = Math.floor(k < 0 ? v.length + k : k); return i >= 0 && i < v.length ? [...v.slice(0, i), ...v.slice(i + 1)] : v; }
  const s = clampIdx(k.start, v.length, 0), e = Math.max(s, k.end === null ? v.length : clampIdx(k.end, v.length, v.length));
  return [...v.slice(0, s), ...v.slice(e)];
}
const delpaths = (v: V, ps: Path[]) => sortV(ps).reverse().reduce((acc, p) => delpath(acc, p), v);

// ---------- lexer / parser ----------
const KW = new Set(["def", "if", "then", "elif", "else", "end", "as", "reduce", "foreach", "try", "catch", "and", "or", "label", "import", "include"]);
type Tok = { t: string; v?: any };
function strEnd(src: string, i: number): number { // i just after the opening quote; returns index after closing quote
  while (i < src.length) {
    if (src[i] === "\\") { if (src[i + 1] === "(") { let d = 1; i += 2; while (d && i < src.length) { if (src[i] === '"') i = strEnd(src, i + 1); else { d += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0; i++; } } continue; } i += 2; continue; }
    if (src[i] === '"') return i + 1;
    i++;
  }
  return fail("Unterminated string");
}
function strParts(body: string): (string | N)[] {
  const parts: (string | N)[] = []; let s = "", i = 0;
  const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "\\": "\\", "/": "/", '"': '"' };
  while (i < body.length) {
    if (body[i] !== "\\") { s += body[i++]; continue; }
    const c = body[i + 1];
    if (c === "(") { let d = 0, j = i + 1; for (; j < body.length; j++) { if (body[j] === '"') { j = strEnd(body, j + 1) - 1; continue; } d += body[j] === "(" ? 1 : body[j] === ")" ? -1 : 0; if (!d) break; } parts.push(s, parse(body.slice(i + 2, j))); s = ""; i = j + 1; continue; }
    if (c === "u") { let cp = parseInt(body.slice(i + 2, i + 6), 16); i += 6; if (cp >= 0xd800 && cp < 0xdc00 && body.slice(i, i + 2) === "\\u") { cp = 0x10000 + ((cp - 0xd800) << 10) + (parseInt(body.slice(i + 2, i + 6), 16) - 0xdc00); i += 6; } s += String.fromCodePoint(cp); continue; }
    if (!(c in ESC)) fail(`Invalid escape \\${c}`);
    s += ESC[c]; i += 2;
  }
  parts.push(s);
  return parts.filter((p) => p !== "");
}
function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, m: RegExpMatchArray | null;
  while (i < src.length) {
    const rest = src.slice(i);
    if ((m = rest.match(/^(\s+|#[^\n]*)/))) { i += m[0].length; continue; }
    if (rest[0] === '"') { const e = strEnd(src, i + 1); out.push({ t: "str", v: strParts(src.slice(i + 1, e - 1)) }); i = e; continue; }
    if ((m = rest.match(/^\.[A-Za-z_][A-Za-z0-9_]*/))) out.push({ t: "field", v: m[0].slice(1) });
    else if ((m = rest.match(/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/))) out.push({ t: "num", v: Number(m[0]) });
    else if ((m = rest.match(/^\$[A-Za-z_][A-Za-z0-9_]*/))) out.push({ t: "var", v: m[0].slice(1) });
    else if ((m = rest.match(/^@[A-Za-z0-9_]+/))) out.push({ t: "format", v: m[0].slice(1) });
    else if ((m = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/))) out.push(KW.has(m[0]) ? { t: m[0] } : { t: "ident", v: m[0] });
    else if ((m = rest.match(/^(\?\/\/|\/\/=|\|=|\+=|-=|\*=|\/=|%=|==|!=|<=|>=|\/\/|\.\.|[.[\](){}|,:;=<>+\-*/%?])/))) out.push({ t: m[0] });
    else fail(`Unexpected character "${rest[0]}" in program`);
    i += m![0].length;
  }
  out.push({ t: "eof" });
  return out;
}

const ASSIGN = new Set(["=", "|=", "+=", "-=", "*=", "/=", "%=", "//="]);
export function parse(src: string): N {
  const ts = lex(src);
  let k = 0;
  const peek = (t: string) => ts[k].t === t, eat = (t: string) => (peek(t) ? ts[k++] : null);
  const expect = (t: string) => eat(t) ?? fail(`Syntax error: expected "${t}" but found "${ts[k].v ?? ts[k].t}"`);
  const bin = (t: string, l: N, r: N, op?: string): N => ({ t, l, r, op });
  function pipe(): N {
    if (peek("def")) { const d = def(); return { ...d, rest: pipe() }; }
    let l = comma();
    if (eat("|")) l = bin("pipe", l, pipe());
    return l;
  }
  function def(): N {
    expect("def");
    const name = (eat("ident") ?? expect("ident")).v, params: string[] = [];
    if (eat("(")) { do { const p = eat("var") ?? eat("ident") ?? fail("Bad parameter"); params.push(p.t === "var" ? "$" + p.v : p.v); } while (eat(";")); expect(")"); }
    expect(":");
    const body = pipe(); expect(";");
    return { t: "def", name, params, body };
  }
  function comma(): N { let l = alt(); while (eat(",")) l = bin("comma", l, alt()); return l; }
  function alt(): N { const l = assign(); return eat("//") ? bin("alt", l, alt()) : l; }
  function assign(): N { const l = or(); const op = ts[k].t; if (ASSIGN.has(op)) { k++; return bin("assign", l, alt(), op); } return l; }
  function or(): N { let l = and(); while (eat("or")) l = bin("or", l, and()); return l; }
  function and(): N { let l = compare(); while (eat("and")) l = bin("and", l, compare()); return l; }
  function compare(): N { const l = add(); const op = ts[k].t; if (op in COMPARE) { k++; return bin("cmp", l, add(), op); } return l; }
  function add(): N { let l = mul(); for (let op = ts[k].t; op === "+" || op === "-"; op = ts[k].t) { k++; l = bin("bin", l, mul(), op); } return l; }
  function mul(): N { let l = unary(); for (let op = ts[k].t; op === "*" || op === "/" || op === "%"; op = ts[k].t) { k++; l = bin("bin", l, unary(), op); } return l; }
  function unary(): N { return eat("-") ? { t: "neg", x: unary() } : postfix(); }
  function pattern(): N {
    if (peek("var")) return { t: "pvar", name: ts[k++].v };
    if (eat("[")) { const items: N[] = []; do items.push(pattern()); while (eat(",")); expect("]"); return { t: "parr", items }; }
    expect("{");
    const entries: [N, N | null, string | null][] = [];
    do {
      if (peek("var")) { const name = ts[k++].v as string; entries.push([{ t: "lit", v: name }, eat(":") ? pattern() : null, name]); continue; }
      let key: N;
      if (peek("ident") || KW.has(ts[k].t)) { key = { t: "lit", v: ts[k].v ?? ts[k].t }; k++; }
      else if (peek("str")) key = { t: "str", parts: ts[k++].v };
      else { expect("("); key = pipe(); expect(")"); }
      expect(":"); entries.push([key, pattern(), null]);
    } while (eat(","));
    expect("}");
    return { t: "pobj", entries };
  }
  function postfix(bind = true): N {
    let x = primary();
    for (;;) {
      if (peek("field")) x = { t: "idx", of: x, k: { t: "lit", v: ts[k++].v } };
      else if (peek(".") && ts[k + 1].t === "str") { k++; x = { t: "idx", of: x, k: { t: "str", parts: ts[k++].v } }; }
      else if (peek(".") && ts[k + 1].t === "[") { k++; x = bracket(x); }
      else if (peek("[")) x = bracket(x);
      else if (eat("?")) x = { t: "try", body: x };
      else if (bind && eat("as")) { const pats = [pattern()]; while (eat("?//")) pats.push(pattern()); expect("|"); return { t: "bind", src: x, pats, body: pipe() }; }
      else return x;
    }
  }
  function bracket(of: N): N {
    expect("[");
    if (eat("]")) return { t: "each", of };
    if (eat(":")) { const to = pipe(); expect("]"); return { t: "slice", of, from: null, to }; }
    const e = pipe();
    if (eat(":")) { const to = peek("]") ? null : pipe(); expect("]"); return { t: "slice", of, from: e, to }; }
    expect("]");
    return { t: "idx", of, k: e };
  }
  function primary(): N {
    const tok = ts[k++];
    switch (tok.t) {
      case "num": return { t: "lit", v: tok.v };
      case "str": return { t: "str", parts: tok.v };
      case "format": return peek("str") ? { t: "str", parts: ts[k++].v, fmt: tok.v } : { t: "call", name: "@" + tok.v, args: [] };
      case "field": return { t: "idx", of: { t: "id" }, k: { t: "lit", v: tok.v } };
      case ".": return peek("str") ? { t: "idx", of: { t: "id" }, k: { t: "str", parts: ts[k++].v } } : { t: "id" };
      case "..": return { t: "call", name: "recurse", args: [] };
      case "var": return { t: "var", name: tok.v };
      case "(": { const e = pipe(); expect(")"); return e; }
      case "[": { if (eat("]")) return { t: "arr" }; const e = pipe(); expect("]"); return { t: "arr", x: e }; }
      case "{": return object();
      case "if": return ifRest();
      case "try": { const body = postfix(false); return { t: "try", body, catch: eat("catch") ? postfix(false) : undefined }; }
      case "reduce": case "foreach": {
        const src = postfix(false); expect("as"); const pat = pattern(); expect("(");
        const init = pipe(); expect(";"); const upd = pipe(); const ext = tok.t === "foreach" && eat(";") ? pipe() : undefined; expect(")");
        return { t: tok.t, src, pat, init, upd, ext };
      }
      case "def": { k--; const d = def(); return { ...d, rest: postfix() }; }
      case "ident": {
        if (tok.v === "break") return { t: "break", name: expect("var").v };
        if (tok.v === "true" || tok.v === "false" || tok.v === "null") return { t: "lit", v: tok.v === "null" ? null : tok.v === "true" };
        const args: N[] = [];
        if (eat("(")) { do args.push(pipe()); while (eat(";")); expect(")"); }
        return { t: "call", name: tok.v, args };
      }
      case "label": { const name = expect("var").v; expect("|"); return { t: "label", name, body: pipe() }; }
      default: return fail(`Syntax error near "${tok.v ?? tok.t}"`);
    }
  }
  function ifRest(): N {
    const cond = pipe(); expect("then"); const then = pipe();
    let els: N | undefined;
    if (eat("elif")) els = ifRest();
    else { if (eat("else")) els = pipe(); expect("end"); }
    return { t: "if", cond, then, els };
  }
  function object(): N {
    const entries: [N, N][] = [];
    if (eat("}")) return { t: "obj", entries };
    do {
      let key: N, val: N | null = null;
      if (peek("var")) { const n = ts[k++].v; key = { t: "lit", v: n }; val = { t: "var", name: n }; }
      else if (peek("ident") || KW.has(ts[k].t)) { const n = ts[k].v ?? ts[k].t; k++; key = { t: "lit", v: n }; }
      else if (peek("str")) key = { t: "str", parts: ts[k++].v };
      else { expect("("); key = pipe(); expect(")"); }
      if (eat(":")) { val = unary(); while (eat("|")) val = bin("pipe", val, unary()); }
      entries.push([key, val ?? { t: "idx", of: { t: "id" }, k: key }]);
    } while (eat(","));
    expect("}");
    return { t: "obj", entries };
  }
  const n = pipe();
  if (!peek("eof")) fail(`Syntax error near "${ts[k].v ?? ts[k].t}"`);
  return n;
}

// ---------- evaluator ----------
const PATHY = new Set(["id", "idx", "each", "slice", "pipe", "comma", "alt", "if", "try", "call", "bind", "def", "label", "break"]);
function* ev(n: N, x: V, env: Env): Generator<V> { for (const [v] of run(n, x, env, null)) yield v; }
const first = (n: N, x: V, env: Env): V => { for (const v of ev(n, x, env)) return v; return undefined; };
function* cart(args: N[], x: V, env: Env, i = 0, acc: V[] = []): Generator<V[]> {
  if (i === args.length) { yield acc; return; }
  for (const v of ev(args[i], x, env)) yield* cart(args, x, env, i + 1, [...acc, v]);
}
const at = (p: Path | null, ...s: Seg[]) => (p ? [...p, ...s] : null);

function* destructure(pat: N, v: V, vars: Record<string, V>, x: V, env: Env): Generator<Record<string, V>> {
  if (pat.t === "pvar") { yield { ...vars, [pat.name]: v }; return; }
  if (pat.t === "parr") {
    if (v !== null && !Array.isArray(v)) fail(`Cannot index ${typeOf(v)} with number`);
    let acc: Record<string, V>[] = [vars];
    pat.items.forEach((p: N, i: number) => { acc = acc.flatMap((a) => [...destructure(p, v === null ? null : v[i] ?? null, a, x, env)]); });
    yield* acc; return;
  }
  let acc: Record<string, V>[] = [vars];
  for (const [kn, sub, name] of pat.entries as [N, N | null, string | null][]) {
    const next: Record<string, V>[] = [];
    for (const a of acc) for (const key of ev(kn, x, { vars: Object.assign(Object.create(env.vars), a), fns: env.fns })) {
      if (typeof key !== "string") fail(`Cannot index object with ${typeOf(key)}`);
      const val = index(v, key), b = name ? { ...a, [name]: val } : a;
      if (sub) next.push(...destructure(sub, val, b, x, env)); else next.push(b);
    }
    acc = next;
  }
  yield* acc;
}
const withVars = (env: Env, vars: Record<string, V>): Env => ({ vars: Object.assign(Object.create(env.vars), vars), fns: env.fns });

function* run(n: N, x: V, env: Env, p: Path | null): Out {
  if (p && !PATHY.has(n.t)) fail(`Invalid path expression with result ${short(first(n, x, env) ?? null)}`);
  switch (n.t) {
    case "id": yield [x, p]; return;
    case "lit": yield [n.v, null]; return;
    case "var": { if (n.name === "ENV") { yield [{}, null]; return; } if (!(n.name in env.vars)) fail(`$${n.name} is not defined`); yield [env.vars[n.name], null]; return; }
    case "str": {
      const fmt = n.fmt ? FORMATS[n.fmt] ?? fail(`${n.fmt} is not a valid format`) : null;
      const go = function* (i: number, acc: string): Generator<string> {
        if (i === n.parts.length) { yield acc; return; }
        const part = n.parts[i];
        if (typeof part === "string") { yield* go(i + 1, acc + part); return; }
        for (const v of ev(part, x, env)) yield* go(i + 1, acc + (fmt ? fmt(v) : typeof v === "string" ? v : toJson(v)));
      };
      for (const s of go(0, "")) yield [s, null];
      return;
    }
    case "idx": for (const [v, vp] of run(n.of, x, env, p)) for (const key of ev(n.k, x, env)) yield [index(v, key), at(vp, key)]; return;
    case "slice":
      for (const [v, vp] of run(n.of, x, env, p)) for (const to of n.to ? ev(n.to, x, env) : [null]) for (const from of n.from ? ev(n.from, x, env) : [null]) yield [slice(v, from, to), at(vp, { start: from, end: to })];
      return;
    case "each":
      for (const [v, vp] of run(n.of, x, env, p)) {
        if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield [v[i], at(vp, i)];
        else if (typeOf(v) === "object") for (const key of Object.keys(v)) yield [v[key], at(vp, key)];
        else fail(`Cannot iterate over ${typeOf(v)}${v === null ? "" : ` (${short(v)})`}`);
      }
      return;
    case "pipe": for (const [v, vp] of run(n.l, x, env, p)) yield* run(n.r, v, env, vp); return;
    case "comma": yield* run(n.l, x, env, p); yield* run(n.r, x, env, p); return;
    case "neg": for (const v of ev(n.x, x, env)) yield [typeof v === "number" ? -v : fail(`${typeOf(v)} (${short(v)}) cannot be negated`), null]; return;
    case "arr": yield [n.x ? [...ev(n.x, x, env)] : [], null]; return;
    case "obj": {
      const go = function* (i: number, acc: Record<string, V>): Generator<V> {
        if (i === n.entries.length) { yield acc; return; }
        const [kn, vn] = n.entries[i];
        for (const key of ev(kn, x, env)) {
          if (typeof key !== "string") fail(`Object keys must be strings`);
          for (const val of ev(vn, x, env)) yield* go(i + 1, put(Object.assign({}, acc), key, val));
        }
      };
      for (const o of go(0, {})) yield [o, null];
      return;
    }
    case "bin": for (const r of ev(n.r, x, env)) for (const l of ev(n.l, x, env)) yield [arith(n.op, l, r), null]; return;
    case "cmp": for (const r of ev(n.r, x, env)) for (const l of ev(n.l, x, env)) yield [COMPARE[n.op](cmp(l, r)), null]; return;
    case "and": case "or":
      for (const l of ev(n.l, x, env)) {
        if (n.t === "and" ? !truthy(l) : truthy(l)) { yield [n.t === "or", null]; continue; }
        for (const r of ev(n.r, x, env)) yield [truthy(r), null];
      }
      return;
    case "alt": {
      let any = false;
      try { for (const r of run(n.l, x, env, p)) if (truthy(r[0])) { any = true; yield r; } } catch (e) { if (!(e instanceof JqErr)) throw e; }
      if (!any) yield* run(n.r, x, env, p);
      return;
    }
    case "if":
      for (const c of ev(n.cond, x, env)) { const b = truthy(c) ? n.then : n.els; if (b) yield* run(b, x, env, p); else yield [x, p]; }
      return;
    case "try": {
      const it = run(n.body, x, env, p);
      for (;;) {
        let r: IteratorResult<[V, Path | null]>;
        try { r = it.next(); } catch (e) { if (!(e instanceof JqErr)) throw e; if (n.catch) yield* run(n.catch, e.value, env, null); return; }
        if (r.done) return;
        yield r.value;
      }
    }
    case "bind": {
      const blank = Object.fromEntries(n.pats.flatMap(names).map((nm: string) => [nm, null]));
      for (const v of ev(n.src, x, env)) for (let i = 0; i < n.pats.length; i++) {
        try { for (const vars of destructure(n.pats[i], v, blank, x, env)) yield* run(n.body, x, withVars(env, vars), p); break; }
        catch (e) { if (!(e instanceof JqErr) || i === n.pats.length - 1) throw e; }
      }
      return;
    }
    case "reduce": {
      for (let acc of ev(n.init, x, env)) {
        for (const v of ev(n.src, x, env)) for (const vars of destructure(n.pat, v, {}, x, env)) { const r = [...ev(n.upd, acc, withVars(env, vars))]; acc = r.length ? r[r.length - 1] : null; }
        yield [acc, null];
      }
      return;
    }
    case "foreach": {
      for (let acc of ev(n.init, x, env)) for (const v of ev(n.src, x, env)) for (const vars of destructure(n.pat, v, {}, x, env)) {
        const e2 = withVars(env, vars);
        for (const s of ev(n.upd, acc, e2)) { acc = s; if (n.ext) for (const o of ev(n.ext, s, e2)) yield [o, null]; else yield [s, null]; }
      }
      return;
    }
    case "label": {
      const tag = {}, it = run(n.body, x, withVars(env, { ["*" + n.name]: tag }), p);
      for (;;) {
        let r: IteratorResult<[V, Path | null]>;
        try { r = it.next(); } catch (e) { if (e instanceof LabelBreak && e.tag === tag) return; throw e; }
        if (r.done) return;
        yield r.value;
      }
    }
    case "break": { const tag = env.vars["*" + n.name]; if (!tag) fail(`$*label-${n.name} is not defined`); throw new LabelBreak(tag); }
    case "def": {
      const fns = Object.create(env.fns), e2 = { vars: env.vars, fns };
      fns[`${n.name}/${n.params.length}`] = { params: n.params, body: n.body, env: e2 };
      yield* run(n.rest, x, e2, p);
      return;
    }
    case "assign": {
      const paths = [...run(n.l, x, env, [])].map((r) => r[1] as Path);
      if (n.op === "|=") {
        let out = x; const del: Path[] = [];
        for (const pp of paths) { const v = first(n.r, getpath(out, pp), env); if (v === undefined) del.push(pp); else out = setpath(out, pp, v); }
        yield [delpaths(out, del), null];
        return;
      }
      for (const v of ev(n.r, x, env)) {
        let out = x;
        for (const pp of paths) { const cur = getpath(out, pp); out = setpath(out, pp, n.op === "=" ? v : n.op === "//=" ? (truthy(cur) ? cur : v) : arith(n.op[0], cur, v)); }
        yield [out, null];
      }
      return;
    }
    case "call": {
      const key = `${n.name}/${n.args.length}`, fn: Fn | undefined = env.fns[key];
      if (fn) {
        const fns = Object.create(fn.env.fns);
        const bindAll = function* (i: number, vars: Record<string, V>): Out {
          if (i === fn.params.length) { yield* run(fn.body, x, { vars: Object.assign(Object.create(fn.env.vars), vars), fns }, p); return; }
          const q = fn.params[i], a = n.args[i];
          if (q[0] !== "$") { fns[`${q}/0`] = { params: [], body: a, env }; yield* bindAll(i + 1, vars); return; }
          for (const v of ev(a, x, env)) { fns[`${q.slice(1)}/0`] = { params: [], body: { t: "lit", v }, env }; yield* bindAll(i + 1, { ...vars, [q.slice(1)]: v }); }
        };
        yield* bindAll(0, {});
        return;
      }
      const nat = NATIVE[key];
      if (!nat) fail(`${key} is not defined`);
      yield* nat(x, n.args, env, p);
      return;
    }
  }
  fail(`Unknown node ${n.t}`);
}
const names = (q: N): string[] => (q.t === "pvar" ? [q.name] : q.t === "parr" ? q.items.flatMap(names) : q.entries.flatMap(([, sub, nm]: [N, N | null, string | null]) => [...(nm ? [nm] : []), ...(sub ? names(sub) : [])]));

// ---------- builtins ----------
type Nat = (x: V, a: N[], env: Env, p: Path | null) => Out;
const val = (f: (x: V, ...a: V[]) => V): Nat => function* (x, a, env, p) {
  if (p) fail("Invalid path expression");
  for (const args of cart([...a].reverse(), x, env)) yield [f(x, ...args.reverse()), null];
};
const str1 = (name: string, x: V) => (typeof x === "string" ? x : fail(`${typeOf(x)} (${short(x)}) cannot be ${name}`));
const num1 = (f: (n: number) => number) => val((x) => (typeof x === "number" ? f(x) : fail(`${typeOf(x)} (${short(x)}) number required`)));
const keysOf = (x: V, sorted: boolean) => (Array.isArray(x) ? x.map((_, i) => i) : typeOf(x) === "object" ? (sorted ? Object.keys(x).sort() : Object.keys(x)) : fail(`${typeOf(x)} (${short(x)}) has no keys`));
const byKey = (x: V, f: N, env: Env) => { if (!Array.isArray(x)) fail(`Cannot index ${typeOf(x)} with number`); return (x as V[]).map((v: V, i: number) => ({ v, k: [...ev(f, v, env)], i })); };
const sortBy = (x: V, f: N, env: Env) => byKey(x, f, env).sort((a, b) => cmp(a.k, b.k) || a.i - b.i);
function contains(a: V, b: V): boolean {
  const ta = typeOf(a);
  if (ta !== typeOf(b)) fail(`${ta} (${short(a)}) and ${typeOf(b)} (${short(b)}) cannot have their containment checked`);
  if (ta === "object") return Object.keys(b).every((k) => own(a, k) && contains(a[k], b[k]));
  if (ta === "array") return b.every((y: V) => a.some((x: V) => typeOf(x) === typeOf(y) && contains(x, y)));
  if (ta === "string") return a.includes(b);
  return eq(a, b);
}
function regex(re: V, flags: V) {
  const f = String(flags ?? ""), src = str1("matched", re);
  for (const c of f) if (!"gixnslp".includes(c)) fail(`${f} is not a valid modifier string`);
  const body = f.includes("x") ? src.replace(/\\.|#[^\n]*|\s+/g, (m) => (m[0] === "\\" ? m : "")) : src;
  const names: (string | null)[] = [];
  for (let i = 0, cls = false; i < body.length; i++) {
    const c = body[i];
    if (c === "\\") { i++; continue; }
    if (cls) { if (c === "]") cls = false; continue; }
    if (c === "[") { cls = true; continue; }
    if (c === "(") { const m = body.slice(i).match(/^\(\?<([A-Za-z_]\w*)>/); if (m) names.push(m[1]); else if (body[i + 1] !== "?") names.push(null); }
  }
  return { re: new RegExp(body, "g" + (f.includes("i") ? "i" : "") + (f.includes("s") || f.includes("p") ? "s" : "")), global: f.includes("g"), skipEmpty: f.includes("n"), names };
}
function matches(s: V, re: V, flags: V) {
  const { re: r, global, skipEmpty, names } = regex(re, flags), str = str1("matched", s), out: V[] = [];
  for (const m of str.matchAll(r)) {
    if (skipEmpty && !m[0].length) continue;
    const off = [...str.slice(0, m.index)].length;
    out.push({ offset: off, length: [...m[0]].length, string: m[0], captures: names.map((name, i) => { const c = m[i + 1]; const rel = c === undefined ? -1 : m[0].indexOf(c); return { offset: c === undefined ? -1 : off + [...m[0].slice(0, rel)].length, length: c === undefined ? 0 : [...c].length, string: c ?? null, name }; }) });
    if (!global) break;
  }
  return out;
}
const captureObj = (m: V) => Object.fromEntries(m.captures.filter((c: V) => c.name).map((c: V) => [c.name, c.string]));
function* subst(x: V, a: N[], env: Env, global: boolean): Out {
  for (const flags of a[2] ? ev(a[2], x, env) : [null]) for (const re of ev(a[0], x, env)) {
    const s = str1("matched", x), ms = matches(s, re, (flags ?? "") + (global ? "g" : "")), cps = [...s];
    let out = "", pos = 0;
    for (const m of ms) { out += cps.slice(pos, m.offset).join(""); const r = first(a[1], captureObj(m), env); out += typeof r === "string" ? r : fail(`${typeOf(r)} cannot be added to a string`); pos = m.offset + m.length; }
    yield [out + cps.slice(pos).join(""), null];
  }
}
const sh = (v: V) => (typeof v === "string" ? `'${v.replace(/'/g, "'\\''")}'` : Array.isArray(v) || typeOf(v) === "object" ? fail(`${typeOf(v)} (${short(v)}) can not be escaped for shell`) : String(v));
const tostr = (v: V) => (typeof v === "string" ? v : toJson(v));
const csvCell = (v: V, tsv: boolean) => (typeof v === "number" ? String(v) : typeof v === "boolean" ? String(v) : v === null ? "" : typeof v === "string" ? (tsv ? v.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r") : `"${v.replace(/"/g, '""')}"`) : fail(`${typeOf(v)} (${short(v)}) is not valid in a csv row`));
const FORMATS: Record<string, (v: V) => string> = {
  text: tostr, json: (v) => toJson(v),
  html: (v) => tostr(v).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&#39;", '"': "&quot;" })[c]!),
  uri: (v) => Array.from(utf8(tostr(v)), (b) => (/[A-Za-z0-9\-_.~]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : "%" + b.toString(16).toUpperCase().padStart(2, "0"))).join(""),
  csv: (v) => (Array.isArray(v) ? v.map((c) => csvCell(c, false)).join(",") : fail(`${typeOf(v)} (${short(v)}) cannot be csv-formatted, only an array can be`)),
  tsv: (v) => (Array.isArray(v) ? v.map((c) => csvCell(c, true)).join("\t") : fail(`${typeOf(v)} (${short(v)}) cannot be tsv-formatted, only an array can be`)),
  sh: (v) => (Array.isArray(v) ? v.map(sh).join(" ") : sh(v)), base64: (v) => b64(utf8(tostr(v))), base64d: (v) => str(unb64(tostr(v))),
};
// dates (UTC)
const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MO = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const gm = (t: number) => { const d = new Date(Math.floor(t * 1000)); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds() + (t - Math.floor(t)), d.getUTCDay(), Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5)]; };
const mktime = (b: V) => (Array.isArray(b) && b.length >= 6 && b.slice(0, 6).every((n: V) => typeof n === "number") ? Math.floor(Date.UTC(b[0], b[1], b[2], b[3], b[4], Math.floor(b[5])) / 1000) : fail("mktime requires array of 6 numbers"));
const p2 = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
function strftime(x: V, fmt: string) {
  const b = typeof x === "number" ? gm(x) : Array.isArray(x) ? gm(mktime(x)) : fail("strftime/1 requires parsed datetime inputs");
  const map: Record<string, () => string> = { Y: () => String(b[0]), m: () => p2(b[1] + 1), d: () => p2(b[2]), e: () => String(b[2]).padStart(2, " "), H: () => p2(b[3]), I: () => p2(((b[3] + 11) % 12) + 1), M: () => p2(b[4]), S: () => p2(b[5]), p: () => (b[3] < 12 ? "AM" : "PM"), j: () => p2(b[7] + 1, 3), a: () => WD[b[6]].slice(0, 3), A: () => WD[b[6]], b: () => MO[b[1]].slice(0, 3), h: () => MO[b[1]].slice(0, 3), B: () => MO[b[1]], y: () => p2(b[0] % 100), Z: () => "UTC", z: () => "+0000", s: () => String(mktime(b)), u: () => String(b[6] || 7), w: () => String(b[6]), "%": () => "%", T: () => `${p2(b[3])}:${p2(b[4])}:${p2(b[5])}`, D: () => `${p2(b[1] + 1)}/${p2(b[2])}/${p2(b[0] % 100)}`, F: () => `${b[0]}-${p2(b[1] + 1)}-${p2(b[2])}`, c: () => `${WD[b[6]].slice(0, 3)} ${MO[b[1]].slice(0, 3)} ${String(b[2]).padStart(2, " ")} ${p2(b[3])}:${p2(b[4])}:${p2(b[5])} ${b[0]}` };
  return str1("formatted", fmt).replace(/%([A-Za-z%])/g, (m, c: string) => (map[c] ? map[c]() : m));
}
function strptime(s: V, fmt: string) {
  const order: string[] = [];
  const re = str1("parsed", fmt).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%([A-Za-z%])/g, (_, c: string) => {
    const g: Record<string, string> = { Y: "(\\d{4})", m: "(\\d{1,2})", d: "(\\d{1,2})", e: "\\s?(\\d{1,2})", H: "(\\d{1,2})", M: "(\\d{1,2})", S: "(\\d{1,2})", j: "(\\d{1,3})", y: "(\\d{2})", b: "([A-Za-z]{3})", B: "([A-Za-z]+)", a: "[A-Za-z]{3}", A: "[A-Za-z]+", Z: "[A-Za-z]+", z: "([+-]\\d{4}|Z)", s: "(\\d+)", T: "(\\d{1,2}):(\\d{1,2}):(\\d{1,2})", "%": "%" };
    if (!(c in g)) fail(`strptime: %${c} is not supported`);
    if (c === "T") order.push("H", "M", "S"); else if (/\(/.test(g[c])) order.push(c);
    return g[c];
  });
  const m = str1("parsed", s).match(new RegExp(`^${re}$`));
  if (!m) fail(`date "${s}" does not match format "${fmt}"`);
  let [y, mo, d, h, mi, se, off] = [1900, 0, 1, 0, 0, 0, 0];
  order.forEach((c, i) => { const v = m![i + 1]; if (c === "Y") y = +v; else if (c === "y") y = 1900 + +v + (+v < 69 ? 100 : 0); else if (c === "m") mo = +v - 1; else if (c === "d" || c === "e") d = +v; else if (c === "H") h = +v; else if (c === "M") mi = +v; else if (c === "S") se = +v; else if (c === "b" || c === "B") mo = MO.findIndex((x) => x.slice(0, 3).toLowerCase() === v.slice(0, 3).toLowerCase()); else if (c === "z") off = v === "Z" ? 0 : (v[0] === "-" ? -1 : 1) * (+v.slice(1, 3) * 60 + +v.slice(3)); else if (c === "s") { const g = gm(+v); [y, mo, d, h, mi, se] = g; } else if (c === "j") { mo = 0; d = +v; } });
  return gm(Date.UTC(y, mo, d, h, mi, se) / 1000 - off * 60);
}

const NATIVE: Record<string, Nat> = {
  "empty/0": function* () { /* no output */ },
  "not/0": val((x) => !truthy(x)),
  "error/0": val((x) => { throw new JqErr(x); }),
  "error/1": val((_, m) => { throw new JqErr(m); }),
  "path/1": function* (x, a, env, p) { if (p) fail("Invalid path expression"); for (const [, pp] of run(a[0], x, env, [])) yield [pp, null]; },
  "getpath/1": function* (x, a, env, p) { for (const pp of ev(a[0], x, env)) { if (!Array.isArray(pp)) fail("Path must be specified as an array"); yield [getpath(x, pp), at(p, ...pp)]; } },
  "setpath/2": val((x, pp, v) => (Array.isArray(pp) ? setpath(x, pp, v) : fail("Path must be specified as an array"))),
  "delpaths/1": val((x, ps) => (Array.isArray(ps) ? delpaths(x, ps) : fail("Paths must be specified as an array"))),
  "recurse/0": function* rec(x, a, env, p): Out { yield [x, p]; if (Array.isArray(x)) for (let i = 0; i < x.length; i++) yield* rec(x[i], a, env, at(p, i)); else if (typeOf(x) === "object") for (const k of Object.keys(x)) yield* rec(x[k], a, env, at(p, k)); },
  "limit/2": function* (x, a, env, p) { for (const n of ev(a[0], x, env)) { if (n === 0) continue; let i = 0; for (const r of run(a[1], x, env, p)) { yield r; if (n > 0 && ++i >= n) break; } } },
  "first/1": function* (x, a, env, p) { for (const r of run(a[0], x, env, p)) { yield r; return; } },
  "last/1": function* (x, a, env, p) { let l: [V, Path | null] | undefined; for (const r of run(a[0], x, env, p)) l = r; if (l) yield l; },
  "isempty/1": function* (x, a, env) { for (const _ of ev(a[0], x, env)) { yield [false, null]; return; } yield [true, null]; },
  "range/3": function* (x, a, env) { for (const [from, upto, by] of cart(a, x, env)) { if ([from, upto, by].some((n) => typeof n !== "number")) fail("Range bounds must be numeric"); if (by > 0) for (let i = from; i < upto; i += by) yield [i, null]; else if (by < 0) for (let i = from; i > upto; i += by) yield [i, null]; } },
  "length/0": val((x) => (x === null ? 0 : typeof x === "boolean" ? fail(`boolean (${x}) has no length`) : typeof x === "number" ? Math.abs(x) : typeof x === "string" ? [...x].length : Array.isArray(x) ? x.length : Object.keys(x).length)),
  "utf8bytelength/0": val((x) => utf8(str1("utf8bytelength", x)).length),
  "type/0": val(typeOf),
  "keys/0": val((x) => keysOf(x, true)), "keys_unsorted/0": val((x) => keysOf(x, false)),
  "has/1": val((x, k) => (typeOf(x) === "object" && typeof k === "string" ? own(x, k) : Array.isArray(x) && typeof k === "number" ? k >= 0 && k < x.length : fail(`Cannot check whether ${typeOf(x)} has a ${typeOf(k)} key`))),
  "contains/1": val(contains),
  "to_entries/0": val((x) => keysOf(x, false).map((k) => ({ key: k, value: x[k] }))),
  "add/0": val((x) => (Array.isArray(x) || typeOf(x) === "object" ? Object.values(x).reduce((s: V, v) => arith("+", s, v), null) : x === null ? null : fail(`Cannot iterate over ${typeOf(x)}`))),
  "tostring/0": val(tostr), "tojson/0": val((x) => toJson(x)),
  "fromjson/0": val((x) => { try { return JSON.parse(str1("parsed as JSON", x)); } catch { return fail(`${short(x)} cannot be parsed as JSON`); } }),
  "tonumber/0": val((x) => (typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" && !isNaN(Number(x)) ? Number(x) : fail(`Cannot parse '${tostr(x)}' as a number`))),
  "ascii_downcase/0": val((x) => str1("lowercased", x).replace(/[A-Z]/g, (c) => c.toLowerCase())),
  "ascii_upcase/0": val((x) => str1("uppercased", x).replace(/[a-z]/g, (c) => c.toUpperCase())),
  "explode/0": val((x) => Array.from(str1("exploded", x), (c) => c.codePointAt(0))),
  "implode/0": val((x) => (Array.isArray(x) ? String.fromCodePoint(...x) : fail("Cannot implode a non-array"))),
  "ltrimstr/1": val((x, s) => (typeof x === "string" && typeof s === "string" && x.startsWith(s) ? x.slice(s.length) : x)),
  "rtrimstr/1": val((x, s) => (typeof x === "string" && typeof s === "string" && x.endsWith(s) && s ? x.slice(0, -s.length) : x)),
  "startswith/1": val((x, s) => (typeof x === "string" && typeof s === "string" ? x.startsWith(s) : fail("startswith() requires string inputs"))),
  "endswith/1": val((x, s) => (typeof x === "string" && typeof s === "string" ? x.endsWith(s) : fail("endswith() requires string inputs"))),
  "trim/0": val((x) => str1("trimmed", x).trim()), "ltrim/0": val((x) => str1("trimmed", x).trimStart()), "rtrim/0": val((x) => str1("trimmed", x).trimEnd()),
  "split/1": val((x, s) => split(str1("split", x), str1("used as a separator", s))),
  "split/2": val((x, re, f) => { const s = str1("split", x), ms = matches(s, re, (f ?? "") + "g"), cps = [...s], out: string[] = []; let pos = 0; for (const m of ms) { out.push(cps.slice(pos, m.offset).join("")); pos = m.offset + m.length; } out.push(cps.slice(pos).join("")); return out; }),
  "join/1": val((x, sep) => (Array.isArray(x) ? x.map((v) => (v === null ? "" : typeof v === "string" ? v : typeof v === "object" ? fail(`Cannot join with ${typeOf(v)}`) : String(v))).join(str1("used as a separator", sep)) : fail(`Cannot iterate over ${typeOf(x)}`))),
  "test/1": val((x, re) => matches(x, re, null).length > 0), "test/2": val((x, re, f) => matches(x, re, f).length > 0),
  "match/1": function* (x, a, env) { for (const re of ev(a[0], x, env)) for (const m of matches(x, re, null)) yield [m, null]; },
  "match/2": function* (x, a, env) { for (const [re, f] of cart(a, x, env)) for (const m of matches(x, re, f)) yield [m, null]; },
  "capture/1": function* (x, a, env) { for (const re of ev(a[0], x, env)) for (const m of matches(x, re, null)) yield [captureObj(m), null]; },
  "capture/2": function* (x, a, env) { for (const [re, f] of cart(a, x, env)) for (const m of matches(x, re, f)) yield [captureObj(m), null]; },
  "scan/1": function* (x, a, env) { for (const re of ev(a[0], x, env)) for (const m of matches(x, re, "g")) yield [m.captures.length ? m.captures.map((c: V) => c.string) : m.string, null]; },
  "scan/2": function* (x, a, env) { for (const [re, f] of cart(a, x, env)) for (const m of matches(x, re, "g" + (f ?? ""))) yield [m.captures.length ? m.captures.map((c: V) => c.string) : m.string, null]; },
  "sub/2": (x, a, env) => subst(x, a, env, false), "sub/3": (x, a, env) => subst(x, a, env, false),
  "gsub/2": (x, a, env) => subst(x, a, env, true), "gsub/3": (x, a, env) => subst(x, a, env, true),
  "indices/1": val((x, i) => (x === null ? null : typeof x === "string" ? (() => { const r: number[] = []; if (!i) return r; for (let k = x.indexOf(i); k >= 0; k = x.indexOf(i, k + 1)) r.push(k); return r; })() : index(x, Array.isArray(i) ? i : [i]))),
  "sort/0": val((x) => (Array.isArray(x) ? sortV(x) : fail(`${typeOf(x)} (${short(x)}) cannot be sorted, as it is not an array`))),
  "sort_by/1": function* (x, a, env) { yield [sortBy(x, a[0], env).map((e) => e.v), null]; },
  "group_by/1": function* (x, a, env) { const out: V[][] = []; let prev: V; for (const e of sortBy(x, a[0], env)) { if (out.length && eq(prev, e.k)) out[out.length - 1].push(e.v); else out.push([e.v]); prev = e.k; } yield [out, null]; },
  "unique_by/1": function* (x, a, env) { const out: V[] = []; let prev: V, any = false; for (const e of sortBy(x, a[0], env)) { if (!any || !eq(prev, e.k)) out.push(e.v); prev = e.k; any = true; } yield [out, null]; },
  "min_by/1": function* (x, a, env) { const s = sortBy(x, a[0], env); yield [s.length ? s[0].v : null, null]; },
  "max_by/1": function* (x, a, env) { const s = byKey(x, a[0], env); let best: (typeof s)[0] | undefined; for (const e of s) if (!best || cmp(e.k, best.k) >= 0) best = e; yield [best ? best.v : null, null]; },
  "unique/0": val((x) => sortV(x).filter((v, i, s) => !i || !eq(v, s[i - 1]))),
  "min/0": val((x) => (x.length ? sortV(x)[0] : null)), "max/0": val((x) => (x.length ? x.reduce((m: V, v: V) => (cmp(v, m) >= 0 ? v : m)) : null)),
  "reverse/0": val((x) => (x === null ? [] : typeof x === "string" ? [...x].reverse().join("") : Array.isArray(x) ? [...x].reverse() : fail(`Cannot reverse ${typeOf(x)}`))),
  "flatten/0": val((x) => (Array.isArray(x) ? x.flat(Infinity) : fail("Cannot flatten a non-array"))),
  "flatten/1": val((x, d) => (d < 0 ? fail("flatten depth must not be negative") : Array.isArray(x) ? x.flat(d) : fail("Cannot flatten a non-array"))),
  "tostream/0": function* (x) { const go = function* (v: V, p: Path): Generator<V> { const ks = Array.isArray(v) ? v.map((_, i) => i) : typeOf(v) === "object" ? Object.keys(v) : []; if (!ks.length) { yield [p, v]; return; } for (const k of ks) yield* go(v[k], [...p, k]); yield [[...p, ks[ks.length - 1]]]; }; for (const e of go(x, [])) yield [e, null]; },
  "infinite/0": val(() => Infinity), "nan/0": val(() => NaN), "isinfinite/0": val((x) => x === Infinity || x === -Infinity), "isnan/0": val((x) => Number.isNaN(x)), "isnormal/0": val((x) => typeof x === "number" && isFinite(x) && x !== 0),
  "floor/0": num1(Math.floor), "ceil/0": num1(Math.ceil), "round/0": num1((n) => (n < 0 ? -Math.round(-n) : Math.round(n))), "sqrt/0": num1(Math.sqrt), "fabs/0": num1(Math.abs), "abs/0": val((x) => (typeof x === "number" ? Math.abs(x) : fail(`${typeOf(x)} (${short(x)}) has no absolute value`))),
  "log/0": num1(Math.log), "log2/0": num1(Math.log2), "log10/0": num1(Math.log10), "exp/0": num1(Math.exp), "exp2/0": num1((n) => 2 ** n), "exp10/0": num1((n) => 10 ** n), "trunc/0": num1(Math.trunc),
  "pow/2": val((_, a, b) => a ** b),
  "now/0": val(() => Date.now() / 1000), "gmtime/0": val((x) => gm(x)), "mktime/0": val(mktime),
  "strftime/1": val((x, f) => strftime(x, f)), "strptime/1": val((x, f) => strptime(x, f)),
  "todate/0": val((x) => strftime(x, "%Y-%m-%dT%H:%M:%SZ")), "fromdate/0": val((x) => mktime(strptime(x, "%Y-%m-%dT%H:%M:%SZ"))),
  "dateadd/2": val((x, u, n) => (u === "seconds" ? x + n : fail("dateadd only supports seconds"))),
  "env/0": val(() => ({})), "builtins/0": val(() => Object.keys(NATIVE)),
  "debug/0": function* (x) { yield [x, null]; }, "debug/1": function* (x) { yield [x, null]; }, "stderr/0": function* (x) { yield [x, null]; },
  "input_line_number/0": val(() => 0), "halt/0": val(() => fail("halt is not supported")),
};
for (const [name, fn] of Object.entries(FORMATS)) NATIVE[`@${name}/0`] = val((x) => fn(x));

const PRELUDE = `
def map(f): [.[] | f];
def select(f): if f then . else empty end;
def recurse(f): def r: ., (f | r); r;
def recurse(f; cond): def r: ., (f | select(cond) | r); r;
def values: select(. != null); def nulls: select(. == null); def booleans: select(type == "boolean"); def numbers: select(type == "number");
def strings: select(type == "string"); def arrays: select(type == "array"); def objects: select(type == "object");
def iterables: select(type|. == "array" or . == "object"); def scalars: select(type|. != "array" and . != "object");
def with_entries(f): to_entries | map(f) | from_entries;
def map_values(f): .[] |= f;
def del(f): delpaths([path(f)]);
def paths: path(..) | select(length > 0);
def paths(node_filter): . as $dot | paths | select(. as $p | $dot | getpath($p) | node_filter);
def leaf_paths: paths(scalars);
def any: reduce .[] as $x (false; . or $x); def all: reduce .[] as $x (true; . and $x);
def any(f): reduce (.[] | f) as $x (false; . or $x); def all(f): reduce (.[] | f) as $x (true; . and $x);
def any(g; cond): isempty(first(g | cond | select(.))) | not;
def all(g; cond): isempty(first(g | cond | select(. | not)));
def add(f): reduce f as $x (null; . + $x);
def range($n): range(0; $n; 1); def range($a; $b): range($a; $b; 1);
def in(xs): . as $x | xs | has($x); def inside(xs): . as $x | xs | contains($x);
def walk(f): def w: if type == "object" then map_values(w) elif type == "array" then map(w) else . end | f; w;
def first: .[0]; def last: .[-1]; def nth($n): .[$n]; def nth($n; f): if $n < 0 then error("Out of bounds negative array index") else last(limit($n + 1; f)) end;
def until(cond; update): def _u: if cond then . else (update | _u) end; _u;
def while(cond; update): def _w: if cond then ., (update | _w) else empty end; _w;
def repeat(f): def _r: f | (., _r); _r;
def index($i): indices($i) | .[0]; def rindex($i): indices($i) | .[-1:][0];
def todateiso8601: todate; def fromdateiso8601: fromdate; def dateadd(u; n): . + n; def date: todate;
def finites: select(isinfinite or isnan | not); def normals: select(isnormal);
def combinations: if length == 0 then [] else .[0][] as $x | (.[1:] | combinations) as $w | [$x] + $w end;
def combinations(n): . as $dot | [range(n)] | map($dot) | combinations;
def transpose: if . == [] then [] else . as $in | (map(length) | max) as $max | [range(0; $max) as $j | [range(0; $in | length) as $i | $in[$i][$j]]] end;
def pick(pathexps): . as $top | reduce path(pathexps) as $p (null; setpath($p; $top | getpath($p)));
def IN(s): any(s == .; .); def IN(src; s): any(src == s; .);
def INDEX(stream; idx_expr): reduce stream as $row ({}; .[$row | idx_expr | tostring] |= $row);
def INDEX(idx_expr): INDEX(.[]; idx_expr);
def toarray: if type == "array" then . else [.] end;
def splits($re; flags): split($re; flags) | .[]; def splits($re): splits($re; null);
def from_entries: reduce .[] as $x ({}; . + { ($x | if .key == null then .k // .name // .Name // .K // .Key else .key end | if type == "string" then . elif type == "null" then error("Cannot use null (null) as object key") else tojson end): ($x | if has("value") then .value else .v end) });
def input: error("No more inputs"); def inputs: empty;
def halt_error: error(.); def halt_error(code): error(.);
`;

let ROOT: Env | null = null;
function root(): Env {
  if (ROOT) return ROOT;
  const fns: Record<string, Fn> = Object.create(null), env: Env = { vars: Object.create(null), fns };
  let n: N = parse(PRELUDE + " .");
  while (n.t === "def") { fns[`${n.name}/${n.params.length}`] = { params: n.params, body: n.body, env }; n = n.rest; }
  return (ROOT = env);
}
export function jq(program: string, input: V, vars: Record<string, V> = {}): V[] {
  const env = root(), out: V[] = [];
  for (const v of ev(parse(program), input, { vars: Object.assign(Object.create(env.vars), vars), fns: env.fns })) { out.push(v); if (out.length > 100000) fail("Too many results"); }
  return out;
}
