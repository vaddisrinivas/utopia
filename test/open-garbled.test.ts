// @vitest-environment jsdom
// A damaged app link says so in plain words, never with the file checker's own.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const { SYSTEM } = await import("../src/shell/sys/registry");

const said = async (hash: string) => {
  history.replaceState(null, "", `/open#${hash}`);
  SYSTEM.open.reset!({});
  await SYSTEM.open.warm!({});
  return (SYSTEM.open.state!({}) as { msg: { text: string }[] }).msg[0]!.text;
};

it("says the link is no valid app, whatever was wrong inside it", async () => {
  for (const hash of ["e30", "bm90IGpzb24", "zAAAA", "eyJhIjo"]) expect(await said(hash), hash).toBe("This link doesn't contain a valid Utopia app.");
});
