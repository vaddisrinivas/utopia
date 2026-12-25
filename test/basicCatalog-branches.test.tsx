// @vitest-environment jsdom
// What a Row, a Column and a List draw today, every branch: an outline of the boxes with their layout, and the words.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { VirtualPage } from "@utopia/core/baseCatalog";
import { Hoist } from "@utopia/core/chrome";
import { utopiaRendererCatalog } from "@utopia/kit/catalog/utopiaCatalog";
import { utopiaCatalogSpec } from "@utopia/runtime/package";

const env = vi.hoisted(() => ({ cls: "expanded", app: "My App", web: true, seen: [] as string[] }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/core/layout", async (o) => ({ ...(await o<object>()), useWindowClass: () => env.cls }));
vi.mock("@utopia/util/platform", async (o) => ({ ...(await o<object>()), isWeb: () => env.web }));
vi.mock("@utopia/core/look", async (o) => ({ ...(await o<object>()), useAppName: () => env.app, TileGrid: ({ kids }: { kids: unknown[] }) => <i>tiles {kids.length}</i> }));
vi.mock("@utopia/core/chrome", async (o) => ({ ...(await o<object>()),
  PublishHead: ({ primary, extra }: any) => <i>head {primary?.label ?? "-"} + {extra.map((a: any) => a.label).join(",")}</i>,
  PublishTabs: ({ tabs }: any) => <i>tabs {tabs.map((t: any) => `${t.label}${t.on ? "*" : ""}`).join(",")}</i> }));
vi.mock("@utopia/kit/components/Tilt", () => ({ Depth: ({ children }: any) => <b data-deep>{children}</b> }));
vi.mock("@utopia/kit/components/Collection", () => ({ Collection: () => <i>collection</i> }));
vi.mock("@utopia/kit/components/reorder", () => ({ Reorder: () => <i>reorder</i> }));

afterEach(() => { cleanup(); Object.assign(env, { cls: "expanded", app: "My App", web: true }); });

type O = Record<string, any>;
const SHOWN = ["flex-direction", "flex-wrap", "justify-content", "align-items", "flex-grow", "flex-basis", "width", "max-width", "gap", "row-gap", "border-top-width", "border-top-left-radius"];
/** Every element with its layout styles and role, indented; wrappers with nothing to say are skipped over. */
function outline(el: Element, depth = 0): string[] {
  const css = getComputedStyle(el), DULL = ["0px", "0", "auto", "normal", "none", "nowrap"], style = SHOWN.map((p) => [p, css.getPropertyValue(p)]).filter(([p, v]) => v && !DULL.includes(v)).map(([p, v]) => `${p}:${v}`);
  const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
  const said = [el.tagName === "DIV" ? "" : el.tagName.toLowerCase(), el.getAttribute("role") ?? "", ...style, own && `"${own}"`].filter(Boolean).join(" ");
  return [...(said ? [`${"  ".repeat(depth)}${said}`] : []), ...[...el.children].flatMap((k) => outline(k, depth + (said ? 1 : 0)))];
}
function draw(components: O[], data: O = {}, wrap: (s: React.ReactNode) => React.ReactNode = (s) => s): string[] {
  const p = new MessageProcessor({ catalogs: [basicCatalogSpec, utopiaCatalogSpec] });
  expect(p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: utopiaCatalogSpec.id, components, dataModel: data } }])).toEqual([]);
  const r = render(<>{wrap(<A2uiSurface processor={p} surfaceId="s" catalogs={[utopiaRendererCatalog]} onAction={() => undefined} />)}</>);
  const out = outline(r.container); r.unmount(); return out;
}
const T = (id: string, text = id, over: O = {}): O => ({ id, component: "Text", text, ...over });
const B = (id: string, over: O = {}, word = id): O[] => [{ id, component: "Button", child: `${id}w`, action: { event: { name: id } }, ...over }, T(`${id}w`, word)];
const box = (component: "Row" | "Column" | "List", kids: O[][] | O[], over: O = {}): O[] => {
  const flat = (kids as (O | O[])[]).map((k) => [k].flat());
  return [{ id: "root", component, children: flat.map((k) => k[0].id), ...over }, ...flat.flat()];
};
const hoisted = (s: React.ReactNode) => <Hoist.Provider value>{s}</Hoist.Provider>;

