// The tree the watch draws today for each component, every branch.
import { beforeAll, describe, expect, it } from "vitest";

type O = Record<string, any>;
const store = new Map<string, string>();
let watch: { open(pkg: string, data?: string): string; screen(): string };

beforeAll(async () => {
  (globalThis as O).host = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), now: () => 0, random: () => 0.5, fetch: () => undefined };
  const real = globalThis.fetch;
  await import("@utopia/runtime/watch");
  globalThis.fetch = real; // watch.ts takes fetch over for the whole process
  watch = (globalThis as O).utopiaWatch;
});

const P = (path: string) => ({ "@path": path });
function tree(components: O[], data: O = {}): O {
  store.clear();
  watch.open(JSON.stringify({ name: "W", utopia: { id: "w" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components, dataModel: data } }] }));
  const tree = JSON.parse(watch.screen()).tree;
  if (!tree.kids) throw new Error(JSON.stringify(tree));
  return tree;
}
/** The nodes under a column that holds the given components. */
const under = (kids: O[], data: O = {}, extra: O[] = []) => tree([{ id: "root", component: "Column", children: kids.map((k) => k.id) }, ...kids, ...extra], data).kids;
const c = (id: string, component: string, over: O = {}) => ({ id, component, ...over });
const ev = (name: unknown, context?: unknown) => ({ event: { name, ...(context === undefined ? {} : { context }) } });

describe("the watch's tree", () => {
  it("boxes, words and dividers", () => {
    expect(under([c("page", "Page"), c("sec", "Section", { children: 3 }), c("row", "Row", { children: ["t", "nah"] }), c("d", "Divider")], {}, [c("t", "Text", { text: "## Head" })])).toMatchSnapshot();
    expect(under([c("a", "Text", { text: "plain" }), c("b", "Badge", { text: "cap", variant: "caption" }), c("n", "Text"), c("x", "Text", { text: { "@call": "nah" } })])).toMatchSnapshot("words");
  });

  it("buttons and checks", () => {
    expect(under([
      c("a", "Button", { child: "at", action: ev("go", { v: P("/v") }) }), c("b", "Button", { child: "bl", action: ev("go") }), c("cc", "Button", { child: "bn", action: ev(1) }), c("d", "Button", { label: "own" }),
      c("e", "Button", { text: "words", action: {} }), c("f", "Button", { child: "gone" }),
      c("g", "CheckBox", { label: "bound", value: P("/on") }), c("h", "CheckBox", { label: "acts", value: P("/on"), action: ev("tick") }), c("i", "CheckBox", { value: true }),
    ], { v: 1, on: true }, [c("at", "Text", { text: "Go there" }), c("bl", "Icon", { label: "lab" }), c("bn", "Icon", { name: "star" })])).toMatchSnapshot();
  });

  it("templates copy a view per row, up to forty", () => {
    const rows = Array.from({ length: 41 }, (_, i) => ({ n: String(i) }));
    const out = under([c("t", "Column", { children: { componentId: "v", path: "/l" } }), c("u", "Column", { children: { path: "/l" } }), c("w", "Column", { children: { componentId: "v", path: "/none" } }), c("x", "Column", { children: { componentId: "v", path: "/one" } })], { l: rows, one: 1 }, [c("v", "Text", { text: P("n") })]);
    expect([out[0].kids.length, out[0].kids[0], out[0].kids[39], out.slice(1)]).toMatchSnapshot();
  });

  it("lists with a view and their buttons", () => {
    const list = c("list", "List", { children: { path: "/l" }, item: { view: "v" }, actions: [{ label: "Do", action: ev("do", { n: P("n") }) }, { action: ev("x") }, { label: "bad", action: ev(2) }, { label: "none" }, 5] });
    expect(under([list, c("bare", "List", { children: { path: "/l" }, item: { view: "v" } }), c("plain", "List", { children: ["v"] }), c("empty", "List", { children: { path: "/none", componentId: "v" }, item: { view: "v" } }), c("noview", "List", { children: { path: "/l", componentId: "v" } })],
      { l: [{ n: "a" }, { n: "b" }] }, [c("v", "Text", { text: P("n") })])).toMatchSnapshot();
  });

  it("pictures, figures and what it cannot draw", () => {
    expect(under([
      c("i", "Image", { url: "u", description: "d" }), c("j", "Icon", { name: "star" }), c("k", "Avatar", { src: "s", label: "l" }),
      c("p", "Progress", { value: 0.5, label: "half" }), c("q", "Ring", { value: P("/v"), max: 10 }), c("r", "Progress", { value: 20, max: 0 }), c("s", "Ring", { value: -1 }), c("t", "Progress", { value: "x", max: "y" }),
      c("u", "Stat", { label: "Total", value: P("/v") }),
      c("x", "Chart", { label: "Sales" }), c("y", "Map", { title: "Where" }), c("z", "Video"),
    ], { v: 3 })).toMatchSnapshot();
  });

  it("stops after three hundred nodes", () => {
    const rows = Array.from({ length: 40 }, () => ({}));
    const out = tree([c("root", "Column", { children: { componentId: "r", path: "/l" } }), c("r", "Row", { children: Array(10).fill("t") }), c("t", "Text", { text: "x" })], { l: rows });
    const all = out.kids.flatMap((k: O) => k.kids ?? [k]);
    expect([all.filter((n: O) => n.t === "text").length, all.filter((n: O) => n.t === "fallback").slice(0, 2)]).toMatchSnapshot();
  });
});
