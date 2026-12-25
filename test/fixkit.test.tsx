// @vitest-environment jsdom
// Shared controls: plain-string choices, number fields that never store words, whole chart labels, heading line height, keyboard sliders.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { theme } from "@utopia/theme/theme";
import { fitLabels } from "@utopia/kit/components/chartLabels";
import { headingLine, mdBlocks } from "@utopia/kit/components/headed";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

// The markdown library is stubbed in tests: show the line height a heading is given.
vi.mock("react-native-markdown-display", () => ({ default: (p: { children: string; style: { heading2: { lineHeight?: number } } }) => <span data-testid="md" data-line={p.style.heading2.lineHeight}>{p.children}</span>, MarkdownIt: () => ({}) }));
const show = (components: Record<string, unknown>[], data: Record<string, unknown> = {}) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, ...data }, components: [{ id: "root", component: "Column", children: components.map((c) => String(c.id)) }, ...components] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};
const P = (path: string) => ({ "@path": path });

describe("ChoicePicker with plain strings", () => {
  it("names each chip and stores the name picked", () => {
    const rt = show([{ id: "p", component: "ChoicePicker", label: "I am", displayStyle: "chips", value: P("/ui/me"), options: P("/players") }], { players: ["Ann", "Ben"] });
    expect(screen.getByRole("radio", { name: "Ann" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Ben" }));
    expect(rt.read("/ui/me")).toEqual(["Ben"]);
  });
});

describe("number TextField", () => {
  const field = (n: unknown) => show([{ id: "f", component: "TextField", label: "Goal", variant: "number", value: P("/ui/n") }], { ui: { n } });
  const box = () => screen.getByLabelText("Goal") as HTMLInputElement;
  const type = (t: string) => fireEvent.change(box(), { target: { value: t } });
  it("keeps words on screen with a message and stores none of them", () => {
    const rt = field("");
    type("Sample text");
    expect(box().value).toBe("Sample text");
    expect(rt.read("/ui/n")).toBe("");
    expect(screen.getByText("Enter a number")).toBeTruthy();
  });
  it("stores decimals, negatives and empty as typed; partial input stays without a message", () => {
    const rt = field("");
    for (const t of ["4.5", "-3", "4.", "4,5", ""]) { type(t); expect(box().value).toBe(t); expect(rt.read("/ui/n")).toBe(t); }
    type("-");
    expect(box().value).toBe("-");
    expect(rt.read("/ui/n")).toBe("");
    expect(screen.queryByText("Enter a number")).toBeNull();
    type("-2");
    expect(rt.read("/ui/n")).toBe("-2");
  });
  it("opens a value already saved as text", () => {
    field("a lot");
    expect(box().value).toBe("a lot");
    expect(screen.getByText("Enter a number")).toBeTruthy();
  });
  it("drops held words when the data changes", () => {
    const rt = field("5");
    type("5x");
    fireEvent.click(screen.getByRole("button", { name: "Increase Goal" }));
    expect(rt.read("/ui/n")).toBe("6");
    expect(box().value).toBe("6");
  });
});

describe("chart labels", () => {
  it("shows fewer labels, each with room for its words", () => {
    const names = ["2026-12-01", "Pocket money", "Birthday gift", "Lemonade", "Chores", "Savings"];
    const out = fitLabels(names, 30, 11);
    const shown = out.filter((o) => o.label);
    expect(shown.length).toBeLessThan(names.length);
    for (const o of shown) expect(o.labelWidth).toBeGreaterThanOrEqual(Math.max(...o.label.split(" ").map((w) => w.length)) * 11 * 0.6);
  });
  it("leaves out a label that would hang off the chart's end", () => {
    const out = fitLabels(["12/19", "12/20", "12/21"], 20, 11);
    expect(out[2].label).toBe("");
  });
  it("shows every label when there is room", () => {
    expect(fitLabels(["Mon", "Tue"], 80, 11).map((o) => o.label)).toEqual(["Mon", "Tue"]);
  });
});

describe("headings", () => {
  it("a heading's line is taller than its letters", () => {
    for (const n of [1, 2, 3]) expect(headingLine(`${"#".repeat(n)} Quizzes`)).toBeGreaterThan([theme.font.title, theme.font.h2, theme.font.h3][n - 1]);
    expect(headingLine("plain")).toBeUndefined();
  });
  it("splits headings from text, leaving code fences whole", () => {
    expect(mdBlocks("## A\ntext\n```\n# not\n```\n# B")).toEqual(["## A", "text\n```\n# not\n```", "# B"]);
  });
  it("renders a markdown heading with that line height", async () => {
    show([{ id: "t", component: "Text", text: "## Still to find" }]);
    const el = await screen.findByTestId("md");
    expect(el.getAttribute("data-line")).toBe(String(headingLine("## x")));
  });
});

describe("Slider on web", () => {
  it("is a focusable range input that writes what it is moved to", () => {
    const rt = show([{ id: "s", component: "Slider", label: "Volume", min: 0, max: 100, value: P("/ui/v") }], { ui: { v: 20 } });
    const el = screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement;
    expect(el.tagName).toBe("INPUT");
    el.focus();
    expect(document.activeElement).toBe(el);
    fireEvent.change(el, { target: { value: "21" } });
    expect(rt.read("/ui/v")).toBe(21);
  });
});
