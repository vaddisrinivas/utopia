// @vitest-environment jsdom
// Android's three-button bar or taskbar takes the taps over the screen's foot, or its side: the sidebar's last row (Inbox, Discover, Settings) stands above it, whatever the look. An iPad and the web keep their sidebar as it is.
import { cleanup, render, screen } from "@testing-library/react";
import * as RN from "react-native";
import { afterEach, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ insets: { top: 0, bottom: 0, left: 0, right: 0 } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, requireNativeModule: () => ({}), NativeModule: class {}, SharedObject: class {}, EventEmitter: class {} }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: RN.View, useSafeAreaInsets: () => at.insets }));
vi.doMock("expo-router", () => ({ router: {}, usePathname: () => "/", useFocusEffect: () => undefined }));
vi.doMock("../src/shellui/sysHost", () => ({ SysApp: () => null }));
vi.doMock("../src/shellui/bars", () => ({ useRail: () => true, useTabs: () => false }));
const { theme } = await import("@utopia/theme/theme"), { NavSlot } = await import("../src/shellui/frames");
const { useContext } = await import("react"), { Content } = await import("@utopia/core/layout");
const os = RN.Platform.OS, look = theme.look.nav.inset;
afterEach(() => { cleanup(); RN.Platform.OS = os; theme.look.nav.inset = look; });

const width = vi.fn<(w: number | null) => void>(), Page = () => { width(useContext(Content)); return null; };
const px = (v: string) => parseFloat(v || "0");
function draw(on: string, insets: Partial<typeof at.insets>, inset = look) {
  RN.Platform.OS = on as never; theme.look.nav.inset = inset; at.insets = { top: 24, bottom: 0, left: 0, right: 0, ...insets };
  vi.spyOn(RN.Dimensions, "get").mockReturnValue({ width: 800, height: 1280, scale: 2, fontScale: 1 });
  render(<NavSlot path="/"><Page /></NavSlot>);
  const bar = screen.getByRole("navigation"), s = getComputedStyle(bar), row = getComputedStyle(bar.parentElement!);
  const out = { foot: px(s.marginBottom) + px(s.paddingBottom), left: px(row.paddingLeft), right: px(row.paddingRight), wide: width.mock.lastCall![0] };
  cleanup();
  return out;
}

for (const inset of [0, 12]) it(`the sidebar ends above Android's bar (look's margin ${inset})`, () => {
  const free = draw("android", {}, inset), bar = draw("android", { bottom: 60 }, inset);
  expect(bar.foot - free.foot).toBe(60);
});
it("a bar at the side takes its room from the row, and the page knows its width", () => {
  const free = draw("android", {}), left = draw("android", { left: 48 }), right = draw("android", { right: 48 });
  expect([left.left - free.left, right.right - free.right]).toEqual([48, 48]);
  expect([left.wide, right.wide]).toEqual([free.wide! - 48, free.wide! - 48]);
});
it("an iPad's and the web's sidebar stay as they are", () => {
  for (const on of ["ios", "web"]) expect(draw(on, { bottom: 20, left: 59, right: 59 })).toEqual(draw(on, {}));
});
