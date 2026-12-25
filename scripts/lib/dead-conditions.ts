// Conditions that can never be true, found without running the app: a text or a list used as yes/no, and a comparison with a value nothing ever writes.
// Only what is certain is reported: a path an op, an input, a linked app or a screen the reader can't follow may write is left out.
import { catalogFor, initialData, shapeOf, type UtopiaPackage } from "@utopia/runtime/package";

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const TEXT = ["text", "longtext", "date", "time", "datetime", "url", "image", "id", "choice"];
const yesNo = (v: unknown) => typeof v === "string" && /^(true|false)$/i.test(v);
const pathOf = (v: unknown) => (isRow(v) && typeof v["@path"] === "string" ? v["@path"] : undefined);
const dynamic = (v: unknown): boolean => (typeof v === "string" ? v.includes("${") : Array.isArray(v) ? v.some(dynamic) : isRow(v) && ("@path" in v || "@call" in v || Object.values(v).some(dynamic)));

/** Everything the app's ops and inputs may put at each path: the literals, and the paths that take anything. */
function written(u: Row, comps: Row[]) {
  const said = new Map<string, unknown[]>(), open = new Set<string>(), typed = new Set<string>();
  const put = (path: string, v: unknown): void => {
    if (isRow(v) && v["@call"] === "if") { const a = v.args as Row; put(path, a?.then); put(path, a?.else); }
    else if (isRow(v) && ("@path" in v || "@call" in v) || typeof v === "string" && v.includes("${")) open.add(path);
    else if (isRow(v)) Object.entries(v).forEach(([k, x]) => put(`${path}/${k}`, x));
    else if (dynamic(v)) open.add(path);
    else said.set(path, [...(said.get(path) ?? []), v]);
  };
  const ops = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(ops);
    if (!isRow(x)) return;
    if (typeof x.set === "string" && x.set.includes("${")) open.add(x.set.split("${")[0].replace(/\/$/, ""));
    else if (typeof x.set === "string") put(x.set, x.to);
    if (typeof x.toggle === "string") [true, false].forEach((v) => put(String(x.toggle), v));
    for (const k of ["into", "inc", "patch", "add", "remove", "move"]) if (typeof x[k] === "string") open.add(x[k]);
    Object.values(x).forEach(ops);
  };
  ops([u.actions, u.triggers, u.migrations]);
  for (const c of comps) (function bound(x: unknown, key = ""): void {
    if (Array.isArray(x)) return x.forEach((y) => bound(y, key));
    if (!isRow(x)) return;
    const path = pathOf(x), options = c.options;
    if (path && x === c.value && ["TextField", "DateTimeInput"].includes(String(c.component))) typed.add(path); // a field stores what is typed as text, a number too
    if (path && ["value", "values", "open", "selected", "active", "data"].includes(key)) {
      if (Array.isArray(options) && options.every((o) => isRow(o) && !dynamic(o.value))) options.forEach((o) => put(path, (o as Row).value));
      else if (key !== "data") open.add(path);
    }
    Object.entries(x).forEach(([k, v]) => bound(v, k));
  })(c);
  for (const f of Array.isArray(u.settings) ? u.settings : []) if (isRow(f)) open.add(String(f.path));
  return { said, open, typed };
}

