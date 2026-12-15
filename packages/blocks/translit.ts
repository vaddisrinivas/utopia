import Sanscript from "@indic-transliteration/sanscript";

/** The scripts of the Indian languages Utopia has. */
const SCRIPT: Record<string, string> = { hi: "devanagari", mr: "devanagari", te: "telugu", kn: "kannada", ta: "tamil" };

/**
 * Roman letters to a script, as you would type them on a keyboard with no Indian layout: "namaste" → नमस्ते, "telugu" → తెలుగు.
 * ITRANS typing (aa ii uu for long vowels, capital T D N for the retroflex ones, M for the dot above). The Dravidian scripts use
 * the scheme with short e and o, so "amma" and "telugu" come out as people say them. Text it cannot read passes through unchanged.
 */
export const transliterate = (text: string, to: string): string =>
  SCRIPT[to] ? Sanscript.t(text, to === "hi" || to === "mr" ? "itrans" : "itrans_dravidian", SCRIPT[to]) : text;
