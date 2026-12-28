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
const v2 = (): UtopiaPackage => ({ ...habits(), description: "v2" });
const other = (): UtopiaPackage => ({ ...habits(), name: "Not Habits", description: "Something else entirely" });
const mine = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] };
const theirs = { habits: [{ id: "c", name: "Swim" }] };
const whys = (id = "habits") => library.history(id).map((k) => k.why);

beforeEach(() => (store.clear(), library.install(habits()), library.save("habits", mine)));

describe("a version is kept before each change", () => {
  it("an update: any install of a different file over an installed one, never the same file twice", () => {
    library.install(habits());
    expect(whys()).toEqual([]);
    library.install(v2());
    expect(library.history("habits")).toMatchObject([{ why: "Before an update", pkg: { description: habits().description }, data: mine }]);
  });

  it("a replace, and a remix, each once", () => {
    receive({ pkg: other() }, { app: "replace" });
    expect(whys()).toEqual(["Before a replace"]);
    expect(library.history("habits")[0].pkg.name).toBe("Habits");
    receive({ pkg: { ...other(), name: "Habits, remixed" }, why: "Before a remix" }, { app: "replace" });
    expect(whys()).toEqual(["Before a remix", "Before a replace"]);
    expect(library.history("habits")[0].pkg.name).toBe("Not Habits");
  });

  it("an import of data, once even when the app is replaced with it; Ignore and Keep both keep nothing", () => {
    receive({ pkg: habits(), data: theirs }, { data: "ignore" });
    receive({ pkg: other(), data: theirs }, { app: "both", data: "add" });
    expect(whys()).toEqual([]);
    receive({ pkg: habits(), data: theirs }, { data: "replace" });
    expect(library.history("habits")).toMatchObject([{ why: "Before an import", data: mine }]);
    receive({ pkg: other(), data: mine }, { app: "replace", data: "replace" });
    expect(whys()).toEqual(["Before a replace", "Before an import"]);
    expect(library.history("habits")[0]).toMatchObject({ pkg: { name: "Habits" }, data: theirs });
  });

  it("Reset data (the app menu keeps first), and only the last 5", () => {
    library.keep("habits", "Before Reset data");
    expect(library.history("habits")[0]).toMatchObject({ why: "Before Reset data", data: mine });
    library.keep("habits", "Before Reset data"); // nothing changed since: not kept twice
    expect(whys()).toHaveLength(1);
    for (let i = 0; i < 6; i++) {
      library.save("habits", { habits: [{ id: `x${i}`, name: "x" }] });
      library.keep("habits", `Edit ${i}`);
    }
    expect(whys()).toEqual(["Edit 5", "Edit 4", "Edit 3", "Edit 2", "Edit 1"]);
    expect(new Set(library.history("habits").map((k) => k.at)).size).toBe(5); // each its own time, even within one ms
    library.keep("nope", "Before Reset data");
    expect(store.has("utopia:history:nope")).toBe(false); // nothing installed: nothing to keep
  });

  it("a sync that changes the app's data or file, not one that changes nothing", () => {
    library.apply(library.snapshot());
    expect(whys()).toEqual([]);
    library.apply({ ...library.snapshot(), data: { habits: theirs } });
    expect(library.data("habits")).toEqual(theirs);
    expect(library.history("habits")).toMatchObject([{ why: "Before a sync", data: mine }]);
    library.apply({ ...library.snapshot(), apps: { habits: v2() } });
    expect(library.history("habits")).toMatchObject([{ why: "Before a sync", pkg: { description: habits().description }, data: theirs }, { why: "Before a sync" }]);
  });

  it("never enters a snapshot, so it never syncs; removing the app drops it", () => {
    library.install(v2());
    library.keep("habits", "Before Reset data");
    expect(whys()).toEqual(["Before Reset data", "Before an update"]);
    expect(JSON.stringify(library.snapshot())).not.toMatch(/Before an update|history/);
    library.remove("habits");
    expect(store.has("utopia:history:habits")).toBe(false);
  });
});

