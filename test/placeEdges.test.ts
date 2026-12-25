// @no-shell
// @isolate
// An arrive rule fires when you get there, not again each time the system says you are still there; over the cap, the nearest places are watched.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Flow } from "@utopia/runner/flows";

const os = vi.hoisted(() => ({ Platform: { OS: "android" } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...os }));
const { placeRegions, placeFire } = await import("@utopia/runner/geofence");

const place = (id: string, extra: Partial<Flow> = {}): Flow => ({ id, when: "place", lat: 40, lng: -74, radius: 200, on: "arrive", ...extra });
const at = (type: "arrive" | "leave") => ({ id: "home", type, at: 0 });
beforeEach(() => void (os.Platform.OS = "android"));

describe("place rules", () => {
  it("fires on arrival once until you have really left", () => {
    const f = place("home");
    let note: unknown;
    const fired = (type: "arrive" | "leave") => { const t = placeFire(f, [at(type)], note); note = t.note; return t.fire.length; };
    expect([fired("arrive"), fired("arrive"), fired("leave"), fired("arrive")]).toEqual([1, 0, 0, 1]);
  });
  it("watches both ways, so an arrive rule learns that you left", () => {
    expect(placeRegions([place("a")]).regions[0]).toMatchObject({ notifyOnEnter: true, notifyOnExit: true });
  });
  it("Android watches at most 100 places, the nearest first, and names the rest", () => {
    const rules = Array.from({ length: 101 }, (_, i) => place(`p${i}`, { lat: 41 - i / 200 }));
    const { regions, refused } = placeRegions(rules, { latitude: 40, longitude: -74 });
    expect(regions).toHaveLength(100);
    expect(refused.map((f) => f.id)).toEqual(["p0"]);
  });
});
