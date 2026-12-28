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

  it("a long page cut off half way goes on from there: no block twice", async () => {
    const sent: string[] = []; let turn = 0, n = 0, last: O | undefined;
    const api = { req: async (_m: string, path: string, body: O) => {
      if (!path.endsWith("/children")) return { id: `n${++n}` };
      if (++turn === 2) throw new Error("offline");
      sent.push(...body.children.map((b: O) => b.paragraph.rich_text[0].text.content)); return { results: body.children.map(() => ({ id: `b${++n}` })) };
    } };
    const x = { databases: [], pages: [row("P", {}, { children: Array.from({ length: 150 }, (_, i) => para(String(i))) })] };
    const go = () => exportToNotion(api as never, x as never, { parent: "top", ...(last && { state: last as never }), onState: (s) => void (last = structuredClone(s)) });
    await expect(go()).rejects.toThrow("offline");
    await go();
    expect(sent).toEqual(Array.from({ length: 150 }, (_, i) => String(i)));
  });
  it("indented blocks cut off half way go on from there: no block twice", async () => {
    const sent: string[] = []; let turn = 0, n = 0, last: O | undefined;
    const api = { req: async (_m: string, path: string, body: O) => {
      if (!path.endsWith("/children")) return { id: `n${++n}` };
      if (++turn === 3) throw new Error("offline");
      sent.push(...body.children.map((b: O) => `${path.split("/")[2]}>${b.paragraph.rich_text[0].text.content}`)); return { results: body.children.map((b: O) => ({ id: b.paragraph.rich_text[0].text.content })) };
    } };
    const x = { databases: [], pages: [row("P", {}, { children: [para("a", [para("a1")]), para("b", [para("b1", [para("b2")])])] })] };
    const go = () => exportToNotion(api as never, x as never, { parent: "top", ...(last && { state: last as never }), onState: (s) => void (last = structuredClone(s)) });
    await expect(go()).rejects.toThrow("offline");
    await go();
    expect(sent.map((s) => s.replace(/^n\d+/, "page"))).toEqual(["page>a", "page>b", "a>a1", "b>b1", "b1>b2"]);
    expect(Object.keys(last!.ids).filter((k) => k.startsWith("sent:"))).toEqual([]);
  });
  it("a page changed between the cut and the retry is sent as it is now: each block under its own", async () => {
    const sent: string[] = []; let cut = true, n = 0, last: O | undefined;
    const text = (b: O) => b.paragraph.rich_text[0].text.content, ids = new Set<string>();
    const api = { req: async (_m: string, path: string, body: O) => {
      if (!path.endsWith("/children")) return { id: `n${++n}` };
      const parent = path.split("/")[2]!;
      if (cut && parent.startsWith("a#")) throw new Error("offline");
      if (!parent.startsWith("n") && !ids.has(parent)) throw new Error(`no block ${parent}`);
      return { results: body.children.map((b: O) => { const id = `${text(b)}#${++n}`; ids.add(id); sent.push(`${parent.replace(/#.*|(?<=^n)\d+/, "")}>${text(b)}`); return { id }; }) };
    } };
    const go = (...children: O[]) => exportToNotion(api as never, { databases: [], pages: [row("P", {}, { children })] } as never, { parent: "top", ...(last && { state: last as never }), onState: (s) => void (last = structuredClone(s)) });
    await expect(go(para("a", [para("a1")]), para("b", [para("b1")]))).rejects.toThrow("offline");
    cut = false; sent.length = 0;
    await go(para("new"), para("a", [para("a1")]), para("b", [para("b1")]));
    expect(sent).toEqual(["n>new", "n>a", "n>b", "a>a1", "b>b1"]);
  });
  it("what is indented inside a column is sent too", async () => {
    const made: string[] = [], kids: Record<string, O[]> = {}; let n = 0;
    const put = (parent: string, bs: O[]): O[] => (kids[parent] = [...(kids[parent] ?? []), ...bs.map((b) => { const id = `b${++n}`, p = b[b.type]; made.push(p.rich_text?.[0]?.text.content ?? b.type); if (p.children) put(id, p.children); return { id }; })]).slice(-bs.length);
    const api = { req: async (method: string, path: string, body: O) => (method === "GET" ? { results: kids[path.split("/")[2]!] ?? [], has_more: false } : path.endsWith("/children") ? { results: put(path.split("/")[2]!, body.children) } : { id: `n${++n}` }) };
    const col = (children: O[]) => ({ object: "block", type: "column", column: {}, children });
    const page = row("P", {}, { children: [{ object: "block", type: "column_list", column_list: {}, children: [col([para("left")]), col([para("right", [para("indented", [para("deeper")])])])] }] });
    await exportToNotion(api as never, { databases: [], pages: [page] } as never, { parent: "top" });
    expect(made).toEqual(["column_list", "column", "left", "column", "right", "indented", "deeper"]);
  });
  it("more than a hundred blocks go in turns, and a turn with nothing Notion takes is skipped", async () => {
    const { api, calls } = fake();
    const blocks = [...Array.from({ length: 101 }, (_, i) => para(String(i))), ...Array.from({ length: 100 }, () => ({ object: "block", id: "c", type: "child_database", child_database: {} }))];
    const out = await exportToNotion(api, { databases: [], pages: [row("P", {}, { children: blocks.slice(0, 101) }), row("Q", {}, { children: blocks.slice(101) })] } as never, { parent: "top" });
    expect([calls.map(([m, p, b]) => [m, p, b.children?.length]), out.skipped]).toMatchSnapshot();
  });
});
