// A read-only SQL engine over SqliteDb: SELECT with joins (inner/left/cross/USING), WHERE, GROUP BY/HAVING,
// aggregates, DISTINCT, ORDER BY (aliases, positions, NULLS FIRST/LAST), LIMIT/OFFSET, UNION/INTERSECT/EXCEPT,
// subqueries (scalar, IN, EXISTS, FROM), CASE, CAST, LIKE/GLOB/BETWEEN/IN/IS, COLLATE NOCASE and SQLite's
// common scalar functions. SQLite's value rules: NULL propagation, integer division, NULL < numbers < text < blobs.
import { columns, type SqliteDb, type SqlValue } from "./dataSqlite";

type V = SqlValue;
type E =
  | { k: "lit"; v: V; real?: boolean } | { k: "col"; t?: string; n: string } | { k: "star"; t?: string }
  | { k: "un"; op: string; a: E } | { k: "bin"; op: string; a: E; b: E }
  | { k: "fn"; n: string; args: E[]; distinct: boolean; star: boolean }
  | { k: "case"; base?: E; whens: [E, E][]; else?: E } | { k: "cast"; a: E; type: string }
  | { k: "in"; a: E; list?: E[]; sel?: Sel; not: boolean } | { k: "between"; a: E; lo: E; hi: E; not: boolean }
  | { k: "like"; a: E; p: E; esc?: E; not: boolean; glob: boolean } | { k: "is"; a: E; b: E; not: boolean }
  | { k: "sub"; sel: Sel } | { k: "exists"; sel: Sel; not: boolean } | { k: "collate"; a: E; c: string };
type Src = { table?: string; sel?: Sel; alias: string; join: "inner" | "left" | "cross"; on?: E; using?: string[] };
type Sel = { distinct: boolean; cols: { e: E; alias?: string; text: string }[]; from: Src[]; where?: E; group: E[]; having?: E; order: { e: E; desc: boolean; nulls?: "first" | "last" }[]; limit?: E; offset?: E; compound?: { op: string; sel: Sel } };
type Bind = { alias: string; cols: string[]; vals: V[] };
type Ctx = { db: SqliteDb; row: Bind[]; group?: Bind[][]; outer?: Ctx; aliases?: Map<string, E> }; // aliases: result names usable in WHERE/GROUP BY/HAVING

const KW = new Set("SELECT DISTINCT ALL FROM WHERE GROUP BY HAVING ORDER ASC DESC LIMIT OFFSET AS JOIN INNER LEFT OUTER CROSS ON USING AND OR NOT IN IS NULL LIKE GLOB BETWEEN CASE WHEN THEN ELSE END CAST EXISTS UNION INTERSECT EXCEPT COLLATE ESCAPE NULLS FIRST LAST NATURAL".split(" "));
const AGG = new Set(["count", "sum", "avg", "min", "max", "total", "group_concat"]);

function tokenize(sql: string) {
  const toks: { t: "id" | "kw" | "str" | "num" | "blob" | "op"; v: string; at: number; end: number }[] = [];
  let p = 0;
  while (p < sql.length) {
    const r = sql.slice(p);
    const ws = /^(\s+|--[^\n]*|\/\*[\s\S]*?\*\/)/.exec(r);
    if (ws) { p += ws[0].length; continue; }
    let m: RegExpExecArray | null;
    const add = (t: (typeof toks)[number]["t"], v: string, n: number) => { toks.push({ t, v, at: p, end: p + n }); p += n; };
    if ((m = /^[xX]'([0-9a-fA-F]*)'/.exec(r))) add("blob", m[1], m[0].length);
    else if ((m = /^'((?:[^']|'')*)'/.exec(r))) add("str", m[1].replace(/''/g, "'"), m[0].length);
    else if ((m = /^"((?:[^"]|"")*)"|^\[([^\]]*)\]|^`((?:[^`]|``)*)`/.exec(r))) add("id", (m[1] ?? m[2] ?? m[3]).replace(/""/g, '"'), m[0].length);
    else if ((m = /^(0x[0-9a-fA-F]+|(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?)/.exec(r))) add("num", m[0], m[0].length);
    else if ((m = /^[A-Za-z_\u0080-￿][\w$\u0080-￿]*/.exec(r))) add(KW.has(m[0].toUpperCase()) ? "kw" : "id", KW.has(m[0].toUpperCase()) ? m[0].toUpperCase() : m[0], m[0].length);
    else if ((m = /^(\|\||<=|>=|<>|!=|==|<<|>>|[-+*/%(),.;=<>~&|])/.exec(r))) add("op", m[0], m[0].length);
    else throw new Error(`SQL: unexpected "${r[0]}"`);
  }
  return toks;
}

