// A language pack's own checks. Apart from scripts/strings-audit.ts, which reads the word lists: the app loads this at start and needs none of them.
import { en, type Str } from "./en";

/** The `${…}` groups of a template (nested ones whole) and the `{name}` holes, sorted: what a translation must keep. */
export const holes = (s: string) => {
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) if (s[i] === "$" && s[i + 1] === "{") { let d = 0, j = i + 1; for (; j < s.length; j++) { if (s[j] === "{") d++; else if (s[j] === "}" && --d === 0) break; } out.push(s.slice(i, j + 1).replace(/'[^'$]*'/g, "''")); i = j; /* words in quotes (then: ' overdue') are the translator's */ }
  return [...out, ...(s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "").match(/\{\w+\}/g) ?? [])].sort().join("\u0001");
};
export const forms = (s: Str) => (typeof s === "string" ? [s] : Object.values(s));

/** What is wrong with a pack's strings (an object of English keys): a value that isn't text or a plural, a plural with no `other`, different {placeholders}. */
export function packProblems(strings: unknown): string[] {
  if (!strings || typeof strings !== "object" || Array.isArray(strings)) return ['strings must be an object like { "settings.title": "..." }'];
  const out: string[] = [];
  for (const [k, v] of Object.entries(strings as Record<string, unknown>)) {
    const base = (en as Record<string, Str>)[k];
    if (base === undefined) continue; // a word this version no longer has: the pack still installs, the word is never read
    if (typeof v !== "string" && !(v && typeof v === "object" && typeof (v as Record<string, unknown>).other === "string" && Object.values(v).every((x) => typeof x === "string"))) out.push(`${k}: must be text, or plural forms with an "other"`);
    else {
      const want = holes(typeof base === "string" ? base : base.other);
      if (forms(v as Str).some((f) => holes(f).split("\u0001").some((h) => h && !want.includes(h)))) out.push(`${k}: placeholders differ from English`);
    }
  }
  return out;
}
