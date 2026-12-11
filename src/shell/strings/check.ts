// What each language lacks (it falls back to English) and what is broken: a {placeholder} or ${path} unlike English, a plural form with no `other`, a key or word English doesn't have.
import { en, type Str } from "./en";
import { LANGUAGES } from "./tables";
import english from "./words/en.json";

const holes = (s: string) => (s.match(/\$?\{[\w/.]+\}/g) ?? []).sort().join();
const forms = (s: Str) => (typeof s === "string" ? [s] : Object.values(s));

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
      else if (!forms(mine).some((f) => holes(f) === want) || forms(mine).some((f) => holes(f).split(",").some((h) => h && !want.includes(h)))) broken.push(`${k}: placeholders differ`);
    }
    for (const k of Object.keys(shell)) if (!(k in en)) broken.push(`${k}: not an English key`);
    for (const w of english) if (!words[w]) missing.push(`word: ${w}`);
    for (const [w, v] of Object.entries(words)) if (!english.includes(w)) broken.push(`word ${w}: not in words/en.json`);
    else if (holes(v) !== holes(w)) broken.push(`word ${w}: placeholders differ`);
    out[l] = { missing, broken };
  }
  return out;
}

