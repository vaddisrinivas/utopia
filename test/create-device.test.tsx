// @vitest-environment jsdom
// WR1: on a phone with no key or server, Create offers this device's own AI in one tap, with timer marks per step.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.doMock("expo-clipboard", () => ({ setStringAsync: async () => undefined }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("../src/shell/incoming", () => ({ take: vi.fn(), openCode: vi.fn(), heldFor: vi.fn(), codeKind: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
afterEach(() => { cleanup(); localStorage.clear(); });

it("no key + a native model: one tap switches Create to the device AI and marks the steps", async () => {
  (globalThis as { expo?: unknown }).expo = { modules: { UtopiaVoice: { aiStatus: async () => "available", aiReply: async () => "{}" } } };
  const { SysApp } = await import("../src/shell/sys");
  const { library } = await import("../packages/device/device");
  const { pathMarks } = await import("../packages/ai/deviceModel");
  expect(library.ai()).toBeNull();
  render(<SysApp id="create" params={{ d: "an app" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Use this device's AI" }));
  await waitFor(() => expect(library.aiUrl()).toBe("device"));
  expect(pathMarks.map((m) => m.step)).toEqual(["gate", "chosen"]);
  await screen.findByLabelText("Your idea").catch(() => undefined);
  delete (globalThis as { expo?: unknown }).expo;
});
