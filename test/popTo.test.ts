import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { backNotMove } from "@utopia/util/popTo";

const state = (...keys: string[]) => ({ index: keys.length - 1, routes: keys.map((key) => ({ key })) });
const keys = (s: { routes: readonly { key: string }[] } | null) => s?.routes.map((r) => r.key);

describe("a link to an app already in the stack", () => {
  it("is wired into the app's stack", () => {
    expect(readFileSync("src/app/_layout.tsx", "utf8")).toContain("UNSTABLE_router={noMoves}");
  });
  it("goes back to it instead of moving it to the top", () => {
    const out = backNotMove(state("home", "food", "money", "notes"), state("home", "money", "notes", "food"));
    expect(keys(out)).toEqual(["home", "food"]);
    expect(out?.index).toBe(1);
  });
  it("leaves a push, a pop, a change of params and a refused action alone", () => {
    for (const [a, b] of [[state("home"), state("home", "food")], [state("home", "food"), state("home")], [state("home", "food"), state("home", "food")]]) expect(backNotMove(a!, b!)).toBe(b);
    expect(backNotMove(state("home"), null)).toBeNull();
  });
});
