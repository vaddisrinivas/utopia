// @vitest-environment jsdom
// An app's own keys (packages/util/keys.ts, ADR 0161): what ends with the app, what a copy or a successor takes along, what comes back with it.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { newShare, shareText } from "@utopia/runtime/session/shared";
import { APP_KEYS, appKeys, big, DEVICE_KEYS, rescued } from "@utopia/util/keys";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const { library } = await import("@utopia/device/device");
const { removeApp } = await import("@utopia/device/undo");
const { eraseKeys } = await import("@utopia/sync/devicesync");
const { links, perms, checkNative } = await import("@utopia/runtime/perms");
const { parked, resumeOf, saveResume } = await import("@utopia/device/resume");
const { ask, asked } = await import("@utopia/runner/schedule");

const app = (over: Partial<UtopiaPackage["utopia"]> = {}, name = "Habits"): UtopiaPackage => { const p = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))); return { ...p, name, utopia: { ...p.utopia, ...over } }; };
const choices = (id: string) => ({ granted: library.granted(id), flows: library.flows(id), denied: perms.denied(id), off: links.off(id), opens: Object.values(library.opens(id)), used: perms.week(id), stack: resumeOf(id)?.stack, note: resumeOf(id)?.note });
beforeEach(() => {
  localStorage.clear();
  library.install(app());
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  library.grant("habits");
  library.setFlows("habits", true);
  library.opened("habits");
  perms.allow("habits", "location", false);
  links.set("habits", "money/expenses", false);
  checkNative("habits", "notify");
  saveResume("habits", ["home", "edit"], "half done");
  ask("habits", { run: "add", every: "day", at: "07:00" });
});
const mine = () => ({ granted: true, flows: true, denied: ["location"], off: ["money/expenses"], opens: [1], used: { notify: 1 }, stack: ["home", "edit"], note: "half done" });

describe("a permission the person switched off stays off", () => {
  it("when the app comes back from Recently removed, with everything else they chose", () => {
    const before = choices("habits");
    expect(before).toEqual(mine());
    library.remove("habits");
    library.untrash(library.trash()[0].at);
    expect(choices("habits")).toEqual(before);
    expect(asked("habits")).toHaveLength(1);
  });
  it("when Undo brings it back after the list was emptied", () => {
    const undo = removeApp("habits");
    library.emptyTrash();
    undo();
    expect(choices("habits")).toEqual(mine());
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: "Run" }] });
  });
  it("when another app of the same publisher takes over", () => {
    library.install(app({ id: "routines", replaces: ["habits"] }, "Routines"), undefined, true);
    expect(library.granted("routines")).toBe(true);
    expect(perms.denied("routines")).toEqual(["location"]);
    expect(links.off("routines")).toEqual(["money/expenses"]);
  });
  it("when that app was here already, with switches of its own and no consent yet", () => {
    library.install(app({ id: "routines" }, "Routines"));
    library.revoke("routines");
    perms.allow("routines", "camera", false);
    library.install(app({ id: "routines", replaces: ["habits"] }, "Routines 2"), undefined, true);
    expect(library.granted("routines")).toBe(true);
    expect(perms.denied("routines").sort()).toEqual(["camera", "location"]);
  });
  it.each(["{\"cut", "null", "{}", "[1]"])("when the list of them can't be read (%s): everything is off until switched on again, one by one", (bad) => {
    for (const k of appKeys("limits")) localStorage.setItem(`utopia:${k}:habits`, bad);
    expect([perms.isDenied("habits", "location"), perms.isDenied("habits", "camera"), links.isOff("habits", "a/b")]).toEqual([true, true, true]);
    expect(checkNative("habits", "notify")).toMatch(/may not use/);
    perms.allow("habits", "camera", true); links.set("habits", "a/b", true);
    expect([perms.isDenied("habits", "camera"), perms.isDenied("habits", "location"), links.isOff("habits", "a/b"), links.isOff("habits", "c/d")]).toEqual([false, true, false, true]);
    perms.allow("habits", "camera", false);
    expect(perms.isDenied("habits", "camera")).toBe(true);
  });
  it("when that list can't be read and a successor or a copy takes the app's consent", () => {
    localStorage.setItem("utopia:deny:habits", "{cut");
    library.install(app({ id: "routines" }, "Routines"));
    library.revoke("routines");
    perms.allow("routines", "camera", false);
    library.install(app({ id: "routines", replaces: ["habits"] }, "Routines 2"), undefined, true);
    expect([library.granted("routines"), perms.isDenied("routines", "location"), perms.isDenied("routines", "camera")]).toEqual([true, true, true]);
  });
  it("on the copy kept beside a share, and on the app when the share can't be joined", async () => {
    const invite = shareText(newShare("http://127.0.0.1:9", "habits"));
    const spy = vi.spyOn(library, "syncShared").mockImplementation(async () => (library.install(app({}, "Theirs")), true));
    await library.join(invite, "b", "aside");
    expect([library.granted("habits-2"), perms.denied("habits-2")]).toEqual([true, ["location"]]);
    expect(choices("habits")).toMatchObject({ granted: false, denied: [], off: [], opens: [] }); // theirs starts as new
    library.setShare("habits", null);
    library.remove("habits-2");
    spy.mockImplementation(async () => { throw new Error("offline"); });
    perms.allow("habits", "camera", false);
    await expect(library.join(invite, "b", "aside")).rejects.toThrow("offline");
    expect(perms.denied("habits")).toEqual(["camera"]);
    spy.mockRestore();
  });
});