describe("Row and Column", () => {
  const two = [T("a"), T("b")];
  it.each<[string, O[], string?]>([
    ["a plain row", box("Row", two)],
    ["a plain column, aligned and justified", box("Column", two, { align: "end", justify: "center" })],
    ["a title with its note", box("Column", [T("a"), T("b", "b", { variant: "caption" })])],
    ["a pill", box("Row", two, { shape: "pill" })],
    ["stacked on a narrow screen, start not meaning tops", box("Row", two, { stackBelow: "expanded", align: "start" }), "compact"],
    ["columns", box("Row", [T("a"), T("b"), T("c")], { columns: { compact: 1, medium: 2 } })],
    ["a layout from the kit", box("Column", [T("a"), T("b")], { fill: true })],
    ["inside a text button", [{ id: "root", component: "Button", variant: "borderless", child: "r", action: { event: { name: "x" } } }, { id: "r", component: "Row", children: ["a"] }, T("a")]],
    ["columns on a phone", box("Row", [T("a"), T("b")], { columns: { compact: 1 } }), "compact"],
    ["buttons spread are chips that sit together", box("Row", [B("a"), B("b"), B("c")], { justify: "spaceBetween" })],
    ["a weighted child fills the row", box("Row", [T("a", "a", { weight: 1 }), T("b")])],
    ["wrap asked for", box("Row", two, { wrap: true })],
    ["badges wrap", box("Row", [{ id: "a", component: "Badge", text: "1" }, { id: "b", component: "Badge", text: "2" }])],
    ["a number field beside another wraps", box("Row", [{ id: "a", component: "TextField", label: "n", variant: "number", value: "" }, T("b")])],
    ["buttons wrap", box("Row", [B("a"), B("b")])],
    ["borderless pill tabs do not", box("Row", [B("a", { variant: "borderless" }), B("b", { variant: "borderless" })], { shape: "pill" })],
    ["tiles", box("Row", [{ id: "a", component: "Stat", label: "x", value: "1" }, { id: "b", component: "Stat", label: "y", value: "0" }])],
    ["tiles of zeros", box("Row", [{ id: "a", component: "Stat", label: "x", value: "0" }, { id: "b", component: "Stat", label: "y", value: "0" }])],
    ["an empty template", [{ id: "root", component: "Column", children: { componentId: "a", path: "/none" } }, T("a")]],
    ["inside a button", [{ id: "root", component: "Button", child: "r", action: { event: { name: "x" } } }, { id: "r", component: "Row", children: ["a"] }, T("a")]],
  ])("%s", (_, comps, cls) => {
    env.cls = cls ?? "expanded";
    expect(draw(comps)).toMatchSnapshot();
  });

  it("a title row with buttons goes to the header bar", () => {
    const head = (title: string, over: O, ...btns: O[][]) => draw(box("Row", [T("t", title, over), ...btns]), {}, hoisted);
    const gear = (id: string, extra: O = {}): O[] => [{ id, component: "Button", child: `${id}i`, action: { event: { name: id } }, ...extra }, { id: `${id}i`, component: "Icon", name: "share-variant" }];
    expect([
      head("My App", { variant: "h1" }, B("a"), B("b", { variant: "primary" })),
      head("## My App", {}, gear("a"), B("b", {}, "🎉 Go")),
      head("My App", { variant: "h2" }, gear("a"), gear("b", { "@accessibility": { label: "Say it" } })),
      head("Other", { variant: "h1" }, B("a")),
      head("My App", {}, B("a")),
      head("My App", { variant: "h1" }, gear("a"), [T("x")]),
      head("My App", { variant: "h1" }, [{ id: "a", component: "Button", child: "gone", action: { event: { name: "a" } } }]),
      head("My App", { variant: "h1" }),
    ]).toMatchSnapshot();
    env.app = "";
    expect(head("My App", { variant: "h1" }, B("a"))).toMatchSnapshot();
  });
});

