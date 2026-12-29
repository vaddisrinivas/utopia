import { Appearance } from "react-native";
import { isIOS, isWeb } from "@utopia/util/platform";
import tokenFile from "@utopia/spec/v2/theme.tokens.json";
import { colorIn, fromDtcg } from "./dtcg";
import { settleTrial } from "./trialStore";
import { isTV } from "@utopia/util/tv";

/** Design tokens. Branding lives here, not in A2UI messages (v1.0 removed `theme`). The shell uses only these (test/style.test.ts). The values are the W3C Design Tokens file packages/spec/v2/theme.tokens.json. */
export type Extras = { edge: string; accentSoft: string; solidSurface: string; solidRaised: string; barFill: string; barInk: string; barOn: string; hard: string };
export type Palette = { bg: string; surface: string; raised: string; border: string; text: string; muted: string; accent: string; accentText: string; danger: string; good: string; warn: string; white: string; black: string; scrim: string; series: string[] };
const tokens = fromDtcg(tokenFile)!; // colours light and dark, radii; sizes and spacing are read below
// dark: marks on a coloured fill (white), behind video (black), the scrim behind a sheet, six-digit hex series for charts and avatars. light: text and accents at 4.5:1 or more on bg, surface and raised (owner item O4).
const dark = tokens.dark as Palette, light = tokens.light as Palette;
type Tok<T> = { $value: T };
const file = tokenFile as unknown as Record<string, Record<string, Record<string, Tok<unknown>> & Tok<{ value: number }>>>;
/** A dimension token of the file in px, by group and key: `dim("size", "lg")`. */
const dim = (group: string, key: string) => (file[group][key] as unknown as Tok<{ value: number }>).$value.value;
/** A number token (a factor, a ratio, milliseconds), by group path: `num("type", "factor", "tv")`. */
const num = (...path: string[]) => path.reduce<unknown>((g, k) => (g as Record<string, unknown>)[k], tokenFile) as unknown as Tok<number>;
/** A dimension token by group path, in px. */
const dimAt = (...path: string[]) => (path.reduce<unknown>((g, k) => (g as Record<string, unknown>)[k], tokenFile) as Tok<{ value: number }>).$value.value;
const tk = (...path: string[]) => num(...path).$value;
/** The colours of a token group as CSS strings. */
const colors = (g: Record<string, Tok<unknown>>) => Object.fromEntries(Object.entries(g).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, colorIn(v.$value)]));
export const palettes = { dark, light };
export type Mode = keyof typeof palettes;

/** The tokens of a DTCG group as plain data: colours as CSS strings, dimensions as numbers, the rest as written. */
const plain = (g: unknown): unknown => {
  if (!g || typeof g !== "object") return g;
  const o = g as Record<string, unknown>;
  if ("$value" in o) return o.$type === "color" ? colorIn(o.$value) : o.$type === "dimension" ? (o.$value as { value: number }).value : o.$value;
  return Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, plain(v)]));
};
/** One shadow layer of an elevation level (offsets, blur and spread in px; `inset` 1 for an inner edge). */
type Layer = { x: number; y: number; blur: number; spread: number; color: string; inset: number };
type Surf = { fill: string; border: string; shadow: 0 | 1 | 2 | 3; blur: number; saturate: number };
/** A complete look (ADR 0061): `look.<id>` of the tokens file, read as plain data. */
export type LookTokens = {
  name: string;
  color: Record<"light" | "dark", Partial<Palette & Extras>>;
  ambient?: Record<"light" | "dark", { base: string; layers: Record<string, { x: number; y: number; rx: number; ry: number; stop: number; color: string }> }>;
  round: { sm: number; md: number; lg: number; widget: number };
  size?: Record<"xs" | "sm" | "md" | "lg" | "xl" | "h3" | "h2" | "h1" | "title", number>;
  type: { family: string; numFamily: string; labelFamily: string; weight: Record<"body" | "strong" | "head" | "num" | "label" | "title", number>; tracking: Record<"head" | "num" | "label", number>; label: { upper: number; size: string } };
  elevation?: Record<"light" | "dark", Record<string, Record<string, Layer>>>;
  surface: Record<"card" | "raised" | "glass", Surf>;
  icon: { radius: number; gradient: number; lift: number; gloss: number; ring: number; hard: number; layer: number; glow: number };
  motion: { fast: number; base: number; slow: number; easing: string; wiggle: number };
  nav: { inset: number; radius: "sm" | "md" | "lg"; tab: { inset: number; height: number; radius: string; fill: string } };
  accent: { widget: "surface" | "mix" | "tint"; mix: number };
};
export const LOOKS = ["classic", "glass", "bento", "spatial", "paper"] as const;
export type LookId = (typeof LOOKS)[number];
/** The look a fresh install has: the one closest to the approved first mockups (Calm glass). "classic" stays one tap away in Settings. */
export const DEFAULT_LOOK: LookId = "glass";
/** The saved look if known, else the default. */
export const pickLook = (saved: string | null | undefined): LookId => ((LOOKS as readonly string[]).includes(saved ?? "") ? (saved as LookId) : DEFAULT_LOOK);
/** Every look's tokens, by id (the Look picker draws its thumbnails from them). */
export const lookSets = Object.fromEntries(LOOKS.map((id) => [id, plain((tokenFile as unknown as { look: Record<string, unknown> }).look[id]) as LookTokens])) as Record<LookId, LookTokens>;
/** The colours only looks have, and the palette colour each is where the look says nothing (classic), or where a theme pack has its own. */
const FROM = { edge: "border", accentSoft: "raised", solidSurface: "surface", solidRaised: "raised", barFill: "bg", barInk: "muted", barOn: "accent", hard: "border" } as const satisfies Record<keyof Extras, keyof Palette>;
/** A look's palette for a mode: the base palette with the look's colours over it, a pack's (`over`) over those, and the colours only looks have. */
export const lookPalette = (id: LookId, mode: Mode, over?: Partial<Palette>): Palette & Extras => {
  const own = lookSets[id].color[mode], p = { ...palettes[mode], ...own, ...over };
  return { ...p, ...Object.fromEntries(Object.entries(FROM).map(([k, from]) => [k, (!over?.[from] && own[k as keyof Extras]) || p[from]])) } as Palette & Extras;
};

