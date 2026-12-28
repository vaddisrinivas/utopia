// @vitest-environment jsdom
// The TimeGrid block: blocks where their times are, all-day items on top, a tap runs the item's action, an empty hour reports
// its date and time, and the screen-reader actions move a block (the same path a drag takes).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

const EVENTS = [
  { id: "a", title: "Standup", date: "2026-12-07", time: "09:00", mins: 15, kind: "Work" },
  { id: "b", title: "Review", date: "2026-12-07", time: "09:00", mins: 60, kind: "Work" },
  { id: "c", title: "Holiday", date: "2026-12-08", time: "", mins: 60, kind: "Family" },
  { id: "d", title: "Elsewhere", date: "2026-12-20", time: "10:00", mins: 60, kind: "Work" },
];
const MOVED = [{ set: "/ui/last", to: { "@path": "/ui/drop" } }];
const APPLY = [...MOVED, { patch: "/events", id: { "@path": "/ui/drop/id" }, with: { "@call": "moveOne", args: { item: { "@call": "find", args: { list: { "@path": "/events" }, id: { "@path": "/ui/drop/id" } } }, occ: { "@path": "/ui/drop/occ" }, to: { "@path": "/ui/drop" } } } }];
const show = (moved: unknown[] = MOVED, events: unknown[] = EVENTS, endHour = 18) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { open: [{ set: "/ui/opened", to: { "@path": "/$event/id" } }], add: [{ set: "/ui/added", to: { "@path": "/ui/slot" } }], moved } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { events, ui: { day: "2026-12-07", slot: {}, drop: {}, opened: "", added: {}, last: {} } }, components: [
      { id: "root", component: "Column", children: ["g"] },
      { id: "g", component: "TimeGrid", data: { "@path": "/events" }, date: { "@path": "/ui/day" }, days: 7, startHour: 8, endHour, workStart: 9, workEnd: 17,
        action: { event: { name: "open", context: { id: { "@path": "id" } } } }, slot: { "@path": "/ui/slot" }, onSlot: { event: { name: "add" } }, moved: { "@path": "/ui/drop" }, onMove: { event: { name: "moved" } } },
    ] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};

