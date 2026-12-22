// NFC (P11): the nfc native op writes a tag and a written utopia://run/<app>/<action> URL parses back to the action
// link P8 runs. The native (Android/iPhone) write path uses require("react-native-nfc-manager"), which vitest can't
// stub (require bypasses the alias and the real module can't load under node) — the same isUri branch runs on the web,
// so these tests cover the write-arg logic through the Web NFC path; the native write + real-tag read are manual
// on-device checks (no emulator fakes NFC). Loads the real device.ts with its Expo imports mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "web" as string }));

vi.mock("@utopia/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: { openURL: vi.fn() }, Alert: {} })) }));
vi.mock("expo-notifications", () => ({ setNotificationHandler: vi.fn() }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
// expo-* device.ts imports but these tests don't exercise
vi.mock("expo-audio", () => ({}));
vi.mock("expo-battery", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-camera", () => ({}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-local-authentication", () => ({}));
vi.mock("expo-speech-recognition", () => ({}));
vi.mock("expo-document-picker", () => ({}));
vi.mock("expo-file-system", () => ({}));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("expo-sensors", () => ({}));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-speech", () => ({}));
vi.mock("react-native-markdown-display", () => ({ default: () => null, MarkdownIt: () => ({}) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

const { native } = await import("@utopia/device/device");
const { runLink } = await import("@utopia/runtime/runlink");

const calls: unknown[] = [];
beforeEach(() => {
  store.clear();
  plat.OS = "web";
  calls.length = 0;
  (globalThis as unknown as { NDEFReader: unknown }).NDEFReader = class {
    async scan() {}
    async write(m: unknown) { calls.push(m); }
    onreading = () => {};
  };
});

describe("nfc write (web: Android Chrome NDEFReader, same isUri branch as native)", () => {
  it("writes a url record for a utopia:// action link and returns nothing", async () => {
    expect(await native("nfc", { write: "utopia://run/calorie-log/water_up" })).toBeUndefined();
    expect(calls[0]).toEqual({ records: [{ recordType: "url", data: "utopia://run/calorie-log/water_up" }] });
  });

  it("writes a bare string for plain text", async () => {
    await native("nfc", { write: "buy milk" });
    expect(calls[0]).toBe("buy milk");
  });

  it("treats https and mailto/tel/geo/sms as links, bare words as text", async () => {
    for (const [value, link] of [["https://apps.thetechcruise.com/run/a/b", true], ["mailto:a@b.c", true], ["tel:123", true], ["sms:123", true], ["geo:1,2", true], ["note: later", false], ["buy milk", false]] as const) {
      calls.length = 0;
      await native("nfc", { write: value });
      expect(calls[0]).toEqual(link ? { records: [{ recordType: "url", data: value }] } : value);
    }
  });

  it("errors when the browser has no Web NFC", async () => {
    delete (globalThis as unknown as { NDEFReader?: unknown }).NDEFReader;
    await expect(native("nfc", { write: "x" })).rejects.toThrow(/isn't available/);
  });
});

describe("the URL a tag carries runs an action link (P8)", () => {
  // a written tag holds utopia://run/<app>/<action>?k=v; the OS hands the URL to Utopia, which routes /run/...
  const parse = (url: string) => { const u = new URL(url); return runLink(u.pathname.replace(/^\/+/, "").replace(/^run\//, "").split("/"), Object.fromEntries(u.searchParams)); };
  it("parses the intent URI into app, action and $event", () => {
    expect(parse("utopia://run/calorie-log/water_up?cups=2")).toEqual({ app: "calorie-log", action: "water_up", event: { cups: "2" } });
    expect(parse("https://apps.thetechcruise.com/run/tasks/addTask?title=Milk")).toEqual({ app: "tasks", action: "addTask", event: { title: "Milk" } });
  });
  it("rejects a URI that doesn't name exactly an app and an action", () => {
    for (const bad of ["utopia://run/onlyapp", "utopia://run/a/b/c", "utopia://run/Bad%20Id/x"]) expect(parse(bad)).toBeNull();
  });
});
