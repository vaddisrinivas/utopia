// @vitest-environment jsdom
// The iPhone's own top bar shows 36 points of what stands in it: "+ Sighting" was cut at the top and bottom, and large text outgrew it.
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.doMock("react-native", async (orig) => {
  const rn = await orig<typeof import("react-native")>();
  return { ...rn, Text: ({ maxFontSizeMultiplier, children }: { maxFontSizeMultiplier?: number; children?: string }) => <span data-grows={maxFontSizeMultiplier}>{children}</span> };
});
const { HeadPrimary, PublishHead } = await import("@utopia/core/chrome"), { Platform } = await import("react-native");
it("the bar's button fits the bar, and so does its label with the largest text", () => {
  (Platform as { OS: string }).OS = "ios";
  render(<><PublishHead primary={{ key: "p", label: "+ Sighting", run: () => undefined }} extra={[]} /><HeadPrimary accent="#4338ca" text="#ffffff" /></>);
  expect(parseFloat(getComputedStyle(screen.getByRole("button", { name: "+ Sighting" })).height)).toBeLessThanOrEqual(36);
  expect(Number(screen.getByText("+ Sighting").dataset.grows)).toBeLessThanOrEqual(1.5);
});