describe("restore", () => {
  it("data only: the app file stays, and what it replaced is kept", () => {
    library.install(v2());
    library.save("habits", theirs);
    library.restore("habits", library.history("habits")[0].at);
    expect(library.data("habits")).toEqual(mine);
    expect(library.get("habits")!.description).toBe("v2");
    expect(library.history("habits")[0]).toMatchObject({ why: "Before a restore", data: theirs, pkg: { description: "v2" } });
  });

  it("app and data", () => {
    library.install(v2());
    library.save("habits", theirs);
    library.restore("habits", library.history("habits")[0].at, true);
    expect(library.get("habits")!.description).toBe(habits().description);
    expect(library.data("habits")).toEqual(mine);
    expect(whys()).toEqual(["Before a restore", "Before an update"]); // one entry for the restore, not one more for its install
  });

  it("can be undone: restoring the kept 'Before a restore' puts it all back", () => {
    library.install(v2());
    library.save("habits", theirs);
    library.restore("habits", library.history("habits")[0].at, true);
    library.restore("habits", library.history("habits")[0].at, true);
    expect(library.get("habits")!.description).toBe("v2");
    expect(library.data("habits")).toEqual(theirs);
    expect(whys()).toEqual(["Before a restore", "Before a restore", "Before an update"]);
  });

  it("a version kept with no data yet restores to no data", () => {
    store.clear();
    library.install(habits());
    library.install(v2());
    library.save("habits", mine);
    library.restore("habits", library.history("habits")[0].at, true);
    expect(library.data("habits")).toBeUndefined();
  });

  it("goes through install: the publisher pin refuses an older file it doesn't cover, and nothing changes", () => {
    receive({ pkg: sign(v2(), keygen().secret) }, { app: "replace" }); // unpinned, so a signed file may replace it; now it's pinned
    const [old] = library.history("habits");
    library.save("habits", theirs);
    expect(() => library.restore("habits", old.at, true)).toThrow(/isn't from the publisher/);
    expect(library.get("habits")!.description).toBe("v2");
    expect(library.data("habits")).toEqual(theirs);
    expect(whys()).toEqual(["Before a replace"]);
    library.restore("habits", old.at); // its data alone is fine
    expect(library.data("habits")).toEqual(mine);
    expect(() => library.restore("habits", 1)).toThrow(/isn't kept/);
  });
});

describe("one item's history", () => {
  it("lists an item's earlier states from the kept versions, with what changed, and mounts only its own data", async () => {
    const { itemHistory } = await import("@utopia/runtime/itemhistory");
    const { versionsOf } = await import("@utopia/device/restore");
    receive({ pkg: habits(), data: { habits: [{ id: "a", name: "Run far" }, { id: "b", name: "Read" }] } }, { data: "replace" });
    receive({ pkg: habits(), data: { habits: [{ id: "a", name: "Run far", streak: 3 }, { id: "b", name: "Read" }] } }, { data: "replace" });
    const versions = versionsOf("habits");
    expect(versions.map((v) => v.why)).toEqual(["Before an import", "Before an import"]);
    expect(Object.keys(versions[0].data)).toEqual(["habits"]);
    const h = itemHistory(versions, library.data("habits"), "habits", "a");
    expect(h.map((x) => x.why)).toEqual(["now", "Before an import", "Before an import"]);
    expect(h[0].item).toMatchObject({ name: "Run far", streak: 3 });
    expect(h[1]).toMatchObject({ item: { name: "Run far" }, changed: ["streak"] });
    expect(h[2]).toMatchObject({ item: { name: "Run" }, changed: ["name"] });
    expect(itemHistory(versions, library.data("habits"), "habits", "b").map((x) => x.why)).toEqual(["now"]); // never changed
    expect(itemHistory(versions, library.data("habits"), "habits", "zzz")).toHaveLength(1);
    const v = (at: number, notes: unknown[]) => ({ at, why: "x", data: { notes } }), n = { id: "n", t: "1" };
    expect(itemHistory([v(3, []), v(2, [n]), v(1, [])], { notes: [n] }, "notes", "n").map((x) => !!x.deleted)).toEqual([false, true, false]); // deleted and put back is said; "deleted" before it was made is not
  });
});

describe("a restore after a replace", () => {
  it("asks again: the old app never gets what was allowed to the one that replaced it", () => {
    const asking = (p: UtopiaPackage): UtopiaPackage => ({ ...p, utopia: { ...p.utopia, permissions: ["camera"] } });
    library.install(asking(habits())); // asked, never allowed
    receive({ pkg: asking(other()) }, { app: "replace" });
    library.grant("habits");
    library.restore("habits", library.history("habits").find((k) => k.pkg.name === "Habits")!.at, true);
    expect([library.get("habits")!.name, library.granted("habits")]).toEqual(["Habits", false]);
  });
});
