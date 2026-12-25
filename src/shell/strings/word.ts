// The shell's one-string lookup (split from localize.ts so the sealed "use dom" components take only this, not the AI and package graph localize.ts needs to translate a whole app: PERF3).
import { fill, lang } from ".";
import { PARTS } from "./shown";
import { LANGUAGES, type Words } from "./tables";

export const tableOf = (l: string): Words => LANGUAGES[l as keyof typeof LANGUAGES]?.[2] ?? {};

/** One string in the current language: this app's AI translations first, then the shipped common words; else as written. */
export function word(s: string, mine: Words = {}, l = lang()): string {
  if (mine[s]) return mine[s];
  const own = tableOf(l)[s]; // the whole string as written, markers and all
  if (own) return own;
  const [, pre, mid, post] = PARTS.exec(s) ?? [];
  const w = mid && (mine[mid] ?? tableOf(l)[mid]);
  return w ? pre + w + post : s;
}

/** A shell string written in English at the call site (`w("Allow camera")`, `w("Saved to {app}", { app })`): its words-table translation in the current language, else the English itself. */
export const w = (s: string, vars: Record<string, string | number | undefined> = {}) => fill(word(s), vars);
