// The shared look of every app: one accent per app, emoji set apart from their words, money with its symbol, and the grid tiles share.
// Apps never carry any of this; the renderer applies it, so a new app gets it too.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { EMOJI_GLYPHS } from "@utopia/ui/emojiGlyphs";
import { glyph } from "@utopia/ui/glyph";
import { appPalette, theme, tinted, type AppColours } from "@utopia/theme/theme";
import { useWindowClass, type WindowClass } from "./layout";

const c = theme.color;

/** Set by a widget around what it draws: the box it fills, so a Stat there is a large figure on the widget's own card instead of a card of its own (ADR 0061). */
export const InWidget = createContext<{ w: number; h: number; /** a tap on a number opens the app that owns the widget */ open?: () => void } | null>(null);
/** The open app's name and its own accent (from its `color`; the palette's when the person chose an accent, a theme pack sets one, or e-ink is on). */
export type Look = { name: string; accent: string; accentText: string };
const AppLook = createContext<Look | null>(null);
export const AppLookProvider = ({ name, color, look, children }: { name: string; color?: string; look?: AppColours; children: ReactNode }) => {
  const pal = appPalette(look), own = tinted((pal && look?.[theme.mode]?.accent) || color), body = <AppLook.Provider value={{ name, accent: own?.accent ?? c.accent, accentText: own?.accentText ?? c.accentText }}>{children}</AppLook.Provider>;
  return pal ? <Ink.Provider value={pal}>{body}</Ink.Provider> : body; // the page itself is painted by whoever holds it: the app's screen (shell/useApp), a draft's frame (AppPreview)
};
/** The accent fill and the text on it for whatever app is drawing. */
export const useAccent = () => {
  const look = useContext(AppLook);
  return { accent: look?.accent ?? c.accent, accentText: look?.accentText ?? c.accentText };
};
/** The colours of marks and words on a bar that has its own fill (a look's tab bar): the tones `text`, `muted` and `accent` mean these inside it; `bg` is the app's own page, for what must hide what is under it. */
export const Ink = createContext<{ text: string; muted: string; accent: string; bg?: string } | null>(null);
/** The open app's name, to tell its own title from a heading. */
export const useAppName = () => useContext(AppLook)?.name ?? "";

/** A leading emoji (with its modifiers and joiners) and what follows it. */
const LEAD = /^(\p{Extended_Pictographic}(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic}️?)*)\s*([^]*)$/u;
/** One plain space: names stay the same to screen readers and tests. */
const GAP = "\x20";
/** An emoji as the table keys it: no variation selector, no keycap mark. */
const bare = (e: string) => e.replace(/[️⃣]/g, "");
/** Whether a short text starts with an emoji the one icon set has a drawing for (see Lead). */
export const hasIcon = (text: string): boolean => { const m = text.length <= 32 ? LEAD.exec(text) : null; return !!m && !!m[2] && !!EMOJI_GLYPHS[bare(m[1])]; };
/** Text with its leading emoji set apart by a fixed gap ("☕Coffee" and "☕ Coffee" read the same). */
export const spaced = (text: string): string => {
  const m = LEAD.exec(text);
  return m && m[2] ? `${m[1]}${GAP}${m[2]}` : text;
};

/** A short label that starts with an emoji the icon set knows: the icon beside the words, in `color`. Anything else is the text, emoji gap set. */
export const Lead = ({ text, style, icons, lines }: { text: string; style: StyleProp<TextStyle>; icons?: boolean; lines?: number }) => {
  const m = icons && hasIcon(text) ? LEAD.exec(text) : null, name = m && EMOJI_GLYPHS[bare(m[1])];
  if (!name || !m) return <Text numberOfLines={lines} style={style}>{spaced(text)}</Text>;
  const flat = (Array.isArray(style) ? Object.assign({}, ...style.flat(9).filter(Boolean)) : style ?? {}) as TextStyle;
  const size = typeof flat.fontSize === "number" ? flat.fontSize : theme.font.body;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: Math.round(size * 0.5), flexShrink: 1 }}>
      {glyph(name, Math.round(size * 1.25), typeof flat.color === "string" ? flat.color : c.text)}
      <Text numberOfLines={lines} style={[style, { flexShrink: 1 }]}>{m[2]}</Text>
    </View>
  );
};

/** What a heading says, without its emoji, markdown marks or case: to tell the app's own title from other headings. */
export const plain = (text: string) => text.replace(/^[\s#*_]+/, "").replace(/^\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*\s*/u, "").replace(/[*_\s]+$/, "").trim().toLowerCase();

/** How many tiles a line of `n` holds on this window: up to 4 on a desktop, 3 on a tablet, 2 on a phone (3 when there are three short figures); full lines where the count allows, never one tile alone on the last line. `long` is the longest figure shown. */
export const gridCols = (n: number, cls: WindowClass, long = 0): number => {
  const max = cls === "expanded" ? (long > 12 ? 3 : 4) : cls === "medium" ? (long > 9 ? 2 : 3) : n === 3 && long <= 6 ? 3 : 2;
  const top = Math.min(n, max), span = Array.from({ length: Math.max(top - 1, 0) }, (_, i) => top - i); // top … 2
  return span.find((k) => n % k === 0) ?? span.find((k) => n % k !== 1) ?? top;
};
/** Stat tiles tell their grid how long their figure is, so the grid picks its columns from what it holds. */
const TileSizes = createContext<((len: number) => void) | null>(null);
export const useTileSize = (len: number) => {
  const report = useContext(TileSizes);
  useEffect(() => report?.(len), [report, len]);
};
/** Stat tiles in a grid: equal height, none cut off; a short last line keeps the column width, not stretched. */
export const TileGrid = ({ kids, style, a11y }: { kids: ReactNode[]; style?: StyleProp<ViewStyle>; a11y?: object }) => {
  const cls = useWindowClass(), [long, setLong] = useState(0), report = useCallback((n: number) => setLong((v) => Math.max(v, n)), []), cols = gridCols(kids.length, cls, long);
  return (
    <TileSizes.Provider value={report}>
      <View style={[style, { flexDirection: "row", flexWrap: "wrap", gap: theme.space(2), alignItems: "stretch" }]} {...a11y}>
        {kids.map((k, i) => <View key={i} style={{ flexBasis: `${100 / cols - 2}%`, flexGrow: i >= kids.length - (kids.length % cols) ? 0 : 1, minWidth: 0 }}>{k}</View>)}
      </View>
    </TileSizes.Provider>
  );
};

/**
 * Copy that reads naturally, for the shared text path (ring and stat subtitles are lines of facts joined by " · "): a zero streak says nothing, so it goes;
 * "212 of 150 min" (past the goal) reads "212 min · goal 150". Every other segment is left as the app wrote it.
 */
export const tidy = (text: string, goal: string): string => {
  if (!text.includes(" · ") && !/^\d[\d,.]* of \d/.test(text) && !/^0[\s-]?days?\b/i.test(text)) return text;
  const out = text.split(" · ").flatMap((seg) => {
    if (/^(best )?0[\s-]?(days?[\s-]?)?(streak)?$/i.test(seg.trim()) && /streak|best/i.test(seg)) return [];
    const m = /^(\d[\d,.]*) of (\d[\d,.]*) (\p{L}{1,8})$/u.exec(seg.trim()), num = (v: string) => Number(v.replace(/,/g, ""));
    return m && num(m[1]) > num(m[2]) && !/^(done|left|today)$/i.test(m[3]) ? [`${m[1]} ${m[3]}`, `${goal.toLowerCase()} ${m[2]}`] : [seg];
  });
  return out.join(" · ");
};
