// Checking and installing a theme pack. Loaded when someone adds or first chooses one, never at start: drawing the pack in use is theme.ts.
import { isObj } from "@utopia/util/obj";
import { UserError } from "@utopia/util/say";
import { fromDtcg } from "./dtcg";
import { contrast, DENSITIES, lookMisfits, palettes, rgbaOf, themePacks, THEME_PACKS_KEY, type Mode, type PackLook, type Palette, type ThemePack } from "./theme";

const isHex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
/** What is wrong with a mode's words on its page gradients. The mode brings its own surfaces and words, or the look under it would decide what is read on what. */
const glowProblems = (mode: Mode, c: Partial<Palette>, glows: { color: string }[]): string[] => {
  if (!glows.length) return [];
  const bare = (["bg", "surface", "raised", "text"] as const).filter((k) => !isHex(c[k]));
  if (bare.length) return [`${mode}: a page with gradients needs its own ${bare.join(", ")}`];
  const page = [c.bg!, ...glows.map((l) => l.color)].map(rgbaOf), text = c.text!;
  const ends = [Math.min, Math.max].map((f) => `#${[0, 1, 2].map((i) => f(...page.map((q) => q[i])).toString(16).padStart(2, "0")).join("")}`), on = ends.map((e) => contrast(text, e)); // where gradients mix, no channel leaves these bounds
  const between = Math.max(...on) < contrast(ends[0], ends[1]); // lighter than one end and darker than the other: some mix is as light as the words
  return between || Math.min(...on) < 4.5 ? [`${mode}: text is hard to read on the page's gradient (needs 4.5:1 wherever its colours mix)`] : [];
};
/** What is wrong with a pack's look, and with its words on the page's gradients and on its own accent. */
const dressProblems = (p: Record<string, unknown>): string[] => {
  const odd = p.look === undefined ? [] : lookMisfits(p.look), look = odd.length ? undefined : (p.look as PackLook | undefined);
  return [...odd, ...(["dark", "light"] as const).flatMap((mode) => {
    const c = (p[mode] ?? {}) as Partial<Palette>, glows = look?.ambient?.[mode]?.layers ?? [];
    return [
      ...glowProblems(mode, c, glows),
      ...(isHex(c.accent) && isHex(c.accentText) && contrast(c.accentText!, c.accent!) < 4.5 ? [`${mode}.accentText: hard to read on the accent (needs 4.5:1)`] : []),
    ];
  })];
};
/** Named numbers, each from `least` to `most`. */
const sizes = (keys: string[], least: number, most: number) => (v: unknown) => isObj(v) && Object.entries(v).every(([k, n]) => keys.includes(k) && typeof n === "number" && n >= least && n <= most);
/** The parts a pack may leave out: what each may be, and the words when it is not. */
const PLAIN: [key: string, fits: (v: unknown) => boolean, words: string][] = [
  ["accent", isHex, "accent must be #rrggbb"],
  ["density", (v) => (DENSITIES as readonly string[]).includes(String(v)), `density must be ${DENSITIES.join(" or ")}`],
  ["round", sizes(["sm", "md", "lg"], 0, 40), "round: sm, md, lg are numbers from 0 to 40"],
  ["space", sizes(["cell", "form"], 48, 1200), "space: cell, form are numbers from 48 to 1200"],
  ["depth", (v) => typeof v === "boolean", "depth must be true or false (Cards tilt a little under the pointer or the phone's tilt)"],
  ["font", (v) => isObj(v) && typeof v.family === "string" && !!v.family, "font needs a family name"],
];
const FONT_FILE = /^(https:\/\/|\.?\/)[^\s]+\.(ttf|otf)(\?.*)?$/i;
/** What is wrong with one colour of a mode. */
const colourProblem = (at: string, k: string, v: unknown): string[] => {
  if (!(k in palettes.dark)) return [`${at}: not a palette colour (${Object.keys(palettes.dark).join(", ")})`];
  if (k === "series") return Array.isArray(v) && v.length === 8 && v.every(isHex) ? [] : [`${at}: eight #rrggbb colours`];
  return (k === "scrim" ? typeof v === "string" : isHex(v)) ? [] : [`${at}: #rrggbb`];
};
const modeProblems = (mode: Mode, c: unknown): string[] => {
  if (c === undefined) return [];
  if (!isObj(c)) return [`${mode} must be an object of colours`];
  const m = { ...palettes[mode], ...c } as Palette, faint = [m.bg, m.surface, m.raised].find((bg) => contrast(m.text, bg) < 4.5);
  return [
    ...Object.entries(c).flatMap(([k, v]) => colourProblem(`${mode}.${k}`, k, v)),
    ...(faint ? [`${mode}: text is hard to read on ${faint} (needs 4.5:1)`] : []),
    ...("accent" in c && contrast(m.accent, m.raised) < 3 ? [`${mode}.accent: too faint on raised (needs 3:1)`] : []),
  ];
};
/** What is wrong with a pack, in words (empty: fine). Text must stay readable: 4.5:1 on bg, surface and raised; accent 3:1 on raised. */
export const themePackProblems = (p: unknown): string[] => {
  if (!isObj(p)) return ["a theme pack is a JSON object"];
  const file = isObj(p.font) ? p.font.file : undefined;
  return [
    ...(/^[a-z0-9][a-z0-9-]*$/.test(String(p.id ?? "")) ? [] : ['id must be lowercase letters, digits and "-"']),
    ...(typeof p.name === "string" && p.name.trim() ? [] : ["name is required"]),
    ...PLAIN.filter(([k, fits]) => p[k] !== undefined && !fits(p[k])).map(([, , words]) => words),
    ...(file === undefined || FONT_FILE.test(String(file)) ? [] : ["font.file must be an https URL or app file ending .ttf or .otf"]),
    ...dressProblems(p),
    ...(["dark", "light"] as const).flatMap((mode) => modeProblems(mode, p[mode])),
  ];
};
/** Install a pack from its JSON text; returns its id, or throws what is wrong. The caller selects it and reloads. */
export const installThemePack = (json: string): string => {
  let p: (ThemePack & { id?: string }) | undefined;
  try { p = JSON.parse(json); } catch (e) { throw Object.assign(new UserError("That isn't JSON"), { cause: e }); }
  p = (fromDtcg(p) ?? p) as typeof p; // a design-token (DTCG) file is taken too
  const bad = themePackProblems(p);
  if (bad.length) throw new Error(bad.slice(0, 8).join("\n"));
  const { id, ...rest } = p as ThemePack & { id: string }, ls = globalThis.localStorage;
  ls.setItem(THEME_PACKS_KEY, JSON.stringify({ ...themePacks(), [id]: rest }));
  return id;
};
