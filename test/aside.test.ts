// What was set aside can be found and opened; only what is proven harmless comes back, and a locked app's content never leaves without its unlock.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh, disk } from "./dataloss/env";

const { library, read } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { backupText, restoreBackup } = await import("@utopia/device/backup");
const crdt = await import("@utopia/runtime/session/crdt");
const { asideList, asideText, bringBack } = await import("@utopia/device/aside");
const habits = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const rows = (t: string) => ({ habits: [{ id: "a", name: t }] });
const set = (k: string, v: string) => disk.store.set(k, v);
const bad = () => [...disk.store].filter(([k]) => k.startsWith("utopia:bad:"));
const locked = () => set("utopia:locks", JSON.stringify({ habits: { k: "x" } }));

beforeEach(() => { fresh(); library.install(habits()); library.save("habits", rows("now")); });

/** Every kind of stored key the code reads: each can be quarantined, so each can show up here. */
const KINDS = [...new Set(["packages", "src"].flatMap((root) => (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules") && !f.endsWith(".gen.ts"))
  .flatMap((f) => [...readFileSync(`${root}/${f}`, "utf8").matchAll(/["`](utopia:[A-Za-z][A-Za-z0-9_.]*:?)/g)].map((m) => m[1]))))].filter((k) => k !== "utopia:bad:");
const BACK = ["utopia:data:", "utopia:pinned", "utopia:folders", "utopia:apps"];

describe("only what is proven harmless comes back", () => {
  it("covers the locks, grants, signers, members and sync settings the code keeps", () => expect(KINDS.length).toBeGreaterThan(30));
  it.each(KINDS.filter((k) => !BACK.includes(k)))("%s can only be opened", (kind) => {
    const key = kind.endsWith(":") ? `${kind}habits` : kind;
    set(`utopia:bad:${key}`, '{"old":true}');
    const before = disk.store.get(key);
    const e = asideList().find((x) => x.key === key)!;
    expect(e.back).toBe(false);
    expect(() => bringBack(key)).toThrow(/only be opened/);
    expect(disk.store.get(key)).toBe(before);
  });
});

describe("what was set aside", () => {
  it("app data goes through the library, what it replaces is in History, and nothing new appears in the list", () => {
    set("utopia:bad:utopia:data:habits", JSON.stringify(rows("old")));
    let saved = 0;
    const off = library.onSave(() => void saved++);
    bringBack("utopia:data:habits");
    off();
    expect([library.data("habits"), saved, bad()]).toEqual([rows("old"), 1, []]);
    expect(library.history("habits")[0].data).toEqual(rows("now"));
  });
  it("bringing back twice puts the first value at its real place again", () => {
    set("utopia:pinned", "[]");
    set("utopia:bad:utopia:pinned", '["habits"]');
    bringBack("utopia:pinned");
    expect(library.pinned()).toEqual(["habits"]);
    const [again] = asideList();
    bringBack(again.key);
    expect(library.pinned()).toEqual([]);
    expect([...disk.store.keys()].filter((k) => k.startsWith("utopia:pinned#"))).toEqual([]);
    bringBack(asideList()[0].key);
    expect(library.pinned()).toEqual(["habits"]);
  });
  it("an old app list only adds apps that are here, never drops one", () => {
    set("utopia:bad:utopia:apps", '["gone"]');
    bringBack("utopia:apps");
    expect(library.ids()).toEqual(["habits"]);
  });
  it("says what can't be read, and leaves it", () => {
    set("utopia:pinned", "{half"); read("utopia:pinned", []);
    const [e] = asideList();
    expect(asideText(e.key)).toBe("{half");
    expect(() => bringBack(e.key)).toThrow(/can't be read/);
  });
  it("names the app, and the time where known", () => {
    set(`utopia:bad:utopia:data:habits#${Date.UTC(2026, 11, 20, 12)}`, "{}");
    set("utopia:backupSlot", backupText());
    expect(asideList().map((e) => e.title)).toEqual([expect.stringMatching(/^Habits: unreadable data, .*20/), expect.stringMatching(/^Automatic backup kept on this device, .*\d/)]);
  });
  it("doesn't read a second copy's checksum (12345e23) as a time", () => {
    set("utopia:bad:backup:habits#12345e23", JSON.stringify({ pkg: habits(), data: rows("x") }));
    expect(asideList().map((e) => e.title)).toEqual([expect.not.stringContaining("Invalid Date")]);
  });
  it("a locked app is neither shown, saved nor brought back without its unlock", () => {
    set("utopia:backupSlot", backupText());
    set("utopia:flowUndo", JSON.stringify([{ at: 5, flow: "Tidy", app: "habits", data: rows("secret") }]));
    set("utopia:bad:utopia:data:habits", JSON.stringify(rows("secret")));
    set("utopia:bad:utopia:syncBase", "{secret");
    set("utopia:bad:backup:habits", JSON.stringify({ pkg: habits(), data: rows("secret") }));
    locked();
    for (const e of asideList()) {
      expect(e.title).not.toMatch(/secret|now/);
      expect(() => asideText(e.key), e.key).toThrow(/Unlock Habits first/);
      if (e.back && e.key !== "slot") expect(() => bringBack(e.key), e.key).toThrow(/Unlock Habits first/);
    }
  });
  it("installs a left-out app once it passes, never granting it", () => {
    library.remove("habits");
    set("utopia:bad:backup:habits", JSON.stringify({ pkg: habits(), data: rows("kept") }));
    bringBack("backup:habits");
    expect([library.data("habits"), asideList()]).toEqual([rows("kept"), []]);
  });
  it("the automatic backup is handed back to be restored the usual way: nothing is written yet", () => {
    set("utopia:backupSlot", backupText());
    library.remove("habits");
    expect(Object.keys(bringBack("slot")!.apps)).toEqual(["habits"]);
    expect(library.ids()).toEqual([]);
  });
  it("the copy from before a change of device keys is found, and handed back to be restored the usual way", () => {
    const s = crdt.load();
    crdt.take(s, { ...library.snapshot(), data: { habits: rows("before the keys") } });
    crdt.edit(s, { data: { habits: rows("before the keys") } }, { data: { habits: { habits: [...rows("before the keys").habits, { id: "b", name: "gone since" }] } } });
    set("utopia:crdt:beforeKeys", JSON.stringify(s.getMergeableContent()));
    const e = asideList().find((x) => x.key === "beforeKeys")!;
    expect(e).toMatchObject({ back: true });
    expect(e.title).toMatch(/before your device keys changed, .*20\d\d/);
    expect(JSON.parse(asideText("beforeKeys")).data.habits.habits).toHaveLength(2);
    const b = bringBack("beforeKeys")!;
    expect(library.data("habits")).toEqual(rows("now")); // nothing is written yet
    restoreBackup(b, "merge");
    expect(library.data("habits")!.habits).toEqual(expect.arrayContaining([{ id: "a", name: "now" }, { id: "b", name: "gone since" }])); // yours stay, what you lack comes back
    expect(library.conflicts()).toEqual(expect.arrayContaining([expect.objectContaining({ keep: "now", other: "before the keys" })]));
    expect(disk.store.has("utopia:crdt:beforeKeys")).toBe(true);
    locked();
    expect(() => asideText("beforeKeys")).toThrow(/Unlock/);
  });
  it("brings back what a failed workflow replaced, with today's kept in History", () => {
    set("utopia:flowUndo", JSON.stringify([{ at: 5, flow: "Tidy", app: "habits", data: rows("before") }]));
    bringBack(asideList()[0].key);
    expect(library.data("habits")).toEqual(rows("before"));
    expect(library.history("habits")[0].data).toEqual(rows("now"));
    expect(asideList()).toEqual([]);
  });
});
