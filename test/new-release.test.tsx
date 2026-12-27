// @vitest-environment jsdom
// An open web tab keeps running the old page after a newer release's worker takes over: it says so, with a way to reload.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() }, usePathname: () => "/", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const update = vi.fn(async () => undefined), sw = Object.assign(new EventTarget(), { controller: {}, getRegistration: async () => ({ update }) });
Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
const { SaveBanner } = await import("../src/shellui/frames");
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));
afterEach(cleanup);

describe("a newer release, with the web app already open", () => {
  it("looks for one when the tab comes back into view", async () => {
    render(<SaveBanner />);
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(update).toHaveBeenCalled();
  });
  it("says nothing until the new worker takes over, then offers a reload", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...location, reload });
    render(<SaveBanner />);
    await settle();
    expect(screen.queryByRole("button", { name: /new version/i })).toBeNull();
    await act(async () => void sw.dispatchEvent(new Event("controllerchange")));
    fireEvent.click(screen.getByRole("button", { name: /new version/i }));
    expect(reload).toHaveBeenCalled();
  });
});
