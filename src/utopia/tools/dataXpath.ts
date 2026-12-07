// XPath 1.0: full expression grammar, all axes except namespace, the core function library
// (plus ends-with / lower-case / upper-case from XPath 2).
import { serialize, textOf, type XEl, type XNode } from "./dataXml";

type Attr = { type: "attr"; name: string; value: string; parent: XEl };
type N = XNode | Attr;
type Val = N[] | string | number | boolean;
type Test = { kind: "name"; name: string } | { kind: "type"; type: string; arg?: string };
type Step = { axis: string; test: Test; preds: Ast[] };
type Ast =
  | { t: "num"; v: number } | { t: "str"; v: string } | { t: "fn"; name: string; args: Ast[] }
  | { t: "bin"; op: string; a: Ast; b: Ast } | { t: "neg"; a: Ast }
  | { t: "path"; abs: boolean; filter?: Ast; fpreds: Ast[]; steps: Step[] };

const AXES = new Set(["ancestor", "ancestor-or-self", "attribute", "child", "descendant", "descendant-or-self", "following", "following-sibling", "parent", "preceding", "preceding-sibling", "self", "namespace"]);
const TYPES = new Set(["node", "text", "comment", "processing-instruction"]);
const WORD_OPS = ["and", "or", "mod", "div", "*"];
const OPS = new Set(["and", "or", "mod", "div", "*", "/", "//", "|", "+", "-", "=", "!=", "<", "<=", ">", ">="]);

function tokenize(src: string) {
  const toks: string[] = [];
  let p = 0;
  while (p < src.length) {
    const r = src.slice(p);
    const ws = /^\s+/.exec(r);
    if (ws) { p += ws[0].length; continue; }
    const m = /^(\d+(\.\d*)?|\.\d+)/.exec(r) ?? /^("[^"]*"|'[^']*')/.exec(r) ?? /^(\/\/|::|\.\.|!=|<=|>=|[/.@()[\],|+\-=<>*$])/.exec(r) ?? /^[A-Za-z_À-￿][\w.\-·À-￿]*(:([A-Za-z_À-￿][\w.\-·À-￿]*|\*))?/.exec(r);
    if (!m) throw new Error(`XPath: unexpected "${r[0]}" at ${p + 1}`);
    toks.push(m[0]); p += m[0].length;
  }
  return toks;
}