function parseSql(sql: string): Sel {
  const toks = tokenize(sql);
  let i = 0;
  const peek = (o = 0) => toks[i + o], is = (v: string, o = 0) => !!toks[i + o] && (toks[i + o].t === "kw" || toks[i + o].t === "op") && toks[i + o].v === v;
  const accept = (v: string) => (is(v) ? (i++, true) : false);
  const expect = (v: string) => { if (!accept(v)) throw new Error(`SQL: expected ${v} near ${peek() ? `"${peek().v}"` : "the end"}`); };
  const ident = () => { const t = peek(); if (!t || (t.t !== "id" && t.t !== "str")) throw new Error(`SQL: expected a name near ${t ? `"${t.v}"` : "the end"}`); i++; return t.v; };

  function select(): Sel {
    expect("SELECT");
    const s: Sel = { distinct: accept("DISTINCT"), cols: [], from: [], group: [], order: [] };
    if (!s.distinct) accept("ALL");
    do {
      const st = peek()?.at ?? sql.length;
      if (is("*")) { i++; s.cols.push({ e: { k: "star" }, text: "*" }); continue; }
      if (peek()?.t === "id" && is(".", 1) && is("*", 2)) { const t = ident(); i += 2; s.cols.push({ e: { k: "star", t }, text: `${t}.*` }); continue; }
      const e = expr(), text = sql.slice(st, toks[i - 1].end);
      let alias: string | undefined;
      if (accept("AS")) alias = ident(); else if (peek()?.t === "id" || peek()?.t === "str") alias = ident();
      s.cols.push({ e, alias, text });
    } while (accept(","));
    if (accept("FROM")) {
      s.from.push(source("inner"));
      for (;;) {
        if (accept(",")) { s.from.push(source("cross")); continue; }
        let join: Src["join"] | undefined;
        accept("NATURAL");
        if (accept("LEFT")) { accept("OUTER"); join = "left"; } else if (accept("INNER")) join = "inner"; else if (accept("CROSS")) join = "cross";
        if (join || is("JOIN")) { expect("JOIN"); const src = source(join ?? "inner"); if (accept("ON")) src.on = expr(); else if (accept("USING")) { expect("("); src.using = []; do src.using.push(ident()); while (accept(",")); expect(")"); } s.from.push(src); continue; }
        break;
      }
    }
    if (accept("WHERE")) s.where = expr();
    if (accept("GROUP")) { expect("BY"); do s.group.push(expr()); while (accept(",")); }
    if (accept("HAVING")) s.having = expr();
    if (is("UNION") || is("INTERSECT") || is("EXCEPT")) { let op = toks[i++].v; if (op === "UNION" && accept("ALL")) op = "UNION ALL"; s.compound = { op, sel: select() }; return s; }
    order(s);
    return s;
  }
  function order(s: Sel) {
    if (accept("ORDER")) { expect("BY"); do { const e = expr(); const desc = accept("DESC"); if (!desc) accept("ASC"); let nulls: "first" | "last" | undefined; if (accept("NULLS")) nulls = accept("FIRST") ? "first" : (expect("LAST"), "last"); s.order.push({ e, desc, nulls }); } while (accept(",")); }
    if (accept("LIMIT")) { s.limit = expr(); if (accept("OFFSET")) s.offset = expr(); else if (accept(",")) { s.offset = s.limit; s.limit = expr(); } }
  }
  function source(join: Src["join"]): Src {
    let src: Src;
    if (accept("(")) { const sel = select(); expect(")"); src = { sel, alias: "", join }; }
    else { let table = ident(); if (accept(".")) table = ident(); src = { table, alias: table, join }; }
    if (accept("AS")) src.alias = ident(); else if (peek()?.t === "id") src.alias = ident();
    return src;
  }

  const binary = (next: () => E, ops: string[]) => (): E => { let a = next(); for (;;) { const t = peek(); if (t && (t.t === "op" || t.t === "kw") && ops.includes(t.v)) { i++; a = { k: "bin", op: t.v, a, b: next() }; } else return a; } };
  const expr = (): E => or();
  const or = binary(() => and(), ["OR"]);
  const and = binary(() => not(), ["AND"]);
  const not = (): E => (accept("NOT") ? { k: "un", op: "NOT", a: not() } : cmp());
  function cmp(): E {
    let a = bitwise();
    for (;;) {
      const neg = is("NOT") && (is("IN", 1) || is("LIKE", 1) || is("GLOB", 1) || is("BETWEEN", 1)) ? (i++, true) : false;
      if (accept("IN")) {
        expect("(");
        if (is("SELECT")) { a = { k: "in", a, sel: select(), not: neg }; expect(")"); continue; }
        const list: E[] = [];
        if (!is(")")) do list.push(expr()); while (accept(","));
        expect(")"); a = { k: "in", a, list, not: neg }; continue;
      }
      if (is("LIKE") || is("GLOB")) { const glob = toks[i++].v === "GLOB"; const p = bitwise(); a = { k: "like", a, p, esc: accept("ESCAPE") ? bitwise() : undefined, not: neg, glob }; continue; }
      if (accept("BETWEEN")) { const lo = bitwise(); expect("AND"); a = { k: "between", a, lo, hi: bitwise(), not: neg }; continue; }
      if (accept("IS")) { const n = accept("NOT"); a = { k: "is", a, b: bitwise(), not: n }; continue; }
      if (peek()?.t === "id" && /^(isnull|notnull)$/i.test(peek().v)) { const n = /^notnull$/i.test(toks[i++].v); a = { k: "is", a, b: { k: "lit", v: null }, not: n }; continue; }
      if (is("NOT") && is("NULL", 1)) { i += 2; a = { k: "is", a, b: { k: "lit", v: null }, not: true }; continue; }
      const t = peek();
      if (t && t.t === "op" && ["=", "==", "!=", "<>", "<", "<=", ">", ">="].includes(t.v)) { i++; a = { k: "bin", op: t.v === "==" ? "=" : t.v === "<>" ? "!=" : t.v, a, b: bitwise() }; continue; }
      return a;
    }
  }
  const bitwise = binary(() => add(), ["&", "|", "<<", ">>"]);
  const add = binary(() => mul(), ["+", "-"]);
  const mul = binary(() => concat(), ["*", "/", "%"]);
  const concat = binary(() => unary(), ["||"]);
  function unary(): E {
    if (is("-") || is("+") || is("~")) { const op = toks[i++].v; return { k: "un", op, a: unary() }; }
    let e = primary();
    while (accept("COLLATE")) e = { k: "collate", a: e, c: ident().toUpperCase() };
    return e;
  }
  function primary(): E {
    const t = peek();
    if (!t) throw new Error("SQL: expression ended early");
    if (t.t === "num") { i++; return { k: "lit", v: t.v.startsWith("0x") ? parseInt(t.v, 16) : Number(t.v), real: /[.eE]/.test(t.v) && !t.v.startsWith("0x") }; }
    if (t.t === "str") { i++; return { k: "lit", v: t.v }; }
    if (t.t === "blob") { i++; return { k: "lit", v: Uint8Array.from(t.v.match(/../g) ?? [], (x) => parseInt(x, 16)) }; }
    if (accept("NULL")) return { k: "lit", v: null };
    if (accept("(")) { if (is("SELECT")) { const sel = select(); expect(")"); return { k: "sub", sel }; } const e = expr(); expect(")"); return e; }
    if (accept("EXISTS")) { expect("("); const sel = select(); expect(")"); return { k: "exists", sel, not: false }; }
    if (accept("CASE")) {
      const base = is("WHEN") ? undefined : expr(), whens: [E, E][] = [];
      while (accept("WHEN")) { const c = expr(); expect("THEN"); whens.push([c, expr()]); }
      const el = accept("ELSE") ? expr() : undefined;
      expect("END"); return { k: "case", base, whens, else: el };
    }
    if (accept("CAST")) { expect("("); const a = expr(); expect("AS"); let type = ""; while (!is(")")) type += toks[i++].v + " "; expect(")"); return { k: "cast", a, type: type.trim().toUpperCase() }; }
    if (t.t === "id") {
      i++;
      if (/^(true|false)$/i.test(t.v) && !is("(")) return { k: "lit", v: /^true$/i.test(t.v) ? 1 : 0 };
      if (accept("(")) {
        const f: E = { k: "fn", n: t.v.toLowerCase(), args: [], distinct: accept("DISTINCT"), star: false };
        if (accept("*")) f.star = true;
        else if (!is(")")) do f.args.push(expr()); while (accept(","));
        expect(")"); return f;
      }
      if (accept(".")) return { k: "col", t: t.v, n: ident() };
      return { k: "col", n: t.v };
    }
    throw new Error(`SQL: unexpected "${t.v}"`);
  }

  if (!is("SELECT")) throw new Error("Only SELECT queries are allowed (the database is opened read-only)");
  const s = select();
  accept(";");
  if (i < toks.length) throw new Error(`SQL: unexpected "${toks[i].v}"${toks[i].v === ";" ? " (one statement at a time)" : ""}`);
  return s;
}

