// What each language lacks (it falls back to English) and what is broken: a {placeholder} or ${path} unlike English, a plural form with no `other`, a key or word English doesn't have.
import { en, type Str } from "../src/shell/strings/en";
import { LANGUAGES } from "../src/shell/strings/tables";
import { forms, holes } from "../src/shell/strings/pack";
import enWords from "../src/shell/strings/words/en.json";
import moreWords from "../src/shell/strings/words/more.json"; // words some languages carry beyond the common ones (Settings section titles and summaries): they may wait for a translator
const english = enWords.filter(Boolean), more = moreWords.filter(Boolean); // the last "" line of a words file only keeps parallel edits mergeable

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

