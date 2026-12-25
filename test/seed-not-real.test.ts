import { describe, expect, it } from "vitest";
import pairUp from "../apps/pair-up.utopia.json";
import sports from "../apps/ar-sports.utopia.json";

const model = (a: { messages: unknown[] }) => (a.messages[0] as { createSurface: { dataModel: Record<string, unknown> } }).createSurface.dataModel;

describe("fresh apps show no invented results", () => {
  it("Pair Up starts with no games and no best", () => {
    const m = model(pairUp) as { games: unknown[]; stats: { best: number } };
    expect(m.games).toEqual([]);
    expect(m.stats.best).toBe(0);
  });
  it("AR Sports starts with no match or scores", () => {
    const m = model(sports) as { rooms: unknown[]; throws: unknown[] };
    expect([m.rooms, m.throws]).toEqual([[], []]);
  });
});
