// @vitest-environment jsdom
// The Safari note floats over whatever page is open: it needs a solid backing, or the text behind it mixes in.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() }, usePathname: () => "/", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", configurable: true });
const { KeepNote } = await import("../src/shellui/frames");
const { introSeen } = await import("../src/shell/introState");
afterEach(cleanup);

const solid = (c: string) => /^rgb\(/.test(c) || /^rgba\(.*,\s*1(\.0+)?\)$/.test(c);

describe("the Safari note over a page", () => {
  it("has a solid backing", async () => {
    localStorage.setItem("utopia:intro", "1");
    expect(introSeen()).toBe(true);
    render(<KeepNote />);
    let el: HTMLElement | null = await screen.findByRole("alert", {}, { timeout: 5000 });
    const backings: string[] = [];
    for (; el; el = el.parentElement) backings.push(getComputedStyle(el).backgroundColor);
    expect(backings.filter(solid), backings.join(" | ")).not.toHaveLength(0);
  });
});
