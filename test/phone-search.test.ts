// ADR 0169: an app's items in the system search. Off until the person turns it on for that app; every way an item leaves the app takes it
// out of the system's index; never a locked app or a secret. The index here is a fake: the native side is Core Spotlight.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fresh } from "./dataloss/env";
import type { OSItem } from "@utopia/runtime/search";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const opened: string[] = [];
vi.doMock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: { openURL: async (u: string) => void opened.push(u) }, Share: {} }));
vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
const { Platform } = await import("react-native");
const { library } = await import("@utopia/device/device");
const { removeApp, resetData } = await import("@utopia/device/undo");
const { relock } = await import("@utopia/sync/applock");
const { parsePackage } = await import("@utopia/runtime/package");
const { registerOSIndexer, phoneFind } = await import("@utopia/sync/osSearch");
const { saveMode, enterMode, leaveMode } = await import("@utopia/device/modes");
const { setPhoneFind, startPhoneSearch, syncPhoneSearch, openFound } = await import("@utopia/native/phoneSearch");
const { keygen, sign } = await import("@utopia/spec/sign"), { dropRules, setHeld, takeRules } = await import("@utopia/net/manage");
library.syncSoon = (() => undefined) as never;

let index: OSItem[] = [], writes = 0, fails = false, stop = () => {};
const titles = () => index.map((i) => i.title).sort();
const soon = (want: string[]) => vi.waitFor(() => expect(titles()).toEqual([...want].sort()), { timeout: 4000 });
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const add = (id: string, data: Record<string, unknown>) => (library.install(app(id)), library.save(id, data as never), library.grant(id));

beforeEach(() => {
  fresh(); relock(); index = []; writes = 0; fails = false; opened.length = 0;
  registerOSIndexer({ set: async (items) => { if (fails) throw new Error("index refused"); writes++; index = items; } });
  add("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Swim" }] });
  add("notes", { notes: [{ id: "n1", title: "Passport photos" }] });
  stop = startPhoneSearch();
});
afterEach(() => (stop(), registerOSIndexer(null)));

describe("off until turned on", () => {
  it("hands nothing to the system, whatever changes", async () => {
    library.save("notes", { notes: [{ id: "n2", title: "Tax forms" }] });
    await syncPhoneSearch();
    expect(writes).toBe(0);
    expect(phoneFind()).toEqual({ on: [] });
  });
  it("is on for that app only", async () => {
    await setPhoneFind("habits", true);
    expect(titles()).toEqual(["Run", "Swim"]);
    expect(index.map((i) => i.url)).toContain("utopia://app/habits?item=a");
    library.save("notes", { notes: [{ id: "n2", title: "Tax forms" }] });
    await syncPhoneSearch();
    expect(titles()).toEqual(["Run", "Swim"]);
  });
  it("says nothing when the app isn't allowed", async () => {
    library.revoke("habits");
    await setPhoneFind("habits", true);
    expect(index).toEqual([]);
  });
});

describe("each way an item leaves", () => {
  beforeEach(async () => { await setPhoneFind("habits", true); await setPhoneFind("notes", true); await soon(["Run", "Swim", "Passport photos"]); });
  const rest = ["Passport photos"];
  it("switched off", async () => { await setPhoneFind("habits", false); await soon(rest); });
  it("every switch off leaves nothing behind, and no key", async () => {
    await setPhoneFind("habits", false); await setPhoneFind("notes", false); await soon([]);
    expect(localStorage.getItem("utopia:phonefind")).toBeNull();
  });
  it("a row deleted", async () => { library.save("habits", { habits: [{ id: "a", name: "Run" }] }); await soon(["Run", ...rest]); });
  it("the app's data reset", async () => { resetData("habits"); await soon(rest); });
  it("access revoked", async () => { library.revoke("habits"); await soon(rest); });
  it("the app removed, and its switch with it", async () => {
    const undo = removeApp("habits");
    await soon(rest);
    expect(phoneFind().on).toEqual(["notes"]);
    undo();
    await syncPhoneSearch();
    expect(titles()).toEqual(rest);
  });
  it("the app locked: out, open or shut", async () => {
    (Platform as { OS: string }).OS = "ios"; // the device's own check is the mock above
    try { await library.setLock("habits", true); } finally { (Platform as { OS: string }).OS = "web"; }
    await soon(rest);
    await setPhoneFind("habits", true);
    expect(titles()).toEqual(rest);
  });
  it("a version from History brought back", async () => {
    library.keep("habits", "test");
    library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Swim" }, { id: "c", name: "Box" }] });
    await soon(["Run", "Swim", "Box", ...rest]);
    library.restore("habits", library.history("habits")[0]!.at);
    await soon(["Run", "Swim", ...rest]);
  });
  it("a sync that takes rows away", async () => {
    const s = library.snapshot();
    library.apply({ ...s, data: { ...s.data, habits: { habits: [{ id: "b", name: "Swim" }] } } });
    await soon(["Swim", ...rest]);
  });
  it("a mode that hides the app", async () => {
    saveMode({ id: "work", name: "Work", icon: "w", apps: ["notes"] });
    await enterMode("work", "you", async () => ({ ok: true, text: "" }));
    await soon(rest);
    await leaveMode(undefined, async () => ({ ok: true, text: "" }));
    await soon(["Run", "Swim", ...rest]);
  });
});

