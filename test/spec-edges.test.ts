// The refactor and language-server code on the odd inputs an editor sends: half-written files, apps with parts missing, names that aren't there.
import { describe, expect, it } from "vitest";
import { canonical, graph, parseRename, rename, whereFrom } from "../packages/spec/src/refactor";
import { definition, diagnostics, open } from "../packages/spec/src/lsp";

const comp = (id: string, extra: object = {}) => ({ id, component: "Text", ...extra });
const surface = (components: object[], dataModel: object = {}) => ({ version: "1.0", createSurface: { surfaceId: "home", catalogId: "x", dataModel, components } });

describe("refactor on apps with parts missing", () => {
  it("canonical keeps what is there and skips what is not", () => {
    expect(canonical({})).toEqual({});
    expect(canonical({ messages: [1, { createSurface: {} }, { createSurface: { components: [5, { b: 1, id: "i", a: 2 }] } }], x: 1 })).toEqual({
      messages: [1, { createSurface: {} }, { createSurface: { components: [5, { id: "i", a: 2, b: 1 }] } }], x: 1,
    });
  });
  it("rename says what is wrong on an empty app", () => {
    expect(() => rename({}, parseRename("action:a=b"))).toThrow(/no action/);
    expect(() => rename({ messages: [1] }, parseRename("component:a=b"))).toThrow(/no component/);
    expect(() => rename({}, parseRename("field:l.a=b"))).toThrow(/no declared field/);
    expect(() => rename({}, parseRename("action:a=1 b"))).toThrow(/plain name/);
    expect(() => parseRename("field:oops=x")).toThrow(/list.field/);
  });
  it("renames a component in every place that names one, and leaves other surfaces alone", () => {
    const app = { messages: [surface([comp("a"), comp("w", { child: "a", trigger: "a", content: "a", children: ["a", "z"], tabs: [{ child: "a" }, 3] }), comp("l", { children: { componentId: "a", path: "/x" } })]), surface([comp("b")])] };
    const { app: out, changes } = rename(app, parseRename("component:a=q"));
    expect(changes).toBe(7);
    expect(JSON.stringify(out)).not.toContain('"a"');
  });
  it("renames a field through a model with relations, states, checks and row templates, and an action that adds or patches", () => {
    const app = {
      utopia: {
        lists: { t: { n: "text", o: "text" } },
        model: { t: { required: ["n", "o"], unique: [{ fields: ["n"] }, 7], checks: [{ fields: ["n"], when: { "@path": "/$row/n" } }], relations: { n: "u", o: "v" }, states: { field: "n" } } },
        actions: { add: [{ add: "/t", item: { n: "a" } }, { patch: "/t", with: { n: "b" } }, { add: "/t", item: 5 }] },
      },
      messages: [surface([{ id: "l", component: "List", children: { path: "/t", componentId: "row" } }, comp("row", { text: { "@path": "n" } }), comp("loop", { children: { path: "/t", componentId: "loop" } }), comp("x", { children: { path: "/other", componentId: "x" } })], { t: [{ n: "a" }, 3], u: 1 })],
    };
    const { app: out, changes } = rename(app, parseRename("field:t.n=name"));
    const s = JSON.stringify(out);
    expect(changes).toBeGreaterThan(8);
    expect(s).not.toContain('"n"');
    expect(s).toContain("/$row/name");
    const { app: noModel } = rename({ utopia: { lists: { t: { n: "text" } } } }, parseRename("field:t.n=m"));
    expect(JSON.stringify(noModel)).toContain('"m"');
  });
  it("renames an action in events, calls and schedules", () => {
    const app = { utopia: { actions: { go: [{ call: "go" }], other: [{ call: "go" }, { call: "x" }] } }, messages: [surface([comp("b", { action: { event: { name: "go" } } }), comp("c", { action: { event: { name: "else" } } }), { every: 5, run: "go" }])] };
    const { app: out, changes } = rename(app, parseRename("action:go=run"));
    expect(changes).toBe(5);
    expect(JSON.stringify(out)).not.toContain('"go"');
  });
  it("graph and whereFrom cope with odd shapes and answer for a path that has no writer", () => {
    expect(graph({})).toEqual([]);
    const app = { utopia: { actions: { a: [{ set: "/x", to: 1 }, { call: "b" }, { into: "/y", from: "${/z}" }, { into: {} }], b: 3 }, computed: { "/c": { "@path": "/x" }, "/d": 1 } }, messages: [1, surface([comp("t", { text: "${/x}", action: { event: { name: "a" } } }), comp("l", { children: { path: "/items" } }), comp("p", { action: 1 })], { x: 1 })] };
    const g = graph(app);
    expect(g.some((e) => e.how === "call")).toBe(true);
    expect(g.some((e) => e.how === "writes" && e.to === "data /y")).toBe(true);
    expect(whereFrom(app, "/c", g)).toEqual(expect.arrayContaining([expect.stringContaining("computed")]));
    expect(whereFrom({}, "/nothing")).toEqual([]);
    expect(whereFrom(app, "/x", g, -1)).toEqual([]);
  });
});

describe("language server on odd files", () => {
  const app = (utopia: object, components: object[] = []) => JSON.stringify({ name: "T", description: "t", messages: components.length ? [surface(components)] : [], utopia: { v: 1, id: "t", ...utopia } });
  it("reports an empty file, and puts check errors that name something on it or at the top of the file", async () => {
    expect((await diagnostics(open("")))[0].message).toMatch(/not JSON/);
    const errs = await diagnostics(open(app({ actions: { a: [{ set: "/nope", to: 1 }, { call: "ghost" }] }, lists: { l: { n: "bogus" } }, widget: { x: 1 }, mystery: 1 }, [comp("t", { child: "missing" })])));
    expect(errs.length).toBeGreaterThan(0);
    expect(errs.every((d) => d.range.start.line >= 0)).toBe(true);
  });
  it("finds no definition where there is none", () => {
    const text = app({ actions: { go: [] } }, [comp("t", { text: "go", child: "t" }), comp("u", { child: "nobody" })]);
    const doc = open(text), pos = (needle: string, k = 2) => doc.positionAt(text.indexOf(needle) + k);
    expect(definition(open(""), { line: 0, character: 0 })).toBeNull();
    expect(definition(doc, pos('"name"'))).toBeNull(); // a key, not a string value
    expect(definition(doc, pos('"nobody"'))).toBeNull();
    expect(definition(doc, pos('"t"', 1))).toBeNull(); // a plain value
    expect(definition(doc, { line: 0, character: 0 })).toBeNull();
  });
});
