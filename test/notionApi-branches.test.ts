// What exportToNotion() asks Notion to make today, every branch: the requests in order and what it hands back.
import { describe, expect, it, vi } from "vitest";
import { exportToNotion } from "@utopia/blocks/notionApi";

type O = Record<string, any>;
vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
const rt = (s: string) => [{ type: "text", text: { content: s }, plain_text: s }];
const row = (id: string, properties: O, over: O = {}) => ({ object: "page", id, properties, ...over });
const para = (s: string, children?: O[]) => ({ object: "block", id: s, type: "paragraph", paragraph: { rich_text: rt(s) }, ...(children ? { has_children: true, children } : {}) });
/** A Notion that numbers what it makes; `fail` names a method and path to refuse. */
function fake(fail = "") {
  const calls: [string, string, O][] = [];
  let n = 0;
  const api = { req: async (method: string, path: string, body: O) => {
    calls.push([method, path, structuredClone(body)]);
    if (`${method} ${path} ${Object.keys(body.properties ?? {})}` === fail) throw new Error("refused");
    if (path.endsWith("/children")) return { results: body.children.map(() => ({ id: `b${++n}` })) };
    return { id: `n${++n}`, url: `https://notion.test/n${n}` };
  } };
  return { api: api as never, calls };
}
const db = (properties: O, over: O = {}) => ({ object: "database", id: "D", title: rt("Books"), properties, ...over });
const whole = {
  databases: [{
    database: db({
      Name: { type: "title", title: {} }, State: { type: "status", status: { options: [{ name: "a", color: "red" }] } }, Bare: { type: "status", status: {} }, Pick: { type: "select", select: {} }, Tags: { type: "multi_select", multi_select: { options: [{ name: "t" }] } },
      Price: { type: "number", number: { format: "dollar" } }, Count: { type: "number", number: {} }, When: { type: "date", date: {} }, Next: { type: "relation", relation: { database_id: "D" } }, Out: { type: "relation", relation: { database_id: "elsewhere" } },
      Sum: { type: "rollup", rollup: { relation_property_name: "Next", rollup_property_name: "Price", function: "sum" } }, Calc: { type: "formula", formula: { expression: "1" } },
    }, { icon: { type: "emoji", emoji: "📚" } }),
    rows: [
      row("r1", { Name: { type: "title", title: rt("One") }, Next: { type: "relation", relation: [{ id: "r2" }, { id: "gone" }] }, Out: { type: "relation", relation: [{ id: "r2" }] } }, { icon: { type: "emoji", emoji: "1" }, cover: { type: "external", external: { url: "https://x.test/c" } }, children: [para("p", [para("inner")])] }),
      row("r2", { Name: { type: "title", title: [] }, Next: { type: "relation", relation: [{ id: "gone" }] }, Odd: { type: "relation", relation: [{ id: "r1" }] } }),
    ],
  }, { database: db({ Name: { type: "title", title: {} } }, { id: "E", title: [] }), rows: [] }],
  pages: [row("P", { title: { type: "title", title: rt("Loose") } }, { icon: { type: "emoji", emoji: "p" }, cover: { type: "file" }, children: [para("x")] }), row("Q", {})],
};

describe("exportToNotion", () => {
  it("makes the root, the databases, their links, the rows, then loose pages", async () => {
    const { api, calls } = fake("PATCH /databases/n2 Calc");
    const saved: O[] = [], made: O[] = [];
    const out = await exportToNotion(api, whole as never, { parent: "top", title: "Mine", onState: (s) => void saved.push(structuredClone(s)), onCreate: (c) => void made.push(c) });
    expect(calls).toMatchSnapshot("requests");
    expect(out).toMatchSnapshot("result");
    expect(made).toEqual(out.created);
    expect(saved.at(-1)).toEqual(out.state);
  });

  it("an empty export is one page named for today", async () => {
    const { api, calls } = fake();
    const out = await exportToNotion(api, { databases: [], pages: [] }, { parent: "top" });
    expect([calls, out]).toMatchSnapshot();
  });

  it("goes on from a saved state without making anything twice", async () => {
    const first = fake();
    const done = await exportToNotion(first.api, whole as never, { parent: "top" });
    const again = fake();
    const state = structuredClone(done.state);
    const out = await exportToNotion(again.api, whole as never, { parent: "top", state });
    expect([again.calls, out.created, out.skipped, out.root]).toMatchSnapshot("all done");
    expect(state).toEqual(done.state);
    const half = { ids: done.state.ids, done: done.state.done.filter((k) => !/^(blocks|rel|schema):/.test(k)) };
    const rest = fake();
    await exportToNotion(rest.api, whole as never, { parent: "top", title: "Mine", state: half });
    expect(rest.calls).toMatchSnapshot("only links and blocks left");
  });

  it("more than a hundred blocks go in turns, and a turn with nothing Notion takes is skipped", async () => {
    const { api, calls } = fake();
    const blocks = [...Array.from({ length: 101 }, (_, i) => para(String(i))), ...Array.from({ length: 100 }, () => ({ object: "block", id: "c", type: "child_database", child_database: {} }))];
    const out = await exportToNotion(api, { databases: [], pages: [row("P", {}, { children: blocks.slice(0, 101) }), row("Q", {}, { children: blocks.slice(101) })] } as never, { parent: "top" });
    expect([calls.map(([m, p, b]) => [m, p, b.children?.length]), out.skipped]).toMatchSnapshot();
  });
});
