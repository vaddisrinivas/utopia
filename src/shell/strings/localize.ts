// An app file in the person's language: its labels, titles, toasts and empty states, never its data or logic.
// Common words come from the shipped tables (words/<lang>.json); the rest from "Translate this app", which asks the person's own AI once and keeps the answer on this device.
import type { AI } from "../../utopia/ai";
import type { UtopiaPackage } from "../../utopia/package";
import { extractJson } from "../../utopia/prompt";
import { lang, langName } from ".";
import { LANGUAGES, type Words } from "./tables";

/** Keys whose literal strings people read. Values, ids, paths, icon names and option `value`s are never touched. */
const SHOWN = new Set(["text", "label", "title", "placeholder", "caption", "description", "toast", "body", "empty", "hint", "subtitle"]);
/** "# ✅ Edit item:" → ["# ✅ ", "Edit item", ":"]: markdown, emoji and end punctuation stay; the words are looked up. */
const PARTS = /^([#>*_\s+•-]*(?:[^\p{L}\p{N}\s(¿¡$'"“]+\s+)?)(.*?)([\s…:.!?]*)$/su;
const cache = (app: string, l = lang()) => `utopia:tr:${l}:${app}`;

/** One string in the current language: this app's AI translations first, then the shipped common words; else as written. */
export function word(s: string, mine: Words = {}, l = lang()): string {
  if (mine[s]) return mine[s];
  const [, pre, core, post] = PARTS.exec(s) ?? [];
  const w = core && (mine[core] ?? LANGUAGES[l as keyof typeof LANGUAGES]?.[2][core]);
  return w ? pre + w + post : s;
}

/** Calls `f` on every shown string of the app's screens, actions, blocks and widget; returns the app with its answers. */
function each(pkg: UtopiaPackage, f: (s: string) => string): UtopiaPackage {
  const text = (v: unknown): unknown => {
    if (typeof v === "string") return v.trim() ? f(v) : v;
    if (!v || typeof v !== "object" || Array.isArray(v)) return walk(v);
    const o = v as { "@call"?: unknown; args?: Record<string, unknown> };
    if (o["@call"] === "formatString" && typeof o.args?.value === "string") return { ...o, args: { ...o.args, value: f(o.args.value) } };
    if (o["@call"] === "concat" && Array.isArray(o.args?.values)) return { ...o, args: { ...o.args, values: o.args.values.map((x) => (typeof x === "string" && x.trim() ? f(x) : x)) } };
    return walk(v);
  };
  const walk = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "dataModel" ? x : SHOWN.has(k) ? text(x) : walk(x)])) : v;
  const { actions, blocks, widget } = pkg.utopia as Record<string, unknown>;
  return { ...pkg, messages: walk(pkg.messages) as never, utopia: { ...pkg.utopia, ...(actions ? { actions: walk(actions) } : {}), ...(blocks ? { blocks: walk(blocks) } : {}), ...(widget ? { widget: walk(widget) } : {}) } as never };
}

/** This device's AI translations of one app (empty until "Translate this app"). */
export const translations = (app: string, l = lang()): Words => JSON.parse(globalThis.localStorage?.getItem(cache(app, l)) ?? "{}") as Words;
/** Forget them: the app shows its own words again, with the shipped common words. */
export const forget = (app: string, l = lang()) => globalThis.localStorage.removeItem(cache(app, l));

/** The app in the current language. English (or a language with no table and no translations) gives the same object back. */
export function localize(pkg: UtopiaPackage, l = lang()): UtopiaPackage {
  const mine = translations(pkg.utopia.id, l);
  if (l === "en" && !Object.keys(mine).length) return pkg;
  return { ...each(pkg, (s) => word(s, mine, l)), name: mine[pkg.name] ?? pkg.name, description: pkg.description && (mine[pkg.description] ?? pkg.description) };
}

/** Strings the tables don't cover yet: what "Translate this app" sends. */
export function untranslated(pkg: UtopiaPackage, l = lang()): string[] {
  const mine = translations(pkg.utopia.id, l), out = new Set<string>();
  each(pkg, (s) => (word(s, mine, l) === s && /\p{L}/u.test(s) && out.add(s), s));
  for (const s of [pkg.name, pkg.description]) if (s && !mine[s]) out.add(s);
  return [...out];
}

/** Ask the person's own AI for the rest of this app's words, in batches, and keep them on this device. Returns how many it added. */
export async function translateApp(ai: AI, pkg: UtopiaPackage, l = lang()): Promise<number> {
  const todo = untranslated(pkg, l), mine = { ...translations(pkg.utopia.id, l) };
  const system = `Translate a small app's interface strings from English into ${langName(l)} (${l}). Keep \${...} placeholders, emoji, markdown markers, numbers and units exactly. Short, natural UI wording. Reply with only a JSON object mapping each given string to its translation.`;
  for (let i = 0; i < todo.length; i += 120) {
    const got = extractJson(await ai.reply([{ role: "user", content: JSON.stringify(todo.slice(i, i + 120)) }], "low", system)) as Record<string, unknown>;
    for (const [k, v] of Object.entries(got ?? {})) if (typeof v === "string" && v.trim() && todo.includes(k)) mine[k] = v;
  }
  globalThis.localStorage.setItem(cache(pkg.utopia.id, l), JSON.stringify(mine));
  return todo.filter((s) => mine[s]).length;
}
