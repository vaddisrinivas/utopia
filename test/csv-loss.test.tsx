// @vitest-environment jsdom
// A CSV export a person taps says what is not in the file, and only when something is left out.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportLoss } from "@utopia/import/csvApp";
import { parseV1 } from "./support/v1";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.setConfig({ hookTimeout: 120_000, testTimeout: 60_000 });
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: () => undefined }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const sent: string[] = [];
vi.doMock("@utopia/sync/files", async (o) => ({ ...(await o<object>()), sendFile: async (_n: string, text: string) => (sent.push(text), true) }));

const pkg = parseV1({ name: "Stock", description: "d", utopia: { v: 1, id: "stock", lists: { parts: { name: "text", photo: "image" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { parts: [], suppliers: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const none = { pictures: false, files: false, lists: [], fields: [] };

describe("exportLoss: only what is really left out", () => {
  it("says nothing when the file holds it all, ids and times aside", () => {
    expect(exportLoss(pkg, { parts: [{ id: "1", at: 5, name: "Bolt" }], suppliers: [], view: [1], draft: [1], $x: [1] } as never, "parts")).toEqual(none);
  });
  it("names pictures only when one is kept as a file: an address or the picture's own data is in the cell", () => {
    const of = (photo: string) => exportLoss(pkg, { parts: [{ id: "1", photo }] } as never, "parts").pictures;
    expect([of(""), of("https://example.org/a.png"), of("data:image/png;base64,AAAA")]).toEqual([false, false, false]);
    expect([of("media:stock-1.jpg"), of("file:///x/a.jpg"), of("blob:x")]).toEqual([true, true, true]);
  });
  it("names other kept files, other lists, own fields and the columns an import set aside", () => {
    const data = { parts: [{ id: "1", name: "Bolt", memo: "media:stock-2.m4a", colour: "red", $raw: { columns: { Bin: "4" } } }], suppliers: [{ id: "s" }] } as never;
    expect(exportLoss(pkg, data, "parts")).toEqual({ pictures: false, files: true, lists: ["suppliers"], fields: ["memo", "colour", "Bin"] });
  });
});

describe("the export a person taps", () => {
  let said = "";
  const run = async (data: object) => {
    const { library } = await import("@utopia/device/device");
    const { subscribe } = await import("@utopia/util/toast");
    const { SYSTEM } = await import("../src/shell/sys");
    library.install(pkg);
    library.save("stock", data as never);
    const off = subscribe((t) => void (said = t?.msg ?? said));
    await SYSTEM.appsettings.run!("library.export", { id: "stock", list: "parts" }, { id: "stock" });
    off();
    return said;
  };
  beforeEach(() => (localStorage.clear(), (said = ""), (sent.length = 0)));
  it("adds nothing when nothing is left out", async () => {
    expect(await run({ parts: [{ id: "1", name: "Bolt" }] })).toBe("Exported parts");
  });
  it("names what is left out", async () => {
    expect(await run({ parts: [{ id: "1", name: "Bolt" }], suppliers: [{ id: "s", name: "Acme" }] })).toBe("Exported parts. Not in this file: the list Suppliers.");
  });
  it("names pictures kept as files", async () => {
    expect(await run({ parts: [{ id: "1", photo: "media:stock-1.jpg" }], suppliers: [{ id: "s" }] })).toBe("Exported parts. Not in this file: pictures, the list Suppliers.");
  });
});
