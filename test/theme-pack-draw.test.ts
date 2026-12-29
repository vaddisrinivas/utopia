// A theme pack's own page, accent, corners and font are what is drawn, whichever look is on under it.
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

const PACK = { name: "O", accent: "#0ea5a0", light: { bg: "#fff4d6", surface: "#fffaf0", raised: "#ffe9b0", border: "#8a6a20", text: "#201800", muted: "#5a4a20", accent: "#8a1c4a", accentText: "#fff4d6" }, round: { sm: 0, md: 1, lg: 2 }, font: { family: "monospace" } };
const draw = async (look: string, pack: object = PACK, keys: Record<string, string> = {}) => {
  const disk: Record<string, string> = { "utopia:theme": "light", "utopia:look": look, "utopia:themePack": "o", "utopia:themePacks": JSON.stringify({ o: pack }), ...keys };
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk[k] ?? null, setItem: () => undefined, removeItem: () => undefined });
  vi.resetModules();
  return { ...(await import("@utopia/theme/theme")), ...(await import("@utopia/theme/packs")) };
};
afterEach(() => vi.unstubAllGlobals());

it.each(["classic", "glass", "bento", "spatial", "paper"])("over %s: the page, the bars, the solid colours and the edges are the pack's", async (look) => {
  const { theme } = await draw(look), c = theme.color, l = PACK.light;
  expect(theme.look.ambient).toBeNull(); // the look's own page would lie over the pack's
  expect(theme.look.ground).toEqual({ backgroundColor: l.bg });
  expect([c.solidSurface, c.solidRaised, c.barFill, c.barInk, c.barOn, c.edge, c.hard, c.accentSoft]).toEqual([l.surface, l.raised, l.bg, l.muted, l.accent, l.border, l.border, l.raised]);
});
it("a mode's own accent is used, before the one accent for both, and apps keep to it", async () => {
  const { theme, tinted } = await draw("glass");
  expect([theme.color.accent, theme.color.accentText]).toEqual([PACK.light.accent, PACK.light.accentText]);
  expect(tinted("#0ea5a0")).toBeNull();
});
it("one accent for both modes, or one chosen in Settings, is nudged until it reads on the pack's surfaces", async () => {
  const { accent: _a, accentText: _t, ...plain } = PACK.light;
  for (const keys of [{}, { "utopia:accent": "amber" }] as Record<string, string>[]) {
    const { theme, contrast } = await draw("glass", { ...PACK, light: plain }, keys), c = theme.color;
    for (const under of [c.bg, c.surface, c.raised]) expect(contrast(c.accent, under)).toBeGreaterThanOrEqual(4.5);
    expect(c.barOn).toBe(c.accent);
  }
});
it("the corners reach cards", async () => expect((await draw("glass")).theme.look.widget).toBe(2));
it("a pack that says nothing about the page leaves the look as it is", async () => {
  const { theme, lookPalette } = await draw("spatial", { name: "O", density: "compact" });
  expect(theme.look.ambient).not.toBeNull();
  expect(theme.color).toEqual(lookPalette("spatial", "light"));
  expect(theme.look.widget).toBe(36);
});
it("high contrast still wins over a pack", async () => expect((await draw("glass", PACK, { "utopia:highContrast": "on" })).theme.color.text).toBe("#000000"));
it("a pack's font reaches figures and labels too", async () => {
  const { theme } = await draw("glass");
  expect([theme.fontFamily, theme.look.type.family, theme.look.type.num, theme.look.type.label]).toEqual(["monospace", "monospace", "monospace", "monospace"]);
});

