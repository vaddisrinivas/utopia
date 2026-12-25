// @vitest-environment jsdom
// What takes a finger is 44 px even where the drawing is smaller, never over its neighbour; two rows with one name are told apart; and Text and Heatmap show what was meant.
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { theme } from "@utopia/theme/theme";
import { parseV1 } from "./support/v1";

vi.mock("@utopia/core/mdView", () => ({ MdView: ({ text }: { text: string }) => <span data-testid="markdown">{text}</span> })); // the real one is a stub in tests: what is checked is which text goes to it
const draw = (dataModel: object, components: object[]) => {
  const pkg = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t", actions: { x: [{ back: true }] } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] });
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};
const px = (v: string) => Number.parseFloat(v) || 0;
const box = (e: HTMLElement) => { const s = getComputedStyle(e.parentElement!); return { top: px(s.top), foot: px(s.top) + px(s.height), left: px(s.left), right: px(s.left) + px(s.width) }; };

it("a short event takes a finger in the free time around it, and stops half way to the next", () => {
  draw({ ev: [{ id: "a", title: "Stand-up", date: "2026-12-21", time: "09:00", mins: 15 }, { id: "b", title: "Call", date: "2026-12-21", time: "09:30", mins: 15 }, { id: "c", title: "Stand-up", date: "2026-12-22", time: "20:00", mins: 15 }] },
    [{ id: "root", component: "TimeGrid", data: { "@path": "/ev" }, date: "2026-12-20", days: 7, action: { event: { name: "x" } } }]);
  const [a, b, c] = [/^Stand-up, Monday, 09:00/, /^Call, 09:30/, /^Stand-up, Tuesday/].map((name) => box(screen.getByRole("button", { name })));
  expect(c.foot - c.top).toBeCloseTo(theme.minTarget);
  expect(a.foot).toBeLessThanOrEqual(b.top);
  expect(b.foot - b.top).toBeGreaterThan(30);
});
it("a one-day bar on a timeline is 44 px tall and as wide where the lane is free", () => {
  draw({ ev: [{ id: "a", title: "One", date: "2026-12-21" }, { id: "b", title: "Next", date: "2026-12-22" }, { id: "c", title: "Far", date: "2026-12-28" }] },
    [{ id: "root", component: "TimeGrid", layout: "timeline", data: { "@path": "/ev" }, date: "2026-12-20", days: 14, action: { event: { name: "x" } } }]);
  const [a, b, c] = ["One", "Next", "Far"].map((n) => box(screen.getByRole("button", { name: new RegExp(`^${n}`) })));
  expect(c.right - c.left).toBeCloseTo(theme.minTarget);
  expect(c.foot - c.top).toBeGreaterThanOrEqual(theme.minTarget);
  expect(a.right).toBeLessThanOrEqual(b.left + 0.01);
});
it("a switch, a chip and a handle are 44 px", () => {
  draw({ on: true, v: ["a"], l: [{ id: "1", name: "One" }, { id: "2", name: "Two" }] }, [{ id: "root", component: "Column", children: ["s", "c", "o"] }, { id: "s", component: "CheckBox", variant: "switch", label: "Round up", value: { "@path": "/on" } },
    { id: "c", component: "ChoicePicker", displayStyle: "chips", variant: "mutuallyExclusive", options: [{ label: "x1", value: "a" }, { label: "x2", value: "b" }], value: { "@path": "/v" } }, { id: "o", component: "List", drag: true, children: { path: "/l", componentId: "t" } }, { id: "t", component: "Text", text: { "@path": "name" } }]);
  expect(px(screen.getByRole("switch").style.height)).toBe(theme.minTarget);
  expect(px(getComputedStyle(screen.getByRole("radio", { name: "x1" })).minWidth)).toBe(theme.minTarget);
  expect(px(getComputedStyle(screen.getByRole("button", { name: "Reorder One" })).minWidth)).toBe(theme.minTarget);
});
it("a bar chart is one picture that says its values, its bars no Tab stops", async () => {
  draw({ l: [{ label: "Ana", value: 12 }, { label: "Ben", value: 7 }] }, [{ id: "root", component: "Chart", variant: "bar", title: "Paid", data: { "@path": "/l" } }]);
  const pic = await screen.findByRole("img", { name: "Paid: Ana 12, Ben 7" });
  expect(pic.querySelector("[inert]")).not.toBeNull();
});
it("two rows with one name: their buttons also say the day, or what else differs", () => {
  draw({ l: [{ id: "1", name: "Coffee", date: "2026-12-01", amount: 3 }, { id: "2", name: "Coffee", date: "2026-12-02", amount: 3 }, { id: "3", name: "Rent", date: "2026-12-02", amount: 9 }] },
    [{ id: "root", component: "List", children: { path: "/l", componentId: "b" } }, { id: "b", component: "Button", child: "t", action: { event: { name: "x" } } }, { id: "t", component: "Text", text: "Edit" }]);
  const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
  expect(new Set(names).size).toBe(3);
  expect(names[0]).toMatch(/^Edit: Coffee, .*1/);
  expect(names[2]).toBe("Edit: Rent");
});
it("~~done~~ is drawn as markdown (struck through), not written out", async () => {
  draw({}, [{ id: "root", component: "Text", text: "~~Call the plumber~~" }]);
  expect((await screen.findByTestId("markdown")).textContent).toBe("~~Call the plumber~~");
});
it("a month's name over a heatmap is wider than its week: never cut to A...", () => {
  draw({ l: [{ date: "2026-12-02" }] }, [{ id: "root", component: "Heatmap", data: { "@path": "/l" }, weeks: 8, end: "2026-12-20" }]);
  const s = getComputedStyle(screen.getByText("Nov"));
  expect(px(s.maxWidth)).toBe(px(s.width));
  expect(px(s.width)).toBeGreaterThanOrEqual(34);
});
