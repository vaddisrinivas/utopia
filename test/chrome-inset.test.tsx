// @vitest-environment jsdom
// The phone's own bar (three buttons, the home line) lies over the last points of the screen: an app's tabs stand above it, and a page without tabs ends above it.
import { cleanup, render, screen } from "@testing-library/react";
import { Text, View } from "react-native";
import { afterEach, expect, it, vi } from "vitest";

vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: {}, usePathname: () => "/app/a", useFocusEffect: () => undefined }));
const follows = vi.fn();
vi.doMock("../src/shellui/useScheme", () => ({ useScheme: follows }));
const { theme } = await import("@utopia/theme/theme");
const { AppPage } = await import("@utopia/core/AppView");
const { NavSlot, Tabbed } = await import("../src/shellui/frames");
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

it("an app opens at its top after its permissions were read to the end, and stays where it is under its lock", () => {
  const page = (show: boolean, text: string) => <Tabbed tabs={[]} accent="#000" show={show}><AppPage><View testID="row"><Text>{text}</Text></View></AppPage></Tabbed>;
  const scroller = (text: string) => screen.getByText(text).closest("[data-testid=row]")!.parentElement!.parentElement!.parentElement!;
  const { rerender } = render(page(false, "Allow")), asked = scroller("Allow");
  asked.scrollTop = 241;
  rerender(page(true, "Today"));
  const app = scroller("Today");
  expect([app === asked, app.scrollTop]).toEqual([false, 0]);
  app.scrollTop = 99;
  rerender(page(false, "Today")); rerender(page(true, "Today")); // locked, and open again
  expect([scroller("Today") === app, app.scrollTop]).toEqual([true, 99]);
});

it("the frame around every screen follows the phone's light and dark, told which page is open", () => {
  render(<NavSlot path="/settings"><Text>Page</Text></NavSlot>);
  expect(follows).toHaveBeenCalledWith("/settings");
});
