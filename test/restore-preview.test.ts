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
});
