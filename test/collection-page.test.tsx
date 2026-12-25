// @vitest-environment jsdom
// ADR 0155: a list row is as opaque as before (it hides the swipe action under it) but in the app's own page colour.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { theme } from "@utopia/theme/theme";
const { Ink } = await import("@utopia/core/look"), { Collection } = await import("@utopia/kit/components/Collection");
afterEach(cleanup);
const node = { resolve: (v: { "@path"?: string } | undefined) => (v?.["@path"] === "/rows" ? [{ id: "1", name: "Tea" }] : v), string: (v: unknown) => String(v ?? ""), bool: Boolean, write: () => undefined, run: () => undefined, a11y: {}, style: {} };
const under = (ink: object | null) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 }); window.dispatchEvent(new Event("resize"));
  const view = render(<Ink.Provider value={ink as never}><Collection def={{ children: { path: "/rows" }, item: { title: "name" } }} node={node as never} /></Ink.Provider>);
  const seen: string[] = [];
  for (let e: HTMLElement | null = view.getByText("Tea"); e && e !== view.container; e = e.parentElement) seen.push(getComputedStyle(e).backgroundColor);
  return seen;
};
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
it("rows take the app's page colour, and the usual one without it", () => {
  expect(under({ bg: "#f5ecd7", text: "#1b1b1b", muted: "#4a4438", accent: "#8a4b08" })).toContain("rgb(245, 236, 215)");
  cleanup();
  expect(under(null)).toContain(rgb(theme.color.bg));
});
