// What a list on a page reads from each of its items must be in the items: a button whose list item is empty is drawn, and does nothing or the wrong thing when tapped.
type Def = { id: string; component: string; children?: unknown; child?: string; content?: string } & Record<string, unknown>;
type Json = Record<string, unknown>;
function defs(x: unknown, out = new Map<string, Def>()) {
  if (Array.isArray(x)) for (const v of x) defs(v, out);
  else if (x && typeof x === "object") { const d = x as Def; if (typeof d.id === "string" && typeof d.component === "string") out.set(d.id, d); for (const v of Object.values(x)) defs(v, out); }
  return out;
}
/** The names read from the list item itself: `{"@path": "id"}` and `${name}`. */
function reads(x: unknown, out: Set<string>) {
  if (typeof x === "string") for (const m of x.matchAll(/\$\{(\w+)\}/g)) out.add(m[1]!);
  else if (Array.isArray(x)) for (const v of x) reads(v, out);
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (k !== "@path") reads(v, out); else if (typeof v === "string" && /^\w+$/.test(v)) out.add(v); }
}
/** Every read of a missing field, as "list > part: field"; empty when all is wired. `state` is what the page sees under $sys. */
export function unwired(page: unknown, state: Json): string[] {
  const all = defs(page), bad = new Set<string>();
  const walk = (id: string | undefined, item: Json | null, at: string) => {
    const d = id && all.get(id); if (!d) return;
    const { children, child, content, id: _, ...rest } = d, names = new Set<string>();
    if (item) { reads(rest, names); for (const n of names) if (!(n in item)) bad.add(`${at} > ${d.id}: ${n}`); }
    walk(child, item, at); walk(content, item, at);
    if (Array.isArray(children)) for (const c of children) walk(c as string, item, at);
    else if (children) {
      const { path, componentId } = children as { path: string; componentId: string }, own = !path.startsWith("/");
      if (own && !item) return;
      const list = own ? item![path] : path.startsWith("/$sys/") ? path.slice(6).split("/").reduce<unknown>((o, k) => (o as Json | undefined)?.[k], state) : [];
      if (Array.isArray(list)) for (const x of list) walk(componentId, x as Json, own ? `${at}/${path}` : path);
    }
  };
  walk("root", null, "");
  return [...bad].sort();
}
