// @vitest-environment jsdom
// Settings, Backup: with "Import a backup" written out the buttons are too wide for one line on a phone, so their row wraps.
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const { SysApp } = await import("../src/shell/sys");

it("the button is named in full, and its row may wrap", async () => {
  render(<SysApp id="backup" />);
  let row = (await screen.findByRole("button", { name: "Import a backup" })) as HTMLElement | null;
  expect(row!.textContent).toContain("Import a backup");
  while (row && getComputedStyle(row).flexDirection !== "row") row = row.parentElement;
  while (row && row.querySelectorAll('[role="button"], button').length < 2) row = row.parentElement;
  expect(getComputedStyle(row!).flexWrap).toBe("wrap");
});
