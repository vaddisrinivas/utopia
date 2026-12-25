// An offline edit keeps the time it was made, cell by cell (`utopia:wat`, device.ts): a later edit of another field in the same app must not make it look newer.
import { appendFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";
import type { Store } from "@utopia/sync/folder";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
const files = new Map<string, unknown>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => (files.get(n) as string) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async (n, b) => void files.set(n, b), remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library } = await import("@utopia/device/device");
const { syncFolder: otherRound } = await import("../folderRound");
const { homeStore } = await import("@utopia/sync/sealed");
library.syncSoon = (() => undefined) as never;

const app = { name: "Voice", description: "x", utopia: { v: 1, id: "voice", permissions: [], actions: {}, uses: [] }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] } as unknown as UtopiaPackage;
const at = (h: number) => vi.setSystemTime(Date.UTC(2026, 0, 1, h));
const save = (h: number, data: Record<string, unknown>) => { at(h); library.save("voice", data as never); };
/** Another device edits what the folder holds, at hour `h`. */
const there = async (h: number, data: Record<string, unknown>, from: ReturnType<typeof library.snapshot>) => { at(h); await otherRound((await homeStore(folder, library.vaultCode()))!, { ...from, data: { voice: data as never } }, from); };
const start = async (data: Record<string, unknown>) => { save(0, data); await library.syncFolder(); return library.snapshot(); };
const sync = async (h: number) => { at(h); await library.syncFolder(); return library.data("voice"); };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); at(0); store.clear(); files.clear(); library.install(app); });
afterEach(() => void vi.useRealTimers());

describe("the time of an offline edit", () => {
  it("a newer edit elsewhere wins, also after a later edit of another field here", async () => {
    const base = await start({ note: "start", other: "x" });
    save(1, { note: "older, here", other: "x" });
    await there(2, { note: "newer, there", other: "x" }, base);
    save(3, { note: "older, here", other: "y" });
    expect(await sync(4)).toEqual({ note: "newer, there", other: "y" });
    expect(library.conflicts().map((c) => c.other)).toContain("older, here"); // still kept
  });
  it("counts per list item, and a removed item too", async () => {
    const row = (id: string, t: string) => ({ id, t }), base = await start({ items: [row("a", "A"), row("b", "B"), row("c", "C")] });
    save(1, { items: [row("a", "older"), row("b", "B")] }); // c is removed at 1
    await there(2, { items: [row("a", "newer"), row("b", "B"), row("c", "newer")] }, base);
    save(3, { items: [row("a", "older"), row("b", "mine")] });
    expect(await sync(4)).toEqual({ items: expect.arrayContaining([row("a", "newer"), row("b", "mine"), row("c", "newer")]) });
  });
  it("a time noted by the version before this one still counts for the edits it stood for", async () => {
    const base = await start({ note: "start", other: "x" });
    save(1, { note: "older, here", other: "x" });
    store.set("utopia:wat", JSON.stringify({ voice: Date.UTC(2026, 0, 1, 1) })); // what that version wrote
    await there(2, { note: "newer, there", other: "x" }, base);
    save(3, { note: "older, here", other: "y" });
    expect(await sync(4)).toEqual({ note: "newer, there", other: "y" });
  });
  it("an edit made while the clock was ahead is not from the future once the clock is right", async () => {
    const base = await start({ note: "start", other: "x" });
    save(200, { note: "clock ahead", other: "x" });
    expect(await sync(2)).toEqual({ note: "clock ahead", other: "x" });
    await there(3, { note: "after it", other: "x" }, { ...base, data: { voice: { note: "clock ahead", other: "x" } } } as never);
    expect(await sync(4)).toEqual({ note: "after it", other: "x" });
  });
  it("the note of times stays small: past its limit an app falls back to one time, and nothing is lost", async () => {
    const rows = (t: string) => Array.from({ length: 1200 }, (_, i) => ({ id: `${"row".repeat(70)}-${i}`, t })); // long ids: past the limit with few rows
    await start({ items: rows("a"), note: "n" });
    save(1, { items: rows("b"), note: "n" });
    expect(store.get("utopia:wat")!.length).toBeLessThan(262_144);
    expect(JSON.parse(store.get("utopia:wat")!)).toEqual({ voice: Date.UTC(2026, 0, 1, 1) });
    save(2, { items: rows("b"), note: "m" });
    expect(await sync(3)).toEqual({ items: rows("b"), note: "m" });
  });
  it("a device that never synced keeps no cell times", () => {
    save(1, { note: "a" });
    save(2, { note: "b" });
    expect(JSON.parse(store.get("utopia:wat")!)).toEqual({ voice: Date.UTC(2026, 0, 1, 2) });
  });
  it("what a save costs with 10,000 rows", async () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({ id: `row-${i}`, title: `Title ${i}`, n: i, done: false }));
    await start({ items: rows });
    vi.useRealTimers();
    const ms = Array.from({ length: 7 }, (_, i) => { const t = process.cpuUsage().user; library.save("voice", { items: rows.map((r, j) => (j === i ? { ...r, done: true, n: -i - 1 } : r)) } as never); return Math.round((process.cpuUsage().user - t) / 1000); });
    if (process.env.TIMES_OUT) appendFileSync(process.env.TIMES_OUT, `save CPU ms at 10,000 rows: ${ms.join(" ")}\n`);
    expect(library.data("voice")!.items).toHaveLength(10_000);
  });
});
