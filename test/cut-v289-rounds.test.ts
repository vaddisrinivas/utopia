// @isolate
import { expect, it, vi } from "vitest";
import { engine, V289 } from "./support/released";
import type { Store } from "@utopia/sync/folder";
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const crdt = await import("@utopia/runtime/session/crdt"), { storeIo } = await import("@utopia/runtime/session/drive"), sync = await import("@utopia/runtime/session/sync"), { syncFolder } = await import("@utopia/sync/folder"), { sealedStore } = await import("@utopia/sync/sealed");
const v289: any = await engine(V289);
type S = Record<string, any>;
const lib = (...rows: string[]): S => ({ order: ["notes"], apps: {}, grants: {}, data: { notes: { items: rows.map((id) => ({ id, text: id })) } } });
const rows = (s: ReturnType<typeof crdt.load>) => ((crdt.snapshot(s) as S).data?.notes?.items ?? []).map((r: { id: string }) => r.id).sort();
/** `step` runs before and after everything that touches the store. */
const memory = (files: Map<string, any>, step = () => {}): Store => ({
  name: "mem", list: async () => (step(), [...files.keys()]), read: async (n) => (step(), files.get(n) ?? null), write: async (n, t) => { step(); files.set(n, t); step(); },
  readBytes: async (n) => files.get(n) ?? null, writeBytes: async (n, b) => void files.set(n, b), remove: async (n) => { step(); files.delete(n); step(); }, url: async () => "",
});
const CODE = "cut-off-round-code", now = sync.space2(CODE), was = v289.sync.space2(CODE), key = new Uint8Array(32).fill(7);
const routes: Record<string, (s: Store, store: ReturnType<typeof crdt.load>, base: S | undefined, old?: boolean) => Promise<unknown>> = {
  "one blob": (s, store, _b, old) => (old ? v289.sync.syncCrdt(storeIo(s, "utopia-sync.json"), was, store) : sync.syncCrdt(storeIo(s, "utopia-sync.json"), now, store)),
  "sealed files": (s, store, base, old) => (old ? v289.folder.syncFolder : syncFolder)(sealedStore(s, key), store, base),
  "readable files": (s, store, base, old) => (old ? v289.folder.syncFolder : syncFolder)(s, store, base),
};
it.each(Object.entries(routes))("%s: started again after a cut at any step, nothing is lost and nothing deleted returns", async (_n, round) => {
  let cut = 0;
  for (let whole = false; !whole; cut++) {
    const files = new Map<string, string>(), before = v289.crdt.seed({});
    v289.crdt.identify("bbb", "B");
    v289.crdt.edit(before, {}, lib("old", "gone"));
    await round(memory(files), before, undefined, true);
    const base = v289.crdt.snapshot(before) as S;
    crdt.identify("bbb", "B");
    const mine = crdt.load(JSON.parse(JSON.stringify(before.getMergeableContent())));
    crdt.edit(mine, base as never, lib("old", "unsent") as never);
    const kept = JSON.stringify(mine.getMergeableContent()); // on disk before a round begins (utopia:crdt, utopia:unsent)
    let n = 0;
    whole = await round(memory(files, () => { if (n++ === cut) throw new Error("cut"); }), mine, base).then(() => true, (e: Error) => { expect(String(e.cause ?? e)).toMatch(/cut/); return false; });
    const again = crdt.load(JSON.parse(kept));
    await round(memory(files), again, base);
    crdt.identify("ccc", "C");
    const other = crdt.seed({});
    await round(memory(files), other, undefined);
    expect([cut, rows(again), rows(other)]).toEqual([cut, ["old", "unsent"], ["old", "unsent"]]);
  }
  expect(cut).toBeGreaterThan(4);
}, 60_000);
