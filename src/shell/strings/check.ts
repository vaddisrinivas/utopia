// What each language lacks (it falls back to English) and what is broken: a {placeholder} or ${path} unlike English, a plural form with no `other`, a key or word English doesn't have.
import { en, type Str } from "./en";
import { LANGUAGES } from "./tables";
import enWords from "./words/en.json";
import moreWords from "./words/more.json"; // words some languages carry beyond the common ones (Settings section titles and summaries): they may wait for a translator
const english = enWords.filter(Boolean), more = moreWords.filter(Boolean); // the last "" line of a words file only keeps parallel edits mergeable

/** The `${…}` groups of a template (nested ones whole) and the `{name}` holes, sorted: what a translation must keep. */
const holes = (s: string) => {
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) if (s[i] === "$" && s[i + 1] === "{") { let d = 0, j = i + 1; for (; j < s.length; j++) { if (s[j] === "{") d++; else if (s[j] === "}" && --d === 0) break; } out.push(s.slice(i, j + 1).replace(/'[^'$]*'/g, "''")); i = j; /* words in quotes (then: ' overdue') are the translator's */ }
  return [...out, ...(s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "").match(/\{\w+\}/g) ?? [])].sort().join("\u0001");
};
const forms = (s: Str) => (typeof s === "string" ? [s] : Object.values(s));

/** What is wrong with a pack's strings (an object of English keys): a key English lacks, a value that isn't text or a plural, a plural with no `other`, different {placeholders}. */
export function packProblems(strings: unknown): string[] {
  if (!strings || typeof strings !== "object" || Array.isArray(strings)) return ['strings must be an object like { "settings.title": "..." }'];
  const out: string[] = [];
  for (const [k, v] of Object.entries(strings as Record<string, unknown>)) {
    const base = (en as Record<string, Str>)[k];
    if (base === undefined) out.push(`${k}: not an English key`);
    else if (typeof v !== "string" && !(v && typeof v === "object" && typeof (v as Record<string, unknown>).other === "string" && Object.values(v).every((x) => typeof x === "string"))) out.push(`${k}: must be text, or plural forms with an "other"`);
    else {
      const want = holes(typeof base === "string" ? base : base.other);
      if (forms(v as Str).some((f) => holes(f).split("\u0001").some((h) => h && !want.includes(h)))) out.push(`${k}: placeholders differ from English`);
    }
  }
  return out;
}

/** Per language: missing keys and words, and broken ones (scripts/check-strings.mts prints them; the tests want none). */
export function audit() {
  const out: Record<string, { missing: string[]; broken: string[] }> = {};
  for (const [l, [, shell, words]] of Object.entries(LANGUAGES)) {
    if (l === "en") continue;
    const missing: string[] = [], broken: string[] = [];
    for (const [k, v] of Object.entries(en) as [keyof typeof en, Str][]) {
      const mine = shell[k], want = holes(typeof v === "string" ? v : v.other);
      if (mine === undefined) missing.push(k);
      else if (typeof mine !== "string" && !mine.other) broken.push(`${k}: no "other" form`);
      else if (!forms(mine).some((f) => holes(f) === want) || forms(mine).some((f) => holes(f).split("\u0001").some((h) => h && !want.includes(h)))) broken.push(`${k}: placeholders differ`);
    }
    for (const k of Object.keys(shell)) if (!(k in en)) broken.push(`${k}: not an English key`);
    for (const w of english) if (!words[w]) missing.push(`word: ${w}`);
    for (const [w, v] of Object.entries(words)) if (w && !english.includes(w) && !more.includes(w)) broken.push(`word ${w}: not in words/en.json`);
    else if (holes(v) !== holes(w)) broken.push(`word ${w}: placeholders differ`);
    out[l] = { missing, broken };
  }
  return out;
}

