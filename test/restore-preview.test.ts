// @vitest-environment jsdom
// Settings › Backup: what a restore would do is said in the person's words, and each moment to go back to is offered once.
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() }, usePathname: () => "/", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { changesTo, pointAt } = await import("@utopia/device/restore");
const { SYSTEM } = await import("../src/shell/sys/registry");

const app = parsePackage({ spec: "2", name: "Tiny", description: "A fixture", utopia: { id: "tiny" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }] } }] }, true);
const items = (...names: string[]) => ({ items: names.map((title, i) => ({ id: `k3j9x${i}`, title })) });
beforeEach(() => { localStorage.clear(); vi.useRealTimers(); });

describe("the restore screen", () => {
  it("names rows by what they say, never by their id", () => {
    library.install(app);
    library.save("tiny", items("Milk"));
    library.keep("tiny", "Test");
    const at = library.history("tiny")[0]!.at;
    library.save("tiny", items("Bread"));
    expect(changesTo(pointAt(at))[0]!.changed).toEqual(["Milk"]);
  });
  it("offers one button for the changes of one minute, going back to before all of them", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0, 1));
    library.install(app);
    library.save("tiny", items("one"));
    const first = Date.now() + 1000;
    for (const [n, name] of ["two", "three", "four"].entries()) {
      vi.setSystemTime(first + n * 1000);
      library.keep("tiny", "Test");
      library.save("tiny", items(name));
    }
    const { moments } = SYSTEM.backup.state!({}) as { moments: { at: number; label: string }[] };
    expect(moments.map((m) => m.label)).toEqual([...new Set(moments.map((m) => m.label))]);
    expect(moments.filter((m) => m.at >= first && m.at < first + 3000)).toMatchObject([{ at: first }]);
  });
  it("lists what an app holds by its words: no row ids, no inner names of the app", () => {
    library.install(app);
    library.save("tiny", { items: [{ id: "1ae596b75de23a2b", bird: "Robin", count: 2 }, { id: "2be596b75de23a2b", habit: "9ce596b75de23a2b" }], draft: { a: 1 }, ui: { q: "x" }, adraft: { b: 1 } } as never);
    library.keep("tiny", "Test");
    const at = library.history("tiny")[0]!.at;
    library.save("tiny", { items: [], draft: { a: 2 }, ui: { q: "" }, adraft: { b: 2 } } as never);
    const see = () => SYSTEM.backup.state!({}) as { plan: unknown[]; file: { apps: { label: string }[] }[] };
    expect(see().plan).toHaveLength(1);
    SYSTEM.backup.ops!.moment!({ at }, {});
    expect(see().file[0]!.apps[0]!.label).toBe("Tiny: 2 brought back, 0 taken away, 3 changed: Robin");
    expect(see().plan).toEqual([]); // the choice is the whole page: after picking a file it lay below the screen's edge
    SYSTEM.backup.ops!.drop!({}, {});
    expect(see().plan).toHaveLength(1);
  });
});
