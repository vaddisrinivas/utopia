import { Appearance, Platform } from "react-native";

/** Design tokens. Branding lives here, not in A2UI messages (v1.0 removed `theme`). The shell uses only these (test/style.test.ts). */
const dark = {
  bg: "#0b0f17",
  surface: "#141a26",
  raised: "#1b2332",
  border: "#2a3445",
  text: "#e8edf5",
  muted: "#8b97ab",
  accent: "#7c9cff",
  accentText: "#0b0f17",
  danger: "#ff6b81",
  good: "#5fd4a0",
  warn: "#f7c948",
  /** Marks on a coloured fill (badges, switch knobs) and the paper behind QR codes: white in every palette. */
  white: "#ffffff",
  /** Behind video: black in every palette. */
  black: "#000000",
  /** Dims the screen behind a sheet, a QR code or a camera caption. */
  scrim: "rgba(0,0,0,0.8)",
  /** Chart lines, avatars, carousel cards: one per series, in order. Six-digit hex (apps add alpha to them). */
  series: ["#7c9cff", "#ff9f6b", "#5fd4a0", "#f7c948", "#c08bff", "#ff6b81", "#4fc3f7", "#a3e635"],
};
/** A proposal (owner item O4): text and accents at 4.5:1 or more on bg, surface and raised (scripts/contrast.mts checks app icons). */
const light: typeof dark = {
  bg: "#f4f6fa",
  surface: "#ffffff",
  raised: "#e9edf4",
  border: "#d4dae4",
  text: "#141a26",
  muted: "#5c6678",
  accent: "#3d5fd6",
  accentText: "#ffffff",
  danger: "#c4243f",
  good: "#127a55",
  warn: "#925f00",
  white: "#ffffff",
  black: "#000000",
  scrim: "rgba(0,0,0,0.6)",
  series: ["#3d5fd6", "#c4501a", "#127a55", "#925f00", "#8a4fd8", "#c4243f", "#0a76a8", "#4a820a"],
};
export const palettes = { dark, light };
export type Mode = keyof typeof palettes;

/** WCAG contrast of two #rrggbb colours, 1 to 21: test/style.test.ts holds the palettes to it, scripts/contrast.mts the app icons. */
export const contrast = (a: string, b: string) => {
  const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Moves a colour's lightness (hue and saturation kept) until it reaches `min`:1 against `against`, toward whichever side gains contrast; fine colours and non-hex input come back as given. */
export const readable = (hex: string, against: string, min = 3) => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m || !/^#[0-9a-f]{6}$/i.test(against)) return hex;
  const d = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1], rgb = [0, 2, 4].map((i) => parseInt(d.slice(i, i + 2), 16) / 255);
  const out = (l: number) => `#${hsl(rgb, l).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
  if (contrast(`#${d}`, against) >= min) return hex;
  const [, , l0] = toHsl(rgb), up = contrast("#000000", against) < contrast("#ffffff", against);
  let [lo, hi] = up ? [l0, 1] : [0, l0]; // search lightness between the colour and the far end
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, ok = contrast(out(mid), against) >= min; if (ok === up) hi = mid; else lo = mid; }
  return out(up ? hi : lo) + (m[2] ?? "");
};
const toHsl = ([r, g, b]: number[]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dl = mx - mn;
  if (!dl) return [0, 0, l];
  const sat = dl / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / dl + 6) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
  return [h * 60, sat, l];
};
const hsl = (rgb: number[], l: number) => {
  const [h, sat] = toHsl(rgb), k = (n: number) => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
};

