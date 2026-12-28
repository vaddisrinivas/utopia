import { readdirSync, readFileSync } from "node:fs";
import { keptFiles } from "../scripts/lib/catalog";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// The style rules below are the classic look's (ADR 0061: a fresh install is Calm glass, whose own rules test/design-language.test.ts holds).
vi.hoisted(() => { const kept: Record<string, string> = { "utopia:look": "classic" }; Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v), removeItem: (k: string) => void delete kept[k] } }); });
import { ACCENTS, DENSITIES, FONTS, contrast, densityStep, palettes, pick, pickAccent, pickDensity, pickFont, readable, resolveAccent, theme, variants } from "@utopia/theme/theme";

// The shell (screens, Settings sections and its kit) takes every colour, text size and corner radius from theme.ts,
// so one scale holds and a palette swap (light mode) reaches everything. Apps render through the rest of packages/core: its colours are checked too.
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const SHELL = [...files("src/app"), ...files("src/shell").filter((f) => !f.endsWith(".gen.ts")), "packages/core/ui.tsx"]; // .gen.ts: generated page text (Help), not styles
const RENDERER = files("packages/core").filter((f) => !SHELL.includes(f) && f !== "packages/core/theme.ts");

const RULES: [what: string, re: RegExp][] = [
  ["raw colour", /(?<![\w&/])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgb|hsl)a?\(/i],
  ["raw fontSize", /\bfontSize:\s*\d/],
  ["raw radius", /Radius:\s*\d/],
  ["raw shadow (use theme.elevation)", /\bshadow(?:Color|Opacity|Radius|Offset):|\belevation:\s*\d/],
  ["raw animation time (use theme.motion)", /\bduration:\s*[1-9]/],
  ["emoji (shell icons are Material, through glyph)", /\p{Extended_Pictographic}/u],
];
/** Kept short on purpose: each entry is a file and the exact text allowed in it, with why. */
const ALLOWED: [file: string, text: string][] = [
  ["src/app/index.tsx", "fontSize: 44"], // the home clock: the one size outside the five
];
const scan = (list: string[], rules: typeof RULES) =>
  list.flatMap((f) =>
    readFileSync(f, "utf8").split("\n").flatMap((line, i) => {
      const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, "").replace(ALLOWED.find(([a]) => a === f)?.[1] ?? "\0", "");
      return rules.filter(([, re]) => re.test(code)).map(([what]) => `${f}:${i + 1}: ${what}: ${line.trim().slice(0, 120)}`);
    }),
  );

describe("shell style", () => {
  it("has five text sizes, three radii and a 4-point spacing step", () => {
    expect(Object.keys(theme.size)).toHaveLength(5);
    expect(Object.keys(theme.round).filter((k) => k !== "pill")).toHaveLength(3);
    expect(theme.space(3)).toBe(12);
  });

  it("takes colours, text sizes and radii from theme.ts", () => {
    expect(scan(SHELL, RULES)).toEqual([]);
  });

  it("renders apps in the palette's colours too", () => {
    expect(RENDERER).toContain("packages/core/kit.tsx");
    expect(scan(RENDERER, RULES.slice(0, 1))).toEqual([]);
  });

  it("gives the renderer the same type scale, radii, shadows and motion as the shell (marks of 6 or less, like heat-map cells, are geometry)", () => {
    const rules: typeof RULES = [RULES[1], ["raw radius", /Radius:\s*(?:[7-9]|\d\d)\b/], RULES[3], RULES[4]];
    expect(scan(RENDERER, rules)).toEqual([]);
  });

  it("has four elevation levels, three motion times and four palettes (each mode, with and without high contrast)", () => {
    expect([0, 1, 2, 3].map((l) => (theme.elevation(l as 0) as { elevation?: number }).elevation ?? 0)).toEqual([0, 1, 3, 8]);
    expect(theme.motion.fast).toBeLessThan(theme.motion.base);
    expect(theme.motion.base).toBeLessThan(theme.motion.slow);
    const v = variants();
    expect(v.map((x) => x.id)).toEqual(["light", "light-high-contrast", "dark", "dark-high-contrast"]);
    for (const { id, palette: p } of v) for (const bg of ["bg", "surface", "raised"] as const) expect(contrast(p.text, p[bg]), `${id}: text on ${bg}`).toBeGreaterThanOrEqual(id.includes("high") ? 7 : 4.5);
  });

  it("still catches a raw value", () => {
    const hit = (s: string) => RULES.some(([, re]) => re.test(s));
    expect(hit('{ color: "#fff" }')).toBe(true);
    expect(hit("{ backgroundColor: 'rgba(0,0,0,0.6)' }")).toBe(true);
    expect(hit("{ fontSize: 13 }")).toBe(true);
    expect(hit("{ borderRadius: 14, borderTopLeftRadius: 2 }")).toBe(true);
    expect(hit("{ color: c.text, fontSize: t.sm, borderRadius: r.md, width: size * 0.28 }")).toBe(false);
    expect(hit('placeholder="https://…/open#…"')).toBe(false);
    expect(hit('<HeadBtn label="🔒" />')).toBe(true);
    expect(hit("✓ Synced · Notes › pages → ok")).toBe(false); // text marks and arrows are not emoji
  });
});

