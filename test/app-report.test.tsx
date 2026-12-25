// @vitest-environment jsdom
// An app's logs, crashes and traces switches promise a report one tap shares: the button is there and shares it.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { screens } from "@utopia/util/libraryPort";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.setConfig({ hookTimeout: 120_000, testTimeout: 60_000 });
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: () => undefined }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const sent: string[] = [];
vi.doMock("@utopia/sync/files", async (o) => ({ ...(await o<object>()), sendFile: async (_n: string, text: string) => (sent.push(text), true) }));
await import("../src/shell/sys/registry"); // every capability the screen declares
const reserved = new Set(screens); // as the registry leaves it, before anything else loads
const { appsettings } = await import("../src/shell/sys/appsettings");
const { setEnabled } = await import("@utopia/device/obs");

const page = () => (appsettings.state!({ id: "tiny" }) as unknown as { page: { report: unknown[] }[] }).page[0];

describe("the report of one app", () => {
  it("is offered only while something is kept, and one tap shares it", async () => {
    const { library } = await import("@utopia/device/device");
    library.install({ spec: "2", name: "Tiny", utopia: { id: "tiny" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "x" }] } }] } as never);
    expect(page().report).toEqual([]);
    setEnabled("tiny", "logs", true);
    expect(page().report).toHaveLength(1);
    await appsettings.run!("appsettings.report", {}, { id: "tiny" });
    expect(sent.at(-1)).toMatch(/^Utopia report: tiny/);
  });
});

it("no app can take the id of one of Utopia's own screens: each is reserved once the registry has loaded", () => {
  const real = ["apps/system", "bootstrap"].flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".utopia.json")).map((f) => (JSON.parse(readFileSync(`${d}/${f}`, "utf8")) as { utopia: { id: string } }).utopia.id));
  expect(real.length).toBeGreaterThan(60);
  expect(real.filter((id) => !reserved.has(id))).toEqual([]);
});
