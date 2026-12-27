// @vitest-environment jsdom
// "Copy link" says copied only when the clipboard took it: in a browser a refused write answers false, it does not throw.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const took = vi.fn(async () => false);
vi.doMock("expo-clipboard", () => ({ setStringAsync: took }));
vi.doMock("@utopia/device/sharePeople", async () => ({ ...(await vi.importActual<object>("@utopia/device/sharePeople")), linkOf: () => "https://example.test/open#x" }));
const { SYSTEM } = await import("../src/shell/sys/registry");
const { current } = await import("@utopia/util/toast");

const copy = () => SYSTEM.appsettings.run!("people.copy", {}, { id: "tiny" });

it("does not say copied when the browser refused", async () => {
  await expect(copy()).rejects.toThrow("Couldn't copy the link");
  expect(current()?.msg ?? "").not.toMatch(/copied/i);
  took.mockResolvedValue(true);
  await copy();
  expect(current()?.msg).toMatch(/^Link copied/);
});
