// Settings › Appearance: of two taps the later one stands, and a setting that fails is said.
// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined }));
vi.doMock("expo-router", () => ({ router: {} }));

const later = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const open = async () => {
  await import("../src/shell/sys/appearance");
  await import("../src/shell/sys/shared");
  const { scope } = await import("../src/shell/capabilities");
  return scope(["appearance", "settings.set"], true);
};
const set = (sys: Awaited<ReturnType<typeof open>>, what: string, v: string) => Promise.resolve(sys.run("settings.set", { what, v } as never));
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  localStorage.setItem("utopia:themePacks", JSON.stringify({ mine: { name: "Mine" } }));
});

it("the later of two taps wins, also when the first is a theme not installed yet", async () => {
  vi.doMock("@utopia/theme/packs", async (real) => { await later(300); return real(); }); // a slow line
  const sys = await open();
  await sys.warm();
  const first = set(sys, "pack", "green-screen");
  await later(50);
  await Promise.all([first, set(sys, "pack", "mine")]);
  expect(localStorage.getItem("utopia:themePack")).toBe("mine");
});
it("a setting that fails is said, and nothing is chosen", async () => {
  vi.doMock("@utopia/theme/packs", () => ({ installThemePack: () => { throw new Error("No room"); } }));
  await expect(set(await open(), "pack", "green-screen")).rejects.toThrow("No room");
  expect(localStorage.getItem("utopia:themePack")).toBeNull();
});
it("the other settings still save", async () => {
  vi.doUnmock("@utopia/theme/packs");
  const sys = await open();
  for (const [what, v] of [["digits", "native"], ["calendar", "indian"], ["lang", "fr"], ["density", "compact"], ["pack", "mine"]]) await set(sys, what, v);
  expect(["utopia:lang", "utopia:density", "utopia:themePack"].map((k) => localStorage.getItem(k))).toEqual(["fr", "compact", "mine"]);
});