// ADR 0212: a pack may bring its own page gradients, shadows, icon tile and type.
const LOOK = {
  ambient: { light: { layers: [{ x: 10, y: 0, rx: 60, ry: 50, stop: 60, color: "#ffe0a0" }] } },
  elevation: { light: { 1: [{ x: 4, y: 4, blur: 0, spread: 0, color: "#8a6a20", inset: 0 }] } },
  icon: { radius: 0, glow: 1 }, type: { weight: { title: 900 }, tracking: { label: 0.1 }, label: { upper: 1 } },
};
it.each(["classic", "glass", "bento", "spatial", "paper"])("over %s a pack's look is drawn, and the rest stays the look's", async (look) => {
  const { theme, lookSets } = await draw(look, { ...PACK, look: LOOK }), l = theme.look, under = lookSets[look as "glass"];
  expect(l.ambient).toEqual({ backgroundColor: PACK.light.bg, backgroundImage: "radial-gradient(60% 50% at 10% 0%, #ffe0a0, #ffe0a000 60%)" });
  expect(theme.elevation(l.variant("card").shadow)).toEqual({ boxShadow: "4px 4px 0px 0px #8a6a20" }); // cards lie flat in most looks: a pack with shadows lifts them
  expect(l.icon).toEqual({ ...under.icon, radius: 0, glow: 1 });
  expect([l.type.weight.title, l.type.weight.body, l.type.upper, l.type.track("label", 10)]).toEqual(["900", String(under.type.weight.body), true, 1]);
  expect(l.surface.card.blur).toBe(under.surface.card.blur);
});
it("a mode the pack's look says nothing about, and a look without a page, draw the plain page", async () => {
  const { theme } = await draw("spatial", { ...PACK, look: { ...LOOK, ambient: { dark: LOOK.ambient.light } } });
  expect(theme.look.ambient).toBeNull();
});
it.each(["classic", "glass", "bento", "spatial", "paper"])("over %s a look with empty parts, or shadows for the other mode only, is drawn plain and never throws", async (under) => {
  for (const elevation of [{ light: {} }, {}, { dark: { 1: [] } }]) {
    const look = { ambient: { light: {} }, elevation, icon: {}, type: {} }, { theme, themePackProblems } = await draw(under, { ...PACK, look });
    expect(themePackProblems({ id: "o", ...PACK, look })).toEqual([]);
    expect(theme.look.ambient).toBeNull();
    for (const level of [0, 1, 2, 3] as const) expect(theme.elevation(level)).toBeTypeOf("object");
  }
});
it("a malformed look that 2.8.10 installed is left out, and the rest of the pack is drawn", async () => {
  for (const look of [null, [], { ambient: { light: { layers: [null] } } }, { ambient: { light: null } }, { elevation: { light: { 1: [null] } } }, { icon: 3 }, { ...LOOK, surface: { card: { blur: 40 } } }]) {
    const { theme, lookSets } = await draw("glass", { ...PACK, look });
    expect(theme.look.ambient).toBeNull();
    expect(theme.look.icon).toEqual(lookSets.glass.icon);
    expect(theme.color.bg).toBe(PACK.light.bg);
  }
});
it("high contrast and e-ink leave a pack's look out", async () => {
  for (const key of ["utopia:highContrast", "utopia:eink"]) {
    const { theme, lookSets } = await draw("glass", { ...PACK, look: LOOK }, { [key]: "on" });
    expect(theme.look.ambient).toBeNull();
    expect(theme.look.icon).toEqual(lookSets.glass.icon);
    expect(theme.look.variant("card").shadow).toBe(0);
  }
});
it("a look that is wrong, blurs, or would hide the words is refused in plain words", async () => {
  const { themePackProblems } = await draw("glass"), bad = (look: unknown) => themePackProblems({ id: "o", ...PACK, look }).join("\n"), glow = LOOK.ambient.light.layers[0];
  expect(bad(LOOK)).toBe("");
  expect(bad([])).toMatch(/look must be an object/);
  expect(bad({ surface: { card: { blur: 40 } } })).toMatch(/look\.surface: not a part/);
  expect(bad({ icon: { radius: 9 } })).toMatch(/look\.icon\.radius must be a number from 0 to 0\.5/);
  expect(bad({ type: { weight: { title: "bold" } } })).toMatch(/look\.type\.weight\.title/);
  expect(bad({ type: { family: { x: 1 } } })).toMatch(/look\.type\.family: not a part/);
  expect(bad({ ambient: { light: { layers: [{ ...glow, color: "url(x)" }] } } })).toMatch(/color must be #rrggbb/);
  expect(bad({ ambient: { light: { layers: [{ x: 1, color: "#ffffff" }] } } })).toMatch(/\.y must be a number/);
  expect(bad({ ambient: { light: { layers: Array(9).fill(glow) } } })).toMatch(/at most 6/);
  expect(bad({ elevation: { light: { 1: [{ ...LOOK.elevation.light[1][0], blur: 900 }] } } })).toMatch(/blur must be a number from 0 to 80/);
  expect(bad({ ambient: { light: { layers: [{ ...glow, color: "#604010" }] } } })).toMatch(/light: text is hard to read on the page's gradient/);
  expect(bad({ ambient: { light: { layers: [{ ...glow, color: "#ff5050" }, { ...glow, color: "#4050ff" }] } } })).toMatch(/gradient/); // each alone would do; where they mix, the words are lost
  const grey = { bg: "#ffffff", surface: "#ffffff", raised: "#ffffff", text: "#757575" }, black = { ambient: { light: { layers: [{ ...glow, color: "#000000" }] } } };
  expect(themePackProblems({ id: "o", name: "O", light: grey, look: black }).join()).toMatch(/light: text is hard to read on the page's gradient/); // reads on white and on black, not on the grey between
  const { text: _t, surface: _s, ...half } = PACK.light;
  expect(themePackProblems({ id: "o", ...PACK, light: half, look: LOOK }).join()).toMatch(/light: a page with gradients needs its own surface, text/);
});
it("words on the accent read, also when a pack gives only half of the pair", async () => {
  const { accent: _a, accentText: _t, ...plain } = PACK.light, { accent: _b, ...one } = PACK;
  for (const pair of [{ accent: "#ffd24a" }, { accent: "#201800" }, { accent: "#777777" }, { accentText: "#201800" }, { accent: "#8a1c4a", accentText: "#7a1c4a" }]) for (const mode of ["light", "dark"]) for (const look of ["glass", "bento"]) {
    const { theme, contrast } = await draw(look, { ...one, light: { ...plain, ...pair }, dark: pair }, { "utopia:theme": mode }), c = theme.color;
    expect(contrast(c.accentText, c.accent), `${JSON.stringify(pair)} ${mode} ${look}`).toBeGreaterThanOrEqual(4.5);
  }
  const { themePackProblems } = await draw("glass");
  expect(themePackProblems({ id: "o", ...PACK, light: { ...PACK.light, accentText: "#7a1c4a" } }).join()).toMatch(/light\.accentText: hard to read on the accent/);
});
