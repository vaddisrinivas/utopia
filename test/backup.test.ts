// Backup: export everything, wipe, import: the same library; and no secret ever in the file.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { makeBackup, parseBackup, preview, restoreBackup, backupName } = await import("@utopia/device/backup");
const { folders, newFolder } = await import("@utopia/device/home");

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const mine = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] };
const wipe = () => library.ids().forEach(library.remove);
const state = () => ({ ids: library.ids(), apps: library.all(), data: library.ids().map((id) => library.data(id)), grants: library.ids().map(library.granted), pinned: library.pinned(), home: store.get("utopia:home") });

beforeEach(() => {
  store.clear();
  secrets.clear();
  library.install(app("habits"));
  library.install(app("bird-sightings"));
  library.save("habits", mine);
  library.grant("habits");
  library.pin("bird-sightings");
  store.set("utopia:home", "index");
});

describe("backup", () => {
  it("names the file by date", () => expect(backupName(new Date(2026, 11, 7))).toBe("utopia-backup-2026-12-07.json"));

  it("export, wipe, import (replace): the same library", () => {
    const before = state(), file = JSON.stringify(makeBackup());
    wipe();
    store.delete("utopia:pinned");
    store.delete("utopia:home");
    expect(library.ids()).toEqual([]);
    restoreBackup(parseBackup(file), "replace");
    const asks = library.ids().map((id) => !!(library.get(id)!.utopia.permissions?.length || library.get(id)!.utopia.uses?.length));
    expect(state()).toEqual({ ...before, grants: before.grants.map((g, i) => g && !asks[i]) }); // consent is per device: an app with permissions asks again
    expect(asks).toContain(true);
  });

  it("round-trips byte for byte: apps, data and order export the same after a wipe and restore", () => {
    const bytes = (b: ReturnType<typeof makeBackup>) => JSON.stringify({ order: b.order, apps: b.apps, data: b.data, pinned: b.pinned });
    const file = JSON.stringify(makeBackup()), before = bytes(JSON.parse(file));
    wipe();
    restoreBackup(parseBackup(file), "replace");
    expect(bytes(makeBackup())).toBe(before); // consent is the one thing that isn't carried: it is asked again per device (above)
  });

  it("merge keeps what you have, adds what's missing, and mine wins a clash", () => {
    const file = parseBackup(JSON.stringify(makeBackup()));
    library.remove("bird-sightings");
    library.save("habits", { habits: [{ id: "a", name: "Run far" }, { id: "z", name: "Swim" }] });
    expect(preview(file)).toMatchObject({ apps: 2, fresh: 1 });
    restoreBackup(file, "merge");
    expect(library.ids().sort()).toEqual(["bird-sightings", "habits"]);
    const names = (library.data("habits")!.habits as { id: string; name: string }[]).map((h) => `${h.id}:${h.name}`).sort();
    expect(names).toEqual(["a:Run far", "b:Read", "z:Swim"]); // b came from the backup, a stays mine
  });

  it("replace drops apps and data the backup lacks, and keeps each app in History first", () => {
    const file = parseBackup(JSON.stringify(makeBackup()));
    library.install(app("notes"));
    library.save("notes", { notes: [{ id: "n", text: "x" }] });
    library.save("habits", { habits: [] });
    restoreBackup(file, "replace");
    expect(library.ids().sort()).toEqual(["bird-sightings", "habits"]);
    expect(library.data("habits")).toEqual(mine);
    expect(library.history("habits")[0]).toMatchObject({ why: "Before an import", data: { habits: [] } });
    expect(library.history("notes")[0]).toMatchObject({ why: "Before an import" }); // survives the removal
  });

  it("never holds a secret in the clear, the sync code, History or sync bookkeeping: no secret rides in the file, sealed or not (the secrets decision (ADR 0108))", () => {
    secrets.set("key", "sk-ant-SECRET-KEY");
    secrets.set("sync", JSON.stringify({ relay: "https://relay.example", code: "SECRET-SYNC-CODE" }));
    secrets.set("dav", JSON.stringify({ url: "https://dav.example/", user: "u", pass: "SECRET-DAV-PASS" }));
    library.install({ ...app("habits"), description: "v2" });
    const text = JSON.stringify(makeBackup());
    for (const s of ["SECRET-KEY", "SECRET-SYNC-CODE", "SECRET-DAV-PASS", "relay.example", "dav.example"]) expect(text).not.toContain(s);
    expect(Object.keys(makeBackup()).sort()).toEqual(["apps", "at", "data", "folders", "grants", "home", "order", "pinned", "utopia", "v"]); // no `vault`: keys and logins stay on the device
    expect(text).not.toContain("Before an update");
  });

  it("carries home folders: replace brings them back, merge keeps yours and adds the rest; an older file without them still imports", () => {
    const daily = newFolder("Daily", "habits"), file = JSON.stringify(makeBackup()), shape = () => folders().map((f) => [f.name, f.apps]);
    wipe();
    store.delete("utopia:folders");
    restoreBackup(parseBackup(file), "replace");
    expect(folders()).toEqual([{ id: daily, name: "Daily", apps: ["habits"] }]);
    const theirs = { ...JSON.parse(file), folders: [{ id: "b", name: "Birds", apps: ["bird-sightings", "habits", "not-in-backup"] }, { id: daily, name: "Renamed", apps: [] }] };
    restoreBackup(parseBackup(JSON.stringify(theirs)), "merge");
    expect(shape()).toEqual([["Daily", ["habits"]], ["Birds", ["bird-sightings"]]]); // Habits stays in your folder
    const { folders: _, ...old } = JSON.parse(file);
    expect(parseBackup(JSON.stringify(old)).folders).toEqual([]);
    restoreBackup(parseBackup(JSON.stringify(old)), "merge");
    expect(shape()).toHaveLength(2);
    restoreBackup(parseBackup(JSON.stringify(old)), "replace"); // the library becomes the backup: no folders
    expect(folders()).toEqual([]);
    expect(library.ids().sort()).toEqual(["bird-sightings", "habits"]);
  });

  it("refuses a file that isn't a backup, or an app changed after signing", () => {
    expect(() => parseBackup("nope")).toThrow("isn't a Utopia backup");
    expect(() => parseBackup(JSON.stringify({ utopia: "backup", v: 2 }))).toThrow("isn't a Utopia backup");
    const b = makeBackup();
    b.apps.habits = { ...sign(b.apps.habits, keygen().secret), description: "changed" } as UtopiaPackage;
    expect(() => parseBackup(JSON.stringify(b))).toThrow("changed after it was signed");
  });

  it("Replace can't move an app to another publisher, and changes nothing when it refuses", () => {
    const pub = keygen(), other = keygen();
    library.install(sign(app("tip-jar"), pub.secret) as UtopiaPackage);
    expect(library.signer("tip-jar")).toBeTruthy();
    const b = parseBackup(JSON.stringify(makeBackup()));
    b.apps["tip-jar"] = sign({ ...app("tip-jar"), description: "someone else's" }, other.secret) as UtopiaPackage;
    const before = state();
    expect(() => restoreBackup(b, "replace")).toThrow("isn't from the publisher");
    expect(state()).toEqual(before);
  });
});