describe("what never goes in", () => {
  it("fields that are named like secrets, or look like keys and share links", async () => {
    library.save("notes", { notes: [
      { id: "1", title: "Bank", password: "hunter2", pinCode: "4321" },
      { id: "2", token: "abc123def", apiKey: "zzz" },
      { id: "3", title: "Key is sk-abcdefghijklmnopqrstuvwx" },
      { id: "4", title: "Join utopia://share#abcdef" },
    ], passwords: [{ id: "p", title: "Router" }] });
    await setPhoneFind("notes", true);
    expect(titles()).toContain("Bank");
    expect(JSON.stringify(index)).not.toMatch(/hunter2|4321|abc123def|zzz|sk-abc|abcdef|Router/);
  });
  it("is bounded for a huge app: the newest 1,000 of 10,000 rows", async () => {
    library.save("notes", { notes: Array.from({ length: 10_000 }, (_, i) => ({ id: `r${i}`, title: `Row ${i} ${"x".repeat(500)}` })) });
    await setPhoneFind("notes", true);
    expect(index).toHaveLength(1000);
    expect(index.some((i) => i.url.endsWith("item=r9999"))).toBe(true);
    expect(index.some((i) => i.url.endsWith("item=r0"))).toBe(false);
    expect(Math.max(...index.map((i) => i.title.length))).toBeLessThanOrEqual(120);
  });
});

describe("the system side", () => {
  it("writes only when what it should hold changes, and again at each start", async () => {
    await setPhoneFind("habits", true);
    await syncPhoneSearch(); await syncPhoneSearch();
    expect(writes).toBe(1);
    stop(); stop = startPhoneSearch(); // the system may have dropped them meanwhile
    await vi.waitFor(() => expect(writes).toBe(2));
  });
  it("tries again after a refused write, so a removal isn't forgotten", async () => {
    await setPhoneFind("habits", true);
    fails = true;
    await setPhoneFind("habits", false);
    expect(titles()).toEqual(["Run", "Swim"]);
    expect(localStorage.getItem("utopia:phonefind")).not.toBeNull();
    fails = false;
    await syncPhoneSearch();
    expect(index).toEqual([]);
  });
  it("opens a result through the app's link, and nothing else", () => {
    openFound("utopia://app/habits?item=gone"); // a stale row: its app's screen, with the checks every link gets
    openFound("utopia://voice/run?app=shell&action=clear_all_data");
    openFound("https://example.com/");
    openFound(null);
    expect(opened).toEqual(["utopia://app/habits?item=gone"]);
  });
});

it("an app closed by this device's manager leaves the phone's search at once, a device locked as lost shows none; both come back (ADR 0172)", async () => {
  const boss = keygen();
  await setPhoneFind("habits", true);
  expect(titles()).toEqual(["Run", "Swim"]);
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: [], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "all" as const, apps: ["notes"] } }, boss.secret), boss.key, "me")).toBe("");
  await soon([]);
  dropRules("shop");
  await soon(["Run", "Swim"]);
  expect(setHeld({ by: "My Mac", at: 1 })).toBe(true);
  await soon([]);
  setHeld(null);
  await soon(["Run", "Swim"]);
});
