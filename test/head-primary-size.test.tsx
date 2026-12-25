// @vitest-environment jsdom
// The head bar's main action ("+ Item") is as large as a finger needs: hitSlop does nothing on the web.
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
const { HeadPrimary, PublishHead } = await import("@utopia/core/chrome");
it("is 44 px high", () => {
  render(<><PublishHead primary={{ key: "p", label: "+ Item", run: () => undefined }} extra={[]} /><HeadPrimary accent="#4338ca" text="#ffffff" /></>);
  expect(parseFloat(getComputedStyle(screen.getByRole("button", { name: "+ Item" })).height)).toBeGreaterThanOrEqual(44);
});