describe("palettes", () => {
  const shape = (p: object) => Object.entries(p).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.length : typeof v}`);

  it("light and dark have the same tokens, in six-digit hex (apps add alpha to them)", () => {
    expect(shape(palettes.light)).toEqual(shape(palettes.dark));
    for (const p of Object.values(palettes)) for (const [k, v] of Object.entries(p)) if (k !== "scrim") for (const x of [v].flat()) expect(x, k).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("keeps text readable (4.5:1) and chart colours visible (3:1) in both", () => {
    for (const [mode, p] of Object.entries(palettes)) {
      for (const fg of ["text", "muted", "accent", "danger", "good", "warn"] as const) for (const bg of ["bg", "surface", "raised"] as const) expect(contrast(p[fg], p[bg]), `${mode}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accentText, p.accent), `${mode}: button text`).toBeGreaterThanOrEqual(4.5);
      for (const s of p.series) expect(contrast(s, p.surface), `${mode}: ${s}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  });

  it("follows the saved choice, else the device, else dark", () => {
    expect([pick("light", "dark"), pick("dark", "light"), pick("system", "light"), pick(null, "light"), pick(null, null), pick("odd", undefined)]).toEqual(["light", "dark", "light", "light", "dark", "dark"]);
    expect(theme.mode).toBe("dark"); // here nothing is saved and the device doesn't say
    expect(theme.color).toMatchObject(palettes.dark); // the classic look keeps the palette and adds the colours looks have (edge, accentSoft, solid and bar colours)
  });

  it("gives the web manifest the fallback palette's colour (it can't know the choice; the page's theme-color then follows it)", () => {
    const m = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect([m.theme_color, m.background_color]).toEqual([palettes.dark.bg, palettes.dark.bg]);
  });
});

describe("appearance choices (accent, mode, density, font)", () => {
  it("falls back to a safe default when nothing (or junk) is saved", () => {
    for (const bad of [null, undefined, "", "nope"]) {
      expect(pickAccent(bad)).toBe("default");
      expect(pickDensity(bad)).toBe("comfortable");
      expect(pickFont(bad)).toBe("system");
    }
    expect(pickAccent("wallpaper")).toBe("wallpaper");
    expect([pickAccent("blue"), pickDensity("compact"), pickFont("serif")]).toEqual(["blue", "compact", "serif"]);
  });

  it("keeps the palette's own accent for default, and for a wallpaper colour that's missing", () => {
    for (const mode of ["light", "dark"] as const) {
      const p = palettes[mode];
      expect(resolveAccent("default", mode)).toEqual({ accent: p.accent, accentText: p.accentText });
      expect(resolveAccent("wallpaper", mode, null)).toEqual({ accent: p.accent, accentText: p.accentText });
      expect(resolveAccent("wallpaper", mode, "not-a-hex")).toEqual({ accent: p.accent, accentText: p.accentText });
    }
  });

  it("every curated accent stays readable (4.5:1 on bg/surface/raised) with legible text on it, in both modes", () => {
    for (const mode of ["light", "dark"] as const) {
      const p = palettes[mode];
      for (const id of [...Object.keys(ACCENTS), "wallpaper"]) {
        const { accent, accentText } = resolveAccent(id, mode, "#808080");
        for (const bg of ["bg", "surface", "raised"] as const) expect(contrast(accent, p[bg]), `${mode} ${id} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(accentText, accent), `${mode} ${id} text`).toBeGreaterThanOrEqual(4.5);
        expect(accent).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it("density drives the spacing step: comfortable keeps space(3) === 12, compact tightens it", () => {
    expect(DENSITIES).toEqual(["comfortable", "compact"]);
    expect(densityStep("comfortable")).toBe(4);
    expect(densityStep("compact")).toBe(3);
    expect(densityStep("comfortable") * 3).toBe(12);
    expect(densityStep("compact") * 3).toBe(9);
    expect(theme.space(3)).toBe(12); // nothing saved here → comfortable
  });

  it("font ids map to a family (system inherits), and theme picks the system font by default", () => {
    expect(Object.keys(FONTS)).toContain("system");
    expect(FONTS.system).toBeUndefined();
    expect(theme.fontFamily).toBeUndefined();
  });
});

