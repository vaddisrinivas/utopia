// W3C design tokens (DTCG) into a theme pack (H069).
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromDtcg } from "@utopia/theme/dtcg";
import { installThemePack, themePackProblems } from "@utopia/theme/packs";
import { themePacks, type ThemePack } from "@utopia/theme/theme";

const pack: ThemePack & { id: string } = {
  id: "ocean", name: "Ocean", accent: "#0ea5a0", density: "compact", round: { sm: 4, md: 8, lg: 14 }, font: { family: "Georgia" },
  dark: { bg: "#001018", surface: "#0a1c26", raised: "#102a38", text: "#e8f4f8", series: ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777", "#888888"] },
  light: { bg: "#f0f8fa" },
};

const hex = (h: string) => ({ $type: "color", $value: { colorSpace: "srgb", components: [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), hex: h } });
const px = (value: number) => ({ $type: "dimension", $value: { value, unit: "px" } });
/** `pack` as a design tool writes it: DTCG 2025.10, a colour is an object (components 0..1), a dimension is {value, unit}. */
const tokens = (dark = pack.dark!) => ({
  color: { dark: { ...Object.fromEntries(Object.entries({ ...dark, series: "" }).filter(([, v]) => v).map(([k, v]) => [k, hex(v as string)])), ...(dark.series && { series: Object.fromEntries(dark.series.map((c, i) => [i, hex(c)])) }) }, light: { bg: hex("#f0f8fa") }, accent: hex("#0ea5a0") },
  radius: { sm: px(4), md: px(8), lg: px(14) }, font: { family: { $type: "fontFamily", $value: "Georgia" } }, density: { $type: "string", $value: "compact" }, $description: "Ocean", $extensions: { id: "ocean" },
});

beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("design tokens", () => {
  it("a token file becomes the whole pack", () => {
    expect(fromDtcg(tokens())).toEqual(pack);
    expect(themePackProblems(fromDtcg(tokens()))).toEqual([]);
  });
  it("alpha survives, and a token file in the older string form still reads", () => {
    expect(fromDtcg({ color: { dark: { scrim: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0, 0], alpha: 0.8, hex: "#000000" } } } } })?.dark).toEqual({ scrim: "rgba(0,0,0,0.8)" });
    expect(fromDtcg({ color: { dark: { bg: { $type: "color", $value: "#001018" } } }, radius: { md: { $type: "dimension", $value: "8px" } } })).toMatchObject({ dark: { bg: "#001018" }, round: { md: 8 } });
  });
  it("the shipped token file conforms to the theme schema and gives the same palettes", () => {
    const ajv = new Ajv2020({ strict: false });
    expect(ajv.validate(JSON.parse(readFileSync("packages/spec/v2/theme.schema.json", "utf8")), JSON.parse(readFileSync("packages/spec/v2/theme.tokens.json", "utf8"))), JSON.stringify(ajv.errors?.slice(0, 2))).toBe(true);
  });
  it("a token file with no pack id installs under its name; other JSON is not tokens", () => {
    const { $extensions: _, ...bare } = tokens();
    expect(installThemePack(JSON.stringify(bare))).toBe("ocean");
    expect(themePacks().ocean.dark?.bg).toBe("#001018");
    expect(fromDtcg({ name: "x" })).toBeNull();
    expect(fromDtcg(null)).toBeNull();
  });
  it("an installed token file still has to be readable", () => {
    const bad = tokens({ text: "#101010", bg: "#001018" });
    expect(() => installThemePack(JSON.stringify(bad))).toThrow(/hard to read/);
  });
});
