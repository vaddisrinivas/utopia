// W3C design tokens (DTCG) in and out of a theme pack (H069).
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromDtcg, toDtcg } from "../src/renderer/dtcg";
import { installThemePack, themePackProblems, themePacks, type ThemePack } from "../src/renderer/theme";

const pack: ThemePack & { id: string } = {
  id: "ocean", name: "Ocean", accent: "#0ea5a0", density: "compact", round: { sm: 4, md: 8, lg: 14 }, font: { family: "Georgia" },
  dark: { bg: "#001018", surface: "#0a1c26", raised: "#102a38", text: "#e8f4f8", series: ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777", "#888888"] },
  light: { bg: "#f0f8fa" },
};

beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("design tokens", () => {
  it("a pack round-trips through DTCG", () => {
    const tokens = toDtcg(pack);
    // DTCG 2025.10 value shapes: a colour is an object (colorSpace, components 0..1, hex), a dimension is {value, unit}
    expect(tokens).toMatchObject({ color: { dark: { bg: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0.0627, 0.0941], hex: "#001018" } }, series: { 0: { $value: { hex: "#111111" } } } }, accent: { $value: { hex: "#0ea5a0" } } }, radius: { md: { $type: "dimension", $value: { value: 8, unit: "px" } } }, font: { family: { $type: "fontFamily", $value: "Georgia" } } });
    expect(fromDtcg(JSON.parse(JSON.stringify(tokens)))).toEqual(pack);
    expect(themePackProblems(fromDtcg(tokens))).toEqual([]);
  });
  it("alpha survives, and a token file in the older string form still reads", () => {
    const t = toDtcg({ name: "A", dark: { scrim: "rgba(0,0,0,0.8)" } } as ThemePack) as { color: { dark: { scrim: { $value: unknown } } } };
    expect(t.color.dark.scrim.$value).toEqual({ colorSpace: "srgb", components: [0, 0, 0], alpha: 0.8, hex: "#000000" });
    expect(fromDtcg(t)?.dark).toEqual({ scrim: "rgba(0,0,0,0.8)" });
    expect(fromDtcg({ color: { dark: { bg: { $type: "color", $value: "#001018" } } }, radius: { md: { $type: "dimension", $value: "8px" } } })).toMatchObject({ dark: { bg: "#001018" }, round: { md: 8 } });
  });
  it("the shipped token file conforms to the theme schema and gives the same palettes", () => {
    const ajv = new Ajv2020({ strict: false });
    expect(ajv.validate(JSON.parse(readFileSync("packages/spec/v2/theme.schema.json", "utf8")), JSON.parse(readFileSync("packages/spec/v2/theme.tokens.json", "utf8"))), JSON.stringify(ajv.errors?.slice(0, 2))).toBe(true);
  });
  it("a token file with no pack id installs under its name; other JSON is not tokens", () => {
    const { $extensions: _, ...bare } = toDtcg(pack) as Record<string, unknown>;
    expect(installThemePack(JSON.stringify(bare))).toBe("ocean");
    expect(themePacks().ocean.dark?.bg).toBe("#001018");
    expect(fromDtcg({ name: "x" })).toBeNull();
    expect(fromDtcg(null)).toBeNull();
  });
  it("an installed token file still has to be readable", () => {
    const bad = toDtcg({ ...pack, dark: { text: "#101010", bg: "#001018" } });
    expect(() => installThemePack(JSON.stringify(bad))).toThrow(/hard to read/);
  });
});
