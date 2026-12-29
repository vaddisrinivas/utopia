// The themes Utopia brings (catalog/themes.json): each can be read, in light and dark, over every look, and its status colours are told apart by colour-blind people too.
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { contrast, lighten, LOOKS, readable, type Palette, type ThemePack } from "@utopia/theme/theme";
import { themePackProblems } from "@utopia/theme/packs";
import themes from "../catalog/themes.json";

type Shipped = ThemePack & { id: string };
const MODES = ["light", "dark"] as const, SURFACES = ["bg", "surface", "raised"] as const, INKS = ["text", "muted", "accent", "danger", "good", "warn"] as const, STATUS = ["danger", "good", "warn"] as const;
const all = themes as unknown as Shipped[];

/** How each kind of eye sees linear RGB: full colour, then no red, no green and no blue cones (Machado, Oliveira and Fernandes 2009, full severity). */
const EYES: Record<string, number[][]> = {
  "full colour": [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const oklab = (hex: string, eye: number[][]) => {
  const lin = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const mul = (m: number[][], v: number[]) => m.map((r) => r.reduce((s, x, i) => s + x * v[i], 0)), seen = mul(eye, lin).map((v) => Math.min(1, Math.max(0, v)));
  const lms = mul([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], seen).map(Math.cbrt);
  return mul([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], lms);
};
/** How far apart two colours are in OKLab for an eye: about 0.02 is just noticeable. */
const apart = (a: string, b: string, eye: number[][]) => { const x = oklab(a, eye), y = oklab(b, eye); return Math.hypot(...x.map((v, i) => v - y[i])); };
const APART = 0.07, CHART = 0.06; // two status colours for every eye; two colours of a chart for full colour sight

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), toHex = (v: number[]) => `#${v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
/** The darkest and the lightest colour of a theme's page: its gradients laid over each other as they are drawn (the first on top), looked at every 2% across and down. */
const pageEnds = (p: Shipped, mode: "light" | "dark") => {
  const bg = p[mode]!.bg!, layers = [...(p.look?.ambient?.[mode]?.layers ?? [])].reverse(), seen = new Map<number, string>();
  for (let x = 0; x <= 100; x += 2) for (let y = 0; y <= 100; y += 2) {
    const at = toHex(layers.reduce((under, l) => { const a = Math.max(0, 1 - Math.hypot((x - l.x) / l.rx, (y - l.y) / l.ry) / (l.stop / 100)), over = channels(l.color); return under.map((v, i) => v * (1 - a) + over[i] * a); }, channels(bg)));
    seen.set(contrast(at, "#000000"), at);
  }
  return [Math.min(...seen.keys()), Math.max(...seen.keys())].map((k) => seen.get(k)!);
};

/** Everything about a theme that would make it hard to use, in words. */
const hard = (p: Shipped): string[] => MODES.flatMap((mode) => {
  const c = p[mode] as Palette | undefined, out: string[] = [];
  if (!c) return [`${mode}: missing`];
  const need = (what: string, a: string, b: string, min: number) => { const r = contrast(a, b); if (r < min) out.push(`${mode}: ${what} is ${r.toFixed(2)}:1, needs ${min}`); };
  const [low, high] = pageEnds(p, mode);
  for (const [s, under] of [...SURFACES.map((k) => [k, c[k]]), ["the page's darkest point", low], ["the page's lightest point", high]]) {
    for (const k of INKS) need(`${k} on ${s}`, c[k], under, 4.5);
    need(`the edge of a field or button on ${s}`, c.border, under, 3);
    c.series.forEach((x, i) => need(`series ${i} on ${s}`, x, under, 3));
  }
  c.series.forEach((a, i) => c.series.slice(i + 1).forEach((b, j) => { const d = apart(a, b, EYES["full colour"]); if (d < CHART) out.push(`${mode}: series ${i} and ${i + 1 + j} look alike (${d.toFixed(3)})`); }));
  need("text on the accent", c.accentText, c.accent, 4.5);
  for (const [name, eye] of Object.entries(EYES)) STATUS.forEach((a, i) => STATUS.slice(i + 1).forEach((b) => { const d = apart(c[a], c[b], eye); if (d < APART) out.push(`${mode}: ${a} and ${b} look alike (${name}, ${d.toFixed(3)})`); }));
  return out;
});

const draw = async (p: Shipped, mode: string, look: string) => {
  const { id, ...pack } = p, disk: Record<string, string> = { "utopia:theme": mode, "utopia:look": look, "utopia:themePack": id, "utopia:themePacks": JSON.stringify({ [id]: pack }) };
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk[k] ?? null, setItem: () => undefined, removeItem: () => undefined });
  vi.resetModules();
  return import("@utopia/theme/theme");
};
afterEach(() => vi.unstubAllGlobals());

describe("the check itself", () => {
  const good = all[0], broken = (over: Partial<Palette>) => hard({ ...good, light: { ...good.light, ...over } }).join("\n");
  it("turns away faint words, a faint edge, words lost on the accent, and red and green of one lightness", () => {
    expect(hard(good)).toEqual([]);
    expect(broken({ muted: "#9fb89f" })).toMatch(/light: muted on bg is/);
    expect(broken({ border: "#c8dcc8" })).toMatch(/edge of a field/);
    expect(broken({ accentText: good.light!.accent })).toMatch(/text on the accent/);
    expect(broken({ danger: "#a03c1e", good: "#5c5c1e" })).toMatch(/danger and good look alike \((protan|deutan)/);
    expect(hard({ ...good, look: { ambient: { light: { layers: [{ x: 50, y: 50, rx: 50, ry: 50, stop: 100, color: "#7fa080" }] } } } }).join()).toMatch(/light: muted on the page's darkest point/);
    expect(broken({ series: good.light!.series!.with(1, good.light!.series![0]) })).toMatch(/light: series 0 and 1 look alike/);
    expect(hard({ ...good, dark: undefined })).toEqual(["dark: missing"]);
  });
});

it("ids and names are used once", () => {
  expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
  expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
});

describe.each(all.map((p) => [p.name, p] as const))("%s", (_, p) => {
  it("installs, brings no download, and is easy to read in light and dark", () => {
    expect(themePackProblems(p)).toEqual([]);
    expect(p.font?.file).toBeUndefined();
    expect([undefined, "serif", "monospace"]).toContain(p.font?.family); // the families every device has
    expect(hard(p)).toEqual([]);
  });
  it("is drawn so over every look, a widget in an app's colour included", async () => {
    for (const look of LOOKS) for (const mode of MODES) {
      const { theme, toneFill } = await draw(p, mode, look), c = theme.color, at = `${look} ${mode}`;
      expect(hard({ ...p, [mode]: c }).filter((x) => x.startsWith(mode)), at).toEqual([]);
      expect(contrast(c.barInk, c.barFill), `${at} bar`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.barOn, c.barFill), `${at} bar, chosen`).toBeGreaterThanOrEqual(4.5);
      expect(theme.look.ambient === null, `${at} gradients`).toBe(!p.look?.ambient?.[mode]);
      for (const hue of ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#00acc1", "#1e88e5", "#8e24aa", "#6b7a99"]) {
        const tile = readable(hue, c.solidSurface), mark = readable("#ffffff", tile, 3), i = theme.look.icon, top = lighten(i.gradient ? lighten(tile, i.lift) : tile, i.gloss);
        if (p.look?.icon) expect(contrast(mark, top), `${at} the mark on a ${hue} tile, at its lightest`).toBeGreaterThanOrEqual(3);
        const [r, g, b] = /^#/.test(toneFill(hue)) ? [1, 3, 5].map((i) => parseInt(toneFill(hue).slice(i, i + 2), 16)) : toneFill(hue).match(/[\d.]+/g)!.map(Number);
        expect(contrast(c.text, `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`), `${at} words on ${hue}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
