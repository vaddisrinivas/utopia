// @vitest-environment jsdom
// A link that leads nowhere shows a plain page with a way home, not the router's developer sitemap: the `notfound` system app.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false };
vi.doMock("expo-router", () => ({ router }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");

it("says what happened, that nothing is lost, and goes Home on a tap", async () => {
  const sys = SYSTEM.notfound;
  const text = JSON.stringify(sys.app);
  expect(text).toContain("That page doesn't exist");
  expect(text).toMatch(/Your apps and data are untouched/);
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => ({ ...common() }), native: async (k, a) => sys.run!(k.slice(4), (a ?? {}) as never, {}) });
  await rt.onAction({ action: { name: "home", context: {} } } as never);
  expect(router.replace).toHaveBeenCalledWith("/");
});

it("create gate note and privacy switch bind real paths", async () => {
  const { readFileSync } = await import("node:fs");
  expect(readFileSync("apps/system/create.utopia.json", "utf8")).not.toMatch(/"text": \{"path": "note"\}/);
  expect(readFileSync("apps/system/privacy.utopia.json", "utf8")).toMatch(/"metricsSw"[^\n]*"@path": "\/\$sys\/privacy\/metricsOn"/);
});
