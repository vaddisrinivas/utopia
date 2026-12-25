// A condition (`if`, `condition`, `visible`) that is text, a list or an object counts as "no" (A2UI's toBoolean). Say where, and what to write. Warnings only.
import { getAt, parsePointer, toBoolean, type CatalogSpec } from "@utopia/a2ui";
import type { UtopiaPackage } from "./package";

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const KINDS = ["text", "a list", "an object"] as const;
/** What a value would be as a condition: nothing to say for yes/no, numbers, "true"/"false" and not-yet values. */
const kindOf = (v: unknown): (typeof KINDS)[number] | undefined =>
  Array.isArray(v) ? "a list" : typeof v === "string" ? (/^(true|false)$/i.test(v) ? undefined : "text") : isRow(v) && !toBoolean(v) && typeof v.valid !== "boolean" ? "an object" : undefined; // error-ok: names the kind of a value; no error is caught or folded
const TEXT_TYPES = ["text", "longtext", "date", "time", "datetime", "url", "image", "id", "choice"];
const write = (path: string) => `write {"@call":"not","args":{"value":{"@call":"isEmpty","args":{"value":{"@path":"${path}"}}}}} for "has something", or compare it with {"@call":"eq","args":{"a":{"@path":"${path}"},"b":…}}`;

export function conditionWarnings(p: UtopiaPackage, data: Row, fns: CatalogSpec["functions"], shape: (key: string) => Record<string, unknown> | undefined): string[] {
  const out: string[] = [], computed: Row = isRow(p.utopia.computed) ? p.utopia.computed : {};
  const at = (path: string): unknown => { const seg = parsePointer(path); return seg ? getAt(data as never, seg) : undefined; };
  /** The list a template repeats over; a computed one (filtered, sorted) is traced to the first stored list it reads. */
  const listKey = (path: string): string => { const name = path.split("/")[1] ?? ""; return name in computed ? (/"path":"\/([^"/]+)/.exec(JSON.stringify(computed[name]))?.[1] ?? name) : name; };
  /** Paths an op answers into, or sets to yes/no: what they hold at the start says nothing about what a condition will read (addEvent answers true into a ""). */
  const answered = new Set<string>();
  JSON.stringify(p.utopia.actions ?? {}, (_, v) => {
    if (isRow(v) && typeof v.into === "string") answered.add(v.into);
    if (isRow(v) && typeof v.set === "string" && typeof v.to === "boolean") answered.add(v.set);
    return v;
  });
  const found = (c: unknown, item: string | undefined): [string, string] | undefined => {
    const bound = isRow(c) ? c["@path"] ?? c.path : undefined, call = isRow(c) ? c["@call"] ?? c.call : undefined;
    const path = typeof bound === "string" ? bound : typeof c === "string" ? /^\$\{([^{}()]+)\}$/.exec(c)?.[1] : undefined;
    if (path !== undefined) {
      if (answered.has(path)) return undefined;
      if (path.startsWith("/") || item === undefined) { const k = kindOf(at(path.startsWith("/") ? path : `/${path}`)); return k && [k, path]; }
      const key = listKey(item), field = path.split("/")[0], declared = shape(key)?.[field];
      if (declared !== undefined) return TEXT_TYPES.includes(String(declared)) ? ["text", path] : undefined;
      const rows = at(`/${key}`), k = (Array.isArray(rows) ? rows : []).map((r) => (isRow(r) ? kindOf(getAt(r as never, path.split("/"))) : undefined)).find(Boolean);
      return k && [k, path];
    }
    if (typeof c === "string") return c.includes("${") ? undefined : kindOf(c) && ["text", ""];
    if (typeof call === "string") {
      const type = (fns as Record<string, { returnType?: string }>)[call]?.returnType;
      return type === "string" || type === "array" ? [type === "string" ? "text" : "a list", ""] : undefined;
    }
    return undefined;
  };
  const say = (where: string, c: unknown, item?: string) => {
    const f = found(c, item);
    if (f) out.push(`${where} is ${f[0]}, which counts as "no"; ${f[1] ? write(f[1]) : "compare it, or use isEmpty, so it answers yes or no"}`);
  };
  const ops = (list: unknown, where: string): void => void (Array.isArray(list) && list.forEach((op, i) => {
    if (!isRow(op)) return;
    if ("if" in op) say(`${where} op ${i}: if`, op.if);
    for (const b of ["then", "else", "do"]) ops(op[b], `${where} op ${i} ${b}`);
  }));
  for (const [name, list] of Object.entries(isRow(p.utopia.actions) ? p.utopia.actions : {})) ops(list, `action ${name}`);
  for (const m of p.messages) {
    const parts = ("createSurface" in m ? (m.createSurface as Row).components : undefined) as Row[] | undefined;
    if (!Array.isArray(parts)) continue;
    const byId = new Map(parts.filter(isRow).map((d) => [d.id, d])), inside = new Map<unknown, string>();
    const mark = (id: unknown, path: string) => {
      const d = byId.get(id);
      if (!d || inside.has(id)) return;
      inside.set(id, path);
      for (const v of [d.child, d.content, d.trigger, ...(Array.isArray(d.children) ? d.children : []), ...(Array.isArray(d.tabs) ? d.tabs.map((t) => (isRow(t) ? t.child : undefined)) : [])]) if (typeof v === "string") mark(v, path);
    };
    for (const d of parts) { const c = isRow(d) ? d.children : undefined; const from = isRow(c) ? c["@path"] ?? c.path : undefined;
      if (isRow(c) && typeof c.componentId === "string" && typeof from === "string") mark(c.componentId, from); }
    for (const d of parts.filter(isRow)) {
      const item = inside.get(d.id), where = `${String(d.component)} ${String(d.id)}`;
      if (d.visible !== undefined) say(`${where}: visible`, d.visible, item);
      const checks = d["@checks"] ?? d.checks;
      (Array.isArray(checks) ? checks : []).forEach((c, i) => isRow(c) && say(`${where}: check ${i} condition`, c.condition, item));
    }
  }
  return out;
}
