import { describe, expect, it, vi } from "vitest";

const pin = vi.fn(() => true);
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-modules-core", async (orig) => ({ ...(await orig<object>()), requireOptionalNativeModule: (name: string) => (name === "UtopiaVoice" ? { pin } : null) })); // the module this app really ships
const { addToLauncher } = await import("@utopia/device/device");
Object.assign((await import("react-native")).Platform, { OS: "android" }); // after the import: only the tap is Android's
const app = { name: "Todo", utopia: { id: "todo", icon: "✅", color: "#000000" } } as never;

describe("Add to Home screen on Android", () => {
  it("asks the launcher through the shipped native module", async () => {
    const r = await addToLauncher(app);
    expect(pin).toHaveBeenCalledWith("app:todo", "Todo", expect.stringMatching(/app\/todo\?solo=1$/));
    expect(r.done).toBe(true);
  });
  it("says so when the launcher takes no shortcut", async () => {
    pin.mockReturnValueOnce(false);
    expect((await addToLauncher(app)).done).toBe(false);
  });
});