// Settings › Appearance saves four small keys, each read once below as the first screen loads (changing any reloads the app).
// On the web they're in real localStorage; phones get expo-sqlite's, installed first in _layout. All four degrade to a safe default.
/** "light"/"dark" pin a palette; "system" or nothing follows the device. */
export const THEME_KEY = "utopia:theme";
/** An id from ACCENTS, or "wallpaper" to use a sampled colour (WALLPAPER_ACCENT_KEY), else the palette's own accent. */
export const ACCENT_KEY = "utopia:accent";
/** "comfortable" (default) or "compact": the spacing step, so every gap/pad/row tightens at once. */
export const DENSITY_KEY = "utopia:density";
/** An id from FONTS: the base text family. */
export const FONT_KEY = "utopia:font";
/** A #rrggbb a later feature (U4 wallpaper) may sample; "wallpaper" accent uses it, else falls back to the default. */
export const WALLPAPER_ACCENT_KEY = "utopia:wallpaperAccent";
// Accessibility (U5): three more small keys, read once below like the appearance ones (a change reloads the app).
/** A key from TEXT_SCALES: multiplies every text size (not spacing). */
export const TEXT_SCALE_KEY = "utopia:textScale";
/** "on" raises the contrast of text, muted text and borders; anything else leaves the palette as it is. */
export const HIGH_CONTRAST_KEY = "utopia:highContrast";
/** "on"/"off" force reduced motion; "system" (default) follows the OS (read live by renderer/motion.ts). */
export const REDUCE_MOTION_KEY = "utopia:reduceMotion";

/** The saved choice, else the system's, else dark. */
export const pick = (saved: string | null | undefined, system: string | null | undefined): Mode => (saved === "light" || saved === "dark" ? saved : system === "light" ? "light" : "dark");

/** Curated accents: one hue anchor each; `null` keeps the palette's own. Each is nudged to the mode's palette at resolveAccent, so one hex serves both. */
export const ACCENTS: Record<string, string | null> = { default: null, blue: "#3d6fff", violet: "#8a5cf6", teal: "#0ea5a0", green: "#1f9e63", amber: "#d99200", rose: "#f0426a", slate: "#6b7a99" };
/** A small, honest set: platform-safe generic families, so none need bundling. `system` is the default (undefined = inherit). */
export const FONTS: Record<string, string | undefined> = { system: undefined, serif: Platform.OS === "ios" ? "Georgia" : "serif", mono: Platform.OS === "ios" ? "Menlo" : "monospace" };
/** The two densities; `comfortable` is the current spacing. */
export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];

const okHex = (h: string | null | undefined): h is string => /^#[0-9a-f]{6}$/i.test(h ?? "");
/** The saved accent id if known, else "default". */
export const pickAccent = (saved: string | null | undefined): string => (saved && (saved === "wallpaper" || saved in ACCENTS) ? saved : "default");
/** The saved density if known, else "comfortable". */
export const pickDensity = (saved: string | null | undefined): Density => (saved === "compact" ? "compact" : "comfortable");
/** The saved font id if known, else "system". */
export const pickFont = (saved: string | null | undefined): string => (saved && saved in FONTS ? saved : "system");
/** The spacing step a density drives: comfortable keeps 4 (space(3) === 12), compact tightens to 3. */
export const densityStep = (d: Density): number => (d === "compact" ? 3 : 4);

/** Named text sizes, each a multiplier on the five base sizes; "default" is 1. Spacing is untouched. */
export const TEXT_SCALES = ["small", "default", "large", "larger", "largest"] as const;
export type TextScale = (typeof TEXT_SCALES)[number];
const SCALE: Record<TextScale, number> = { small: 0.85, default: 1, large: 1.15, larger: 1.3, largest: 1.5 };
/** The saved text scale if known, else "default". */
export const pickScale = (saved: string | null | undefined): TextScale => ((TEXT_SCALES as readonly string[]).includes(saved ?? "") ? (saved as TextScale) : "default");
/** The multiplier a text scale drives (default 1). */
export const scaleFactor = (s: TextScale): number => SCALE[s];

