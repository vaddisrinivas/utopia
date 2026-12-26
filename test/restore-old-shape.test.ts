// A backup made before an app's update holds its entries in the old shape: restored into the newer app, they are brought up to date.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => {} }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { makeBackup, parseBackup, restoreBackup, restoreApp } = await import("@utopia/device/backup");

const app = (model: object, extra: object = {}): UtopiaPackage => parsePackage({
  spec: "2", name: "Diary", description: "d", utopia: { id: "diary", ...extra },
  messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: model } }, { version: "1.0", updateComponents: { surfaceId: "main", components: [{ id: "root", component: "Text", text: "hi" }] } }],
});
const before = app({ meals: [] });
// the update renames meal -> name with ops, as the shipped apps do
const each = { op: "each", in: { "@path": "/meals" }, do: [{ op: "merge", path: "/meals", id: { "@path": "/$event/item/id" }, with: { name: { "@path": "/$event/item/meal" } } }] };
const after = app({ meals: [] }, { data: { version: 2, migrations: { "2": [each] } } });
const names = () => (AppRuntime.values(library.get("diary")!, library.data("diary")).meals as { id: string; name?: string }[]).map((m) => `${m.id}:${m.name}`).sort();

let old = "";
beforeEach(() => {
  store.clear();
  library.install(before);
  library.save("diary", { meals: [{ id: "a", meal: "Soup" }] });
  old = JSON.stringify(makeBackup());
  library.remove("diary");
  library.install(after);
  library.save("diary", { $version: 2, meals: [{ id: "b", name: "Rice" }] });
});

describe("restoring a backup made before an app's update", () => {
  it("merge: both the old entries and the ones here show", () => {
    restoreBackup(parseBackup(old), "merge");
    expect(names()).toEqual(["a:Soup", "b:Rice"]);
  });
  it("replace: the older app comes back with its entries, and its update still brings them up", () => {
    restoreBackup(parseBackup(old), "replace");
    library.install(after);
    expect(names()).toEqual(["a:Soup"]);
  });
  it("one app: the old entries show", () => {
    restoreApp(parseBackup(old), "diary");
    expect(names()).toEqual(["a:Soup"]);
  });
  it("merge: a backup already in today's shape comes back as it was saved", () => {
    const now = JSON.stringify(makeBackup());
    library.save("diary", { $version: 2, meals: [] });
    restoreBackup(parseBackup(now), "merge");
    expect(library.data("diary")).toEqual({ $version: 2, meals: [{ id: "b", name: "Rice" }] });
  });
  it("merge: entries here that are still in the old shape are brought up together with the backup's", () => {
    library.save("diary", { meals: [{ id: "c", meal: "Dal" }] });
    restoreBackup(parseBackup(old), "merge");
    expect(names()).toEqual(["a:Soup", "c:Dal"]);
  });
});
