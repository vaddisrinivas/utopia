// What a person would lose: a media file's only other copy, and edits made before an Undo.
import { beforeEach, describe, expect, it, vi } from "vitest";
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
vi.doMock("@utopia/core/ui", () => ({ toast: (_: string, f: () => void) => void (undo = f) }));
let undo = () => undefined as void;
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://app.example.test" } });
Object.defineProperty(globalThis, "caches", { configurable: true, value: { open: async () => ({ match: async () => undefined, delete: async () => true }) } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library } = await import("@utopia/device/device");
const { startFresh } = await import("../src/shell/demo");
library.syncSoon = (() => undefined) as never;

const app: UtopiaPackage = { name: "Voice", description: "x", utopia: { v: 1, id: "voice", permissions: [], actions: {}, uses: [] } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] } as UtopiaPackage;
const FILE = "f-voice-0123456789abcdef.m4a";
beforeEach(() => { store.clear(); files.clear(); library.install(app); });

describe("the folder copy of a removed app's media", () => {
  it("stays while Recently removed names it, and goes once that is emptied and two days have passed", async () => {
    library.save("voice", { items: [{ id: "a", sound: `media:${FILE}` }] });
    files.set(FILE, "bytes"); // added on another device: this one never fetched it, so the folder's may be the only other copy
    await library.syncFolder();
    library.remove("voice");
    await library.syncFolder();
    await library.syncFolder();
    expect(files.has(FILE)).toBe(true);
    library.emptyTrash();
    for (let i = 0; i < 3; i++) { library.daySeen(Date.now() + i * 864e5); await library.syncFolder(); expect(files.has(FILE), `day ${i}`).toBe(i < 2); }
  });
});

describe("undoing Start fresh", () => {
  it("brings the sample rows back and keeps what was added since", () => {
    library.save("voice", { items: [{ id: "s", name: "sample", $demo: true }] });
    startFresh("voice");
    library.save("voice", { items: [{ id: "n", name: "added since" }] });
    undo();
    expect((library.data("voice")!.items as { id: string }[]).map((r) => r.id).sort()).toEqual(["n", "s"]);
  });
});
