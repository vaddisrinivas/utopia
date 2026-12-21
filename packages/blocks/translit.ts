import { lazyLib, Loading } from "@utopia/util/lazyLib";

const sanscript = lazyLib(() => import("@indic-transliteration/sanscript")); // 0.2 MB of tables: loaded after Home or on first use (ADR 0063)

/** The scripts of the Indian languages Utopia has. */
const SCRIPT: Record<string, string> = { hi: "devanagari", mr: "devanagari", te: "telugu", kn: "kannada", ta: "tamil" };

/**
 * Roman letters to a script, as you would type them on a keyboard with no Indian layout: "namaste" → नमस्ते, "telugu" → తెలుగు.
 * ITRANS typing (aa ii uu for long vowels, capital T D N for the retroflex ones, M for the dot above). The Dravidian scripts use
 * the scheme with short e and o, so "amma" and "telugu" come out as people say them. Text it cannot read passes through unchanged.
 */
export const transliterate = (text: string, to: string): string => {
  if (!SCRIPT[to]) return text;
  try { const m = sanscript.use(); return (m.default ?? m).t(text, to === "hi" || to === "mr" ? "itrans" : "itrans_dravidian", SCRIPT[to]); } catch (e) { if (e instanceof Loading) return text; throw e; } // before the tables have loaded: the text as typed, once
};
