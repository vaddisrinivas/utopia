// A frozen Home: no command renames or deletes a folder, or archives an app.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));

it("refuses while Home is frozen", async () => {
  const { command } = await import("../src/shell/commands");
  const { library } = await import("@utopia/device/device");
  const h = await import("@utopia/device/home");
  library.install({ name: "Money", description: "d", utopia: { v: 1, id: "money" }, messages: [] } as never);
  h.newFolder("Bills", "money");
  h.freezeHome(true);
  for (const [id, p] of [["rename_folder", { folder: "Bills", name: "X" }], ["delete_folder", { folder: "Bills" }], ["archive_app", { app: "Money" }]] as const)
    expect((await command(id, p)).text).toContain("Home is frozen");
  expect([h.folders().map((f) => f.name), h.archived()]).toEqual([["Bills"], []]);
});
