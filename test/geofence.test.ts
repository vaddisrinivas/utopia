// @no-shell
// Place triggers' region list (geofence.ts): which regions get watched as place rules are added or removed, and the iOS 20-place cap.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Flow } from "@utopia/runner/flows";

// A mutable Platform: flip OS to test the iOS cap against the other platforms. The phone's modules are stand-ins (phone).
const rn = vi.hoisted(() => ({ Platform: { OS: "ios" as string } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(rn) }));

/** The phone's modules, for syncPlaces: which permission it has, and whether it already watches. */
const phone = vi.hoisted(() => {
  const at = { while: true, always: true, on: false }, ok = (k: "while" | "always") => async () => ({ granted: at[k] });
  const mods: Record<string, unknown> = {
    "expo-task-manager": { defineTask: () => {} },
    "expo-location": { GeofencingEventType: { Enter: 1 }, startGeofencingAsync: async () => void (at.on = true), stopGeofencingAsync: async () => void (at.on = false), hasStartedGeofencingAsync: async () => at.on, getLastKnownPositionAsync: async () => null, requestForegroundPermissionsAsync: ok("while"), requestBackgroundPermissionsAsync: ok("always") },
  };
  const loader = process.getBuiltinModule("node:module") as unknown as { _load: (m: string, ...rest: unknown[]) => unknown }, load = loader._load; // geofence.ts loads them with require(), which vi.mock doesn't see
  loader._load = function (this: unknown, m, ...rest) { return mods[m] ?? load.call(this, m, ...rest); };
  return at;
});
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
  it("with no place rule watches nothing, and drains an empty queue", async () => {
    rn.Platform.OS = "web";
    await expect(syncPlaces([])).resolves.toBeUndefined(); expect(phone.on).toBe(false);
    expect(drainCrossings()).toEqual([]);
  });

  it("an iPhone says once, with the first place, that a rule can be missed when Utopia is closed; Android doesn't", async () => {
    const said: string[] = [], note = (t: string, b: string) => void said.push(`${t}: ${b}`);
    Object.assign(phone, { always: true, on: false });
    await syncPlaces([place("a")], note); await syncPlaces([place("a"), place("b")], note);
    expect(said).toEqual([expect.stringMatching(/can be missed here: .*only while Utopia is open or left open in the background.*late or not at all.*Reminders/)]);
    said.length = 0; await syncPlaces([], note); rn.Platform.OS = "android"; await syncPlaces([place("a")], note);
    expect([said, phone.on]).toEqual([[], true]);
  });

  it("with While Using the App nothing is watched, and an iPhone is told so and what to set", async () => {
    const said: string[] = [], note = (t: string, b: string) => void said.push(b);
    await syncPlaces([], note); phone.always = false; await syncPlaces([place("a")], note);
    expect([said, phone.on]).toEqual([[expect.stringMatching(/^Set Location for Utopia to Always.*While Using the App, no place rule runs/)], false]);
    rn.Platform.OS = "android"; await syncPlaces([place("a")], note); expect(said[1]).toMatch(/while Utopia is closed/);
  });

  it("the words are there in every language, and no iPhone text promises a run while Utopia is closed", () => {
    const read = (f: string) => readFileSync(f, "utf8"), lines = [...read("packages/runner/geofence.ts").matchAll(/note\?\.\(w\(("[^"]+")\), w\((?:isIOS\(\) \? )?("[^"]+")/g)].flatMap((m) => [JSON.parse(m[1]), JSON.parse(m[2])]) as string[];
    expect(lines).toHaveLength(4);
    for (const l of ["ar", "de", "es", "fr", "hi", "id", "ja", "kn", "mr", "pt", "ru", "ta", "te", "zh"]) { const has = JSON.parse(read(`src/shell/strings/words/${l}.json`)); for (const x of lines) expect(has[x] && has[x] !== x, `${l}: ${x}`).toBe(true); }
    expect(JSON.stringify(JSON.parse(read("app.json"))).match(/"locationAlways[^"]*":"(.*?)"/)![1]).not.toMatch(/closed/);
    expect(read("apps/system/features.utopia.json")).toContain(`"noteIos": ${JSON.stringify(lines[3])}`);
  });
});
