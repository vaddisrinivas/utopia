// An emoji a person typed, or an older app began a label with, and the icon of the one set (MDI) that says the same. look.tsx draws the icon, so a button or chip never shows a platform emoji drawing.
// Data lives in emojiGlyphs.json (keys are the emoji without variation selectors; one name per idea).
import table from "./emojiGlyphs.json";
export const EMOJI_GLYPHS: Record<string, string> = table;