export function deadConditions(p: UtopiaPackage): string[] {
  const out = new Set<string>(), u = p.utopia as unknown as Row, data = initialData(p) as Row, fns = catalogFor(p.utopia).functions as Record<string, { returnType?: string }>;
  const comps = p.messages.flatMap((m) => ("createSurface" in m ? ((m.createSurface as unknown as Row).components as Row[] | undefined) ?? [] : [])).filter(isRow);
  const computed = isRow(u.computed) ? u.computed : {}, at = (path: string) => path.split("/").slice(1).reduce<unknown>((x, k) => (x as Row | undefined)?.[k], data);
  const { said, open, typed } = written(u, comps);
  const listOf = (path: string): string | undefined => { const name = path.split("/")[1]; const c = computed[path] ?? computed[`/${name}`]; const key = c ? /"@path":"\/([^"/]+)"/.exec(JSON.stringify(c))?.[1] : path.split("/").length === 2 ? name : undefined; return key && Array.isArray(data[key]) ? key : undefined; };
  /** A field of a row of the list at `rows`: text or a list when it always is. */
  const field = (rows: string | undefined, f: string): string => {
    const key = rows && listOf(rows), type = key ? shapeOf(p, key)?.[f] : undefined;
    if (!key || !type || !TEXT.includes(type)) return "";
    return (data[key] as Row[]).some((r) => isRow(r) && (yesNo(r[f]) || (r[f] != null && typeof r[f] !== "string" && !Array.isArray(r[f])))) ? "" : "text";
  };
  const followed = (path: string) => !path.startsWith("/$") && !Object.keys(computed).some((k) => path === k || path.startsWith(`${k}/`) || k.startsWith(`${path}/`)) && !Array.isArray(data[path.split("/")[1]])
    && ![...open].some((o) => path === o || path.startsWith(`${o}/`) || o.startsWith(`${path}/`)) && ![...said.keys()].some((k) => k.startsWith(`${path}/`));
  const kindOf = (v: unknown): string => (typeof v === "string" ? (yesNo(v) ? "" : "text") : Array.isArray(v) ? "a list" : "");
  /** A path: a field of the row it is read in, a typed field, or everything ever put there (all of one kind, or nothing is said). */
  const pathKind = (path: string, rows?: string): string => {
    if (path.startsWith("/$event/item/")) return field(rows, path.slice(13));
    if (!path.startsWith("/")) return field(rows, path);
    if (typed.has(path)) return "typed text";
    const all = [at(path), ...(said.get(path) ?? [])].filter((v) => v != null && v !== "");
    return !followed(path) || all.some((v) => !kindOf(v)) ? "" : kindOf(all[0]);
  };
  /** A value written in place; a text that is one `${…}` alone may be anything. */
  const literalKind = (c: unknown): string => {
    if (typeof c !== "string") return Array.isArray(c) ? "a list" : "";
    if (!c.includes("${")) return kindOf(c);
    return /^\$\{[^{}]*\}$/.test(c) ? "" : "text";
  };
  const kind = (c: unknown, rows?: string): string => {
    const path = pathOf(c), call = isRow(c) ? c["@call"] : undefined;
    if (path !== undefined) return pathKind(path, rows);
    if (typeof call === "string") return { string: "text", array: "a list" }[fns[call]?.returnType ?? ""] ?? "";
    return literalKind(c);
  };
  const yes = (c: unknown, where: string, rows?: string) => { const k = kind(c, rows); if (k) out.add(`${where}: ${k} is never yes: ${JSON.stringify(c).slice(0, 140)}`); };
  /** Not among what the path may hold: a row or list never equals; "" and, where nothing is ever put, `false` may. */
  const nowhere = (r: unknown, have: unknown[]) => isRow(r) || Array.isArray(r) || (!have.includes(r) && r !== "" && !(r === false && have.every((v) => v == null)));
  /** `eq` of a path with a value that nothing puts there. */
  const compared = (l: unknown, r: unknown, where: string) => {
    const path = pathOf(l), first = path?.replace(/\/0$/, "");
    if (!path || !first || !path.startsWith("/") || r === undefined || r === null || dynamic(r) || !followed(first)) return;
    const have = [at(path), at(first), ...(said.get(path) ?? []), ...(said.get(first) ?? [])].flat();
    if (nowhere(r, have)) out.add(`${where}: ${path} is never ${JSON.stringify(r)}`);
  };
  const several = (a: Row) => (Array.isArray(a.values) ? a.values : []);
  /** What a call reads as yes/no. */
  const asked = new Map<unknown, (a: Row) => unknown[]>([["if", (a) => [a.condition]], ["not", (a) => [a.value]], ["and", several], ["or", several]]);
  const walk = (x: unknown, where: string, rows?: string): void => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, where, rows));
    if (!isRow(x)) return;
    const a = (isRow(x.args) ? x.args : {}) as Row;
    for (const v of asked.get(x["@call"])?.(a) ?? []) yes(v, where, rows);
    if (x["@call"] === "eq") { compared(a.a, a.b, where); compared(a.b, a.a, where); }
    if ("if" in x) yes(x.if, where, rows);
    if ("visible" in x) yes(x.visible, where, rows);
    const inner = pathOf(x.each) ?? rows;
    for (const [k, v] of Object.entries(x)) walk(v, where, k === "do" ? inner : rows);
  };
  for (const [n, ops] of Object.entries((u.actions ?? {}) as Row)) walk(ops, `action ${n}`);
  for (const [n, c] of Object.entries(computed)) walk(c, `computed ${n}`);
  const byId = new Map(comps.map((c) => [c.id, c])), inside = new Map<unknown, string>();
  const mark = (id: unknown, rows: string): void => {
    const c = byId.get(id);
    if (!c || inside.has(id)) return;
    inside.set(id, rows);
    for (const k of [c.child, c.content, c.trigger, ...(Array.isArray(c.children) ? c.children : [])]) if (typeof k === "string") mark(k, rows);
  };
  for (const c of comps) if (isRow(c.children) && pathOf(c.children)) mark(c.children.componentId, pathOf(c.children)!);
  for (const c of comps) if (c.component !== "Game") walk(c, `${String(c.component)} ${String(c.id)}`, inside.get(c.id)); // a game reads its own state
  return [...out];
}
