// What rename() changes today, and how many places it counts, every branch.
import { describe, expect, it } from "vitest";
import { rename } from "@utopia/spec/src/refactor";

type O = Record<string, any>;
const app = (utopia: O = {}, ...surfaces: O[]): O => ({ utopia, messages: [...surfaces.map((s) => ({ createSurface: s })), { updateDataModel: {} }, 5] });
const surface = (components: unknown[], dataModel?: O) => ({ surfaceId: "home", components, ...(dataModel ? { dataModel } : {}) });
const P = (path: string) => ({ "@path": path });

describe("rename", () => {
  it("refuses a name that isn't plain", () => {
    for (const to of ["1a", "a b", ""]) expect(() => rename({}, { kind: "action", from: "a", to })).toThrow(`"${to}" isn't a plain name`);
  });

  it("an action: its key in place, events, calls, schedules", () => {
    const before = app({ actions: { a: [{ call: "b" }], b: [], c: [{ if: true, then: [{ call: "a" }] }] }, schedule: [{ run: "a", every: "day" }, { run: "a" }] },
      surface([{ id: "x", action: { event: { name: "a" } } }, { id: "y", action: { event: { name: "c" } } }]));
    const copy = structuredClone(before);
    const out = rename(before, { kind: "action", from: "a", to: "z" });
    expect(before).toEqual(copy);
    expect(out).toEqual({ changes: 4, app: app({ actions: { z: [{ call: "b" }], b: [], c: [{ if: true, then: [{ call: "z" }] }] }, schedule: [{ run: "z", every: "day" }, { run: "a" }] },
      surface([{ id: "x", action: { event: { name: "z" } } }, { id: "y", action: { event: { name: "c" } } }])) });
    expect(Object.keys((out.app as O).utopia.actions)).toEqual(["z", "b", "c"]);
  });

  it("an action that isn't there, or a name already used", () => {
    expect(() => rename(app({ actions: { a: [] } }), { kind: "action", from: "x", to: "y" })).toThrow('no action "x"');
    expect(() => rename({}, { kind: "action", from: "x", to: "y" })).toThrow('no action "x"');
    expect(() => rename(app({ actions: { a: [], b: [] } }), { kind: "action", from: "a", to: "b" })).toThrow('"b" is already an action');
  });

  it("a component: its id and every way of pointing at it", () => {
    const comps = (n: string) => [{ id: n }, { id: "p", child: n, trigger: n, content: n }, { id: "q", children: ["r", n] }, { id: "l", children: { componentId: n, path: "/x" } }, { id: "c", item: { view: n } },
      { id: "t", tabs: [{ child: n }, { child: "other" }, 4] }, { id: "r", child: "other", children: 3, item: 2, tabs: 1 }, null];
    const untouched = { surfaceId: "two", components: [{ id: "o", child: "old" }] };
    expect(rename(app({}, surface(comps("old")), untouched, { surfaceId: "three", components: 1 }), { kind: "component", from: "old", to: "neu" }))
      .toEqual({ changes: 8, app: app({}, surface(comps("neu")), untouched, { surfaceId: "three", components: 1 }) });
  });

  it("a component that isn't there, or a name already on that screen", () => {
    expect(() => rename({ messages: 1 }, { kind: "component", from: "a", to: "b" })).toThrow('no component "a"');
    expect(() => rename(app({}, surface([{ id: "c" }])), { kind: "component", from: "a", to: "b" })).toThrow('no component "a"');
    expect(() => rename(app({}, surface([{ id: "a" }, { id: "b" }])), { kind: "component", from: "a", to: "b" })).toThrow('"b" is already a component');
  });

  it("a field needs a declared list, and a free new name", () => {
    const r = { kind: "field" as const, list: "l", from: "a", to: "b" };
    for (const u of [{}, { lists: { l: 1 } }, { lists: { l: {} } }]) expect(() => rename(app(u), r)).toThrow('list "l" has no declared field "a" (declare it in utopia.lists first)');
    expect(() => rename(app({ lists: { l: { a: "text", b: "text" } } }), r)).toThrow('"b" is already a field of l');
  });

  it("a field: shape, model, rows and the ops that write them", () => {
    const make = (n: string) => app({
      lists: { l: { [n]: "text", other: "text" }, m: { old: "text" } },
      model: { l: { required: [n, "other"], unique: [{ fields: [n] }, 3], checks: [{ fields: [n], rule: [P(`/$row/${n}`), P(`/$row/${n}/x`), P("/$row/older"), P("/$row/other")] }], relations: { [n]: { to: "m" } }, states: { field: n } } },
      actions: { go: [{ add: "/l", item: { [n]: 1, z: 2 } }, { patch: "/l", with: { [n]: 2 } }, { add: "/m", item: { old: 1 } }, { if: true, then: [{ patch: "/l", with: 3 }] }] },
    }, surface([], { l: [{ id: "1", [n]: "v" }, { id: "2" }, 7], m: [{ old: 1 }] }));
    const out = rename(make("old"), { kind: "field", list: "l", from: "old", to: "neu" });
    expect(out).toEqual({ changes: 11, app: make("neu") });
    expect(Object.keys((out.app as O).utopia.lists.l)).toEqual(["neu", "other"]);
  });

  it("a field with a model that has none of those parts, or no model or rows", () => {
    const make = (n: string) => app({ lists: { l: { [n]: "text" } }, model: { l: { states: { field: "other" }, relations: 4 } } }, surface([], { l: 3 }), { surfaceId: "s" });
    expect(rename(make("a"), { kind: "field", list: "l", from: "a", to: "b" })).toEqual({ changes: 1, app: make("b") });
    const bare = (n: string) => ({ utopia: { lists: { l: { [n]: "text" } }, model: 1 } });
    expect(rename(bare("a"), { kind: "field", list: "l", from: "a", to: "b" })).toEqual({ changes: 1, app: bare("b") });
  });

  it("a field: row templates of lists over it and over views built from it alone", () => {
    const row = (n: string) => [
      { id: "row", component: "Card", child: "a", children: ["b", "gone", "row"] },
      { id: "a", text: P(n), note: `n \${${n}} \${${n}/x} \${older}` },
      { id: "b", text: P(`${n}/deep`), other: P("title"), num: 3 },
    ];
    const comps = (n: string) => [
      { id: "direct", component: "List", children: { componentId: "row", path: "/l" } },
      { id: "viaView", component: "List", children: { componentId: "v", path: "/view/top/x" } }, { id: "v", text: P(n) },
      { id: "mixed", component: "List", children: { componentId: "w", path: "/view/both" } }, { id: "w", text: P("old") },
      { id: "elsewhere", component: "List", children: { componentId: "w", path: "/m" } },
      { id: "nopath", component: "List", children: { componentId: "w" } }, { id: "plain", component: "Column", children: ["w"] },
      ...row(n),
    ];
    const computed = { "/view/top": { "@call": "take", args: { list: P("/view/sorted") } }, "/view/sorted": { "@call": "sort", args: { list: P("/l") } }, "/view/both": { "@call": "join", args: { a: P("/l"), b: "${/m}" } } };
    const make = (n: string) => app({ lists: { l: { [n]: "text" }, m: { old: "text" } }, computed }, surface(comps(n)));
    expect(rename(make("old"), { kind: "field", list: "l", from: "old", to: "neu" })).toEqual({ changes: 5, app: make("neu") });
  });

  it("a field: a collection's item view, field names and actions", () => {
    const make = (n: string) => app({ lists: { l: { [n]: "text" } } }, surface([
      { id: "c", component: "List", children: { componentId: "none", path: "/l" }, item: { view: "iv", title: n, meta: [n, "other", { field: n, as: "x" }, { field: "other" }], keep: "other", size: 2 },
        primary: { args: P(n) }, actions: [{ args: P(`${n}/id`) }, { args: P("id") }], bulk: [] },
      { id: "iv", component: "Text", text: P(n) },
    ]));
    expect(rename(make("old"), { kind: "field", list: "l", from: "old", to: "neu" })).toEqual({ changes: 7, app: make("neu") });
  });
});
