// The shared look of every app: one accent per app, emoji set apart from their words, money with its symbol, and the grid tiles share.
// Apps never carry any of this; the renderer applies it, so a new app gets it too.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { glyph } from "./kit";
import { theme, tinted } from "./theme";
import { useWindowClass, type WindowClass } from "./layout";

const c = theme.color;

/** The open app's name and its own accent (from its `color`; the palette's when the person chose an accent, a theme pack sets one, or e-ink is on). */
export type Look = { name: string; accent: string; accentText: string };
const AppLook = createContext<Look | null>(null);
export const AppLookProvider = ({ name, color, children }: { name: string; color?: string; children: ReactNode }) => {
  const own = tinted(color);
  return <AppLook.Provider value={{ name, accent: own?.accent ?? c.accent, accentText: own?.accentText ?? c.accentText }}>{children}</AppLook.Provider>;
};
/** The accent fill and the text on it for whatever app is drawing. */
export const useAccent = () => {
  const look = useContext(AppLook);
  return { accent: look?.accent ?? c.accent, accentText: look?.accentText ?? c.accentText };
};
/** The open app's name, to tell its own title from a heading. */
export const useAppName = () => useContext(AppLook)?.name ?? "";

/** A leading emoji (with its modifiers and joiners) and what follows it. */
const LEAD = /^(\p{Extended_Pictographic}(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic}️?)*)\s*([^]*)$/u;
/** One plain space: names stay the same to screen readers and tests. */
const GAP = "\x20";
/** Emoji the shell's icon set has a drawing for: in a button or chip they become that icon (one weight, one size, the text's colour). */
const ICONS: Record<string, string> = {
  "☕": "local-cafe", "🍜": "restaurant", "🍽": "restaurant", "🍴": "restaurant", "🍔": "lunch-dining", "🍕": "local-pizza", "🛒": "shopping-cart", "🛍": "shopping-bag", "🚇": "train", "🚆": "train", "🚌": "directions-bus", "🚗": "directions-car", "⛽": "local-gas-station", "🚲": "directions-bike", "✈": "flight",
  "🧾": "receipt-long", "📊": "bar-chart", "📈": "trending-up", "📌": "push-pin", "📍": "place", "📅": "event", "📆": "calendar-month", "🗓": "calendar-month", "📝": "edit-note", "📓": "menu-book", "📖": "menu-book", "📚": "menu-book", "📁": "folder", "📂": "folder", "📄": "description", "📋": "checklist", "📦": "inventory-2", "🗒": "description",
  "✅": "check-circle", "☑": "check-circle", "⭐": "star", "🌟": "stars", "❤": "favorite", "💰": "payments", "💵": "payments", "💳": "credit-card", "🏦": "account-balance", "🎯": "flag", "🏷": "sell", "🔔": "notifications", "⏰": "schedule", "⏱": "timer", "🔒": "lock", "⚙": "settings", "🔍": "search",
  "👥": "group", "👤": "person", "🐾": "pets", "💊": "medication", "🏥": "local-hospital", "💧": "water-drop", "🌱": "eco", "🌳": "park", "🏠": "home", "💡": "lightbulb", "🎓": "school", "🔬": "science", "💼": "work", "🔧": "build", "🧹": "cleaning-services", "🎵": "music-note", "🎤": "mic", "📷": "camera-alt", "🎬": "movie", "🎨": "palette", "🌐": "language", "🏆": "emoji-events", "✨": "auto-awesome", "🚀": "rocket-launch", "🗺": "map", "🏋": "fitness-center", "🏃": "directions-run", "😴": "bedtime",
};
const bare = (e: string) => e.replace(/[️⃣]/g, "");
/** Text with its leading emoji set apart by a fixed gap ("☕Coffee" and "☕ Coffee" read the same). */
export const spaced = (text: string): string => {
  const m = LEAD.exec(text);
  return m && m[2] ? `${m[1]}${GAP}${m[2]}` : text;
};

/** A short label that starts with an emoji the icon set knows: the icon beside the words, in `color`. Anything else is the text, emoji gap set. */
export const Lead = ({ text, style, icons, lines }: { text: string; style: StyleProp<TextStyle>; icons?: boolean; lines?: number }) => {
  const m = icons && text.length <= 32 ? LEAD.exec(text) : null, name = m && m[2] ? ICONS[bare(m[1])] : undefined;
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
