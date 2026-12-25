// The tree the watch draws for every component it knows, and for those it doesn't.
import { describe, expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";

const store: Record<string, string> = {};
vi.stubGlobal("host", { get: (k: string) => store[k] ?? null, set: (k: string, v: string) => void (store[k] = v), now: () => 0, random: () => 0, fetch: () => undefined });

type O = Record<string, any>;
const P = (path: string) => ({ "@path": path });
const tap = (name: string, context?: O) => ({ event: { name, ...(context && { context }) } });
const draw = async (components: O[], data: O = {}) => {
  await import("@utopia/runtime/watch");
  const w = (globalThis as { utopiaWatch?: O }).utopiaWatch!;
  const pkg = { name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, components, dataModel: data } }] };
  w.open(JSON.stringify(pkg), JSON.stringify(data));
  return JSON.parse(w.screen()).tree;
};
const col = (ids: unknown, extra: O[]) => [{ id: "root", component: "Column", children: ids }, ...extra];

describe("the watch's tree", () => {
  it("draws containers, words and buttons", async () => {
    expect(await draw(col(["row", "card", "h", "c", "plain", "badge", "gone"], [
      { id: "row", component: "Row", children: ["plain"] },
      { id: "card", component: "Card", children: "not a list" },
      { id: "h", component: "Text", text: "## Head" },
      { id: "c", component: "Text", text: "small", variant: "caption" },
      { id: "plain", component: "Text", text: P("/n") },
      { id: "badge", component: "Badge" },
    ]), { n: 4 })).toMatchSnapshot("words");
    expect(await draw(col(["b", "l", "bare"], [
      { id: "b", component: "Button", child: "bt", action: tap("go", { id: "x" }) },
      { id: "bt", component: "Text", text: "Press" },
      { id: "l", component: "Button", label: "Lab", action: { functionCall: {} } },
      { id: "bare", component: "Button", child: "missing" },
    ]))).toMatchSnapshot("buttons");
  });
  it.each(["Card", "Glass", "Gradient"])("draws the one part a %s holds", async (component) => {
    expect(await draw([{ id: "root", component, child: "t" }, { id: "t", component: "Text", text: "hi" }])).toEqual({ t: "col", kids: [{ t: "text", text: "hi", style: "plain" }] });
  });
  it("draws what is under a title: a Disclosure's part and every tab", async () => {
    const t = { id: "t", component: "Text", text: "hi" }, want = [{ t: "text", text: "A", style: "title" }, { t: "text", text: "hi", style: "plain" }];
    expect((await draw([{ id: "root", component: "Disclosure", title: "A", child: "t" }, t])).kids).toEqual(want);
    expect((await draw([{ id: "root", component: "Tabs", tabs: [{ title: "A", child: "t" }, { title: "A", child: "t" }] }, t])).kids).toEqual([...want, ...want]);
  });
  it("shows a row by its fields with its main action, and none that deletes: nothing here asks first", async () => {
    const list = { id: "root", component: "List", children: { path: "/rows" }, item: { title: "name", sub: "at", meta: ["at", { field: "n" }, "none"] }, primary: { label: P("do"), action: tap("x") }, actions: [{ label: "More", action: tap("more") }] };
    expect((await draw([list], { rows: [{ name: "Ann", at: "noon", n: 2, do: "Done" }] })).rows).toEqual([{ node: { t: "col", kids: [{ t: "text", text: "Ann", style: "plain" }, { t: "text", text: "noon · 2", style: "caption" }] }, acts: [{ label: "Done", ev: expect.any(Number) }] }]);
    expect((await draw([{ ...list, primary: undefined, actions: [{ label: "Delete", danger: true, action: tap("del") }] }], { rows: [{ name: "Ann" }] })).rows[0].acts).toEqual([]);
  });
  it("reads an icon button by its spoken label, not the icon's name", async () => {
    expect(await draw([{ id: "root", component: "Button", child: "i", action: tap("x"), "@accessibility": { label: "Share tasks" } }, { id: "i", component: "Icon", name: "share-variant-outline" }])).toMatchObject({ t: "button", label: "Share tasks", icon: "share-variant-outline" });
  });
  it("draws check boxes, with the path to write when they have no action", async () => {
    expect(await draw(col(["w", "a", "fixed"], [
      { id: "w", component: "CheckBox", label: "W", value: P("/on") },
      { id: "a", component: "CheckBox", label: "A", value: P("/on"), action: tap("t") },
      { id: "fixed", component: "CheckBox", label: "F", value: true },
    ]), { on: true })).toMatchSnapshot();
  });
  it("repeats a template per row, and a list with swipe actions", async () => {
    const item = [{ id: "name", component: "Text", text: P("name") }];
    expect(await draw(col(["tpl", "list", "plain", "none"], [
      { id: "tpl", component: "Column", children: { path: "/rows", componentId: "name" } },
      { id: "list", component: "List", children: { path: "/rows" }, item: { view: "name" }, actions: [{ label: "Del", action: tap("del", { id: P("id") }) }, { action: tap("x") }, { label: "none" }, "junk"] },
      { id: "plain", component: "List", children: ["name"] },
      { id: "none", component: "List", children: { path: "/no", componentId: "name" } },
      ...item,
    ]), { rows: [{ id: "a", name: "Ann" }, { id: "b", name: "Bo" }] })).toMatchSnapshot();
  });
  it("draws pictures, progress, stats, dividers and says what needs the phone", async () => {
    expect(await draw(col(["i", "av", "d", "p", "r", "full", "s", "chart", "named"], [
      { id: "i", component: "Image", url: "u", description: "alt" },
      { id: "av", component: "Avatar", src: "s", name: "N" },
      { id: "d", component: "Divider" },
      { id: "p", component: "Progress", value: 3, max: 4, label: "P" },
      { id: "r", component: "Ring", value: 0.5 },
      { id: "full", component: "Ring", value: 9, max: 0 },
      { id: "s", component: "Stat", label: "S", value: "7" },
      { id: "chart", component: "Plot" },
      { id: "named", component: "Video", title: "Film" },
    ]))).toMatchSnapshot();
  });
});
