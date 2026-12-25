// How convert() turns a card list into the collection pattern today, every branch: the screens after, the report and the count.
import { describe, expect, it } from "vitest";
import { convert, type C } from "../scripts/lib/collection";

type O = Record<string, any>;
const c = (id: string, component: string, over: O = {}): C => ({ id, component, ...over });
const P = (path: string) => ({ "@path": path });
const list = (tpl: unknown = "row", over: O = {}) => c("list", "List", { children: { componentId: tpl, path: "/l" }, ...over });
const text = (id: string, path: string, over: O = {}) => c(id, "Text", { text: P(path), ...over });
const ev = (name: string) => ({ event: { name } });
const btn = (id: string, name: string, over: O = {}) => [c(id, "Button", { child: `${id}t`, action: ev(name), ...over }), c(`${id}t`, "Text", { text: name.toUpperCase() })];
const go = (comps: C[], name = "apps/x.utopia.json") => { const report: string[] = []; const n = convert(comps, report, name); return { n, report, comps }; };
const skip = (comps: C[], why: string) => { const before = structuredClone(comps); expect(go(comps)).toEqual({ n: 0, report: [`skip apps/x.utopia.json list: ${why}`], comps: before }); };

describe("convert", () => {
  it("leaves alone what is not a vertical list over one template", () => {
    const hosts = [c("col", "Column", { children: { componentId: "row", path: "/l" } }), list("row", { direction: "horizontal" }), list("row", { item: {} }), c("a", "List"), c("b", "List", { children: ["row"] }), c("d", "List", { children: "row" }), list(""), c("e", "List", { children: { componentId: "row" } })];
    for (const h of hosts) {
      const comps = [h, text("row", "title")];
      expect(go(comps)).toEqual({ n: 0, report: [], comps: [h, text("row", "title")] });
    }
  });

  it("says why it skips", () => {
    skip([list("nah")], "its item is a missing component");
    skip([list(), text("row", "t")], "its item is a Text");
    skip([list(), c("row", "Row", { children: ["gone", "gone2"] })], "missing gone");
    skip([list(), c("row", "Row", { children: ["a"] }), text("a", "t"), c("other", "Column", { children: ["a"] })], "a is used elsewhere");
    skip([list(), c("row", "Row", { children: ["d"] }), c("d", "Divider")], "no text read from the item");
  });

  it("a plain row becomes fields: title, caption, the other texts, an avatar's picture and colour", () => {
    const out = go([list(), c("row", "Card", { child: "r" }), c("r", "Row", { children: ["av", "col", "div"] }), c("av", "Avatar", { icon: P("pic"), color: P("hue") }), c("div", "Divider"),
      c("col", "Column", { children: ["t1", "t2", "t3", "t4"] }), text("t1", "name"), text("t2", "when"), text("t3", "note", { variant: "caption" }), text("t4", "extra")]);
    expect(out).toEqual({ n: 1, report: ["move apps/x.utopia.json list: fields; 0 action(s)"],
      comps: [c("list", "List", { children: { path: "/l" }, item: { title: "name", sub: "note", icon: "pic", color: "hue", meta: ["when", "extra"] } })] });
  });

  it("an icon without paths, a lone title, and a repeated child", () => {
    const out = go([list(), c("row", "Row", { children: ["i", "row", "t"] }), c("i", "Icon", { icon: "star", color: "#1" }), text("t", "name")]);
    expect(out.comps).toEqual([c("list", "List", { children: { path: "/l" }, item: { title: "name" } })]);
  });

  it("buttons become the tap and the menu, with who may see them and their labels", () => {
    const out = go([list(), c("row", "Card", { child: "col", visible: P("shown") }), c("col", "Column", { visible: P("open"), children: ["t", "bar"] }), text("t", "name"),
      c("bar", "Row", { children: ["del", "edit", "more"] }),
      ...btn("del", "remove", { variant: "danger" }), ...btn("edit", "edit", { "@accessibility": { label: "Edit it" }, visible: P("mine") }),
      c("more", "Button", { child: "moret", action: ev("more"), variant: "borderless" }), c("moret", "Text", { text: P("word") })]);
    const both = (...v: unknown[]) => ({ "@call": "and", args: { values: v } });
    expect(out).toEqual({ n: 1, report: ["move apps/x.utopia.json list: fields; 3 action(s)"], comps: [c("list", "List", { children: { path: "/l" }, item: { title: "name" },
      primary: { label: "EDIT", action: ev("edit"), visible: both(P("mine"), P("open"), P("shown")), a11y: "Edit it" },
      actions: [{ label: "REMOVE", action: ev("remove"), danger: true, visible: both(P("open"), P("shown")) }, { label: P("word"), action: ev("more"), visible: both(P("open"), P("shown")) }] })] });
  });

  it("one visible condition stays as it is; only a destructive button leaves no tap", () => {
    const out = go([list(), c("row", "Row", { children: ["t", "del"] }), text("t", "name"), ...btn("del", "remove", { variant: "danger", visible: P("mine") })]);
    expect(out.comps).toEqual([c("list", "List", { children: { path: "/l" }, item: { title: "name" }, actions: [{ label: "REMOVE", action: ev("remove"), danger: true, visible: P("mine") }] })]);
  });

  it("a conditional button that repeats an action goes with its wrapper", () => {
    const out = go([list(), c("row", "Row", { children: ["t", "play", "when"] }), text("t", "name"), ...btn("play", "start"), c("when", "Column", { children: { "@if": 1 } , child: "again" }), ...btn("again", "start")]);
    expect(out.report).toEqual(["move apps/x.utopia.json list: fields; 1 action(s)"]);
    expect(out.comps).toEqual([c("list", "List", { children: { path: "/l" }, item: { title: "name" }, primary: { label: "START", action: ev("start") } })]);
  });

  it("anything else stays as the view; the frame and emptied rows go", () => {
    const out = go([list(), c("row", "Card", { child: "col" }), c("col", "Column", { children: ["t", "chart", "bar"] }), text("t", "name"), c("chart", "Chart"), c("bar", "Row", { children: ["edit"] }), ...btn("edit", "edit")]);
    expect(out).toEqual({ n: 1, report: ["move apps/x.utopia.json list: view col; 1 action(s)"], comps: [
      c("list", "List", { children: { path: "/l" }, item: { view: "col" }, primary: { label: "EDIT", action: ev("edit") } }),
      c("col", "Column", { children: ["t", "chart"] }), text("t", "name"), c("chart", "Chart")] });
  });

  it("a view with a control of its own takes no tap; fixed text and other buttons keep it a view", () => {
    const view = go([list(), c("row", "Column", { children: ["box", "why"] }), c("box", "CheckBox"), c("why", "Button", { child: "whyt", action: ev("why") }), c("whyt", "Icon")]);
    expect(view).toEqual({ n: 1, report: ["move apps/x.utopia.json list: view row; 0 action(s), own controls"], comps: [
      c("list", "List", { children: { path: "/l" }, item: { view: "row" }, tap: false }), c("row", "Column", { children: ["box", "why"] }), c("box", "CheckBox"), c("why", "Button", { child: "whyt", action: ev("why") }), c("whyt", "Icon")] });
    const fixedText = go([list(), c("row", "Column", { children: ["k"] }), c("k", "Text", { text: "fixed" })]);
    expect(fixedText.report).toEqual(["move apps/x.utopia.json list: view row; 0 action(s)"]);
  });

  it("lists sharing a template get the same item", () => {
    const out = go([list(), c("two", "List", { children: { componentId: "row", path: "/m" } }), c("row", "Row", { children: ["t"] }), text("t", "name")]);
    expect(out).toEqual({ n: 2, report: ["move apps/x.utopia.json list: fields; 0 action(s)", "move apps/x.utopia.json two: shares row"], comps: [
      c("list", "List", { children: { path: "/l" }, item: { title: "name" } }), c("two", "List", { children: { path: "/m" }, item: { title: "name" } })] });
  });

  it("a system screen's known column is a list too", () => {
    const comps = () => [c("items", "Column", { children: { componentId: "row", path: "/l" } }), text("row", "name"), c("row2", "Row")];
    expect(go(comps(), "apps/system/removed.utopia.json").report).toEqual(["skip apps/system/removed.utopia.json items: its item is a Text"]);
    for (const name of ["apps/system/other.utopia.json", "apps/removed.utopia.json"]) expect(go(comps(), name).report).toEqual([]);
  });
});
