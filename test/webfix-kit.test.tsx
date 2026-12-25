// @vitest-environment jsdom
// Line-chart names, calendar month arrows and the other faults WEBCHECK saw in shared controls.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { readFileSync } from "node:fs";
import { loadTypes } from "@utopia/runtime/typefns";
import { compile } from "../scripts/lib/catalog";
import GameView from "@utopia/kit/capabilities/game/GameView";
import { theme } from "@utopia/theme/theme";
// The chart and calendar libraries share one aliased stub file, so one mock: keep its other exports, watch the line chart, and
// draw the calendar's arrows as the library does (a focusable box, with no role or name, around what it is handed to draw).
vi.mock("react-native-calendars", async (stub) => ({ ...(await stub<object>()), Circle: (p: { r: number; fill?: string }) => <circle r={p.r} fill={p.fill} />, LineChart: (p: never) => ((line.props = p), null), Calendar: (p: { renderArrow?: (to: string) => React.ReactNode; theme: object }) => (month.theme = p.theme, <>{["left", "right"].map((d) => <div key={d} tabIndex={0}>{p.renderArrow?.(d)}</div>)}</>) }));
vi.mock("@shopify/react-native-skia", () => ({ Canvas: () => null, Fill: () => null, Group: () => null, ImageSVG: () => null, Skia: {} }));
vi.mock("@utopia/native/SkiaDraw", () => ({ Scene: () => null, useSizes: () => null }));

const line = vi.hoisted(() => ({ props: undefined as undefined | { spacing: number; xAxisLabelTextStyle: { width: number; minWidth?: number; marginLeft?: number } } }));
const month = vi.hoisted(() => ({ theme: undefined as unknown }));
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

