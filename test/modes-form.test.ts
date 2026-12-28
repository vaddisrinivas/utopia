// The mode form changes the mode that was opened, and "Theme as is" takes its theme away.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined }));
vi.doMock("expo-router", () => ({ router: {} }));

it("saves by the form's id", async () => {
  await import("../src/shell/sys/modes");
  const { scope } = await import("../src/shell/capabilities"), sys = scope(["modes.save"], true);
  const { modes, saveMode } = await import("@utopia/device/modes");
  const made = saveMode({ name: "Study mode", theme: "dark" })!, before = modes().length;
  await sys.run("modes.save", { id: made.id, name: "Study mode", apps: "", quiet: "on", theme: "as is", enter: "", exit: "" } as never);
  expect(modes()).toHaveLength(before);
  expect(modes().find((m) => m.id === made.id)).toMatchObject({ name: "Study mode", quiet: true });
  expect(modes().find((m) => m.id === made.id)!.theme).toBeUndefined();
  await sys.run("modes.save", { id: made.id, name: "Exam mode", apps: "", quiet: "", theme: "dark", enter: "", exit: "" } as never);
  expect(modes()).toHaveLength(before);
  expect(modes().find((m) => m.id === made.id)).toMatchObject({ name: "Exam mode", quiet: false, theme: "dark" });
});
