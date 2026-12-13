import type { UtopiaPackage } from "./package";
import { v1to2 } from "../../packages/spec/src/v1to2";

// A preset is a spec 2 app that is another app with changes: `{ "extends": "<base id>", "patch": [ ...JSON Patch ops ] }`, stored as apps/presets/<id>.preset.json.
// The catalog expands it to the full file at load, so Discover, install, links, shares, sync and packs see the same app id and file as before:
// merging near-duplicates this way loses nothing, and an installed copy keeps its data because the id and the shape do not move.
// Only `replace`, `add` and `remove` are used (RFC 6902 paths); arrays are patched by index.

/** `at`: where an added object key sits among its siblings, so a key order (and what the screens print of it) survives. */
export type Op = { op: "replace" | "add" | "remove"; path: string; value?: unknown; at?: number };
/** `swap`: words changed everywhere they occur (the name, the icon, the id…), applied first; `patch`: what is left. */
export type Preset = { extends: string; swap?: [string, string][]; patch: Op[] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const esc = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");
const unesc = (k: string) => k.replace(/~1/g, "/").replace(/~0/g, "~");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The ops that turn `a` into `b`. */
export function diff(a: unknown, b: unknown, at = ""): Op[] {
  if (same(a, b)) return [];
  if (isObj(a) && isObj(b)) {
    if (Object.keys(a).filter((k) => k in b).join("\0") !== Object.keys(b).filter((k) => k in a).join("\0")) return [{ op: "replace", path: at, value: b }]; // the shared keys changed places: only a whole value keeps their order
    const out: Op[] = [];
    for (const k of Object.keys(a)) if (!(k in b)) out.push({ op: "remove", path: `${at}/${esc(k)}` });
    Object.keys(b).forEach((k, i) => out.push(...(k in a ? diff(a[k], b[k], `${at}/${esc(k)}`) : [{ op: "add" as const, path: `${at}/${esc(k)}`, value: b[k], at: i }])));
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const keyed = (l: unknown[]) => l.length > 0 && l.every((x) => isObj(x) && typeof x.id === "string") && new Set(l.map((x) => (x as { id: string }).id)).size === l.length;
    if (keyed(a) && keyed(b)) { // lists of things with ids (components, items): matched by id, so one insertion is one op, not a shift of every index after it
      const ids = (l: unknown[]) => l.map((x) => (x as { id: string }).id), ia = ids(a), ib = ids(b), out: Op[] = [];
      const kept = ia.filter((x) => ib.includes(x)), order = ib.filter((x) => ia.includes(x));
      if (kept.join() === order.join()) {
        for (let i = a.length - 1; i >= 0; i--) if (!ib.includes(ia[i])) out.push({ op: "remove", path: `${at}/${i}` });
        b.forEach((x, i) => ia.includes(ib[i]) || out.push({ op: "add", path: `${at}/${i}`, value: x }));
        b.forEach((x, i) => ia.includes(ib[i]) && out.push(...diff(a[ia.indexOf(ib[i])], x, `${at}/${i}`)));
        return out;
      }
    }
    const out: Op[] = [], n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) out.push(...diff(a[i], b[i], `${at}/${i}`));
    for (let i = a.length - 1; i >= n; i--) out.push({ op: "remove", path: `${at}/${i}` }); // from the end, so each index is still true
    for (let i = n; i < b.length; i++) out.push({ op: "add", path: `${at}/${i}`, value: b[i] });
    return out;
  }
  return [{ op: "replace", path: at, value: b }];
}

/** `base` with the ops applied; `base` itself is not changed. */
export function apply<T>(base: T, ops: Op[]): T {
  let root = structuredClone(base) as unknown;
  for (const { op, path, value, at: pos } of ops) {
    const keys = path.split("/").slice(1).map(unesc);
    const last = keys.pop()!; let at = root as Record<string, unknown> & unknown[];
    for (const k of keys) at = at[k] as typeof at;
    if (path === "") root = structuredClone(value); // the whole document
    else if (op === "remove") Array.isArray(at) ? at.splice(Number(last), 1) : delete at[last];
    else if (Array.isArray(at) && op === "add") at.splice(last === "-" ? at.length : Number(last), 0, structuredClone(value)); // "-" appends (RFC 6902)
    else if (op === "add" && pos !== undefined && !(last in at)) { // an object key at its place among the others
      const keys = Object.keys(at).filter((k) => k !== last); keys.splice(pos, 0, last);
      const copy = { ...at, [last]: structuredClone(value) } as Record<string, unknown>;
      for (const k of Object.keys(at)) delete at[k];
      for (const k of keys) (at as Record<string, unknown>)[k] = copy[k];
    } else at[last] = structuredClone(value);
  }
  return root as T;
}

/** The full app a preset describes. */
export const expand = (base: UtopiaPackage, preset: Preset): UtopiaPackage => apply(swapped(base, preset.swap ?? []), preset.patch);

/** Every string of `v` with each `from` replaced by its `to`, in order. */
const swapped = <T,>(v: T, swap: [string, string][]): T =>
  swap.length ? (JSON.parse(JSON.stringify(v), (_, x) => (typeof x === "string" ? swap.reduce((t, [a, b]) => t.split(a).join(b), x) : x)) as T) : v;

/** The preset that turns `base` into `variant` (its `utopia.id` is in the patch, so the expanded app answers to the variant's own id). */
export const presetOf = (base1: UtopiaPackage, variant1: UtopiaPackage): Preset => {
  const base = v1to2(base1 as never) as unknown as UtopiaPackage, variant = v1to2(variant1 as never) as unknown as UtopiaPackage; // presets patch spec 2 files (a forge builds v1 in memory)
  const pairs: [string, string][] = [[base.utopia.id, variant.utopia.id], [base.description, variant.description], [base.name, variant.name], [base.utopia.icon ?? "", variant.utopia.icon ?? ""]];
  const swap = pairs.filter(([a, b]) => a && a !== b && !pairs.some(([c]) => c !== a && c.includes(a))).sort(([a], [b]) => b.length - a.length); // a word inside another swapped word is left to it
  return { extends: base.utopia.id, ...(swap.length ? { swap } : {}), patch: diff(swapped(base, swap), variant) };
};

/** Every app of a catalog: full files plus presets expanded against them (a preset may extend another preset's base only through that base's own full file). */
export function withPresets(full: UtopiaPackage[], presets: Preset[]): UtopiaPackage[] {
  const by = new Map(full.map((p) => [p.utopia.id, p]));
  return [...full, ...presets.flatMap((s) => (by.has(s.extends) ? [expand(by.get(s.extends)!, s)] : []))];
}

/** A canonical form (keys sorted), so two files with the same content hash alike whatever their key order. */
export const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x));
