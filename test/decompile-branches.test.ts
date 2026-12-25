// What extras() keeps today of a hand-written app that its family would make differently, every branch.
import { describe, expect, it } from "vitest";
import { diff, extras } from "../scripts/lib/decompile";

type O = Record<string, any>;
/** A package of just what extras reads: the utopia block and, by surface id, components and starting data. */
const pkg = (utopia: O = {}, surfaces: Record<string, O[]> = {}, data?: O) => ({
  utopia: { id: "a", ...utopia },
  messages: Object.entries(surfaces).map(([surfaceId, components], i) => ({ createSurface: { surfaceId, components, ...(i === 0 && data ? { dataModel: data } : {}) } })),
});
const btn = (id: string, name: string, over: O = {}): O => ({ id, child: `${id}_t`, action: { event: { name } }, ...over });
const root = (...children: string[]): O => ({ id: "root", children });

describe("extras", () => {
  it("nothing for the same app, and nothing for two empty ones", () => {
    const same = pkg({ actions: { a: [{ set: "/x", to: 1 }] }, computed: { "/c": 1 }, lists: { l: { n: "text" } }, permissions: ["ai"], shares: ["l"], hosts: ["a.org"], contributes: { shortcuts: [1] }, schedule: 1 }, { home: [root("b"), btn("b", "a")] }, { l: [{ id: "1" }], draft: { q: "" } });
    expect(extras(same, structuredClone(same))).toEqual({});
    expect(extras({ utopia: {} }, { utopia: {} })).toEqual({});
  });

  it("actions and computed values the family lacks or does differently", () => {
    const orig = pkg({
      actions: { own: [], worded: [{ toast: "a" }], reordered: [{ set: "/x", to: 1 }], device: [{ native: "share" }, { call: "own" }, { ask: "q" }], same: [] },
      computed: { "/new": 1, "/changed": { a: 1, b: [2] }, "/reordered": { a: 1, b: 2 } },
    });
    const made = pkg({
      actions: { worded: [{ toast: "b" }], reordered: [{ to: 1, set: "/x" }], device: [], same: [], extra: [] },
      computed: { "/changed": { a: 1, b: [3] }, "/reordered": { b: 2, a: 1 } },
    });
    expect(extras(orig, made)).toEqual({
      actions: { own: [], worded: [{ toast: "a" }], device: [{ native: "share" }, { call: "own" }, { ask: "q" }] },
      computed: { "/new": 1, "/changed": { a: 1, b: [2] } },
      dropActions: ["extra"],
    });
  });

  it("family computed paths that clash with the app's own", () => {
    expect(extras(pkg({ computed: { "/view/chart": 1, "/view/s": 1 } }), pkg({ computed: { "/view/chart/x": 1, "/view": 1, "/other": 1, "/view/s": 1 } })))
      .toEqual({ computed: { "/view/chart": 1 }, dropComputed: ["/view/chart/x", "/view"] });
  });

  it("lists, field types, permissions, shortcuts and other keys", () => {
    const orig = pkg({ lists: { mine: { a: "text" }, both: { a: "url", b: "text", c: "id" } }, permissions: ["ai", "share"], contributes: { shortcuts: [{ label: "L" }] }, widget: [1], schedule: [1], settings: [2], keys: [3], hosts: ["a.org", "b.org"], shares: ["mine", "both"], icon: "x", v: 1, category: "Food", color: "#1" });
    const made = pkg({ lists: { both: { a: "text", b: "text" } }, permissions: ["share", "camera"], schedule: [9], settings: [2], hosts: ["a.org"], shares: ["both"] });
    expect(extras(orig, made)).toEqual({
      lists: { mine: { a: "text" } }, fields: { both: { a: "url", c: "id" } }, permissions: ["ai"], dropPermissions: ["camera"], shortcuts: [{ label: "L" }],
      top: { contributes: { shortcuts: [{ label: "L" }] }, widget: [1], schedule: [1], keys: [3], hosts: ["a.org", "b.org"], shares: ["both", "mine"] },
    });
    expect(extras(pkg({ hosts: ["n.org"], shares: ["s"], keys: 1 }), pkg({ keys: 1 }))).toEqual({ top: { hosts: ["n.org"], shares: ["s"] } });
    expect(extras(pkg(), pkg({ contributes: { shortcuts: [1] } }))).toEqual({ shortcuts: [] });
  });

  it("surfaces and starting data", () => {
    const orig = pkg({}, { home: [], more: [{ id: "root" }] }, { l: [{ id: "1" }], kept: [{ id: "k" }], own: 1, draft: { q: "a", n: 1 }, ui: { tab: 1 }, view: 0 });
    const made = pkg({}, { home: [] }, { l: [{ id: "2" }], kept: [{ id: "k" }], draft: { q: "", z: 2 }, ui: { tab: 1 } });
    expect(extras(orig, made)).toEqual({
      surfaces: [{ createSurface: { surfaceId: "more", components: [{ id: "root" }] } }],
      data: { own: 1, view: 0, l: [{ id: "1" }], draft: { q: "a", n: 1, z: 2 } },
    });
    expect(extras(pkg({}, { home: [] }, { draft: { a: 1 } }), pkg({}, { home: [] }))).toEqual({ data: { draft: { a: 1 } } });
    expect(extras({ utopia: {}, messages: [{ updateDataModel: {} }] }, { utopia: {}, messages: [{ updateDataModel: {} }] })).toEqual({});
  });

  it("buttons of actions the family lacks come over with everything under them", () => {
    const tree = [btn("b", "own", { child: "row" }), { id: "row", children: ["av", "txt", "shared", "gone"] }, { id: "av", child: "txt" }, { id: "txt" }, { id: "shared" }, btn("there", "own")];
    const orig = pkg({ actions: { own: [] } }, { home: [root("b", "there"), ...tree], lost: [btn("z", "own")] });
    const made = pkg({ actions: {} }, { home: [root(), { id: "shared" }, btn("there", "own")] });
    expect(extras(orig, made)).toEqual({
      actions: { own: [] },
      buttons: { home: [tree[0], tree[1], tree[2], tree[3]] },
      surfaces: [{ createSurface: { surfaceId: "lost", components: [btn("z", "own")] } }],
    });
  });

  it("a whole list with its own row action is carried from its highest missing parent", () => {
    const orig = pkg({ actions: { row: [] } }, { home: [root("card"), { id: "card", child: "list" }, { id: "list", children: { componentId: "tpl" } }, { id: "tpl", trigger: "t1", content: "c1", item: { view: "v1" } }, btn("t1", "row", { child: "no" }), { id: "c1" }, { id: "v1" }] });
    const made = pkg({ actions: { row: [] } }, { home: [root()] });
    const all = orig.messages[0].createSurface.components;
    expect(extras(orig, made)).toEqual({ buttons: { home: all.slice(1) } });
    const bare = extras(pkg({ actions: { row: [] } }, { home: [btn("lone", "row")] }), pkg({ actions: { row: [] } }, { home: [root()] }));
    expect(bare).toEqual({ buttons: { home: [btn("lone", "row")] } });
  });

  it("a composed component's props that carry an untriggered action are kept, with what they point at", () => {
    const orig = pkg({ actions: { open: [] } }, { home: [
      { id: "list", actions: [{ action: { event: { name: "open" } } }], title: "Mine", item: { view: "card" }, child: "same", trigger: "extra" },
      { id: "card", text: "a", child: "list" }, { id: "same" }, { id: "extra" }, { id: "other", title: "differs" }] });
    const made = pkg({ actions: { open: [] } }, { home: [{ id: "list", title: "Theirs", child: "same" }, { id: "card", text: "b", child: "list" }, { id: "same" }, { id: "other", title: "no" }] });
    expect(extras(orig, made)).toEqual({
      props: { home: { list: { actions: [{ action: { event: { name: "open" } } }], title: "Mine", item: { view: "card" }, trigger: "extra" }, card: { text: "a" } } },
      buttons: { home: [{ id: "extra" }] },
    });
  });

  it("an action no screen names, or one the family already triggers, moves nothing", () => {
    const made = pkg({ actions: { a: [] } }, { home: [btn("x", "a")] });
    expect(extras(pkg({ actions: { a: [] } }, { home: [btn("y", "a", { label: "differs" })] }), made)).toEqual({});
    expect(extras(pkg({ actions: { quiet: [] } }, { home: [{ id: "y" }] }), pkg({ actions: { quiet: [] } }, { home: [{ id: "y" }] }))).toEqual({});
  });

  it("when carrying one piece unhooks another action, a second look carries that too", () => {
    const list = { id: "list", action: { event: { name: "open" } }, child: "ghost" }, other = btn("other", "a");
    const orig = pkg({ actions: { a: [], open: [] } }, { home: [list, other] });
    const made = pkg({ actions: { a: [], open: [] } }, { home: [{ id: "list", action: { event: { name: "a" } } }] });
    expect(extras(orig, made)).toEqual({ props: { home: { list: { action: { event: { name: "open" } }, child: "ghost" } } }, buttons: { home: [other] } });
  });

  it("two loose parts under one missing parent, and a picked part already carried, are not doubled", () => {
    const panel = { id: "panel", children: ["one", "two"] }, one = btn("one", "row"), two = btn("two", "row");
    const holder = { id: "holder", item: { view: "panel" }, note: { event: { name: "row" } } };
    const orig = pkg({ actions: { row: [] } }, { home: [root("panel"), panel, one, two, holder] });
    orig.messages.push({ updateDataModel: {} } as never);
    const made = pkg({ actions: { row: [] } }, { home: [root(), { id: "holder" }] });
    expect(extras(orig, made)).toEqual({ buttons: { home: [panel, one, two] }, props: { home: { holder: { item: { view: "panel" }, note: { event: { name: "row" } } } } } });
  });

  it("one side without a block at all", () => {
    expect(extras(pkg({ permissions: ["ai"] }), pkg({ actions: { a: [] }, computed: { "/c": 1 } }))).toEqual({ permissions: ["ai"], dropActions: ["a"] });
    expect(extras(pkg(), pkg({ permissions: ["ai"] }))).toEqual({ dropPermissions: ["ai"] });
    expect(extras(pkg({}, { home: [] }, { l: [{ id: "1" }] }), pkg({}, { home: [] }, { l: null }))).toEqual({ data: { l: [{ id: "1" }] } });
  });
});

