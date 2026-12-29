// Removing a theme or language pack that isn't in use leaves the one in use alone.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined }));
vi.doMock("expo-router", () => ({ router: {} }));

it("keeps the chosen pack", async () => {
  await import("../src/shell/sys/appearance");
  await import("../src/shell/sys/language");
  const { scope } = await import("../src/shell/capabilities"), sys = scope(["appearance.remove", "language.remove"], true), ls = localStorage;
  ls.setItem("utopia:themePacks", JSON.stringify({ a: { name: "A" }, b: { name: "B" } }));
  ls.setItem("utopia:themePack", "a");
  await sys.run("appearance.remove", { v: "b" } as never);
  expect(ls.getItem("utopia:themePack")).toBe("a");
  await sys.run("appearance.remove", { v: "a" } as never);
  expect([ls.getItem("utopia:themePack"), ls.getItem("utopia:themePacks")]).toEqual([null, "{}"]);
  ls.setItem("utopia:langPacks", JSON.stringify({ sw: { name: "Kiswahili", strings: {} } }));
  ls.setItem("utopia:lang", "fr");
  await sys.run("language.remove", { v: "sw" } as never);
  expect(ls.getItem("utopia:lang")).toBe("fr");
});

it("a theme Utopia brings is offered, put in when chosen, and offered again once removed", async () => {
  await import("../src/shell/sys/appearance");
  await import("../src/shell/sys/shared");
  const { scope } = await import("../src/shell/capabilities"), sys = scope(["appearance", "appearance.remove", "settings.set"], true), ls = localStorage;
  ls.clear();
  ls.setItem("utopia:themePacks", JSON.stringify({ mine: { name: "Mine" } }));
  type Pill = { on: { id: string; label: string }[]; off: { id: string; label: string }[] };
  const row = () => (sys.state().appearance as { pack: Pill[] }).pack.flatMap((p) => [...p.on, ...p.off]).map((p) => p.label);
  expect(row().slice(1)).toEqual(["Mine"]); // not read before the screen opens
  await sys.warm();
  expect(row()).toEqual(expect.arrayContaining(["Mine", "Green screen", "Night market"]));
  await sys.run("settings.set", { what: "pack", v: "green-screen" } as never);
  expect(ls.getItem("utopia:themePack")).toBe("green-screen");
  expect(Object.keys(JSON.parse(ls.getItem("utopia:themePacks")!))).toEqual(["mine", "green-screen"]);
  expect(row().filter((l) => l === "Green screen")).toHaveLength(1);
  await sys.run("appearance.remove", { v: "green-screen" } as never);
  expect(ls.getItem("utopia:themePack")).toBeNull();
  expect(row()).toContain("Green screen");
  await sys.run("settings.set", { what: "pack", v: "nope" } as never);
  expect(ls.getItem("utopia:themePack")).toBeNull();
});
