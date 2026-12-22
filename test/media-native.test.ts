// The native bridge for the media pipeline (N9): the device.ts arms that expose media.ts to apps. Loads the real
// device.ts with its Expo imports mocked (the nfc.test.ts pattern). The phone thumbnail/OCR paths are on-device
// checks; here we cover the platform-gating and the on-device search that run the same under node.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "web" as string }));

vi.mock("@utopia/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: { openURL: vi.fn() }, Alert: {} })) }));
vi.mock("expo-notifications", () => ({ setNotificationHandler: vi.fn() }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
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

beforeEach(() => void (plat.OS = "web"));

describe("mediaSearch runs on the device, every platform", () => {
  const items = [{ id: "a", text: "milk eggs receipt" }, { id: "b", text: "parking receipt" }, { id: "c", text: "party invite" }];
  it("returns the ranked ids, best first", async () => {
    const r = (await native("mediaSearch", { query: "receipt", items })) as { id: string; score: number }[];
    expect(r.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("accepts a bare string query and an empty set", async () => {
    expect(await native("mediaSearch", "receipt")).toEqual([]);
  });
});

describe("thumbnail: the phone keeps its own file", () => {
  it("returns the source uri unchanged on a phone", async () => {
    plat.OS = "ios";
    expect(await native("thumbnail", { uri: "file:///docs/photo.jpg" })).toBe("file:///docs/photo.jpg");
  });
  it("needs an image uri", async () => {
    plat.OS = "ios";
    await expect(native("thumbnail", {})).rejects.toThrow(/image uri/);
  });
});

describe("ocr: says plainly where it isn't available", () => {
  it("a phone build without a vision module says so", async () => {
    plat.OS = "android";
    await expect(native("ocr", { uri: "file:///x.jpg" })).rejects.toThrow(/isn't available/);
  });
  it("a browser without a text detector says so", async () => {
    delete (globalThis as Record<string, unknown>).TextDetector;
    await expect(native("ocr", { uri: "data:image/png;base64,AA" })).rejects.toThrow(/can't read text/);
  });
});
