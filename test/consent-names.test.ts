// The permission sheet shows an app's name, never its id.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { asked } = await import("../src/shell/Consent");

describe("what an app asks for", () => {
  it("names another app in words, also one the person doesn't have", () => {
    const pkg = parsePackage(JSON.parse(readFileSync("apps/nutri-meal-plan-week.utopia.json", "utf8")));
    const lines = asked(pkg);
    expect(lines.filter((l) => l.startsWith("Read your"))).toEqual([]); // it isn't theirs (WALK-consent)
    expect(lines).toContain("Can also read these apps if you add them later: Calorie Log.");
  });
});
