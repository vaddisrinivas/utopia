import { describe, expect, it } from "vitest";
import { lookThumb } from "../src/shell/sys/lookThumb";
import { DEFAULT_LOOK, LOOKS, lookPalette, lookSets, pickLook, theme } from "../src/renderer/theme";

// ADR 0061: what the Look picker shows is drawn from the look's own tokens, and a saved value is taken only when it names a look.
describe("looks", () => {
  it("takes a saved look only when it is one; Calm glass otherwise", () => {
    expect(["glass", "bento", "spatial", "classic"].map(pickLook)).toEqual(["glass", "bento", "spatial", "classic"]);
    expect([pickLook(null), pickLook("nope"), pickLook(undefined)]).toEqual(["glass", "glass", "glass"]);
    expect(theme.look.id).toBe(DEFAULT_LOOK); // nothing saved here: Calm glass, the first mockups
  });
  it("draws a thumbnail of every look in both modes, each different, from its tokens", () => {
    const all = LOOKS.flatMap((id) => (["light", "dark"] as const).map((m) => lookThumb(id, m)));
    for (const svg of all) expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 132 92"/);
    expect(new Set(all).size).toBe(all.length);
    expect(lookThumb("bento", "dark")).toContain(lookPalette("bento", "dark").accent); // the lime
    expect(lookThumb("glass", "light")).toContain("radialGradient"); // glass and spatial carry their ambient page
    expect(lookThumb("bento", "light")).not.toContain("radialGradient");
  });
  it("the three new looks differ in the things the mockups differ in", () => {
    const g = lookSets.glass, b = lookSets.bento, s = lookSets.spatial;
    expect([g.round.widget, b.round.widget, s.round.widget]).toEqual([16, 24, 36]);
    expect(g.type.weight.num).toBeLessThan(b.type.weight.num); // light numerals against heavy ones
    expect(b.type.label.upper).toBe(1);
    expect(g.surface.card.blur).toBe(0); // DES1 flattened glass cards: hairline, no blur
    expect(b.surface.card.blur + s.surface.card.blur).toBe(0);
    expect(b.icon.hard).toBeGreaterThan(0);
    expect(s.icon.layer).toBeGreaterThan(0);
    expect(g.icon.gloss).toBe(0); // DES1: no gloss
  });
});