describe("List", () => {
  const rows = [B("a"), B("b")];
  const go = (id: string, to: string, over: O = {}) => B(id, { action: { event: { name: "go", context: { to } } }, variant: "borderless", ...over });
  const tpl = (over: O, row: O = T("row", "x")) => [{ id: "root", component: "List", children: { componentId: "row", path: "/l" }, ...over }, row];
  const some = { l: [1, 2] };
  it.each<[string, O[], { cls?: string; data?: O; web?: boolean }?]>([
    ["empty, saying why", tpl({ empty: "Nothing", emptyIcon: "star", scope: "Filtered by x" }), { data: { l: [] } }],
    ["empty, with no scope", [{ id: "root", component: "List", children: [], empty: "Nothing" }]],
    ["not empty", tpl({ empty: "Nothing" }), { data: some }],
    ["an item list is a collection", tpl({ item: { title: "x" } }), { data: some }],
    ["an item list with no path, empty", [{ id: "root", component: "List", children: [], item: { title: "x" }, empty: "Nothing" }]],
    ["a filled item list with an empty text", tpl({ item: { title: "x" }, empty: "Nothing" }), { data: some }],
    ["drag", tpl({ drag: { field: "o" } }), { data: some }],
    ["select", tpl({ select: { "@path": "/s" } }), { data: some }],
    ["keys", tpl({ keys: true }), { data: some }],
    ["stats in a row are a grid", box("List", [{ id: "a", component: "Stat", label: "x", value: "1" }, { id: "b", component: "Stat", label: "y", value: "2" }], { direction: "horizontal" })],
    ["zero stats in a row", box("List", [{ id: "a", component: "Stat", label: "x", value: "0" }, { id: "b", component: "Stat", label: "y", value: "0" }], { direction: "horizontal" })],
    ["buttons with a width are cards", box("List", [B("a", { width: 100 }), B("b", { width: 100 })], { direction: "horizontal", rows: 1 })],
    ["a tab bar", box("List", [go("a", "s"), go("b", "t")], { direction: "horizontal" })],
    ["a tab bar on a phone", box("List", [go("a", "s"), go("b", "t")], { direction: "horizontal" }), { cls: "compact" }],
    ["a tab bar on a phone's app", box("List", [go("a", "s"), go("b", "t")], { direction: "horizontal" }), { cls: "compact", web: false }],
    ["boxed buttons wrap", box("List", rows, { direction: "horizontal" })],
    ["glyph swatches wrap", [{ id: "root", component: "List", direction: "horizontal", children: ["a"] }, { id: "a", component: "Button", variant: "borderless", child: "g", action: { event: { name: "a" } } }, { id: "g", component: "Glyph", name: "star" }]],
    ["an empty strip", tpl({ direction: "horizontal" }), { data: { l: [] } }],
    ["one row of single-button columns wraps", [{ id: "root", component: "List", direction: "horizontal", children: ["r"] }, { id: "r", component: "Row", children: ["c", "d"] }, { id: "c", component: "Column", children: ["a"] }, { id: "d", component: "Column", children: ["b"] }, T("a"), T("b")]],
    ["any other strip scrolls", box("List", [T("a"), { id: "b", component: "Divider" }], { direction: "horizontal" })],
    ["lines of text are one panel", box("List", [T("a"), T("b")])],
    ["anything else is a column", box("List", [T("a"), { id: "b", component: "Divider" }], { align: "center" })],
    ["depth tips every row", box("List", [T("a"), { id: "b", component: "Divider" }], { depth: true })],
  ])("%s", (_, comps, o) => {
    Object.assign(env, { cls: o?.cls ?? "expanded", web: o?.web ?? true });
    expect(draw(comps, o?.data)).toMatchSnapshot();
  });

  it("sections of the app are handed to the route", () => {
    const nav = (ids: O[][], cls = "compact") => { env.cls = cls; return draw(box("List", ids, { direction: "horizontal" }), {}, hoisted); };
    expect([nav([go("a", "s"), go("b", "t")]), nav([go("a", "s"), go("b", "t")], "medium"), nav([go("a", "s")]), nav([go("a", "s"), B("b", { variant: "borderless" })]), nav([go("a", "s"), go("b", "t", { child: "none" })]),
      nav(Array.from({ length: 10 }, (_, i) => go(`n${i}`, "s")))].map((o) => o.filter((l) => /head|tabs|"/.test(l)).map((l) => l.trim()))).toMatchSnapshot();
  });

  it("in a page, an empty list counts its rows", () => {
    const page = { at: () => ({ y: 0, h: 0 }), content: () => null, on: () => () => undefined };
    const inPage = (s: React.ReactNode) => <VirtualPage.Provider value={page as never}>{s}</VirtualPage.Provider>;
    expect([draw(tpl({ empty: "Nothing" }), { l: [] }, inPage), draw(tpl({ empty: "Nothing" }), { l: [1] }, inPage)]).toMatchSnapshot();
  });

  it("a long list in a page shows its first rows", async () => {
    const page = { at: () => ({ y: 0, h: 0 }), content: () => null, on: () => () => undefined };
    const inPage = (s: React.ReactNode) => <VirtualPage.Provider value={page as never}>{s}</VirtualPage.Provider>;
    await act(async () => undefined);
    for (const depth of [false, true]) {
      const out = draw(tpl({ depth }), { l: Array(70).fill(0) }, inPage);
      expect([out.filter((l) => l.includes('"x"')).length, out.filter((l) => l.includes("b ") || l.trim() === "b").length > 0]).toEqual([30, depth]);
    }
    expect(draw(tpl({}), { l: Array(60).fill(0) }, inPage).filter((l) => l.includes('"x"')).length).toBe(60);
  });
});
