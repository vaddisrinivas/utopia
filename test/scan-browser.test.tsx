// @vitest-environment jsdom
// The scanner in a browser, which has no settings to open: Allow camera asks again after a no.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-camera", () => ({ Camera: { getCameraPermissionsAsync: async () => ({ granted: false, canAskAgain: false }) } }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const { SysApp } = await import("../src/shell/sys"), { camera } = await import("../src/shell/sys/scan"), { Linking } = await import("react-native");

it("Allow camera asks again after a no", async () => {
  const ask = vi.fn();
  expect("openSettings" in Linking).toBe(false); // as in a browser
  Object.assign(camera, { granted: false, ask });
  render(<SysApp id="scan" />);
  await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Allow camera" })));
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
});
