// Pseudo-locales for language QA: English made visibly foreign so truncation, untranslated text and layout flips show up in a screenshot.
//   en-XA  accented letters, about 40% longer, wrapped in ⟦ ⟧ (a string without the brackets was never routed through t())
//   ar-XB  the same, forced right-to-left (the pack's `rtl` flag), for checking mirroring without Arabic text
// A pack is installed like any language pack (installPack): {placeholders} and ${templates} are left exactly as they are.
import { en } from "../src/shell/strings/en";

const MAP: Record<string, string> = { a: "á", b: "ƀ", c: "ç", d: "ð", e: "é", f: "ƒ", g: "ĝ", h: "ĥ", i: "í", j: "ĵ", k: "ķ", l: "ļ", m: "ɱ", n: "ñ", o: "ö", p: "þ", q: "ǫ", r: "ŕ", s: "š", t: "ţ", u: "ü", v: "ṽ", w: "ŵ", x: "ẋ", y: "ý", z: "ž", A: "Á", B: "Ɓ", C: "Ç", D: "Ð", E: "É", F: "Ƒ", G: "Ĝ", H: "Ĥ", I: "Í", J: "Ĵ", K: "Ķ", L: "Ļ", M: "Ṁ", N: "Ñ", O: "Ö", P: "Þ", Q: "Ǫ", R: "Ŕ", S: "Š", T: "Ţ", U: "Ü", V: "Ṽ", W: "Ŵ", X: "Ẋ", Y: "Ý", Z: "Ž" };
const HOLE = /(\$\{(?:[^{}]|\{[^{}]*\})*\}|\{\w+\})/; // a placeholder or template stays as it is

/** One string, accented and padded by ~40% with a tail of letters, in brackets. */
export const pseudo = (s: string): string => {
  const text = s.split(HOLE).map((p, i) => (i % 2 ? p : [...p].map((c) => MAP[c] ?? c).join(""))).join("");
  const pad = "·".repeat(Math.ceil(s.replace(/\$\{[^}]*\}|\{\w+\}/g, "").length * 0.4));
  return `⟦${text}${pad}⟧`;
};

/** The pack JSON for installPack: every English shell string, pseudo-localized (plural forms each). */
export const pseudoPack = (rtl = false) => ({
  code: rtl ? "ar-XB" : "en-XA",
  name: rtl ? "Pseudo RTL" : "Pseudo",
  ...(rtl ? { rtl: true } : {}),
  strings: Object.fromEntries(Object.entries(en).map(([k, v]) => [k, typeof v === "string" ? pseudo(v) : Object.fromEntries(Object.entries(v).map(([f, x]) => [f, pseudo(x as string)]))])),
});
