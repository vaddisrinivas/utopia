// An app file in the person's language: its labels, titles, toasts and empty states, never its data or logic.
// Common words come from the shipped tables (words/<lang>.json); the rest from "Translate this app", which asks the person's own AI once and keeps the answer on this device.
import type { AI } from "../../../packages/ai/ai";
import type { UtopiaPackage } from "../../../packages/runtime/package";
import { extractJson } from "../../../packages/ai/prompt";
import { fill, lang, langName } from ".";
import { LANGUAGES, type Words } from "./tables";

/** Keys whose literal strings people read. Values, ids, paths, icon names and option `value`s are never touched. */
const SHOWN = new Set(["text", "label", "title", "placeholder", "caption", "description", "toast", "body", "empty", "hint", "subtitle", "message"]);
/** Starting data of a system app that is words on screen (its rows, their notes, the state lines). */
const SHOWN_DATA = new Set([...SHOWN, "note", "noteIos", "sub", "rtext", "fstate", "rstate"]);
/** "# ✅ Edit item:" → ["# ✅ ", "Edit item", ":"]: markdown, emoji and end punctuation stay; the words are looked up. */
const PARTS = /^([#>*_\s+•-]*(?:[^\p{L}\p{N}\s(¿¡$'"“]+\s+)?)(.*?)([\s…:.!?]*)$/su;
const cache = (app: string, l = lang()) => `utopia:tr:${l}:${app}`;

/** One string in the current language: this app's AI translations first, then the shipped common words; else as written. */
export function word(s: string, mine: Words = {}, l = lang()): string {
  if (mine[s]) return mine[s];
  const own = LANGUAGES[l as keyof typeof LANGUAGES]?.[2][s]; // the whole string as written, markers and all
  if (own) return own;
  const [, pre, core, post] = PARTS.exec(s) ?? [];
  const w = core && (mine[core] ?? LANGUAGES[l as keyof typeof LANGUAGES]?.[2][core]);
  return w ? pre + w + post : s;
}

/** A shell string written in English at the call site (`w("Allow camera")`, `w("Saved to {app}", { app })`): its words-table translation in the current language, else the English itself. */
export const w = (s: string, vars: Record<string, string | number | undefined> = {}) => fill(word(s), vars);

/** Calls `f` on every shown string of the app's screens, actions, blocks and widget; returns the app with its answers. A system app (`sys`) also has its computed texts, starting data and the words it sets as a state line ("Syncing…") done. */
function each(pkg: UtopiaPackage, f: (s: string) => string, sys = false): UtopiaPackage {
  const text = (v: unknown): unknown => {
    if (typeof v === "string") return v.trim() ? f(v) : v;
    if (!v || typeof v !== "object" || Array.isArray(v)) return walk(v);
    const o = v as { "@call"?: unknown; args?: Record<string, unknown> };
    const a = o.args;
    if (o["@call"] === "formatString" && typeof a?.value === "string") return { ...o, args: { ...a, value: f(a.value) } };
    if (o["@call"] === "concat" && Array.isArray(a?.values)) return { ...o, args: { ...a, values: a.values.map((x) => (typeof x === "string" ? (x.trim() ? f(x) : x) : text(x))) } };
    if (o["@call"] === "if" && a) return { ...o, args: { ...a, ...("then" in a ? { then: text(a.then) } : {}), ...("else" in a ? { else: text(a.else) } : {}) } };
    return walk(v);
  };
  // dataModel is data; a collection's `item` names fields (title: "name"), not words to translate
  const walk = (v: unknown, k0?: string): unknown =>
    Array.isArray(v) ? v.map((x) => walk(x, k0)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "dataModel" || k === "item" ? x : SHOWN.has(k) ? text(x) : sys && k === "to" && typeof x === "string" && /…|\s/.test(x) && x.length > 6 ? f(x) : walk(x, k)])) : v;
  const data = (v: unknown, k?: string): unknown =>
    Array.isArray(v) ? v.map((x) => data(x, k)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k2, x]) => [k2, data(x, k2)])) : typeof v === "string" && k && SHOWN_DATA.has(k) && v.trim() ? f(v) : v;
  const { actions, blocks, widget, contributes, computed, settings } = pkg.utopia as Record<string, unknown>;
  const msgs = walk(pkg.messages) as { createSurface?: { dataModel?: unknown } }[];
  if (sys) for (const m of msgs) if (m.createSurface?.dataModel) m.createSurface = { ...m.createSurface, dataModel: data(m.createSurface.dataModel) } as never;
  return { ...pkg, messages: msgs as never, utopia: { ...pkg.utopia, ...(actions ? { actions: walk(actions) } : {}), ...(blocks ? { blocks: walk(blocks) } : {}), ...(widget ? { widget: walk(widget) } : {}), ...(settings ? { settings: walk(settings) } : {}), ...(contributes ? { contributes: walk(contributes) } : {}), ...(sys && computed ? { computed: Object.fromEntries(Object.entries(computed as object).map(([k, x]) => [k, text(x)])) } : {}) } as never };
}

/** This device's AI translations of one app (empty until "Translate this app"). */
export const translations = (app: string, l = lang()): Words => JSON.parse(globalThis.localStorage?.getItem(cache(app, l)) ?? "{}") as Words;
/** Forget them: the app shows its own words again, with the shipped common words. */
export const forget = (app: string, l = lang()) => globalThis.localStorage.removeItem(cache(app, l));

const memo = new WeakMap<UtopiaPackage, [string, UtopiaPackage]>();
/** The app in the current language. English (or a language with no table and no translations) gives the same object back. */
export function localize(pkg: UtopiaPackage, l = lang()): UtopiaPackage {
  const hit = memo.get(pkg), mine = translations(pkg.utopia.id, l);
  if (l === "en" && !Object.keys(mine).length) return pkg;
  const key = `${l}|${JSON.stringify(mine)}`;
  if (hit?.[0] === key) return hit[1];
  const out = { ...each(pkg, (s) => word(s, mine, l), pkg.utopia.id.startsWith("sys-")), name: word(pkg.name, mine, l), description: pkg.description && word(pkg.description, mine, l) };
  memo.set(pkg, [key, out]);
  return out;
}

/** Strings the tables don't cover yet: what "Translate this app" sends. */
export function untranslated(pkg: UtopiaPackage, l = lang()): string[] {
  const mine = translations(pkg.utopia.id, l), out = new Set<string>();
  const table = LANGUAGES[l as keyof typeof LANGUAGES]?.[2] ?? {}, known = (s: string) => word(s, mine, l) !== s || s in mine || s in table; // a word kept as written on purpose (USD, kg) is known
  each(pkg, (s) => (!known(s) && /\p{L}/u.test(s) && out.add(s), s), pkg.utopia.id.startsWith("sys-"));
  for (const s of [pkg.name, pkg.description]) if (s && !known(s)) out.add(s);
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

/** An app's name in the current language (its own name when no word is known); `or` when it has none. */
export const nm = (p?: { name?: string } | null, or = ""): string => (p?.name ? word(p.name) : or);
