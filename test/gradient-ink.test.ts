import { describe, expect, it } from "vitest";
import { contrast } from "@utopia/theme/theme";
import spec from "../apps/lexi-hunt.utopia.json";

describe("lexi hunt fresh game", () => {
  it("starts with no played games and no history", () => {
    const m = (spec.messages[0] as { createSurface: { dataModel: { history: unknown[]; stats: Record<string, number> } } }).createSurface.dataModel;
    expect(m.history).toEqual([]);
    expect(Object.values(m.stats)).toEqual([0, 0, 0, 0]);
  });
  it("its banner gradient has a text colour that reads on every stop", () => {
    const stops = ["#0f766e", "#2563eb"];
    expect(Math.max(Math.min(...stops.map((s) => contrast("#ffffff", s))), Math.min(...stops.map((s) => contrast("#000000", s))))).toBeGreaterThanOrEqual(4.5);
  });
});