/** The three reduce-motion choices; "system" (default) follows the OS. */
export const REDUCE_MOTION = ["system", "on", "off"] as const;
export type ReduceMotion = (typeof REDUCE_MOTION)[number];
/** The saved reduce-motion choice if known, else "system". */
export const pickReduceMotion = (saved: string | null | undefined): ReduceMotion => ((REDUCE_MOTION as readonly string[]).includes(saved ?? "") ? (saved as ReduceMotion) : "system");
/** A saved on/off flag: true only for "on". */
export const pickFlag = (saved: string | null | undefined): boolean => saved === "on";

/** High contrast: pure text, and muted text and borders pushed to a firm ratio (hue kept). Layered over the palette only when on. */
export const boostContrast = (p: typeof dark, mode: Mode): { text: string; muted: string; border: string } => ({
  text: mode === "dark" ? "#ffffff" : "#000000",
  muted: readable(p.muted, p.bg, 7),
  border: readable(p.border, p.surface, 3),
});

/** The accent fill and the text/marks on it for a mode: "default" and an absent wallpaper colour keep the palette's own pair; a curated hue is nudged to clear 4.5:1 on the palette's surfaces and gets black or white text, whichever contrasts more. */
export const resolveAccent = (id: string, mode: Mode, wallpaper?: string | null): { accent: string; accentText: string } => {
  const base = id === "wallpaper" ? (okHex(wallpaper) ? wallpaper : null) : ACCENTS[id] ?? null;
  if (!base) return { accent: palettes[mode].accent, accentText: palettes[mode].accentText };
  const accent = readable(base, palettes[mode].raised, 4.5); // raised is the hardest of bg/surface/raised in either mode
  return { accent, accentText: contrast("#ffffff", accent) >= contrast("#000000", accent) ? "#ffffff" : "#000000" };
};

const read = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

// A web page without matchMedia (tests, a server render) can't know the device: react-native-web would say light.
const mode = pick(read(THEME_KEY), Platform.OS === "web" && !globalThis.matchMedia ? null : Appearance.getColorScheme());
const density = pickDensity(read(DENSITY_KEY));
/** The base text family (undefined = the system font); the kit spreads it onto its Text. */
export const fontFamily = FONTS[pickFont(read(FONT_KEY))];
/** The saved text scale and whether high contrast is on (both read once, like the appearance keys). */
const textScale = pickScale(read(TEXT_SCALE_KEY));
const highContrast = pickFlag(read(HIGH_CONTRAST_KEY));
/** One object for the life of the app, the chosen palette with the chosen accent laid over it, then a high-contrast boost if on: `const c = theme.color` stays current. */
const color = Object.assign({}, palettes[mode], resolveAccent(pickAccent(read(ACCENT_KEY)), mode, read(WALLPAPER_ACCENT_KEY)));
if (highContrast) Object.assign(color, boostContrast(color, mode));

/** Five text sizes: icon labels, notes, controls and lists, reading and fields, headings. The home clock is the one exception. Each is scaled by the text-scale choice. */
const px = (n: number) => Math.round(n * scaleFactor(textScale));
const size = { xs: px(11), sm: px(13), md: px(14), lg: px(16), xl: px(22) };
const step = densityStep(density);

export const theme = {
  mode,
  density,
  textScale,
  highContrast,
  fontFamily,
  color,
  size,
  /** Three corner radii; `pill` rounds the ends fully (buttons, badges, toasts). */
  round: { sm: 8, md: 12, lg: 20, pill: 999 },
  /** Spacing in steps the density sets: comfortable space(3) is 12, compact is 9. */
  space: (n: number) => n * step,
  // The app renderer's own (basicCatalog, kit): scaled with the shell, so apps follow the text-size choice too.
  radius: 12,
  font: { body: size.lg, caption: size.sm, h1: px(28), h2: size.xl, h3: px(18) },
} as const;

/** An app's colour as drawn on the current surface (icon tiles, widget bars): 3:1 or better, whichever palette is on. */
export const appColor = (hex: string) => readable(hex, color.surface);