it("a different app on a removed app's id inherits nothing", () => {
  library.remove("habits");
  library.install(app({}, "Someone else's"));
  expect(choices("habits")).toEqual({ granted: false, flows: false, denied: [], off: [], opens: [], used: {}, stack: undefined, note: undefined });
  expect(parked()).toEqual([]);
  expect(asked("habits")).toEqual([]); // the background runs the other one asked for
});

describe("an app removed by 2.8.7, whose entry doesn't say what was switched off, asks again", () => {
  const data = { habits: [{ id: "a", name: "Run" }] };
  /** The stored entries as 2.8.7 wrote them. */
  const old = () => localStorage.setItem("utopia:trash", JSON.stringify(library.trash().map(({ id, at, pkg, data, history, granted, flows }) => ({ id, at, pkg, data, history, granted, ...(flows && { flows }) }))));
  const back = () => { library.remove("habits"); old(); expect(library.trash()[0].granted).toBe(true); library.untrash(library.trash()[0].at); };
  const asks = (id = "habits") => { expect(library.granted(id)).toBe(false); expect(library.data(id)).toEqual(data); };
  it("from Recently removed, with its data and History", () => {
    library.keep("habits", "Before a change");
    back();
    asks();
    expect(library.history("habits").map((k) => k.why)).toEqual(["Before a change"]);
    expect(library.flows("habits")).toBe(true); // the workflow switch was stored, so it is known
    expect(library.trash()).toEqual([]);
  });
  it("by Undo", () => { const undo = removeApp("habits"); old(); undo(); asks(); });
  it("and a version from History doesn't bring the consent", () => {
    library.keep("habits", "Before a change");
    back();
    library.restore("habits", library.history("habits")[0].at, true);
    asks();
  });
  it("nor does the app that takes over from it", () => {
    back();
    library.install(app({ id: "routines", replaces: ["habits"] }, "Routines"), undefined, true);
    asks("routines");
  });
  it("nor the copy kept beside a share, nor the app when the share can't be joined", async () => {
    back();
    const invite = shareText(newShare("http://127.0.0.1:9", "habits")), spy = vi.spyOn(library, "syncShared").mockImplementation(async () => { old(); throw new Error("offline"); });
    await expect(library.join(invite, "b", "aside")).rejects.toThrow("offline");
    asks();
    spy.mockImplementation(async () => (library.install(app({}, "Theirs")), true));
    await library.join(invite, "b", "aside");
    asks("habits-2");
    spy.mockRestore();
  });
  it("nor the app put back after a share failed, when only its entry is old", async () => {
    const spy = vi.spyOn(library, "syncShared").mockImplementation(async () => { old(); throw new Error("offline"); });
    await expect(library.join(shareText(newShare("http://127.0.0.1:9", "habits")), "b", "aside")).rejects.toThrow("offline");
    asks();
    spy.mockRestore();
  });
  it("but an entry that says nothing was switched off keeps the consent", () => {
    localStorage.clear();
    library.install(app());
    library.grant("habits"); // no other key of its own
    library.remove("habits");
    expect(library.trash()[0].keys).toEqual({});
    library.untrash(library.trash()[0].at);
    expect(library.granted("habits")).toBe(true);
  });
});

it("which keys live in IndexedDB on the web, and which a start without it sets aside", () => {
  const all = ["pkg:x", "data:x", "history:x", "gamefiles:x", "trash", "repo", "syncBase", "crdt", "folderBase", "inbox", "conflicts", "gone"].map((k) => `utopia:${k}`);
  expect([...all, ...all.map((k) => `utopia:bad:${k}`)].filter((k) => !big(k))).toEqual([]);
  expect(["utopia:lang", "utopia:pinned", "utopia:grant:x", "utopia:trash:x", "utopia:datax"].filter(big)).toEqual([]);
  expect(all.filter(rescued)).toEqual(["utopia:pkg:x", "utopia:data:x", "utopia:history:x", "utopia:trash"]);
});

it("every key with something behind its name is in one of the two tables, and so is every key about sealing", () => {
  const used = new Set<string>(), sealing = ["devicesync", "devicekeys", "hold", "sealed", "reseal"].map((f) => `packages/sync/${f}.ts`), library = ["crdt", "folderAt", "deviceKeysAt"]; // not about the keys: the library itself, two times
  for (const dir of ["packages", "src"]) for (const f of readdirSync(dir, { recursive: true }) as string[])
    if (/\.tsx?$/.test(f) && !/\.gen\.|node_modules/.test(f)) for (const m of readFileSync(`${dir}/${f}`, "utf8").matchAll(sealing.includes(`${dir}/${f}`) ? /["`]utopia:(\w+)(?=["`:])/g : /`utopia:(\w+):\$\{/g)) used.add(m[1]);
  expect(used.size).toBeGreaterThan(20);
  expect([...used].filter((k) => !(k in APP_KEYS) && !(k in DEVICE_KEYS) && !library.includes(k))).toEqual([]);
  expect(Object.keys(DEVICE_KEYS).filter((k) => k in APP_KEYS)).toEqual([]);
});
it("what goes with this device's keys when they are erased, and nothing else", () => {
  const gone = ["heldChanges", "heldWait", "heldWrote", "recoveryNote:drive", "reseal:drive", "storeMode:drive", "storeWatch:drive", "startOver", "startOverCopy", "startOverOwn", "oldCopy"], stay = ["overSort", "heldChangesX", "storePlain", "data:reseal", "crdt", "locks"];
  for (const k of [...gone, ...stay]) localStorage.setItem(`utopia:${k}`, "1");
  eraseKeys();
  expect([...gone, ...stay].filter((k) => localStorage.getItem(`utopia:${k}`))).toEqual(stay);
});
