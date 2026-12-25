// @vitest-environment jsdom
// Every Settings section opened by its link (/settings/<id>) on a phone: it shows something of its own, or the link lands on Settings' start page.
// A section that throws keeps its page, with a way out, and the next section is drawn as ever.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const at = vi.hoisted(() => ({ id: "", broken: false, went: [] as string[] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: (to: string) => void at.went.push(to), back: vi.fn(), canGoBack: () => true, canDismiss: () => false },
  usePathname: () => `/settings/${at.id}`, useLocalSearchParams: () => ({ id: at.id }), useNavigation: () => ({ canGoBack: () => true }), useFocusEffect: () => undefined,
  Stack: { Screen: () => null }, Redirect: ({ href }: { href: string }) => <div data-testid="redirect">{href}</div>, Link: View,
}));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("../src/shell/keys", () => ({ installKeys: () => () => undefined, shortcuts: () => [] })); // a phone's (keys.ts); vitest would take the web's
vi.doMock("../src/shell/sys", async (orig) => {
  const real = await orig<typeof import("../src/shell/sys")>();
  const broken = () => { if (at.broken) throw new Error("the devices list is not an array"); return <View testID="devices-page">devices</View>; };
  return { ...real, system: (...a: Parameters<typeof real.system>) => (a[0] === "devices" ? broken : real.system(...a)) };
});
vi.setConfig({ testTimeout: 180_000 });
await import("@utopia/tools/register");
const { default: Section } = await import("../src/app/settings/[id]");
const { SECTION_META, listed } = await import("../src/shell/settings/catalog");
const { SECTIONS, sections } = await import("../src/shell/settings");

const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));
const open = async (id: string) => { cleanup(); at.id = id; const r = render(<Section />); await settle(); await settle(); return r; };
afterEach(() => { cleanup(); at.broken = false; at.went.length = 0; });

describe("a Settings link on a phone", () => {
  it.each(SECTION_META.map((m) => m.id).filter((id) => id !== "devices"))("%s shows something of its own, or leads to the start page", async (id) => {
    const r = await open(id);
    const away = screen.queryByTestId("redirect");
    if (away) return expect(away.textContent).toBe("/settings");
    const own = (r.container.textContent ?? "").replace("Learn more", "").trim();
    expect(own.length > 0 || r.container.querySelector("input, textarea") !== null, `${id} is empty`).toBe(true);
  });
  it("lists nothing a phone has no use for", () => {
    const ids = sections().map((s) => s.id);
    expect(ids).not.toContain("shortcuts");
    expect(ids).not.toContain("design");
    expect(listed([], () => false).length).toBeGreaterThan(20);
    expect(SECTIONS).toHaveLength(SECTION_META.length);
  });
  it("a section that throws says so on its own page, with a way out that works", async () => {
    at.broken = true;
    await open("devices");
    expect(screen.getByText("the devices list is not an array")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(at.went).toEqual(["/"]);
    at.broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByTestId("devices-page")).toBeTruthy();
  });
  it("and the next section is drawn", async () => {
    at.broken = true;
    const r = await open("devices");
    at.id = "you";
    r.rerender(<Section />);
    await settle();
    expect(screen.queryByText("the devices list is not an array")).toBeNull();
    expect(screen.getByText("Your name")).toBeTruthy();
  });
});