describe("line chart names", () => {
  it("are as wide as a whole name even when the points are close, and centred under them", async () => {
    show([{ id: "c", component: "Plot", data: P("/rows"), labelKey: "date", valueKey: "kg" }], { rows: Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${10 + i}`, kg: 100 + i })) });
    await vi.waitFor(() => expect(line.props).toBeDefined());
    const { spacing, xAxisLabelTextStyle: s } = line.props!;
    expect(s.width).toBeGreaterThan(spacing);
    expect(s.minWidth).toBe(s.width);
    expect(s.marginLeft).toBe((spacing - s.width) / 2);
  });
});

describe("calendar month arrows", () => {
  it("say which way they go", async () => {
    show([{ id: "c", component: "Calendar", data: P("/rows"), dateKey: "date", value: P("/ui/day") }], { rows: [] });
    expect(await screen.findByRole("button", { name: "Previous month" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next month" })).toBeTruthy();
  });
});

const openApp = async (id: string, screenId: string) => {
  const pkg = compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  await loadTypes(pkg);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  const view = render(<AppView runtime={rt} />);
  await act(async () => void ((rt.stack = [screenId]), rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: screenId, path: "/", value: rt.data } })));
  return view.container;
};

describe("narrow screens", () => {
  it("a day of the month is at most its own seventh, so it never lies over the next day", async () => {
    show([{ id: "c", component: "Calendar", data: P("/rows"), dateKey: "d" }], { rows: [] });
    await vi.waitFor(() => expect(month.theme).toBeDefined());
    expect((month.theme as Record<string, { base: object }>)["stylesheet.day.basic"].base).toMatchObject({ width: "100%", maxWidth: theme.minTarget });
  });
  it("a game's spoken status, in its 1 px box, is one line and not a letter a line", () => {
    const no = () => undefined;
    render(<GameView game={{ world: { w: 100, h: 100 }, entities: [] } as never} w={320} label="Game" still hosts={[]} level={0} autoplay={false} ok={() => false} onScore={no} onLevel={no} onEnd={no} />);
    expect(getComputedStyle(screen.getAllByText(/^Ready/)[1]).whiteSpace).toBe("nowrap");
  });
});

describe("app screens", () => {
  it("HIIT: the run screen with no circuit picked shows no half-filled round line", async () => {
    expect((await openApp("hiit-circuits", "run")).textContent).not.toMatch(/s work \/|Round\s+of/);
  });
  it("Homework Hub: due dates are read as dates, and the header button fits", async () => {
    const text = (await openApp("homestretch-tasks", "home")).textContent!;
    expect(text).toMatch(/(overdue|due) [A-Z][a-z]{2} \d{1,2}/);
    expect(text).not.toMatch(/(overdue|due) \d{4}-\d{2}-\d{2}/);
    expect(text).toContain("+ Add");
  });
  it("Meal Plan: each day of the week is named by its date", async () => {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1440 }); // day cards, as on a wide window
    act(() => void window.dispatchEvent(new Event("resize")));
    await openApp("nutri-meal-plan-week", "home");
    expect(screen.getAllByRole("button", { name: /^Monday \d/ }).length).toBeGreaterThan(0);
    expect(document.querySelectorAll('[aria-label="Open "]')).toHaveLength(0);
  });
});

describe("a Button as a Modal's trigger", () => {
  it("is the one button, and opens it", async () => {
    show([{ id: "m", component: "Modal", trigger: "b", content: "t" }, { id: "b", component: "Button", child: "l", action: { event: { name: "back" } } }, { id: "l", component: "Text", text: "Attachments" }, { id: "t", component: "Text", text: "No files" }]);
    // every child also shows on its own in this page, so the first "Attachments" is the Modal's trigger
    const all = screen.getAllByRole("button", { name: "Attachments" });
    for (const x of all) expect(x.parentElement!.closest('[role="button"],button')).toBeNull();
    fireEvent.click(all[0]!);
    await vi.waitFor(() => expect(screen.getAllByText("No files")).toHaveLength(2));
  });
});

describe("a menu picker", () => {
  it("raises the boxes around its open list, so later content does not paint over it, and lets go on close", () => {
    show([{ id: "p", component: "ChoicePicker", label: "Category", displayStyle: "menu", value: P("/ui/c"), options: ["All", "Games"] }]);
    const open = screen.getByRole("button", { name: /Choose/ }), box = open.parentElement!.parentElement!;
    fireEvent.click(open);
    expect(box.style.zIndex).toBe("50");
    fireEvent.click(screen.getByRole("option", { name: /Games/ }));
    expect(box.style.zIndex).toBe("");
  });
});

describe("a menu picker's roles", () => {
  it("opens a list box of options and does not call the button and list a radio group", () => {
    show([{ id: "p", component: "ChoicePicker", label: "Category", displayStyle: "menu", value: P("/ui/c"), options: ["All", "Games"] }]);
    const open = screen.getByRole("button", { name: /Choose/ });
    expect(open.closest('[role="radiogroup"]')).toBeNull();
    fireEvent.click(open);
    expect(screen.getByRole("option", { name: /Games/ }).closest('[role="listbox"]')).not.toBeNull();
  });
});

describe("Carousel cards", () => {
  const card = (action?: object) => [{ id: "k", component: "Carousel", data: P("/rows"), ...(action && { action }) }, { id: "o", component: "Text", text: P("/ui/id") }];
  const rows = [{ id: "a", name: "Milk" }, { id: "b", name: "Eggs" }];
  it("with nothing to do is not a button", () => {
    show(card(), { rows });
    expect(screen.getByText("Milk")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
  it("opens its own row, not none", () => {
    const pkg = parsePackage({
      name: "T", description: "t", utopia: { v: 1, id: "t", actions: { edit: [{ set: "/ui/id", to: P("/$event/id") }] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, rows }, components: [{ id: "root", component: "Column", children: ["k", "o"] }, ...card({ event: { name: "edit", context: { id: P("id") } } })] } }]
    });
    const rt = new AppRuntime(pkg, undefined, { save: () => undefined });
    render(<AppView runtime={rt} />);
    fireEvent.click(screen.getByRole("button", { name: "Eggs" }));
    expect(rt.read("/ui/id")).toBe("b");
  });
});

describe("controls are as large as a finger needs (44 px; hitSlop does nothing on the web)", () => {
  const size = (e: HTMLElement) => { const s = getComputedStyle(e), n = (a: string, b: string) => Math.max(parseFloat(a) || 0, parseFloat(b) || 0); return [n(s.width, s.minWidth), n(s.height, s.minHeight)]; };
  const big = (role: string, name: string | RegExp) => { const e = screen.getByRole(role, { name }); expect([name, size(e).every((n) => n >= 44)]).toEqual([name, true]); };
  it("the month arrows", async () => {
    show([{ id: "c", component: "Calendar", data: P("/rows"), dateKey: "d" }], { rows: [] });
    await vi.waitFor(() => screen.getByRole("button", { name: "Next month" }));
    big("button", "Next month"); big("button", "Previous month");
  });
  it("the writing tools and the ink colours", () => {
    show([{ id: "r", component: "RichText", value: P("/ui/t") }, { id: "s", component: "Sketch", value: P("/ui/s") }], { ui: { t: "a", s: "" } });
    big("button", "Bold"); big("radio", "Ink");
  });
  it("the arrows of a board card", () => {
    show([{ id: "b", component: "Board", data: P("/rows"), columns: P("/cols") }], { cols: ["A", "B"], rows: [{ id: "1", status: "A", title: "Paint" }] });
    big("button", /^Move Paint/);
  });
});

it("buttons of a list with one fixed name say their row's name too", () => {
  const action = { event: { name: "x" } };
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { x: [{ set: "/ui/n", to: 1 }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, rows: [{ id: "1", name: "Rent" }, { id: "2", name: "Power" }] }, components: [
      { id: "root", component: "Column", children: ["l", "a"] }, { id: "l", component: "Column", children: { componentId: "row", path: "/rows" } }, { id: "row", component: "Row", children: ["e", "p", "u"] },
      { id: "e", component: "Button", child: "et", action, "@accessibility": { label: "Edit bill" } }, { id: "et", component: "Icon", name: "edit" },
      { id: "p", component: "Button", child: "pt", action }, { id: "pt", component: "Text", text: "Pay" },
      { id: "u", component: "Button", child: "ut", action }, { id: "ut", component: "Text", text: P("name") },
      { id: "a", component: "Button", child: "at", action }, { id: "at", component: "Text", text: "Add" }] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Edit bill: Rent", "Pay: Rent", "Rent", "Edit bill: Power", "Pay: Power", "Power", "Add"]);
});

describe("Pad and Waveform by keyboard", () => {
  it("the arrows move the dot, and it can be reached with Tab", async () => {
    const rt = show([{ id: "p", component: "Pad", label: "Azimuth", x: P("/ui/x"), y: P("/ui/y"), min: 0, max: 100 }], { ui: { x: 50, y: 50 } });
    const s = await screen.findByRole("slider", { name: "Azimuth" });
    expect(s.tabIndex).toBe(0);
    fireEvent.keyDown(s, { key: "ArrowRight" });
    fireEvent.keyDown(s, { key: "ArrowDown", shiftKey: true });
    expect([rt.read("/ui/x"), rt.read("/ui/y")]).toEqual([51, 40]);
  });
  it("left and right move the start, up and down the end, never past each other", async () => {
    const rt = show([{ id: "w", component: "Waveform", label: "Clip", start: P("/ui/a"), end: P("/ui/b"), max: 10, peaks: [1, 0, 1] }], { ui: { a: 2, b: 2.05 } });
    const s = await screen.findByRole("slider", { name: "Clip" });
    fireEvent.keyDown(s, { key: "ArrowRight" });
    expect(rt.read("/ui/a")).toBe(2.05);
    fireEvent.keyDown(s, { key: "ArrowUp", shiftKey: true });
    expect(rt.read("/ui/b")).toBe(3.05);
  });
});

it("a check box sits level with its label", () => {
  show([{ id: "c", component: "CheckBox", label: "Milk", value: P("/ui/c") }], { ui: { c: false } });
  expect(getComputedStyle(screen.getByRole("checkbox", { name: "Milk" })).alignItems).toBe("center");
});

it("a drag handle says the row's words, never its id; Undo of an empty drawing can't be pressed", () => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { s: "" }, rows: [{ id: "4b1f6c64", step: "Buy tape" }] }, components: [
      { id: "root", component: "Column", children: ["l", "s"] }, { id: "l", component: "List", drag: true, children: { componentId: "t", path: "/rows" } }, { id: "t", component: "Text", text: P("step") }, { id: "s", component: "Sketch", value: P("/ui/s") }] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  expect(screen.getByRole("button", { name: "Reorder Buy tape" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Undo" }).getAttribute("aria-disabled")).toBe("true");
});

it("a row of text buttons goes on to a second line instead of off the screen; tabs that share the width stay in one", () => {
  const kids = (n: string, extra: object) => ["a", "b"].flatMap((k) => [{ id: n + k, component: "Button", child: `${n}${k}t`, variant: "borderless", action: { event: { name: "x" } }, ...extra }, { id: `${n}${k}t`, component: "Text", text: n + k }]);
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { x: [{ set: "/ui/n", to: 1 }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {} }, components: [
      { id: "root", component: "Column", children: ["r", "t"] }, { id: "r", component: "Row", children: ["ra", "rb"] }, { id: "t", component: "Row", children: ["ta", "tb"] }, ...kids("r", {}), ...kids("t", { weight: 1 })] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  const wrap = (name: string) => getComputedStyle(screen.getByRole("button", { name }).parentElement!).flexWrap;
  expect([wrap("ra"), wrap("ta")]).toEqual(["wrap", "nowrap"]);
});

it("badges wrap and are read on the page's own surface, also on a coloured card; a donut is no Tab stop", async () => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, rows: [{ label: "Rent", value: 5 }] }, components: [
      { id: "root", component: "Column", children: ["r", "p"] }, { id: "r", component: "Row", children: ["b1", "b2"] }, { id: "b1", component: "Badge", text: "one" }, { id: "b2", component: "Badge", text: "two" },
      { id: "p", component: "Plot", variant: "donut", title: "Spend", data: P("/rows") }] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  const pill = screen.getByText("one").parentElement!, box = pill.parentElement!;
  expect(getComputedStyle(box).backgroundColor).toMatch(/^rgb\(/);
  expect(getComputedStyle(box.parentElement!.parentElement!).flexWrap).toBe("wrap");
  expect((await screen.findByRole("img", { name: /Spend/ })).firstElementChild!.hasAttribute("inert")).toBe(true);
});

it("the main button of each list item says which item, also when the app names the button", () => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { x: [{ set: "/ui/n", to: 1 }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, rows: [{ id: "a", name: "Coffee" }, { id: "b", name: "Tea" }] }, components: [
      { id: "root", component: "List", children: { path: "/rows" }, item: { view: "v" }, primary: { label: "Pay", a11y: "Pay this bill", action: { event: { name: "x" } } }, tap: false }, { id: "v", component: "Text", text: P("name") }] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  expect(screen.getByRole("button", { name: "Pay this bill: Coffee" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pay this bill: Tea" })).toBeTruthy();
});

it("a number field beside another field keeps room for its − and +, and goes on to the next line when there is none", () => {
  const field = (id: string, extra: object = {}) => ({ id, component: "TextField", label: id, value: { path: `/ui/${id}` }, ...extra });
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { amount: 5, note: "", one: "", two: "" } }, components: [
      { id: "root", component: "Column", children: ["n", "w"] }, { id: "n", component: "Row", children: ["amount", "note"] }, { id: "w", component: "Row", children: ["one", "two"] },
      field("amount", { variant: "number", weight: 1 }), field("note", { weight: 2 }), field("one"), field("two")] } }]
  });
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  const row = (name: string) => { let e: HTMLElement = screen.getByLabelText(name); while (getComputedStyle(e).flexDirection !== "row" || !e.querySelector(`[aria-label="${name === "amount" ? "note" : "two"}"]`)) e = e.parentElement!; return getComputedStyle(e).flexWrap; };
  expect([row("amount"), row("one")]).toEqual(["wrap", "nowrap"]);
  let box = screen.getByLabelText("amount").parentElement!;
  while (!(parseFloat(getComputedStyle(box).minWidth) > 100) && box.parentElement) box = box.parentElement;
  expect(parseFloat(getComputedStyle(box).minWidth)).toBeGreaterThanOrEqual(2 * 44 + 60);
});

it("the empty part of a ring is one band: the see-through line colour is not drawn over the filled middle", () => {
  show([{ id: "c", component: "Ring", value: 25, label: "Done" }]);
  const [middle, track] = [...screen.getByRole("progressbar").querySelectorAll("circle")];
  expect(Number(middle!.getAttribute("r"))).toBe(Number(track!.getAttribute("r")) - 6);
  expect(track!.getAttribute("fill")).toBe("none");
});
