import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromBN, toBN, type Origin } from "../packages/editor/notionBlocks";
import { make, mention, run } from "../packages/blocks/editor";
import type { Block } from "../packages/blocks/notion";

const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
const kid = (b: Block, ...c: Block[]) => ({ ...b, children: c, has_children: true }) as Block;
const dir = "test/fixtures/notion";
/** Every page or database row of an export: the objects that hold a block list. */
const holders = (x: unknown): { children?: Block[] }[] => (Array.isArray(x) ? x.flatMap(holders) : x && typeof x === "object" ? [...((x as { object?: string }).object !== "block" && Array.isArray((x as { children?: unknown }).children) ? [x as { children: Block[] }] : []), ...Object.values(x).flatMap(holders)] : []);
describe("Notion blocks <-> BlockNote blocks (ADR 0092)", () => {
  for (const f of readdirSync(dir)) {
    it(`round-trips the pages of ${f} unchanged`, () => {
      const pages = holders(JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))), from: Origin = new Map();
      let n = 0;
      for (const p of pages) { const blocks = p.children ?? []; n += blocks.length; expect(plain(fromBN(plain(toBN(blocks, from)), from))).toEqual(plain(blocks)); }
      expect(n).toBeGreaterThan(0);
    });
  }
  it("round-trips every text block with its id, children and annotations", () => {
    const blocks: Block[] = [
      make("heading_2", "Plan"), make("paragraph", [run("a ", { bold: true }), run("link", {}, "https://x.test"), mention("p9", "Other page")]),
      kid(make("bulleted_list_item", "one"), make("bulleted_list_item", "nested")), make("numbered_list_item", "n1"), make("to_do", "done", { checked: true }),
      kid(make("toggle", "More"), make("paragraph", "inside")), kid(make("quote", "said"), make("paragraph", "cont")), make("callout", "note"), make("code", "x = 1", { language: "typescript" }), make("divider"),
    ], from: Origin = new Map();
    expect(plain(fromBN(plain(toBN(blocks, from)), from))).toEqual(plain(blocks));
  });
  it("carries what the editor has no block for verbatim", () => {
    const odd = [make("code", "1 2 3", { language: "sketch" }), make("child_database"), make("bookmark", "", { url: "https://x.test" })], from: Origin = new Map();
    expect(plain(fromBN(plain(toBN(odd, from)), from))).toEqual(plain(odd));
  });
  it("a block turned into another type keeps its id and drops the old fields; new blocks are fresh", () => {
    const [p] = [make("paragraph", "t")], from: Origin = new Map(), [bn] = toBN([p], from);
    expect(fromBN([{ ...bn, type: "heading", props: { level: 1, isToggleable: false } }, { id: "new", type: "paragraph", content: [{ type: "text", text: "hi", styles: { italic: true } }] }], from))
      .toMatchObject([{ type: "heading_1", id: p.id }, { type: "paragraph", id: "new", paragraph: { rich_text: [{ plain_text: "hi", annotations: { italic: true } }] } }]);
  });
  it("tables and images map to BlockNote blocks and back", () => {
    const row = (...c: string[]) => ({ object: "block", id: `r${c[0]}`, type: "table_row", table_row: { cells: c.map((x) => [run(x)]) }, has_children: false, archived: false }) as unknown as Block;
    const t = { ...make("table"), table: { table_width: 2, has_column_header: true, has_row_header: false }, children: [row("a", "b"), row("c", "d")], has_children: true } as unknown as Block;
    const img = { ...make("image"), image: { type: "external", external: { url: "https://x.test/a.png" }, caption: [] } } as unknown as Block, from: Origin = new Map(), bn = toBN([t, img], from);
    expect(bn.map((b) => b.type)).toEqual(["table", "image"]);
    expect(plain(fromBN(plain(bn), from))).toEqual(plain([t, img]));
  });
});
