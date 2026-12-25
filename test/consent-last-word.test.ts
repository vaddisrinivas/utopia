// @vitest-environment jsdom
// The person's yes holds for what the permission page showed, and a restore never gives back more than their last word.
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: () => true } }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { links, perms } = await import("@utopia/runtime/perms");
const { SYSTEM } = await import("../src/shell/sys");
const { AppRuntime } = await import("@utopia/runtime/runtime");

const app = (grants = ["share"], text = "hi") => parsePackage({ spec: "2", name: "Tiny", description: "A fixture", utopia: { id: "tiny", permissions: { grants } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text }] } }] }, true);
beforeEach(() => localStorage.clear());

/** The page as it is drawn, and a tap on its Allow button: what it was drawn from is what the tap sends. */
const page = async () => {
  await SYSTEM.consent.load?.();
  const c = SYSTEM.consent;
  const rt = new AppRuntime(parsePackage(c.app, true), undefined, { sys: () => ({ consent: c.state?.({ id: "tiny" }) as never }), native: async (kind, args) => void (await c.ops![kind.split(".")[2]]((args ?? {}) as never)) });
  return () => rt.call("allow");
};

describe("Allow holds for what was shown", () => {
  it("allows the app the page showed", async () => {
    library.install(app());
    await (await page())();
    expect(library.granted("tiny")).toBe(true);
  });
  it.each([["asks for more", app(["share", "camera"])], ["is another file with the same asks", app(["share"], "other")]])("not when the app now %s", async (_, next) => {
    library.install(app());
    const tap = await page();
    library.install(next); // an update, a sync or a file, while the page is open
    await tap();
    expect(library.granted("tiny")).toBe(false);
  });
  it("not when an update's short question turned into the whole one", async () => {
    library.install(app());
    library.grant("tiny");
    library.install(app(["share", "camera"])); // the page asks only for the camera
    const tap = await page();
    library.revoke("tiny"); // taken back elsewhere: now it is everything that is asked
    await tap();
    expect(library.granted("tiny")).toBe(false);
  });
});

describe("an older entry in Recently removed", () => {
  /** Allowed and removed; then installed again, `then` is the person's last word, and removed again. The older entry is brought back. */
  const restoreOlder = (then: () => void) => {
    library.install(app());
    library.grant("tiny");
    library.setFlows("tiny", true);
    library.remove("tiny");
    library.install(app());
    library.grant("tiny");
    library.setFlows("tiny", true);
    then();
    library.remove("tiny");
    library.untrash(library.trash()[1]!.at);
  };
  it("does not give back a yes taken back since", () => {
    restoreOlder(() => library.revoke("tiny"));
    expect(library.granted("tiny")).toBe(false);
  });
  it("keeps off what was switched off since", () => {
    restoreOlder(() => { perms.allow("tiny", "share", false); links.set("tiny", "money/expenses", false); library.setFlows("tiny", false); });
    expect([perms.isDenied("tiny", "share"), links.isOff("tiny", "money/expenses"), library.flows("tiny")]).toEqual([true, true, false]);
  });
  it("brings the yes back when nothing was taken back", () => {
    restoreOlder(() => undefined);
    expect([library.granted("tiny"), library.flows("tiny")]).toEqual([true, true]);
  });
});
