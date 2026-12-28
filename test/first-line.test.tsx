// @vitest-environment jsdom
// The first ten minutes: Start fresh leaves one line on Home (bring data in, pick apps, connect a device); each part goes once done, the line goes when closed, and nobody who was here before ever sees it.
// Import tells where a file came from; Pair on the first device turns sync on there too.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let picked: Uint8Array | null = null, name = "";
vi.doMock("@utopia/sync/store", async (o) => ({ ...(await o<object>()), forgetFolder: async () => undefined })); // no folder here, and no IndexedDB to ask
vi.doMock("@utopia/sync/files", async (o) => ({ ...(await o<object>()), pickBytes: async (_: string[], named?: (n: string) => void) => (named?.(name), picked), pickText: async () => { throw new Error("asked for the file twice"); } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const out = vi.fn(); // nothing in this file may reach a relay
vi.stubGlobal("fetch", async () => { out(); throw new Error("offline"); });
vi.stubGlobal("WebSocket", class { constructor() { out(); throw new Error("offline"); } });

const { library } = await import("@utopia/device/device");
const { starterIds } = await import("@utopia/device/bundle");
const { SysApp } = await import("../src/shell/sys");
const { SYSTEM } = await import("../src/shell/sys/registry");
const { parseCsvRows } = await import("@utopia/runtime/formats/csv");
const { sourceOf } = await import("../src/shell/sys/importTell");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const OFFERS = ["Bring your data in", "Pick apps", "Connect a device"];
const shown = () => OFFERS.filter((name) => screen.queryByRole("button", { name }));
const home = async () => { cleanup(); render(<SysApp id="start" />); await screen.findByText("Edit Home"); return shown(); };
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const startFresh = async () => { cleanup(); render(<SysApp id="intro" />); await screen.findByText("Start fresh"); await tap("Start fresh"); };
/** Another device of the same person has synced with this one: what it wrote is here. */
const joined = (name: string) => {
  const here = [...disk];
  disk.clear();
  disk.set("utopia:deviceId", `id-of-${name}`);
  const theirs = structuredClone(library.nearWire());
  disk.clear();
  here.forEach(([k, v]) => disk.set(k, v));
  library.nearTake(theirs);
};
beforeEach(() => { disk.clear(); library.setSync(null); push.mockClear(); starterIds().forEach((id) => library.install(load(id), undefined, true)); });
afterEach(cleanup);

describe("the line for a new person", () => {
  it("a first run brings three apps", () => expect(starterIds()).toEqual(["notes", "my-day", "habits"]));
  it("comes after Start fresh, and each part opens the screen that is there", async () => {
    expect(await home()).toEqual([]); // not before the welcome is answered
    await startFresh();
    expect(await home()).toEqual(OFFERS);
    for (const [name, to] of [["Bring your data in", "/settings/import"], ["Pick apps", "/discover"], ["Connect a device", "/settings/storage?only=relay"]]) { await tap(name); expect(push).toHaveBeenLastCalledWith(to); }
    expect(await home()).toEqual(OFFERS); // looking isn't doing
    expect(getComputedStyle(screen.getByRole("button", { name: "Pick apps" }).parentElement!).flexWrap).toBe("wrap"); // on a narrow phone the third goes to a second line
  });
  it("Close ends it for good, also after the welcome is shown again", async () => {
    await startFresh();
    await home();
    await tap("Close");
    expect(shown()).toEqual([]);
    await startFresh();
    expect(await home()).toEqual([]);
  });
  it("a part that is done goes and stays gone; with all done nothing is left", async () => {
    await startFresh();
    library.install(load("money"), undefined, true);
    expect(await home()).toEqual(["Bring your data in", "Connect a device"]);
    library.remove("money");
    expect(await home()).toEqual(["Bring your data in", "Connect a device"]);
    library.keep("notes", "Before an import");
    library.setSync({ relay: "nostr", code: library.vaultCode() });
    expect(await home()).toEqual(["Connect a device"]); // sync on alone connects nothing
    joined("Phone");
    expect(await home()).toEqual([]);
    expect(disk.has("utopia:first")).toBe(false);
  });
  it("is never there for a person who was here before", async () => {
    disk.set("utopia:intro", "1");
    expect(await home()).toEqual([]);
    await startFresh(); // Settings, Help, Show the intro
    expect(await home()).toEqual([]);
    disk.delete("utopia:intro"); // from before the welcome was made, with something of their own
    library.save("habits", { habits: [{ id: "mine", name: "Run" }] });
    await startFresh();
    expect(await home()).toEqual([]);
  });
});

describe("a file says where it came from", () => {
  const as = (t: string) => sourceOf(strToU8(t));
  it.each([
    ["todoist", "TYPE,CONTENT,DESCRIPTION,PRIORITY\ntask,Buy milk,,4\n"], ["todoist", '{"items":[{"id":"1","content":"Buy milk","added_at":"2026-01-01"}]}'],
    ["keep", '{"title":"Hi","textContent":"x","userEditedTimestampUsec":1}'], ["notion", "# Trip\n\nPack"], ["csv", "\uFEFFName,Status\nTrip,Open\n"],
    ["ticktick", '"Date: 2026"\n"Version: 7"\n"Folder Name","List Name","Title"\n'], ["ynab", '"Account","Flag","Date","Payee","Memo","Outflow","Inflow"\n'], ["trello", '{"name":"B","cards":[{"id":"1","idBoard":"2"}]}'],
    ["things", '[{"type":"to-do","attributes":{"title":"x"}}]'], ["ical", "BEGIN:VCALENDAR\n"], ["vcard", "BEGIN:VCARD\n"], ["markdown", "---\ntitle: x\n---\n"], ["goodreads", "Book Id,Title\n1,x\n"],
  ])("%s", (id, text) => expect(as(text)).toBe(id));
  it("a ZIP by the names in it; what can't be told is not guessed", () => {
    expect(sourceOf(zipSync({ "Trip 0123456789abcdef0123456789abcdef.md": strToU8("# Trip") }))).toBe("notion");
    expect(sourceOf(zipSync({ "Export-1-Part-1.zip": strToU8("PK") }))).toBe("notion");
    expect(sourceOf(zipSync({ "Trip.md": strToU8("# Trip") }))).toBe("zip"); // no ids in the names: anybody's
    expect(sourceOf(zipSync({ "collection.anki2": strToU8("x") }))).toBe("apkg");
    expect(sourceOf(zipSync({ "word/document.xml": strToU8("<x/>") }))).toBeUndefined();
    expect([as("just some words"), sourceOf(new Uint8Array([0x89, 0x50, 0, 0, 1])), as('{"a":1}')]).toEqual([undefined, undefined, undefined]);
  });
  it("a table with semicolons or tabs is one, and a file named .csv also with one column; its columns are read apart", () => {
    expect([as("Name;Amount\nMilk;2,50\n"), as("Name\tAmount\nMilk\t2\n"), as('"Name, full","Amount"\n"Milk",2\n')]).toEqual(["csv", "csv", "csv"]);
    expect([sourceOf(strToU8("Name\nMilk\n"), "list.CSV"), as("Name\nMilk\n")]).toEqual(["csv", undefined]);
    expect(parseCsvRows("Name;Amount\nMilk;2,50\n")).toEqual([{ Name: "Milk", Amount: "2,50" }]);
    expect(parseCsvRows("Name\tAmount\nMilk\t2\n")).toEqual([{ Name: "Milk", Amount: "2" }]);
    expect(parseCsvRows('"a;b;c",Amount\nMilk,2\n')).toEqual([{ "a;b;c": "Milk", Amount: "2" }]);
  });
  it("where the signs are weak it asks: a note with a comma, a saved web page, any list with an identifier", () => {
    expect([as("Hi Bob, thanks for coming\nSee you, soon\n"), as("Milk, eggs\nBread\n"), as("<!doctype html><html><body>news</body></html>"), as('[{"identifier":"x","v":1}]')]).toEqual([undefined, undefined, undefined, undefined]);
    expect(as('[{"identifier":"ENG-12","title":"Fix"}]')).toBe("linear");
  });
  const sys = SYSTEM.import, state = () => sys.state!({}) as unknown as { from: { title: string }[]; err: { text: string }[]; sources: unknown[]; preview: unknown[] };
  it("the screen offers the file first, until one is read", async () => {
    render(<SysApp id="import" />);
    picked = strToU8("TYPE,CONTENT\ntask,Buy milk\n");
    await tap("Pick a file");
    expect(await screen.findByText("From Todoist")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick a file" })).toBeNull();
  });
  it("is picked once, with no question about the app it is from", async () => {
    await sys.run!("import.reset", {});
    picked = strToU8("TYPE,CONTENT\ntask,Buy milk\n");
    await sys.run!("import.any", {});
    expect(state()).toMatchObject({ from: [{ title: "From Todoist" }], err: [], sources: [] });
    await sys.run!("import.app", { id: "habits" });
    await sys.run!("import.sure", { on: true });
    expect(JSON.stringify(state().preview)).not.toContain("**"); // shown as text, so its marks would show too
    await sys.run!("import.run", { how: "append" });
    expect(JSON.stringify(library.data("habits"))).toContain("Buy milk");
  });
  it("one that can't be told is kept for the source the person taps, and forgotten on leaving", async () => {
    await sys.run!("import.reset", {});
    picked = strToU8("Shopping\nmilk");
    await sys.run!("import.any", {});
    expect(state().err[0].text).toContain("Tap it in the list");
    await sys.run!("import.pick", { id: "apple" }); // a second ask for the file would throw
    expect(state().from).toMatchObject([{ title: "From Apple Notes" }]);
    await sys.run!("import.reset", {});
    await sys.run!("import.any", {});
    await sys.run!("import.reset", {});
    await sys.run!("import.pick", { id: "apple" });
    expect(state().err[0].text).toContain("asked for the file twice");
  });
});

describe("a picked file that waits for its source", () => {
  const run = (op: string, a = {}) => SYSTEM.import.run!(`import.${op}`, a), now = () => SYSTEM.import.state!({}) as unknown as { from: { title: string }[]; err: { text: string }[] };
  beforeEach(async () => { await run("reset"); picked = strToU8("Shopping\nmilk"); await run("any"); });
  it("is still there after a tap on a source that can't read it", async () => {
    await run("pick", { id: "keep" });
    expect(now()).toMatchObject({ from: [], err: [{ text: "That file couldn't be read." }] }); // not the parser's own words
    await run("pick", { id: "apple" }); // a second ask for the file would throw
    expect(now().from).toMatchObject([{ title: "From Apple Notes" }]);
  });
  it("is forgotten once Pick a file is tapped again, also when that is closed without a file", async () => {
    picked = null;
    await run("any");
    await run("pick", { id: "apple" });
    expect(now().err[0].text).toContain("asked for the file twice");
  });
});

describe("Pair on a device that never synced", () => {
  const says = /Pair turns sync on/, open = async () => { render(<SysApp id="storage" params={{ only: "relay" }} />); await screen.findByText(/Tap Pair here/); };
  const closed = () => act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]));
  it("says so before the tap, then turns sync on there too, so what the other one has arrives", async () => {
    await open();
    expect(screen.getByText(says)).toBeTruthy();
    const fill = (name: string) => getComputedStyle(screen.getByRole("button", { name })).backgroundColor;
    expect(fill("Pair")).not.toBe(fill("Sync now"));
    const strong = fill("Pair");
    expect([library.syncConfig(), out.mock.calls]).toEqual([null, []]); // opening it sends nothing
    await tap("Pair");
    await vi.waitFor(() => expect(library.syncConfig()?.relay).toBe("nostr"));
    expect(screen.getByText("Scan on your other device to sync")).toBeTruthy();
    await vi.waitFor(() => expect(fill("Sync now")).toBe(strong)); // Pair is the main button only while it is the step to take
  });
  it("Sync now is the main button as soon as sync is on, not after the first round", async () => {
    await open();
    const fill = (name: string) => getComputedStyle(screen.getByRole("button", { name })).backgroundColor, strong = fill("Pair");
    const free: ((ok: boolean) => void)[] = [], held = vi.spyOn(library, "sync").mockImplementation(() => new Promise<boolean>((ok) => void free.push(ok))); // every round waits: a timer an earlier case left may ask for one too
    try {
      await tap("Pair");
      await vi.waitFor(() => expect(held).toHaveBeenCalled());
      await vi.waitFor(() => expect(fill("Sync now")).toBe(strong));
      expect(screen.getByText("Scan on your other device to sync")).toBeTruthy(); // the open code stays
    } finally { await act(async () => free.forEach((ok) => ok(true))); held.mockRestore(); }
  });
  it("does the same from Settings, where the welcome on the other device sends people", async () => {
    render(<SysApp id="storage" />);
    await act(async () => void fireEvent.click(await screen.findByText("All your devices")));
    expect(screen.getByText(says)).toBeTruthy();
    await tap("Pair");
    await vi.waitFor(() => expect(library.syncConfig()?.relay).toBe("nostr"));
  });
  it("closing the code before a device has joined turns it off again and says so; Pair can be tapped again", async () => {
    await open();
    for (let i = 0; i < 2; i++) {
      await tap("Pair");
      await vi.waitFor(() => expect(library.syncConfig()).not.toBeNull());
      await closed();
      await vi.waitFor(() => expect(library.syncConfig()).toBeNull());
      expect(await screen.findByText(/Sync is off again/)).toBeTruthy();
    }
  });
  it("leaving the page with the code open does the same", async () => {
    await open();
    await tap("Pair");
    await vi.waitFor(() => expect(library.syncConfig()).not.toBeNull());
    cleanup();
    await vi.waitFor(() => expect(library.syncConfig()).toBeNull());
  });
  it("stays on once a device has joined, and for a person who had it on before", async () => {
    await open();
    await tap("Pair");
    await vi.waitFor(() => expect(library.syncConfig()).not.toBeNull());
    joined("Phone");
    await closed();
    await act(async () => void (await new Promise((ok) => setTimeout(ok, 300))));
    expect(library.syncConfig()).not.toBeNull();
    cleanup(); disk.clear();
    library.setSync({ relay: "nostr", code: library.vaultCode() });
    await open();
    expect(screen.queryByText(says)).toBeNull();
    await tap("Pair"); await closed();
    await act(async () => void (await new Promise((ok) => setTimeout(ok, 300))));
    expect(library.syncConfig()).not.toBeNull();
  });
});