/** WCAG contrast of two #rrggbb colours, 1 to 21: test/style.test.ts holds the palettes to it, scripts/score.mts the app icons. */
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
/** The installed theme pack to use ("" or an unknown id: none). Packs live as JSON under THEME_PACKS_KEY. */
export const THEME_PACK_KEY = "utopia:themePack";
export const THEME_PACKS_KEY = "utopia:themePacks";
/** An id from LOOKS: the look of the shell and every app (ADR 0061). */
export const LOOK_KEY = "utopia:look";
/** An id from FONTS: the base text family. */
export const FONT_KEY = "utopia:font";
/** A #rrggbb a later feature (U4 wallpaper) may sample; "wallpaper" accent uses it, else falls back to the default. */
export const WALLPAPER_ACCENT_KEY = "utopia:wallpaperAccent";
// Accessibility (U5): three more small keys, read once below like the appearance ones (a change reloads the app).
/** A key from TEXT_SCALES: multiplies every text size (not spacing). */
export const TEXT_SCALE_KEY = "utopia:textScale";
/** "on" raises the contrast of text, muted text and borders; anything else leaves the palette as it is. */
export const HIGH_CONTRAST_KEY = "utopia:highContrast";
/** "default" (or nothing), "48" or "56": the least size, in points, of a button, checkbox, chip or step control, whatever the text scale. */
export const TARGET_SIZE_KEY = "utopia:targetSize";
/** "on" draws for a monochrome e-ink panel: black on white, no tints, no motion. */
export const EINK_KEY = "utopia:eink";
/** "on"/"off" force reduced motion; "system" (default) follows the OS (read live by renderer/motion.ts). */
export const REDUCE_MOTION_KEY = "utopia:reduceMotion";

/** The saved choice, else the system's, else dark. */
export const pick = (saved: string | null | undefined, system: string | null | undefined): Mode => (saved === "light" || saved === "dark" ? saved : system === "light" ? "light" : "dark");

/** Curated accents: one hue anchor each; `null` keeps the palette's own. Each is nudged to the mode's palette at resolveAccent, so one hex serves both. */
export const ACCENTS: Record<string, string | null> = { default: null, blue: "#3d6fff", violet: "#8a5cf6", teal: "#0ea5a0", green: "#1f9e63", amber: "#d99200", rose: "#f0426a", slate: "#6b7a99" };
/** A small, honest set: platform-safe generic families, so none need bundling. `system` is the default (undefined = inherit). */
export const FONTS: Record<string, string | undefined> = { system: undefined, serif: isIOS() ? "Georgia" : "serif", mono: isIOS() ? "Menlo" : "monospace" };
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
export const densityStep = (d: Density): number => tk("space", "density", d);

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

