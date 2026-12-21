import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type C = { id: string; component: string; [k: string]: unknown };
const comps = (file: string): C[] => JSON.parse(readFileSync(file, "utf8")).messages.flatMap((m: { createSurface?: { components: C[] } }) => m.createSurface?.components ?? []);

describe("FIX2-layout static layout rules (jsdom has no layout: assert the rules that produce it)", () => {
  it("Money > More: each currency is one full-width row, not a 3-up grid of narrow cells that overlap", () => {
    const rates = comps("apps/money.utopia.json").find((c) => c.id === "rates");
    expect(rates?.cards).toBe(false);
  });
  it("Notes footer shares DocPage's centred 860 column and its left edge", () => {
    const below = comps("apps/notes.utopia.json").find((c) => c.id === "p_below");
    expect(below?.maxWidth).toBe(860);
    expect(comps("apps/notes.utopia.json").find((c) => c.id === "fo_sp")?.width).toBe(36); // 52 page edge minus the 16px button padding; the row has no gap
  });
  it("Money home: charts live in the left column, so no band opens under Quick add", () => {
    const all = comps("apps/money.utopia.json");
    expect(all.find((c) => c.id === "colA")?.children).toContain("cat_card");
  });
});
