// @vitest-environment jsdom
// timeline-edit: TimeGrid with layout "timeline": bars across days, in lanes where they overlap; drag to move, drag an edge to resize, keyboard and screen-reader actions.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { addDays, between, drag, isDay, packLanes, span } from "../packages/blocks/timeline";
import { CATALOG_ID } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(cleanup);
const ITEMS = [
  { id: "a", title: "Design", date: "2026-12-02", end: "2026-12-04", kind: "Build" },
  { id: "b", title: "Review", date: "2026-12-03", end: "", kind: "Ops" },
  { id: "c", title: "Launch", date: "2026-12-06", end: "2026-12-08", kind: "Build" },
  { id: "d", title: "Later", date: "2027-02-01", end: "2027-02-03", kind: "Ops" },
];
const show = () => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { open: [{ set: "/ui/opened", to: { "@path": "/$event/id" } }], moved: [{ set: "/ui/last", to: { "@path": "/ui/drop" } }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: ITEMS, ui: { day: "2026-12-01", drop: {}, opened: "", last: {} } }, components: [
      { id: "root", component: "Column", children: ["g"] },
      { id: "g", component: "TimeGrid", layout: "timeline", days: 8, data: { "@path": "/items" }, date: { "@path": "/ui/day" }, action: { event: { name: "open", context: { id: { "@path": "id" } } } }, moved: { "@path": "/ui/drop" }, onMove: { event: { name: "moved" } } },
    ] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};
const last = (rt: AppRuntime) => (rt.data as { ui: { last: unknown } }).ui.last;
const bar = (name: RegExp) => screen.getByRole("button", { name });
const mouse = async (el: Element, dx: number) => {
  await act(async () => fireEvent.mouseDown(el, { clientX: 100, clientY: 20, buttons: 1 }));
  await act(async () => fireEvent.mouseMove(el, { clientX: 100 + dx / 2, clientY: 20, buttons: 1 }));
  await act(async () => fireEvent.mouseMove(el, { clientX: 100 + dx, clientY: 20, buttons: 1 }));
  await act(async () => fireEvent.mouseUp(el, { clientX: 100 + dx, clientY: 20 }));
};

describe("timeline dates", () => {
  it("adds days across months and years without a clock", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02"); expect(addDays("2026-03-01", -1)).toBe("2026-02-28"); expect(between("2026-12-01", "2026-12-25")).toBe(24); expect(between("2026-03-20", "2026-03-30")).toBe(10);
    expect(isDay("2026-02-30")).toBe(false); expect(isDay("2026-12-02T10:00")).toBe(true); expect(isDay("soon")).toBe(false);
  });
  it("a bar is its first and last day; no end is one day; lanes keep overlaps apart", () => {
    expect(span("2026-12-01", "2026-12-02", "2026-12-04")).toEqual([1, 3]); expect(span("2026-12-01", "2026-12-03")).toEqual([2, 2]); expect(span("2026-12-01", "2026-12-03", "2026-12-01")).toEqual([2, 2]);
    expect(packLanes([[1, 3], [2, 2], [5, 7], [4, 4]])).toEqual([0, 1, 0, 0]);
  });
  it("moves a bar whole or by one edge, never below a day", () => {
    expect(drag("2026-12-02", "2026-12-04", "move", 2)).toEqual({ start: "2026-12-04", end: "2026-12-06" });
    expect(drag("2026-12-02", "2026-12-04", "end", -1)).toEqual({ start: "2026-12-02", end: "2026-12-03" });
    expect(drag("2026-12-02", "2026-12-04", "end", -9)).toEqual({ start: "2026-12-02", end: "2026-12-02" });
    expect(drag("2026-12-02", "2026-12-04", "start", 9)).toEqual({ start: "2026-12-04", end: "2026-12-04" });
    expect(drag("2026-12-02", "2026-12-04", "start", -1)).toEqual({ start: "2026-12-01", end: "2026-12-04" });
  });
});

describe("TimeGrid as a timeline", () => {
  it("draws a named bar for each item in view, not the ones out of it", () => {
    show();
    expect(bar(/^Design, /)).toBeTruthy(); expect(bar(/^Review, /)).toBeTruthy(); expect(bar(/^Launch, /)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Later/ })).toBeNull();
    expect(bar(/^Design, /).getAttribute("aria-label")).toMatch(/Dec 2 to Dec 4/);
  });
  it("a tap runs the action in the item's scope", async () => {
    const rt = show();
    await act(async () => fireEvent.click(bar(/^Launch/)));
    expect((rt.data as { ui: { opened: string } }).ui.opened).toBe("c");
  });
  it("a drag moves a bar by whole days (40 px a day) and runs onMove", async () => {
    const rt = show();
    await mouse(bar(/^Design/).parentElement!, 80); // two days right
    expect(last(rt)).toEqual({ id: "a", key: "a", date: "2026-12-04", end: "2026-12-06", days: 3 });
  });
  it("dragging an edge changes the first or the last day", async () => {
    const rt = show(), box = bar(/^Design/).parentElement!, [left, right] = [...box.children].filter((x) => x.getAttribute("aria-hidden") === "true");
    await mouse(right, 40);
    expect(last(rt)).toMatchObject({ id: "a", date: "2026-12-02", end: "2026-12-05", days: 4 });
    await mouse(screen.getByRole("button", { name: /^Design/ }).parentElement!.children[1], -40);
    expect(last(rt)).toMatchObject({ date: "2026-12-01", end: "2026-12-04" }); // the app has not applied the first move, so this one starts from the same bar
    expect(left).toBeTruthy();
  });
  it("Alt+arrows move a focused bar a day and Alt+Shift+arrows its end; plain arrows do nothing", async () => {
    const rt = show();
    await act(async () => fireEvent.keyDown(bar(/^Review/), { key: "ArrowRight" }));
    expect(last(rt)).toEqual({});
    await act(async () => fireEvent.keyDown(bar(/^Review/), { key: "ArrowRight", altKey: true }));
    expect(last(rt)).toMatchObject({ id: "b", date: "2026-12-04", end: "2026-12-04", days: 1 });
    await act(async () => fireEvent.keyDown(bar(/^Design/), { key: "ArrowRight", altKey: true, shiftKey: true }));
    expect(last(rt)).toMatchObject({ id: "a", date: "2026-12-02", end: "2026-12-05", days: 4 });
  });
  it("overlapping bars sit in different lanes, apart bars share one", () => {
    show();
    const top = (n: RegExp) => (bar(n).parentElement as HTMLElement).style.top;
    expect(top(/^Design/)).not.toBe(top(/^Review/));
    expect(top(/^Design/)).toBe(top(/^Launch/));
  });
});

describe("Studio OS project timeline", () => {
  it("a bar dragged on the projects screen writes the project's start and due dates", async () => {
    const app = JSON.parse(readFileSync("apps/studio-os.utopia.json", "utf8"));
    const rt = new AppRuntime(parsePackage(app), undefined, { save: () => undefined, native: async () => undefined });
    rt.write("/ui/pmove", { id: "j2", key: "j2", date: "2026-11-12", end: "2026-12-21", days: 40 });
    await rt.call("project_dates");
    expect((rt.data as { projects: { id: string; start: string; due: string; name: string }[] }).projects.find((p) => p.id === "j2")).toMatchObject({ name: "Fernhill window decals", start: "2026-11-12", due: "2026-12-21" });
  });
});
