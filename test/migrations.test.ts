// Data migrations: an update that reshapes saved data says so with dataVersion, and its migrations run once per device, in order, all or nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, initialData, KEYS, lint, ownData, type Op, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");

const app = (dataVersion?: number, migrations?: Record<string, unknown>): UtopiaPackage => parsePackage({
  name: "Groceries", description: "What to buy",
  utopia: { v: 1, id: "groceries", ...(dataVersion === undefined ? {} : { dataVersion }), ...(migrations ? { migrations } : {}) },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "Groceries" }] } }],
});
/** title → name on every item */
const rename: Op[] = [{ each: { "@path": "/items" }, do: [{ set: "/items/${/$event/index}/name", to: { "@path": "/$event/item/title" } }, { remove: "/items/${/$event/index}/title" }] }];
const old = { items: [{ id: "a", title: "Milk" }, { id: "b", title: "Eggs" }] };
let failed: string[], toasts: string[];
const open = () => new AppRuntime(library.get("groceries")!, library.data("groceries"), { save: (d) => library.save("groceries", d), failed: (_, m) => void failed.push(m), toast: (m) => void toasts.push(m) });
const whys = () => library.history("groceries").map((k) => k.why);

beforeEach(() => {
  store.clear();
  failed = [];
  toasts = [];
  library.install(app()); // the version before: no dataVersion, so its data is version 0
  library.save("groceries", old);
});

describe("migrations", () => {
  it("rename a field across a list once, after History keeps the data as it was", () => {
    library.install(app(1, { 1: rename }));
    const rt = open();
    const now = { items: [{ id: "a", name: "Milk" }, { id: "b", name: "Eggs" }], $version: 1 };
    expect(ownData(rt.data)).toEqual(now);
    expect(library.data("groceries")).toEqual(now);
    expect(whys()).toEqual(["Before a data update", "Before an update"]);
    expect(library.history("groceries")[0].data).toEqual(old);
    expect(ownData(open().data)).toEqual(now); // opened again: nothing runs twice
    expect(whys()).toHaveLength(2);
    expect(failed).toEqual([]);
  });

  it("a skipped version: data at 1, the app at 3 with only 2 and 3 defined, runs 2 then 3 (not 4, above dataVersion)", () => {
    library.save("groceries", { ...old, $version: 1 });
    library.install(app(3, { 2: rename, 3: [{ set: "/names", to: { "@call": "pluck", args: { list: { "@path": "/items" }, field: "name" } } }], 4: [{ set: "/wrong", to: true }] }));
    const rt = open();
    expect(rt.data.names).toEqual(["Milk", "Eggs"]); // 3 read what 2 made
    expect(rt.data.wrong).toBeUndefined();
    expect(library.data("groceries")?.$version).toBe(3);
  });

  it("a failing migration leaves the data untouched, reports it, and the app opens on the old data", async () => {
    library.install(app(2, { 1: rename, 2: [{ add: "/items/0", item: { title: "Bread" } }] })); // 1 works on the copy, 2 fails: neither lands
    const rt = open();
    expect(rt.data.items).toEqual(old.items);
    expect(library.data("groceries")).toEqual(old); // no $version: it's tried again next time
    expect(rt.failures).toHaveLength(1);
    expect(failed[0]).toMatch(/^Updating the data to version 2 failed, so the app opened on the data as it was: add needs a list/);
    await Promise.resolve();
    expect(toasts).toEqual(["Groceries couldn't update your data for this version, so it opened as it was"]);
    expect(whys()).toEqual(["Before an update"]);
    library.install(app(2, { 1: rename, 2: [{ toast: "hi" }] })); // only data ops run
    expect(ownData(open().data)).toEqual(old);
    expect(failed[1]).toMatch(/a migration can't toast$/);
  });

  it("a fresh install runs nothing, nor does data first saved from the starting data (a workflow, the share sheet)", () => {
    store.clear();
    const pkg = app(2, { 1: [{ set: "/ran", to: true }], 2: [{ inc: "/ran2" }] });
    library.install(pkg);
    const rt = open();
    expect(ownData(rt.data)).toEqual({ items: [], $version: 2 });
    expect(library.data("groceries")).toEqual({ items: [], $version: 2 });
    library.remove("groceries");
    library.install(pkg);
    library.save("groceries", { ...initialData(pkg), items: [{ id: "c", name: "Tea" }] });
    expect(ownData(open().data)).toEqual({ items: [{ id: "c", name: "Tea" }], $version: 2 });
    expect(whys()).toEqual([]);
  });

  it("synced data another device already migrated runs nothing here", () => {
    const next = app(1, { 1: [...rename, { inc: "/runs" }] }), theirs = { items: [{ id: "a", name: "Milk" }], runs: 1, $version: 1 };
    library.apply({ ...library.snapshot(), apps: { groceries: next }, data: { groceries: theirs } });
    expect(library.get("groceries")?.utopia.dataVersion).toBe(1);
    expect(ownData(open().data)).toEqual(theirs);
    expect(library.data("groceries")).toEqual(theirs);
    expect(whys()).toEqual(["Before a sync"]);
  });

  it("lint warns, install never refuses", () => {
    expect(KEYS.utopia).toEqual(expect.arrayContaining(["dataVersion", "migrations"]));
    expect(lint(app(1, { 1: rename }))).toEqual([]);
    const bad = { ...app(), utopia: { ...app().utopia, dataVersion: 2, migrations: { "1.5": rename, 3: rename, 1: [{ bogus: 1 }], 2: [{ toast: "x" }, { set: "items" }] } } } as UtopiaPackage;
    expect(check(bad)).toEqual([]);
    const w = lint(bad);
    for (const m of [/^migrations 1\.5: "1\.5" isn't a whole-number version/, /^migrations 3: it's above dataVersion \(2\)/, /^migrations 1 op 0: unknown op/, /^migrations 2 op 0: a migration only changes data, so toast fails it/, /^migrations 2 op 1: set needs an absolute data path/])
      expect(w.some((x) => m.test(x)), String(m)).toBe(true);
    expect(lint({ ...app(), utopia: { ...app().utopia, dataVersion: "2" } } as unknown as UtopiaPackage)).toEqual([expect.stringMatching(/^dataVersion: must be a whole number/)]);
    expect(lint({ ...app(), utopia: { ...app().utopia, migrations: [] } } as unknown as UtopiaPackage)).toEqual([expect.stringMatching(/^migrations: must look like/)]);
  });
});
