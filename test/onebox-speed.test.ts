// The one box answers a keystroke without rebuilding its word index, and fuzzy matching still finds typos and partial words.
import MiniSearch from "minisearch";
import { describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "../packages/runtime/package";

vi.mock("../packages/device/device", () => ({ library: {} }));
vi.mock("../packages/device/applock", () => ({ isLocked: () => false }));
const { matchApps } = await import("../packages/runtime/onebox");

const mk = (name: string, description: string) => ({ name, description, utopia: { v: 1, id: name.toLowerCase().replace(/\W+/g, "-") }, messages: [] }) as unknown as UtopiaPackage;
const WORDS = ["garden", "budget", "sleep", "recipe", "trip", "habit", "invoice", "walk", "journal", "chess", "plant", "bike"];
const catalog = Array.from({ length: 1000 }, (_, i) => mk(`${WORDS[i % 12]} ${WORDS[(i * 7) % 12]} ${i}`, `Keeps ${WORDS[(i * 5) % 12]} and ${WORDS[(i * 3) % 12]} in one place`));

describe("one box speed", () => {
  it("builds the word index once for a list of apps, however many keys are typed", () => {
    const built = vi.spyOn(MiniSearch.prototype, "addAll");
    for (const q of ["g", "ga", "gar", "gard", "garde", "garden", "garden b"]) matchApps(catalog, q);
    expect(built).toHaveBeenCalledTimes(1);
    matchApps([...catalog], "garden"); // a different list is a different index
    expect(built).toHaveBeenCalledTimes(2);
    built.mockRestore();
  });
});

describe("one box fuzzy hits", () => {
  const apps = [mk("Weight Trend", "Track your weight over time"), mk("Lost Items", "Find what you lost"), mk("Habits", "Daily habits"), mk("Notes", "Quick notes")];
  it("a multi-word line finds the app that has the word", () => {
    expect(matchApps(apps, "lose weight")[0].name).toBe("Weight Trend");
  });
  it("a typo still finds its app", () => {
    expect(matchApps(apps, "habbits")[0].name).toBe("Habits");
  });
  it("nothing in common finds nothing", () => {
    expect(matchApps(apps, "zzzz")).toEqual([]);
  });
});
