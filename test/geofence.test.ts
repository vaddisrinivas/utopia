// @no-shell
// Place triggers' region list (geofence.ts): which regions get watched as place rules are added or removed, and the iOS 20-place cap.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Flow } from "@utopia/runner/flows";

// A mutable Platform: flip OS to test the iOS cap against the other platforms. Native modules stay absent, so syncPlaces is inert here.
const rn = vi.hoisted(() => ({ Platform: { OS: "ios" as string } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(rn) }));

const { placeRegions, syncPlaces, drainCrossings } = await import("@utopia/runner/geofence");

const place = (id: string, extra: Partial<Flow> = {}): Flow => ({ id, when: "place", lat: 40, lng: -74, radius: 200, on: "arrive", ...extra });

beforeEach(() => {
  rn.Platform.OS = "ios";
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("placeRegions", () => {
  it("adds a region per place rule, skipping non-place rules and rules with no coordinates", () => {
    const { regions } = placeRegions([place("a"), { id: "b", when: "time", at: "08:00" }, place("c", { lat: undefined }), place("d")]);
    expect(regions.map((r) => r.identifier)).toEqual(["a", "d"]);
  });

  it("removing a rule removes its region", () => {
    expect(placeRegions([place("a"), place("d")]).regions.map((r) => r.identifier)).toEqual(["a", "d"]);
    expect(placeRegions([place("d")]).regions.map((r) => r.identifier)).toEqual(["d"]); // "a" turned off: no longer watched
  });

  it("radius is at least 100 m; both ways are watched, so a rule learns you left", () => {
    const [r] = placeRegions([place("a", { radius: 10 })]).regions;
    expect(r).toMatchObject({ latitude: 40, longitude: -74, radius: 100, notifyOnEnter: true, notifyOnExit: true });
    const [leave] = placeRegions([place("b", { on: "leave" })]).regions;
    expect(leave).toMatchObject({ notifyOnEnter: true, notifyOnExit: true });
  });

  it("iOS watches at most 20 places: the 21st on is refused", () => {
    const rules = Array.from({ length: 21 }, (_, i) => place(`p${i}`));
    const { regions, refused } = placeRegions(rules);
    expect(regions).toHaveLength(20);
    expect(refused.map((f) => f.id)).toEqual(["p20"]);
  });

  it("other platforms watch them all up to their own cap of 100", () => {
    rn.Platform.OS = "android";
    const rules = Array.from({ length: 21 }, (_, i) => place(`p${i}`));
    const { regions, refused } = placeRegions(rules);
    expect(regions).toHaveLength(21);
    expect(refused).toEqual([]);
  });
});

describe("syncPlaces and the crossings queue", () => {
  it("does nothing where geofencing isn't available (web, Mac, Windows), and drains an empty queue", async () => {
    rn.Platform.OS = "web";
    await expect(syncPlaces([place("a")])).resolves.toBeUndefined(); // no native modules: inert, no throw
    expect(drainCrossings()).toEqual([]);
  });
});