describe("a part two places share", () => {
  it("is carried once", () => {
    const primary = { action: { event: { name: "go" } } }, b = { id: "b", component: "Text" };
    const home = (extra: Record<string, unknown>) => [{ id: "root", component: "Column", children: ["p", "q"] }, { id: "p", component: "List", ...extra }, { id: "q", component: "List", ...extra }];
    const app = (components: unknown[]) => ({ utopia: { id: "a", actions: { go: [] } }, messages: [{ createSurface: { surfaceId: "home", components } }] });
    expect(extras(app([...home({ primary, child: "b" }), b]), app(home({})))).toEqual({ buttons: { home: [b] }, props: { home: { p: { primary, child: "b" }, q: { primary, child: "b" } } } });
  });
});

describe("diff", () => {
  const app = (utopia: Record<string, unknown> = {}, dataModel?: unknown, ...ids: string[]) => ({ utopia: { id: "a", ...utopia }, messages: [{ createSurface: { surfaceId: "home", ...(dataModel ? { dataModel } : {}) } }, ...ids.map((surfaceId) => ({ createSurface: { surfaceId } }))] });
  const orig = app({ lists: { l: { n: "text", k: "number" } }, permissions: ["b", "a"], actions: { go: [] }, shares: ["l"], hosts: ["x.org"], computed: { "/view/t": 1 } },
    { l: [{ id: "1" }, { id: "2" }], extra: [1], notes: [{ id: "n" }], draft: {}, ui: {}, view: {} }, "add");

  it("is empty for the same app, and the new one may add", () => {
    expect(diff(orig, orig)).toEqual([]);
    const more = app({ ...orig.utopia, lists: { l: { n: "text", k: "number", z: "bool" } }, permissions: ["a", "b"], actions: { go: [], stop: [] }, shares: ["l", "m"], hosts: ["x.org", "y.org"], computed: { "/view/t": 2, "/view/u": 1 } },
      { l: [{ id: "1", n: "x" }, { id: "2" }], extra: [1], notes: [{ id: "n" }], new: [] }, "add", "more");
    expect(diff(orig, more)).toEqual([]);
    expect(diff({ utopia: { id: "a" } }, { utopia: { id: "a" } })).toEqual([]);
  });

  it("names every thing the new one lost or changed", () => {
    expect(diff(orig, app({ id: "b", lists: { l: { n: "number" } }, computed: { "/view/c": 1, "/view/c/value": 2 } }, { l: [{ id: "2" }, { id: "1" }] }))).toMatchInlineSnapshot(`
      [
        "id",
        "field:l.n",
        "field:l.k",
        "permissions",
        "action:go",
        "share:l",
        "computed-collision:/view/c",
        "host:x.org",
        "computed:/view/t",
        "surface:add",
        "seed-ids:l",
        "data:extra",
        "data:notes",
      ]
    `);
  });

  it("a list that is gone counts its rows only when the app declared it", () => {
    expect(diff(orig, { utopia: { id: "a" } })).toMatchInlineSnapshot(`
      [
        "field:l.n",
        "field:l.k",
        "permissions",
        "action:go",
        "share:l",
        "host:x.org",
        "computed:/view/t",
        "surface:home",
        "surface:add",
        "seed-ids:l",
        "data:l",
        "data:extra",
        "data:notes",
      ]
    `);
    expect(diff(app({}, { notes: [{ id: "n" }] }), app({}, {}))).toEqual(["data:notes"]);
    expect(diff(app({}, { notes: [{ id: "n" }] }), app({}, { notes: [] }))).toEqual(["seed-ids:notes"]);
  });
});
