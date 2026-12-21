import MDI from "@expo/vector-icons/MaterialCommunityIcons";
import { canonical } from "./glyphNames";
import { looksLikeGlyph } from "@utopia/blocks/mark";
import { theme } from "@utopia/theme/theme";

export { looksLikeGlyph };

/**
 * The one icon set (ADR 0053): Material Design Icons (Pictogrammers, Apache-2.0), drawn from the font @expo/vector-icons already ships,
 * so there is no second set, no per-icon bundle and no network. A name is MDI's own ("calendar-month-outline"); outline is the house weight.
 * Emoji are only ever a person's own words, never the shell's or an app's marks.
 */
const known = MDI.glyphMap as Record<string, number>;
/** The MDI name for any name given: a bare MDI name, an `mdi:` one, or an older name; undefined when the set has no such icon. */
const glyphName = (name: string): string | undefined => {
  const n = canonical(name);
  return n in known ? n : undefined;
};
/** An icon of the set; an unknown name draws a neutral shape instead of nothing. Hidden from readers: the control it sits in is named by its words. */
export const glyph = (name: string, size: number = theme.icon.lg, color: string = theme.color.text) => <MDI name={(glyphName(name) ?? "shape-outline") as never} size={size} color={color} aria-hidden />;
