// The app page before install: which of your apps an app links to (src/shell/discover/about.ts) and the shared permission words.
import { describe, expect, it } from "vitest";
import { links } from "../src/shell/discover/about";
import type { UtopiaPackage } from "../src/utopia/package";
import { WHY } from "../src/utopia/why";

const pkg = (id: string, name: string, uses?: string[]) => ({ name, description: "", utopia: { v: 1, id, ...(uses ? { uses } : {}) }, screens: {} }) as unknown as UtopiaPackage;

describe("App sheet", () => {
  const mine = [pkg("food", "Food Log"), pkg("pantry", "Pantry", ["recipes/saved"]), pkg("other", "Other")];

  it("names installed apps it reads, once each, and skips ones you don't have", () => {
    expect(links(pkg("recipes", "Recipes", ["food/meals", "food/days", "gone/x"]), mine)).toEqual({ reads: ["Food Log"], readBy: ["Pantry"] });
  });

  it("has none when nothing links", () => {
    expect(links(pkg("solo", "Solo"), mine)).toEqual({ reads: [], readBy: [] });
  });

  it("never lists the app itself as reading itself", () => {
    expect(links(pkg("pantry", "Pantry", ["pantry/x"]), mine).readBy).toEqual([]);
  });

  it("has plain words for every permission", () => {
    expect(WHY.camera).toBe("Camera & photos");
    expect(Object.keys(WHY).length).toBeGreaterThanOrEqual(14);
  });
});
