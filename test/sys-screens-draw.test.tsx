// @vitest-environment jsdom
// Every built-in screen, opened the way the app opens it (SysApp: the shipped JSON, parsed and drawn), with the three switches of a release off and on. A screen over
// the limit of components isn't opened at all: on 23 December 2026 Devices was at 403 of 400.
import { act, cleanup, render } from "@testing-library/react";
import { readdirSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-quick-actions", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const { SysApp } = await import("../src/shellui/sysHost"), { parsePackage } = await import("@utopia/runtime/package");
const { SYSTEM } = await import("../src/shell/sys/registry"), dev = await import("../src/shell/sys/dev");
Object.assign(SYSTEM, { design: dev.design, eval: dev.evalScreen, debug: dev.debugScreen }); // only a build for developers has these three
const switches = (await import("@utopia/util/switches.json")).default as Record<string, boolean>;

const LIMIT = 400, ROOM = 10; // packages/runtime/package.ts; the next sentence should be red here, not in front of a person
const ids = Object.keys(SYSTEM).sort(), files = readdirSync("apps/system").map((f) => f.replace(/\.utopia\.json$/, "")).map((f) => (f === "nav" ? "navbar" : f));
type Msg = { createSurface?: { components?: unknown[] } };
const calm = async () => { for (let was = "", same = 0, i = 0; i < 80 && same < 3; i++) { await act(() => new Promise((r) => setTimeout(r, 10))); const now = document.body.innerHTML; same = now === was ? same + 1 : 0; was = now; } };
beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("the list is every built-in screen there is", () => { expect(ids.length).toBeGreaterThan(20); expect(ids).toEqual([...files, "bootstrap"].sort()); /* the start screen has its own folder, bootstrap/ */ });
it.each(ids)(`%s has room for at least ${ROOM} more components`, (id) => {
  for (const m of (SYSTEM[id]!.app as { messages: Msg[] }).messages) expect(m.createSurface?.components?.length ?? 0).toBeLessThanOrEqual(LIMIT - ROOM);
});
it("debug passes the check it is opened with: drawn, it needs the recordings, by a require vitest can't make", () => { expect(() => parsePackage(SYSTEM.debug!.app, true)).not.toThrow(); });
describe.each([["off", false], ["on", true]] as const)("with all switches %s", (_name, on) => {
  beforeEach(() => { for (const k of Object.keys(switches)) switches[k] = on; });
  it.each(ids.filter((id) => id !== "debug"))("%s opens", async (id) => {
    await SYSTEM[id]!.load?.(); // unloaded it would draw nothing, and nothing is no failure
    render(<SysApp id={id} />);
    await calm();
    expect(document.body.textContent).not.toMatch(/Something went wrong/);
  });
});
