// An app file in the person's language: its labels, titles, toasts and empty states, never its data or logic.
// Common words come from the shipped tables (words/<lang>.json); the rest from "Translate this app", which asks the person's own AI once and keeps the answer on this device.
import type { AI } from "@utopia/ai/ai";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { extractJson } from "@utopia/ai/extract";
import { lang, langName, langVersion } from ".";
import { core, each } from "./shown";
import type { Words } from "./tables";
import { tableOf, w, word } from "./word";
import { UserError } from "@utopia/util/say";
export { w, word }; // the word lookup lives in ./word so the sealed DOM components can import it without this file's AI/package graph (PERF3)

const cache = (app: string, l = lang()) => `utopia:tr:${l}:${app}`;

/** A shipped line with holes ("{{Item}} deleted"): a part of its text to look for first, how it reads in an app, its holes (`raw`: a field's key inside `${…}`), its translation. */
type Line = { lit: string; re: RegExp; holes: { name: string; raw: boolean }[]; out: string };
let at = "", held: Line[] = [];
function lines(l: string): Line[] {
  const key = `${l}|${langVersion()}|${Object.keys(tableOf(l)).length}`;
  if (at === key) return held;
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  held = Object.entries(tableOf(l)).filter(([k, v]) => k.includes("{{") && v !== k).map(([k, out]) => {
    const bits = k.split(/\{\{(\w+)\}\}/), text = bits.filter((_, i) => i % 2 === 0), holes = bits.filter((_, i) => i % 2).map((name, i) => ({ name, raw: /[/.{]$/.test(text[i]) }));
    return { lit: text.reduce((a, b) => (b.length > a.length ? b : a)), re: new RegExp(`^${text.map((x, i) => esc(x) + (holes[i] ? (holes[i].raw ? "(\\w+)" : "(.+?)") : "")).join("")}$`, "su"), holes, out, size: text.join("").length };
  }).sort((a, b) => b.size - a.size);
  at = key;
  return held;
}
/** The app's strings that are such a line, translated with its words in the holes. A hole takes a word the tables know, else one the app uses as a label or in two such lines (its item): "Nothing saved" is no item called Nothing. `strict`: only words the tables know. */
function lined(pkg: UtopiaPackage, mine: Words, l: string, strict = false): Words {
  const all = new Set<string>(), uses = new Map<string, Set<Line>>(), hits: [string, Line, string[]][] = [], out: Record<string, string> = {}, set = lines(l);
  if (!set.length) return out;
  each(pkg, (s) => (all.add(s).add(core(s)), s), pkg.utopia.id.startsWith("sys-"));
  for (const s of all) for (const n of set) {
    const m = s.includes(n.lit) && word(s, mine, l) === s && n.re.exec(s);
    if (!m) continue;
    hits.push([s, n, m.slice(1)]);
    for (const h of m.slice(1)) uses.set(h.toLowerCase(), (uses.get(h.toLowerCase()) ?? new Set()).add(n));
  }
  const say = (h: string) => { for (const x of [h, h[0].toUpperCase() + h.slice(1), h.toLowerCase()]) { const y = word(x, mine, l); if (y !== x) return y; } };
  for (const [s, n, got] of hits) if (!(s in out) && n.holes.every((h, i) => h.raw || say(got[i]) || (!strict && (all.has(got[i]) || uses.get(got[i].toLowerCase())!.size > 1))))
    out[s] = n.out.replace(/\{\{(\w+)\}\}/g, (_, name: string) => { const i = n.holes.findIndex((h) => h.name === name); return n.holes[i].raw ? got[i] : say(got[i]) ?? got[i]; });
  return out;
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
  const key = `${l}|${langVersion()}|${JSON.stringify(mine)}`; // the words arrive after the first draw
  if (hit?.[0] === key) return hit[1];
  const known = { ...lined(pkg, mine, l), ...mine };
  const out = { ...each(pkg, (s) => word(s, known, l), pkg.utopia.id.startsWith("sys-")), name: word(pkg.name, mine, l), description: pkg.description && word(pkg.description, mine, l) };
  memo.set(pkg, [key, out]);
  return out;
}

/** Strings the tables don't cover yet: what "Translate this app" sends. */
export function untranslated(pkg: UtopiaPackage, l = lang()): string[] {
  const own = translations(pkg.utopia.id, l), mine = { ...lined(pkg, own, l, true), ...own }, out = new Set<string>();
  const table = tableOf(l), known = (s: string) => word(s, mine, l) !== s || s in mine || s in table; // a word kept as written on purpose (USD, kg) is known
  each(pkg, (s) => (!known(s) && /\p{L}/u.test(s) && out.add(s), s), pkg.utopia.id.startsWith("sys-"));
  for (const s of [pkg.name, pkg.description]) if (s && !known(s)) out.add(s);
  return [...out];
}

/** Ask the person's own AI for the rest of this app's words, in batches, and keep them on this device. Returns how many it added. */
export async function translateApp(ai: AI, pkg: UtopiaPackage, l = lang()): Promise<number> {
  const todo = untranslated(pkg, l), mine = { ...translations(pkg.utopia.id, l) };
  const system = `Translate a small app's interface strings from English into ${langName(l)} (${l}). Keep \${...} placeholders, emoji, markdown markers, numbers and units exactly. Short, natural UI wording. Reply with only a JSON object mapping each given string to its translation.`;
  for (let i = 0; i < todo.length; i += 120) { // each batch is kept as it arrives: a later failure loses none of the paid ones
    const got = extractJson(await ai.reply([{ role: "user", content: JSON.stringify(todo.slice(i, i + 120)) }], "low", system)) as Record<string, unknown>;
    for (const [k, v] of Object.entries(got ?? {})) if (typeof v === "string" && v.trim() && todo.includes(k)) mine[k] = v;
    globalThis.localStorage.setItem(cache(pkg.utopia.id, l), JSON.stringify(mine));
  }
  return todo.filter((s) => mine[s]).length;
}

/** An app's name in the current language (its own name when no word is known); `or` when it has none. */
export const nm = (p?: { name?: string } | null, or = ""): string => (p?.name ? word(p.name) : or);
/** What a person reads for a thrown error: a UserError in their language; anything else is its own first line (`why` names what failed, "Couldn't add that: <line>"), never a stock line that hides the cause. */
export const said = (e: unknown, why = true): string => {
  if (e instanceof UserError) return w(e.template, e.values);
  const line = String((e as Error)?.message ?? e).split("\n")[0];
  return why ? w("Couldn't add that: {why}", { why: line }) : line;
};
