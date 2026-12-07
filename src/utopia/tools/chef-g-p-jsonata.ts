/* eslint-disable @typescript-eslint/no-explicit-any */
import { b64, str, unb64, utf8 } from "./kit";

// A JSONata interpreter: path navigation with sequences, predicates, grouping, ordering, lambdas, variables and the standard function library.

type V = any;
type N = { t: string; [k: string]: any };
type Env = Record<string, V>;
type Fn = { lambda: true; params: string[]; body: N; env: Env; input: V } | { native: (args: V[], input: V) => V; ctx: number }; // ctx 1: use the context when called with no arguments; 2: also when the first argument is not a string

const fail = (m: string): never => { throw new Error(m); };
const SEQ = Symbol("sequence");
const seq = (a: V[] = []): V[] => Object.defineProperty(a, SEQ, { value: true });
const isSeq = (a: V) => Array.isArray(a) && (a as any)[SEQ];
const collapse = (a: V[]): V => (a.length === 0 ? undefined : a.length === 1 && !(a as any).keep ? a[0] : a);
const arr = (v: V): V[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const isFn = (v: V) => !!v && typeof v === "object" && ("lambda" in v || "native" in v);
const isObj = (v: V) => !!v && typeof v === "object" && !Array.isArray(v) && !isFn(v) && !(v instanceof RegExp);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

// ---------- lexer ----------
type Tok = { t: string; v?: any };
const OPS = ["..", ":=", "!=", ">=", "<=", "**", "~>", ".", "[", "]", "{", "}", "(", ")", ",", "@", "#", ";", ":", "?", "+", "-", "*", "/", "%", "|", "=", "<", ">", "^", "&", "!", "~"];
function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, m: RegExpMatchArray | null;
  const operand = () => { const p = out[out.length - 1]; return p && (p.t !== "op" || [")", "]", "}"].includes(p.v)); };
  while (i < src.length) {
    const rest = src.slice(i);
    if ((m = rest.match(/^(\s+|\/\*[\s\S]*?\*\/)/))) { i += m[0].length; continue; }
    if (rest[0] === "/" && !operand()) {
      let j = 1, cls = false;
      for (; j < rest.length && (rest[j] !== "/" || cls); j++) { if (rest[j] === "\\") j++; else if (rest[j] === "[") cls = true; else if (rest[j] === "]") cls = false; }
      const flags = rest.slice(j + 1).match(/^[im]*/)![0];
      out.push({ t: "regex", v: new RegExp(rest.slice(1, j), flags + "g") }); i += j + 1 + flags.length; continue;
    }
    if (rest[0] === '"' || rest[0] === "'") {
      let j = 1, s = "";
      for (; j < rest.length && rest[j] !== rest[0]; j++) {
        if (rest[j] !== "\\") { s += rest[j]; continue; }
        const c = rest[++j];
        if (c === "u") { s += String.fromCharCode(parseInt(rest.slice(j + 1, j + 5), 16)); j += 4; } else s += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" } as Record<string, string>)[c] ?? c;
      }
      if (j >= rest.length) fail("Unterminated string");
      out.push({ t: "str", v: s }); i += j + 1; continue;
    }
    if (rest[0] === "`") { const e = rest.indexOf("`", 1); if (e < 0) fail("Unterminated quoted name"); out.push({ t: "name", v: rest.slice(1, e) }); i += e + 1; continue; }
    if ((m = rest.match(/^(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/))) { out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; continue; }
    if ((m = rest.match(/^\$[A-Za-z0-9_$]*/))) { out.push({ t: "var", v: m[0].slice(1) }); i += m[0].length; continue; }
    const op = OPS.find((o) => rest.startsWith(o));
    if (op) { out.push({ t: "op", v: op }); i += op.length; continue; }
    if ((m = rest.match(/^[^\s.[\]{}()",;:?+\-*/%|=<>^&!~@#`']+/))) {
      const w = m[0];
      out.push(["and", "or", "in"].includes(w) ? { t: "op", v: w } : w === "true" || w === "false" ? { t: "lit", v: w === "true" } : w === "null" ? { t: "lit", v: null } : w === "function" || w === "λ" ? { t: "fn" } : { t: "name", v: w });
      i += w.length; continue;
    }
    fail(`Unexpected character "${rest[0]}"`);
  }
  out.push({ t: "eof" });
  return out;
}

// ---------- parser ----------
const LBP: Record<string, number> = { ".": 75, "[": 80, "{": 70, "(": 80, "?": 20, "+": 50, "-": 50, "*": 60, "/": 60, "%": 60, "=": 40, "<": 40, ">": 40, "!=": 40, "<=": 40, ">=": 40, "~>": 40, in: 40, "&": 50, and: 30, or: 25, ":=": 10, "^": 40, "..": 20 };
export function parse(src: string): N {
  const ts = lex(src);
  let k = 0;
  const peekOp = (v: string) => ts[k].t === "op" && ts[k].v === v;
  const expect = (v: string) => (peekOp(v) ? ts[k++] : fail(`Expected "${v}" but found "${ts[k].v ?? ts[k].t}"`));
  const list = (close: string, item: () => N) => { const xs: N[] = []; if (!peekOp(close)) do xs.push(item()); while (peekOp(",") && ++k); expect(close); return xs; };
  function expr(rbp = 0): N {
    let left = nud(ts[k++]);
    while (ts[k].t === "op" && rbp < (LBP[ts[k].v] ?? 0)) left = led(ts[k++].v, left);
    return left;
  }
  function nud(t: Tok): N {
    if (t.t === "num" || t.t === "str" || t.t === "lit" || t.t === "regex") return { t: "lit", v: t.v };
    if (t.t === "name") return { t: "name", v: t.v };
    if (t.t === "var") return { t: "var", v: t.v };
    if (t.t === "fn") {
      expect("(");
      const params = list(")", () => (ts[k].t === "var" ? { t: "var", v: ts[k++].v } : fail("Function parameters must be $variables"))).map((p) => p.v);
      if (peekOp("<")) { while (!peekOp(">")) k++; k++; }
      expect("{"); const body = expr(); expect("}");
      return { t: "lambda", params, body };
    }
    if (t.t !== "op") return fail(`Syntax error near "${t.v ?? t.t}"`);
    switch (t.v) {
      case "-": return { t: "neg", x: expr(70) };
      case "*": return { t: "wild" };
      case "**": return { t: "desc" };
      case "(": { const exprs: N[] = []; if (!peekOp(")")) do exprs.push(expr()); while (peekOp(";") && ++k && !peekOp(")")); expect(")"); return { t: "block", exprs }; }
      case "[": return { t: "array", items: list("]", () => expr()) };
      case "{": return { t: "group", of: null, pairs: pairs() };
    }
    return fail(`Syntax error near "${t.v}"`);
  }
  function pairs(): [N, N][] { return list("}", () => { const key = expr(); expect(":"); return { t: "pair", key, val: expr() }; }).map((p) => [p.key, p.val]); }
  function led(op: string, left: N): N {
    switch (op) {
      case ".": { const r = expr(75); return { t: "path", steps: [...(left.t === "path" ? left.steps : [left]), ...(r.t === "path" ? r.steps : [r])] }; }
      case "[": {
        if (peekOp("]")) { k++; return { ...left, keep: true }; }
        const pred = expr(); expect("]");
        if (left.t === "path") { const steps = [...left.steps]; steps[steps.length - 1] = { t: "pred", of: steps[steps.length - 1], pred }; return { ...left, steps }; }
        return { t: "pred", of: left, pred };
      }
      case "{": return { t: "group", of: left, pairs: pairs() };
      case "(": return { t: "call", fn: left, args: list(")", () => expr()) };
      case "?": { const then = expr(); let els: N | undefined; if (peekOp(":")) { k++; els = expr(); } return { t: "cond", cond: left, then, els }; }
      case ":=": return left.t === "var" ? { t: "bind", v: left.v, x: expr(9) } : fail("The left side of := must be a $variable");
      case "^": {
        expect("(");
        const terms = list(")", () => { const desc = peekOp(">"), asc = peekOp("<"); if (desc || asc) k++; return { t: "term", desc, x: expr() }; });
        return { t: "sort", of: left, terms };
      }
      default: return { t: "bin", op, l: left, r: expr(LBP[op]) };
    }
  }
  const n = expr();
  if (ts[k].t !== "eof") fail(`Syntax error near "${ts[k].v ?? ts[k].t}"`);
  return n;
}

// ---------- evaluator ----------
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(15))));
export const stringify = (v: V, pretty = false): string =>
  typeof v === "string" ? v : typeof v === "number" ? (isFinite(v) ? fmtNum(v) : fail("Cannot stringify a non-finite number")) : v === undefined ? "" : isFn(v) ? "" :
  JSON.stringify(v, (_, x) => (typeof x === "number" && !Number.isInteger(x) ? Number(x.toPrecision(15)) : isFn(x) ? "" : x), pretty ? 2 : undefined);
export function bool(v: V): boolean {
  if (Array.isArray(v)) return v.length === 1 ? bool(v[0]) : v.some(bool);
  if (typeof v === "string") return v.length > 0;
  if (typeof v === "number") return v !== 0;
  if (isObj(v)) return Object.keys(v).length > 0;
  return isFn(v) || v === true;
}
const deepEq = (a: V, b: V): boolean => (a === b ? true : typeof a !== "object" || typeof b !== "object" || !a || !b ? false : Array.isArray(a) !== Array.isArray(b) ? false : JSON.stringify(a) === JSON.stringify(b));
function lookup(v: V, name: string): V {
  if (Array.isArray(v)) { const out = seq(); for (const x of v) { const r = lookup(x, name); if (r === undefined) continue; if (Array.isArray(r)) out.push(...r); else out.push(r); } return collapse(out); }
  return isObj(v) && own(v, name) ? v[name] : undefined;
}
function descendants(v: V, out: V[]) {
  if (Array.isArray(v)) { v.forEach((x) => descendants(x, out)); return; }
  if (isObj(v)) for (const x of Object.values(v)) { if (!Array.isArray(x)) out.push(x); descendants(x, out); }
}

function ev(n: N, input: V, env: Env): V {
  const r = ev0(n, input, env);
  return n.keep && r !== undefined ? Object.assign(seq(arr(r).slice()), { keep: true }) : r;
}
function ev0(n: N, input: V, env: Env): V {
  switch (n.t) {
    case "lit": return n.v;
    case "name": return lookup(input, n.v);
    case "var": return n.v === "" ? input : n.v in env ? env[n.v] : undefined;
    case "wild": { const out = seq(); for (const x of arr(input)) if (isObj(x)) for (const v of Object.values(x)) Array.isArray(v) ? out.push(...v.flat(Infinity)) : out.push(v); return collapse(out); }
    case "desc": { const out = seq(); for (const x of arr(input)) descendants(x, out); return collapse(out); }
    case "neg": { const v = ev(n.x, input, env); return v === undefined ? undefined : typeof v === "number" ? -v : fail("Cannot negate a non-numeric value"); }
    case "block": { const e = Object.create(env); let r: V; for (const x of n.exprs) r = ev(x, input, e); return r; }
    case "array": {
      const out: V[] = [];
      for (const it of n.items) {
        if (it.t === "bin" && it.op === "..") { const r = ev(it, input, env); if (r) out.push(...r); continue; }
        const v = ev(it, input, env);
        if (v === undefined) continue;
        if (it.t === "array" || !Array.isArray(v)) out.push(v); else out.push(...v);
      }
      return out;
    }
    case "path": {
      let cur: V[] = Array.isArray(input) && n.steps[0].t !== "var" ? input : [input];
      n.steps.forEach((step: N, i: number) => {
        const out = seq();
        for (const item of i === 0 && n.steps[0].t === "var" ? [input] : cur) {
          const r = ev(step, item, env);
          if (r === undefined) continue;
          if (Array.isArray(r) && step.t !== "array" && !(r as any).keep) out.push(...r); else out.push(r);
        }
        cur = out;
      });
      return n.keep ? Object.assign(cur, { keep: true }) : collapse(cur);
    }
    case "pred": {
      const base = ev(n.of, input, env);
      if (base === undefined) return undefined;
      const items = arr(base), out = seq();
      items.forEach((item, i) => {
        const r = ev(n.pred, item, env);
        const idx = typeof r === "number" ? [r] : Array.isArray(r) && r.length && r.every((x) => typeof x === "number") ? r : null;
        if (idx ? idx.some((j: number) => Math.floor(j < 0 ? items.length + j : j) === i) : bool(r)) out.push(item);
      });
      return collapse(out);
    }
    case "group": {
      const items = n.of ? arr(ev(n.of, input, env)) : Array.isArray(input) ? input : [input];
      const groups = new Map<string, { items: V[]; val: N }>();
      for (const item of items) for (const [kn, vn] of n.pairs as [N, N][]) {
        const key = ev(kn, item, env);
        if (key === undefined) continue;
        if (typeof key !== "string") fail(`Object key must be a string, got ${JSON.stringify(key)}`);
        const g = groups.get(key);
        if (g) { if (g.val !== vn) fail(`Multiple key definitions evaluate to the same key: ${key}`); g.items.push(item); } else groups.set(key, { items: [item], val: vn });
      }
      const o: Record<string, V> = {};
      for (const [key, g] of groups) { const v = ev(g.val, g.items.length === 1 ? g.items[0] : seq(g.items), env); if (v !== undefined) Object.defineProperty(o, key, { value: v, enumerable: true, writable: true, configurable: true }); }
      return o;
    }
    case "sort": {
      const items = arr(ev(n.of, input, env)).map((v, i) => ({ v, i, k: n.terms.map((t: N) => ev(t.x, v, env)) }));
      items.sort((a, b) => {
        for (let j = 0; j < n.terms.length; j++) {
          const x = a.k[j], y = b.k[j];
          if (x === y) continue;
          if (x === undefined) return 1; if (y === undefined) return -1;
          if (typeof x !== typeof y || (typeof x !== "number" && typeof x !== "string")) fail("The expressions within an order-by clause must evaluate to numeric or string values");
          return (x < y ? -1 : 1) * (n.terms[j].desc ? -1 : 1);
        }
        return a.i - b.i;
      });
      return collapse(seq(items.map((x) => x.v)));
    }
    case "cond": { const c = ev(n.cond, input, env); return bool(c) ? ev(n.then, input, env) : n.els ? ev(n.els, input, env) : undefined; }
    case "bind": { const v = ev(n.x, input, env); env[n.v] = v; return v; }
    case "lambda": return { lambda: true, params: n.params, body: n.body, env, input } as Fn;
    case "call": {
      const fn = ev(n.fn, input, env);
      if (!isFn(fn)) fail(`Attempted to invoke a non-function${n.fn.t === "var" ? `: $${n.fn.v}` : ""}`);
      return apply(fn, n.args.map((a: N) => ev(a, input, env)), input);
    }
    case "bin": return binop(n, input, env);
  }
  return fail(`Unknown expression ${n.t}`);
}
export function apply(fn: Fn, args: V[], input: V): V {
  if ("native" in fn) return fn.native(input !== undefined && ((fn.ctx && !args.length) || (fn.ctx === 2 && typeof args[0] !== "string" && typeof input === "string")) ? [input, ...args] : args, input);
  const e = Object.create(fn.env);
  fn.params.forEach((p, i) => (e[p] = args[i]));
  return ev(fn.body, fn.input, e);
}
const arity = (f: Fn) => ("lambda" in f ? f.params.length : 1);
function binop(n: N, input: V, env: Env): V {
  const { op } = n;
  if (op === "and") return bool(ev(n.l, input, env)) && bool(ev(n.r, input, env));
  if (op === "or") return bool(ev(n.l, input, env)) || bool(ev(n.r, input, env));
  if (op === "~>") {
    const l = ev(n.l, input, env);
    if (n.r.t === "call") { const f = ev(n.r.fn, input, env); return apply(f, [l, ...n.r.args.map((a: N) => ev(a, input, env))], input); }
    const f = ev(n.r, input, env);
    return isFn(f) ? apply(f, [l], input) : fail("The right side of ~> must be a function");
  }
  const l = ev(n.l, input, env), r = ev(n.r, input, env);
  switch (op) {
    case "&": return stringify(l) + stringify(r);
    case "=": return l !== undefined && r !== undefined && deepEq(l, r);
    case "!=": return l !== undefined && r !== undefined && !deepEq(l, r);
    case "in": return l !== undefined && arr(r).some((x) => deepEq(x, l));
    case "..": {
      if (l === undefined || r === undefined) return undefined;
      if (!Number.isInteger(l) || !Number.isInteger(r)) fail("The operands of the range operator (..) must be integers");
      if (r - l > 1e7) fail("The size of the sequence allocated by the range operator (..) must not exceed 1e7");
      return Array.from({ length: Math.max(0, r - l + 1) }, (_, i) => l + i);
    }
    case "<": case "<=": case ">": case ">=": {
      if (l === undefined || r === undefined) return undefined;
      if (!((typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string"))) fail(`The values ${stringify(l)} and ${stringify(r)} cannot be compared`);
      return op === "<" ? l < r : op === "<=" ? l <= r : op === ">" ? l > r : l >= r;
    }
  }
  if (l === undefined || r === undefined) return undefined;
  if (typeof l !== "number" || typeof r !== "number") fail(`The ${typeof l !== "number" ? "left" : "right"} side of the "${op}" operator must evaluate to a number`);
  return op === "+" ? l + r : op === "-" ? l - r : op === "*" ? l * r : op === "/" ? l / r : l % r;
}

// ---------- function library ----------
const num = (v: V, name: string) => (typeof v === "number" ? v : fail(`Argument 1 of function "${name}" must be a number`));
const strArg = (v: V, name: string) => (typeof v === "string" ? v : fail(`Argument 1 of function "${name}" must be a string`));
const nums = (v: V, name: string) => arr(v).map((x) => (typeof x === "number" ? x : fail(`Argument 1 of function "${name}" must be an array of numbers`)));
const call = (f: V, args: V[]) => apply(f, args.slice(0, Math.max(1, arity(f))), undefined);
function roundEven(n: number, p = 0) {
  const shift = (x: number, e: number) => { const [m, ex = "0"] = String(x).split("e"); return Number(`${m}e${Number(ex) + e}`); };
  let v = shift(n, p), r = Math.round(v);
  if (Math.abs(v % 1) === 0.5 && r % 2 !== 0) r -= 1;
  return shift(r, -p);
}
function formatNumber(n: number, picture: string) {
  const m = picture.match(/^([^#0,.]*)([#0,]*)(?:\.([0#]*))?([^#0,.]*)$/);
  if (!m) fail(`Unsupported picture string "${picture}"`);
  const [, pre, intPart, frac = "", post] = m!, minFrac = (frac.match(/0/g) ?? []).length, maxFrac = frac.length, minInt = (intPart.match(/0/g) ?? []).length;
  const pct = post.includes("%") ? 100 : post.includes("‰") ? 1000 : 1, v = Math.abs(n * pct);
  let [i, f = ""] = v.toFixed(maxFrac).split(".");
  f = f.replace(/0+$/, "").padEnd(minFrac, "0");
  i = i.replace(/^0+(?=\d)/, "").padStart(minInt, "0");
  if (i === "0" && minInt === 0 && f) i = "";
  const g = intPart.lastIndexOf(",") >= 0 ? intPart.length - intPart.lastIndexOf(",") - 1 : 0;
  if (g) i = i.replace(new RegExp(`\\B(?=(\\d{${g}})+(?!\\d))`, "g"), ",");
  return `${n < 0 ? "-" : ""}${pre}${i}${f ? "." + f : ""}${post}`;
}
const toRegex = (p: V) => (p instanceof RegExp ? new RegExp(p.source, p.flags.includes("g") ? p.flags : p.flags + "g") : null);
const NATIVES: Record<string, [number, (a: V[], input: V) => V]> = {
  sum: [0, ([a]) => (a === undefined ? undefined : nums(a, "sum").reduce((s, x) => s + x, 0))],
  count: [0, ([a]) => arr(a).length],
  max: [0, ([a]) => (a === undefined || !arr(a).length ? undefined : Math.max(...nums(a, "max")))],
  min: [0, ([a]) => (a === undefined || !arr(a).length ? undefined : Math.min(...nums(a, "min")))],
  average: [0, ([a]) => (a === undefined || !arr(a).length ? undefined : nums(a, "average").reduce((s, x) => s + x, 0) / arr(a).length)],
  string: [1, ([v, pretty]) => (v === undefined ? undefined : stringify(v, !!pretty))],
  length: [2, ([s]) => (s === undefined ? undefined : [...strArg(s, "length")].length)],
  substring: [2, ([s, start, len]) => { if (s === undefined) return undefined; const c = [...strArg(s, "substring")], b = start < 0 ? Math.max(0, c.length + start) : start; return c.slice(b, len === undefined ? undefined : b + Math.max(0, len)).join(""); }],
  substringBefore: [2, ([s, c]) => (s === undefined ? undefined : s.includes(c) ? s.slice(0, s.indexOf(c)) : s)],
  substringAfter: [2, ([s, c]) => (s === undefined ? undefined : s.includes(c) ? s.slice(s.indexOf(c) + c.length) : s)],
  uppercase: [2, ([s]) => (s === undefined ? undefined : strArg(s, "uppercase").toUpperCase())],
  lowercase: [2, ([s]) => (s === undefined ? undefined : strArg(s, "lowercase").toLowerCase())],
  trim: [2, ([s]) => (s === undefined ? undefined : strArg(s, "trim").replace(/\s+/g, " ").trim())],
  pad: [2, ([s, w, ch = " "]) => { if (s === undefined) return undefined; const n = [...s].length, fill = ch.repeat(Math.max(0, Math.abs(w) - n)).slice(0, Math.max(0, Math.abs(w) - n)); return w < 0 ? fill + s : s + fill; }],
  contains: [2, ([s, p]) => (s === undefined ? undefined : p instanceof RegExp ? new RegExp(p.source, p.flags.replace("g", "")).test(s) : s.includes(p))],
  split: [2, ([s, sep, limit]) => { if (s === undefined) return undefined; const r = sep instanceof RegExp ? s.split(new RegExp(sep.source, sep.flags.replace("g", ""))) : s.split(sep); return limit === undefined ? r : r.slice(0, limit); }],
  join: [0, ([a, sep = ""]) => (a === undefined ? undefined : arr(a).map((x) => (typeof x === "string" ? x : fail('Argument 1 of function "join" must be an array of strings'))).join(sep))],
  replace: [2, ([s, p, rep, limit]) => {
    if (s === undefined) return undefined;
    const re = toRegex(p) ?? new RegExp(String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    let n = 0;
    return s.replace(re, (...m: V[]) => {
      if (limit !== undefined && n++ >= limit) return m[0];
      const groups = m.slice(1, -2).filter((x) => typeof x === "string" || x === undefined);
      return isFn(rep) ? call(rep, [{ match: m[0], index: m[m.length - 2], groups }]) : String(rep).replace(/\$(\d)/g, (_, d: string) => (d === "0" ? m[0] : groups[+d - 1] ?? ""));
    });
  }],
  match: [2, ([s, p, limit]) => { if (s === undefined) return undefined; const re = toRegex(p) ?? fail("$match requires a regular expression"); const out = seq([...s.matchAll(re)].map((m) => ({ match: m[0], index: m.index, groups: m.slice(1) }))); return collapse(limit === undefined ? out : seq(out.slice(0, limit))); }],
  number: [1, ([v]) => (v === undefined ? undefined : typeof v === "number" ? v : typeof v === "boolean" ? +v : typeof v === "string" && /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$|^0[xob][0-9a-f]+$/i.test(v) ? Number(v) : fail(`Unable to cast value to a number: ${JSON.stringify(v)}`))],
  abs: [1, ([v]) => (v === undefined ? undefined : Math.abs(num(v, "abs")))], floor: [1, ([v]) => (v === undefined ? undefined : Math.floor(num(v, "floor")))], ceil: [1, ([v]) => (v === undefined ? undefined : Math.ceil(num(v, "ceil")))],
  round: [1, ([v, p]) => (v === undefined ? undefined : roundEven(num(v, "round"), p ?? 0))],
  power: [0, ([b, e]) => (b === undefined ? undefined : num(b, "power") ** num(e, "power"))], sqrt: [1, ([v]) => (v === undefined ? undefined : v < 0 ? fail("The sqrt function cannot be applied to a negative number") : Math.sqrt(num(v, "sqrt")))],
  random: [0, () => Math.random()],
  formatNumber: [0, ([v, pic]) => (v === undefined ? undefined : formatNumber(num(v, "formatNumber"), pic))],
  formatBase: [0, ([v, radix = 10]) => (v === undefined ? undefined : Math.round(num(v, "formatBase")).toString(radix))],
  boolean: [1, ([v]) => (v === undefined ? undefined : bool(v))], not: [1, ([v]) => (v === undefined ? undefined : !bool(v))], exists: [0, ([v]) => v !== undefined],
  keys: [1, ([o]) => { const ks = [...new Set(arr(o).flatMap((x) => (isObj(x) ? Object.keys(x) : [])))]; return collapse(seq(ks)); }],
  lookup: [0, ([o, k]) => lookup(o, k)],
  spread: [1, ([o]) => (o === undefined ? undefined : collapse(seq(arr(o).flatMap((x) => (isObj(x) ? Object.entries(x).map(([k, v]) => ({ [k]: v })) : [x])))))],
  merge: [0, ([a]) => (a === undefined ? undefined : Object.assign({}, ...arr(a)))],
  append: [0, ([a, b]) => (a === undefined ? b : b === undefined ? a : [...arr(a), ...arr(b)])],
  reverse: [0, ([a]) => (a === undefined ? undefined : [...arr(a)].reverse())],
  distinct: [0, ([a]) => (a === undefined ? undefined : arr(a).filter((x, i, s) => s.findIndex((y) => deepEq(x, y)) === i))],
  sort: [0, ([a, f]) => {
    if (a === undefined) return undefined;
    const xs = [...arr(a)];
    if (f) return xs.sort((x, y) => (bool(call(f, [x, y])) ? 1 : bool(call(f, [y, x])) ? -1 : 0));
    if (!(xs.every((x) => typeof x === "number") || xs.every((x) => typeof x === "string"))) fail('The function "sort" needs a comparator to sort mixed or non-scalar values');
    return xs.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  }],
  shuffle: [0, ([a]) => { const xs = [...arr(a)]; for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; }],
  zip: [0, (as) => Array.from({ length: Math.min(...as.map((a) => arr(a).length)) }, (_, i) => as.map((a) => arr(a)[i]))],
  type: [0, ([v]) => (v === undefined ? undefined : v === null ? "null" : Array.isArray(v) ? "array" : isFn(v) ? "function" : typeof v)],
  map: [0, ([a, f]) => (a === undefined ? undefined : collapse(seq(arr(a).map((x, i, s) => call(f, [x, i, s])).filter((x) => x !== undefined))))],
  filter: [0, ([a, f]) => (a === undefined ? undefined : collapse(seq(arr(a).filter((x, i, s) => bool(call(f, [x, i, s]))))))],
  single: [0, ([a, f]) => { const r = arr(a).filter((x, i, s) => !f || bool(call(f, [x, i, s]))); return r.length === 1 ? r[0] : fail(`Expected exactly one matching value, found ${r.length}`); }],
  reduce: [0, ([a, f, init]) => { if (a === undefined) return undefined; const xs = arr(a); let acc = init === undefined ? xs[0] : init; for (let i = init === undefined ? 1 : 0; i < xs.length; i++) acc = apply(f, [acc, xs[i], i, xs].slice(0, Math.max(2, arity(f))), undefined); return acc; }],
  each: [0, ([o, f]) => (o === undefined ? undefined : collapse(seq(Object.entries(o).map(([k, v]) => call(f, [v, k, o])))))],
  sift: [0, ([o, f]) => { if (o === undefined) return undefined; const r = Object.fromEntries(Object.entries(o).filter(([k, v]) => bool(call(f, [v, k, o])))); return Object.keys(r).length ? r : undefined; }],
  assert: [0, ([c, msg]) => (c ? undefined : fail(msg ?? "$assert() statement failed"))],
  error: [0, ([msg]) => fail(msg ?? "$error() function evaluated")],
  now: [0, () => new Date().toISOString()], millis: [0, () => Date.now()],
  toMillis: [2, ([s]) => { if (s === undefined) return undefined; const t = Date.parse(s); return isNaN(t) ? fail(`Unable to parse timestamp "${s}"`) : t; }],
  fromMillis: [0, ([ms]) => (ms === undefined ? undefined : new Date(num(ms, "fromMillis")).toISOString())],
  base64encode: [2, ([s]) => (s === undefined ? undefined : b64(utf8(s)))], base64decode: [2, ([s]) => (s === undefined ? undefined : str(unb64(s)))],
  encodeUrlComponent: [2, ([s]) => (s === undefined ? undefined : encodeURIComponent(s))], decodeUrlComponent: [2, ([s]) => (s === undefined ? undefined : decodeURIComponent(s))],
  encodeUrl: [2, ([s]) => (s === undefined ? undefined : encodeURI(s))], decodeUrl: [2, ([s]) => (s === undefined ? undefined : decodeURI(s))],
};
const LIB: Env = Object.fromEntries(Object.entries(NATIVES).map(([k, [ctx, native]]) => [k, { native, ctx } as Fn]));

export function jsonata(expression: string, input: V, bindings: Record<string, V> = {}): V {
  const env: Env = Object.assign(Object.create(LIB), bindings);
  env.$ = input;
  const r = ev(parse(expression), input, env);
  return Array.isArray(r) ? r.slice() : r;
}