describe("readable app colours", () => {
  const hue = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), dl = mx - Math.min(r, g, b); return dl ? 60 * (mx === r ? ((g - b) / dl + 6) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4) : 0; };
  it("Habits' orange reaches 3:1 on light and keeps its hue", () => {
    const o = readable("#ff8a5b", palettes.light.surface);
    expect(contrast(o, palettes.light.surface)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(hue(o) - hue("#ff8a5b"))).toBeLessThan(4);
  });
  it("lightens on dark and darkens on light", () => {
    const d = readable("#1a2a6a", palettes.dark.surface);
    expect(contrast(d, palettes.dark.surface)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(hue(d) - hue("#1a2a6a"))).toBeLessThan(4);
    expect(readable("#ffeb3b", palettes.light.surface)).not.toBe("#ffeb3b");
  });
  it("leaves fine colours alone in both themes", () => {
    for (const [c, pal] of [["#e4572e", palettes.light], ["#e4572e", palettes.dark], ["#3d5fd6", palettes.light], ["#ff8a5b", palettes.dark]] as const) expect(readable(c, pal.surface)).toBe(c);
  });
  it("handles #rgb, alpha and invalid input", () => {
    expect(contrast(readable("#fb8", palettes.light.surface), palettes.light.surface)).toBeGreaterThanOrEqual(3);
    expect(readable("#ff8a5b80", palettes.light.surface).length).toBe(9);
    for (const bad of ["", "red", "#12", "rgb(1,2,3)", "#gggggg"]) expect(readable(bad, palettes.light.surface)).toBe(bad);
    expect(readable("#ff8a5b", "nope")).toBe("#ff8a5b");
  });
  it("brings every hue and lightness to 3:1 on both surfaces", () => {
    for (const pal of Object.values(palettes)) for (let n = 0; n < 4096; n += 7) { const h = n.toString(16).padStart(3, "0"), o = readable(`#${h}`, pal.surface); expect(contrast(o.length === 4 ? `#${[...h].map((x) => x + x).join("")}` : o, pal.surface)).toBeGreaterThanOrEqual(3); }
  });
  it("every app in apps/ reaches 3:1 on both surfaces", () => {
    for (const f of keptFiles("apps/")) {
      const c = JSON.parse(readFileSync(f, "utf8")).utopia?.color;
      if (typeof c !== "string") continue;
      for (const pal of Object.values(palettes)) { const o = readable(c, pal.surface); expect(contrast(o.length === 4 ? `#${[...o.slice(1)].map((x) => x + x).join("")}` : o.slice(0, 7), pal.surface), f).toBeGreaterThanOrEqual(3); }
    }
  });
});
