// @vitest-environment jsdom
// Settings › About & help says which Utopia this is (the web has no app-info screen to look it up in).
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import expo from "../app.json";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() }, usePathname: () => "/settings/g/about", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
const { SysApp } = await import("../src/shellui/sysHost");

it("shows the version on the About & help page", async () => {
  render(<SysApp id="sections" params={{ group: "about" }} />);
  expect(await screen.findByText(`Version ${expo.expo.version}`, {}, { timeout: 5000 })).toBeTruthy();
});
