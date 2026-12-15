/** An app's `icon` is a name of the icon set (ADR 0053), or an emoji a person chose. Text-only places (a native widget, a home-screen icon drawn on a canvas) can show only the emoji: this is "" for a name. */
export const looksLikeGlyph = (s: string | undefined): s is string => !!s && /^[a-z][a-z0-9:-]*$/i.test(s);
export const textMark = (icon: string | undefined): string => (looksLikeGlyph(icon) ? "" : icon ?? "");
