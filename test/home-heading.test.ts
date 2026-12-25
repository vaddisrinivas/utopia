// Home's own "Today" heading is kept as the English word and drawn in the language of the moment, also from a Home saved earlier.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
const { view } = await import("../src/shell/sys/page");
const { defaultPage } = await import("@utopia/device/page");
const { setLang } = await import("../src/shell/strings");
const { loadWords } = await import("../src/shell/strings/tables");

const shown = () => (view({ id: "d-today", type: "heading", text: "Today" }) as { heading: { show: { text: string }[] } }).heading.show[0]!.text;

describe("Home's heading", () => {
  it("follows the language, and is stored in none", async () => {
    await loadWords("hi");
    setLang("hi");
    expect(defaultPage()[0]).toMatchObject({ text: "Today" });
    expect(shown()).toBe("आज");
    setLang("en");
    expect(shown()).toBe("Today");
  });
});