// ---- values ----
const rank = (v: V) => (v === null ? 0 : typeof v === "number" ? 1 : typeof v === "string" ? 2 : 3);
const numLike = (v: V) => typeof v === "string" && /^\s*[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?\s*$/.test(v);
function compareV(a: V, b: V, nocase = false): number {
  if (typeof a === "number" && numLike(b)) b = Number(b);
  if (typeof b === "number" && numLike(a)) a = Number(a);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 1) return (a as number) - (b as number);
  if (ra === 2) { let x = a as string, y = b as string; if (nocase) { x = x.toLowerCase(); y = y.toLowerCase(); } return x < y ? -1 : x > y ? 1 : 0; }
  if (ra === 3) { const x = a as Uint8Array, y = b as Uint8Array; for (let k = 0; k < Math.min(x.length, y.length); k++) if (x[k] !== y[k]) return x[k] - y[k]; return x.length - y.length; }
  return 0;
}
const toNum = (v: V): number => (v === null ? 0 : typeof v === "number" ? v : typeof v === "string" ? Number((/^\s*[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?/.exec(v) ?? ["0"])[0]) : 0);
export const toText = (v: V): string => (v === null ? "" : typeof v === "string" ? v : typeof v === "number" ? (Number.isInteger(v) || !Number.isFinite(v) ? (Number.isFinite(v) ? String(v) : v > 0 ? "Inf" : "-Inf") : String(+v.toPrecision(15))) : new TextDecoder().decode(v));
const truth = (v: V) => v !== null && toNum(v) !== 0;
const bool = (b: boolean | null): V => (b === null ? null : b ? 1 : 0);
const like = (s: string, p: string, esc?: string) => {
  let re = "";
  for (let k = 0; k < p.length; k++) { const c = p[k]; if (esc && c === esc) { re += (p[++k] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); continue; } re += c === "%" ? "[\\s\\S]*" : c === "_" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  return new RegExp(`^${re}$`, "i").test(s);
};
const glob = (s: string, p: string) => new RegExp(`^${p.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, "[\\s\\S]").replace(/\[!/g, "[^")}$`).test(s);
const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();

function printf(fmt: string, args: V[]) {
  let k = 0;
  return fmt.replace(/%([-+ 0#,]*)(\d+)?(?:\.(\d+))?([dfsqQiecgxX%])/g, (_, flags: string, w: string, prec: string, c: string) => {
    if (c === "%") return "%";
    const v = args[k++] ?? null;
    let s = c === "d" || c === "i" ? String(Math.trunc(toNum(v))) : c === "f" ? toNum(v).toFixed(prec ? +prec : 6) : c === "e" ? toNum(v).toExponential(prec ? +prec : 6) : c === "g" ? String(+toNum(v).toPrecision(prec ? +prec : 6)) : c === "x" ? Math.trunc(toNum(v)).toString(16) : c === "X" ? Math.trunc(toNum(v)).toString(16).toUpperCase() : c === "c" ? toText(v)[0] ?? "" : c === "q" ? toText(v).replace(/'/g, "''") : c === "Q" ? (v === null ? "NULL" : `'${toText(v).replace(/'/g, "''")}'`) : toText(v);
    if (c === "s" && prec) s = s.slice(0, +prec);
    if (flags.includes(",")) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    if (flags.includes("+") && toNum(v) >= 0 && /[dif]/.test(c)) s = "+" + s;
    if (w && s.length < +w) s = flags.includes("-") ? s.padEnd(+w) : flags.includes("0") && /[dfi]/.test(c) ? s.padStart(+w, "0") : s.padStart(+w);
    return s;
  });
}

// ---- execution ----
/** Run a SELECT against a database; rows as objects (blobs as X'..' hex). */
export function query(db: SqliteDb, sql: string): Record<string, unknown>[] {
  const { names, rows } = exec(db, parseSql(sql));
  return rows.map((r) => Object.fromEntries(names.map((n, k) => [n, r[k] instanceof Uint8Array ? `X'${hexOf(r[k] as Uint8Array)}'` : r[k]])));
}

function tableData(db: SqliteDb, name: string): { names: string[]; rows: V[][] } {
  if (/^sqlite_(master|schema)$/i.test(name)) return { names: ["type", "name", "tbl_name", "rootpage", "sql"], rows: db.schema.map((s) => [s.type, s.name, s.tbl_name, s.rootpage, s.sql]) };
  const view = db.schema.find((x) => x.type === "view" && x.name.toLowerCase() === name.toLowerCase());
  if (view) { const m = /\bas\s+(select[\s\S]*)$/i.exec(view.sql ?? ""); if (!m) throw new Error(`Can't read view ${name}`); return exec(db, parseSql(m[1])); }
  const t = db.table(name), cols = columns(t.sql ?? "").map((c) => c.name);
  return { names: cols, rows: [...db.tableRows(t.name)].map((o) => cols.map((c) => o[c])) };
}

function exec(db: SqliteDb, s: Sel, outer?: Ctx): { names: string[]; rows: V[][] } {
  const cache = new Map<Src, { names: string[]; rows: V[][] }>();
  const load = (src: Src) => { if (!cache.has(src)) cache.set(src, src.sel ? exec(db, src.sel, outer) : tableData(db, src.table!)); return cache.get(src)!; };

  const aliases = new Map(s.cols.filter((c) => c.alias).map((c) => [c.alias!.toLowerCase(), c.e]));
  // FROM / JOIN
  let rows: Bind[][] = [[]];
  for (const src of s.from) {
    const d = load(src), alias = src.alias || "subquery", next: Bind[][] = [];
    for (const left of rows) {
      let matched = false;
      for (const vals of d.rows) {
        const row = [...left, { alias, cols: d.names, vals }];
        const ok = src.using ? src.using.every((c) => compareV(lookup({ db, row, outer, aliases }, { k: "col", n: c }, left), lookup({ db, row, outer, aliases }, { k: "col", t: alias, n: c })) === 0) : !src.on || truth(ev(src.on, { db, row, outer, aliases }));
        if (ok) { next.push(row); matched = true; }
      }
      if (!matched && src.join === "left") next.push([...left, { alias, cols: d.names, vals: d.names.map(() => null) }]);
    }
    rows = next;
  }
  if (s.where) rows = rows.filter((row) => truth(ev(s.where!, { db, row, outer, aliases })));

  // projection list (expand *)
  const proj: { e: E; name: string }[] = [];
  const sample = s.from.map((src) => ({ alias: src.alias || "subquery", cols: load(src).names }));
  for (const c of s.cols) {
    if (c.e.k === "star") { const t = c.e.t?.toLowerCase(); const srcs = sample.filter((x) => !t || x.alias.toLowerCase() === t); if (t && !srcs.length) throw new Error(`no such table: ${c.e.t}`); if (!s.from.length) throw new Error("SELECT * needs a FROM clause"); for (const x of srcs) for (const n of x.cols) proj.push({ e: { k: "col", t: x.alias, n }, name: n }); }
    else proj.push({ e: c.e, name: c.alias ?? (c.e.k === "col" ? c.e.n : c.text) });
  }

  // grouping
  const aggregate = s.group.length > 0 || proj.some((p) => hasAgg(p.e)) || (!!s.having && hasAgg(s.having));
  let ctxs: Ctx[];
  if (aggregate) {
    const groups = new Map<string, Bind[][]>();
    for (const row of rows) { const key = JSON.stringify(s.group.map((g) => { const v = ev(g, { db, row, outer, aliases }); return v instanceof Uint8Array ? hexOf(v) : v; })); (groups.get(key) ?? groups.set(key, []).get(key)!).push(row); }
    if (!groups.size && !s.group.length) groups.set("", []);
    ctxs = [...groups.values()].map((g) => ({ db, aliases, row: g[g.length - 1] ?? s.from.map((src) => ({ alias: src.alias, cols: load(src).names, vals: load(src).names.map(() => null) })), group: g, outer }));
    if (s.having) ctxs = ctxs.filter((c) => truth(ev(s.having!, c)));
  } else ctxs = rows.map((row) => ({ db, row, outer, aliases }));

  let out = ctxs.map((c) => ({ c, vals: proj.map((p) => ev(p.e, c)) }));
  if (s.distinct) { const seen = new Set<string>(); out = out.filter((r) => { const k = JSON.stringify(r.vals.map((v) => (v instanceof Uint8Array ? hexOf(v) : v))); return seen.has(k) ? false : (seen.add(k), true); }); }
  const names = dedupeNames(proj.map((p) => p.name));
  let result = out.map((r) => r.vals);

  if (s.compound) {
    const other = exec(db, s.compound.sel, outer);
    if (other.names.length !== names.length) throw new Error("SELECTs to the left and right of " + s.compound.op + " do not have the same number of result columns");
    const key = (r: V[]) => JSON.stringify(r.map((v) => (v instanceof Uint8Array ? hexOf(v) : v)));
    const op = s.compound.op, right = new Set(other.rows.map(key));
    if (op === "UNION ALL") result = [...result, ...other.rows];
    else if (op === "UNION") { const seen = new Set<string>(); result = [...result, ...other.rows].filter((r) => (seen.has(key(r)) ? false : (seen.add(key(r)), true))); }
    else if (op === "INTERSECT") { const seen = new Set<string>(); result = result.filter((r) => right.has(key(r)) && !seen.has(key(r)) && !!seen.add(key(r))); }
    else { const seen = new Set<string>(); result = result.filter((r) => !right.has(key(r)) && !seen.has(key(r)) && !!seen.add(key(r))); }
    const last = lastSel(s);
    if (last.order.length) result = sortRows(result, last.order.map((o) => ({ ...o, idx: orderIndex(o.e, names) })));
    return { names, rows: limit(db, result, last, outer) };
  }

  if (s.order.length) {
    const keyed = out.map((r) => ({ vals: r.vals, keys: s.order.map((o) => { const k = orderIndex(o.e, names, proj); return k >= 0 ? r.vals[k] : ev(o.e, r.c); }) }));
    keyed.sort((a, b) => { for (let k = 0; k < s.order.length; k++) { const o = s.order[k], x = a.keys[k], y = b.keys[k]; if (x === null || y === null) { if (x === y) continue; const nf = o.nulls ? o.nulls === "first" : !o.desc; return (x === null ? -1 : 1) * (nf ? 1 : -1); } const c = compareV(x, y) * (o.desc ? -1 : 1); if (c) return c; } return 0; });
    result = keyed.map((r) => r.vals);
  }
  return { names, rows: limit(db, result, s, outer) };
}
const lastSel = (s: Sel): Sel => (s.compound ? lastSel(s.compound.sel) : s);
function orderIndex(e: E, names: string[], proj?: { e: E }[]): number {
  if (e.k === "lit" && typeof e.v === "number" && Number.isInteger(e.v)) { if (e.v < 1 || e.v > names.length) throw new Error(`ORDER BY term out of range: ${e.v}`); return e.v - 1; }
  if (e.k === "col" && !e.t) { const k = names.findIndex((n) => n.toLowerCase() === e.n.toLowerCase()); if (k >= 0) return k; }
  if (proj) return proj.findIndex((p) => JSON.stringify(p.e) === JSON.stringify(e));
  throw new Error("ORDER BY in a compound SELECT must name a result column");
}
function sortRows(rows: V[][], order: { idx: number; desc: boolean; nulls?: string }[]) {
  return [...rows].sort((a, b) => { for (const o of order) { const x = a[o.idx], y = b[o.idx]; if (x === null || y === null) { if (x === y) continue; const nf = o.nulls ? o.nulls === "first" : !o.desc; return (x === null ? -1 : 1) * (nf ? 1 : -1); } const c = compareV(x, y) * (o.desc ? -1 : 1); if (c) return c; } return 0; });
}
function limit(db: SqliteDb, rows: V[][], s: Sel, outer?: Ctx) {
  const off = s.offset ? Math.max(0, toNum(ev(s.offset, { db, row: [], outer }))) : 0, lim = s.limit ? toNum(ev(s.limit, { db, row: [], outer })) : -1;
  return rows.slice(off, lim < 0 ? undefined : off + lim);
}
const dedupeNames = (ns: string[]) => { const seen = new Map<string, number>(); return ns.map((n) => { const c = seen.get(n) ?? 0; seen.set(n, c + 1); return c ? `${n}:${c}` : n; }); };

function hasAgg(e: E): boolean {
  if (e.k === "fn" && AGG.has(e.n) && !((e.n === "min" || e.n === "max") && e.args.length > 1)) return true;
  if (e.k === "sub" || e.k === "exists") return false;
  return Object.values(e).some((x) => (Array.isArray(x) ? x.some((y) => (Array.isArray(y) ? y.some((z) => z && typeof z === "object" && "k" in z && hasAgg(z)) : y && typeof y === "object" && "k" in y && hasAgg(y))) : x && typeof x === "object" && "k" in x && hasAgg(x as E)));
}

const resolving = new Set<E>();
function lookup(c: Ctx, e: { k: "col"; t?: string; n: string }, only?: Bind[]): V {
  const n = e.n.toLowerCase(), t = e.t?.toLowerCase();
  for (let ctx: Ctx | undefined = c; ctx; ctx = ctx.outer) {
    let hit: V | undefined, found = 0;
    for (const b of only ?? ctx.row) {
      if (t && b.alias.toLowerCase() !== t) continue;
      const k = b.cols.findIndex((x) => x.toLowerCase() === n);
      if (k >= 0) { if (!found) hit = b.vals[k]; found++; }
    }
    if (found > 1 && !t) throw new Error(`ambiguous column name: ${e.n}`);
    if (found) return hit!;
    const al = !t && !only ? ctx.aliases?.get(n) : undefined;
    if (al && !resolving.has(al)) { resolving.add(al); try { return ev(al, ctx); } finally { resolving.delete(al); } }
    only = undefined;
  }
  throw new Error(`no such column: ${e.t ? e.t + "." : ""}${e.n}`);
}

function ev(e: E, c: Ctx): V {
  switch (e.k) {
    case "lit": return e.v;
    case "col": return lookup(c, e);
    case "star": throw new Error("* is only allowed in the result list or count(*)");
    case "collate": return ev(e.a, c);
    case "un": {
      const v = ev(e.a, c);
      if (e.op === "NOT") return v === null ? null : bool(!truth(v));
      if (v === null) return null;
      return e.op === "-" ? -toNum(v) : e.op === "~" ? ~toNum(v) : typeof v === "string" && !numLike(v) ? v : toNum(v);
    }
    case "bin": {
      if (e.op === "AND") { const a = ev(e.a, c); if (a !== null && !truth(a)) return 0; const b = ev(e.b, c); if (b !== null && !truth(b)) return 0; return a === null || b === null ? null : 1; }
      if (e.op === "OR") { const a = ev(e.a, c); if (truth(a)) return 1; const b = ev(e.b, c); if (truth(b)) return 1; return a === null || b === null ? null : 0; }
      const a = ev(e.a, c), b = ev(e.b, c);
      if (a === null || b === null) return null;
      const nocase = (e.a.k === "collate" && e.a.c === "NOCASE") || (e.b.k === "collate" && e.b.c === "NOCASE");
      switch (e.op) {
        case "=": return bool(compareV(a, b, nocase) === 0);
        case "!=": return bool(compareV(a, b, nocase) !== 0);
        case "<": return bool(compareV(a, b, nocase) < 0);
        case "<=": return bool(compareV(a, b, nocase) <= 0);
        case ">": return bool(compareV(a, b, nocase) > 0);
        case ">=": return bool(compareV(a, b, nocase) >= 0);
        case "||": return toText(a) + toText(b);
      }
      const real = (q: E, v: V) => (q.k === "lit" && !!q.real) || (q.k === "cast" && /REAL|FLOA|DOUB/.test(q.type)) || (typeof v === "string" && /[.eE]/.test(v));
      const x = toNum(a), y = toNum(b), ints = Number.isInteger(x) && Number.isInteger(y) && !real(e.a, a) && !real(e.b, b);
      switch (e.op) {
        case "+": return x + y;
        case "-": return x - y;
        case "*": return x * y;
        case "/": return y === 0 ? null : ints ? Math.trunc(x / y) : x / y;
        case "%": return Math.trunc(y) === 0 ? null : Math.trunc(x) % Math.trunc(y);
        case "&": return x & y;
        case "|": return x | y;
        case "<<": return x << y;
        default: return x >> y;
      }
    }
    case "is": { const a = ev(e.a, c), b = ev(e.b, c), same = a === null || b === null ? a === b : compareV(a, b) === 0; return bool(e.not ? !same : same); }
    case "between": { const a = ev(e.a, c), lo = ev(e.lo, c), hi = ev(e.hi, c); if (a === null || lo === null || hi === null) return null; const r = compareV(a, lo) >= 0 && compareV(a, hi) <= 0; return bool(e.not ? !r : r); }
    case "like": {
      const a = ev(e.a, c), p = ev(e.p, c);
      if (a === null || p === null) return null;
      const r = e.glob ? glob(toText(a), toText(p)) : like(toText(a), toText(p), e.esc ? toText(ev(e.esc, c)) : undefined);
      return bool(e.not ? !r : r);
    }
    case "in": {
      const a = ev(e.a, c);
      const list = e.sel ? exec(c.db, e.sel, c).rows.map((r) => r[0]) : e.list!.map((x) => ev(x, c));
      if (a === null) return list.length ? null : bool(e.not);
      const hit = list.some((v) => v !== null && compareV(a, v) === 0);
      if (!hit && list.includes(null)) return null;
      return bool(e.not ? !hit : hit);
    }
    case "exists": return bool(exec(c.db, e.sel, c).rows.length > 0);
    case "sub": { const r = exec(c.db, e.sel, c).rows; return r.length ? r[0][0] : null; }
    case "case": {
      const base = e.base ? ev(e.base, c) : undefined;
      for (const [w, t] of e.whens) { const v = ev(w, c); if (e.base ? base !== null && v !== null && compareV(base!, v) === 0 : truth(v)) return ev(t, c); }
      return e.else ? ev(e.else, c) : null;
    }
    case "cast": {
      const v = ev(e.a, c);
      if (v === null) return null;
      if (/INT/.test(e.type)) return Math.trunc(toNum(v));
      if (/REAL|FLOA|DOUB/.test(e.type)) return toNum(v);
      if (/CHAR|CLOB|TEXT/.test(e.type)) return toText(v);
      if (/BLOB/.test(e.type)) return typeof v === "string" ? new TextEncoder().encode(v) : v instanceof Uint8Array ? v : new TextEncoder().encode(toText(v));
      return typeof v === "string" && numLike(v) ? Number(v) : v;
    }
    case "fn": return fn(e, c);
  }
}

function fn(e: Extract<E, { k: "fn" }>, c: Ctx): V {
  const n = e.n;
  if (AGG.has(n) && !((n === "min" || n === "max") && e.args.length > 1)) {
    if (!c.group) throw new Error(`misuse of aggregate function ${n}()`);
    if (e.star) { if (n === "count") return c.group.length; throw new Error(`wrong number of arguments to function ${n}()`); }
    if (!e.args.length) throw new Error(`wrong number of arguments to function ${n}()`);
    let vals = c.group.map((row) => ev(e.args[0], { db: c.db, row, outer: c.outer })).filter((v) => v !== null);
    if (e.distinct) { const seen = new Set<string>(); vals = vals.filter((v) => { const k = typeof v + ":" + (v instanceof Uint8Array ? hexOf(v) : String(v)); return seen.has(k) ? false : (seen.add(k), true); }); }
    switch (n) {
      case "count": return vals.length;
      case "sum": return vals.length ? vals.reduce((t: number, v) => t + toNum(v), 0) : null;
      case "total": return vals.reduce((t: number, v) => t + toNum(v), 0);
      case "avg": return vals.length ? vals.reduce((t: number, v) => t + toNum(v), 0) / vals.length : null;
      case "min": return vals.length ? vals.reduce((m, v) => (compareV(v, m) < 0 ? v : m)) : null;
      case "max": return vals.length ? vals.reduce((m, v) => (compareV(v, m) > 0 ? v : m)) : null;
      default: { const sep = e.args[1] ? toText(ev(e.args[1], c)) : ","; return vals.length ? vals.map(toText).join(sep) : null; }
    }
  }
  const a = e.args.map((x) => ev(x, c)), x = a[0];
  const need = (lo: number, hi = lo) => { if (a.length < lo || a.length > hi) throw new Error(`wrong number of arguments to function ${n}()`); };
  switch (n) {
    case "abs": need(1); return x === null ? null : Math.abs(toNum(x));
    case "lower": need(1); return x === null ? null : toText(x).toLowerCase();
    case "upper": need(1); return x === null ? null : toText(x).toUpperCase();
    case "length": need(1); return x === null ? null : x instanceof Uint8Array ? x.length : [...toText(x)].length;
    case "octet_length": need(1); return x === null ? null : x instanceof Uint8Array ? x.length : new TextEncoder().encode(toText(x)).length;
    case "substr": case "substring": {
      need(2, 3); if (x === null || a[1] === null) return null;
      const s = [...toText(x)], len = a.length > 2 ? Math.trunc(toNum(a[2])) : Infinity;
      let st = Math.trunc(toNum(a[1]));
      st = st > 0 ? st - 1 : st < 0 ? Math.max(0, s.length + st) : -1;
      const from = Math.max(0, st), to = st < 0 ? len - 1 : st + len;
      return len < 0 ? s.slice(Math.max(0, st + len), st).join("") : s.slice(from, Math.max(from, to)).join("");
    }
    case "trim": case "ltrim": case "rtrim": {
      need(1, 2); if (x === null) return null;
      const chars = a[1] === undefined ? " " : toText(a[1]), set = new Set(chars);
      let s = toText(x);
      if (n !== "rtrim") while (s && set.has(s[0])) s = s.slice(1);
      if (n !== "ltrim") while (s && set.has(s[s.length - 1])) s = s.slice(0, -1);
      return s;
    }
    case "replace": need(3); return a.includes(null) ? null : toText(a[1]) === "" ? toText(x) : toText(x).split(toText(a[1])).join(toText(a[2]));
    case "instr": need(2); return x === null || a[1] === null ? null : [...toText(x).slice(0, Math.max(0, toText(x).indexOf(toText(a[1]))))].length + (toText(x).includes(toText(a[1])) ? 1 : 0) || 0;
    case "coalesce": if (a.length < 2) throw new Error("coalesce() needs 2+ arguments"); return a.find((v) => v !== null) ?? null;
    case "ifnull": need(2); return x ?? a[1];
    case "nullif": need(2); return x !== null && a[1] !== null && compareV(x, a[1]) === 0 ? null : x;
    case "iif": need(3); return truth(x) ? a[1] : a[2];
    case "typeof": need(1); return x === null ? "null" : typeof x === "number" ? (Number.isInteger(x) ? "integer" : "real") : typeof x === "string" ? "text" : "blob";
    case "round": { need(1, 2); if (x === null) return null; const d = a[1] === undefined ? 0 : Math.trunc(toNum(a[1])); const m = 10 ** d, v = toNum(x); return Math.sign(v) * Math.round(Math.abs(v) * m) / m; }
    case "min": return a.includes(null) ? null : a.reduce((m, v) => (compareV(v, m) < 0 ? v : m));
    case "max": return a.includes(null) ? null : a.reduce((m, v) => (compareV(v, m) > 0 ? v : m));
    case "hex": need(1); return x === null ? "" : hexOf(x instanceof Uint8Array ? x : new TextEncoder().encode(toText(x)));
    case "quote": need(1); return x === null ? "NULL" : typeof x === "number" ? toText(x) : x instanceof Uint8Array ? `X'${hexOf(x)}'` : `'${x.replace(/'/g, "''")}'`;
    case "printf": case "format": return x === null ? null : printf(toText(x), a.slice(1));
    case "unicode": need(1); return x === null ? null : toText(x).codePointAt(0) ?? null;
    case "char": return String.fromCodePoint(...a.map((v) => toNum(v)));
    case "sign": need(1); return x === null ? null : Math.sign(toNum(x));
    case "sqrt": case "floor": case "ceil": case "ceiling": case "exp": case "ln": case "log10": { need(1); if (x === null) return null; const f = { sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil, ceiling: Math.ceil, exp: Math.exp, ln: Math.log, log10: Math.log10 }[n as "sqrt"]; const r = f(toNum(x)); return Number.isNaN(r) ? null : r; }
    case "pow": case "power": need(2); return x === null || a[1] === null ? null : toNum(x) ** toNum(a[1]);
    case "zeroblob": need(1); return new Uint8Array(Math.max(0, toNum(x)));
    case "json_extract": {
      need(2); if (x === null) return null;
      let v: unknown = JSON.parse(toText(x));
      for (const m of toText(a[1]).replace(/^\$/, "").matchAll(/\.("[^"]*"|[^.[]+)|\[(\d+)\]/g)) v = v == null ? undefined : (v as Record<string, unknown>)[m[2] ?? m[1].replace(/^"|"$/g, "")];
      return v === undefined || v === null ? null : typeof v === "object" ? JSON.stringify(v) : typeof v === "boolean" ? +v : (v as V);
    }
    default: throw new Error(`no such function: ${n}`);
  }
}
