// @vitest-environment jsdom
// A row ticked in a list that a formula sorts or filters is ticked where it is stored: the shopping list of Food, and the lists like it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { CATALOG_ID, parsePackage } = await import("@utopia/runtime/package"), { parseV1 } = await import("./support/v1"), { moveCard } = await import("@utopia/blocks/board");
afterEach(cleanup);
type Rows = Record<string, unknown>[];
const call = (name: string, args: object) => ({ "@call": name, args }), at = (path: string) => ({ "@path": path });
/** An app whose list at /view/b is worked out of /view/a, that one of /rows. */
const open = (rows: Rows, field = "done") => {
  let saved: Record<string, unknown> = {};
  const computed = { "/view/a": call("moved", { list: at("/rows"), field: "qty", rows: at("/moves"), least: 0 }), "/view/b": call("sort", { list: call("filter", { list: at("/view/a"), where: { shown: true } }), by: "name" }) };
  const pkg = parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t", computed }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [], moves: [] }, components: [
    { id: "root", component: "Column", children: { componentId: "r", path: "/view/b" } }, { id: "r", component: "Column", children: ["c", "q"] }, { id: "c", component: "CheckBox", label: at("name"), value: at(field) }, { id: "q", component: "TextField", label: "Qty", value: at("qty") }] } }] });
  const rt = new AppRuntime(pkg, { rows, moves: [{ id: "m", row: "2", by: 3 }] } as never, { save: (d) => void (saved = d) });
  render(<AppView runtime={rt} />);
  return { saved: () => saved.rows as Rows, rt };
};
const rows = () => [{ id: "1", name: "Rice", qty: 1, shown: true, done: false }, { id: "2", name: "Beans", qty: 2, shown: true, done: false }, { id: "3", name: "Ale", qty: 1, shown: false, done: false }];
const tick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(name) }));

describe("a tick in a sorted, filtered list", () => {
  /** Bins (chore 1) beside Asha (person 1), in a list that is worked out of the chores and reads the people. */
  const both = (list: object, more: object = {}) => {
    let saved: Record<string, Rows> = {};
    const said: string[] = [], pkg = parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t", computed: { "/view": list }, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { people: [], chores: [] }, components: [
      { id: "root", component: "Column", children: { componentId: "c", path: "/view" } }, { id: "c", component: "CheckBox", label: at("name"), value: at("done") }] } }] });
    const data = { people: [{ id: "1", item: "9", name: "Asha", done: false }], chores: [{ id: "1", name: "Bins", n: 2, done: false }] };
    render(<AppView runtime={new AppRuntime(pkg, data as never, { save: (d) => void (saved = d as never), toast: (m) => void said.push(m) })} />);
    tick("Bins");
    return { done: [saved.people?.[0].done ?? false, saved.chores?.[0].done ?? false], said };
  };
  it("goes to the list it shows when another one that is read has a row with the same id", () => {
    expect(both(call("sort", { list: call("counted", { add: at("/people"), list: at("/chores"), field: "n" }), by: "name" }))).toEqual({ done: [false, true], said: [] });
  });
  it("goes to the list that is shown or not by a condition", () => {
    expect(both(call("if", { condition: true, then: at("/chores"), else: [] }))).toEqual({ done: [false, true], said: [] });
  });
  it("changes nothing, and says so, where the source is not certain", () => {
    expect(both(call("if", { condition: true, then: at("/chores"), else: at("/people") }))).toEqual({ done: [false, false], said: ["This app can't do that here."] });
  });
  it("is stored in its own row and in no other, and can be taken back", async () => {
    const { saved } = open(rows());
    tick("Beans");
    expect(saved().map((r) => r.done)).toEqual([false, true, false]);
    expect(screen.getByRole("checkbox", { name: /Beans/ }).getAttribute("aria-checked")).toBe("true");
    await act(async () => undefined); // a second write in one go is saved a moment later
    tick("Beans");
    expect(saved().map((r) => r.done)).toEqual([false, false, false]);
  });
  it("is stored for a row that never had the field", () => {
    const { saved } = open(rows().map(({ done: _, ...r }) => r));
    tick("Rice");
    expect(saved()[0]).toMatchObject({ id: "1", done: true });
  });
  it("that takes the row out of the list leaves the others alone", () => {
    const { saved } = open(rows(), "shown");
    tick("Rice");
    expect(saved().filter((r) => r.shown === true).map((r) => r.name)).toEqual(["Beans"]);
    expect(screen.queryByRole("checkbox", { name: /Rice/ })).toBeNull();
  });
});
it.each([["food", "/view/shop", "shopping", "done"], ["household-os", "/view/shop", "shopping", "got"], ["nutri-meal-plan-week", "/view/shop", "shop", "done"], ["travel", "/view/pack", "pack", "done"], ["trip-pot", "/view/myPack", "packing", "packed"]])("%s: a tick in %s reaches /%s", (id, view, list, field) => {
  let saved: Record<string, Rows> = {};
  const pkg = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), rt = new AppRuntime(pkg, undefined, { save: (d) => void (saved = d as never) });
  if (!(rt.read(view) as Rows | null)?.length) { // nothing to show yet: one row that every filter lets through
    rt.write(`/${list}`, [{ id: "a", name: "Milk", item: "Milk", trip: "t", who: "w", cat: "c", list: "l", [field]: false }]);
    for (const [p, v] of [["/ui/trip", "t"], ["/ui/who", "w"], ["/ui/cf", ["c"]], ["/ui/ls", ["l"]]] as const) rt.write(p, v);
  }
  const shown = rt.read(view) as Rows, now = (rt as unknown as { current: string }).current;
  expect(shown.length).toBeGreaterThan(0);
  const row = shown[0], to = !row[field];
  rt.processor.setData(now, `${view}/0/${field}`, to);
  expect(saved[list].find((r) => r.id === row.id)?.[field]).toBe(to);
});

