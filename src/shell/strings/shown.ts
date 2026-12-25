// Which strings of an app file people read (split from localize.ts so gen:words can ask the same question of catalog/parts without the device lookup).
import type { UtopiaPackage } from "@utopia/runtime/package";

/** "# ✅ Edit item:" → ["# ✅ ", "Edit item", ":"]: markdown, emoji and end punctuation stay; the words are looked up. */
export const PARTS = /^([#>*_\s+•-]*(?:[^\p{L}\p{N}\s(¿¡$'"“]+\s+)?)(.*?)([\s…:.!?]*)$/su;
/** A string without its markers and end punctuation. */
export const core = (s: string): string => PARTS.exec(s)?.[2] || s;

/** Keys whose literal strings people read. Values, ids, paths, icon names and option `value`s are never touched. */
const SHOWN = new Set(["text", "label", "title", "placeholder", "caption", "description", "toast", "body", "empty", "hint", "subtitle", "message"]);
/** Starting data of a system app that is words on screen (its rows, their notes, the state lines). */
const SHOWN_DATA = new Set([...SHOWN, "note", "noteIos", "sub", "rtext", "fstate", "rstate"]);

/** Calls `f` on every shown string of the app's screens, actions, blocks and widget, and of a computed line named …Says; returns the app with its answers. A system app (`sys`) also has its computed texts, starting data and the words it sets as a state line ("Syncing…") done. */
export function each(pkg: UtopiaPackage, f: (s: string) => string, sys = false): UtopiaPackage {
  const text = (v: unknown): unknown => {
    if (typeof v === "string") return v.trim() ? f(v) : v;
    if (!v || typeof v !== "object" || Array.isArray(v)) return walk(v);
    const o = v as { "@call"?: unknown; args?: Record<string, unknown> };
    const a = o.args;
    if (o["@call"] === "formatString" && typeof a?.value === "string") return { ...o, args: { ...a, value: f(a.value) } };
    if (o["@call"] === "concat" && Array.isArray(a?.values)) return { ...o, args: { ...a, values: a.values.map((x) => text(x)) } };
    if (o["@call"] === "if" && a) return { ...o, args: Object.fromEntries(Object.entries(a).map(([k, x]) => [k, k === "then" || k === "else" ? text(x) : x])) };
    return walk(v);
  };
  // dataModel is data; a collection's `item` names fields (title: "name"), not words to translate
  const walk = (v: unknown, k0?: string): unknown =>
    // error-ok: not a message: the pattern picks texts to translate
    Array.isArray(v) ? v.map((x) => walk(x, k0)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "dataModel" || k === "item" ? x : SHOWN.has(k) ? text(x) : sys && k === "to" && typeof x === "string" && /…|\s/.test(x) && x.length > 6 ? f(x) : walk(x, k)])) : v;
  const data = (v: unknown, k?: string): unknown =>
    Array.isArray(v) ? v.map((x) => data(x, k)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k2, x]) => [k2, data(x, k2)])) : typeof v === "string" && k && SHOWN_DATA.has(k) && v.trim() ? f(v) : v;
  const { actions, blocks, widget, contributes, computed, settings } = pkg.utopia as Record<string, unknown>;
  const msgs = walk(pkg.messages) as { createSurface?: { dataModel?: unknown } }[];
  if (sys) for (const m of msgs) if (m.createSurface?.dataModel) m.createSurface = { ...m.createSurface, dataModel: data(m.createSurface.dataModel) } as never;
  return { ...pkg, messages: msgs as never, utopia: { ...pkg.utopia, ...(actions ? { actions: walk(actions) } : {}), ...(blocks ? { blocks: walk(blocks) } : {}), ...(widget ? { widget: walk(widget) } : {}), ...(settings ? { settings: walk(settings) } : {}), ...(contributes ? { contributes: walk(contributes) } : {}), ...(computed ? { computed: Object.fromEntries(Object.entries(computed as object).map(([k, x]) => [k, sys || k.endsWith("Says") ? text(x) : x])) } : {}) } as never };
}