/** The saved minimum target size: 44 (the default, WCAG 2.5.8 asks for 24), 48 or 56. */
const TARGET_SIZES = [44, 48, 56] as const;
export const pickTarget = (saved: string | null | undefined): number => TARGET_SIZES.find((n) => String(n) === saved) ?? 44;
/** E-ink: one ink on one paper (the `color.eink` tokens): no surface tints, a firm border, every accent black; status stays readable because it carries text or an icon, never colour alone. */
export const einkColors = colors(file.color.eink as never) as Pick<Palette, "bg" | "surface" | "raised" | "border" | "text" | "muted" | "accent" | "accentText" | "danger" | "good" | "warn" | "scrim">;

/** High contrast: pure text, and muted text and borders pushed to a firm ratio (hue kept). Layered over the palette only when on. */
export const boostContrast = (p: Palette, mode: Mode): { text: string; muted: string; border: string } => ({
  text: colors((file.color.highContrast as never)[mode]).text,
  muted: readable(p.muted, p.bg, tk("contrast", "highMuted")),
  border: readable(p.border, p.surface, tk("contrast", "highBorder")),
});

const lookPal = (mode: Mode) => lookPalette(lookId, mode, pack?.[mode]);
/** The accent fill and the text/marks on it for a mode: "default" and an absent wallpaper colour keep the palette's own pair; a curated hue is nudged to clear 4.5:1 on the palette's surfaces and gets black or white text, whichever contrasts more. */
export const resolveAccent = (id: string, mode: Mode, wallpaper?: string | null): { accent: string; accentText: string } =>
  accentOf(id === "wallpaper" ? (okHex(wallpaper) ? wallpaper : null) : ACCENTS[id] ?? null, mode);
/** What stands when no accent is chosen: the pack's own pair when it reads, else its accent alone (accentOf finds words for it), else the look's pair. */
const given = (mode: Mode): { accent: string; accentText: string } | string => {
  const own = pack?.[mode], l = lookPalette(lookId, mode);
  if (own?.accent && own.accentText && contrast(own.accentText, own.accent) >= 4.5) return { accent: own.accent, accentText: own.accentText };
  return own?.accent ?? pack?.accent ?? { accent: l.accent, accentText: l.accentText };
};
/** The same for a colour itself (a pack's accent), or for null the pair of the pack, else of the look. */
export const accentOf = (base: string | null, mode: Mode): { accent: string; accentText: string } => {
  const p = lookPal(mode), from = base || given(mode);
  if (typeof from !== "string") return from;
  let accent = (pack?.[mode] ? [p.bg, p.solidSurface, p.solidRaised] : [p.solidRaised]).reduce((h, under) => readable(h, under, 4.5), from); // raised is the hardest of a look's surfaces; a pack's can be any of the three
  if (mode === "light") accent = readable(accent, "#ffffff", 4.5); // on a light page a mid-tone fill gets white text, so darken it until white reads (black on a mid blue or teal looks washed out)
  return { accent, accentText: mode === "light" && contrast("#ffffff", accent) >= 4.5 || contrast("#ffffff", accent) >= contrast("#000000", accent) ? "#ffffff" : "#000000" };
};

