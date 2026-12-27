// Generated apps and edits: review, explicit approval, history kept first, one-tap undo.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");

const { apply, freshId, review, undoEdit, WHY } = await import("@utopia/ai/aiedit");
const base = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const edit = (over: Record<string, unknown>) => { const b = base(); return { ...b, utopia: { ...b.utopia, ...over } }; };

describe("AI edits: preview → validate → explain → approve → recover", () => {
  library.install(base());
  it("explains what a change newly asks for", () => {
    const r = review(edit({ hosts: ["api.example.com"], permissions: [...(base().utopia.permissions ?? []), "location"] }));
    expect(r.replaces).toBe(true);
    expect(r.asks).toEqual(expect.arrayContaining(["hosts: api.example.com", "permissions: location"]));
  });
  it.each([["an unknown op", 2, { "2": [{ frobnicate: "/x" }] }], ["an unknown step", 2, { "2": [{ do: "frobnicate" }] }], ["a number it never reaches", 2, { "3": [{ set: "/x", to: 1 }] }]])("says so when an edit's update step cannot run: %s", (_, dataVersion, migrations) => {
    expect(review(edit({ dataVersion, migrations })).problems.join()).toMatch(/migrations/);
  });
  it("never installs without approval", () => {
    expect(() => apply(edit({ icon: "star" }), false)).toThrow(/Not approved/);
    expect(library.get("habits")!.utopia.icon).toBe(base().utopia.icon);
  });
  it("keeps the working version even when its rev didn't move, and undo brings it back", () => {
    apply(edit({ icon: "star" }), true);
    expect(library.get("habits")!.utopia.icon).toBe("star");
    expect(library.history("habits")[0].why).toBe(WHY);
    expect(undoEdit("habits")).toBe(true);
    expect(library.get("habits")!.utopia.icon).toBe(base().utopia.icon);
  });
  it("a generated app never lands on an installed id", () => {
    expect(freshId("habits")).toBe("habits-2");
    expect(freshId("other")).toBe("other");
  });
  it("undo with nothing kept does nothing", () => {
    library.remove("habits");
    library.install(base());
    expect(undoEdit("habits")).toBe(false);
  });
});