function parseXpath(src: string): Ast {
  const toks = tokenize(src);
  let i = 0;
  const peek = (o = 0) => toks[i + o];
  const opPos = new Set<number>(); // where "*" or a word was read as an operator
  const prevIsOperand = () => { const v = toks[i - 1]; return i > 0 && !["@", "::", "(", "[", ","].includes(v) && !(OPS.has(v) && (!WORD_OPS.includes(v) || opPos.has(i - 1))); };
  const isOp = (v: string) => { if (peek() !== v) return false; if (WORD_OPS.includes(v) && !prevIsOperand()) return false; return true; };
  const eat = (v: string) => { if (peek() !== v) throw new Error(`XPath: expected "${v}" but found ${peek() ? `"${peek()}"` : "the end"}`); i++; };
  const take = () => { opPos.add(i); return toks[i++]; };

  const binary = (next: () => Ast, ops: string[]) => () => { let a = next(); while (ops.some(isOp)) { const op = take(); a = { t: "bin", op, a, b: next() }; } return a; };
  const unary = (): Ast => { if (peek() === "-" && !prevIsOperand()) { take(); return { t: "neg", a: unary() }; } return union(); };
  const union = (): Ast => { let a = path(); while (peek() === "|") { take(); a = { t: "bin", op: "|", a, b: path() }; } return a; };
  const mul = binary(unary, ["*", "div", "mod"]), add = binary(mul, ["+", "-"]), rel = binary(add, ["<", "<=", ">", ">="]), eq = binary(rel, ["=", "!="]), and = binary(eq, ["and"]), or = binary(and, ["or"]);

  const startsStep = (k = 0) => { const v = peek(k); return !!v && (v === "." || v === ".." || v === "@" || v === "*" || /^[A-Za-z_À-￿]/.test(v)); };
  const preds = () => { const ps: Ast[] = []; while (peek() === "[") { i++; ps.push(or()); eat("]"); } return ps; };
  const step = (): Step => {
    if (peek() === ".") { i++; return { axis: "self", test: { kind: "type", type: "node" }, preds: [] }; }
    if (peek() === "..") { i++; return { axis: "parent", test: { kind: "type", type: "node" }, preds: [] }; }
    let axis = "child";
    if (peek() === "@") { i++; axis = "attribute"; }
    else if (peek(1) === "::") { axis = toks[i]; if (!AXES.has(axis)) throw new Error(`XPath: unknown axis ${axis}`); if (axis === "namespace") throw new Error("XPath: the namespace axis isn't supported"); i += 2; }
    const v = toks[i++];
    if (!v) throw new Error("XPath: expected a node test");
    let test: Test;
    if (TYPES.has(v) && peek() === "(") { i++; let arg: string | undefined; if (peek() !== ")") arg = toks[i++].slice(1, -1); eat(")"); test = { kind: "type", type: v, arg }; }
    else if (v === "*" || /^[A-Za-z_À-￿]/.test(v)) test = { kind: "name", name: v };
    else throw new Error(`XPath: unexpected "${v}"`);
    return { axis, test, preds: preds() };
  };
  const rest = (steps: Step[]) => {
    while (peek() === "/" || peek() === "//") {
      if (toks[i++] === "//") steps.push({ axis: "descendant-or-self", test: { kind: "type", type: "node" }, preds: [] });
      steps.push(step());
    }
    return steps;
  };
  function primary(): Ast {
    const v = toks[i];
    if (v === "(") { i++; const e = or(); eat(")"); return e; }
    if (v === "$") throw new Error("XPath: variables aren't supported");
    if (/^["']/.test(v)) { i++; return { t: "str", v: v.slice(1, -1) }; }
    if (/^[\d.]/.test(v)) { i++; return { t: "num", v: Number(v) }; }
    i += 2;
    const args: Ast[] = [];
    if (peek() !== ")") for (;;) { args.push(or()); if (peek() === ",") { i++; continue; } break; }
    eat(")");
    return { t: "fn", name: v, args };
  }
  function path(): Ast {
    const v = peek();
    if (v === "/" || v === "//") {
      i++;
      const steps: Step[] = v === "//" ? [{ axis: "descendant-or-self", test: { kind: "type", type: "node" }, preds: [] }] : [];
      if (v === "//" || startsStep()) { steps.push(step()); rest(steps); }
      return { t: "path", abs: true, fpreds: [], steps };
    }
    const isPrimary = v === "(" || v === "$" || /^["'\d]/.test(v ?? "") || (/^\.\d/.test(v ?? "")) || (/^[A-Za-z_]/.test(v ?? "") && peek(1) === "(" && !TYPES.has(v));
    if (isPrimary) {
      const filter = primary(), fp = preds();
      if (peek() !== "/" && peek() !== "//" && !fp.length) return filter;
      return { t: "path", abs: false, filter, fpreds: fp, steps: rest([]) };
    }
    if (!startsStep()) throw new Error(peek() ? `XPath: unexpected "${peek()}"` : "XPath: expression ended early");
    return { t: "path", abs: false, fpreds: [], steps: rest([step()]) };
  }
  const e = or();
  if (i < toks.length) throw new Error(`XPath: unexpected "${toks[i]}"`);
  return e;
}

/** Evaluate an XPath expression against a parsed document. */
export function evalXpath(doc: XEl, expr: string): Val {
  const ast = parseXpath(expr);
  const attrCache = new Map<XEl, Attr[]>(), order = new Map<N, number>();
  const attrs = (e: XEl) => { let a = attrCache.get(e); if (!a) attrCache.set(e, (a = Object.entries(e.attrs).map(([name, value]) => ({ type: "attr" as const, name, value, parent: e })))); return a; };
  let n = 0;
  const number = (x: N) => { order.set(x, n++); if (x.type === "el") { attrs(x).forEach((a) => order.set(a, n++)); x.kids.forEach(number); } };
  number(doc);
  const sortDoc = (xs: N[]) => [...new Set(xs)].sort((a, b) => order.get(a)! - order.get(b)!);
  const kids = (x: N): XNode[] => (x.type === "el" ? x.kids : []);
  const desc = (x: N, out: N[] = []): N[] => { for (const k of kids(x)) { out.push(k); desc(k, out); } return out; };
  const parent = (x: N): XEl | undefined => x.parent;
  const ancestors = (x: N) => { const out: N[] = []; for (let p = parent(x); p; p = p.parent) out.push(p); return out; };
  const sibs = (x: N) => (x.type === "attr" || !x.parent ? [] : x.parent.kids);

  const axis = (x: N, a: string): N[] => {
    switch (a) {
      case "child": return kids(x);
      case "descendant": return desc(x);
      case "descendant-or-self": return [x, ...desc(x)];
      case "self": return [x];
      case "parent": return parent(x) ? [parent(x)!] : [];
      case "ancestor": return ancestors(x);
      case "ancestor-or-self": return [x, ...ancestors(x)];
      case "attribute": return x.type === "el" ? attrs(x) : [];
      case "following-sibling": { const s = sibs(x); return s.slice(s.indexOf(x as XNode) + 1); }
      case "preceding-sibling": { const s = sibs(x); return s.slice(0, s.indexOf(x as XNode)).reverse(); }
      case "following": { const o = order.get(x)!, skip = new Set(desc(x)); return [...order.keys()].filter((y) => order.get(y)! > o && y.type !== "attr" && !skip.has(y)); }
      default: { const o = order.get(x)!, anc = new Set(ancestors(x)); return [...order.keys()].filter((y) => order.get(y)! < o && y.type !== "attr" && !anc.has(y)).reverse(); }
    }
  };
  const test = (x: N, t: Test, a: string) => {
    if (t.kind === "type") return t.type === "node" ? true : t.type === "text" ? x.type === "text" || x.type === "cdata" : t.type === "comment" ? x.type === "comment" : x.type === "pi" && (!t.arg || (x as { name?: string }).name === t.arg);
    const principal = a === "attribute" ? "attr" : "el";
    if (x.type !== principal || (x.type === "el" && x.name === "#document")) return false;
    const name = (x as XEl | Attr).name;
    return t.name === "*" || t.name === name || (t.name.endsWith(":*") && name.startsWith(t.name.slice(0, -1)));
  };

  const str = (x: N): string => (x.type === "attr" ? x.value : x.type === "el" ? textOf(x) : x.value);
  const toStr = (v: Val): string => (Array.isArray(v) ? (v.length ? str(v[0]) : "") : typeof v === "number" ? fmtNum(v) : String(v));
  const toNum = (v: Val): number => { if (typeof v === "number") return v; if (typeof v === "boolean") return +v; const s = toStr(v).trim(); return /^-?(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN; };
  const toBool = (v: Val): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === "number" ? v !== 0 && !Number.isNaN(v) : typeof v === "string" ? v.length > 0 : v);
  const nodes = (v: Val, what: string): N[] => { if (!Array.isArray(v)) throw new Error(`XPath: ${what} needs a node-set`); return v; };

  const compare = (op: string, a: Val, b: Val): boolean => {
    const cmp = (x: string | number | boolean, y: string | number | boolean) => {
      if (op === "=" || op === "!=") {
        const eq = typeof x === "boolean" || typeof y === "boolean" ? toBool(x) === toBool(y) : typeof x === "number" || typeof y === "number" ? toNum(x) === toNum(y) : x === y;
        return op === "=" ? eq : !eq;
      }
      const l = toNum(x), r = toNum(y);
      return op === "<" ? l < r : op === "<=" ? l <= r : op === ">" ? l > r : l >= r;
    };
    if (Array.isArray(a) && Array.isArray(b)) return a.some((x) => b.some((y) => cmp(str(x), str(y))));
    if (Array.isArray(a)) return typeof b === "boolean" ? cmp(toBool(a), b) : a.some((x) => cmp(typeof b === "number" ? toNum(str(x)) : str(x), b as string | number));
    if (Array.isArray(b)) return typeof a === "boolean" ? cmp(a, toBool(b)) : b.some((y) => cmp(a as string | number, typeof a === "number" ? toNum(str(y)) : str(y)));
    return cmp(a, b);
  };

  const filter = (list: N[], ps: Ast[]) => ps.reduce((xs, p) => xs.filter((x, k) => { const v = ev(p, x, k + 1, xs.length); return typeof v === "number" ? v === k + 1 : toBool(v); }), list);

  function fn(name: string, args: Ast[], node: N, pos: number, size: number): Val {
    const a = (k: number) => ev(args[k], node, pos, size), s = (k: number) => (args[k] ? toStr(a(k)) : str(node)), need = (lo: number, hi = lo) => { if (args.length < lo || args.length > hi) throw new Error(`XPath: ${name}() takes ${lo === hi ? lo : `${lo}-${hi}`} argument(s)`); };
    switch (name) {
      case "last": need(0); return size;
      case "position": need(0); return pos;
      case "count": need(1); return nodes(a(0), "count()").length;
      case "name": case "local-name": { need(0, 1); const x = args[0] ? nodes(a(0), name)[0] : node; const nm = x && (x.type === "el" || x.type === "attr") && x.name !== "#document" ? x.name : x?.type === "pi" ? x.name ?? "" : ""; return name === "local-name" ? nm.replace(/^[^:]*:/, "") : nm; }
      case "namespace-uri": return "";
      case "string": need(0, 1); return s(0);
      case "concat": if (args.length < 2) throw new Error("XPath: concat() needs 2+ arguments"); return args.map((_, k) => s(k)).join("");
      case "starts-with": need(2); return s(0).startsWith(s(1));
      case "ends-with": need(2); return s(0).endsWith(s(1));
      case "contains": need(2); return s(0).includes(s(1));
      case "substring-before": { need(2); const x = s(0), k = x.indexOf(s(1)); return k < 0 ? "" : x.slice(0, k); }
      case "substring-after": { need(2); const x = s(0), y = s(1), k = x.indexOf(y); return k < 0 ? "" : x.slice(k + y.length); }
      case "substring": {
        need(2, 3);
        const x = [...s(0)], st = Math.round(toNum(a(1))), ln = args[2] ? Math.round(toNum(a(2))) : Infinity;
        return x.filter((_, k) => k + 1 >= st && k + 1 < st + ln).join("");
      }
      case "string-length": need(0, 1); return [...s(0)].length;
      case "normalize-space": need(0, 1); return s(0).replace(/[ \t\r\n]+/g, " ").trim();
      case "translate": { need(3); const from = [...s(1)], to = [...s(2)]; return [...s(0)].map((c) => { const k = from.indexOf(c); return k < 0 ? c : to[k] ?? ""; }).join(""); }
      case "lower-case": need(1); return s(0).toLowerCase();
      case "upper-case": need(1); return s(0).toUpperCase();
      case "boolean": need(1); return toBool(a(0));
      case "not": need(1); return !toBool(a(0));
      case "true": need(0); return true;
      case "false": need(0); return false;
      case "number": need(0, 1); return args[0] ? toNum(a(0)) : toNum(str(node));
      case "sum": need(1); return nodes(a(0), "sum()").reduce((t, x) => t + toNum(str(x)), 0);
      case "floor": need(1); return Math.floor(toNum(a(0)));
      case "ceiling": need(1); return Math.ceil(toNum(a(0)));
      case "round": need(1); return Math.round(toNum(a(0)));
      case "id": { need(1); const v = a(0), ids = (Array.isArray(v) ? v.map(str).join(" ") : toStr(v)).split(/\s+/); return sortDoc([...order.keys()].filter((x) => x.type === "el" && ids.includes(x.attrs.id))); }
      default: throw new Error(`XPath: unknown function ${name}()`);
    }
  }

  function ev(e: Ast, node: N, pos: number, size: number): Val {
    switch (e.t) {
      case "num": return e.v;
      case "str": return e.v;
      case "neg": return -toNum(ev(e.a, node, pos, size));
      case "fn": return fn(e.name, e.args, node, pos, size);
      case "bin": {
        if (e.op === "or") return toBool(ev(e.a, node, pos, size)) || toBool(ev(e.b, node, pos, size));
        if (e.op === "and") return toBool(ev(e.a, node, pos, size)) && toBool(ev(e.b, node, pos, size));
        const a = ev(e.a, node, pos, size), b = ev(e.b, node, pos, size);
        if (e.op === "|") return sortDoc([...nodes(a, "|"), ...nodes(b, "|")]);
        if (["=", "!=", "<", "<=", ">", ">="].includes(e.op)) return compare(e.op, a, b);
        const l = toNum(a), r = toNum(b);
        return e.op === "+" ? l + r : e.op === "-" ? l - r : e.op === "*" ? l * r : e.op === "div" ? l / r : l % r;
      }
      case "path": {
        let set: N[] = e.filter ? filter(sortDoc(nodes(ev(e.filter, node, pos, size), "a path")), e.fpreds) : [e.abs ? doc : node];
        for (const st of e.steps) set = sortDoc(set.flatMap((x) => filter(axis(x, st.axis).filter((y) => test(y, st.test, st.axis)), st.preds)));
        return set;
      }
    }
  }
  return ev(ast, doc, 1, 1);
}

const fmtNum = (v: number) => (Number.isNaN(v) ? "NaN" : !Number.isFinite(v) ? (v > 0 ? "Infinity" : "-Infinity") : Object.is(v, -0) ? "0" : String(v));

/** Result as text: node-sets one per line (elements as XML, attributes/text as values). */
export function showXpath(v: Val): string {
  if (!Array.isArray(v)) return typeof v === "number" ? fmtNum(v) : String(v);
  return v.map((x) => (x.type === "attr" ? x.value : x.type === "text" || x.type === "cdata" ? x.value : serialize(x))).join("\n");
}
