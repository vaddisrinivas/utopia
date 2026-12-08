// Discover's order, chips and "New and updated" row (src/shell/discover/rank.ts), over a fixture index like the published one,
// with entries from other sources that lack a category, a score or a date.
import { describe, expect, it } from "vitest";
import { chips, fresh, rank, search } from "../src/shell/discover/rank";
import type { Listing } from "../src/utopia/device";

const app = (id: string, name: string, extra: Record<string, unknown> = {}, description = `About ${name}`) =>
  ({ name, description, utopia: { v: 1, id, ...extra }, url: `apps/${id}.utopia.json` }) as unknown as Listing;
const INDEX = [
  app("tea", "Tea Log", { category: "Food", score: 70, updated: 1_800_000_300 }),
  app("budget", "Budget", { category: "Money", score: 90, updated: 1_800_000_100 }),
  app("bills", "Bills", { category: "Money", score: 90, updated: 1_800_000_100 }),
  app("runs", "Runs", { category: "Fitness", score: 40, updated: 1_800_000_200 }),
  app("old", "Old Notes", { category: "Work", score: 10, updated: 1_700_000_000 }),
  app("bare", "Bare", {}), // another source: no category, score or date
  app("odd", "Oddity", { category: "Gardening", score: "high", updated: "yesterday" }), // a newer Utopia's category, junk values
];

describe("Discover", () => {
  it("orders by score, then name; missing or junk scores count as 0", () => {
    expect(rank(INDEX).map((e) => e.p.utopia.id)).toEqual(["bills", "budget", "tea", "runs", "old", "bare", "odd"]);
  });

  it("files an unknown or missing category under Other, and shows that chip only when it has apps", () => {
    const all = rank(INDEX), c = Object.fromEntries(chips(all));
    expect(c).toMatchObject({ All: 7, Money: 2, Food: 1, Fitness: 1, Work: 1, Home: 0, Other: 2 });
    expect(chips(all).map(([k]) => k).slice(0, 3)).toEqual(["All", "Home", "Food"]);
    expect(chips(all)).toHaveLength(15);
    expect(chips(all.filter((e) => e.cat !== "Other")).map(([k]) => k)).not.toContain("Other");
  });

  it("searches names and descriptions across every category", () => {
    const all = rank(INDEX);
    expect(search(all, "  BI ").map((e) => e.p.utopia.id)).toEqual(["bills"]);
    expect(search(all, "about").map((e) => e.cat)).toEqual(["Money", "Money", "Food", "Fitness", "Work", "Other", "Other"]);
    expect(search(all, "")).toBe(all);
  });

  it("New and updated: newest first, ties by score then name, capped, without the undated", () => {
    expect(fresh(rank(INDEX)).map((e) => e.p.utopia.id)).toEqual(["tea", "runs", "bills", "budget", "old"]);
    expect(fresh(rank(INDEX), 2).map((e) => e.p.utopia.id)).toEqual(["tea", "runs"]);
  });

  it("New and updated leaves out a date most apps share (a bulk change), and is hidden when that's all there is", () => {
    const bulk = Array.from({ length: 5 }, (_, i) => app(`b${i}`, `Bulk ${i}`, { updated: 1_000, score: 99 }));
    expect(fresh(rank([...bulk, app("n", "New", { updated: 2_000 }), app("m", "Mid", { updated: 1_500 })])).map((e) => e.p.utopia.id)).toEqual(["n", "m"]);
    expect(fresh(rank(bulk))).toEqual([]);
  });

  it("New and updated is hidden when no app has a date, or every date is the same", () => {
    expect(fresh(rank([app("a", "A", { score: 50 }), app("b", "B")]))).toEqual([]);
    expect(fresh(rank([app("a", "A", { updated: 5 }), app("b", "B", { updated: 5 }), app("c", "C")]))).toEqual([]);
    expect(fresh([])).toEqual([]);
  });

  it("never crashes on a listing without a name or description", () => {
    const odd = { utopia: { v: 1, id: "nameless" }, url: "x" } as unknown as Listing;
    expect(rank([odd, ...INDEX]).slice(-3).map((e) => e.name)).toEqual(["Bare", "nameless", "Oddity"]); // named by its id
    expect(search(rank([odd]), "nameless")).toHaveLength(1);
  });
});
