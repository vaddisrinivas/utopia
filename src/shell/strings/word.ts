// The shell's one-string lookup (split from localize.ts so the sealed "use dom" components take only this, not the AI and package graph localize.ts needs to translate a whole app: PERF3).
import { fill, lang } from ".";
import { LANGUAGES, type Words } from "./tables";

/** "# ✅ Edit item:" → ["# ✅ ", "Edit item", ":"]: markdown, emoji and end punctuation stay; the words are looked up. */
const PARTS = /^([#>*_\s+•-]*(?:[^\p{L}\p{N}\s(¿¡$'"“]+\s+)?)(.*?)([\s…:.!?]*)$/su;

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
