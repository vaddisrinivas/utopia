// L3: updates are atomic and reversible. The app file is stored whole or not at all; an update and a data migration each leave a snapshot that
// later saves cannot push out; rolling back puts the app and its data back together; data a newer version wrote is never dropped.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, type Op, type UtopiaPackage } from "@utopia/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");

const app = (dataVersion?: number, migrations?: Record<string, unknown>, extra = ""): UtopiaPackage => parsePackage({
  name: "Groceries", description: "What to buy" + extra,
  utopia: { v: 1, id: "groceries", ...(dataVersion === undefined ? {} : { dataVersion }), ...(migrations ? { migrations } : {}) },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "Groceries" }] } }],
});
const rename: Op[] = [{ each: { "@path": "/items" }, do: [{ set: "/items/${/$event/index}/name", to: { "@path": "/$event/item/title" } }, { remove: "/items/${/$event/index}/title" }] }];
const old = { items: [{ id: "a", title: "Milk" }, { id: "b", title: "Eggs" }] };
const open = () => new AppRuntime(library.get("groceries")!, library.data("groceries"), { save: (d) => library.save("groceries", d), toast: () => undefined, failed: () => undefined });

beforeEach(() => {
  store.clear();
  library.install(app());
  library.save("groceries", old);
});

describe("atomic install", () => {
  it("a store that refuses the write leaves the installed version, its data and its place in the list", () => {
    const set = localStorage.setItem.bind(localStorage);
    localStorage.setItem = (k: string, v: string) => { if (k.startsWith("utopia:pkg:")) throw new Error("QuotaExceededError"); set(k, v); };
    try {
      expect(() => library.install(app(1, { 1: rename }))).toThrow(/couldn't save it, so the version you have is kept/);
      expect(() => library.install({ ...app(), utopia: { ...app().utopia, id: "fresh" } } as UtopiaPackage)).toThrow(/wasn't installed/);
    } finally { localStorage.setItem = set; }
    expect(library.get("groceries")?.utopia.dataVersion).toBeUndefined();
    expect(library.data("groceries")).toEqual(old);
    expect(library.ids()).toEqual(["groceries"]);
  });
});

describe("snapshot before a migration, roll back together", () => {
  it("an update that migrates keeps the old app and data; rolling back restores both, and the migrated copy is itself kept", async () => {
    library.install(app(1, { 1: rename }));
    const rt = open();
    expect(rt.data.items).toEqual([{ id: "a", name: "Milk" }, { id: "b", name: "Eggs" }]);
    expect(library.history("groceries").map((k) => k.why)).toEqual(["Before a data update", "Before an update"]);
    const before = library.history("groceries").find((k) => k.why === "Before an update")!;
    expect(before.data).toEqual(old);
    expect(before.pkg.utopia.dataVersion).toBeUndefined();
    library.restore("groceries", before.at, true);
    expect(library.get("groceries")?.utopia.dataVersion).toBeUndefined();
    expect(library.data("groceries")).toEqual(old);
    const undo = library.history("groceries").find((k) => k.why === "Before a restore")!;
    expect(undo.data).toMatchObject({ items: [{ name: "Milk" }, { name: "Eggs" }] }); // nothing the newer version wrote is lost
  });
  it("a failed migration changes nothing on disk and keeps the way back", () => {
    library.install(app(2, { 1: rename, 2: [{ add: "/items/0", item: { title: "Bread" } }] }));
    open();
    expect(library.data("groceries")).toEqual(old);
    expect(library.history("groceries").map((k) => k.why)).toEqual(["Before an update"]);
    expect(library.history("groceries")[0].data).toEqual(old);
  });
  it("data written by a newer version (a higher $version, fields this one lacks) is kept untouched, and this one only reads it", () => {
    library.install(app(1, { 1: rename }));
    const newer = { $version: 5, items: [{ id: "a", name: "Milk", futureField: { deep: [1, 2] } }], futureList: [{ id: "z" }] };
    store.set("utopia:data:groceries", JSON.stringify(newer)); // as a round of the person's other device leaves it: save() itself refuses a number above the app (row 427)
    const rt = open();
    expect(rt.data).toMatchObject(newer);
    expect(library.readOnly("groceries")).toMatch(/newer version/); // what its screen says, and why nothing can be written
    expect(() => library.save("groceries", { ...newer, items: [] })).toThrow(/newer version/);
    expect(library.data("groceries")).toEqual(newer);
  });
  it("later saves do not push the update snapshots out of History", () => {
    library.install(app(1, { 1: rename }));
    for (let i = 0; i < 12; i++) { library.install(app(1, { 1: rename }, ` v${i}`), `Edit ${i}`); library.save("groceries", { items: [{ id: "a", name: `n${i}` }], $version: 1 }); library.keep("groceries", `Manual ${i}`); }
    expect(library.history("groceries").map((k) => k.why)).toContain("Before an update");
    expect(library.history("groceries").length).toBeLessThanOrEqual(8);
  });
});

describe("on-device usage counts (L8)", () => {
  it("counts opens per app per day, only on this device, and forgets them with the app", () => {
    const day = (n: number) => new Date(Date.UTC(2026, 11, 12) + n * 864e5 + 12 * 36e5).getTime();
    library.opened("groceries", day(0)); library.opened("groceries", day(0)); library.opened("groceries", day(-3)); library.opened("groceries", day(-20));
    expect(library.opensIn("groceries", 7, day(0))).toEqual({ opens: 3, days: 2 });
    expect(library.opensIn("groceries", 30, day(0))).toEqual({ opens: 4, days: 3 });
    library.opened("groceries", day(200)); // far later: the old days are pruned past 90
    expect(Object.keys(library.opens("groceries"))).toHaveLength(1);
    expect(JSON.stringify(library.snapshot())).not.toContain("opens");
    library.remove("groceries");
    expect(library.opens("groceries")).toEqual({});
  });
});
