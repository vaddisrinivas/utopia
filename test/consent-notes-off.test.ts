// Allowing what an update added does not switch an app's AI notes back on; a first consent still does.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
let more: object | null = null;
vi.doMock("@utopia/device/device", async (o) => { const d = await o<Record<string, any>>(); return { ...d, library: { ...d.library, addedAsks: () => more, grantShown: () => true, get: () => ({ utopia: { assistant: { prompt: "p" } } }) } }; });

it("accepts the notes only on a first consent", async () => {
  await import("../src/shell/sys/consent");
  const { scope } = await import("../src/shell/capabilities");
  const { assistantAccepted } = await import("@utopia/ai/layers");
  const allow = () => scope(["consent.allow"], true).run("consent.allow", { id: "x", seen: "s" } as never);
  more = { permissions: ["camera"] };
  await allow();
  expect(assistantAccepted("x")).toBe(false);
  more = null;
  await allow();
  expect(assistantAccepted("x")).toBe(true);
});
