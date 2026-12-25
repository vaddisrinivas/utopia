// @vitest-environment jsdom
// Who is offered Settings > Keyboard shortcuts: whoever has shortcuts that work. The build decides, never the size of the screen: a browser and the Mac
// app load keys.web.ts (a narrow window is still a desktop with a keyboard); iPhone, iPad and Android load keys.ts, which binds no key, keyboard or not.
import { describe, expect, it, vi } from "vitest";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Redirect: () => null, usePathname: () => "/settings", Stack: { Screen: () => null } }));
type Keys = { shortcuts: () => [string, string][] };
const at = vi.hoisted(() => ({ file: "keys.ts" as "keys.ts" | "keys.web.ts" }));
vi.doMock("../src/shell/keys", async () => { // by name: vitest alone would always take the web's
  const native = await vi.importActual<Keys>("../src/shell/keys.ts"), web = await vi.importActual<Keys>("../src/shell/keys.web.ts");
  return { installKeys: () => () => undefined, shortcuts: () => (at.file === "keys.ts" ? native : web).shortcuts() };
});
vi.setConfig({ testTimeout: 180_000 });
const { sections } = await import("../src/shell/settings");
const { shortcuts } = await import("../src/shell/keys");

describe("Keyboard shortcuts in Settings", () => {
  it.each([
    ["an iPad", 1024, 1366, "keys.ts", false],
    ["an Android tablet", 1280, 800, "keys.ts", false],
    ["a phone on its side", 844, 390, "keys.ts", false],
    ["a browser window 390 wide", 390, 844, "keys.web.ts", true],
  ] as const)("%s (%ix%i, %s): offered %s", async (_who, width, height, file, yes) => {
    Object.assign(window, { innerWidth: width, innerHeight: height });
    at.file = file;
    expect(sections().some((s) => s.id === "shortcuts")).toBe(yes);
    expect(shortcuts().length > 0).toBe(yes); // offered exactly where keys do something
  });
});
