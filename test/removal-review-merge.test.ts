// Removing a second device before the first one's list is closed keeps both under review.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("@utopia/sync/devicesync", async (o) => ({ ...(await o<object>()), info: () => ({ devices: [] }), oldRecovery: () => "", removeDevice: async () => ({ also: [], sent: true, ended: "" }) }));
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined }));

it("merges the removed devices into the list still open", async () => {
  const { takeOut } = await import("../src/shell/sys/removal");
  await takeOut([{ id: "a", name: "A" }], false, false);
  await takeOut([{ id: "b", name: "B" }], false, false);
  expect(JSON.parse(localStorage.getItem("utopia:review")!).devices.map((d: { id: string }) => d.id)).toEqual(["a", "b"]);
});
