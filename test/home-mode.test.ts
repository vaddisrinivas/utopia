// Home's page follows the mode on (docs/guide/modes.md): only the chosen apps' widgets, none in Simple; Edit mode shows all of them.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("../src/shell/commands", () => ({ commandOf: () => undefined, command: async () => ({ ok: true, text: "" }), pref: () => undefined }));
await import("../src/shell/sys/page");
const { scope } = await import("../src/shell/capabilities");
const { page } = await import("@utopia/device/page");
const M = await import("@utopia/device/modes");

const drawn = () => (scope(["page"], true).state() as unknown as { page: { blocks: { id: string }[] } }).page.blocks.map((b) => b.id);
const edit = (on: boolean) => scope(["page.edit"], true).run("page.edit", { on });

describe("Home's page in a mode", () => {
  it("draws only the mode's widgets, keeps other blocks, and shows all while editing", async () => {
    page.set([{ id: "t", type: "text", text: "hi" }, { id: "wa", type: "widget", app: "a", widget: "x", size: "s" }, { id: "wb", type: "widget", app: "b", widget: "x", size: "s" }]);
    expect(drawn()).toEqual(["t", "wa", "wb"]);
    M.saveMode({ id: "drive", name: "Drive", widgets: ["b"] });
    await M.enterMode("drive");
    expect(drawn()).toEqual(["t", "wb"]);
    edit(true);
    expect(drawn()).toEqual(["t", "wa", "wb"]);
    edit(false);
    M.saveMode({ id: "simple", name: "Simple", plain: true });
    await M.enterMode("simple");
    expect(drawn()).toEqual(["t"]);
  });
});