const said = "This app can't do that here.";
/** Moves in a list as a board or a drag makes them: the whole list written back in another order. */
const moves = (rows: Rows, view: object, next: (shown: Rows) => Rows) => {
  let saved = rows;
  const told: string[] = [], pkg = parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t", computed: { "/view": view } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
  const rt = new AppRuntime(pkg, { rows } as never, { save: (d) => void (saved = (d as never as { rows: Rows }).rows), toast: (m) => void told.push(m) });
  rt.processor.setData("home", "/view", next(rt.read("/view") as Rows));
  return { saved, told };
};
describe("rows moved in a list that is worked out", () => {
  const chores = [{ id: "1", name: "Bins", on: true, note: "smelly", day: "Mon" }, { id: "2", name: "Dishes", on: true, day: "Mon" }, { id: "3", name: "Off", on: false, day: "Mon" }], on = call("filter", { list: at("/rows"), where: { on: true } });
  it("a card moved to another column changes that card alone", () => {
    expect(moves(chores, on, ([a, b]) => [b, { ...a, day: "Tue" }])).toEqual({ saved: [{ ...chores[0], day: "Tue" }, chores[1], chores[2]], told: [] });
    expect(moves(chores, on, ([a, b]) => [b, { id: a.id, name: a.name, on: a.on, day: "Tue" }]).saved[0]).toEqual({ id: "1", name: "Bins", on: true, day: "Tue" }); // a field taken away
  });
  it("an order that can't be kept changes nothing, and says so", () => expect(moves(chores, on, ([a, b]) => [b, a])).toEqual({ saved: chores, told: [said] }));
  it("rows with no id, or two with the same, are left alone, and it says so", () => {
    for (const rows of [chores.map(({ id: _, ...r }) => r), chores.map((r) => ({ ...r, id: "1" }))]) expect(moves(rows, on, ([a, b]) => [b, { ...a, day: "Tue" }])).toEqual({ saved: rows, told: [said] });
  });
  it("on every shipped board over a worked-out list, every other card stays exactly as it was", () => {
    let boards = 0;
    for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json"))) {
      const text = readFileSync(`apps/${file}`, "utf8");
      if (!text.includes('"Board"')) continue;
      const pkg = parsePackage(JSON.parse(text)), computed = pkg.utopia.computed ?? {};
      for (const m of pkg.messages) for (const c of (m as { createSurface?: { components?: Record<string, unknown>[] } }).createSurface?.components ?? []) {
        const view = (c.data as { "@path"?: string } | undefined)?.["@path"] ?? "", list = c.component === "Board" && (computed[view] as { args?: { list?: { "@path": string } } } | undefined)?.args?.list?.["@path"];
        if (!list) continue;
        const first = new AppRuntime(pkg, undefined, {}), start = first.data as Record<string, unknown>, f = String(c.field ?? "stage"), key = list.slice(1);
        const rows = (start[key] as Rows).map((r, i) => (i ? r : { ...r, extra: "only here" })), n = (new AppRuntime(pkg, { ...start, [key]: rows } as never, {}).read(view) as Rows).length;
        if (n) boards++;
        for (let i = 0; i < n; i++) {
          let saved = rows;
          const rt = new AppRuntime(pkg, { ...start, [key]: rows } as never, { save: (d) => void (saved = (d as never as Record<string, Rows>)[key]) }), cards = rt.read(view) as Rows, id = cards[i].id;
          rt.processor.setData((rt as unknown as { current: string }).current, view, moveCard(cards as never, id, "Elsewhere", { field: f } as never) as never);
          const to = Array.isArray(cards[i][f]) ? ["Elsewhere"] : "Elsewhere";
          expect(saved, `${file} ${String(id)}`).toEqual(rows.map((r) => (r.id === id ? { ...r, [f]: to } : r)));
        }
      }
    }
    expect(boards).toBe(15); // each with a card to move
  });
});
