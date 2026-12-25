// History: the last 5 versions of an app and its data, kept before anything replaces them, and put back on request.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { keygen, sign } from "@utopia/spec/sign";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library, receive } = await import("@utopia/device/device");

const habits = (): UtopiaPackage => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const folded = (extra: Partial<UtopiaPackage["utopia"]> = {}): UtopiaPackage => { const h = habits(); return { ...h, name: "Routines", utopia: { ...h.utopia, id: "routines", replaces: ["habits"], ...extra } }; };
const mine = { habits: [{ id: "a", name: "Run" }] };

beforeEach(() => store.clear());

describe("an app that replaces another (ADR 0093)", () => {
  beforeEach(() => { library.install(habits()); library.save("habits", mine); library.grant("habits"); library.setFlows("habits", true); library.opened("habits"); });

  it("takes data, history, grants, flows and opens; keeps the old file in History; old id is an alias", () => {
    library.install(folded(), undefined, true); // as the catalog installs it
    expect(library.data("routines")).toMatchObject(mine);
    expect(library.history("routines").map((k) => [k.why, k.pkg.utopia.id])).toContainEqual(["Replaced by routines", "habits"]);
    expect(library.granted("routines")).toBe(true);
    expect(library.flows("routines")).toBe(true);
    expect(Object.keys(library.opens("routines")).length).toBe(1);
    expect(library.get("habits")).toBeNull();
    expect(library.ids()).not.toContain("habits");
    expect(library.alias("habits")).toBe("routines");
    expect(library.alias("other")).toBe("other");
  });

  it("never adds a permission: a fold that asks for more is not granted", () => {
    library.install(folded({ permissions: [...(habits().utopia.permissions ?? []), "camera"] as never }), undefined, true);
    expect(library.granted("routines")).toBe(false);
  });

  it("an unknown old id is ignored, and a second install changes nothing", () => {
    library.install(folded({ replaces: ["nothing-here"] }), undefined, true);
    expect(library.get("habits")).not.toBeNull();
    store.clear(); library.install(habits()); library.save("habits", mine);
    library.install(folded(), undefined, true); library.save("routines", { habits: [{ id: "z", name: "New" }] }); library.install(folded(), undefined, true);
    expect(library.data("routines")).toMatchObject({ habits: [{ id: "z" }] });
    expect(library.history("routines").filter((k) => k.why === "Replaced by routines").length).toBe(1);
  });
});

describe("shipped folds stay", () => {
  it("Live Hub still takes over the apps of the 16 Dec catalog", () => {
    expect(parsePackage(JSON.parse(readFileSync("apps/live-hub.utopia.json", "utf8"))).utopia.replaces).toEqual(["live-hub-glance", "live-hub-simple"]);
  });
});