describe("TimeGrid", () => {
  it("shows the week's timed blocks and all-day items, not other weeks'", () => {
    show();
    expect(screen.getByLabelText("Standup, 09:00–09:15")).toBeTruthy();
    expect(screen.getByLabelText("Review, 09:00–10:00")).toBeTruthy();
    expect(screen.getByLabelText("Holiday, all day")).toBeTruthy();
    expect(screen.queryByText("Elsewhere")).toBeNull();
  });
  it("a tap runs the action in the item's scope", async () => {
    const rt = show();
    await act(async () => fireEvent.click(screen.getByLabelText("Review, 09:00–10:00")));
    expect((rt.data as { ui: { opened: string } }).ui.opened).toBe("b");
  });
  it("a tap on an empty hour reports its date and time, then runs onSlot", async () => {
    const rt = show();
    await act(async () => fireEvent.click(screen.getByLabelText("Add on 2026-12-09"), { clientY: 3 * 44 + 10 }));
    expect((rt.data as { ui: { added: unknown } }).ui.added).toEqual({ date: "2026-12-09", time: "11:00" });
  });
  it("a drag moves a block by snapped minutes and whole days, then runs onMove; its foot changes its length", async () => {
    const rt = show(), last = () => (rt.data as { ui: { last: unknown } }).ui.last;
    const drag = async (el: Element, dx: number, dy: number) => {
      await act(async () => fireEvent.mouseDown(el, { clientX: 100, clientY: 100, buttons: 1 }));
      await act(async () => fireEvent.mouseMove(el, { clientX: 100 + dx / 2, clientY: 100 + dy / 2, buttons: 1 }));
      await act(async () => fireEvent.mouseMove(el, { clientX: 100 + dx, clientY: 100 + dy, buttons: 1 }));
      await act(async () => fireEvent.mouseUp(el, { clientX: 100 + dx, clientY: 100 + dy }));
    };
    const block = screen.getByLabelText("Standup, 09:00–09:15");
    await drag(block, 40, 44); // one day right (a 40 px column in a 320 px grid) and one hour down (44 px an hour)
    expect(last()).toEqual({ id: "a", key: "a", occ: "2026-12-07", date: "2026-12-08", time: "10:00", mins: 15 });
    const foot = block.parentElement!.lastElementChild!;
    await drag(foot, 0, 22); // half an hour longer
    expect(last()).toMatchObject({ id: "a", time: "09:00", mins: 45 });
  });
  it("a block cut off by the grid's hours: its height is the part shown, its foot keeps the whole length", async () => {
    const rt = show(MOVED, [{ id: "e", title: "Early", date: "2026-12-07", time: "07:00", mins: 120 }, { id: "l", title: "Late", date: "2026-12-07", time: "17:00", mins: 180 }]);
    expect(parseInt(screen.getByLabelText(/^Early/).parentElement!.style.height)).toBe(44); // 08:00 to 09:00
    const foot = screen.getByLabelText(/^Late/).parentElement!.lastElementChild!;
    await act(async () => fireEvent.mouseDown(foot, { clientX: 100, clientY: 100, buttons: 1 }));
    await act(async () => fireEvent.mouseMove(foot, { clientX: 100, clientY: 122, buttons: 1 }));
    await act(async () => fireEvent.mouseUp(foot, { clientX: 100, clientY: 122 }));
    expect((rt.data as { ui: { last: unknown } }).ui.last).toMatchObject({ id: "l", mins: 210 });
  });
  it("Alt+arrows move a focused block like a drag (the keyboard's way)", async () => {
    const rt = show(), last = () => (rt.data as { ui: { last: unknown } }).ui.last;
    const block = screen.getByLabelText("Standup, 09:00–09:15");
    await act(async () => fireEvent.keyDown(block, { key: "ArrowDown" })); // no Alt: plain arrows scroll, nothing moves
    expect(last()).toEqual({});
    await act(async () => fireEvent.keyDown(block, { key: "ArrowRight", altKey: true }));
    expect(last()).toMatchObject({ id: "a", date: "2026-12-08", time: "09:00" });
    await act(async () => fireEvent.keyDown(screen.getByLabelText("Standup, 09:00–09:15"), { key: "ArrowDown", altKey: true }));
    expect(last()).toMatchObject({ id: "a", time: "09:15" });
  });
  it("a block moved within its day drags on from where it is now", async () => {
    show(APPLY);
    const drag = async (label: string, dy: number) => {
      const el = screen.getByLabelText(label);
      await act(async () => fireEvent.mouseDown(el, { clientX: 100, clientY: 100, buttons: 1 }));
      await act(async () => fireEvent.mouseMove(el, { clientX: 100, clientY: 100 + dy / 2, buttons: 1 }));
      await act(async () => fireEvent.mouseMove(el, { clientX: 100, clientY: 100 + dy, buttons: 1 }));
      await act(async () => fireEvent.mouseUp(el, { clientX: 100, clientY: 100 + dy }));
    };
    await drag("Review, 09:00–10:00", 44);
    await drag("Review, 10:00–11:00", 44);
    expect(screen.getByLabelText("Review, 11:00–12:00")).toBeTruthy();
  });
  it("a block running past the last hour shown keeps its whole length when moved (KIT-2)", async () => {
    const rt = show(MOVED, [{ id: "n", title: "Night", date: "2026-12-07", time: "22:00", mins: 120 }], 23);
    await act(async () => fireEvent.keyDown(screen.getByLabelText("Night, 22:00–23:00"), { key: "ArrowRight", altKey: true }));
    expect((rt.data as { ui: { last: unknown } }).ui.last).toMatchObject({ date: "2026-12-08", time: "22:00", mins: 120 });
  });
});
