// @vitest-environment jsdom
// The phone's own bar (three buttons, the home line) lies over the last points of the screen: an app's tabs stand above it, and a page without tabs ends above it.
import { cleanup, render, screen } from "@testing-library/react";
import { Text, View } from "react-native";
import { afterEach, expect, it, vi } from "vitest";

vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
vi.doMock("expo-router", () => ({ router: {}, usePathname: () => "/app/a", useFocusEffect: () => undefined }));
const { theme } = await import("@utopia/theme/theme");
const { AppPage } = await import("@utopia/core/AppView");
const { Tabbed } = await import("../src/shellui/frames");
afterEach(cleanup);
const tab = (key: string) => ({ key, label: key, run: () => undefined }) as never;
const end = () => getComputedStyle(screen.getByText("Save").closest("[data-testid=row]")!.parentElement!).paddingBottom;
const draw = (tabs: never[]) => render(<Tabbed tabs={tabs} accent="#000" show><AppPage><View testID="row"><Text>Save</Text></View></AppPage></Tabbed>);

it("tabs stand above the system's bar, and the page above them adds no room of its own", () => {
  Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
  draw([tab("Today"), tab("Records")]);
  const bar = getComputedStyle(screen.getByRole("tablist")), inset = theme.look.nav.tab.inset;
  expect(parseFloat(bar.marginBottom || "0") + parseFloat(bar.paddingBottom || "0")).toBe(inset + 48);
  expect(end()).toBe("0px");
});

it("a page without tabs ends above the system's bar", () => {
  draw([]);
  expect(end()).toBe("48px");
});
