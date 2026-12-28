// An app a person made on 2.8.7, and a 2.8.9 device still has, under an id that begins with "sys-" (allowed there, kept for Utopia's own screens since): it goes on working, with an app's rights only.
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { library as released } from "../support/released";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Disk = Map<string, string>;
let disk: Disk = new Map(), keys: Disk = new Map();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? keys.set(n, v) : keys.delete(n)) }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => null }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

const app = (id: string): any => { const a = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")); delete a.signature; a.name = `My ${id}`; a.utopia.id = id; return a; };
const typed = { habits: [{ id: "h1", name: "Typed on 2.8.7" }] }, has = (id: string) => JSON.stringify(library.data(id) ?? null).includes("Typed on 2.8.7");
let old: Awaited<ReturnType<typeof released>>, was: Disk, file = "", library: any, backup: any, ai: any, parsePackage: any, home: any, isOurs: (id: string) => boolean, mayShow: any, read: any;
beforeAll(async () => {
  old = await released("v2.8.7", "a");
  const l = old.libs[0]!;
  l.library.syncSoon = (() => undefined) as never;
  ({ parsePackage } = await import("@utopia/runtime/package"));
  for (const id of ["sys-log", "sys-home", "habits"]) { l.library.install(parsePackage(app(id))); l.library.save(id, typed as never); l.library.grant(id); }
  file = l.backup.backupText();
  was = new Map(disk);
  ({ library } = await import("@utopia/device/device")); read = await import("@utopia/device/device");
  library.syncSoon = () => undefined;
  backup = await import("@utopia/device/backup"); ai = await import("@utopia/ai/aiedit"); home = await import("@utopia/device/home");
  ({ isOurs } = await import("@utopia/util/libraryPort")); ({ mayShow } = await import("@utopia/device/widgets"));
  const { system } = await import("../../src/shell/capabilities"); // the real screens, registered as src/shell/sys/registry.ts does
  for (const f of readdirSync("apps/system")) system(f.replace(".utopia.json", ""), JSON.parse(readFileSync(`apps/system/${f}`, "utf8")));
}, 170_000);
afterAll(() => old?.done());
const updated = () => { disk = new Map(was); keys = new Map(); }, fresh = () => { disk = new Map(); keys = new Map(); };
beforeEach(updated);

it("is on Home and in search, and can be changed, undone, removed and brought back", () => {
  expect(home.installed().map((a: any) => a.utopia.id)).toContain("sys-log");
  expect(home.find("Typed on", home.installed(), 50, 10_000).hits.map((h: any) => h.app.utopia.id)).toContain("sys-log");
  ai.apply({ ...library.get("sys-log"), name: "Renamed" }, true);
  expect(library.get("sys-log").name).toBe("Renamed");
  expect(ai.undoEdit("sys-log")).toBe(true);
  expect([library.get("sys-log").name, has("sys-log")]).toEqual(["My sys-log", true]);
  library.remove("sys-log");
  library.untrash(library.trash().find((t: any) => t.id === "sys-log").at);
  expect(has("sys-log")).toBe(true);
});
for (const how of ["merge", "replace"]) it(`comes back from the 2.8.7 backup on a new device (${how}); an app on a real screen's id is left out and stops nothing`, () => {
  fresh();
  backup.restoreBackup(backup.parseBackup(file), how);
  expect(library.ids().sort()).toEqual(["habits", "sys-log"]);
  expect([has("sys-log"), has("habits")]).toEqual([true, true]);
  expect(JSON.stringify(library.inbox())).toContain("My sys-home");
});
it("comes back alone from a backup, and reaches the person's other device", () => {
  fresh();
  backup.restoreApp(backup.parseBackup(file), "sys-log");
  expect(has("sys-log")).toBe(true);
  updated(); const s = library.snapshot();
  fresh(); library.apply(s);
  expect([library.ids().sort(), has("sys-log")]).toEqual([["habits", "sys-log"], true]);
});
it("a new one from outside is refused in words: a file, a share, the assistant", async () => {
  updated(); const s = library.snapshot(), pkg = library.get("sys-log");
  fresh();
  const got = await read.readSource({ kind: "text", input: JSON.stringify(app("sys-log")) });
  expect(() => read.receive(got)).toThrow(/Utopia's own/);
  expect(() => ai.apply(pkg, true)).toThrow(/Utopia's own/);
  const { newShare, shareText } = await import("@utopia/runtime/session/shared");
  await expect(library.join(shareText(newShare("http://127.0.0.1:9", "sys-log")))).rejects.toThrow(/Utopia's own/);
  expect(library.shareOf("sys-log")).toBeFalsy(); // no empty share stays behind
  library.apply(s, true);
  expect(library.ids()).toEqual(["habits"]);
});
it("has an app's rights, not Utopia's; a real screen's id can't be taken over", () => {
  const w = { id: "a", title: "a", sizes: ["s"], components: [] };
  expect([isOurs("sys-log"), mayShow(w, "sys-log"), isOurs("sys-home"), mayShow(w, "sys-start"), isOurs("sys-held"), isOurs("habits")]).toEqual([false, false, true, true, true, false]);
  for (const id of ["sys-home", "sys-start", "sys-held", "sys-backup"]) expect(() => library.install(parsePackage(app(id)), "", false, true)).toThrow(/Utopia's own/);
});
