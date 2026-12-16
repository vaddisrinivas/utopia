import { describe, expect, it } from "vitest";
import { fromDoc, toDoc } from "../packages/blocks/tiptapDoc";
import { make, mention, run } from "../packages/blocks/editor";
import type { Block } from "../packages/blocks/notion";

const kid = (b: Block, ...c: Block[]) => ({ ...b, children: c, has_children: true }) as Block;
describe("editor document <-> Notion blocks", () => {
  it("round-trips every text block with its id, children and annotations", () => {
    const blocks: Block[] = [
      make("heading_2", "Plan"), make("paragraph", [run("a ", { bold: true }), run("link", {}, "https://x.test"), mention("p9", "Other page")]),
      kid(make("bulleted_list_item", "one"), make("bulleted_list_item", "nested")), make("bulleted_list_item", "two"),
      make("numbered_list_item", "n1"), make("to_do", "done", { checked: true }), kid(make("toggle", "More"), make("paragraph", "inside")),
      kid(make("quote", "said"), make("paragraph", "cont")), make("callout", "note"), make("code", "x = 1", { language: "ts" }), make("divider"),
    ];
    const back = fromDoc(toDoc(blocks));
    expect(back.map((b) => b.id)).toEqual(blocks.map((b) => b.id));
    expect(JSON.parse(JSON.stringify(back))).toEqual(JSON.parse(JSON.stringify(blocks)));
  });
  it("carries what the editor has no node for verbatim", () => {
    const odd = [{ ...make("paragraph", "x"), type: "table", table: { table_width: 2 }, children: [{ object: "block", id: "r", type: "table_row", table_row: { cells: [] } }] }, make("code", "1 2 3", { language: "sketch" }), make("child_database", "", { title: "DB" })] as unknown as Block[];
    expect(fromDoc(toDoc(odd))).toEqual(odd);
  });
  it("an empty page is no blocks, a typed paragraph is one", () => {
    expect(fromDoc(toDoc([]))).toEqual([]);
    expect(fromDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }] })).toMatchObject([{ type: "paragraph", paragraph: { rich_text: [{ plain_text: "hi" }] } }]);
  });
  it("a block turned into another type keeps its id and drops the old fields", () => {
    const [h] = toDoc([make("paragraph", "t")]).content!;
    const out = fromDoc({ type: "doc", content: [{ ...h, type: "heading", attrs: { ...h.attrs, level: 1 } }] });
    expect(out[0]).toMatchObject({ type: "heading_1", id: (h.attrs as { bid: string }).bid });
  });
});
