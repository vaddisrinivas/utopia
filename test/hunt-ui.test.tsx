// @vitest-environment jsdom
// What a person sees on the built-in screens (hunt of 27 December): no heading over nothing, no word only we know, arrows that follow the language.
import { act, cleanup, render } from "@testing-library/react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-quick-actions", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const { SysApp } = await import("../src/shellui/sysHost"), { parsePackage } = await import("@utopia/runtime/package");
const { SYSTEM } = await import("../src/shell/sys/registry");

const calm = async () => { for (let was = "", same = 0, i = 0; i < 80 && same < 3; i++) { await act(() => new Promise((r) => setTimeout(r, 10))); const now = document.body.innerHTML; same = now === was ? same + 1 : 0; was = now; } };
const open = async (id: string) => { await SYSTEM[id]!.load?.(); render(<SysApp id={id} />); await calm(); return document.body.textContent ?? ""; };
beforeEach(() => localStorage.clear());
afterEach(() => (cleanup(), document.documentElement.removeAttribute("dir")));

const wraps = (label: string) => { let e = [...document.querySelectorAll<HTMLElement>('[aria-label],[role="button"],button')].find((x) => (x.getAttribute("aria-label") ?? x.textContent) === label)?.parentElement; for (; e; e = e.parentElement) if (getComputedStyle(e).flexWrap === "wrap") return true; return false; };
const swatch = () => [...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")!).find((l) => l.startsWith("Colour "))!;
it("arrows point the way the language reads", async () => {
  const { glyph } = await import("@utopia/ui/glyph");
  const flipped = (n: string) => JSON.stringify((glyph(n) as { props: { style?: unknown } }).props.style ?? "").includes('"scaleX":-1'); // the drawn icon is a stand-in in tests, so its style is read
  expect(["chevron-right", "arrow-left-circle-outline", "home"].map(flipped)).toEqual([false, false, false]);
  document.documentElement.dir = "rtl";
  expect(["chevron-right", "arrow-left-circle-outline", "home", "chevron-down"].map(flipped)).toEqual([true, true, false, false]);
});
it("Backup shows no 'go back to a time' line while there is no time to go back to", async () => {
  expect(await open("backup")).not.toContain("Or go back to how everything was at a time");
});
it("Devices: the relay box of a recovery is empty and says what empty means, not the bare word nostr", async () => {
  await open("devices");
  const box = document.querySelector<HTMLInputElement>('input[aria-label="Relay"]')!;
  expect(box.value).toBe("");
  expect(box.placeholder).toBe("Relay URL (optional; blank uses the public one)");
});
it("Home screen: every layout and every colour is on the screen, on a second line where the first is full", async () => {
  await open("home");
  expect([wraps("Command"), wraps(swatch())]).toEqual([true, true]);
});
it("Privacy: the words before the usage switch give way, so the switch stays on the screen; an app's permissions are in plain words", async () => {
  const { library } = await import("@utopia/device/device"), { readFileSync } = await import("node:fs");
  library.install(parsePackage(JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8"))));
  const text = await open("privacy");
  expect(text).toContain("the camera · notifications");
  expect(text).not.toContain("notify");
  const words = [...document.querySelectorAll<HTMLElement>("*")].find((x) => !x.children.length && x.textContent?.startsWith("Usage counts on/off"))!;
  let grows = false; for (let e: HTMLElement | null = words; e && !e.querySelector('[role="switch"],input'); e = e.parentElement) grows ||= getComputedStyle(e).flexGrow === "1";
  expect(grows).toBe(true);
});