/** The parts of a look a pack may bring (ADR 0212): page gradients (over the pack's own `bg`), shadows (level 1 a card, 2 a raised sheet), the icon tile and the type. Never blur or see-through surfaces. */
export type PackLook = {
  ambient?: Partial<Record<Mode, { layers: { x: number; y: number; rx: number; ry: number; stop: number; color: string }[] }>>;
  elevation?: Partial<Record<Mode, Partial<Record<"1" | "2", Layer[]>>>>;
  icon?: Partial<LookTokens["icon"]>;
  type?: { weight?: Partial<LookTokens["type"]["weight"]>; tracking?: Partial<LookTokens["type"]["tracking"]>; label?: { upper: number } };
};
/** What each number of a pack's look may be, least and most. */
const GLOW = { x: [-50, 150], y: [-50, 150], rx: [1, 200], ry: [1, 200], stop: [1, 100] }, SHADE = { x: [-12, 12], y: [-12, 40], blur: [0, 80], spread: [-40, 6], inset: [0, 1] }, WEIGHT = [100, 900], TRACK = [-0.06, 0.2];
const PARTS: Record<string, unknown> = {
  ambient: { light: { layers: [GLOW] }, dark: { layers: [GLOW] } }, elevation: { light: { 1: [SHADE], 2: [SHADE] }, dark: { 1: [SHADE], 2: [SHADE] } },
  icon: { radius: [0, 0.5], gradient: [0, 360], lift: [0, 0.4], gloss: [0, 0.5], ring: [-1, 1], hard: [0, 6], layer: [0, 1], glow: [0, 1] },
  type: { weight: { body: WEIGHT, strong: WEIGHT, head: WEIGHT, num: WEIGHT, label: WEIGHT, title: WEIGHT }, tracking: { head: TRACK, num: TRACK, label: TRACK }, label: { upper: [0, 1] } },
};
/** What of `v` does not fit `fits` (a range, a list of layers, or named parts), in words. */
const misfits = (v: unknown, fits: unknown, at: string): string[] => {
  if (Array.isArray(fits) && typeof fits[0] === "number") return typeof v === "number" && v >= fits[0] && v <= fits[1] ? [] : [`${at} must be a number from ${fits[0]} to ${fits[1]}`];
  if (Array.isArray(fits)) return !Array.isArray(v) || v.length > 6 ? [`${at} must be a list of at most 6`] : v.flatMap((l: Record<string, unknown> | null, i) => [...Object.entries(fits[0] as object).flatMap(([k, r]) => misfits(l?.[k], r, `${at}.${i}.${k}`)), ...(/^#[0-9a-f]{6}$/i.test(String(l?.color)) ? [] : [`${at}.${i}.color must be #rrggbb`])]);
  if (!v || typeof v !== "object" || Array.isArray(v)) return [`${at} must be an object`];
  return Object.entries(v).flatMap(([k, x]) => (k in (fits as object) ? misfits(x, (fits as Record<string, unknown>)[k], `${at}.${k}`) : [`${at}.${k}: not a part (${Object.keys(fits as object).join(", ")})`]));
};
/** The same for a whole look block: empty when it can be drawn. Checked at start too, so it stays here; what a pack's words need is in packs.ts. */
export const lookMisfits = (look: unknown) => misfits(look, PARTS, "look");
/** A look with a pack's parts over it; shadows lift the cards, which lie flat in most looks. */
const dressed = (l: LookTokens, o?: PackLook): LookTokens => (!o ? l : { ...l, icon: { ...l.icon, ...o.icon }, elevation: { ...l.elevation, ...o.elevation } as LookTokens["elevation"], surface: o.elevation ? { ...l.surface, card: { ...l.surface.card, shadow: 1 } } : l.surface,
  type: { ...l.type, weight: { ...l.type.weight, ...o.type?.weight }, tracking: { ...l.type.tracking, ...o.type?.tracking }, label: { ...l.type.label, ...o.type?.label } } });

/**
 * An installable theme pack, plain JSON: `{ "id": "ocean", "name": "Ocean", "dark": { "bg": "#001018", ... }, "light": { ... }, "accent": "#0ea5a0", "round": { "sm": 4, "md": 8, "lg": 14 }, "density": "compact", "font": { "family": "Georgia" } }`.
 * Palette keys are the ones of `dark`/`light` (colours as #rrggbb; `scrim` any colour; `series` eight #rrggbb). `font.file` is an https URL (or a file the app carries) of a .ttf/.otf, loaded under `font.family`. The built-in accents, fonts and densities
 * (ACCENTS, FONTS, DENSITIES) are the same kind of data: a pack can only choose among, or add to, what they already describe.
 */
export type ThemePack = { name: string; dark?: Partial<Palette>; light?: Partial<Palette>; accent?: string; round?: Partial<{ sm: number; md: number; lg: number }>; density?: Density; font?: { family: string; file?: string }; depth?: boolean; space?: Partial<{ cell: number; form: number }>; motion?: Record<string, unknown>; look?: PackLook };
const readJson = <T,>(key: string): T | undefined => { try { return JSON.parse(globalThis.localStorage?.getItem(key) ?? "") as T; } catch { return undefined; } };
/** The installed packs by id. */
export const themePacks = (): Record<string, ThemePack> => readJson<Record<string, ThemePack>>(THEME_PACKS_KEY) ?? {};
/** Remove an installed pack (and stop using it if it was chosen). */
export const removeThemePack = (id: string) => {
  const { [id]: _, ...rest } = themePacks(), ls = globalThis.localStorage;
  ls.setItem(THEME_PACKS_KEY, JSON.stringify(rest));
  if (ls.getItem(THEME_PACK_KEY) === id) ls.removeItem(THEME_PACK_KEY);
};

const read = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

try { if (globalThis.localStorage) settleTrial(globalThis.localStorage); } catch { /* no storage: nothing to settle */ } // a look tried and not kept goes back before anything reads it
// A web page without matchMedia (tests, a server render) can't know the device: react-native-web would say light.
const mode = pick(read(THEME_KEY), isWeb() && !globalThis.matchMedia ? null : Appearance.getColorScheme());
/** The chosen theme pack, if installed: it is the base, and an explicit accent, density or font choice in Settings goes over it. */
const pack: ThemePack | undefined = themePacks()[read(THEME_PACK_KEY) ?? ""];
const density = read(DENSITY_KEY) ? pickDensity(read(DENSITY_KEY)) : pack?.density ?? "comfortable";
/** The base text family (undefined = the system font); the kit spreads it onto its Text. */
const fontFamily = read(FONT_KEY) && pickFont(read(FONT_KEY)) !== "system" ? FONTS[pickFont(read(FONT_KEY))] : ({ serif: FONTS.serif, monospace: FONTS.mono } as Record<string, string | undefined>)[pack?.font?.family ?? ""] ?? pack?.font?.family ?? (isWeb() && lookSets[pickLook(read(LOOK_KEY))].type.family !== "system" ? lookSets[pickLook(read(LOOK_KEY))].type.family : FONTS.system);
if (pack?.font?.file) void import("expo-font").then((f) => f.loadAsync({ [pack.font!.family]: pack.font!.file! })).catch(() => undefined); // a font file: drawn in the system font until it arrives
/** The saved text scale and whether high contrast is on (both read once, like the appearance keys). */
let textScale = pickScale(read(TEXT_SCALE_KEY));
const highContrast = pickFlag(read(HIGH_CONTRAST_KEY));
/** One object for the life of the app, the chosen palette with the look's colours and the chosen accent laid over it, then a high-contrast boost if on: `const c = theme.color` stays current. */
const accentId = pickAccent(read(ACCENT_KEY));
const lookId: LookId = pickLook(read(LOOK_KEY));
/** Whether translucency, blur and the ambient layer are off and the solid colours used: high contrast, e-ink, or the OS asking for reduced transparency (the web knows it now; a phone's Surface asks `useSolid`). */
const eink = pickFlag(read(EINK_KEY));
const solid = highContrast || eink || (isWeb() && typeof matchMedia === "function" && matchMedia("(prefers-reduced-transparency: reduce)").matches);
/** The pack's look, when it is drawn and sound: 2.8.10 installed a pack without checking this part, and it is still here after an update. */
const worn = solid || lookMisfits(pack?.look).length ? undefined : pack?.look;
const L = dressed(lookSets[lookId], worn);
const color = Object.assign({}, lookPal(mode), resolveAccent(accentId, mode, read(WALLPAPER_ACCENT_KEY))) as Palette & Extras;
if (pack?.[mode]?.bg) color.barOn = color.accent;
if (solid) Object.assign(color, { surface: color.solidSurface, raised: color.solidRaised, edge: color.border, barFill: color.solidSurface, hard: color.border });
if (highContrast) Object.assign(color, boostContrast(color, mode));
if (eink) Object.assign(color, einkColors, { edge: einkColors.border, accentSoft: einkColors.raised, solidSurface: einkColors.surface, solidRaised: einkColors.raised, barFill: einkColors.bg, barInk: einkColors.text, barOn: einkColors.text, hard: einkColors.border });
/** The least touch target in points (a Settings choice; e-ink panels lag, so they get the larger one too). */
const minTarget = Math.max(pickTarget(read(TARGET_SIZE_KEY)), eink || ((globalThis as { innerWidth?: number }).innerWidth || 999) <= 360 ? dim("target", "watch") : 0, isTV() ? dim("target", "tv") : 0); // a TV is read from the sofa and aimed with arrows

/** Five text sizes: icon labels, notes, controls and lists, reading and fields, headings. The home clock is the one exception. Each is scaled by the text-scale choice. */
export const px = (n: number) => Math.round(n * scaleFactor(textScale) * tk("type", "factor", isTV() ? "tv" : "phone")); // the 10-foot scale on a TV (docs/decisions/0034-tv.md)
const sz = (k: keyof NonNullable<LookTokens["size"]>) => L.size?.[k] ?? dim("size", k); // a look may set its own scale; classic keeps the file's
const sizes = () => ({ xs: px(sz("xs")), sm: px(sz("sm")), md: px(sz("md")), lg: px(sz("lg")), xl: px(sz("xl")) }), size = sizes();
const fonts = () => ({ body: size.lg, caption: size.sm, /** the app's own page title */ title: px(sz("title")), /** a big figure */ h1: px(sz("h1")), /** a section heading, and the title of a chart */ h2: px(sz("h2")), h3: px(sz("h3")) });
const step = densityStep(density);
const round = { ...(tokens.round as { sm: number; md: number; lg: number; pill: number }), sm: L.round.sm, md: L.round.md, lg: L.round.lg, ...pack?.round };

/** Motion: the look's durations times the file's `scale` and the Settings Speed knob (utopia:motionSpeed), the Style knob's (utopia:motionStyle) curve and spring; a pack may override any token. Zero when reduced motion is asked for (renderer/motion.ts reads it live; these are the nominal values). */
const mt = plain(tokenFile.motion) as { scale: number; stagger: number; distance: number; ease: Record<string, string>; style: Record<string, { ease: string; spring: object }>; speed: Record<string, number> };
const mstyle = mt.style[read("utopia:motionStyle") ?? ""] ?? mt.style.gentle, mscale = mt.scale * (mt.speed[read("utopia:motionSpeed") ?? ""] ?? 1), ms = (n: number) => Math.round(n * mscale);
const motion = { ...L.motion, fast: ms(L.motion.fast), base: ms(L.motion.base), slow: ms(L.motion.slow), scale: mscale, stagger: ms(mt.stagger), distance: mt.distance, curve: mt.ease[mstyle.ease], ease: mt.ease, spring: mstyle.spring, ...pack?.motion } as typeof L.motion & { scale: number; stagger: number; distance: number; curve: string; ease: Record<string, string>; spring: { damping: number; stiffness: number; mass: number } };
/** One shadow layer as CSS (`inset 0 1px 0 0 rgba(...)`) and as React Native's boxShadow object. */
const css = (l: Layer) => `${l.inset ? "inset " : ""}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px ${l.color}`;
const rn = (l: Layer) => ({ offsetX: l.x, offsetY: l.y, blurRadius: l.blur, spreadDistance: l.spread, color: l.color, ...(l.inset ? { inset: true } : {}) });
/** Elevation: four levels (0 flat, 1 card, 2 raised, 3 sheet). A look's shadow layers (several, some inset, as `boxShadow`) when it has them, else the file's: shadow on iOS and web, `elevation` on Android; shadows are always the palette's black. */
const elevation = (level: 0 | 1 | 2 | 3) => {
  const own = L.elevation?.[mode]?.[String(Math.min(level, 2))];
  if (level === 0) return {};
  if (own) { const ls = Object.values(own); return ls.length ? { boxShadow: isWeb() ? ls.map(css).join(",") : ls.map(rn) } : {}; }
  return { shadowColor: color.black, shadowOpacity: tk("elevation", "opacity", String(level)), shadowRadius: dimAt("elevation", "radius", String(level)), shadowOffset: { width: 0, height: dimAt("elevation", "offset", String(level)) }, elevation: tk("elevation", "android", String(level)) };
};
/** The ambient background as a style (a base colour and radial gradients over it): none when the look has none, transparency is off, or a theme pack has a page of its own. Web: `backgroundImage`; phones: `experimental_backgroundImage` (React Native 0.88). */
const ambient = (() => {
  const own = worn?.ambient?.[mode], a = own ? { base: color.bg, layers: own.layers ?? [] } : pack?.[mode]?.bg ? undefined : L.ambient?.[mode], layers = a ? Object.values(a.layers) : [];
  if (!a || !layers.length || solid) return null;
  const image = layers.map((g) => `radial-gradient(${g.rx}% ${g.ry}% at ${g.x}% ${g.y}%, ${g.color}, ${own ? `${g.color}00` : "transparent"} ${g.stop}%)`).join(", ");
  return { backgroundColor: a.base, ...(isWeb() ? { backgroundImage: image } : { experimental_backgroundImage: image }) } as const;
})();
/** A font weight as the platform takes it: any value on the web, a hundred on a phone. */
const weight = (n: number) => (isWeb() ? String(n) : String(Math.floor((n + 49) / 100) * 100)) as "400";
/** The look's type: weights, tracking (em), numerals, the label style (a short line over a figure, uppercase in some looks), and its families where the platform has them (the web stacks; a phone keeps its system font, labels included). */
const web = isWeb(), stack = (f: string) => (web && f !== "system" ? f : undefined);
const look = {
  id: lookId,
  name: L.name,
  solid,
  /** The page behind everything: a style for the root view and each screen, or null for the plain `color.bg`. */
  ambient,
  /** What a screen paints under itself. The web draws the page once, at the root, and its screens are clear; a phone moves whole screens over each other, so each has a ground of its own. */
  ground: !ambient ? { backgroundColor: color.bg } : isWeb() ? { backgroundColor: "transparent" } : ambient,
  /** Corner of a widget or card, and of the sidebar and tab bar. */
  widget: pack?.round?.lg ?? L.round.widget,
  surface: L.surface,
  icon: L.icon,
  nav: L.nav,
  accent: L.accent,
  wiggle: L.motion.wiggle,
  type: {
    family: pack?.font ? fontFamily : stack(L.type.family),
    num: pack?.font ? fontFamily : stack(L.type.numFamily),
    label: pack?.font ? fontFamily : stack(L.type.labelFamily),
    weight: { body: weight(L.type.weight.body), strong: weight(L.type.weight.strong), head: weight(L.type.weight.head), num: weight(L.type.weight.num), label: weight(L.type.weight.label), title: weight(L.type.weight.title) },
    /** Letter spacing in points for a size: `track("head", 28)`. */
    track: (k: "head" | "num" | "label", fontSize: number) => Math.round(L.type.tracking[k] * fontSize * 100) / 100,
    upper: L.type.label.upper === 1,
    labelSize: L.type.label.size,
  },
  /** Which colour the pair surface variant `v` fills and edges with, its shadow level, and its blur (0 when transparency is off). */
  variant: (v: "card" | "raised" | "glass") => { const x = L.surface[v]; return { fill: color[x.fill as keyof typeof color] as string, border: color[x.border as keyof typeof color] as string, shadow: x.shadow, blur: solid ? 0 : x.blur, saturate: x.saturate }; },
};
/** The four palettes the Design page shows: each mode with and without high contrast (the same boost the Accessibility setting layers on). */
export const variants = () => (["light", "dark"] as const).flatMap((m) => [{ id: m as string, palette: palettes[m] }, { id: `${m}-high-contrast`, palette: { ...palettes[m], ...boostContrast(palettes[m], m) } }]);

/** Several shadow layers as one `boxShadow` value: a CSS string on the web, objects on a phone. */
export const boxShadow = (layers: { x: number; y: number; blur: number; spread: number; color: string; inset?: boolean }[]) => (isWeb() ? layers.map((l) => css({ ...l, inset: l.inset ? 1 : 0 })).join(",") : layers.map((l) => rn({ ...l, inset: l.inset ? 1 : 0 })));
export const rgbaOf = (c: string): [number, number, number, number] => {
  const h = /^#([0-9a-f]{6})$/i.exec(c);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).concat(1) as [number, number, number, number];
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(c);
  return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : [0, 0, 0, 1];
};
const fromHsl = (h: number, s: number, l: number): [number, number, number] => { const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0) * 255, f(8) * 255, f(4) * 255]; };
const css4 = ([r, g, b, a]: number[]) => `${"rgba"}(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * 1000) / 1000})`;
/** What an app's colour does to a widget or card under this look (`accent.widget`): nothing, a share of the colour mixed into the surface, or its pale tone as the fill. Text stays `color.text`, which clears AA on all of them. */
export const toneFill = (hex: string): string => {
  const [r, g, b] = rgbaOf(readable(hex, color.solidSurface, 1)), [h] = toHsl([r / 255, g / 255, b / 255]), how = L.accent.widget, base = rgbaOf(color.surface);
  if (how === "surface") return color.surface;
  if (how === "tint") return css4([...fromHsl(h, mode === "dark" ? 0.32 : 0.9, mode === "dark" ? 0.14 : 0.9), 1]);
  const t = fromHsl(h, 0.85, 0.6), m = L.accent.mix;
  return css4([base[0] * (1 - m) + t[0] * m, base[1] * (1 - m) + t[1] * m, base[2] * (1 - m) + t[2] * m, base[3]]);
};
/** A hex colour lightened toward white by `by` (0 to 1): the first stop of an icon tile's gradient. */
export const lighten = (hex: string, by: number): string => { const [r, g, b] = rgbaOf(hex); return `#${[r, g, b].map((v) => Math.round(v + (255 - v) * by).toString(16).padStart(2, "0")).join("")}`; };

/** Paper, the look pages take (Notes, the block editor) whatever look is on: warm paper, a book face, the chosen accent over it. High contrast and e-ink keep their own colours. */
const paper = (highContrast || eink || lookId === "paper" ? color : { ...lookPalette("paper", mode), ...(accentId === "default" ? {} : resolveAccent(accentId, mode, read(WALLPAPER_ACCENT_KEY))) }) as Palette & Extras;
const paperFont = eink || highContrast || !isWeb() ? fontFamily : lookSets.paper.type.family;
export const theme = {
  mode,
  paper,
  paperFont,
  look,
  density,
  textScale,
  highContrast,
  eink,
  minTarget,
  fontFamily,
  color,
  size,
  /** Three corner radii; `pill` rounds the ends fully (buttons, badges, toasts). */
  round,
  /** Spacing in steps the density sets: comfortable space(3) is 12, compact is 9. */
  space: (n: number) => n * step,
  /** A Page: the widest it grows (points) and its side padding in steps; `input` the widest a text, date or slider field grows on a screen 1024 or wider. */
  page: { max: dim("space", "page"), wide: dim("space", "pageWide"), input: dim("space", "input"), cell: pack?.space?.cell ?? dim("space", "cell"), form: pack?.space?.form ?? dim("space", "form"), gutter: (tokenFile.space.gutter as { $value: number }).$value },
  // The app renderer's own (basicCatalog, kit): scaled with the shell, so apps follow the text-size choice too.
  radius: round.md,
  motion,
  elevation,
  /** Icon sizes (`glyph(name, theme.icon.md)`): beside small text, in a button or row, in a bar, on a hero. */
  icon: { sm: dim("icon", "sm"), md: dim("icon", "md"), lg: dim("icon", "lg"), xl: dim("icon", "xl") },
  /** A focused control (a TV remote, a keyboard): ring width and offset in points, and how much it grows. */
  focus: { ring: dim("focus", "ring"), offset: dim("focus", "offset"), scale: (tokenFile as unknown as { focus: { scale: { $value: number } } }).focus.scale.$value },
  /** The window widths where the layout changes, the side rail's width, and the bottom tab bar's height. */
  breakpoint: { medium: dim("breakpoint", "medium"), expanded: dim("breakpoint", "expanded") },
  nav: { rail: dim("nav", "rail"), tab: dim("nav", "tab"), title: dim("nav", "title") },
  /** Whether Cards tip toward the pointer or the phone's tilt unless one says otherwise: only when the theme pack opts in. */
  depth: pack?.depth === true,
  font: fonts(),
} as const;
/** A text size chosen while Utopia runs: the same `theme.size` and `theme.font` objects take the new numbers; the caller draws the screens again (no reload). A style made once outside a component must read them when drawn. */
export const setTextScale = (saved: string | null): void => {
  textScale = pickScale(saved);
  Object.assign(theme.size, sizes());
  Object.assign(theme.font, fonts());
  (theme as { textScale: TextScale }).textScale = textScale;
};

/** An app's colour as drawn on the current surface (icon tiles, widget bars): 3:1 or better, whichever palette is on. */
/** `hex` with an alpha channel of `a` (0 to 1). */
export const alpha = (hex: string, a: number) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
export const appColor = (hex: string) => readable(hex, color.solidSurface);

/** An app's own accent from its `color`, nudged to 4.5:1 on the palette's surfaces with black or white text on it; nothing when the person chose an accent, a theme pack brings one, e-ink is on, or the colour isn't #rrggbb (those keep the palette's own). */
export const tinted = (hex?: string): { accent: string; accentText: string } | null =>
  okHex(hex) && accentId === "default" && !pack?.accent && !pack?.[mode]?.accent && !eink ? accentOf(hex, mode) : null;

/** An app's own page colours, #rrggbb, for light and for dark. */
export type AppColours = Partial<Record<"light" | "dark", { bg: string; text: string; muted?: string; accent?: string }>>;
/** An app's own page colours for the mode the person is in (`utopia.look`, ADR 0155), or null for the palette's own: when the app has none for this mode, its words would be hard to read on its page or on a card (4.5:1),
 * or the person's own look (high contrast, e-ink, a theme pack) wins. Muted words and the accent are nudged until they read. */
export const appPalette = (look?: AppColours): { bg: string; text: string; muted: string; accent: string } | null => {
  const own = look?.[mode], under = [own?.bg ?? "", color.solidSurface, color.solidRaised];
  if (!own || !okHex(own.bg) || !okHex(own.text) || highContrast || eink || pack || under.some((b) => contrast(own.text, b) < 4.5)) return null;
  const on = (hex: string) => under.reduce((h, b) => readable(h, b, 4.5), hex);
  return { bg: own.bg, text: own.text, muted: on(okHex(own.muted) ? own.muted : color.muted), accent: on(tinted(own.accent)?.accent ?? color.accent) };
};
